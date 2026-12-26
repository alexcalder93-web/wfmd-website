document.addEventListener("DOMContentLoaded", async () => {
  const $ = selector => document.querySelector(selector);
  const $$ = selector => Array.from(document.querySelectorAll(selector));

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[character]));
  }

  async function api(url, options) {
    const response = await fetch(url, Object.assign({
      credentials: "same-origin",
      cache: "no-store"
    }, options || {}));
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data;
  }

  function post(url, body) {
    return api(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  }

  function message(target, text, isError) {
    if (!target) return;
    target.textContent = text || "";
    target.classList.toggle("error", Boolean(isError));
    target.classList.toggle("success", Boolean(text) && !isError);
  }

  function formatDate(value) {
    if (!value) return "Not recorded";
    const date = new Date(String(value).slice(0, 10) + "T12:00:00Z");
    if (Number.isNaN(date.getTime())) return "Not recorded";
    return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium" }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "Not recorded";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Not recorded";
    return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function formatMonth(value) {
    if (!value || !/^[0-9]{4}-[0-9]{2}$/.test(value)) return value || "";
    const date = new Date(value + "-01T12:00:00Z");
    return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
  }

  function todayLocal() {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }

  function setPageAccess(account, level, contentId) {
    const login = $("#portal-login");
    const denied = $("#portal-denied");
    const content = document.getElementById(contentId);
    if (!account.loggedIn) {
      login.hidden = false;
      if (content) content.hidden = true;
      return false;
    }
    if ((level === "manager" && !account.canEdit) || (level === "admin" && !account.canAdmin)) {
      denied.hidden = false;
      $("#portal-account-name").textContent = "Signed in as " + (account.displayName || account.username || "Discord member") + ".";
      if (content) content.hidden = true;
      return false;
    }
    if (content) content.hidden = false;
    return true;
  }

  function statusClass(status) {
    if (["Approved", "Resolved", "Active"].includes(status)) return "success";
    if (["Pending", "Under Review", "LOA"].includes(status)) return "warning";
    if (["Rejected", "Withdrawn", "Suspended", "Critical"].includes(status)) return "danger";
    return "";
  }

  function statusTag(status) {
    return '<span class="portal-tag ' + statusClass(status) + '">' + escapeHtml(status) + '</span>';
  }

  function formData(url, body) {
    return post(url, body);
  }

  try {
    const account = await api("/api/me");
    $$(".manager-only").forEach(node => { node.hidden = !account.canEdit; });
    $$(".admin-only").forEach(node => { node.hidden = !account.canAdmin; });

    const page = document.body.dataset.portalPage;
    if (page === "management" && setPageAccess(account, "manager", "management-content")) await initManagement(account);
    if (page === "noticeboard" && setPageAccess(account, "staff", "noticeboard-content")) await initNoticeboard(account);
    if (page === "leave" && setPageAccess(account, "staff", "leave-content")) await initLeave(account);
    if (page === "certificates" && setPageAccess(account, "staff", "certificates-content")) await initCertificates(account);
    if (page === "incidents" && setPageAccess(account, "admin", "incidents-content")) await initIncidents(account);
    if (page === "doctor-of-month" && setPageAccess(account, "staff", "dotm-content")) await initDoctorOfMonth(account);
  } catch (error) {
    const denied = $("#portal-denied");
    if (denied) {
      denied.hidden = false;
      $("#portal-denied-message").textContent = error.message || "Unable to check your sign-in.";
    }
  }

  async function initManagement(account) {
    $("#management-greeting").textContent = "Signed in as " + account.displayName + ".";
    try {
      const data = await api("/api/portal/dashboard");
      $("#stat-total").textContent = data.staff.total;
      $("#stat-active").textContent = data.staff.active;
      $("#stat-semi-active").textContent = data.staff.semiActive;
      $("#stat-inactive").textContent = data.staff.inactive;
      $("#stat-suspended").textContent = data.staff.suspended;
      $("#stat-loa").textContent = data.staff.loa;
      $("#stat-pending-leave").textContent = data.pendingLeave;
      $("#stat-notices").textContent = data.noticeCount;
      if (data.canAdmin) $("#stat-incidents").textContent = data.openIncidents;
      const cycle = data.activeCycle;
      $("#dashboard-dotm").innerHTML = cycle
        ? '<div class="portal-status-line">' + statusTag(cycle.status) + '<strong>' + escapeHtml(formatMonth(cycle.month_label)) + '</strong></div><p>Doctor of the Month award round is currently in the ' + escapeHtml(cycle.status.toLowerCase()) + ' phase.</p><a class="text-link" href="doctor-of-month.html">Manage award round →</a>'
        : '<p class="portal-empty">No open Doctor of the Month round.</p><a class="text-link" href="doctor-of-month.html">Open an award round →</a>';
      $("#dashboard-activity").innerHTML = data.recentActivity.length ? data.recentActivity.map(item =>
        '<article class="portal-entry"><div class="portal-entry-head"><strong>' + escapeHtml(item.action) + '</strong><span class="portal-entry-meta">' + escapeHtml(formatDateTime(item.created_at)) + '</span></div><p>' + escapeHtml(item.target_name || "Department record") + '</p><div class="portal-entry-meta">Recorded by ' + escapeHtml(item.actor_discord_name || "WFMD Website") + '</div></article>'
      ).join("") : '<p class="portal-empty">No recent administrative activity has been recorded.</p>';
    } catch (error) {
      message($("#management-message"), error.message, true);
    }
  }

  async function initNoticeboard(account) {
    const editor = $("#notice-editor");
    editor.hidden = !account.canEdit;
    const list = $("#notice-list");
    const form = $("#notice-form");
    const canDelete = Boolean(account.canAdmin);
    let notices = [];

    function resetNoticeForm() {
      form.reset();
      $("#notice-id").value = "";
      $("#notice-form-title").textContent = "Publish a Notice";
      $("#notice-save").textContent = "Publish Notice";
      message($("#notice-message"), "", false);
    }

    function renderNotices() {
      $("#notice-count").textContent = notices.length + (notices.length === 1 ? " notice" : " notices");
      if (!notices.length) {
        list.innerHTML = '<p class="portal-empty">There are no departmental notices at present.</p>';
        return;
      }
      list.innerHTML = notices.map(item =>
        '<article class="portal-entry ' + (item.pinned ? "pinned" : "") + '">' +
          '<div class="portal-entry-head"><span class="portal-tag">' + escapeHtml(item.category) + '</span>' +
          (item.pinned ? '<span class="portal-tag warning">Pinned</span>' : '') + '</div>' +
          '<h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(item.body) + '</p>' +
          '<div class="portal-entry-meta">Posted by ' + escapeHtml(item.created_by_name) + ' · ' + escapeHtml(formatDateTime(item.created_at)) +
          (item.updated_at !== item.created_at ? ' · Updated ' + escapeHtml(formatDateTime(item.updated_at)) : '') + '</div>' +
          (account.canEdit ? '<div class="portal-status-line">' + statusTag(item.discordPostStatus || "Not posted") +
            (item.discord_posted_at ? '<span class="portal-entry-meta">Last Discord sync ' + escapeHtml(formatDateTime(item.discord_posted_at)) + '</span>' : '') +
            '</div><div class="portal-entry-actions"><button type="button" data-notice-edit="' + escapeHtml(item.id) + '">Edit notice</button>' +
            (item.discordPostStatus !== "Posted" ? '<button type="button" data-notice-publish="' + escapeHtml(item.id) + '">Publish / Retry Discord post</button>' : '') +
            (canDelete ? '<button type="button" class="danger-button" data-notice-delete="' + escapeHtml(item.id) + '">Remove notice</button>' : '') +
          '</div>' : '') +
        '</article>'
      ).join("");
    }

    async function loadNotices() {
      const data = await api("/api/portal/notices");
      notices = data.notices || [];
      renderNotices();
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      message($("#notice-message"), "Saving notice…", false);
      try {
        const result = await formData("/api/portal/notices", {
          action: "save",
          id: $("#notice-id").value,
          title: $("#notice-title").value.trim(),
          category: $("#notice-category").value,
          body: $("#notice-body").value.trim(),
          pinned: $("#notice-pinned").checked
        });
        resetNoticeForm();
        await loadNotices();
        if (result.discord && result.discord.ok) {
          message($("#notice-message"), result.discord.action === "updated"
            ? "Notice saved and the existing Discord announcement was updated."
            : "Notice saved and an announcement was posted to the WFMD Discord channel.", false);
        } else {
          message($("#notice-message"), "Notice saved on the website, but Discord posting needs attention: " +
            ((result.discord && result.discord.error) || "Unknown publishing error") +
            " Use Publish / Retry Discord post on the notice after checking the channel settings.", true);
        }
      } catch (error) {
        message($("#notice-message"), error.message, true);
      }
    });

    $("#notice-cancel").addEventListener("click", resetNoticeForm);
    list.addEventListener("click", async event => {
      const edit = event.target.closest("[data-notice-edit]");
      const remove = event.target.closest("[data-notice-delete]");
      const publish = event.target.closest("[data-notice-publish]");
      if (publish) {
        const item = notices.find(value => value.id === publish.dataset.noticePublish);
        if (!item) return;
        publish.disabled = true;
        publish.textContent = "Publishing…";
        try {
          const result = await formData("/api/portal/notices", { action: "publish", id: item.id });
          await loadNotices();
          message($("#notice-message"), result.discord && result.discord.ok
            ? "Discord announcement successfully " + (result.discord.action === "updated" ? "updated." : "published.")
            : "Discord announcement could not be published: " + ((result.discord && result.discord.error) || "Unknown error"), !(result.discord && result.discord.ok));
        } catch (error) {
          publish.disabled = false;
          publish.textContent = "Retry Discord post";
          message($("#notice-message"), error.message, true);
        }
      }
      if (edit) {
        const item = notices.find(value => value.id === edit.dataset.noticeEdit);
        if (!item) return;
        $("#notice-id").value = item.id;
        $("#notice-title").value = item.title;
        $("#notice-category").value = item.category;
        $("#notice-body").value = item.body;
        $("#notice-pinned").checked = Boolean(item.pinned);
        $("#notice-form-title").textContent = "Edit Notice";
        $("#notice-save").textContent = "Save Changes";
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (remove) {
        const item = notices.find(value => value.id === remove.dataset.noticeDelete);
        if (!item || !window.confirm("Remove the notice '" + item.title + "'?")) return;
        try {
          const result = await formData("/api/portal/notices", { action: "delete", id: item.id });
          await loadNotices();
          if (result.discordDeleted === false) {
            message($("#notice-message"), "Website notice removed, but its Discord message could not be deleted: " + (result.discordWarning || "Check the bot's channel access."), true);
          }
        } catch (error) {
          message($("#notice-message"), error.message, true);
        }
      }
    });

    try { await loadNotices(); } catch (error) { list.innerHTML = '<p class="portal-empty">' + escapeHtml(error.message) + '</p>'; }
  }

  async function initLeave(account) {
    const form = $("#leave-form");
    const list = $("#leave-list");
    let requests = [];
    let linkedStaff = null;
    $("#leave-until").min = todayLocal();

    function renderLeave() {
      $("#leave-list-title").textContent = account.canEdit ? "Department Leave Requests" : "My Leave Requests";
      if (!requests.length) {
        list.innerHTML = '<p class="portal-empty">No leave requests have been submitted.</p>';
        return;
      }
      list.innerHTML = requests.map(item => {
        const actions = item.status === "Pending"
          ? (account.canEdit
            ? '<div class="portal-entry-actions"><button type="button" data-leave-review="Approved" data-leave-id="' + escapeHtml(item.id) + '">Approve</button><button type="button" class="danger-button" data-leave-review="Rejected" data-leave-id="' + escapeHtml(item.id) + '">Reject</button></div>'
            : '<div class="portal-entry-actions"><button type="button" data-leave-withdraw="' + escapeHtml(item.id) + '">Withdraw request</button></div>')
          : "";
        return '<article class="portal-entry"><div class="portal-entry-head"><strong>' + escapeHtml(item.character_name) + '</strong>' + statusTag(item.status) + '</div>' +
          '<div class="portal-record-grid"><div><strong>Requested through</strong>' + escapeHtml(formatDate(item.requested_until)) + '</div><div><strong>Submitted</strong>' + escapeHtml(formatDateTime(item.created_at)) + '</div>' +
          '<div><strong>Reason</strong>' + escapeHtml(item.reason) + '</div>' +
          (item.reviewed_by_name ? '<div><strong>Reviewed by</strong>' + escapeHtml(item.reviewed_by_name) + '</div>' : '') +
          (item.review_note ? '<div><strong>Review note</strong>' + escapeHtml(item.review_note) + '</div>' : '') +
          '</div>' + actions + '</article>';
      }).join("");
    }

    async function loadLeave() {
      const data = await api("/api/portal/leave");
      requests = data.requests || [];
      linkedStaff = data.linkedStaff;
      if (linkedStaff) {
        $("#leave-linked-person").innerHTML = '<div class="portal-status-line"><strong>' + escapeHtml(linkedStaff.characterName) + '</strong>' + statusTag(linkedStaff.activity) + '</div><p>' + escapeHtml(linkedStaff.rank) + '</p>';
      } else {
        $("#leave-linked-person").textContent = "No roster entry is linked to this Discord account.";
        $("#leave-link-warning").hidden = false;
        form.querySelector("button[type=submit]").disabled = true;
      }
      renderLeave();
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      message($("#leave-message"), "Submitting request…", false);
      try {
        await formData("/api/portal/leave", {
          action: "create",
          requestedUntil: $("#leave-until").value,
          reason: $("#leave-reason").value.trim()
        });
        form.reset();
        message($("#leave-message"), "Your leave request has been submitted for senior review.", false);
        await loadLeave();
      } catch (error) {
        message($("#leave-message"), error.message, true);
      }
    });

    list.addEventListener("click", async event => {
      const review = event.target.closest("[data-leave-review]");
      const withdraw = event.target.closest("[data-leave-withdraw]");
      try {
        if (review) {
          const note = window.prompt("Optional review note:") || "";
          await formData("/api/portal/leave", {
            action: "review",
            id: review.dataset.leaveId,
            decision: review.dataset.leaveReview,
            reviewNote: note
          });
          await loadLeave();
        }
        if (withdraw) {
          if (!window.confirm("Withdraw this leave request?")) return;
          await formData("/api/portal/leave", { action: "withdraw", id: withdraw.dataset.leaveWithdraw });
          await loadLeave();
        }
      } catch (error) {
        message($("#leave-message"), error.message, true);
      }
    });

    try { await loadLeave(); } catch (error) { list.innerHTML = '<p class="portal-empty">' + escapeHtml(error.message) + '</p>'; }
  }

  async function initCertificates(account) {
    const editor = $("#certificate-editor");
    editor.hidden = !account.canEdit;
    const list = $("#certificate-list");
    let certificates = [];
    const roster = [];

    function renderCertificates() {
      $("#certificate-count").textContent = certificates.length + " records";
      if (!certificates.length) {
        list.innerHTML = '<p class="portal-empty">No certificates have been issued yet.</p>';
        return;
      }
      list.innerHTML = certificates.map(item =>
        '<article class="portal-certificate ' + (item.revoked_at ? "revoked" : "") + '">' +
          '<div class="eyebrow">Wild Frontier Medical Department</div>' +
          '<div class="certificate-number">' + escapeHtml(item.certificate_number) + '</div>' +
          (item.revoked_at ? '<span class="revoked-stamp">REVOKED</span>' : '') +
          '<h3>' + escapeHtml(item.title) + '</h3><p>This certifies that</p>' +
          '<div class="recipient">' + escapeHtml(item.recipient_name) + '</div>' +
          '<p>has been recognised by the Medical Department for<br><strong>' + escapeHtml(item.certificate_type) + '</strong>.</p>' +
          (item.description ? '<p>' + escapeHtml(item.description) + '</p>' : '') +
          '<hr class="portal-separator"><div class="portal-entry-meta">Issued ' + escapeHtml(formatDate(item.issue_date)) + ' · By ' + escapeHtml(item.issued_by_name) + '</div>' +
          (item.revoked_at ? '<p class="portal-entry-meta">Revoked ' + escapeHtml(formatDateTime(item.revoked_at)) + ' · ' + escapeHtml(item.revoke_reason || "No reason recorded") + '</p>' :
            (account.canAdmin ? '<div class="portal-entry-actions"><button type="button" class="danger-button" data-certificate-revoke="' + escapeHtml(item.id) + '">Revoke certificate</button></div>' : '')) +
        '</article>'
      ).join("");
    }

    async function loadCertificates() {
      const data = await api("/api/portal/certificates");
      certificates = data.certificates || [];
      renderCertificates();
    }

    if (account.canEdit) {
      const rosterData = await api("/api/roster");
      rosterData.filter(person => person.characterName && person.characterName !== "Vacant").forEach(person => {
        const option = document.createElement("option");
        option.value = person.id;
        option.textContent = person.characterName + " — " + person.rank;
        $("#certificate-recipient").appendChild(option);
      });
      $("#certificate-date").value = todayLocal();
    }

    $("#certificate-form").addEventListener("submit", async event => {
      event.preventDefault();
      message($("#certificate-message"), "Issuing certificate…", false);
      try {
        const result = await formData("/api/portal/certificates", {
          action: "issue",
          rosterId: $("#certificate-recipient").value,
          certificateType: $("#certificate-type").value,
          title: $("#certificate-title").value.trim(),
          issueDate: $("#certificate-date").value,
          description: $("#certificate-description").value.trim()
        });
        $("#certificate-form").reset();
        $("#certificate-date").value = todayLocal();
        message($("#certificate-message"), "Certificate issued: " + result.certificateNumber, false);
        await loadCertificates();
      } catch (error) {
        message($("#certificate-message"), error.message, true);
      }
    });

    list.addEventListener("click", async event => {
      const revoke = event.target.closest("[data-certificate-revoke]");
      if (!revoke) return;
      const reason = window.prompt("Reason for revoking this certificate:") || "";
      if (!window.confirm("Revoke this certificate? It will remain in the archive marked as revoked.")) return;
      try {
        await formData("/api/portal/certificates", { action: "revoke", id: revoke.dataset.certificateRevoke, reason });
        await loadCertificates();
      } catch (error) {
        message($("#certificate-message"), error.message, true);
      }
    });

    try { await loadCertificates(); } catch (error) { list.innerHTML = '<p class="portal-empty">' + escapeHtml(error.message) + '</p>'; }
  }

  async function initIncidents(account) {
    const list = $("#incident-list");
    let incidents = [];

    function resetIncidentForm() {
      $("#incident-form").reset();
      $("#incident-id").value = "";
      $("#incident-date").value = todayLocal();
      $("#incident-form-title").textContent = "Record an Incident";
      $("#incident-save").textContent = "Save Restricted Record";
      message($("#incident-message"), "", false);
    }

    function renderIncidents() {
      $("#incident-count").textContent = incidents.length + " records";
      if (!incidents.length) {
        list.innerHTML = '<p class="portal-empty">No incident records have been filed.</p>';
        return;
      }
      list.innerHTML = incidents.map(item =>
        '<article class="portal-entry"><div class="portal-entry-head"><div><strong>' + escapeHtml(item.reference_number) + '</strong><div class="portal-entry-meta">' + escapeHtml(formatDate(item.incident_date)) + ' · ' + escapeHtml(item.category) + '</div></div>' +
        '<div class="portal-status-line">' + statusTag(item.severity) + statusTag(item.status) + '</div></div>' +
        '<h3>' + escapeHtml(item.summary) + '</h3><div class="portal-record-grid"><div><strong>Staff member</strong>' + escapeHtml(item.subject_name || "Not specified") + '</div><div><strong>Reported by</strong>' + escapeHtml(item.reporter_name) + '</div><div><strong>Record opened by</strong>' + escapeHtml(item.created_by_name) + '</div><div><strong>Last updated</strong>' + escapeHtml(formatDateTime(item.updated_at)) + '</div></div>' +
        '<p><strong>Details:</strong> ' + escapeHtml(item.details) + '</p>' +
        (item.action_taken ? '<p><strong>Action taken:</strong> ' + escapeHtml(item.action_taken) + '</p>' : '') +
        (item.follow_up ? '<p><strong>Follow-up:</strong> ' + escapeHtml(item.follow_up) + '</p>' : '') +
        '<div class="portal-entry-actions"><button type="button" data-incident-edit="' + escapeHtml(item.id) + '">Edit record</button></div></article>'
      ).join("");
    }

    async function loadIncidents() {
      const [data, rosterData] = await Promise.all([api("/api/portal/incidents"), api("/api/roster")]);
      incidents = data.incidents || [];
      $("#incident-subject").innerHTML = '<option value="">Not linked to a roster entry</option>';
      rosterData.filter(person => person.characterName && person.characterName !== "Vacant").forEach(person => {
        const option = document.createElement("option");
        option.value = person.id;
        option.textContent = person.characterName + " — " + person.rank;
        $("#incident-subject").appendChild(option);
      });
      renderIncidents();
    }

    $("#incident-date").value = todayLocal();
    $("#incident-form").addEventListener("submit", async event => {
      event.preventDefault();
      message($("#incident-message"), "Saving restricted record…", false);
      const id = $("#incident-id").value;
      const record = {
        action: id ? "update" : "create",
        id,
        incidentDate: $("#incident-date").value,
        category: $("#incident-category").value,
        severity: $("#incident-severity").value,
        status: $("#incident-status").value,
        subjectRosterId: $("#incident-subject").value,
        reporterName: $("#incident-reporter").value.trim(),
        summary: $("#incident-summary").value.trim(),
        details: $("#incident-details").value.trim(),
        actionTaken: $("#incident-action").value.trim(),
        followUp: $("#incident-followup").value.trim()
      };
      try {
        const result = await formData("/api/portal/incidents", record);
        resetIncidentForm();
        message($("#incident-message"), result.referenceNumber ? "Incident recorded as " + result.referenceNumber + "." : "Incident record updated.", false);
        await loadIncidents();
      } catch (error) {
        message($("#incident-message"), error.message, true);
      }
    });

    $("#incident-reset").addEventListener("click", resetIncidentForm);
    list.addEventListener("click", event => {
      const edit = event.target.closest("[data-incident-edit]");
      if (!edit) return;
      const item = incidents.find(value => value.id === edit.dataset.incidentEdit);
      if (!item) return;
      $("#incident-id").value = item.id;
      $("#incident-date").value = item.incident_date;
      $("#incident-category").value = item.category;
      $("#incident-severity").value = item.severity;
      $("#incident-status").value = item.status;
      $("#incident-subject").value = item.subject_roster_id || "";
      $("#incident-reporter").value = item.reporter_name;
      $("#incident-summary").value = item.summary;
      $("#incident-details").value = item.details;
      $("#incident-action").value = item.action_taken || "";
      $("#incident-followup").value = item.follow_up || "";
      $("#incident-form-title").textContent = "Edit " + item.reference_number;
      $("#incident-save").textContent = "Update Restricted Record";
      $("#incident-form").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    try { await loadIncidents(); } catch (error) { list.innerHTML = '<p class="portal-empty">' + escapeHtml(error.message) + '</p>'; }
  }

  async function initDoctorOfMonth(account) {
    const archive = $("#dotm-archive");
    const managerPanel = $("#dotm-management");
    managerPanel.hidden = !account.canEdit;
    $("#dotm-month").value = todayLocal().slice(0, 7);
    let roster = [];
    let cycleData = null;

    async function loadDotm() {
      const [data, rosterData] = await Promise.all([
        api("/api/portal/doctor-of-month"),
        api("/api/roster")
      ]);
      cycleData = data;
      roster = rosterData.filter(person => person.characterName && person.characterName !== "Vacant");
      const nomineeSelect = $("#dotm-nominee");
      nomineeSelect.innerHTML = '<option value="">Select a doctor</option>';
      roster.filter(person => !data.linkedDoctor || person.id !== data.linkedDoctor.id).forEach(person => {
        const option = document.createElement("option");
        option.value = person.id;
        option.textContent = person.characterName + " — " + person.rank;
        nomineeSelect.appendChild(option);
      });

      if (data.cycle) {
        const cycle = data.cycle;
        $("#dotm-cycle-title").textContent = "Doctor of the Month — " + formatMonth(cycle.month_label);
        $("#dotm-phase").textContent = cycle.status;
        const grouped = new Map();
        (data.nominations || []).forEach(item => {
          if (!grouped.has(item.nominee_roster_id)) grouped.set(item.nominee_roster_id, { id: item.nominee_roster_id, name: item.nominee_name, reasons: [] });
          grouped.get(item.nominee_roster_id).reasons.push(item);
        });
        const candidateHtml = Array.from(grouped.values()).map(candidate =>
          '<article class="portal-entry"><h3>' + escapeHtml(candidate.name) + '</h3><div class="portal-entry-meta">' + candidate.reasons.length + ' nomination' + (candidate.reasons.length === 1 ? '' : 's') + '</div>' +
          candidate.reasons.map(item => '<p>' + escapeHtml(item.reason) + '<br><small>— ' + escapeHtml(item.nominator_name) + '</small></p>').join("") + '</article>'
        ).join("");
        $("#dotm-current").innerHTML = candidateHtml || '<p class="portal-empty">No nominations have been submitted yet.</p>';

        const canNominate = cycle.status === "Nominations" && data.linkedDoctor && !data.myNomination;
        $("#dotm-nomination-panel").hidden = !canNominate;
        if (cycle.status === "Nominations" && data.myNomination) {
          $("#dotm-nomination-panel").hidden = false;
          $("#dotm-nomination-form").hidden = true;
          $("#dotm-nomination-message").textContent = "You have already nominated " + data.myNomination.nominee_name + " for this round.";
        } else {
          $("#dotm-nomination-form").hidden = false;
        }
        if (cycle.status === "Nominations" && !data.linkedDoctor) {
          $("#dotm-current").insertAdjacentHTML("beforeend", '<p class="portal-empty">Your Discord account must be linked to your WFMD roster entry before you can nominate.</p>');
        }

        const canVote = cycle.status === "Voting" && Boolean(data.linkedDoctor);
        $("#dotm-voting-panel").hidden = !canVote;
        const candidates = Array.from(grouped.values());
        $("#dotm-candidates").innerHTML = candidates.map(candidate =>
          '<label class="portal-choice"><input type="radio" name="dotm-vote" value="' + escapeHtml(candidate.id) + '"' +
          (data.myVote && data.myVote.nominee_roster_id === candidate.id ? ' checked' : '') + '><span><strong>' + escapeHtml(candidate.name) + '</strong><small>' + candidate.reasons.length + ' nomination' + (candidate.reasons.length === 1 ? '' : 's') + '</small></span></label>'
        ).join("");
        if (data.myVote) $("#dotm-vote-message").textContent = "Your current vote is for " + data.myVote.nominee_name + ". You may change it before voting closes.";
        if (cycle.status === "Voting" && !data.linkedDoctor) {
          $("#dotm-current").insertAdjacentHTML("beforeend", '<p class="portal-empty">Your Discord account must be linked to your WFMD roster entry before you can vote.</p>');
        }

        $("#dotm-admin-actions").hidden = !account.canEdit;
        $("#dotm-start-voting").hidden = cycle.status !== "Nominations";
        $("#dotm-close-round").hidden = cycle.status !== "Voting";
        const tieGroup = $("#dotm-tie-group");
        if (tieGroup) {
          tieGroup.hidden = true;
          const totals = data.nomineeVoteCounts || [];
          if (account.canEdit && cycle.status === "Voting" && totals.length) {
            const maximum = Number(totals[0].votes);
            const leaders = totals.filter(item => Number(item.votes) === maximum);
            if (maximum > 0 && leaders.length > 1) {
              $("#dotm-tie-winner").innerHTML = '<option value="">Select the tied winner</option>' + leaders.map(item =>
                '<option value="' + escapeHtml(item.nominee_roster_id) + '">' + escapeHtml(item.nominee_name) + ' (' + Number(item.votes) + ' votes)</option>'
              ).join("");
              tieGroup.hidden = false;
            }
          }
        }
      } else {
        $("#dotm-cycle-title").textContent = "No Open Round";
        $("#dotm-phase").textContent = "Awaiting a new round";
        $("#dotm-current").textContent = "There is no active Doctor of the Month round at present.";
        $("#dotm-nomination-panel").hidden = true;
        $("#dotm-voting-panel").hidden = true;
        $("#dotm-admin-actions").hidden = true;
      }

      $("#dotm-archive").innerHTML = data.archive && data.archive.length
        ? '<div class="portal-table-wrap"><table class="portal-table"><thead><tr><th>Award Month</th><th>Recipient</th><th>Votes</th><th>Archived</th></tr></thead><tbody>' +
          data.archive.map(item => '<tr><td>' + escapeHtml(formatMonth(item.month_label)) + '</td><td><strong>' + escapeHtml(item.winner_name) + '</strong></td><td>' + Number(item.winner_vote_count) + '</td><td>' + escapeHtml(formatDate(item.closed_at)) + '</td></tr>').join("") +
          '</tbody></table></div>'
        : '<p class="portal-empty">No Doctor of the Month awards have been archived yet.</p>';
    }

    $("#dotm-cycle-form").addEventListener("submit", async event => {
      event.preventDefault();
      message($("#dotm-management-message"), "Opening nominations…", false);
      try {
        await formData("/api/portal/doctor-of-month", { action: "createCycle", monthKey: $("#dotm-month").value });
        message($("#dotm-management-message"), "Nomination round opened.", false);
        await loadDotm();
      } catch (error) {
        message($("#dotm-management-message"), error.message, true);
      }
    });

    $("#dotm-nomination-form").addEventListener("submit", async event => {
      event.preventDefault();
      message($("#dotm-nomination-message"), "Submitting nomination…", false);
      try {
        await formData("/api/portal/doctor-of-month", {
          action: "nominate",
          nomineeRosterId: $("#dotm-nominee").value,
          reason: $("#dotm-reason").value.trim()
        });
        message($("#dotm-nomination-message"), "Your nomination has been recorded.", false);
        await loadDotm();
      } catch (error) {
        message($("#dotm-nomination-message"), error.message, true);
      }
    });

    $("#dotm-vote-form").addEventListener("submit", async event => {
      event.preventDefault();
      const selected = $('input[name="dotm-vote"]:checked');
      if (!selected) {
        message($("#dotm-vote-message"), "Select a nominated doctor before voting.", true);
        return;
      }
      message($("#dotm-vote-message"), "Recording vote…", false);
      try {
        await formData("/api/portal/doctor-of-month", { action: "vote", nomineeRosterId: selected.value });
        message($("#dotm-vote-message"), "Your vote has been recorded.", false);
        await loadDotm();
      } catch (error) {
        message($("#dotm-vote-message"), error.message, true);
      }
    });

    $("#dotm-start-voting").addEventListener("click", async () => {
      if (!cycleData || !cycleData.cycle || !window.confirm("Close nominations and open voting for " + formatMonth(cycleData.cycle.month_label) + "?")) return;
      try {
        await formData("/api/portal/doctor-of-month", { action: "startVoting", cycleId: cycleData.cycle.id });
        await loadDotm();
      } catch (error) {
        message($("#dotm-management-message"), error.message, true);
      }
    });

    $("#dotm-close-round").addEventListener("click", async () => {
      if (!cycleData || !cycleData.cycle || !window.confirm("Close voting and archive the Doctor of the Month result?")) return;
      const chosenWinner = $("#dotm-tie-winner") && !$("#dotm-tie-group").hidden ? $("#dotm-tie-winner").value : "";
      try {
        const result = await formData("/api/portal/doctor-of-month", {
          action: "closeCycle",
          cycleId: cycleData.cycle.id,
          winnerRosterId: chosenWinner
        });
        message($("#dotm-management-message"), result.winnerName + " has been archived as Doctor of the Month.", false);
        await loadDotm();
      } catch (error) {
        message($("#dotm-management-message"), error.message, true);
      }
    });

    try { await loadDotm(); } catch (error) { $("#dotm-current").textContent = error.message; }
  }
});
