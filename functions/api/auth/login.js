import { cookie, randomToken, redirect } from "../../_lib/security.js";

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.DISCORD_GUILD_ID) {
    return new Response("Discord sign-in is not configured yet.", { status: 503 });
  }

  const state = randomToken();
  const callbackUrl = env.DISCORD_REDIRECT_URI || new URL("/api/auth/callback", request.url).toString();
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
