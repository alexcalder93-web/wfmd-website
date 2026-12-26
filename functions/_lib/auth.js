import { readCookie, sha256Hex, configuredRoleIds } from "./security.js";
import { cachedGuildMember } from "./discord.js";

const DISCORD_API = "https://discord.com/api/v10";

async function refreshAccessToken(session, env) {
  const form = new URLSearchParams();
  form.set("client_id", env.DISCORD_CLIENT_ID || "");
  form.set("client_secret", env.DISCORD_CLIENT_SECRET || "");
  form.set("grant_type", "refresh_token");
  form.set("refresh_token", session.refresh_token || "");

  const response = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
  if (!response.ok) return null;

  const token = await response.json();
  const expiresAt = Math.floor(Date.now() / 1000) + Number(token.expires_in || 0);
  await env.DB.prepare(
    "UPDATE discord_sessions SET access_token = ?, refresh_token = ?, token_expires_at = ? WHERE session_hash = ?"
  ).bind(token.access_token, token.refresh_token || session.refresh_token, expiresAt, session.session_hash).run();

  return token.access_token;
}

export async function currentUser(request, env, diagnostic = false) {
  const fail = reason => diagnostic ? { authError: reason } : null;
  if (!env.DB) return fail("missing_database_binding");

  const sid = readCookie(request, "wfmd_session");
  if (!sid) return fail("session_cookie_not_received");

  const sessionHash = await sha256Hex(sid);
  const session = await env.DB.prepare(
    "SELECT * FROM discord_sessions WHERE session_hash = ? AND expires_at > ?"
  ).bind(sessionHash, Math.floor(Date.now() / 1000)).first();
  if (!session) return fail("session_not_found_in_database");

  let accessToken = session.access_token;
  if (Number(session.token_expires_at) <= Math.floor(Date.now() / 1000) + 90) {
    accessToken = await refreshAccessToken(session, env);
    if (!accessToken) {
      await env.DB.prepare("DELETE FROM discord_sessions WHERE session_hash = ?").bind(sessionHash).run();
      return fail("discord_token_refresh_failed");
    }
  }

  let profileResponse;
  try {
    profileResponse = await fetch(DISCORD_API + "/users/@me", {
      headers: { authorization: "Bearer " + accessToken }
    });
  } catch {
    return fail("discord_api_unreachable");
  }
  if (!profileResponse.ok) return fail("discord_profile_rejected_token");

  const profile = await profileResponse.json();
  if (!env.DISCORD_GUILD_ID) return fail("missing_discord_guild_id");
  if (!env.DISCORD_BOT_TOKEN) return fail("missing_discord_bot_token");

  let member;
  try {
    member = await cachedGuildMember({
      db: env.DB,
      guildId: env.DISCORD_GUILD_ID,
      userId: profile.id,
      authorization: "Bot " + env.DISCORD_BOT_TOKEN
    });
  } catch {
    return fail("discord_member_cache_not_ready");
  }

  if (!member.ok) {
    if (member.status === 404) return fail("discord_guild_membership_not_found");
    if (member.status === 429) return fail("discord_member_lookup_rate_limited");
    if (member.status === 401) return fail("discord_bot_token_rejected");
    if (member.status === 403) return fail("discord_bot_forbidden");
    return fail("discord_member_lookup_failed_" + (member.status || "unknown"));
  }

  const roleIds = member.roles;
  const editorRoles = configuredRoleIds(env.ROSTER_EDITOR_ROLE_IDS);
  const adminRoles = configuredRoleIds(env.ROSTER_ADMIN_ROLE_IDS);
  const canEdit = editorRoles.some(roleId => roleIds.includes(roleId)) ||
    adminRoles.some(roleId => roleIds.includes(roleId));
  const isAdmin = adminRoles.some(roleId => roleIds.includes(roleId));

  return {
    discordUserId: profile.id,
    username: profile.username || "",
    globalName: profile.global_name || "",
    displayName: member.displayName || profile.global_name || profile.username || "Discord Member",
    avatar: profile.avatar || "",
    roles: roleIds,
    canEdit,
    canAdmin: isAdmin,
    canDelete: adminRoles.length ? isAdmin : canEdit
  };
}
