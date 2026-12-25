import { cookie, randomToken, redirect } from "../../_lib/security.js";

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.DISCORD_GUILD_ID) {
    return new Response("Discord sign-in is not configured yet.", { status: 503 });
  }

  const callbackUrl = env.DISCORD_REDIRECT_URI || new URL("/api/auth/callback", request.url).toString();
  const callbackOrigin = new URL(callbackUrl).origin;
  const requestOrigin = new URL(request.url).origin;

  // OAuth state is stored in a cookie. Make sure sign-in begins on the same
  // hostname that Discord will call back to, otherwise the state/session
  // cookies can be lost when the browser changes between pages.dev aliases.
  if (requestOrigin !== callbackOrigin) {
    return redirect(new URL("/api/auth/login", callbackOrigin).toString());
  }

  const state = randomToken();
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: callbackUrl,
    response_type: "code",
    scope: "identify guilds.members.read",
    state
  });
  const authorizeUrl = "https://discord.com/oauth2/authorize?" + params.toString();
  return redirect(authorizeUrl, [cookie("wfmd_oauth_state", state, 600, "/api/auth")]);
}
