document.addEventListener("DOMContentLoaded", async () => {
  const body = document.getElementById("roster-body");
  if (!body) return;

  const editorLink = document.getElementById("roster-editor-nav");
  const loginLink = document.getElementById("roster-login");
  let roster = [];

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

  function formatLastOnDuty(value) {
    if (!value) return "Not recorded";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Not recorded";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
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
        '<td class="last-duty-cell">' + escapeHtml(formatLastOnDuty(person.lastOnDutyAt)) + '</td>' +
        '<td class="session-count-cell">' + escapeHtml(formatDutySessions(person.dutySessionsLast7Days)) + '</td>' +
        '</tr>';
    }).join("");
  }

  function applySearch() {
    const query = (document.getElementById("roster-search")?.value || "").toLowerCase();
    const filtered = roster.filter(person => [
      person.rank, person.characterName, person.name, person.telegramNumber,
      person.discordName, person.activityLabel, person.activity, person.dutyStatus, person.lastOnDutyAt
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
      body.innerHTML = '<tr><td colspan="8">The roster could not be loaded.</td></tr>';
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
