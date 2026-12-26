import { portalAccess } from "../../_lib/portal.js";
import { json } from "../../_lib/security.js";

export async function onRequestGet({ request, env }) {
  const access = await portalAccess(request, env, "manager");
  if (access.response) return access.response;
  try {
    const [staff, pendingLeave, notices, recent, activeCycle] = await Promise.all([
      env.DB.prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN activity = 'Active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN activity = 'Semi Active' THEN 1 ELSE 0 END) AS semi_active, SUM(CASE WHEN activity = 'Inactive' THEN 1 ELSE 0 END) AS inactive, SUM(CASE WHEN activity = 'LOA' THEN 1 ELSE 0 END) AS loa, SUM(CASE WHEN activity = 'Suspended' THEN 1 ELSE 0 END) AS suspended FROM roster WHERE character_name <> 'Vacant'"
      ).first(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM loa_requests WHERE status = 'Pending'").first(),
      env.DB.prepare("SELECT COUNT(*) AS total FROM department_notices").first(),
      env.DB.prepare(
        "SELECT action, target_name, actor_discord_name, created_at FROM audit_log WHERE LOWER(action) NOT LIKE '%incident%' ORDER BY datetime(created_at) DESC, id DESC LIMIT 10"
      ).all(),
      env.DB.prepare("SELECT id, month_label, status FROM dotm_cycles WHERE status <> 'Closed' ORDER BY created_at DESC LIMIT 1").first()
    ]);
    let openIncidents = null;
    if (access.user.canAdmin) {
      const result = await env.DB.prepare("SELECT COUNT(*) AS total FROM incidents WHERE status <> 'Resolved'").first();
      openIncidents = Number(result.total) || 0;
    }
    return json({
      staff: {
        total: Number(staff.total) || 0,
        active: Number(staff.active) || 0,
        semiActive: Number(staff.semi_active) || 0,
        inactive: Number(staff.inactive) || 0,
        loa: Number(staff.loa) || 0,
        suspended: Number(staff.suspended) || 0
      },
      pendingLeave: Number(pendingLeave.total) || 0,
      noticeCount: Number(notices.total) || 0,
      openIncidents,
      activeCycle: activeCycle || null,
      recentActivity: recent.results || [],
      canAdmin: access.user.canAdmin
    });
  } catch {
    return json({ error: "The management database is not ready. Apply migration 0007 first." }, 503);
  }
}
