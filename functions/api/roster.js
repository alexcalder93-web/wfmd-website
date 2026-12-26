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
const TRAINING_MODULES = [
  "orientation", "roleplay", "equipment", "duty_dispatch", "patient_assessment",
  "examination_grimoire", "treatment_prescriptions", "injury_surgery",
  "burns_illness_environment", "poisoning_medicine_control",
  "coma_revival_dispensary", "exceptional_procedures", "recovery_aftercare",
  "records_confidentiality", "death_professional_review"
];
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

async function hasExtendedRosterColumns(db) {
  try {
    await db.prepare("SELECT assigned_office, joined_department_at, last_promoted_at, training_checklist_json, last_edited_by, last_edited_at FROM roster LIMIT 1").first();
    return true;
  } catch {
    return false;
  }
}

function validDateOnly(value) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function readTrainingModules(row) {
  try {
    const parsed = JSON.parse(row.training_checklist_json || "[]");
    return Array.isArray(parsed) ? [...new Set(parsed.filter(value => TRAINING_MODULES.includes(value)))] : [];
  } catch {
    return [];
  }
}

async function recordLastOnDutyCheck(db, row, duty, trackingReady) {
  if (!trackingReady || duty.stale || !duty.confirmedOnDuty) return;
  const observedOnDutyAt = Number(duty.lastOnDutyAt) || 0;
  const current = Number(row.last_on_duty_at) || 0;
  if (observedOnDutyAt > current) {
    await db.prepare(
      "UPDATE roster SET last_on_duty_at = ? WHERE id = ? AND (last_on_duty_at IS NULL OR last_on_duty_at < ?)"
    ).bind(observedOnDutyAt, row.id, observedOnDutyAt).run();
    row.last_on_duty_at = observedOnDutyAt;
  }
}

async function loadDutyStats(db, nowSeconds) {
  try {
    const cutoff = nowSeconds - SEVEN_DAYS_SECONDS;
    const [sessionResult, stateResult] = await Promise.all([
      db.prepare(
        "SELECT roster_id, discord_user_id, COUNT(*) AS sessions_last_7_days FROM duty_sessions WHERE started_at >= ? OR ended_at >= ? OR ended_at IS NULL GROUP BY roster_id, discord_user_id"
      ).bind(cutoff, cutoff).all(),
      db.prepare(
        "SELECT roster_id, discord_user_id, tracking_started_at, is_on_duty FROM duty_tracker_state"
      ).all()
    ]);

    const counts = new Map();
    for (const row of sessionResult.results || []) {
      counts.set(row.roster_id + ":" + row.discord_user_id, Number(row.sessions_last_7_days) || 0);
    }

    const states = new Map();
    for (const row of stateResult.results || []) {
      states.set(row.roster_id + ":" + row.discord_user_id, {
        trackingStartedAt: Number(row.tracking_started_at) || 0,
        isOnDuty: Boolean(row.is_on_duty)
      });
    }

    return { counts, states };
  } catch {
    // The existing roster continues to load while the new duty-tracking migration is being installed.
    return null;
  }
}

async function applyAutomaticActivity(db, row, stats, nowSeconds) {
  if (row.character_name === "Vacant" || row.activity === "LOA" || row.activity === "Suspended") return;
  if (!stats || !row.discord_user_id) return;

  const key = row.id + ":" + row.discord_user_id;
  const state = stats.states.get(key);
  if (!state || !state.trackingStartedAt) return;

  const sessions = stats.counts.get(key) || 0;
  const lastOnDutyAt = Number(row.last_on_duty_at) || 0;
  const lastDutyWasWithinFourDays =
    lastOnDutyAt > 0 && nowSeconds - lastOnDutyAt <= FOUR_DAYS_SECONDS;

  let nextActivity = row.activity;
  if (sessions >= 3 && lastDutyWasWithinFourDays) {
    nextActivity = "Active";
  } else if (sessions >= 1) {
    nextActivity = "Semi Active";
  } else if (nowSeconds - state.trackingStartedAt >= SEVEN_DAYS_SECONDS) {
    nextActivity = "Inactive";
  } else {
    // Give newly linked accounts a full seven-day observation period before assigning Inactive.
    return;
  }

  if (nextActivity === row.activity) return;

  const previousActivity = row.activity;
  await db.prepare(
    "UPDATE roster SET activity = ?, updated_at = ? WHERE id = ?"
  ).bind(nextActivity, new Date().toISOString(), row.id).run();

  await writeAudit(db, null, "Automatic activity status update", row.id, row.character_name, {
    previousActivity,
    newActivity: nextActivity,
    dutySessionsLast7Days: sessions,
    lastOnDutyAt: lastOnDutyAt ? new Date(lastOnDutyAt * 1000).toISOString() : null,
    trackingStartedAt: new Date(state.trackingStartedAt * 1000).toISOString()
  });

  row.activity = nextActivity;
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

function toPublicRecord(row, duty, includeDiscordUserId = false, stats = null) {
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
    dutySessionsLast7Days: stats && row.discord_user_id
      ? stats.counts.get(row.id + ":" + row.discord_user_id) || 0
      : null,
    dutyTrackingSince: stats && row.discord_user_id && stats.states.has(row.id + ":" + row.discord_user_id)
      ? new Date(stats.states.get(row.id + ":" + row.discord_user_id).trackingStartedAt * 1000).toISOString()
      : "",
    sortOrder: row.sort_order,
    assignedOffice: row.assigned_office || "",
    joinedDepartmentAt: row.joined_department_at || "",
    lastPromotedAt: row.last_promoted_at || "",
    trainingCompletedModules: readTrainingModules(row),
    trainingCompletedCount: readTrainingModules(row).length,
    trainingTotal: TRAINING_MODULES.length,
    lastEditedBy: row.last_edited_by || "",
    lastEditedAt: row.last_edited_at || ""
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
    const dutyStats = await loadDutyStats(env.DB, nowSeconds);

    for (let index = 0; index < rows.length; index += 4) {
      const batch = rows.slice(index, index + 4);
      const details = await Promise.all(batch.map(row => dutyDetails(row, env, env.DB)));
      for (let position = 0; position < batch.length; position += 1) {
        const row = batch[position];
        const duty = details[position];
        await recordLastOnDutyCheck(env.DB, row, duty, trackingReady);
        await applyAutomaticActivity(env.DB, row, dutyStats, nowSeconds);
        detailed.push(toPublicRecord(row, duty, Boolean(viewer && viewer.canEdit), dutyStats));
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
  const assignedOffice = String(record.assignedOffice || "").trim();
  const joinedDepartmentAt = String(record.joinedDepartmentAt || "").trim();
  const submittedLastPromotedAt = String(record.lastPromotedAt || "").trim();
  const trainingCompletedModules = Array.isArray(record.trainingCompletedModules)
    ? [...new Set(record.trainingCompletedModules.filter(value => TRAINING_MODULES.includes(value)))]
    : [];

  if (!RANKS.includes(rank)) return json({ error: "Choose a valid departmental rank." }, 400);
  if (!characterName || characterName.length > 80) return json({ error: "Enter a character name (80 characters maximum)." }, 400);
  if (telegramNumber.length > 50) return json({ error: "Telegram number must be 50 characters or fewer." }, 400);
  if (discordName.length > 80) return json({ error: "Discord name must be 80 characters or fewer." }, 400);
  if (discordUserId && !/^\d{17,20}$/.test(discordUserId)) return json({ error: "Enter a valid Discord User ID (17–20 digits)." }, 400);
  if (assignedOffice.length > 120) return json({ error: "Assigned office must be 120 characters or fewer." }, 400);
  if (!validDateOnly(joinedDepartmentAt)) return json({ error: "Enter a valid department joining date." }, 400);
  if (!validDateOnly(submittedLastPromotedAt)) return json({ error: "Enter a valid last promotion date." }, 400);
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
  const extendedReady = await hasExtendedRosterColumns(env.DB);
  const prior = await env.DB.prepare(
    "SELECT sort_order, character_name, discord_user_id, rank FROM roster WHERE id = ?"
  ).bind(id).first();
  const priorExtended = prior && extendedReady
    ? await env.DB.prepare(
        "SELECT assigned_office, joined_department_at, last_promoted_at, training_checklist_json FROM roster WHERE id = ?"
      ).bind(id).first()
    : null;
  // Preserve already-recorded personnel dates when an editor leaves an existing date field blank.
  const joinedAt = joinedDepartmentAt || priorExtended?.joined_department_at || (prior ? "" : today);
  let lastPromotedAt = submittedLastPromotedAt || priorExtended?.last_promoted_at || "";
  if (prior && prior.rank !== rank && (!submittedLastPromotedAt || submittedLastPromotedAt === (priorExtended?.last_promoted_at || ""))) {
    lastPromotedAt = today;
  }
  let sortOrder = prior ? Number(prior.sort_order) : null;
  if (sortOrder === null) {
    const maximum = await env.DB.prepare("SELECT COALESCE(MAX(sort_order), -1) AS maximum FROM roster").first();
    sortOrder = Number(maximum.maximum) + 1;
  }
  const finalLoaDate = activity === "LOA" ? loaEndDate : null;
  const updatedAt = new Date().toISOString();
  if (extendedReady) {
    await env.DB.prepare(
      "INSERT INTO roster (id, rank, character_name, telegram_number, discord_name, discord_user_id, activity, loa_end_date, sort_order, updated_at, last_on_duty_at, assigned_office, joined_department_at, last_promoted_at, training_checklist_json, last_edited_by, last_edited_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rank = excluded.rank, character_name = excluded.character_name, telegram_number = excluded.telegram_number, discord_name = excluded.discord_name, discord_user_id = excluded.discord_user_id, activity = excluded.activity, loa_end_date = excluded.loa_end_date, updated_at = excluded.updated_at, last_on_duty_at = CASE WHEN roster.discord_user_id <> excluded.discord_user_id THEN NULL ELSE roster.last_on_duty_at END, assigned_office = excluded.assigned_office, joined_department_at = excluded.joined_department_at, last_promoted_at = excluded.last_promoted_at, training_checklist_json = excluded.training_checklist_json, last_edited_by = excluded.last_edited_by, last_edited_at = excluded.last_edited_at"
    ).bind(
      id, rank, characterName, telegramNumber, discordName, discordUserId, activity,
      finalLoaDate, sortOrder, updatedAt, assignedOffice, joinedAt || null,
      lastPromotedAt || null, JSON.stringify(trainingCompletedModules),
      actor.displayName || actor.username || "WFMD Staff", updatedAt
    ).run();
  } else if (trackingReady) {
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
    rank, telegramNumber, discordName, discordUserId, activity, loaEndDate: finalLoaDate,
    assignedOffice,
    joinedDepartmentAt: joinedAt || null,
    lastPromotedAt: lastPromotedAt || null,
    trainingCompletedModules,
    trainingCompletedCount: trainingCompletedModules.length
  });
  return json({ ok: true, id });
}
