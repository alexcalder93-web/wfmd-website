import { portalAccess, requestBody, portalId, portalNow, trimText, validPortalDate } from "../../_lib/portal.js";
import { json, localDate, originAllowed, writeAudit } from "../../_lib/security.js";

const TYPES = ["Training Completion", "Promotion", "Commendation", "Service Recognition", "Specialist Qualification", "Other"];

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "staff");
  if (access.response) return access.response;
  try {
    const result = await env.DB.prepare(
      "SELECT id, certificate_number, roster_id, recipient_name, certificate_type, title, description, issue_date, issued_by_name, created_at, revoked_at, revoked_by_name, revoke_reason FROM certificates ORDER BY issue_date DESC, created_at DESC LIMIT 300"
    ).all();
    return json({ certificates: result.results || [], canIssue: access.user.canEdit, canRevoke: access.user.canAdmin });
  } catch {
    return json({ error: "The certificate database is not ready. Apply migration 0007 first." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const access = await portalAccess(request, env, "manager");
  if (access.response) return access.response;
  const body = await requestBody(request);
  if (!body) return json({ error: "The request body must be valid JSON." }, 400);

  if (body.action === "revoke") {
    if (!access.user.canAdmin) return json({ error: "Only the Medical Director or Chief Doctor can revoke a certificate." }, 403);
    const id = trimText(body.id, 80);
    const reason = trimText(body.reason, 500);
    const existing = await env.DB.prepare("SELECT * FROM certificates WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Certificate not found." }, 404);
    if (existing.revoked_at) return json({ error: "This certificate has already been revoked." }, 409);
    const now = portalNow();
    await env.DB.prepare(
      "UPDATE certificates SET revoked_at = ?, revoked_by_name = ?, revoke_reason = ? WHERE id = ?"
    ).bind(now, access.user.displayName, reason, id).run();
    await writeAudit(env.DB, access.user, "Revoked department certificate", id, existing.recipient_name, {
      certificateNumber: existing.certificate_number,
      reason
    });
    return json({ ok: true });
  }

  if (body.action !== "issue") return json({ error: "Unknown certificate action." }, 400);
  const rosterId = trimText(body.rosterId, 80);
  const certificateType = TYPES.includes(body.certificateType) ? body.certificateType : "Other";
  const title = trimText(body.title, 140);
  const description = trimText(body.description, 1200);
  const issueDate = trimText(body.issueDate, 10) || localDate(env);
  if (!rosterId) return json({ error: "Choose a doctor from the staff roster." }, 400);
  if (!title) return json({ error: "Enter the certificate title or qualification." }, 400);
  if (!validPortalDate(issueDate) || issueDate > localDate(env)) return json({ error: "Choose a valid issue date that is not in the future." }, 400);
  const person = await env.DB.prepare("SELECT id, character_name FROM roster WHERE id = ?").bind(rosterId).first();
  if (!person || person.character_name === "Vacant") return json({ error: "Choose an occupied roster entry." }, 404);

  const id = portalId();
  const year = issueDate.slice(0, 4);
  const certificateNumber = "WFMD-" + year + "-" + crypto.randomUUID().replace(/-/g, "").slice(0, 7).toUpperCase();
  const now = portalNow();
  await env.DB.prepare(
    "INSERT INTO certificates (id, certificate_number, roster_id, recipient_name, certificate_type, title, description, issue_date, issued_by_discord_id, issued_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, certificateNumber, rosterId, person.character_name, certificateType, title, description, issueDate, access.user.discordUserId, access.user.displayName, now).run();
  await writeAudit(env.DB, access.user, "Issued department certificate", id, person.character_name, {
    certificateNumber,
    certificateType,
    title,
    issueDate
  });
  return json({ ok: true, id, certificateNumber });
}
