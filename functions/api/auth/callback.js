import { cookie, clearCookie, readCookie, randomToken, sha256Hex, redirect } from "../../_lib/security.js";

const DISCORD_API = "https://discord.com/api/v10";

function finish(request, path, cookies) {
  const origin = new URL(request.url).origin;
  return redirect(new URL(path, origin).toString(), cookies);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const clearState = clearCookie("wfmd_oauth_state", "/api/auth");
  const suppliedState = url.searchParams.get("state") || "";
  const savedState = readCookie(request, "wfmd_oauth_state");

  if (!suppliedState || !savedState || suppliedState !== savedState) {
    return finish(request, "/roster-editor.html?auth=state-error", [clearState]);
  }
  if (url.searchParams.get("error")) {
    return finish(request, "/roster-editor.html?auth=cancelled", [clearState]);
  }

  const code = url.searchParams.get("code") || "";
  const callbackUrl = env.DISCORD_REDIRECT_URI || new URL("/api/auth/callback", request.url).toString();
  const form = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID || "",
    client_secret: env.DISCORD_CLIENT_SECRET || "",
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl
  });

  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
  if (!tokenResponse.ok) {
    return finish(request, "/roster-editor.html?auth=token-error", [clearState]);
  }

  const token = await tokenResponse.json();
  const grantedScopes = String(token.scope || "").split(/\s+/).filter(Boolean);
  if (!grantedScopes.includes("identify")) {
    return finish(request, "/roster-editor.html?auth=missing-identify-scope", [clearState]);
  }
  if (!grantedScopes.includes("guilds.members.read")) {
    return finish(request, "/roster-editor.html?auth=missing-scope", [clearState]);
  }

  const userResponse = await fetch(DISCORD_API + "/users/@me", {
    headers: { authorization: "Bearer " + token.access_token }
  });
  if (!userResponse.ok) {
    return finish(request, "/roster-editor.html?auth=user-error", [clearState]);
  }
  const user = await userResponse.json();

  // Do not call the guild-member endpoint twice during a single login.
  // currentUser() verifies the guild membership once the browser returns.
  const sessionId = randomToken();
  const sessionHash = await sha256Hex(sessionId);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 60 * 60 * 24 * 30;
  const tokenExpiresAt = now + Number(token.expires_in || 0);

  await env.DB.prepare(
    "INSERT INTO discord_sessions (session_hash, discord_user_id, username, global_name, access_token, refresh_token, token_expires_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    sessionHash,
    user.id,
    user.username || "",
    user.global_name || "",
    token.access_token,
    token.refresh_token || "",
    tokenExpiresAt,
    now,
    expiresAt
  ).run();

  const sessionCookie = cookie("wfmd_session", sessionId, 60 * 60 * 24 * 30);
  return finish(request, "/roster-editor.html?auth=success", [clearState, sessionCookie]);
}
