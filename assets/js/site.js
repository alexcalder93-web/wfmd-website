document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.querySelector('.mobile-toggle');
  const nav = document.querySelector('.main-nav');

  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  const body = document.querySelector('#roster-body');
  if (!body) return;

  fetch('data/roster.json')
    .then(response => {
      if (!response.ok) throw new Error('Roster data could not be loaded.');
      return response.json();
    })
    .then(rows => {
      body.innerHTML = rows.map(person => {
        const status = person.status || 'Not listed';
        const statusClass = status === 'On Duty' ? 'active' : status === 'Vacant' ? 'vacant' : '';
        return '<tr><td class="rank">' + esc(person.rank) + '</td><td>' +
          esc(person.name || '—') + '</td><td><span class="status ' + statusClass + '">' +
          esc(status) + '</span></td></tr>';
      }).join('');

      const search = document.querySelector('#roster-search');
      if (search) {
        search.addEventListener('input', () => {
          const query = search.value.toLowerCase();
          [...body.rows].forEach(row => {
            row.hidden = !row.innerText.toLowerCase().includes(query);
          });
        });
      }
    })
    .catch(() => {
      body.innerHTML = '<tr><td colspan="3">Roster could not be loaded. Check data/roster.json.</td></tr>';
    });
});

function esc(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}
