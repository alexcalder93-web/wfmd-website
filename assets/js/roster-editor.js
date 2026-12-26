document.addEventListener("DOMContentLoaded", async () => {
  const authPanel = document.getElementById("auth-panel");
  const deniedPanel = document.getElementById("denied-panel");
  const editorPanel = document.getElementById("editor-panel");
  const authMessage = document.getElementById("auth-message");
  const form = document.getElementById("roster-form");
  const formMessage = document.getElementById("form-message");
  const rowsBody = document.getElementById("editor-roster-body");
  const activitySelect = document.getElementById("activity");
  const loaGroup = document.getElementById("loa-date-group");
  const loaDate = document.getElementById("loa-end-date");
  const trainingInputs = Array.from(document.querySelectorAll("[data-training-id]"));
  let canDelete = false;
  let entries = [];

  const trainingModules = [
    ["orientation", "Department orientation and chain of command"],
    ["roleplay", "Roleplay foundations and communication"],
    ["equipment", "Medical equipment and supplies"],
    ["duty_dispatch", "Duty, dispatch and scene management"],
    ["patient_assessment", "Patient reception, consent and assessment"],
    ["examination_grimoire", "Murphy’s Doctor examination and grimoire"],
    ["treatment_prescriptions", "Treatment form and prescriptions"],
    ["injury_surgery", "Injury treatment and surgery"],
    ["burns_illness_environment", "Burns, illness and environmental conditions"],
    ["poisoning_medicine_control", "Poisoning, overdose and medicine control"],
    ["coma_revival_dispensary", "Coma, revival and dispensary care"],
    ["exceptional_procedures", "Surgery and exceptional procedures"],
    ["recovery_aftercare", "Recovery, discharge and aftercare"],
    ["records_confidentiality", "Records, prescriptions and confidentiality"],
    ["death_professional_review", "Death handling and professional review"]
  ];

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
  }

  function formatDutySessions(value) {
    if (value === null || value === undefined) return "Not tracked";
    const count = Number(value) || 0;
    return count + " / 3";
  }

  function formatDate(value) {
    if (!value) return "Not recorded";
    const date = new Date(String(value).slice(0, 10) + "T12:00:00Z");
    if (Number.isNaN(date.getTime())) return "Not recorded";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      dateStyle: "medium"
    }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  async function requestJson(url, options) {
    const response = await fetch(url, Object.assign({
      credentials: "same-origin",
      cache: "no-store"
    }, options || {}));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data;
  }

  function message(target, text, isError) {
    target.textContent = text || "";
    target.classList.toggle("error", Boolean(isError));
    target.classList.toggle("success", Boolean(text) && !isError);
  }

  function toggleLoaField() {
    const selected = activitySelect.value === "LOA";
    loaGroup.hidden = !selected;
    loaDate.required = selected;
    if (!selected) loaDate.value = "";
  }

  function setTrainingChecklist(completedModules) {
    const completed = new Set(Array.isArray(completedModules) ? completedModules : []);
    trainingInputs.forEach(input => {
      input.checked = completed.has(input.dataset.trainingId);
    });
    updateTrainingProgress();
  }

  function updateTrainingProgress() {
    const completed = trainingInputs.filter(input => input.checked).length;
    const counter = document.getElementById("training-progress-count");
    if (counter) counter.textContent = completed + " / " + trainingModules.length + " completed";
  }

  function resetForm() {
    form.reset();
    document.getElementById("record-id").value = "";
    activitySelect.value = "Active";
    document.getElementById("assigned-office").value = "";
    document.getElementById("joined-department-at").value = "";
    document.getElementById("last-promoted-at").value = "";
    setTrainingChecklist([]);
    document.getElementById("form-heading").textContent = "Add Doctor";
    document.getElementById("save-record").textContent = "Save Roster Entry";
    toggleLoaField();
    message(formMessage, "", false);
  }

  function renderEntries() {
    if (!entries.length) {
      rowsBody.innerHTML = '<tr><td colspan="11">No roster entries have been added.</td></tr>';
      return;
    }

    rowsBody.innerHTML = entries.map(person => {
      const activity = person.activityLabel || person.activity;
      const duty = person.dutyStatus || "Off Duty";
      const trainingCount = Array.isArray(person.trainingCompletedModules) ? person.trainingCompletedModules.length : 0;
      const actions = '<button class="text-action" type="button" data-edit="' + escapeHtml(person.id) + '">Edit</button>' +
        (canDelete ? '<button class="text-action danger-text" type="button" data-delete="' + escapeHtml(person.id) + '">Remove</button>' : "");
      return '<tr>' +
        '<td><strong>' + escapeHtml(person.characterName) + '</strong><small>' + escapeHtml(person.rank) + '</small></td>' +
        '<td>' + escapeHtml(activity) + '</td>' +
        '<td>' + escapeHtml(duty) + '</td>' +
        '<td class="session-count-cell">' + trainingCount + ' / ' + trainingModules.length + '</td>' +
        '<td>' + escapeHtml(person.assignedOffice || "Not assigned") + '</td>' +
        '<td class="roster-date-cell">' + escapeHtml(formatDate(person.joinedDepartmentAt)) + '</td>' +
        '<td class="roster-date-cell">' + escapeHtml(formatDate(person.lastPromotedAt)) + '</td>' +
        '<td class="last-edited-cell">' + escapeHtml(person.lastEditedBy || "Not recorded") +
          (person.lastEditedAt ? '<small class="edited-by-date">' + escapeHtml(formatDateTime(person.lastEditedAt)) + '</small>' : '') + '</td>' +
        '<td class="last-duty-cell">' + escapeHtml(formatDateTime(person.lastOnDutyAt) || "Not recorded") + '</td>' +
        '<td class="session-count-cell">' + escapeHtml(formatDutySessions(person.dutySessionsLast7Days)) + '</td>' +
        '<td class="action-cell">' + actions + '</td>' +
        '</tr>';
    }).join("");
  }

  async function loadEntries() {
    entries = await requestJson("/api/roster");
    renderEntries();
  }

  async function logout() {
    try {
      await requestJson("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "roster.html";
    }
  }

  document.getElementById("logout").addEventListener("click", logout);
  document.getElementById("logout-denied").addEventListener("click", logout);
  document.getElementById("add-record").addEventListener("click", () => {
    resetForm();
    document.getElementById("character-name").focus();
  });
  document.getElementById("cancel-edit").addEventListener("click", resetForm);
  activitySelect.addEventListener("change", toggleLoaField);
  trainingInputs.forEach(input => input.addEventListener("change", updateTrainingProgress));

  rowsBody.addEventListener("click", async event => {
    const editButton = event.target.closest("[data-edit]");
    const deleteButton = event.target.closest("[data-delete]");

    if (editButton) {
      const person = entries.find(item => item.id === editButton.dataset.edit);
      if (!person) return;
      document.getElementById("record-id").value = person.id;
      document.getElementById("character-name").value = person.characterName || "";
      document.getElementById("rank").value = person.rank || "";
      document.getElementById("telegram-number").value = person.telegramNumber || "";
      document.getElementById("discord-name").value = person.discordName || "";
      document.getElementById("discord-user-id").value = person.discordUserId || "";
      document.getElementById("assigned-office").value = person.assignedOffice || "";
      document.getElementById("joined-department-at").value = person.joinedDepartmentAt || "";
      document.getElementById("last-promoted-at").value = person.lastPromotedAt || "";
      setTrainingChecklist(person.trainingCompletedModules || []);
      activitySelect.value = person.activity || "Active";
      loaDate.value = person.loaEndDate || "";
      document.getElementById("form-heading").textContent = "Edit Doctor";
      document.getElementById("save-record").textContent = "Update Roster Entry";
      toggleLoaField();
      message(formMessage, "Editing " + person.characterName + ".", false);
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (deleteButton) {
      const person = entries.find(item => item.id === deleteButton.dataset.delete);
      if (!person || !window.confirm("Remove " + person.characterName + " from the public roster?")) return;
      try {
        await requestJson("/api/roster", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "delete", id: person.id })
        });
        await loadEntries();
        resetForm();
        message(formMessage, "Roster entry removed.", false);
      } catch (error) {
        message(formMessage, error.message, true);
      }
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message(formMessage, "Saving roster entry…", false);

    const record = {
      id: document.getElementById("record-id").value || undefined,
      characterName: document.getElementById("character-name").value.trim(),
      rank: document.getElementById("rank").value,
      telegramNumber: document.getElementById("telegram-number").value.trim(),
      discordName: document.getElementById("discord-name").value.trim(),
      discordUserId: document.getElementById("discord-user-id").value.trim(),
      activity: activitySelect.value,
      loaEndDate: activitySelect.value === "LOA" ? loaDate.value : "",
      assignedOffice: document.getElementById("assigned-office").value.trim(),
      joinedDepartmentAt: document.getElementById("joined-department-at").value,
      lastPromotedAt: document.getElementById("last-promoted-at").value,
      trainingCompletedModules: trainingInputs.filter(input => input.checked).map(input => input.dataset.trainingId)
    };

    try {
      await requestJson("/api/roster", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "save", record })
      });
      await loadEntries();
      resetForm();
      message(formMessage, "Roster entry saved successfully. Your name has been recorded as the last editor.", false);
    } catch (error) {
      message(formMessage, error.message, true);
    }
  });

  try {
    const account = await requestJson("/api/me");
    if (!account.loggedIn) {
      authPanel.hidden = false;
      const diagnosticMessages = {
        "session_cookie_not_received": "The browser did not send the WFMD session cookie to Cloudflare. This usually means the login started and finished on different website addresses, or cookies are being blocked.",
        "session_not_found_in_database": "The browser sent its session cookie, but the D1 database could not find the matching login session. Check that the Pages production DB binding points to the same wfmd-roster database used by the OAuth callback.",
        "discord_token_refresh_failed": "The session was found in D1, but Discord rejected the saved refresh token. Check the Discord Client ID and Client Secret in Production secrets.",
        "discord_profile_rejected_token": "The session was found, but Discord rejected its saved access token. The session may need to be refreshed by signing in again.",
        "discord_guild_membership_not_found": "Discord could not find your account as a member of the configured WFMD server. Check DISCORD_GUILD_ID and guild membership.",
        "discord_member_lookup_failed_401": "Discord rejected the membership lookup as unauthorised. Sign out, revoke the old WFMD Website authorisation in Discord User Settings → Authorised Apps, then sign in again.",
        "discord_member_lookup_failed_403": "Discord denied access to the membership lookup. The current login may not have granted guilds.members.read. Sign out, revoke the old WFMD Website authorisation in Discord User Settings → Authorised Apps, then sign in again and approve the requested access.",
        "discord_member_lookup_failed_429": "Discord rate-limited the membership lookup. The site now caches role checks and will honour Discord's cooldown. Wait for the cooldown, then reload and sign in again.",
        "discord_member_lookup_rate_limited": "Discord rate-limited the member lookup. The site now caches role checks and will honour Discord's cooldown. Wait for the cooldown, then reload and sign in again.",
        "discord_member_cache_not_ready": "The Discord role cache table is missing. Run migrations/0002_discord_member_cache.sql in the wfmd-roster D1 database, then redeploy.",
        "missing_discord_bot_token": "DISCORD_BOT_TOKEN is missing from Cloudflare Production secrets.",
        "discord_bot_token_rejected": "Discord rejected the bot token. Check DISCORD_BOT_TOKEN in Cloudflare Production secrets.",
        "discord_bot_forbidden": "Discord denied the bot's member lookup. Check that the WFMD Website bot is still installed in your server.",
        "discord_member_lookup_failed_unknown": "Discord member lookup failed unexpectedly. Check Cloudflare Pages Function logs.",
        "discord_member_lookup_failed_500": "Discord returned a server error while checking your WFMD membership. Try again shortly.",
        "discord_member_lookup_failed_502": "Discord returned a gateway error while checking your WFMD membership. Try again shortly.",
        "discord_member_lookup_failed_503": "Discord is temporarily unavailable while checking your WFMD membership. Try again shortly.",
        "discord_member_lookup_failed_": "Discord returned an unexpected error while checking your WFMD membership. Check the HTTP status shown in the diagnostic code.",
        "discord_member_lookup_failed": "Discord could not return your WFMD server membership. Check the OAuth scope guilds.members.read and the Cloudflare Function logs.",
        "discord_api_unreachable": "Cloudflare could not reach the Discord API. Try again shortly.",
        "missing_database_binding": "The Production D1 binding named DB is not available to this Pages Function.",
        "missing_discord_guild_id": "DISCORD_GUILD_ID is missing from the Production environment.",
        "session_check_failed": "The session check failed unexpectedly. Check the Cloudflare Pages Function logs.",
        "session_not_restored": "The website could not restore the saved login session."
      };
      const oauthMessages = {
        "not-in-server": "Your Discord account must be a member of the WFMD Discord server.",
        "state-error": "Discord sign-in expired. Please try again.",
        "token-error": "Discord sign-in could not be completed. Please try again.",
        "cancelled": "Discord sign-in was cancelled.",
        "user-error": "Discord account details could not be retrieved.",
        "missing-scope": "Discord did not grant guilds.members.read. Sign out, revoke the WFMD Website authorisation in Discord User Settings → Authorised Apps, then sign in again and approve the requested access.",
        "missing-identify-scope": "Discord did not grant the identify scope. Revoke the WFMD Website authorisation and sign in again."
      };
      const errorCode = account.authError || "";
      const oauthCode = new URLSearchParams(window.location.search).get("auth") || "";
      if (errorCode) {
        authMessage.textContent = diagnosticMessages[errorCode] ||
          "Login session could not be restored (" + errorCode + ").";
      } else if (oauthCode && oauthCode !== "success") {
        authMessage.textContent = oauthMessages[oauthCode] || "";
      } else if (oauthCode === "success") {
        authMessage.textContent = "Discord approved the login, but the website could not restore your session. Check that you are using the stable Cloudflare Pages address and that the Production D1 binding named DB is active.";
      }
      return;
    }

    if (!account.canEdit) {
      deniedPanel.hidden = false;
      document.getElementById("signed-in-as").textContent = "Signed in as " + account.displayName + ".";
      return;
    }

    canDelete = Boolean(account.canDelete);
    authPanel.hidden = true;
    deniedPanel.hidden = true;
    editorPanel.hidden = false;
    document.getElementById("editor-user").textContent =
      "Signed in as " + account.displayName + (canDelete ? " · roster editor and administrator" : " · roster editor");
    await loadEntries();
    toggleLoaField();
    updateTrainingProgress();
  } catch (error) {
    authPanel.hidden = false;
    authMessage.textContent = "The secure editor backend is not available on this host yet. Deploy this repository to Cloudflare Pages and complete the Discord and database configuration first.";
  }
});
