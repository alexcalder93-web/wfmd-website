import { currentUser } from "./auth.js";
import { json } from "./security.js";

export async function portalAccess(request, env, level = "staff") {
  const user = await currentUser(request, env);
  if (!user) return { response: json({ error: "Sign in with your WFMD Discord account to continue." }, 401) };
  if (level === "manager" && !user.canEdit) {
    return { response: json({ error: "This area is restricted to authorised senior staff." }, 403) };
  }
  if (level === "admin" && !user.canAdmin) {
    return { response: json({ error: "This register is restricted to the Medical Director and Chief Doctor." }, 403) };
  }
  return { user };
}

export async function requestBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function validPortalDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function portalId() {
  return crypto.randomUUID();
}

export function trimText(value, maximum = 2000) {
  return String(value == null ? "" : value).trim().slice(0, maximum);
}

export function portalNow() {
  return new Date().toISOString();
}
