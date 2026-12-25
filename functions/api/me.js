import { currentUser } from "../_lib/auth.js";
import { json } from "../_lib/security.js";

export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ loggedIn: false, canEdit: false, canDelete: false });
  return json({
    loggedIn: true,
    canEdit: user.canEdit,
    canDelete: user.canDelete,
    discordUserId: user.discordUserId,
    username: user.username,
    displayName: user.displayName
  });
}
