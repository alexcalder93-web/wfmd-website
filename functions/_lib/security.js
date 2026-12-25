export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const item = header.split(";").map(value => value.trim()).find(value => value.startsWith(name + "="));
  return item ? item.slice(name.length + 1) : "";
}

export function cookie(name, value, maxAge, path = "/") {
  return name + "=" + value + "; Path=" + path + "; Max-Age=" + maxAge +
    "; HttpOnly; Secure; SameSite=Lax";
}

export function clearCookie(name, path = "/") {
  return name + "=; Path=" + path + "; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
}

export function redirect(url, cookies = []) {
  const headers = new Headers({ location: url, "cache-control": "no-store" });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(null, { status: 302, headers });
}

export function originAllowed(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

export function configuredRoleIds(value) {
  return String(value || "").split(",").map(value => value.trim()).filter(Boolean);
}

export function localDate(env) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: env.APP_TIMEZONE || "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

export async function writeAudit(db, actor, action, targetId, targetName, details) {
  await db.prepare(
    "INSERT INTO audit_log (actor_discord_id, actor_discord_name, action, target_id, target_name, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    actor ? actor.discordUserId : "system",
    actor ? actor.displayName : "WFMD Website",
    action,
    targetId || "",
    targetName || "",
    JSON.stringify(details || {}),
    new Date().toISOString()
  ).run();
}
