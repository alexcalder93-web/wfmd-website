document.addEventListener("DOMContentLoaded", () => {
  const search = document.getElementById("library-search");
  const cards = Array.from(document.querySelectorAll("[data-library-card]"));
  const filters = Array.from(document.querySelectorAll("[data-library-filter]"));
  const count = document.getElementById("library-result-count");
  const empty = document.getElementById("library-no-results");
  if (!cards.length) return;

  let activeFilter = "all";

  function applyFilters() {
    const query = (search?.value || "").trim().toLocaleLowerCase();
    let visible = 0;

    cards.forEach(card => {
      const categoryMatch = activeFilter === "all" || card.dataset.category === activeFilter;
      const searchable = (card.textContent + " " + (card.dataset.keywords || "")).toLocaleLowerCase();
      const searchMatch = !query || searchable.includes(query);
      const show = categoryMatch && searchMatch;
      card.hidden = !show;
      if (show) visible += 1;
    });

    if (count) count.textContent = "Showing " + visible + " of " + cards.length + " references";
    if (empty) empty.hidden = visible !== 0;
  }

  filters.forEach(button => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.libraryFilter || "all";
      filters.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
      applyFilters();
    });
  });

  if (search) search.addEventListener("input", applyFilters);
  applyFilters();
});
