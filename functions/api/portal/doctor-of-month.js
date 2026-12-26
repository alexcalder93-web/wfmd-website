import { portalAccess, requestBody, portalId, portalNow, trimText } from "../../_lib/portal.js";
import { json, localDate, originAllowed, writeAudit } from "../../_lib/security.js";

async function linkedDoctor(db, discordUserId) {
  return db.prepare(
    "SELECT id, character_name, activity FROM roster WHERE discord_user_id = ? LIMIT 1"
  ).bind(discordUserId).first();
}

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  try {
    const cycle = await env.DB.prepare(
      "SELECT * FROM dotm_cycles WHERE status <> 'Closed' ORDER BY created_at DESC LIMIT 1"
    ).first();
    let nominations = [];
    let myNomination = null;
    let myVote = null;
    let nomineeVoteCounts = [];
    if (cycle) {
      const rows = await env.DB.prepare(
        "SELECT id, nominee_roster_id, nominee_name, nominator_name, reason, created_at FROM dotm_nominations WHERE cycle_id = ? ORDER BY nominee_name COLLATE NOCASE, created_at ASC"
      ).bind(cycle.id).all();
      nominations = rows.results || [];
      const mine = await env.DB.prepare(
        "SELECT nominee_roster_id, nominee_name FROM dotm_nominations WHERE cycle_id = ? AND nominator_discord_id = ?"
      ).bind(cycle.id, access.user.discordUserId).first();
      myNomination = mine || null;
      const vote = await env.DB.prepare(
        "SELECT nominee_roster_id, nominee_name FROM dotm_votes WHERE cycle_id = ? AND voter_discord_id = ?"
      ).bind(cycle.id, access.user.discordUserId).first();
      myVote = vote || null;
      if (cycle.status === "Closed" || (cycle.status === "Voting" && access.user.canEdit)) {
        const totals = await env.DB.prepare(
          "SELECT n.nominee_roster_id, n.nominee_name, COUNT(v.id) AS votes FROM (SELECT DISTINCT nominee_roster_id, nominee_name FROM dotm_nominations WHERE cycle_id = ?) n LEFT JOIN dotm_votes v ON v.cycle_id = ? AND v.nominee_roster_id = n.nominee_roster_id GROUP BY n.nominee_roster_id, n.nominee_name ORDER BY votes DESC, n.nominee_name COLLATE NOCASE"
        ).bind(cycle.id, cycle.id).all();
        nomineeVoteCounts = totals.results || [];
      }
    }

    const archive = await env.DB.prepare(
      "SELECT id, month_label, winner_roster_id, winner_name, winner_vote_count, closed_at FROM dotm_cycles WHERE status = 'Closed' ORDER BY month_label DESC LIMIT 36"
    ).all();
    const member = await linkedDoctor(env.DB, access.user.discordUserId);
    return json({
      cycle,
      nominations,
      myNomination,
      myVote,
      nomineeVoteCounts,
      archive: archive.results || [],
      linkedDoctor: member ? { id: member.id, characterName: member.character_name, activity: member.activity } : null,
      canManage: access.user.canEdit
    });
  } catch {
    return json({ error: "The Doctor of the Month database is not ready. Apply migration 0007 first." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  const body = await requestBody(request);
  if (!body) return json({ error: "The request body must be valid JSON." }, 400);

  if (body.action === "createCycle") {
    if (!access.user.canEdit) return json({ error: "Only authorised senior staff can open a Doctor of the Month round." }, 403);
    const monthKey = trimText(body.monthKey, 7);
    if (!/^[0-9]{4}-[0-9]{2}$/.test(monthKey) || Number(monthKey.slice(5, 7)) < 1 || Number(monthKey.slice(5, 7)) > 12) {
      return json({ error: "Choose a valid month." }, 400);
    }
    const active = await env.DB.prepare("SELECT id FROM dotm_cycles WHERE status <> 'Closed' LIMIT 1").first();
    if (active) return json({ error: "There is already an open Doctor of the Month round. Close it before opening another." }, 409);
    const id = portalId();
    const now = portalNow();
    try {
      await env.DB.prepare(
        "INSERT INTO dotm_cycles (id, month_label, status, created_by_discord_id, created_by_name, created_at) VALUES (?, ?, 'Nominations', ?, ?, ?)"
      ).bind(id, monthKey, access.user.discordUserId, access.user.displayName, now).run();
    } catch {
      return json({ error: "A round for that month already exists." }, 409);
    }
    await writeAudit(env.DB, access.user, "Opened Doctor of the Month nominations", id, monthKey, {});
    return json({ ok: true, id });
  }

  const cycleId = trimText(body.cycleId, 80);
  const cycle = cycleId
    ? await env.DB.prepare("SELECT * FROM dotm_cycles WHERE id = ?").bind(cycleId).first()
    : await env.DB.prepare("SELECT * FROM dotm_cycles WHERE status <> 'Closed' ORDER BY created_at DESC LIMIT 1").first();

  if (body.action === "nominate") {
    if (!cycle || cycle.status !== "Nominations") return json({ error: "Nominations are not currently open." }, 409);
    const nominator = await linkedDoctor(env.DB, access.user.discordUserId);
    if (!nominator) return json({ error: "Your Discord account must be linked to a WFMD roster entry before you can nominate." }, 403);
    const nomineeId = trimText(body.nomineeRosterId, 80);
    const reason = trimText(body.reason, 1000);
    if (!nomineeId || !reason || reason.length < 20) return json({ error: "Choose a doctor and provide at least 20 characters explaining the nomination." }, 400);
    const nominee = await env.DB.prepare("SELECT id, character_name, activity FROM roster WHERE id = ?").bind(nomineeId).first();
    if (!nominee || nominee.character_name === "Vacant" || nominee.activity === "Suspended") return json({ error: "Choose an eligible occupied staff entry." }, 400);
    if (nominee.id === nominator.id) return json({ error: "You cannot nominate yourself." }, 400);
    const existing = await env.DB.prepare(
      "SELECT id FROM dotm_nominations WHERE cycle_id = ? AND nominator_discord_id = ?"
    ).bind(cycle.id, access.user.discordUserId).first();
    if (existing) return json({ error: "You have already submitted a nomination for this round." }, 409);
    const id = portalId();
    const now = portalNow();
    await env.DB.prepare(
      "INSERT INTO dotm_nominations (id, cycle_id, nominator_discord_id, nominator_name, nominee_roster_id, nominee_name, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, cycle.id, access.user.discordUserId, access.user.displayName, nominee.id, nominee.character_name, reason, now).run();
    await writeAudit(env.DB, access.user, "Submitted Doctor of the Month nomination", id, nominee.character_name, { month: cycle.month_label });
    return json({ ok: true });
  }

  if (body.action === "vote") {
    if (!cycle || cycle.status !== "Voting") return json({ error: "Voting is not currently open." }, 409);
    const voter = await linkedDoctor(env.DB, access.user.discordUserId);
    if (!voter) return json({ error: "Your Discord account must be linked to a WFMD roster entry before you can vote." }, 403);
    const nomineeId = trimText(body.nomineeRosterId, 80);
    const nominee = await env.DB.prepare(
      "SELECT nominee_name FROM dotm_nominations WHERE cycle_id = ? AND nominee_roster_id = ? LIMIT 1"
    ).bind(cycle.id, nomineeId).first();
    if (!nominee) return json({ error: "Choose a doctor who has been nominated." }, 400);
    if (nomineeId === voter.id) return json({ error: "You cannot vote for yourself." }, 400);
    const existing = await env.DB.prepare(
      "SELECT id FROM dotm_votes WHERE cycle_id = ? AND voter_discord_id = ?"
    ).bind(cycle.id, access.user.discordUserId).first();
    const id = existing ? existing.id : portalId();
    const now = portalNow();
    await env.DB.prepare(
      "INSERT INTO dotm_votes (id, cycle_id, voter_discord_id, voter_name, nominee_roster_id, nominee_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(cycle_id, voter_discord_id) DO UPDATE SET nominee_roster_id = excluded.nominee_roster_id, nominee_name = excluded.nominee_name, created_at = excluded.created_at"
    ).bind(id, cycle.id, access.user.discordUserId, access.user.displayName, nomineeId, nominee.nominee_name, now).run();
    await writeAudit(env.DB, access.user, existing ? "Changed Doctor of the Month vote" : "Cast Doctor of the Month vote", id, nominee.nominee_name, { month: cycle.month_label });
    return json({ ok: true });
  }

  if (body.action === "startVoting") {
    if (!access.user.canEdit) return json({ error: "Only authorised senior staff can start voting." }, 403);
    if (!cycle || cycle.status !== "Nominations") return json({ error: "This round is not accepting nominations." }, 409);
    const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM dotm_nominations WHERE cycle_id = ?").bind(cycle.id).first();
    if (!Number(count.total)) return json({ error: "At least one nomination is required before voting can begin." }, 400);
    await env.DB.prepare("UPDATE dotm_cycles SET status = 'Voting' WHERE id = ?").bind(cycle.id).run();
    await writeAudit(env.DB, access.user, "Opened Doctor of the Month voting", cycle.id, cycle.month_label, { nominationCount: Number(count.total) });
    return json({ ok: true });
  }

  if (body.action === "closeCycle") {
    if (!access.user.canEdit) return json({ error: "Only authorised senior staff can close the voting round." }, 403);
    if (!cycle || cycle.status !== "Voting") return json({ error: "This round is not currently voting." }, 409);
    const totals = await env.DB.prepare(
      "SELECT n.nominee_roster_id, n.nominee_name, COUNT(v.id) AS votes FROM (SELECT DISTINCT nominee_roster_id, nominee_name FROM dotm_nominations WHERE cycle_id = ?) n LEFT JOIN dotm_votes v ON v.cycle_id = ? AND v.nominee_roster_id = n.nominee_roster_id GROUP BY n.nominee_roster_id, n.nominee_name ORDER BY votes DESC, n.nominee_name COLLATE NOCASE"
    ).bind(cycle.id, cycle.id).all();
    const candidates = totals.results || [];
    if (!candidates.length || Number(candidates[0].votes) < 1) return json({ error: "At least one vote is required before the round can be closed." }, 400);
    const highest = Number(candidates[0].votes);
    const leaders = candidates.filter(item => Number(item.votes) === highest);
    let winner = leaders[0];
    if (leaders.length > 1) {
      const chosenId = trimText(body.winnerRosterId, 80);
      winner = leaders.find(item => item.nominee_roster_id === chosenId);
      if (!winner) return json({ error: "The vote is tied. Select one of the tied leading nominees to resolve it." }, 409);
    }
    const now = portalNow();
    await env.DB.prepare(
      "UPDATE dotm_cycles SET status = 'Closed', winner_roster_id = ?, winner_name = ?, winner_vote_count = ?, closed_at = ? WHERE id = ?"
    ).bind(winner.nominee_roster_id, winner.nominee_name, highest, now, cycle.id).run();
    await writeAudit(env.DB, access.user, "Archived Doctor of the Month result", cycle.id, winner.nominee_name, { month: cycle.month_label, votes: highest });
    return json({ ok: true, winnerName: winner.nominee_name, votes: highest });
  }

  return json({ error: "Unknown Doctor of the Month action." }, 400);
}
