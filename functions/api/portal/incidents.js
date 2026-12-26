import { portalAccess, requestBody, portalId, portalNow, trimText, validPortalDate } from "../../_lib/portal.js";
import { json, localDate, originAllowed, writeAudit } from "../../_lib/security.js";

const CATEGORIES = ["Conduct", "Patient Complaint", "Treatment Concern", "Confidentiality", "Operational", "Other"];
const SEVERITIES = ["Low", "Moderate", "Serious", "Critical"];
const STATUSES = ["Open", "Under Review", "Resolved"];

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "admin");
  if (access.response) return access.response;
  try {
    const result = await env.DB.prepare(
      "SELECT * FROM incidents ORDER BY CASE status WHEN 'Open' THEN 0 WHEN 'Under Review' THEN 1 ELSE 2 END, incident_date DESC, created_at DESC LIMIT 300"
    ).all();
    return json({ incidents: result.results || [] });
  } catch {
    return json({ error: "The restricted incident database is not ready. Apply migration 0007 first." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: "Request origin was not accepted." }, 403);
  const access = await portalAccess(request, env, "admin");
  if (access.response) return access.response;
  const body = await requestBody(request);
  if (!body) return json({ error: "The request body must be valid JSON." }, 400);

  const incidentDate = trimText(body.incidentDate, 10);
  const category = CATEGORIES.includes(body.category) ? body.category : "Other";
  const severity = SEVERITIES.includes(body.severity) ? body.severity : "";
  const subjectRosterId = trimText(body.subjectRosterId, 80);
  let subjectName = trimText(body.subjectName, 100);
  const reporterName = trimText(body.reporterName, 100);
  const summary = trimText(body.summary, 180);
  const details = trimText(body.details, 5000);
  const actionTaken = trimText(body.actionTaken, 2500);
  const followUp = trimText(body.followUp, 2000);
  const status = STATUSES.includes(body.status) ? body.status : "Open";

  if (!validPortalDate(incidentDate) || incidentDate > localDate(env)) return json({ error: "Enter a valid incident date that is not in the future." }, 400);
  if (!severity) return json({ error: "Choose an incident severity." }, 400);
  if (!reporterName) return json({ error: "Enter the person reporting the incident." }, 400);
  if (!summary) return json({ error: "Enter a short incident summary." }, 400);
  if (details.length < 20) return json({ error: "Add sufficient detail for the restricted record (at least 20 characters)." }, 400);

  if (subjectRosterId) {
    const person = await env.DB.prepare("SELECT character_name FROM roster WHERE id = ?").bind(subjectRosterId).first();
    if (person) subjectName = person.character_name;
  }
  const now = portalNow();

  if (body.action === "update") {
    const id = trimText(body.id, 80);
    const existing = await env.DB.prepare("SELECT reference_number, subject_name FROM incidents WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Incident record not found." }, 404);
    await env.DB.prepare(
      "UPDATE incidents SET incident_date = ?, category = ?, severity = ?, subject_roster_id = ?, subject_name = ?, reporter_name = ?, summary = ?, details = ?, action_taken = ?, follow_up = ?, status = ?, updated_by_discord_id = ?, updated_by_name = ?, updated_at = ? WHERE id = ?"
    ).bind(incidentDate, category, severity, subjectRosterId, subjectName, reporterName, summary, details, actionTaken, followUp, status, access.user.discordUserId, access.user.displayName, now, id).run();
    await writeAudit(env.DB, access.user, "Updated restricted incident record", id, existing.subject_name || summary, {
      referenceNumber: existing.reference_number,
      status,
      severity
    });
    return json({ ok: true, id });
  }

  if (body.action !== "create") return json({ error: "Unknown incident register action." }, 400);
  const id = portalId();
  const referenceNumber = "WFMD-INC-" + incidentDate.slice(0, 4) + "-" + crypto.randomUUID().replace(/-/g, "").slice(0, 7).toUpperCase();
  await env.DB.prepare(
    "INSERT INTO incidents (id, reference_number, incident_date, category, severity, subject_roster_id, subject_name, reporter_name, summary, details, action_taken, follow_up, status, created_by_discord_id, created_by_name, created_at, updated_by_discord_id, updated_by_name, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, referenceNumber, incidentDate, category, severity, subjectRosterId, subjectName, reporterName, summary, details, actionTaken, followUp, status, access.user.discordUserId, access.user.displayName, now, access.user.discordUserId, access.user.displayName, now).run();
  await writeAudit(env.DB, access.user, "Created restricted incident record", id, subjectName || summary, {
    referenceNumber,
    category,
    severity,
    status
  });
  return json({ ok: true, id, referenceNumber });
}
