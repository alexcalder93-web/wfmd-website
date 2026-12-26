import { portalAccess, requestBody, portalId, portalNow, trimText, validPortalDate } from "../../_lib/portal.js";
import { json, localDate, originAllowed, writeAudit } from "../../_lib/security.js";

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  try {
    const linked = await env.DB.prepare(
      "SELECT id, character_name, rank, activity FROM roster WHERE discord_user_id = ? LIMIT 1"
    ).bind(access.user.discordUserId).first();

    let result;
    if (access.user.canEdit) {
      result = await env.DB.prepare(
        "SELECT * FROM loa_requests ORDER BY CASE status WHEN 'Pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 250"
      ).all();
    } else {
      result = await env.DB.prepare(
        "SELECT * FROM loa_requests WHERE discord_user_id = ? ORDER BY created_at DESC LIMIT 50"
      ).bind(access.user.discordUserId).all();
    }
    return json({
      requests: result.results || [],
      linkedStaff: linked ? { id: linked.id, characterName: linked.character_name, rank: linked.rank, activity: linked.activity } : null,
      canReview: access.user.canEdit
    });
  } catch {
    return json({ error: "The leave request database is not ready. Apply migration 0007 first." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  const body = await requestBody(request);
  if (!body) return json({ error: "The request body must be valid JSON." }, 400);

  if (body.action === "review") {
    if (!access.user.canEdit) return json({ error: "Only authorised senior staff can review leave requests." }, 403);
    const id = trimText(body.id, 80);
    const decision = body.decision === "Approved" ? "Approved" : body.decision === "Rejected" ? "Rejected" : "";
    const note = trimText(body.reviewNote, 1000);
    if (!id || !decision) return json({ error: "Choose a valid leave decision." }, 400);
    const requestRow = await env.DB.prepare("SELECT * FROM loa_requests WHERE id = ?").bind(id).first();
    if (!requestRow) return json({ error: "Leave request not found." }, 404);
    if (requestRow.status !== "Pending") return json({ error: "This leave request has already been reviewed." }, 409);
    if (decision === "Approved") {
      if (requestRow.requested_until < localDate(env)) return json({ error: "This requested end date has passed. Ask the doctor to submit a new request." }, 400);
      const person = await env.DB.prepare("SELECT activity FROM roster WHERE id = ?").bind(requestRow.roster_id).first();
      if (!person) return json({ error: "The doctor's roster entry no longer exists." }, 404);
      if (person.activity === "Suspended") return json({ error: "A suspended roster entry cannot be placed on LOA." }, 409);
      const approvedAt = portalNow();
      await env.DB.prepare(
        "UPDATE roster SET activity = 'LOA', loa_end_date = ?, updated_at = ?, last_edited_by = ?, last_edited_at = ? WHERE id = ?"
      ).bind(requestRow.requested_until, approvedAt, access.user.displayName, approvedAt, requestRow.roster_id).run();
    }
    const now = portalNow();
    await env.DB.prepare(
      "UPDATE loa_requests SET status = ?, reviewed_by_discord_id = ?, reviewed_by_name = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ?"
    ).bind(decision, access.user.discordUserId, access.user.displayName, now, note, now, id).run();
    await writeAudit(env.DB, access.user, decision.toLowerCase() + " leave request", id, requestRow.character_name, {
      requestedUntil: requestRow.requested_until,
      reviewNote: note
    });
    return json({ ok: true });
  }

  if (body.action === "withdraw") {
    const id = trimText(body.id, 80);
    const existing = await env.DB.prepare(
      "SELECT * FROM loa_requests WHERE id = ? AND discord_user_id = ?"
    ).bind(id, access.user.discordUserId).first();
    if (!existing) return json({ error: "Your leave request was not found." }, 404);
    if (existing.status !== "Pending") return json({ error: "Only pending requests can be withdrawn." }, 409);
    await env.DB.prepare(
      "UPDATE loa_requests SET status = 'Withdrawn', updated_at = ? WHERE id = ?"
    ).bind(portalNow(), id).run();
    await writeAudit(env.DB, access.user, "Withdrew leave request", id, existing.character_name, {});
    return json({ ok: true });
  }

  if (body.action !== "create") return json({ error: "Unknown leave request action." }, 400);
  const member = await env.DB.prepare(
    "SELECT id, character_name, rank, activity FROM roster WHERE discord_user_id = ? LIMIT 1"
  ).bind(access.user.discordUserId).first();
  if (!member) return json({ error: "Your Discord account is not linked to a WFMD roster entry. Ask a roster editor to link your account first." }, 403);
  if (member.activity === "Suspended") return json({ error: "Suspended staff cannot submit a leave request through this portal." }, 403);
  const requestedUntil = trimText(body.requestedUntil, 10);
  const reason = trimText(body.reason, 1500);
  if (!validPortalDate(requestedUntil)) return json({ error: "Choose a valid leave end date." }, 400);
  if (requestedUntil < localDate(env)) return json({ error: "The leave end date cannot be in the past." }, 400);
  if (reason.length < 10) return json({ error: "Please provide a little more detail (at least 10 characters)." }, 400);
  const pending = await env.DB.prepare(
    "SELECT id FROM loa_requests WHERE discord_user_id = ? AND status = 'Pending' LIMIT 1"
  ).bind(access.user.discordUserId).first();
  if (pending) return json({ error: "You already have a pending leave request." }, 409);
  if (member.activity === "LOA") return json({ error: "Your roster entry is already marked as on leave." }, 409);

  const id = portalId();
  const now = portalNow();
  await env.DB.prepare(
    "INSERT INTO loa_requests (id, roster_id, discord_user_id, character_name, requested_until, reason, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, ?)"
  ).bind(id, member.id, access.user.discordUserId, member.character_name, requestedUntil, reason, now, now).run();
  await writeAudit(env.DB, access.user, "Submitted leave request", id, member.character_name, { requestedUntil });
  return json({ ok: true, id });
}
