import { currentUser } from "../_lib/auth.js";
import { dutyDetails } from "../_lib/discord.js";
import { json, localDate, originAllowed, writeAudit } from "../_lib/security.js";

const RANKS = [
  "Medical Director",
  "Chief Doctor",
  "Senior Doctor",
  "Doctor",
  "Junior Doctor",
  "Apprentice Doctor"
];
const ACTIVITIES = ["Active", "Semi Active", "Inactive", "LOA", "Suspended"];
const FOUR_DAYS_SECONDS = 4 * 24 * 60 * 60;
const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

async function hasLastOnDutyColumn(db) {
  try {
    await db.prepare("SELECT last_on_duty_at FROM roster LIMIT 1").first();
    return true;
  } catch {
    return false;
  }
}

async function applyDutyHistory(db, row, duty, nowSeconds, trackingReady) {
  let lastOnDutyAt = Number(row.last_on_duty_at) || 0;
  const observedOnDutyAt = Number(duty.lastOnDutyAt) || 0;

  if (trackingReady && observedOnDutyAt > lastOnDutyAt) {
    await db.prepare(
      "UPDATE roster SET last_on_duty_at = ? WHERE id = ? AND (last_on_duty_at IS NULL OR last_on_duty_at < ?)"
    ).bind(observedOnDutyAt, row.id, observedOnDutyAt).run();
    lastOnDutyAt = observedOnDutyAt;
    row.last_on_duty_at = observedOnDutyAt;
  }

  if (duty.stale || duty.dutyStatus === "Unavailable") {
    return;
  }

  if (row.character_name === "Vacant" || row.activity === "LOA" || row.activity === "Suspended") {
    return;
  }

  let nextActivity = row.activity;
  if (duty.confirmedOnDuty) {
    nextActivity = "Active";
  } else if (lastOnDutyAt > 0) {
    const elapsedSeconds = Math.max(0, nowSeconds - lastOnDutyAt);
    if (elapsedSeconds >= SEVEN_DAYS_SECONDS) {
      nextActivity = "Inactive";
    } else if (elapsedSeconds > FOUR_DAYS_SECONDS) {
      nextActivity = "Semi Active";
    } else {
      nextActivity = "Active";
    }
  }

  if (nextActivity !== row.activity) {
    const previousActivity = row.activity;
    await db.prepare(
      "UPDATE roster SET activity = ?, updated_at = ? WHERE id = ?"
    ).bind(nextActivity, new Date().toISOString(), row.id).run();

    await writeAudit(db, null, "Automatic activity status update", row.id, row.character_name, {
      previousActivity,
      newActivity: nextActivity,
      lastOnDutyAt: lastOnDutyAt ? new Date(lastOnDutyAt * 1000).toISOString() : null,
      daysSinceLastOnDuty: lastOnDutyAt ? Number(((nowSeconds - lastOnDutyAt) / 86400).toFixed(2)) : null
    });

    row.activity = nextActivity;
  }
}

async function expireLeave(db, env) {
  const today = localDate(env);
  const expired = await db.prepare(
    "SELECT id, character_name FROM roster WHERE activity = 'LOA' AND loa_end_date IS NOT NULL AND loa_end_date < ?"
  ).bind(today).all();

  for (const row of expired.results || []) {
    await db.prepare(
      "UPDATE roster SET activity = 'Active', loa_end_date = NULL, updated_at = ? WHERE id = ?"
    ).bind(new Date().toISOString(), row.id).run();
    await writeAudit(db, null, "LOA expired — activity returned to Active", row.id, row.character_name, {
      previousActivity: "LOA",
      newActivity: "Active",
      checkedOn: today
    });
  }
}

function toPublicRecord(row, duty, includeDiscordUserId = false) {
  const activityLabel = row.activity === "LOA" && row.loa_end_date
    ? "LOA (until " + row.loa_end_date + ")"
    : row.activity;
  const record = {
    id: row.id,
    rank: row.rank,
    characterName: row.character_name,
    telegramNumber: row.telegram_number || "",
    discordName: duty.discordName || row.discord_name || "",
    activity: row.activity,
    activityLabel,
    loaEndDate: row.loa_end_date || "",
    dutyStatus: duty.dutyStatus,
    lastOnDutyAt: row.last_on_duty_at
      ? new Date(Number(row.last_on_duty_at) * 1000).toISOString()
      : "",
    sortOrder: row.sort_order
  };
  if (includeDiscordUserId) record.discordUserId = row.discord_user_id || "";
  return record;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: "Roster database is not configured." }, 503);
  try {
    await expireLeave(env.DB, env);
    const viewer = await currentUser(request, env);
    const result = await env.DB.prepare(
      "SELECT * FROM roster ORDER BY CASE rank WHEN 'Medical Director' THEN 0 WHEN 'Chief Doctor' THEN 1 WHEN 'Senior Doctor' THEN 2 WHEN 'Doctor' THEN 3 WHEN 'Junior Doctor' THEN 4 WHEN 'Apprentice Doctor' THEN 5 ELSE 6 END, character_name COLLATE NOCASE ASC"
    ).all();
    const rows = result.results || [];
    const detailed = [];
    const trackingReady = await hasLastOnDutyColumn(env.DB);
    const nowSeconds = Math.floor(Date.now() / 1000);

    for (let index = 0; index < rows.length; index += 4) {
      const batch = rows.slice(index, index + 4);
      const details = await Promise.all(batch.map(row => dutyDetails(row, env, env.DB)));
      for (let position = 0; position < batch.length; position += 1) {
        const row = batch[position];
        const duty = details[position];
        await applyDutyHistory(env.DB, row, duty, nowSeconds, trackingReady);
        detailed.push(toPublicRecord(row, duty, Boolean(viewer && viewer.canEdit)));
      }
    }
    return json(detailed);
  } catch (error) {
    return json({ error: "Unable to load the roster." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const actor = await currentUser(request, env);
  if (!actor || !actor.canEdit) return json({ error: "You do not have a roster editor role." }, 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "The request body must be valid JSON." }, 400);
  }

  if (body.action === "delete") {
    if (!actor.canDelete) return json({ error: "You do not have permission to remove roster entries." }, 403);
    const id = String(body.id || "");
    if (!id) return json({ error: "A roster entry ID is required." }, 400);
    const existing = await env.DB.prepare("SELECT id, character_name FROM roster WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Roster entry not found." }, 404);
    await env.DB.prepare("DELETE FROM roster WHERE id = ?").bind(id).run();
    await writeAudit(env.DB, actor, "Removed roster entry", id, existing.character_name, {});
    return json({ ok: true });
  }

  if (body.action !== "save") return json({ error: "Unknown roster action." }, 400);
  const record = body.record || {};
  const id = String(record.id || crypto.randomUUID());
  const rank = String(record.rank || "");
  const characterName = String(record.characterName || "").trim();
  const telegramNumber = String(record.telegramNumber || "").trim();
  const discordName = String(record.discordName || "").trim();
  const discordUserId = String(record.discordUserId || "").trim();
  const activity = String(record.activity || "Active");
  const loaEndDate = String(record.loaEndDate || "").trim();

  if (!RANKS.includes(rank)) return json({ error: "Choose a valid departmental rank." }, 400);
  if (!characterName || characterName.length > 80) return json({ error: "Enter a character name (80 characters maximum)." }, 400);
  if (telegramNumber.length > 50) return json({ error: "Telegram number must be 50 characters or fewer." }, 400);
  if (discordName.length > 80) return json({ error: "Discord name must be 80 characters or fewer." }, 400);
  if (discordUserId && !/^\d{17,20}$/.test(discordUserId)) return json({ error: "Enter a valid Discord User ID (17–20 digits)." }, 400);
  if (!ACTIVITIES.includes(activity)) return json({ error: "Choose a valid activity status." }, 400);

  const today = localDate(env);
  if (activity === "LOA") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(loaEndDate)) {
      return json({ error: "An LOA end date is required." }, 400);
    }
    const parsedLeaveDate = new Date(loaEndDate + "T00:00:00Z");
    if (Number.isNaN(parsedLeaveDate.getTime()) || parsedLeaveDate.toISOString().slice(0, 10) !== loaEndDate) {
      return json({ error: "Enter a valid LOA end date." }, 400);
    }
    if (loaEndDate < today) return json({ error: "LOA end date cannot be in the past." }, 400);
  }

  const trackingReady = await hasLastOnDutyColumn(env.DB);
  const prior = await env.DB.prepare(
    "SELECT sort_order, character_name, discord_user_id FROM roster WHERE id = ?"
  ).bind(id).first();
  let sortOrder = prior ? Number(prior.sort_order) : null;
  if (sortOrder === null) {
    const maximum = await env.DB.prepare("SELECT COALESCE(MAX(sort_order), -1) AS maximum FROM roster").first();
    sortOrder = Number(maximum.maximum) + 1;
  }
  const finalLoaDate = activity === "LOA" ? loaEndDate : null;
  const updatedAt = new Date().toISOString();
  if (trackingReady) {
    await env.DB.prepare(
      "INSERT INTO roster (id, rank, character_name, telegram_number, discord_name, discord_user_id, activity, loa_end_date, sort_order, updated_at, last_on_duty_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL) ON CONFLICT(id) DO UPDATE SET rank = excluded.rank, character_name = excluded.character_name, telegram_number = excluded.telegram_number, discord_name = excluded.discord_name, discord_user_id = excluded.discord_user_id, activity = excluded.activity, loa_end_date = excluded.loa_end_date, updated_at = excluded.updated_at, last_on_duty_at = CASE WHEN roster.discord_user_id <> excluded.discord_user_id THEN NULL ELSE roster.last_on_duty_at END"
    ).bind(
      id, rank, characterName, telegramNumber, discordName, discordUserId, activity,
      finalLoaDate, sortOrder, updatedAt
    ).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO roster (id, rank, character_name, telegram_number, discord_name, discord_user_id, activity, loa_end_date, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rank = excluded.rank, character_name = excluded.character_name, telegram_number = excluded.telegram_number, discord_name = excluded.discord_name, discord_user_id = excluded.discord_user_id, activity = excluded.activity, loa_end_date = excluded.loa_end_date, sort_order = excluded.sort_order, updated_at = excluded.updated_at"
    ).bind(
      id, rank, characterName, telegramNumber, discordName, discordUserId, activity,
      finalLoaDate, sortOrder, updatedAt
    ).run();
  }

  await writeAudit(env.DB, actor, prior ? "Updated roster entry" : "Added roster entry", id, characterName, {
    rank, telegramNumber, discordName, discordUserId, activity, loaEndDate: finalLoaDate
  });
  return json({ ok: true, id });
}
