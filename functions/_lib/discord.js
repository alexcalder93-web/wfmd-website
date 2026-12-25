const DISCORD_API = "https://discord.com/api/v10";

export async function dutyDetails(record, env) {
  const fallbackName = record.discord_name || "—";
  if (record.character_name === "Vacant") return { discordName: fallbackName, dutyStatus: "Vacant" };
  if (!record.discord_user_id) return { discordName: fallbackName, dutyStatus: "Off Duty" };
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID || !env.ON_DUTY_ROLE_ID) {
    return { discordName: fallbackName, dutyStatus: "Unavailable" };
  }

  try {
    const response = await fetch(
      DISCORD_API + "/guilds/" + encodeURIComponent(env.DISCORD_GUILD_ID) +
      "/members/" + encodeURIComponent(record.discord_user_id),
      { headers: { authorization: "Bot " + env.DISCORD_BOT_TOKEN } }
    );

    if (response.status === 404) return { discordName: fallbackName, dutyStatus: "Off Duty" };
    if (!response.ok) return { discordName: fallbackName, dutyStatus: "Unavailable" };

    const member = await response.json();
    const user = member.user || {};
    const discordName = member.nick || user.global_name || user.username || fallbackName;
    const roles = Array.isArray(member.roles) ? member.roles : [];
    return {
      discordName,
      dutyStatus: roles.includes(env.ON_DUTY_ROLE_ID) ? "On Duty" : "Off Duty"
    };
  } catch {
    return { discordName: fallbackName, dutyStatus: "Unavailable" };
  }
}
