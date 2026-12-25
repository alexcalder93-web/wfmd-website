document.addEventListener('DOMContentLoaded',()=>{
 const toggle=document.querySelector('.mobile-toggle'),nav=document.querySelector('.main-nav');
 if(toggle&&nav)toggle.addEventListener('click',()=>{const open=nav.classList.toggle('open');toggle.setAttribute('aria-expanded',String(open));});
 const body=document.querySelector('#roster-body');
 if(body)fetch('data/roster.json').then(r=>{if(!r.ok)throw Error();return r.json();}).then(rows=>{
  body.innerHTML=rows.map(p=>`<tr><td class="rank">${esc(p.rank)}</td><td>${esc(p.name||'—')}</td><td><span class="status ${p.status==='On Duty'?'active':p.status==='Vacant'?'vacant':''}">${esc(p.status||'Not listed')}</span></td></tr>`).join('');
  const search=document.querySelector('#roster-search');if(search)search.addEventListener('input',()=>{const q=search.value.toLowerCase();[...body.rows].forEach(row=>row.hidden=!row.innerText.toLowerCase().includes(q));});
 }).catch(()=>body.innerHTML='<tr><td colspan="3">Roster could not be loaded. Check data/roster.json.</td></tr>');
});
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}