# Wild Frontier Medical Department Website

Public website for the Wild Frontier Medical Department (1907 edition), styled as an Edwardian institution in forest green, parchment and antique gold.

## Public pages

- `index.html` — department homepage
- `roster.html` — public staff roster
- `handbook.html` — department handbook summary
- `academy.html` — rank progression, training modules and assessments
- `library.html` — medical reference index
- `recruitment.html` — recruitment information
- `roster-editor.html` — Discord-authenticated roster editor
- `management.html` — private management dashboard for authorised senior staff
- `noticeboard.html` — staff-only departmental announcements
- `leave.html` — staff leave requests and senior approvals
- `certificates.html` — certificate and qualification archive
- `incidents.html` — restricted incident register for the Medical Director and Chief Doctor
- `doctor-of-month.html` — nominations, staff voting and award archive

## Discord member role cache

Run `migrations/0002_discord_member_cache.sql` once in the production `wfmd-roster` D1 database. Discord member nicknames and role IDs are cached for 60 seconds, and HTTP 429 cooldowns are stored and honoured using Discord's `Retry-After` response. The installed WFMD Website bot performs member role checks. Website OAuth requests only the `identify` scope; the bot token retrieves server membership and roles.

## Roster fields and rules

The public roster shows departmental rank, character name, in-character Telegram number, Discord name, activity, live duty status, last confirmed ON DUTY time and the number of duty sessions in the rolling seven-day window.

Activity is automatically calculated for linked Discord accounts using these rules:

- **Active:** at least 3 separate ON DUTY sessions in the last 7 days, and the last confirmed duty time is within the last 4 days.
- **Semi Active:** 1–2 sessions in the last 7 days, or 3 or more sessions but the last confirmed duty time is more than 4 days ago.
- **Inactive:** no sessions in the last 7 days, after the account has completed its initial 7-day observation period.
- **LOA** and **Suspended:** protected special statuses. Automatic activity checks do not overwrite them.

A new or newly linked Discord account receives a 7-day observation period before zero sessions can cause an automatic Inactive status. Changing the Discord User ID starts a fresh observation period and does not carry the previous account's sessions into the new account's totals.

The separate `duty-tracker/worker.js` Cloudflare Worker checks linked members' current ON DUTY roles once per minute. When it observes a change from Off Duty to On Duty, it opens a duty session. When it observes the role removed, it closes that session. The public roster and management page show the session count and last confirmed duty time.

This is one-minute polling rather than a live Discord Gateway event connection. A duty session that starts and ends entirely between two checks (for example, a session shorter than one minute) may not be counted. The tracker needs to remain deployed and its Cron Trigger enabled for session history to continue.

When LOA is selected, an end date is mandatory. The entered date is the final day of leave; after that date has passed, the next roster refresh clears the LOA date and returns the entry to automatic activity assessment.

Duty status is not edited manually. For a linked Discord account, the website checks the member's current roles and shows **On Duty** when the configured ON DUTY role is present, otherwise **Off Duty**. A member without a linked Discord User ID cannot be checked and appears Off Duty. If Discord cannot be reached or the bot is not configured, the roster displays Unavailable rather than guessing.

The Discord Name column prefers the member's current server nickname, then Discord global display name, then username. The editor's Discord Name field is used as a fallback.

The public staff roster also shows the 15-module Academy training checklist, assigned doctor's office, department joining date, last promotion date and the name/time of the last human editor. Authorised roster editors can update office and dates and sign off each Academy module in the roster editor. The last editor is captured automatically from the signed-in Discord account; system activity-status changes do not replace that human editor attribution. New roster entries default their joining date to the day they are added. Existing historical joining and promotion dates are left blank until leadership enters confirmed dates. Changing a doctor's rank automatically sets the last-promotion date to the date of that change unless an explicit historical date is supplied.

## Important hosting distinction

GitHub Pages only serves the static files. It does not execute the secure Discord authentication or API functions in the `functions/` folder.

The public GitHub Pages copy can remain available as a static backup. To use Discord sign-in, the live interactive site must be deployed as a **Cloudflare Pages** project connected to this repository. Cloudflare Pages runs the Functions and connects them to D1.

## Deploy the interactive site with Cloudflare Pages

1. In Cloudflare, create a Pages project connected to the GitHub repository `alexcalder93-web/wfmd-website`, using the `main` branch.
2. Choose no framework preset, leave the build command empty, and set the build output directory to `.` (the repository root).
3. Create a Cloudflare D1 database, for example `wfmd-roster`.
4. In the D1 SQL Console, run `migrations/0001_initial.sql`, `migrations/0002_discord_member_cache.sql`, `migrations/0003_last_on_duty_tracking.sql` and `migrations/0004_duty_sessions.sql`. Run `migrations/0005_duty_notifications.sql` when duty announcements are enabled. Finally, run `migrations/0006_roster_training_and_history.sql` and `migrations/0007_department_portal.sql`, in that order. Each migration should be run only once in the same production database.
5. In the Pages project, open **Settings → Bindings** and add a D1 database binding with variable name **DB**, connected to the database you created.
6. Add the environment variables below under **Settings → Variables and Secrets**. Set them for the Production environment.

### Required Cloudflare variables

| Variable | Purpose |
|---|---|
| `DISCORD_CLIENT_ID` | OAuth2 application client ID |
| `DISCORD_CLIENT_SECRET` | OAuth2 application client secret — store as a secret |
| `DISCORD_GUILD_ID` | ID of the WFMD Discord server |
| `DISCORD_REDIRECT_URI` | Exact callback URL: `https://YOUR-PROJECT.pages.dev/api/auth/callback` |
| `SITE_ORIGIN` | Site origin only, e.g. `https://YOUR-PROJECT.pages.dev` |
| `DISCORD_BOT_TOKEN` | Discord bot token — store as a secret |
| `ON_DUTY_ROLE_ID` | ID of the Discord ON DUTY role |
| `ROSTER_EDITOR_ROLE_IDS` | Comma-separated role IDs allowed to add and edit roster entries |
| `ROSTER_ADMIN_ROLE_IDS` | Optional comma-separated role IDs allowed to remove entries; if blank, editors can also remove |
| `APP_TIMEZONE` | Use `Europe/London` for LOA date expiry |
| `DISCORD_ANNOUNCEMENT_CHANNEL_ID` | Optional text or Announcement channel ID in the WFMD Discord server for automatic Noticeboard posts |

7. In the Discord Developer Portal, configure the OAuth2 redirect URL to exactly match `DISCORD_REDIRECT_URI`. The application needs the `identify` OAuth2 scope. The installed bot performs server-member and role lookups.
8. Add the application's bot user to the WFMD Discord server. The bot token is used server-side to look up the linked roster members' current role IDs; it is never sent to a visitor's browser.
9. Redeploy the Cloudflare Pages project after setting the binding and environment variables. Use the Cloudflare Pages `pages.dev` address as the interactive website address.

To copy Discord IDs, enable Developer Mode in Discord, then right-click the server, roles and members and choose **Copy ID**. Enter the ON DUTY role ID and the permitted editor/admin role IDs in Cloudflare. The website checks role IDs, not role names, so renaming a role will not break permission checks.

## Department staff portal

The Department Portal uses the same Discord session and production D1 database as the roster editor. Apply `migrations/0007_department_portal.sql` once to the production `wfmd-roster` database before using the new pages.

- **Management Dashboard:** visible to the configured roster editor and administrator roles. Shows staff activity, pending leave requests, notices, the award round and recent non-confidential audit activity.
- **Staff Noticeboard:** signed-in WFMD server members can read notices. Senior roster editors can publish and edit notices; only the Medical Director and Chief Doctor can remove them. When `DISCORD_ANNOUNCEMENT_CHANNEL_ID` is configured, publishing a notice also creates a formatted Discord embed in the selected WFMD channel; edits update that same bot-authored message. Failed posts are shown on the Noticeboard with a retry action.
- **Leave Requests:** roster-linked staff can submit a request with a requested final day and reason. The roster stays unchanged until a Senior Doctor, Chief Doctor or Medical Director approves it. Approval sets the roster to LOA; the existing LOA expiry process returns it to Active after the final day.
- **Certificates:** signed-in staff can view the register. Senior roster editors can issue certificates for occupied roster entries; the Medical Director and Chief Doctor can revoke them. Revoked certificates remain in the archive.
- **Incident Register:** only the configured Medical Director and Chief Doctor administrator roles can read or write these restricted records. Keep entries in-character and do not record real-world patient or personal information.
- **Doctor of the Month:** roster-linked staff may nominate one other doctor during the nominations phase and cast one vote during the voting phase. A vote may be changed before voting closes. Senior roster editors open rounds, move them to voting and archive the result. A tied result must be resolved by selecting one of the tied leaders. Closed winners remain in the award archive.

Role permissions use the existing Production variables `ROSTER_EDITOR_ROLE_IDS` and `ROSTER_ADMIN_ROLE_IDS`. No additional Discord bot permissions or OAuth scopes are required. The incident register is intentionally separated from the general management dashboard and its restricted audit events are excluded from the dashboard activity feed.

### Automatic Discord Noticeboard announcements

To publish website notices into a channel in the main WFMD Discord server:

1. Apply `migrations/0008_notice_discord_sync.sql` once to the production `wfmd-roster` D1 database.
2. In the Cloudflare Pages project, open **Settings → Variables and Secrets** and add a Production **Text** variable named `DISCORD_ANNOUNCEMENT_CHANNEL_ID`. Set it to the channel ID copied from the target announcement channel in the WFMD Discord server.
3. In that channel's permission settings, make sure the existing WFMD Website bot role has **View Channel**, **Send Messages** and **Embed Links**.
4. Redeploy the Cloudflare Pages project so the new variable is available to Functions.

The integration verifies that the configured channel belongs to the guild identified by `DISCORD_GUILD_ID`. It uses the existing `DISCORD_BOT_TOKEN` Secret; do not create or expose another token. A new notice is posted as a formatted WFMD embed with its title, category, author and notice text. Editing a notice edits its existing bot message rather than creating a duplicate. If delivery fails, the notice remains saved on the website and a senior editor can retry from the Noticeboard. Removing a notice also attempts to remove its bot-authored announcement.

The bot does not need Administrator or Manage Messages to edit or delete its own messages. Discord's message endpoints require Send Messages to create a message; Embed Links enables embeds. See the [Discord Create Message and Edit Message documentation](https://discord.com/developers/docs/resources/message).

## Deploy the separate duty tracker Worker

The Pages website cannot run a scheduled job by itself, so duty-session monitoring runs in a small separate Cloudflare Worker. The source is `duty-tracker/worker.js` in this repository.

1. In Cloudflare, open **Workers & Pages → Create application → Create Worker**. Give it a name such as `wfmd-duty-tracker`, deploy the starter Worker, then choose **Edit code**.
2. Replace the starter code with the complete contents of [`duty-tracker/worker.js`](https://github.com/alexcalder93-web/wfmd-website/blob/main/duty-tracker/worker.js) and deploy.
3. In the Worker, open **Settings → Bindings → Add → D1 database**. Set the variable name to `DB` and select the existing production database `wfmd-roster`.
4. Under **Settings → Variables and Secrets**, add the following Production values:
   - Text: `DISCORD_GUILD_ID` = your WFMD Discord server ID.
   - Text: `ON_DUTY_ROLE_ID` = your ON DUTY role ID.
   - Secret: `DISCORD_BOT_TOKEN` = the same bot token already used by the website.
5. Open **Settings → Triggers → Cron Triggers** and add the schedule `* * * * *` (once every minute).
6. Open the Worker URL followed by `/health`. It should return JSON showing the service name, number of tracked staff and the last check time.

The Worker uses the bot token only on the server side and shares the existing D1 database. It does not require message permissions or the Discord Gateway privileged intents. Keep the Worker deployed and its Cron Trigger enabled.

### Optional Discord On Duty announcements

The duty tracker can maintain one announcement per doctor in a separate Discord server. It posts a message when the linked WFMD member is observed with the ON DUTY role, stores that message ID in D1, and deletes the same message when the member is observed Off Duty. The messages are plain text and do not ping members.

1. Invite the same bot application to the second Discord server. In the target channel, grant the bot **View Channel** and **Send Messages**. It does not need Administrator, Manage Messages, Read Message History or Manage Roles to delete messages authored by itself.
2. Run `migrations/0005_duty_notifications.sql` once in the same production `wfmd-roster` D1 database used by the Worker.
3. In the `wfmd-duty-tracker` Worker, add a Production Text variable named `DUTY_NOTIFICATION_CHANNEL_ID` and set its value to the destination text channel ID.
4. Deploy the updated `duty-tracker/worker.js` source. Keep the existing `DB` binding, Discord secrets and `* * * * *` Cron Trigger.
5. Open `/health` on the Worker URL. The response should include `"notificationsEnabled": true` once the destination channel variable is configured.

The Worker stores each message's channel ID and message ID in `duty_notification_messages`. When a doctor goes Off Duty, it deletes that exact message. If the bot cannot post or delete, the scheduled run logs a notification error and retries on a later check. This remains one-minute polling, not instant Gateway event delivery.

## Updating the roster

After Cloudflare is configured, authorised members sign in using **Roster Management → Sign in with Discord**. They can add, edit and remove entries depending on their roles. Changes are saved to D1 and appear on the public roster the next time it loads.

Each roster entry should include the linked member's Discord User ID for live ON DUTY checks. To obtain it, enable Developer Mode in Discord and use **Copy User ID** on the member.

## Security and privacy

- Never put Discord client secrets, bot tokens or OAuth tokens in HTML, JavaScript, the public repository or the roster JSON.
- OAuth access and refresh tokens are stored server-side in D1. Session cookies are HttpOnly, Secure and SameSite=Lax. Editing endpoints re-check the user's Discord membership and role IDs.
- Telegram numbers on this public roster are intended to be in-character numbers only. Do not publish real telephone numbers, private contact details, patient records, prescriptions, disciplinary information or confidential staff records.
- The initial roster seeds Alex Mactavish as Chief Doctor and the other five positions as Vacant. Update these in the roster editor once the interactive deployment is configured.
- The public handbook is a summary, not a replacement for the approved full SOP. Verify Murphy's Doctor commands and keybinds against the live server configuration before treating them as authoritative.
- All treatment and medication references are fictional game-system guidance for roleplay only, not real-world medical advice.
