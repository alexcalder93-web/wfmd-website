import { currentUser } from "../_lib/auth.js";
import { json } from "../_lib/security.js";

export async function onRequestGet({ request, env }) {
  try {
    const user = await currentUser(request, env, true);
    if (user && user.authError) {
      return json({ loggedIn: false, canEdit: false, canDelete: false, authError: user.authError });
    }
    if (!user) return json({ loggedIn: false, canEdit: false, canDelete: false, authError: "session_not_restored" });
    return json({
      loggedIn: true,
      canEdit: user.canEdit,
      canDelete: user.canDelete,
      canAdmin: user.canAdmin,
      discordUserId: user.discordUserId,
      username: user.username,
      displayName: user.displayName
    });
  } catch {
    return json({ loggedIn: false, canEdit: false, canDelete: false, authError: "session_check_failed" }, 500);
  }
}
