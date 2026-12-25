const DISCORD_API = "https://discord.com/api/v10";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function retryAfterSeconds(response, body) {
  const fromHeader = Number(response.headers.get("Retry-After") || 0);
  const fromBody = Number(body && body.retry_after || 0);
  return Math.max(1, Math.ceil(fromHeader || fromBody || 60));
}

async function cacheMember(env, userId, displayName, roles, checkedAt, statusCode = 200, retryAfter = 0) {
  await env.DB.prepare(
    "INSERT INTO discord_member_cache (guild_id, discord_user_id, display_name, roles_json, checked_at, retry_after, status_code) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET display_name = excluded.display_name, roles_json = excluded.roles_json, checked_at = excluded.checked_at, retry_after = excluded.retry_after, status_code = excluded.status_code"
  ).bind(
    env.DISCORD_GUILD_ID,
    userId,
    displayName || "",
    JSON.stringify(roles || []),
    checkedAt,
    retryAfter,
    statusCode
  ).run();
}

async function fetchMember(env, userId, now) {
  const cached = await env.DB.prepare(
    "SELECT retry_after FROM discord_member_cache WHERE guild_id = ? AND discord_user_id = ?"
  ).bind(env.DISCORD_GUILD_ID, userId).first();
  if (cached && Number(cached.retry_after) > now) {
    return { ok: false, reason: "rate_limited", retryAfter: Number(cached.retry_after) - now };
  }

  let response;
  try {
    response = await fetch(
      DISCORD_API + "/guilds/" + encodeURIComponent(env.DISCORD_GUILD_ID) +
      "/members/" + encodeURIComponent(userId),
      { headers: { authorization: "Bot " + env.DISCORD_BOT_TOKEN } }
    );
  } catch {
    return { ok: false, reason: "network_error" };
  }

  if (response.status === 429) {
    const body = await response.json().catch(() => ({}));
    const retryAfter = retryAfterSeconds(response, body);
    // Preserve the last successful display name and role list while recording the cooldown.
    await env.DB.prepare(
      "INSERT INTO discord_member_cache (guild_id, discord_user_id, display_name, roles_json, checked_at, retry_after, status_code) VALUES (?, ?, '', '[]', 0, ?, 429) ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET retry_after = excluded.retry_after, status_code = 429"
    ).bind(env.DISCORD_GUILD_ID, userId, now + retryAfter).run();
    return { ok: false, reason: "rate_limited", retryAfter };
  }

  if (response.status === 404) {
    await cacheMember(env, userId, "", [], now, 404, 0);
    return { ok: true, onDuty: false, displayName: "", roles: [], notInGuild: true };
  }

  if (!response.ok) return { ok: false, reason: "discord_http_" + response.status };

  const member = await response.json();
  const user = member.user || {};
  const displayName = member.nick || user.global_name || user.username || "";
  const roles = Array.isArray(member.roles) ? member.roles : [];
  await cacheMember(env, userId, displayName, roles, now, 200, 0);

  return {
    ok: true,
    onDuty: roles.includes(env.ON_DUTY_ROLE_ID),
    displayName,
    roles
  };
}


async function deleteDutyAnnouncement(env, channelId, messageId) {
  try {
    const response = await fetch(
      DISCORD_API + "/channels/" + encodeURIComponent(channelId) +
      "/messages/" + encodeURIComponent(messageId),
      {
        method: "DELETE",
        headers: { authorization: "Bot " + env.DISCORD_BOT_TOKEN }
      }
    );
    if (response.status === 404) return { ok: true, alreadyGone: true };
    if (!response.ok) return { ok: false, reason: "discord_delete_" + response.status };
    return { ok: true, alreadyGone: false };
  } catch {
    return { ok: false, reason: "network_error" };
  }
}

async function syncDutyAnnouncement(env, rosterEntry, member, now) {
  const existing = await env.DB.prepare(
    "SELECT discord_user_id, channel_id, message_id FROM duty_notification_messages WHERE roster_id = ?"
  ).bind(rosterEntry.id).first();

  const destinationChannelId = String(env.DUTY_NOTIFICATION_CHANNEL_ID || "").trim();

  if (!member.onDuty) {
    if (!existing) return { action: "none" };

    const removed = await deleteDutyAnnouncement(env, existing.channel_id, existing.message_id);
    if (!removed.ok) return { action: "failed", reason: removed.reason };

    await env.DB.prepare(
      "DELETE FROM duty_notification_messages WHERE roster_id = ?"
    ).bind(rosterEntry.id).run();

    return { action: "deleted" };
  }

  // Notifications are optional until a destination channel has been configured.
  if (!destinationChannelId) return { action: "disabled" };

  if (
    existing &&
    existing.discord_user_id === rosterEntry.discord_user_id &&
    existing.channel_id === destinationChannelId
  ) {
    return { action: "none" };
  }

  // Remove an old announcement first if the Discord account or destination channel changed.
  if (existing) {
    const removed = await deleteDutyAnnouncement(env, existing.channel_id, existing.message_id);
    if (!removed.ok) return { action: "failed", reason: removed.reason };

    await env.DB.prepare(
      "DELETE FROM duty_notification_messages WHERE roster_id = ?"
    ).bind(rosterEntry.id).run();
  }

  const characterName = String(rosterEntry.character_name || "WFMD Doctor").replace(/@/g, "@\\u200b");
  const rank = String(rosterEntry.rank || "Medical Staff").replace(/@/g, "@\\u200b");
  const content =
    "🟢 **" + characterName + " — ON DUTY**\n" +
    rank + "\n" +
    "Clocked on <t:" + now + ":t>";

  let response;
  let payload;
  try {
    response = await fetch(
      DISCORD_API + "/channels/" + encodeURIComponent(destinationChannelId) + "/messages",
      {
        method: "POST",
        headers: {
          authorization: "Bot " + env.DISCORD_BOT_TOKEN,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          content,
          allowed_mentions: { parse: [] }
        })
      }
    );
    payload = await response.json().catch(() => ({}));
  } catch {
    return { action: "failed", reason: "network_error" };
  }

  if (!response.ok || !payload.id) {
    return { action: "failed", reason: "discord_send_" + response.status };
  }

  try {
    await env.DB.prepare(
      "INSERT INTO duty_notification_messages (roster_id, discord_user_id, channel_id, message_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(roster_id) DO UPDATE SET discord_user_id = excluded.discord_user_id, channel_id = excluded.channel_id, message_id = excluded.message_id, created_at = excluded.created_at"
    ).bind(
      rosterEntry.id,
      rosterEntry.discord_user_id,
      destinationChannelId,
      payload.id,
      now
    ).run();
  } catch {
    // Avoid leaving an untracked announcement behind if D1 cannot save its message ID.
    await deleteDutyAnnouncement(env, destinationChannelId, payload.id);
    return { action: "failed", reason: "database_write_failed" };
  }

  return { action: "sent" };
}

async function closeSession(env, sessionId, endedAt) {
  if (!sessionId) return;
  await env.DB.prepare(
    "UPDATE duty_sessions SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL"
  ).bind(endedAt, sessionId).run();
}

async function startSession(env, rosterId, userId, startedAt) {
  const sessionId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO duty_sessions (session_id, roster_id, discord_user_id, started_at, ended_at) VALUES (?, ?, ?, ?, NULL)"
  ).bind(sessionId, rosterId, userId, startedAt).run();
  return sessionId;
}

async function recordMemberState(env, rosterEntry, member, now) {
  const rosterId = rosterEntry.id;
  const userId = rosterEntry.discord_user_id;
  const previous = await env.DB.prepare(
    "SELECT discord_user_id, is_on_duty, current_session_id, tracking_started_at FROM duty_tracker_state WHERE roster_id = ?"
  ).bind(rosterId).first();

  let state = previous;
  let sessionsStarted = 0;
  let sessionsEnded = 0;

  // A different Discord account was linked to this character. Close the old account's
  // session and begin a fresh observation period for the new account.
  if (state && state.discord_user_id !== userId) {
    await closeSession(env, state.current_session_id, now);
    sessionsEnded += state.is_on_duty && state.current_session_id ? 1 : 0;
    state = null;
  }

  const wasOnDutyForLinkedUser = Boolean(state && state.is_on_duty);

  if (!state) {
    const sessionId = member.onDuty
      ? await startSession(env, rosterId, userId, now)
      : null;
    if (sessionId) sessionsStarted += 1;

    await env.DB.prepare(
      "INSERT INTO duty_tracker_state (roster_id, discord_user_id, is_on_duty, current_session_id, tracking_started_at, last_checked_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(roster_id) DO UPDATE SET discord_user_id = excluded.discord_user_id, is_on_duty = excluded.is_on_duty, current_session_id = excluded.current_session_id, tracking_started_at = excluded.tracking_started_at, last_checked_at = excluded.last_checked_at"
    ).bind(rosterId, userId, member.onDuty ? 1 : 0, sessionId, now, now).run();
  } else {
    let isOnDuty = Boolean(state.is_on_duty);
    let currentSessionId = state.current_session_id || null;

    if (member.onDuty && !isOnDuty) {
      currentSessionId = await startSession(env, rosterId, userId, now);
      isOnDuty = true;
      sessionsStarted += 1;
    } else if (!member.onDuty && isOnDuty) {
      await closeSession(env, currentSessionId, now);
      currentSessionId = null;
      isOnDuty = false;
      sessionsEnded += 1;
    }

    await env.DB.prepare(
      "UPDATE duty_tracker_state SET is_on_duty = ?, current_session_id = ?, last_checked_at = ? WHERE roster_id = ? AND discord_user_id = ?"
    ).bind(isOnDuty ? 1 : 0, currentSessionId, now, rosterId, userId).run();
  }

  // This value is refreshed while the member is on duty and stamped again when they
  // leave duty, so it represents the last confirmed point of their most recent shift.
  if (member.onDuty || wasOnDutyForLinkedUser) {
    await env.DB.prepare(
      "UPDATE roster SET last_on_duty_at = ? WHERE id = ? AND discord_user_id = ?"
    ).bind(now, rosterId, userId).run();
  }

  return { sessionsStarted, sessionsEnded };
}

async function applyActivityStatus(env, rosterEntry, now) {
  const row = await env.DB.prepare(
    "SELECT character_name, discord_user_id, activity, last_on_duty_at FROM roster WHERE id = ?"
  ).bind(rosterEntry.id).first();
  if (!row || row.character_name === "Vacant" || row.activity === "LOA" || row.activity === "Suspended") {
    return false;
  }

  const state = await env.DB.prepare(
    "SELECT discord_user_id, tracking_started_at FROM duty_tracker_state WHERE roster_id = ?"
  ).bind(rosterEntry.id).first();
  if (!state || state.discord_user_id !== row.discord_user_id) return false;

  const cutoff = now - 7 * 24 * 60 * 60;
  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) AS sessions_last_7_days FROM duty_sessions WHERE roster_id = ? AND discord_user_id = ? AND (started_at >= ? OR ended_at >= ? OR ended_at IS NULL)"
  ).bind(rosterEntry.id, row.discord_user_id, cutoff, cutoff).first();
  const sessions = Number(countRow && countRow.sessions_last_7_days) || 0;
  const lastOnDutyAt = Number(row.last_on_duty_at) || 0;
  const lastDutyWasWithinFourDays = lastOnDutyAt > 0 && now - lastOnDutyAt <= 4 * 24 * 60 * 60;

  let nextActivity = row.activity;
  if (sessions >= 3 && lastDutyWasWithinFourDays) {
    nextActivity = "Active";
  } else if (sessions >= 1) {
    nextActivity = "Semi Active";
  } else if (now - Number(state.tracking_started_at) >= 7 * 24 * 60 * 60) {
    nextActivity = "Inactive";
  } else {
    return false;
  }

  if (nextActivity === row.activity) return false;

  await env.DB.prepare(
    "UPDATE roster SET activity = ?, updated_at = ? WHERE id = ?"
  ).bind(nextActivity, new Date(now * 1000).toISOString(), rosterEntry.id).run();

  await env.DB.prepare(
    "INSERT INTO audit_log (actor_discord_id, actor_discord_name, action, target_id, target_name, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    "system",
    "WFMD Duty Tracker",
    "Automatic activity status update",
    rosterEntry.id,
    row.character_name,
    JSON.stringify({
      previousActivity: row.activity,
      newActivity: nextActivity,
      dutySessionsLast7Days: sessions,
      lastOnDutyAt: lastOnDutyAt ? new Date(lastOnDutyAt * 1000).toISOString() : null
    }),
    new Date(now * 1000).toISOString()
  ).run();

  return true;
}

async function runDutyTracker(env) {
  if (!env.DB) throw new Error("D1 binding DB is missing.");
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID || !env.ON_DUTY_ROLE_ID) {
    throw new Error("DISCORD_BOT_TOKEN, DISCORD_GUILD_ID and ON_DUTY_ROLE_ID are required.");
  }

  const now = Math.floor(Date.now() / 1000);
  const rosterResult = await env.DB.prepare(
    "SELECT id, rank, character_name, discord_name, discord_user_id FROM roster WHERE character_name <> 'Vacant' AND discord_user_id <> ''"
  ).all();
  const roster = rosterResult.results || [];

  const totals = {
    checkedAt: new Date(now * 1000).toISOString(),
    linkedStaff: roster.length,
    checked: 0,
    sessionsStarted: 0,
    sessionsEnded: 0,
    skipped: 0,
    activityChanges: 0,
    announcementsSent: 0,
    announcementsDeleted: 0,
    notificationErrors: [],
    errors: []
  };

  // WFMD has a small roster. A small concurrent batch keeps one minute polling practical
  // while avoiding a burst of requests if more staff are added later.
  for (let offset = 0; offset < roster.length; offset += 3) {
    const batch = roster.slice(offset, offset + 3);
    const results = await Promise.all(batch.map(async entry => {
      const member = await fetchMember(env, entry.discord_user_id, now);
      if (!member.ok) return { entry, member, changed: null };
      const changed = await recordMemberState(env, entry, member, now);
      const activityChanged = await applyActivityStatus(env, entry, now);
      const notification = await syncDutyAnnouncement(env, entry, member, now);
      return { entry, member, changed, activityChanged, notification };
    }));

    for (const result of results) {
      if (!result.member.ok) {
        totals.skipped += 1;
        totals.errors.push({
          character: result.entry.character_name,
          reason: result.member.reason
        });
        continue;
      }
      totals.checked += 1;
      totals.sessionsStarted += result.changed.sessionsStarted;
      totals.sessionsEnded += result.changed.sessionsEnded;
      if (result.activityChanged) totals.activityChanges += 1;
      if (result.notification && result.notification.action === "sent") totals.announcementsSent += 1;
      if (result.notification && result.notification.action === "deleted") totals.announcementsDeleted += 1;
      if (result.notification && result.notification.action === "failed") {
        totals.notificationErrors.push({ character: result.entry.character_name, reason: result.notification.reason });
      }
    }
  }

  console.log("WFMD duty tracker", JSON.stringify(totals));
  return totals;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      runDutyTracker(env).catch(error => {
        console.error("WFMD duty tracker failed:", error && error.message ? error.message : String(error));
      })
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      try {
        const result = await env.DB.prepare(
          "SELECT COUNT(*) AS tracked_staff, MAX(last_checked_at) AS last_checked_at FROM duty_tracker_state"
        ).first();
        return json({
          ok: true,
          service: "WFMD duty tracker",
          trackedStaff: Number(result.tracked_staff) || 0,
          lastCheckedAt: result.last_checked_at
            ? new Date(Number(result.last_checked_at) * 1000).toISOString()
            : null,
          expectedSchedule: "Every minute",
          notificationsEnabled: Boolean(env.DUTY_NOTIFICATION_CHANNEL_ID)
        });
      } catch (error) {
        return json({ ok: false, error: error.message || "D1 is not ready." }, 503);
      }
    }
    return new Response("WFMD duty tracker. Scheduled checks run once per minute.", {
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
};
