import { portalAccess, requestBody, portalId, portalNow, trimText } from "../../_lib/portal.js";
import { json, originAllowed, writeAudit } from "../../_lib/security.js";
import { deleteDepartmentNoticeMessage, publishDepartmentNotice } from "../../_lib/discord-announcements.js";

const CATEGORIES = ["General", "Training", "Operations", "Recruitment", "Events"];

async function syncNotice(env, notice) {
  let result;
  try {
    result = await publishDepartmentNotice(env, notice);
  } catch {
    result = { ok: false, error: "The website could not reach Discord. Check the Cloudflare Worker/Pages logs and try again." };
  }

  if (result.ok) {
    const postedAt = portalNow();
    await env.DB.prepare(
      "UPDATE department_notices SET discord_channel_id = ?, discord_message_id = ?, discord_posted_at = ?, discord_post_error = '' WHERE id = ?"
    ).bind(result.channelId, result.messageId, postedAt, notice.id).run();
    return { ok: true, action: result.action, postedAt };
  }

  await env.DB.prepare(
    "UPDATE department_notices SET discord_post_error = ? WHERE id = ?"
  ).bind(String(result.error || "Unknown Discord publishing error").slice(0, 500), notice.id).run();
  return { ok: false, error: result.error || "Discord announcement could not be published." };
}

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  try {
    const result = await env.DB.prepare(
      "SELECT id, title, body, category, pinned, created_by_name, created_at, updated_at, discord_channel_id, discord_message_id, discord_posted_at, discord_post_error FROM department_notices ORDER BY pinned DESC, created_at DESC"
    ).all();
    const notices = (result.results || []).map(row => ({
      ...row,
      discordPostStatus: row.discord_post_error ? "Needs attention" : row.discord_message_id ? "Posted" : "Not posted"
    }));
    return json({ notices, canEdit: access.user.canEdit, canAdmin: access.user.canAdmin });
  } catch {
    return json({ error: "The noticeboard database is not ready. Apply migrations 0007 and 0008 first." }, 503);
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
    const existing = await env.DB.prepare(
      "SELECT title, discord_channel_id, discord_message_id FROM department_notices WHERE id = ?"
    ).bind(id).first();
    if (!existing) return json({ error: "Notice not found." }, 404);
    await env.DB.prepare("DELETE FROM department_notices WHERE id = ?").bind(id).run();
    let discordDeleted = true;
    let discordWarning = "";
    if (existing.discord_channel_id && existing.discord_message_id) {
      try {
        const result = await deleteDepartmentNoticeMessage(env, existing.discord_channel_id, existing.discord_message_id);
        discordDeleted = Boolean(result.ok);
        if (!result.ok) discordWarning = result.error || "The Discord announcement could not be removed.";
      } catch {
        discordDeleted = false;
        discordWarning = "The website notice was removed, but Discord could not be reached to remove its announcement.";
      }
    }
    await writeAudit(env.DB, access.user, "Removed department notice", id, existing.title, { discordDeleted });
    return json({ ok: true, discordDeleted, discordWarning });
  }

  if (body.action === "publish") {
    const id = trimText(body.id, 80);
    if (!id) return json({ error: "A notice ID is required." }, 400);
    const notice = await env.DB.prepare("SELECT * FROM department_notices WHERE id = ?").bind(id).first();
    if (!notice) return json({ error: "Notice not found." }, 404);
    const discord = await syncNotice(env, notice);
    await writeAudit(env.DB, access.user, discord.ok ? "Published department notice to Discord" : "Discord notice publish failed", id, notice.title, {
      discordAction: discord.action || "retry",
      error: discord.error || ""
    });
    return json({ ok: true, discord });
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

  const notice = await env.DB.prepare("SELECT * FROM department_notices WHERE id = ?").bind(id).first();
  const discord = await syncNotice(env, notice);
  await writeAudit(env.DB, access.user, existing ? "Updated department notice" : "Published department notice", id, title, {
    category,
    pinned: Boolean(pinned),
    discordPublished: discord.ok,
    discordAction: discord.action || "",
    discordError: discord.error || ""
  });
  return json({ ok: true, id, discord });
}
