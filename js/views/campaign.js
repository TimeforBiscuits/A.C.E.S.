// CAMPAIGN PAGE — HQ panel + Sortie Log / 'Mechbay / Pilot Roster / Stats.
import * as store from '../store.js';
import { deriveCampaign, campaignIssues, loggedSorties, DIFFICULTY } from '../rules.js';
import { esc, fmt, emblemHTML, modal, promptBox, confirmBox, readImage, pickFile, toast, dateStr, portraitSrc, alertBox } from '../ui.js';
import { sfxStamp } from '../audio.js';
import * as sortieTab from './sortie.js';
import * as bayTab from './mechbay.js';
import * as pilotTab from './pilots.js';
import * as statsTab from './stats.js';

const TABS = [
  { key: 'log', label: 'SORTIE LOG' },
  { key: 'mechbay', label: "'MECHBAY" },
  { key: 'pilots', label: 'PILOT ROSTER' },
  { key: 'stats', label: 'CAMPAIGN STATS' },
];

export function render(params, app) {
  const c = store.campaign(params.campaignId);
  if (!c) return { redirect: '#/' };
  const co = store.company(c.companyId);
  const d = deriveCampaign(c);
  const ro = c.status === 'complete';
  const ctx = { c, co, d, params, app, ro };

  let tab;
  if (params.tab === 'log' && params.sub) tab = sortieTab.renderAAR(ctx);
  else if (params.tab === 'mechbay') tab = bayTab.render(ctx);
  else if (params.tab === 'pilots' && params.sub) tab = pilotTab.renderPilot(ctx);
  else if (params.tab === 'pilots') tab = pilotTab.renderRoster(ctx);
  else if (params.tab === 'stats') tab = statsTab.render(ctx);
  else tab = sortieTab.renderLog(ctx);
  if (tab.redirect) return tab;

  const unalloc = c.pilots.reduce((t, p) => {
    const v = d.pilotView[p.id];
    return t + (['kia', 'dismissed'].includes(v.status) ? 0 : Math.max(0, v.unallocated));
  }, 0);
  const living = c.pilots.filter((p) => !['kia', 'dismissed'].includes(d.pilotView[p.id].status)).length;
  const logged = loggedSorties(c).length;
  const drafts = c.sorties.length - logged;
  const tabKey = params.tab || 'log';

  const crumbs = [
    { label: 'MAIN', href: '#/' },
    { label: co.name.toUpperCase(), href: `#/company/${co.id}` },
    { label: c.name.toUpperCase(), href: `#/campaign/${c.id}` },
    ...(tab.crumbs || []),
  ];

  const html = `<div class="split">
    <aside class="side">
      <div class="bezel"><div class="lcd lcd-pane hq" data-scroll="hq">
        <div class="hq-head">
          <button class="emblem-btn" data-act="emblem" type="button" aria-label="Upload unit emblem">${emblemHTML(co)}</button>
          <div style="min-width:0">
            <div class="hq-co">${esc(co.name).toUpperCase()}</div>
            <div class="hq-camp">${esc(c.name).toUpperCase()}</div>
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
              <span class="tag">${DIFFICULTY[c.difficulty]?.label || ''}</span>
              ${ro ? `<span class="tag solid">LOCKED ${dateStr(c.completedAt)}</span>` : '<span class="tag solid">ACTIVE</span>'}
            </div>
          </div>
        </div>
        <div class="readouts">
          <div class="readout full big"><div class="k">WARCHEST</div><div class="v">${fmt(d.balance)}<small> SP</small></div><div class="s">START ${fmt(c.startingWarchest)} SP</div></div>
          <div class="readout"><div class="k">FORCE PV</div><div class="v">${fmt(d.forcePV)}</div><div class="s">${d.activeUnits.length} UNITS</div></div>
          <div class="readout"><div class="k">PILOTS</div><div class="v">${living}</div><div class="s">${c.pilots.filter((p) => d.pilotView[p.id].status === 'wounded').length} WOUNDED</div></div>
          <div class="readout"><div class="k">SORTIES</div><div class="v">${logged}</div><div class="s">${d.tallies.wins}W · ${d.tallies.losses}L${drafts ? ` · ${drafts} DRAFT` : ''}</div></div>
          <div class="readout" title="Player force PV for each sortie: difficulty ${d.diff.pv}% + veteran pilots ${d.vetMod}%"><div class="k">FIELD PV</div><div class="v">${d.fieldPvPct}<small>%</small></div><div class="s">OF SORTIE PV</div></div>
          ${unalloc > 0 ? `<div class="readout full alert" data-href="#/campaign/${c.id}/pilots" style="cursor:pointer"><div class="k">UNALLOCATED PILOT SP</div><div class="v">${fmt(unalloc)}<small> SP</small></div><div class="s">TAP TO OPEN PILOT ROSTER</div></div>` : ''}
        </div>
        <div class="seg">
          ${ro ? '' : '<button class="lbtn sm" data-act="setup">CAMPAIGN SETUP</button>'}
          <button class="lbtn sm" data-act="save">SAVE FILE</button>
        </div>
      </div></div>
      <div class="side-actions">
        ${ro
          ? `<button class="bigkey amber huge" data-act="pdf" type="button"><span>PDF REPORT</span></button>
             <button class="bigkey reset small wide" data-act="reopen" type="button"><span>REOPEN CAMPAIGN</span></button>`
          : `<div class="guard block big"><button class="bigkey fire huge two" data-act="complete" type="button"><span>COMPLETE<br>CAMPAIGN</span></button></div>`}
      </div>
    </aside>
    <section class="work">
      <nav class="tabs">
        ${TABS.map((t) => `<button class="bigkey tab ${t.key === tabKey ? 'on' : ''}" data-href="#/campaign/${c.id}/${t.key}" type="button"><span><i class="led ${t.key === tabKey ? 'good' : 'off'}"></i>${t.label}</span></button>`).join('')}
      </nav>
      ${tab.html}
    </section>
  </div>`;

  const actions = {
    async emblem() {
      const f = await pickFile('image/*');
      if (!f) return;
      co.emblem = await readImage(f, 320);
      store.commit();
      toast('EMBLEM UPLOADED');
    },
    save() {
      const n = store.exportCampaign(c.id);
      toast('SAVED ' + n);
      app.render();
    },
    setup: () => setupModal(c, d),
    pdf: () => pdfReport(c, co),
    complete: () => completeFlow(c, app),
    async reopen() {
      const later = store.campaignsOf(c.companyId).filter((x) => x.carriedFrom === c.id);
      const ok = await confirmBox(
        'REOPEN CAMPAIGN',
        `UNLOCK "${esc(c.name).toUpperCase()}" FOR EDITING?${later.length ? `<br><br><span class="inv">NOTE</span> ${later.length} LATER CAMPAIGN(S) ALREADY LOADED THIS FORCE. CHANGES MADE HERE WILL NOT FLOW INTO THEM.` : ''}`,
        { yes: 'REOPEN', danger: true },
      );
      if (!ok) return;
      c.status = 'active';
      c.completedAt = null;
      store.commit();
    },
    ...(tab.actions || {}),
  };

  return {
    crumbs,
    html,
    actions,
    roots: tab.roots,
    outputs: tab.outputs,
    onBind: tab.onBind,
    after: tab.after,
  };
}

async function setupModal(c, d) {
  const r = await modal({
    title: 'CAMPAIGN SETUP',
    body: `
      <div class="grid2">
        <label class="fld span2"><span class="fld-l">CAMPAIGN NAME</span><input class="inp" name="name" value="${esc(c.name)}" maxlength="60"></label>
        <label class="fld"><span class="fld-l">STARTING WARCHEST (SP)</span><input class="inp num" name="wc" type="number" inputmode="numeric" value="${esc(c.startingWarchest)}"></label>
        <label class="fld"><span class="fld-l">DIFFICULTY</span><select class="sel" name="diff">
          ${Object.entries(DIFFICULTY).map(([k, v]) => `<option value="${k}" ${k === c.difficulty ? 'selected' : ''}>${v.label} — SP ${v.sp}% / PV ${v.pv >= 0 ? '+' : ''}${v.pv}%</option>`).join('')}
        </select></label>
        <label class="fld span2"><span class="fld-l">STORY KEYWORDS EARNED (CARRY BETWEEN CAMPAIGNS)</span><input class="inp" name="kw" value="${esc(c.keywords || '')}" placeholder="e.g. EXAMPLE, PROGRESS-1"></label>
        <label class="fld span2"><span class="fld-l">CAMPAIGN NOTES</span><textarea class="txt" name="notes">${esc(c.notes || '')}</textarea></label>
      </div>
      ${c.carriedFrom ? `<div class="hint">Force loaded from a previous campaign. Carried warchest: ${fmt(c.carriedBalance ?? c.startingWarchest)} SP${(c.carriedBalance ?? 400) < 400 ? ' (topped up to 400)' : ''}. If this force is under 400 PV, unspent PV converts to SP at 40 SP per PV — use 'MECHBAY ▶ ADJUST WARCHEST.</div>` : ''}
      <div class="hint">Veteran-pilot modifier (p. 29): pilots hold ${fmt(d.totalPilotSP)} total SP ▶ ${d.vetMod}% player force PV.</div>`,
    buttons: [
      { label: 'CANCEL', value: null, kind: 'reset' },
      { label: 'SAVE', value: true, kind: 'amber' },
    ],
    collect: (p) => ({
      name: p.querySelector('[name=name]').value.trim(),
      wc: p.querySelector('[name=wc]').value,
      diff: p.querySelector('[name=diff]').value,
      kw: p.querySelector('[name=kw]').value.trim(),
      notes: p.querySelector('[name=notes]').value,
    }),
  });
  if (!r) return;
  const v = r.data;
  if (v.name) c.name = v.name;
  if (v.wc !== '' && Number.isFinite(+v.wc)) c.startingWarchest = +v.wc;
  const oldPct = DIFFICULTY[c.difficulty].sp;
  c.difficulty = v.diff;
  // update draft sorties still using the old difficulty multiplier
  for (const s of c.sorties) if (s.status !== 'logged' && +s.income.diffPct === oldPct) s.income.diffPct = DIFFICULTY[v.diff].sp;
  c.keywords = v.kw;
  c.notes = v.notes;
  store.commit();
}

async function completeFlow(c, app) {
  const issues = campaignIssues(c);
  const body = issues.length
    ? `<div class="msg-pane">THE FOLLOWING ITEMS ARE INCOMPLETE OR MISSING:<ul>${issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
       <span class="small">Draft AARs are NOT counted in the frozen results. You can fix these first, or lock the campaign as it stands.</span></div>`
    : `<div class="msg-pane">ALL AARS LOGGED · ALL PILOT SP ALLOCATED.<br><br>LOCK THE CAMPAIGN STATS AND COMPLETE <span class="inv">${esc(c.name).toUpperCase()}</span>?<br><span class="small">The force is frozen as of the last logged sortie and can be loaded into the next campaign.</span></div>`;
  const r = await modal({
    title: issues.length ? `COMPLETE CAMPAIGN — ${issues.length} WARNING${issues.length === 1 ? '' : 'S'}` : 'COMPLETE CAMPAIGN',
    body,
    buttons: [
      { label: issues.length ? 'GO BACK AND FIX' : 'CANCEL', value: false, kind: 'reset' },
      { label: issues.length ? 'LOCK ANYWAY' : 'LOCK & COMPLETE', value: true, kind: 'fire', guard: true },
    ],
  });
  if (r !== true) return;
  c.status = 'complete';
  c.completedAt = Date.now();
  sfxStamp();
  store.commit();
  toast('CAMPAIGN COMPLETE — RECORDS LOCKED');
  app.go(`#/campaign/${c.id}/stats`);
}

// Completed campaign -> PDF dossier (mission AARs, unit record, pilot achievements).
let pdfBusy = false;
async function pdfReport(c, co) {
  if (pdfBusy) return;
  pdfBusy = true;
  toast('COMPILING REPORT…');
  try {
    const { buildReport, reportImages } = await import('../pdf.js');
    const images = await reportImages(c, co, portraitSrc);
    const name = store.downloadReport(c.id, buildReport(c, co, images));
    toast('SAVED ' + name);
  } catch (e) {
    console.error(e);
    alertBox('REPORT FAILED', 'THE PDF COULD NOT BE CREATED: ' + esc(e.message || e), 'bad');
  } finally {
    pdfBusy = false;
  }
}
