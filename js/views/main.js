// MAIN — choose a mercenary company.
import * as store from '../store.js';
import { deriveCampaign, loggedSorties } from '../rules.js';
import { esc, fmt, emblemHTML, promptBox, dateStr } from '../ui.js';
import { deleteCompanyFlow } from './company.js';

export function render(params, app) {
  const s = store.getState();
  const cards = s.companies
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((co) => {
      const camps = store.sortedCampaigns(co.id);
      const active = camps.find((c) => c.status === 'active');
      const done = camps.filter((c) => c.status === 'complete').length;
      let line2 = 'NO CAMPAIGNS ON FILE';
      let wc = '';
      if (active) {
        const d = deriveCampaign(active);
        line2 = `ACTIVE: ${esc(active.name).toUpperCase()}`;
        wc = `WARCHEST ${fmt(d.balance)} SP · ${loggedSorties(active).length} SORTIES`;
      } else if (camps.length) {
        const d = deriveCampaign(camps[0]);
        line2 = `LAST: ${esc(camps[0].name).toUpperCase()}`;
        wc = `WARCHEST ${fmt(d.balance)} SP`;
      }
      return `<div class="co-card">
        <button class="co-open" data-href="#/company/${co.id}" type="button" aria-label="Open ${esc(co.name)}">
        <div class="bezel"><div class="lcd">
          ${emblemHTML(co)}
          <div style="min-width:0">
            <div class="co-name">${esc(co.name).toUpperCase()}</div>
            <div class="co-meta">${line2}<br>${wc || '&nbsp;'}</div>
          </div>
        </div></div></button>
        <div class="plate"><span class="led ${active ? 'good' : 'off'}"></span><span class="grow">${camps.length} CAMPAIGN${camps.length === 1 ? '' : 'S'} · ${done} COMPLETE</span>
          <button class="bigkey reset tiny" data-act="delCompany" data-id="${co.id}" type="button" aria-label="Delete ${esc(co.name)}"><span>DELETE</span></button></div>
      </div>`;
    })
    .join('');

  return {
    crumbs: [{ label: 'MAIN', href: '#/' }],
    html: `<div class="bezel"><div class="lcd lcd-pane" data-scroll="main">
      <div class="splash">
        <div class="logo">A.C.E.S.</div>
        <div class="sub">ADVANCED COMBAT ENGAGEMENT SYSTEM</div>
        <div class="typed">MERCENARY COMPANY RECORDS · ${dateStr(Date.now())} · SELECT A COMPANY</div>
      </div>
      <div class="h2">MERCENARY COMPANIES <span class="r">${s.companies.length} ON FILE</span></div>
      <div class="co-grid">
        ${cards}
        <button class="co-card new" data-act="newCompany" type="button">
          <div class="bezel"><div class="lcd"><span>+</span> NEW COMPANY</div></div>
          <div class="plate"><span>REGISTER A MERCENARY UNIT</span><span class="led off"></span></div>
        </button>
      </div>
    </div></div>`,
    actions: {
      async delCompany(el) {
        const co = store.company(el.dataset.id);
        if (co) await deleteCompanyFlow(co);
      },
      async newCompany() {
        const name = await promptBox('NEW COMPANY', 'COMPANY NAME', '', { placeholder: "e.g. Somerset Strikers" });
        if (!name) return;
        const co = store.addCompany(name);
        app.go(`#/company/${co.id}`);
      },
    },
  };
}
