import { portalAccess, requestBody, portalId, portalNow, trimText } from "../../_lib/portal.js";
import { json, originAllowed, writeAudit } from "../../_lib/security.js";

const CATEGORIES = ["General", "Training", "Operations", "Recruitment", "Events"];

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  try {
    const result = await env.DB.prepare(
      "SELECT id, title, body, category, pinned, created_by_name, created_at, updated_at FROM department_notices ORDER BY pinned DESC, created_at DESC"
    ).all();
    return json({ notices: result.results || [], canEdit: access.user.canEdit, canAdmin: access.user.canAdmin });
  } catch {
    return json({ error: "The noticeboard database is not ready. Apply migration 0007 first." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const access = await portalAccess(request, env, "manager");
  if (access.response) return access.response;
  const body = await requestBody(request);
  if (!body) return json({ error: "The request body must be valid JSON." }, 400);

  if (body.action === "delete") {
    if (!access.user.canAdmin) return json({ error: "Only the Medical Director or Chief Doctor can remove notices." }, 403);
    const id = trimText(body.id, 80);
    if (!id) return json({ error: "A notice ID is required." }, 400);
    const existing = await env.DB.prepare("SELECT title FROM department_notices WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Notice not found." }, 404);
    await env.DB.prepare("DELETE FROM department_notices WHERE id = ?").bind(id).run();
    await writeAudit(env.DB, access.user, "Removed department notice", id, existing.title, {});
    return json({ ok: true });
  }

  if (body.action !== "save") return json({ error: "Unknown noticeboard action." }, 400);
  const id = trimText(body.id, 80) || portalId();
  const title = trimText(body.title, 120);
  const content = trimText(body.body, 5000);
  const category = CATEGORIES.includes(body.category) ? body.category : "General";
  const pinned = body.pinned ? 1 : 0;
  if (!title) return json({ error: "Enter a notice title." }, 400);
  if (!content) return json({ error: "Enter the notice details." }, 400);
  const now = portalNow();
  const existing = await env.DB.prepare("SELECT id, created_at FROM department_notices WHERE id = ?").bind(id).first();
  if (existing) {
    await env.DB.prepare(
      "UPDATE department_notices SET title = ?, body = ?, category = ?, pinned = ?, updated_at = ? WHERE id = ?"
    ).bind(title, content, category, pinned, now, id).run();
  } else {
    await env.DB.prepare(
      "INSERT INTO department_notices (id, title, body, category, pinned, created_by_discord_id, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, title, content, category, pinned, access.user.discordUserId, access.user.displayName, now, now).run();
  }
  await writeAudit(env.DB, access.user, existing ? "Updated department notice" : "Published department notice", id, title, { category, pinned: Boolean(pinned) });
  return json({ ok: true, id });
}
