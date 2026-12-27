// CAMPAIGNS — a company's campaigns, newest completed first; new-campaign flow.
import * as store from '../store.js';
import { deriveCampaign, loggedSorties, DIFFICULTY, START_WARCHEST, killSum, emptyKills, KILL_TYPES } from '../rules.js';
import { esc, fmt, emblemHTML, modal, promptBox, confirmBox, alertBox, dateStr, readImage, pickFile, toast } from '../ui.js';

export function companyTotals(companyId) {
  const camps = store.campaignsOf(companyId);
  const t = { sorties: 0, wins: 0, losses: 0, earnings: 0, enemy: emptyKills(), lost: emptyKills(), destroyed: emptyKills(), mvp: 0, kia: 0, wounded: 0, payout: 0 };
  for (const c of camps) {
    const d = deriveCampaign(c);
    t.sorties += loggedSorties(c).length;
    t.wins += d.tallies.wins;
    t.losses += d.tallies.losses;
    t.earnings += d.tallies.earnings;
    t.payout += d.tallies.payout + d.tallies.mvpBonus;
    t.kia += d.tallies.namedKIA;
    t.wounded += d.tallies.namedWounded;
    for (const k of KILL_TYPES) {
      t.enemy[k.key] += d.tallies.enemy[k.key];
      t.lost[k.key] += d.tallies.friendlyLost[k.key];
      t.destroyed[k.key] += d.tallies.friendlyDestroyed[k.key];
    }
  }
  return t;
}

export function render(params, app) {
  const co = store.company(params.companyId);
  if (!co) return { redirect: '#/' };
  const camps = store.sortedCampaigns(co.id);
  const t = companyTotals(co.id);
  const total = camps.length;
  const chrono = store.campaignsOf(co.id).sort((a, b) => a.createdAt - b.createdAt);

  const rows = camps
    .map((c) => {
      const d = deriveCampaign(c);
      const n = loggedSorties(c).length;
      const ordinal = chrono.findIndex((x) => x.id === c.id) + 1;
      return `<button class="camp-row ${c.status === 'active' ? 'active' : ''}" data-href="#/campaign/${c.id}" type="button">
        <div class="idx">${String(ordinal).padStart(2, '0')}</div>
        <div style="min-width:0">
          <div class="nm">${esc(c.name).toUpperCase()}</div>
          <div class="meta">${DIFFICULTY[c.difficulty]?.label || ''} · ${n} SORTIE${n === 1 ? '' : 'S'} (${d.tallies.wins}W-${d.tallies.losses}L) ·
            ${c.status === 'complete' ? 'COMPLETED ' + dateStr(c.completedAt) : 'STARTED ' + dateStr(c.createdAt)}</div>
        </div>
        <div class="right">${c.status === 'complete' ? '<span class="tag">LOCKED</span>' : '<span class="tag solid">ACTIVE</span>'}<br>${fmt(d.balance)} SP</div>
      </button>`;
    })
    .join('');

  const html = `<div class="bezel"><div class="lcd lcd-pane" data-scroll="company">
    <div style="display:flex;gap:18px;align-items:center;margin-bottom:10px">
      <button class="emblem-btn" data-act="emblem" type="button" aria-label="Upload emblem">${emblemHTML(co, 'lg')}</button>
      <div style="flex:1;min-width:0">
        <div class="h1">${esc(co.name).toUpperCase()}</div>
        <div class="small dim" style="margin-top:6px">${co.motto ? '“' + esc(co.motto).toUpperCase() + '”' : 'NO MOTTO ON FILE'}</div>
        <div class="seg" style="margin-top:10px">
          <button class="lbtn sm" data-act="rename">RENAME</button>
          <button class="lbtn sm" data-act="motto">MOTTO</button>
          <button class="lbtn sm" data-act="emblem">UPLOAD EMBLEM</button>
          ${co.emblem ? '<button class="lbtn sm" data-act="clearEmblem">CLEAR EMBLEM</button>' : ''}
          <button class="lbtn sm" data-act="delete">DELETE COMPANY</button>
        </div>
      </div>
    </div>

    <div class="h2">CAMPAIGNS <span class="r">${total} ON FILE</span></div>
    <div class="camp-list">
      ${rows || '<div class="empty">NO CAMPAIGNS YET<small>START YOUR FIRST CAMPAIGN BELOW</small></div>'}
    </div>
    <div style="margin-top:14px"><button class="bigkey amber" data-act="newCampaign" type="button"><span>+ NEW CAMPAIGN</span></button></div>

    ${total ? `<div class="h2">COMPANY SERVICE RECORD <span class="r">ALL CAMPAIGNS</span></div>
    <div class="stat-grid">
      <div class="readout"><div class="k">SORTIES</div><div class="v">${t.sorties}</div><div class="s">${t.wins}W · ${t.losses}L</div></div>
      <div class="readout"><div class="k">NET EARNINGS</div><div class="v">${fmt(t.earnings)}<small> SP</small></div></div>
      <div class="readout"><div class="k">ENEMY DESTROYED</div><div class="v">${killSum(t.enemy)}</div><div class="s">${t.enemy.bm} 'MECHS · ${t.enemy.cv} VEH</div></div>
      <div class="readout"><div class="k">UNITS LOST</div><div class="v">${killSum(t.lost)}</div><div class="s">${t.kia} PILOTS KIA</div></div>
    </div>` : ''}
  </div></div>`;

  return {
    crumbs: [
      { label: 'MAIN', href: '#/' },
      { label: co.name.toUpperCase(), href: `#/company/${co.id}` },
    ],
    html,
    actions: {
      async rename() {
        const v = await promptBox('RENAME COMPANY', 'COMPANY NAME', co.name);
        if (v) {
          co.name = v;
          store.commit();
        }
      },
      async motto() {
        const v = await promptBox('COMPANY MOTTO', 'MOTTO', co.motto || '', { maxlength: 80 });
        if (v !== null) {
          co.motto = v;
          store.commit();
        }
      },
      async emblem() {
        const f = await pickFile('image/*');
        if (!f) return;
        co.emblem = await readImage(f, 320);
        store.commit();
        toast('EMBLEM UPLOADED');
      },
      clearEmblem() {
        co.emblem = null;
        store.commit();
      },
      async delete() {
        if (await deleteCompanyFlow(co)) app.go('#/');
      },
      newCampaign: () => newCampaignFlow(co, app),
    },
  };
}

// Shared by the company page and the main-page cards. Resolves true when deleted.
export async function deleteCompanyFlow(co) {
  const n = store.campaignsOf(co.id).length;
  if (!n) {
    const ok = await confirmBox('DELETE COMPANY', `DELETE "${esc(co.name).toUpperCase()}"? IT HAS NO CAMPAIGNS ON FILE.`, { yes: 'DELETE', danger: true });
    if (!ok) return false;
  } else {
    const typed = await promptBox('DELETE COMPANY', `THIS ERASES "${co.name.toUpperCase()}" AND ALL ${n} CAMPAIGN${n === 1 ? '' : 'S'}. SAVE A BACKUP FIRST IF IN DOUBT. TYPE THE COMPANY NAME TO CONFIRM.`, '', { placeholder: co.name });
    if (typed === null) return false;
    if (typed.trim().toUpperCase() !== co.name.trim().toUpperCase()) {
      alertBox('ABORTED', 'NAME DID NOT MATCH. NOTHING WAS DELETED.', 'bad');
      return false;
    }
  }
  store.deleteCompany(co.id);
  toast('COMPANY DELETED');
  return true;
}

async function newCampaignFlow(co, app) {
  const camps = store.sortedCampaigns(co.id);
  const active = camps.filter((c) => c.status === 'active');
  if (active.length) {
    const ok = await confirmBox(
      'CAMPAIGN STILL ACTIVE',
      `"${esc(active[0].name).toUpperCase()}" IS STILL IN PROGRESS.<br><br>Normally you COMPLETE CAMPAIGN first so its results carry forward. Start another one anyway?`,
      { yes: 'START ANYWAY' },
    );
    if (!ok) return;
  }
  const r = await modal({
    title: 'NEW CAMPAIGN',
    body: `
      <label class="fld"><span class="fld-l">CAMPAIGN NAME</span><input class="inp" name="name" maxlength="60" placeholder="e.g. Operation Ice Hammer" autocomplete="off"></label>
      <div class="h3" style="margin-top:14px">DIFFICULTY (RULEBOOK P. 28)</div>
      <div class="seg" id="diffSeg">
        ${Object.entries(DIFFICULTY).map(([k, d]) => `<button class="lbtn ${k === 'standard' ? 'on' : ''}" data-diff="${k}">${d.label}<br><span class="tiny-t">SP ${d.sp}% · PV ${d.pv >= 0 ? '+' : ''}${d.pv}%</span></button>`).join('')}
      </div>`,
    buttons: [
      { label: 'CANCEL', value: null, kind: 'reset' },
      { label: 'CONTINUE', value: true, kind: 'amber' },
    ],
    onOpen: (p) =>
      p.addEventListener('click', (e) => {
        const b = e.target.closest('[data-diff]');
        if (!b) return;
        p.querySelectorAll('[data-diff]').forEach((x) => x.classList.toggle('on', x === b));
      }),
    collect: (p) => {
      const name = p.querySelector('[name=name]').value.trim();
      if (!name) {
        p.querySelector('[name=name]').classList.add('missing');
        return false;
      }
      return { name, difficulty: p.querySelector('[data-diff].on').dataset.diff };
    },
  });
  if (!r) return;
  const { name, difficulty } = r.data;

  // Offer to carry the force forward from the previous campaign.
  const prev = camps.find((c) => c.status === 'complete') || camps[0] || null;
  let carryFrom = null;
  if (prev) {
    const d = deriveCampaign(prev);
    const pilots = prev.pilots.filter((p) => ['active', 'wounded'].includes(d.pilotView[p.id].status));
    const ans = await modal({
      title: 'LOAD PREVIOUS CAMPAIGN?',
      body: `<div class="msg-pane">LOAD THE FORCE FROM <span class="inv">${esc(prev.name).toUpperCase()}</span>${prev.status === 'complete' ? '' : ' (STILL ACTIVE)'}?
        <ul>
          <li>${d.activeUnits.length} UNITS IN THE 'MECHBAY (${d.forcePV} PV)</li>
          <li>${pilots.length} NAMED PILOTS WITH THEIR SP, SKILLS, EDGE AND ABILITIES</li>
          <li>WARCHEST ${fmt(d.balance)} SP${d.balance < START_WARCHEST ? ` ▶ TOPPED UP TO ${START_WARCHEST} SP` : ''}</li>
        </ul>
        <span class="small">Units lost and pilots killed in action stay in the old campaign's memorial.</span></div>`,
      buttons: [
        { label: 'START FRESH', value: 'fresh', kind: 'reset' },
        { label: 'LOAD FORCE', value: 'carry', kind: 'amber' },
      ],
    });
    if (!ans) return;
    if (ans === 'carry') carryFrom = prev.id;
  }
  const c = store.newCampaign(co.id, { name, difficulty, carryFrom });
  if (!carryFrom) {
    await alertBox(
      'FIRST DEPLOYMENT',
      `<div class="small">NEW FORCE CREATION (RULEBOOK P. 26):</div><ul>
        <li>BUILD YOUR 'MECHBAY: UP TO ${400} PV, AT LEAST 8 UNITS</li>
        <li>CREATE 2–6 NAMED PILOTS, EACH WITH 150 SP TO ALLOCATE</li>
        <li>STARTING WARCHEST: ${START_WARCHEST} SP (EDIT ON THE CAMPAIGN PANEL IF YOUR CAMPAIGN BOOK SAYS OTHERWISE)</li></ul>`,
    );
    app.go(`#/campaign/${c.id}/mechbay`);
  } else {
    if (c.carriedBalance !== undefined && c.carriedBalance < START_WARCHEST) toast(`WARCHEST TOPPED UP TO ${START_WARCHEST} SP`);
    app.go(`#/campaign/${c.id}`);
  }
}
