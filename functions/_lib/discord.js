const DISCORD_API = "https://discord.com/api/v10";
const CACHE_TTL_SECONDS = 60;

function retrySecondsFrom(response, body) {
  const headerValue = Number(response.headers.get("Retry-After") || 0);
  const bodyValue = Number(body && body.retry_after || 0);
  return Math.max(1, Math.ceil(headerValue || bodyValue || 5));
}

export async function cachedGuildMember({ db, guildId, userId, authorization }) {
  const now = Math.floor(Date.now() / 1000);
  const cached = await db.prepare(
    "SELECT display_name, roles_json, checked_at, retry_after, status_code FROM discord_member_cache WHERE guild_id = ? AND discord_user_id = ?"
  ).bind(guildId, userId).first();

  if (cached && cached.checked_at && now - Number(cached.checked_at) < CACHE_TTL_SECONDS) {
    if (Number(cached.status_code) === 200) {
      return {
        ok: true,
        displayName: cached.display_name || "",
        roles: JSON.parse(cached.roles_json || "[]"),
        checkedAt: Number(cached.checked_at),
        fromCache: true
      };
    }
    if (Number(cached.status_code) === 404) return { ok: false, status: 404, fromCache: true };
  }

  if (cached && Number(cached.retry_after) > now) {
    return {
      ok: false,
      status: 429,
      retryAfter: Number(cached.retry_after) - now,
      fromCache: true,
      stale: Number(cached.checked_at) > 0 ? {
        displayName: cached.display_name || "",
        roles: JSON.parse(cached.roles_json || "[]"),
        checkedAt: Number(cached.checked_at)
      } : null
    };
  }

  let response;
  try {
    response = await fetch(
      DISCORD_API + "/guilds/" + encodeURIComponent(guildId) +
      "/members/" + encodeURIComponent(userId),
      { headers: { authorization } }
    );
  } catch {
    return { ok: false, status: 0 };
  }

  if (response.status === 429) {
    const body = await response.json().catch(() => ({}));
    const retryAfter = retrySecondsFrom(response, body);
    await db.prepare(
      "INSERT INTO discord_member_cache (guild_id, discord_user_id, display_name, roles_json, checked_at, retry_after, status_code) VALUES (?, ?, '', '[]', 0, ?, 429) ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET retry_after = excluded.retry_after, status_code = 429"
    ).bind(guildId, userId, now + retryAfter).run();
    return {
      ok: false,
      status: 429,
      retryAfter,
      stale: cached && Number(cached.checked_at) > 0 ? {
        displayName: cached.display_name || "",
        roles: JSON.parse(cached.roles_json || "[]"),
        checkedAt: Number(cached.checked_at)
      } : null
    };
  }

  if (response.status === 404) {
    await db.prepare(
      "INSERT INTO discord_member_cache (guild_id, discord_user_id, display_name, roles_json, checked_at, retry_after, status_code) VALUES (?, ?, '', '[]', ?, 0, 404) ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET display_name = '', roles_json = '[]', checked_at = excluded.checked_at, retry_after = 0, status_code = 404"
    ).bind(guildId, userId, now).run();
    return { ok: false, status: 404 };
  }

  if (!response.ok) return { ok: false, status: response.status };

  const member = await response.json();
  const user = member.user || {};
  const displayName = member.nick || user.global_name || user.username || "";
  const roles = Array.isArray(member.roles) ? member.roles : [];

  await db.prepare(
    "INSERT INTO discord_member_cache (guild_id, discord_user_id, display_name, roles_json, checked_at, retry_after, status_code) VALUES (?, ?, ?, ?, ?, 0, 200) ON CONFLICT(guild_id, discord_user_id) DO UPDATE SET display_name = excluded.display_name, roles_json = excluded.roles_json, checked_at = excluded.checked_at, retry_after = 0, status_code = 200"
  ).bind(guildId, userId, displayName, JSON.stringify(roles), now).run();

  return { ok: true, displayName, roles, checkedAt: now, fromCache: false };
}

export async function dutyDetails(record, env, db) {
  const fallbackName = record.discord_name || "—";
  if (record.character_name === "Vacant") return { discordName: fallbackName, dutyStatus: "Vacant" };
  if (!record.discord_user_id) return { discordName: fallbackName, dutyStatus: "Off Duty" };
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID || !env.ON_DUTY_ROLE_ID) {
    return { discordName: fallbackName, dutyStatus: "Unavailable" };
  }

  try {
    const member = await cachedGuildMember({
      db,
      guildId: env.DISCORD_GUILD_ID,
      userId: record.discord_user_id,
      authorization: "Bot " + env.DISCORD_BOT_TOKEN
    });

    if (member.ok) {
      const onDuty = member.roles.includes(env.ON_DUTY_ROLE_ID);
      return {
        discordName: member.displayName || fallbackName,
        dutyStatus: onDuty ? "On Duty" : "Off Duty",
        confirmedOnDuty: onDuty,
        lastOnDutyAt: onDuty ? Number(member.checkedAt || Math.floor(Date.now() / 1000)) : null
      };
    }

    if (member.status === 404) return { discordName: fallbackName, dutyStatus: "Off Duty" };
    if (member.stale) {
      return {
        discordName: member.stale.displayName || fallbackName,
        dutyStatus: member.stale.roles.includes(env.ON_DUTY_ROLE_ID) ? "On Duty" : "Off Duty",
        stale: true
      };
    }
    return { discordName: fallbackName, dutyStatus: "Unavailable" };
  } catch {
    return { discordName: fallbackName, dutyStatus: "Unavailable" };
  }
}
