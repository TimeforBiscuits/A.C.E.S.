// CAMPAIGN STATS — this campaign, plus company-wide cumulative stats.
import * as store from '../store.js';
import { deriveCampaign, loggedSorties, KILL_TYPES, killSum, num, pilotLabel, unitLabel, DIFFICULTY } from '../rules.js';
import { esc, fmt, signed, dateStr } from '../ui.js';
import { companyTotals } from './company.js';

function killBoard(k, title) {
  return `<div class="kill-board">${KILL_TYPES.map((t) => `<div class="readout"><div class="k">${t.label}</div><div class="v">${num(k[t.key])}</div></div>`).join('')}</div>`;
}

/** Earnings per sortie as a single-series bar chart around a zero line. */
function earningsChart(rows) {
  if (!rows.length) return '<div class="hint">LOG A SORTIE TO CHART EARNINGS.</div>';
  const vals = rows.map((r) => r.acc.earnings);
  const max = Math.max(1, ...vals.map((v) => Math.max(0, v)));
  const min = Math.min(0, ...vals);
  const range = max - min || 1;
  const zeroPct = (max / range) * 100; // distance from top
  const cols = rows
    .map((r) => {
      const v = r.acc.earnings;
      const h = (Math.abs(v) / range) * 100;
      const style = v >= 0 ? `bottom:${100 - zeroPct}%;height:${h}%` : `top:${zeroPct}%;height:${h}%`;
      const tip = `SORTIE ${esc(r.sortie.number)} · ${signed(v)} SP · WARCHEST ${fmt(r.balance)}`;
      return `<div class="col" data-tip="${tip}" tabindex="0" aria-label="${tip}"><i class="${v >= 0 ? 'pos' : 'neg'}" style="${style}"></i></div>`;
    })
    .join('');
  return `<div class="chart" data-chart><div class="zero" style="top:${zeroPct}%"></div>${cols}</div>
    <div class="chart-x">${rows.map((r) => `<span>${esc(r.sortie.number)}</span>`).join('')}</div>`;
}

export function render(ctx) {
  const { c, d, co } = ctx;
  const t = d.tallies;
  const logged = loggedSorties(c);
  const purchases = c.ledger.filter((l) => l.kind === 'purchase');
  const sales = c.ledger.filter((l) => l.kind === 'sale');

  const pilotRows = c.pilots
    .map((p) => ({ p, v: d.pilotView[p.id] }))
    .sort((a, b) => killSum(b.v.kills) - killSum(a.v.kills) || b.v.mvp - a.v.mvp)
    .map(({ p, v }) => `<tr class="clickable" data-href="#/campaign/${c.id}/pilots/${p.id}">
      <td>${esc(pilotLabel(p)).toUpperCase()}${v.status === 'kia' ? ' <span class="tag">KIA</span>' : ''}</td>
      <td class="n">${v.sorties}</td>${KILL_TYPES.map((k) => `<td class="n">${v.kills[k.key] || '·'}</td>`).join('')}
      <td class="n">${killSum(v.kills)}</td><td class="n">${v.unitDestroyed}</td><td class="n">${v.mvp}</td><td class="n">+${fmt(v.spFromSorties)}</td></tr>`)
    .join('');

  const unitRows = c.units
    .map((u) => ({ u, st: d.unitState[u.id] }))
    .filter((x) => x.st.fielded)
    .sort((a, b) => killSum(b.st.kills) - killSum(a.st.kills) || b.st.fielded - a.st.fielded)
    .slice(0, 10)
    .map(({ u, st }) => `<tr><td>${esc(unitLabel(u)).toUpperCase()}${st.status !== 'active' ? ` <span class="tag">${st.status.toUpperCase()}</span>` : ''}</td><td class="n">${st.fielded}</td><td class="n">${killSum(st.kills)}</td><td class="n">${st.destroyedCount}</td></tr>`)
    .join('');

  const camps = store.campaignsOf(co.id).sort((a, b) => a.createdAt - b.createdAt);
  let cumulative = '';
  if (camps.length > 1) {
    const ct = companyTotals(co.id);
    const perCamp = camps
      .map((x) => {
        const xd = deriveCampaign(x);
        return `<tr class="clickable" data-href="#/campaign/${x.id}/stats"><td>${esc(x.name).toUpperCase()}${x.id === c.id ? ' ◀' : ''}</td><td>${DIFFICULTY[x.difficulty]?.label || ''}</td>
          <td class="n">${loggedSorties(x).length}</td><td class="n">${xd.tallies.wins}-${xd.tallies.losses}</td><td class="n">${killSum(xd.tallies.enemy)}</td>
          <td class="n">${killSum(xd.tallies.friendlyLost)}</td><td class="n">${signed(xd.tallies.earnings)}</td><td class="n">${fmt(xd.balance)}</td></tr>`;
      })
      .join('');
    cumulative = `<div class="h2" style="margin-top:28px">COMPANY CUMULATIVE <span class="r">${camps.length} CAMPAIGNS · ${esc(co.name).toUpperCase()}</span></div>
      <div class="stat-grid">
        <div class="readout"><div class="k">SORTIES</div><div class="v">${ct.sorties}</div><div class="s">${ct.wins}W · ${ct.losses}L</div></div>
        <div class="readout"><div class="k">NET EARNINGS</div><div class="v">${fmt(ct.earnings)}</div><div class="s">SP</div></div>
        <div class="readout"><div class="k">SP TO PILOTS</div><div class="v">${fmt(ct.payout)}</div><div class="s">INCL. MVP BONUSES</div></div>
        <div class="readout"><div class="k">PILOT CASUALTIES</div><div class="v">${ct.kia}</div><div class="s">KIA · ${ct.wounded} WOUNDINGS</div></div>
      </div>
      <div class="h3">ENEMY DESTROYED — ALL CAMPAIGNS</div>${killBoard(ct.enemy)}
      <div class="h3">FRIENDLY UNITS DESTROYED (SALVAGED + LOST) — ALL CAMPAIGNS</div>${killBoard(ct.destroyed)}
      <div class="h3">FRIENDLY UNITS LOST FOR GOOD — ALL CAMPAIGNS</div>${killBoard(ct.lost)}
      <div class="h3">BY CAMPAIGN</div>
      <table class="tbl"><tr><th>CAMPAIGN</th><th>DIFF.</th><th class="n">SORTIES</th><th class="n">W-L</th><th class="n">KILLS</th><th class="n">LOST</th><th class="n">EARNINGS</th><th class="n">WARCHEST</th></tr>${perCamp}</table>`;
  }

  const html = `<div class="toolbar"><span class="plate">CAMPAIGN STATISTICS · ${logged.length} SORTIES LOGGED${c.status === 'complete' ? ' · FINAL' : ''}</span></div>
    <div class="bezel"><div class="lcd lcd-pane" data-scroll="stats">
      ${c.status === 'complete' ? `<div class="logged-banner"><span class="stamp">FINAL</span><span class="small">CAMPAIGN COMPLETED ${dateStr(c.completedAt)} · RECORDS FROZEN AS OF THE LAST LOGGED SORTIE.</span><button class="lbtn sm" data-act="pdf" style="margin-left:auto">PDF REPORT</button></div>` : ''}
      <div class="h2">THIS CAMPAIGN</div>
      <div class="stat-grid">
        <div class="readout"><div class="k">SORTIES</div><div class="v">${logged.length}</div><div class="s">${t.wins} VICTORIES · ${t.losses} DEFEATS</div></div>
        <div class="readout"><div class="k">TOTAL INCOME</div><div class="v">${fmt(t.income)}</div><div class="s">SP</div></div>
        <div class="readout"><div class="k">TOTAL EXPENSES</div><div class="v">${fmt(t.expenses)}</div><div class="s">SP</div></div>
        <div class="readout"><div class="k">NET EARNINGS</div><div class="v">${signed(t.earnings)}</div><div class="s">SP</div></div>
        <div class="readout"><div class="k">SP EARNED BY PILOTS</div><div class="v">${fmt(t.payout + t.mvpBonus)}</div><div class="s">${fmt(t.mvpBonus)} FROM MVP BONUSES</div></div>
        <div class="readout"><div class="k">WARCHEST</div><div class="v">${fmt(d.balance)}</div><div class="s">FROM ${fmt(c.startingWarchest)} (${signed(d.balance - num(c.startingWarchest))})</div></div>
        <div class="readout"><div class="k">UNITS BOUGHT / SOLD</div><div class="v">${purchases.length} / ${sales.length}</div><div class="s">${fmt(-purchases.reduce((a, l) => a + num(l.amount), 0))} SP SPENT</div></div>
        <div class="readout"><div class="k">NAMED PILOT CASUALTIES</div><div class="v">${t.namedKIA}<small> KIA</small></div><div class="s">${t.namedWounded} WOUNDINGS · ${t.genericCasualties} CREW LOST/WND</div></div>
      </div>

      <div class="h2">ENEMY DESTROYED <span class="r">${killSum(t.enemy)} TOTAL</span></div>
      ${killBoard(t.enemy)}
      <div class="h2">FRIENDLY UNITS DESTROYED <span class="r">${killSum(t.friendlyDestroyed)} TOTAL · ${killSum(t.friendlyLost)} LOST FOR GOOD</span></div>
      ${killBoard(t.friendlyDestroyed)}
      <div class="hint">Destroyed counts every unit knocked out (most are salvaged and repaired). Lost for good = truly destroyed: ${KILL_TYPES.filter((k) => t.friendlyLost[k.key]).map((k) => t.friendlyLost[k.key] + ' ' + k.short).join(' · ') || 'NONE'}.</div>

      <div class="h2">EARNINGS PER SORTIE <span class="r">SP · HOVER/TAP A BAR</span></div>
      ${earningsChart(d.rows)}

      <div class="h2">PILOT LEADERBOARD</div>
      ${pilotRows ? `<table class="tbl"><tr><th>PILOT</th><th class="n">SORT.</th>${KILL_TYPES.map((k) => `<th class="n">${k.short}</th>`).join('')}<th class="n">KILLS</th><th class="n">DEATHS</th><th class="n">MVP</th><th class="n">SP</th></tr>${pilotRows}</table>` : '<div class="hint">NO PILOTS.</div>'}

      <div class="h2">UNIT SERVICE <span class="r">TOP 10 BY KILLS</span></div>
      ${unitRows ? `<table class="tbl"><tr><th>UNIT</th><th class="n">SORTIES</th><th class="n">KILLS (BY NAMED PILOTS)</th><th class="n">DESTROYED</th></tr>${unitRows}</table>` : '<div class="hint">NO UNITS HAVE BEEN FIELDED YET.</div>'}
      ${cumulative}
    </div></div>`;

  return {
    html,
    after(root) {
      const chart = root.querySelector('[data-chart]');
      if (!chart) return;
      let tip;
      const show = (col) => {
        chart.querySelectorAll('.col').forEach((x) => x.classList.toggle('hot', x === col));
        tip?.remove();
        if (!col) return;
        tip = document.createElement('div');
        tip.className = 'chart-tip';
        tip.textContent = col.dataset.tip;
        const r = col.getBoundingClientRect();
        const cr = chart.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max(r.left - cr.left + r.width / 2, 120), cr.width - 120)}px`;
        tip.style.top = `${col.querySelector('i').getBoundingClientRect().top - cr.top}px`;
        chart.appendChild(tip);
      };
      chart.addEventListener('pointerover', (e) => show(e.target.closest('.col')));
      chart.addEventListener('pointerleave', () => show(null));
      chart.addEventListener('focusin', (e) => show(e.target.closest('.col')));
    },
  };
}
