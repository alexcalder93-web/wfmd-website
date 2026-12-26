document.addEventListener("DOMContentLoaded", async () => {
  const body = document.getElementById("roster-body");
  if (!body) return;

  const editorLink = document.getElementById("roster-editor-nav");
  const loginLink = document.getElementById("roster-login");
  let roster = [];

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

  function badgeClass(value) {
    if (value === "On Duty" || value === "Active") return "active";
    if (value === "Off Duty" || value === "Inactive" || value === "Suspended" || value === "Vacant") return "vacant";
    if (value === "Unavailable") return "unavailable";
    if (value === "LOA" || value === "Semi Active") return "leave";
    return "";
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

  function formatTraining(person) {
    const completed = new Set(Array.isArray(person.trainingCompletedModules) ? person.trainingCompletedModules : []);
    const count = completed.size;
    const rows = trainingModules.map(([id, label]) => {
      const done = completed.has(id);
      return '<li class="' + (done ? "training-done" : "training-pending") + '">' +
        '<span aria-hidden="true">' + (done ? "✓" : "○") + '</span>' +
        '<span>' + escapeHtml(label) + '</span></li>';
    }).join("");
    return '<details class="roster-training"><summary><strong>' + count + ' / ' + trainingModules.length +
      '</strong><span>View checklist</span></summary><ul>' + rows + '</ul></details>';
  }

  function formatLastEdited(person) {
    const name = person.lastEditedBy || "Not recorded";
    const when = formatDateTime(person.lastEditedAt);
    return '<span class="edited-by-name">' + escapeHtml(name) + '</span>' +
      (when ? '<small class="edited-by-date">' + escapeHtml(when) + '</small>' : "");
  }

  function render(rows) {
    body.innerHTML = rows.map(person => {
      const activity = person.activityLabel || person.activity || "Not listed";
      const duty = person.dutyStatus || (person.characterName === "Vacant" ? "Vacant" : "Off Duty");
      return '<tr>' +
        '<td class="rank">' + escapeHtml(person.rank) + '</td>' +
        '<td>' + escapeHtml(person.characterName || person.name || "—") + '</td>' +
        '<td>' + escapeHtml(person.telegramNumber || "—") + '</td>' +
        '<td>' + escapeHtml(person.discordName || "—") + '</td>' +
        '<td><span class="status ' + badgeClass(person.activity) + '">' + escapeHtml(activity) + '</span></td>' +
        '<td><span class="status ' + badgeClass(duty) + '">' + escapeHtml(duty) + '</span></td>' +
        '<td class="training-progress-cell">' + formatTraining(person) + '</td>' +
        '<td>' + escapeHtml(person.assignedOffice || "Not assigned") + '</td>' +
        '<td class="roster-date-cell">' + escapeHtml(formatDate(person.joinedDepartmentAt)) + '</td>' +
        '<td class="roster-date-cell">' + escapeHtml(formatDate(person.lastPromotedAt)) + '</td>' +
        '<td class="last-edited-cell">' + formatLastEdited(person) + '</td>' +
        '<td class="last-duty-cell">' + escapeHtml(formatDateTime(person.lastOnDutyAt) || "Not recorded") + '</td>' +
        '<td class="session-count-cell">' + escapeHtml(formatDutySessions(person.dutySessionsLast7Days)) + '</td>' +
        '</tr>';
    }).join("");
  }

  function applySearch() {
    const query = (document.getElementById("roster-search")?.value || "").toLowerCase();
    const filtered = roster.filter(person => [
      person.rank, person.characterName, person.name, person.telegramNumber,
      person.discordName, person.activityLabel, person.activity, person.dutyStatus,
      person.assignedOffice, person.joinedDepartmentAt, person.lastPromotedAt,
      person.lastEditedBy, person.lastOnDutyAt, ...trainingModules.map(([, label]) => label), ...(person.trainingCompletedModules || [])
    ].join(" ").toLowerCase().includes(query));
    render(filtered);
  }

  async function fetchApiRoster() {
    const response = await fetch("/api/roster", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error("Roster API is not available.");
    return response.json();
  }

  try {
    roster = await fetchApiRoster();
  } catch {
    try {
      const response = await fetch("data/roster.json", { cache: "no-store" });
      if (!response.ok) throw new Error("Static roster is not available.");
      roster = await response.json();
    } catch {
      body.innerHTML = '<tr><td colspan="13">The roster could not be loaded.</td></tr>';
      return;
    }
  }

  applySearch();

  const search = document.getElementById("roster-search");
  if (search) search.addEventListener("input", applySearch);

  // Recheck Discord role status once per minute while the public roster is open.
  setInterval(async () => {
    try {
      roster = await fetchApiRoster();
      applySearch();
    } catch {
      // Keep the last successfully loaded roster visible during a temporary API or Discord outage.
    }
  }, 60000);

  try {
    const response = await fetch("/api/me", { credentials: "same-origin", cache: "no-store" });
    if (response.ok) {
      const account = await response.json();
      if (account.canEdit && editorLink) editorLink.hidden = false;
      if (!account.loggedIn && loginLink) loginLink.hidden = false;
    }
  } catch {
    // GitHub Pages serves the public roster only; the authenticated editor is enabled on Cloudflare Pages.
  }
});
