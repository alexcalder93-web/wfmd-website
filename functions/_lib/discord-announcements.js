const DISCORD_API = "https://discord.com/api/v10";
const ALLOWED_CHANNEL_TYPES = [0, 5]; // Guild text and announcement channels.

function discordError(status, payload) {
  if (status === 401) return "Discord rejected the bot token. Check the existing DISCORD_BOT_TOKEN secret.";
  if (status === 403) return "The bot cannot access this channel. Check its View Channel, Send Messages and Embed Links permissions.";
  if (status === 404) return "Discord could not find the configured channel or saved announcement message. Check the channel ID.";
  if (status === 429) return "Discord is rate-limiting the bot. Try publishing again shortly.";
  return (payload && payload.message) ? "Discord error: " + payload.message : "Discord returned HTTP " + status + ".";
}

async function discordRequest(path, env, method = "GET", body = undefined) {
  const response = await fetch(DISCORD_API + path, {
    method,
    headers: {
      authorization: "Bot " + (env.DISCORD_BOT_TOKEN || ""),
      ...(body ? { "content-type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    return { ok: false, status: response.status, error: discordError(response.status, payload), payload };
  }
  return { ok: true, payload };
}

function noticeEmbed(notice, env) {
  const siteOrigin = String(env.SITE_ORIGIN || "https://wfmd-website.pages.dev").replace(/\/$/, "");
  const noticeboardUrl = siteOrigin + "/noticeboard.html";
  const linkText = "\n\n[View the Department Noticeboard](" + noticeboardUrl + ")";
  const maxDescription = 4096 - linkText.length;
  let description = String(notice.body || "");
  if (description.length > maxDescription) {
    const continuation = "\n\n… (continued on the website)";
    description = description.slice(0, maxDescription - continuation.length).trimEnd() + continuation;
  }
  description += linkText;

  const embed = {
    author: {
      name: "WILD FRONTIER MEDICAL DEPARTMENT"
    },
    title: String(notice.title || "Department Notice").slice(0, 256),
    description,
    color: 0x294638,
    fields: [
      { name: "Notice Category", value: String(notice.category || "General"), inline: true },
      { name: "Published By", value: String(notice.created_by_name || "WFMD Staff").slice(0, 256), inline: true }
    ],
    footer: {
      text: notice.pinned
        ? "WFMD • PINNED DEPARTMENT NOTICE"
        : "WFMD • OFFICIAL DEPARTMENT NOTICEBOARD"
    },
    timestamp: notice.updated_at || notice.created_at || new Date().toISOString(),
    url: noticeboardUrl
  };

  if (Number(notice.pinned)) {
    embed.fields.push({ name: "Priority", value: "📌 Pinned Notice", inline: true });
  }
  return embed;
}

async function validateAnnouncementChannel(channelId, env) {
  const result = await discordRequest("/channels/" + encodeURIComponent(channelId), env);
  if (!result.ok) return result;
  const channel = result.payload || {};
  if (String(channel.guild_id || "") !== String(env.DISCORD_GUILD_ID || "")) {
    return { ok: false, error: "The configured announcement channel is not in the WFMD Discord server set by DISCORD_GUILD_ID." };
  }
  if (!ALLOWED_CHANNEL_TYPES.includes(Number(channel.type))) {
    return { ok: false, error: "Choose a standard text channel or an Announcement channel in the WFMD Discord server." };
  }
  return { ok: true, channel };
}

export async function publishDepartmentNotice(env, notice) {
  const channelId = String(env.DISCORD_ANNOUNCEMENT_CHANNEL_ID || "").trim();
  if (!channelId) {
    return { ok: false, error: "DISCORD_ANNOUNCEMENT_CHANNEL_ID has not been configured in Cloudflare Pages." };
  }
  if (!env.DISCORD_BOT_TOKEN) {
    return { ok: false, error: "The existing DISCORD_BOT_TOKEN secret is not configured." };
  }
  if (!env.DISCORD_GUILD_ID) {
    return { ok: false, error: "DISCORD_GUILD_ID is not configured." };
  }

  const validated = await validateAnnouncementChannel(channelId, env);
  if (!validated.ok) return { ok: false, error: validated.error };

  const payload = {
    embeds: [noticeEmbed(notice, env)],
    allowed_mentions: { parse: [] }
  };
  const storedMessageId = String(notice.discord_message_id || "");
  const storedChannelId = String(notice.discord_channel_id || "");

  if (storedMessageId && storedChannelId === channelId) {
    const edited = await discordRequest(
      "/channels/" + encodeURIComponent(channelId) + "/messages/" + encodeURIComponent(storedMessageId),
      env,
      "PATCH",
      payload
    );
    if (edited.ok) {
      return { ok: true, action: "updated", channelId, messageId: edited.payload.id || storedMessageId };
    }
    if (edited.status !== 404) return { ok: false, error: edited.error };
  }

  const posted = await discordRequest(
    "/channels/" + encodeURIComponent(channelId) + "/messages",
    env,
    "POST",
    payload
  );
  if (!posted.ok) return { ok: false, error: posted.error };

  // When the destination channel was changed, remove the old bot-authored post after the new one exists.
  if (storedMessageId && storedChannelId && storedChannelId !== channelId) {
    await discordRequest(
      "/channels/" + encodeURIComponent(storedChannelId) + "/messages/" + encodeURIComponent(storedMessageId),
      env,
      "DELETE"
    );
  }

  return {
    ok: true,
    action: "posted",
    channelId,
    messageId: posted.payload.id
  };
}

export async function deleteDepartmentNoticeMessage(env, channelId, messageId) {
  if (!channelId || !messageId) return { ok: true, skipped: true };
  if (!env.DISCORD_BOT_TOKEN) return { ok: false, error: "The existing DISCORD_BOT_TOKEN secret is not configured." };
  const result = await discordRequest(
    "/channels/" + encodeURIComponent(channelId) + "/messages/" + encodeURIComponent(messageId),
    env,
    "DELETE"
  );
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
