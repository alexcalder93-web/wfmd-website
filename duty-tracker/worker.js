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

async function runDutyTracker(env) {
  if (!env.DB) throw new Error("D1 binding DB is missing.");
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID || !env.ON_DUTY_ROLE_ID) {
    throw new Error("DISCORD_BOT_TOKEN, DISCORD_GUILD_ID and ON_DUTY_ROLE_ID are required.");
  }

  const now = Math.floor(Date.now() / 1000);
  const rosterResult = await env.DB.prepare(
    "SELECT id, character_name, discord_user_id FROM roster WHERE character_name <> 'Vacant' AND discord_user_id <> ''"
  ).all();
  const roster = rosterResult.results || [];

  const totals = {
    checkedAt: new Date(now * 1000).toISOString(),
    linkedStaff: roster.length,
    checked: 0,
    sessionsStarted: 0,
    sessionsEnded: 0,
    skipped: 0,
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
      return { entry, member, changed };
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
          expectedSchedule: "Every minute"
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
