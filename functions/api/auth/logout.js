import { clearCookie, json, originAllowed, readCookie, sha256Hex } from "../../_lib/security.js";

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const sid = readCookie(request, "wfmd_session");
  if (sid && env.DB) {
    const hash = await sha256Hex(sid);
    await env.DB.prepare("DELETE FROM discord_sessions WHERE session_hash = ?").bind(hash).run();
  }
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": clearCookie("wfmd_session")
    }
  });
}
