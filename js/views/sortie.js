// SORTIE LOG (campaign main page) and the After-Action Review form.
import * as store from '../store.js';
import {
  sortieAccounts, suggestPilotShares, validateSortie, loggedSorties, deriveCampaign,
  KILL_TYPES, CONDITIONS, UNIT_TYPES, isDestroyed, num, unitLabel, pilotLabel, effectiveSize,
  REARM_COST, PERSONNEL_COST, NEW_PILOT_COST, MVP_BONUS, pilotStats,
} from '../rules.js';
import { esc, fmt, signed, modal, confirmBox, alertBox, promptBox, toast, dateStr, portraitSrc, getPath, setPath, $$, svgUp, svgDown } from '../ui.js';
import { sfxStamp, sfxError, sfxStep } from '../audio.js';

const missingBySortie = {};

// ============ SORTIE LOG ============
export function renderLog(ctx) {
  const { c, d, ro } = ctx;
  const sorties = c.sorties.slice().reverse();
  const rows = sorties
    .map((s) => {
      const acc = sortieAccounts(s, c.units, c.pilots);
      const logged = s.status === 'logged';
      const mvp = c.pilots.find((p) => p.id === s.mvp);
      return `<div class="sortie-row ${logged ? '' : 'draft'}" data-href="#/campaign/${c.id}/log/${s.id}" role="button">
        <div class="no">${esc(s.number || '??')}</div>
        <div style="min-width:0">
          <div class="nm">${esc(s.name || 'UNNAMED SORTIE').toUpperCase()}</div>
          <div class="meta">${dateStr(s.date)}${mvp ? ' · MVP ' + esc(pilotLabel(mvp)).toUpperCase() : ''}${s.keywords ? ' · ' + esc(s.keywords).toUpperCase() : ''}</div>
        </div>
        <div>${s.outcome === 'win' ? '<span class="tag solid">VICTORY</span>' : s.outcome === 'loss' ? '<span class="tag">DEFEAT</span>' : ''}
             ${logged ? (s.editing ? '<span class="tag warn">EDITING</span>' : '<span class="tag">LOGGED</span>') : '<span class="tag warn">AAR DRAFT</span>'}</div>
        <div class="money">${signed(acc.earnings)} SP<small>EARNINGS</small></div>
      </div>`;
    })
    .join('');

  // Campaign log sheet
  const pre = d.preLedgerAmount;
  const logRows = d.rows
    .map(
      (r) => `<tr class="clickable" data-href="#/campaign/${c.id}/log/${r.sortie.id}">
        <td>${dateStr(r.sortie.date)}</td><td>${esc(r.sortie.number)}</td><td>${esc(r.sortie.name).toUpperCase()}</td>
        <td class="c">${r.sortie.outcome === 'win' ? 'W' : 'L'}</td>
        <td class="n">${signed(r.acc.earnings)}</td><td class="n">${r.payout ? '−' + fmt(r.payout) : '0'}</td>
        <td class="n">${r.purchases ? signed(r.purchases) : '—'}</td><td class="n">${fmt(r.balance)}</td>
        <td>${esc(r.sortie.keywords || '').toUpperCase()}</td></tr>`,
    )
    .join('');

  const ledger = c.ledger
    .slice()
    .reverse()
    .map((l) => {
      const after = c.sorties.find((s) => s.id === l.afterSortieId);
      return `<tr><td>${dateStr(l.date)}</td><td>${esc(l.kind.toUpperCase())}</td><td>${esc(l.note || '').toUpperCase()}</td>
        <td>${after ? 'AFTER ' + esc(after.number) : 'PRE-CAMPAIGN'}</td><td class="n">${signed(num(l.amount))}</td>
        <td class="n">${!ro && l.kind === 'adjust' ? `<button class="lbtn sm" data-act="delLedger" data-id="${l.id}">DEL</button>` : ''}</td></tr>`;
    })
    .join('');

  return {
    html: `<div class="toolbar">
        <span class="plate">AFTER-ACTION REVIEWS · ${c.sorties.length} ON FILE</span><span class="spacer"></span>
        ${ro ? '' : '<button class="bigkey amber" data-act="newSortie" type="button"><span>+ NEW SORTIE AAR</span></button>'}
      </div>
      <div class="bezel"><div class="lcd lcd-pane" data-scroll="log">
        <div class="h2">SORTIE LOG</div>
        <div class="sortie-list">${rows || `<div class="empty">NO SORTIES LOGGED<small>${ro ? '' : 'TAP + NEW SORTIE AAR AFTER YOUR FIRST GAME'}</small></div>`}</div>

        <div class="h2">CAMPAIGN LOG <span class="r">WARCHEST LEDGER</span></div>
        <table class="tbl">
          <tr><th>DATE</th><th>NO.</th><th>SORTIE</th><th class="c">W/L</th><th class="n">EARNINGS</th><th class="n">PILOTS</th><th class="n">PURCH.</th><th class="n">WARCHEST</th><th>KEYWORDS</th></tr>
          <tr><td>${dateStr(c.createdAt)}</td><td>—</td><td>STARTING WARCHEST</td><td></td><td class="n">—</td><td class="n">—</td><td class="n">${pre ? signed(pre) : '—'}</td><td class="n">${fmt(num(c.startingWarchest) + pre)}</td><td></td></tr>
          ${logRows}
          <tr class="total"><td colspan="7">CURRENT BALANCE</td><td class="n">${fmt(d.balance)}</td><td>SP</td></tr>
        </table>

        <div class="h2">TRANSACTIONS <span class="r">${ro ? '' : '<button class="lbtn sm" data-act="adjust">+ ADJUST WARCHEST</button>'}</span></div>
        ${ledger ? `<table class="tbl"><tr><th>DATE</th><th>TYPE</th><th>NOTE</th><th>WHEN</th><th class="n">SP</th><th></th></tr>${ledger}</table>` : '<div class="hint">PURCHASES, SALES, HIRES AND MANUAL ADJUSTMENTS APPEAR HERE.</div>'}
      </div></div>`,
    actions: {
      newSortie() {
        const s = store.newSortie(c);
        store.commit({ silent: true });
        ctx.app.go(`#/campaign/${c.id}/log/${s.id}`);
      },
      adjust: () => adjustWarchest(c),
      async delLedger(el) {
        if (!(await confirmBox('DELETE ADJUSTMENT', 'REMOVE THIS WARCHEST ADJUSTMENT?', { yes: 'DELETE' }))) return;
        c.ledger = c.ledger.filter((l) => l.id !== el.dataset.id);
        store.commit();
      },
    },
  };
}

export async function adjustWarchest(c) {
  const r = await modal({
    title: 'ADJUST WARCHEST',
    body: `<div class="grid2">
      <label class="fld"><span class="fld-l">AMOUNT (SP, NEGATIVE TO DEDUCT)</span><input class="inp num" name="amt" type="number" inputmode="numeric" placeholder="e.g. 200 or -150"></label>
      <label class="fld"><span class="fld-l">REASON</span><input class="inp" name="note" maxlength="60" placeholder="e.g. Unspent PV converted (5 PV × 40)"></label></div>
      <div class="hint">Use for contract bonuses, unspent-PV conversion (40 SP per PV), Reconnaissance paid between sorties, or corrections.</div>`,
    buttons: [{ label: 'CANCEL', value: null, kind: 'reset' }, { label: 'POST', value: true, kind: 'amber' }],
    collect: (p) => {
      const amt = p.querySelector('[name=amt]');
      if (amt.value.trim() === '' || !Number.isFinite(+amt.value)) {
        amt.classList.add('missing');
        return false;
      }
      return { amount: +amt.value, note: p.querySelector('[name=note]').value.trim() || 'Adjustment' };
    },
  });
  if (!r) return;
  store.addLedger(c, { kind: 'adjust', amount: r.data.amount, note: r.data.note });
  store.commit();
  toast('WARCHEST ' + signed(r.data.amount) + ' SP');
}

// ============ AFTER-ACTION REVIEW ============
const kstep = (path, val, dis) => `<div class="kstep">
  <button class="kbtn" data-act="kstep" data-path="${path}" data-dir="1" ${dis} data-silent aria-label="add one">${svgUp}</button>
  <span class="kv">${val}</span>
  <button class="kbtn" data-act="kstep" data-path="${path}" data-dir="-1" ${dis || (val ? '' : 'disabled')} data-silent aria-label="remove one">${svgDown}</button></div>`;
const killCells = (base, kills, dis) => `<div class="kills-block"><span class="fld-l">KILLS BY TYPE</span><div class="kills-row">${KILL_TYPES.map((k) => {
  const v = num(kills?.[k.key]);
  return `<div class="kill-cell${v ? ' has' : ''}"><span class="fld-l">${k.short}</span>${kstep(`${base}.${k.key}`, v, dis)}</div>`;
}).join('')}</div></div>`;

const seg = (path, opts, cur, dis, field = '') =>
  `<div class="seg" ${field ? `data-field="${field}"` : ''}>${opts
    .map(([v, l]) => `<button class="lbtn ${String(cur) === String(v) ? 'on' : ''}" data-act="set" data-path="${path}" data-val="${v}" ${dis}>${l}</button>`)
    .join('')}</div>`;

const check = (act, on, label, dis, extra = '') =>
  `<button class="check ${on ? 'on' : ''}" data-act="${act}" ${extra} ${dis} type="button"><span class="box"></span>${label}</button>`;

function prevWoundedFor(c, s) {
  const logged = loggedSorties(c);
  const idx = logged.findIndex((x) => x.id === s.id);
  const prev = idx >= 0 ? logged[idx - 1] : logged[logged.length - 1];
  const set = new Set();
  if (!prev) return set;
  for (const [pid, r] of Object.entries(prev.pilots || {})) if (r.present && r.wounded && !r.kia) set.add(pid);
  return set;
}

export function renderAAR(ctx) {
  const { c, d, app } = ctx;
  const s = c.sorties.find((x) => x.id === ctx.params.sub);
  if (!s) return { redirect: `#/campaign/${c.id}` };
  const logged = s.status === 'logged';
  const locked = ctx.ro || (logged && !s.editing);
  const dis = locked ? 'disabled' : '';

  // Keep the AAR in step with the roster for drafts: add units/pilots acquired since.
  if (!locked) {
    for (const u of c.units) {
      if (!s.units[u.id] && d.unitState[u.id].status === 'active') s.units[u.id] = { fielded: false, condition: 'none', crew: 'ok' };
    }
    for (const p of c.pilots) {
      if (!s.pilots[p.id] && ['active', 'wounded'].includes(d.pilotView[p.id].status) && !logged)
        s.pilots[p.id] = { present: d.pilotView[p.id].status !== 'wounded', unitId: '', kills: { bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0 }, wounded: false, kia: false, sp: '' };
    }
  }
  const prevWounded = prevWoundedFor(c, s);
  const unitsIn = c.units.filter((u) => s.units[u.id]);
  const pilotsIn = c.pilots.filter((p) => s.pilots[p.id]);
  const pilotOfUnit = {};
  for (const p of pilotsIn) {
    const r = s.pilots[p.id];
    if (r.present && r.unitId) pilotOfUnit[r.unitId] = p;
  }
  const fielded = unitsIn.filter((u) => s.units[u.id].fielded);
  const fieldedPV = fielded.reduce((t, u) => t + num(u.pv), 0);

  // ---- unit status table ----
  const unitRows = unitsIn
    .map((u) => {
      const r = s.units[u.id];
      const pilot = pilotOfUnit[u.id];
      const rate = CONDITIONS.find((x) => x.key === r.condition)?.repair || 0;
      const cost = r.fielded ? effectiveSize(u) * rate : 0;
      return `<tr class="${r.fielded ? '' : 'dimrow'}">
        <td>${check('fieldUnit', r.fielded, '', dis, `data-uid="${u.id}" aria-label="fielded"`)}</td>
        <td><div>${esc(unitLabel(u)).toUpperCase()}</div><div class="tiny-t dim">${u.type} · ${num(u.pv)} PV · SZ ${num(u.size)}${u.ene ? ' · ENE' : ''}</div></td>
        <td>${r.fielded ? `<select class="sel" data-bind="units.${u.id}.condition" data-rerender ${dis}>
            ${CONDITIONS.map((o) => `<option value="${o.key}" ${o.key === r.condition ? 'selected' : ''}>${o.label}</option>`).join('')}</select>` : '<span class="dim">NOT FIELDED</span>'}</td>
        <td>${!r.fielded ? '' : pilot ? `<span class="tag">${esc(pilotLabel(pilot)).toUpperCase()}</span>` : isDestroyed(r.condition) || r.crew !== 'ok' ? seg(`units.${u.id}.crew`, [['ok', 'OK'], ['wounded', 'WND'], ['killed', 'KIA']], r.crew, dis) : `<button class="lbtn sm" data-act="set" data-path="units.${u.id}.crew" data-val="wounded" ${dis}>CREW OK</button>`}</td>
        <td class="n">${r.fielded && cost ? fmt(cost) : r.fielded ? '—' : ''}</td>
      </tr>`;
    })
    .join('');

  // ---- pilot reports ----
  const fieldedOpts = (cur, ptype) =>
    `<option value="">— SELECT UNIT —</option>` +
    fielded
      .map((u) => `<option value="${u.id}" ${u.id === cur ? 'selected' : ''}>${esc(unitLabel(u)).toUpperCase()}${u.type !== ptype ? ' (' + u.type + ' ≠ ' + ptype + ')' : ''}</option>`)
      .join('') +
    (cur && !fielded.some((u) => u.id === cur) ? `<option value="${cur}" selected>${esc(unitLabel(c.units.find((u) => u.id === cur))).toUpperCase()} (NOT FIELDED)</option>` : '');

  const pilotCards = pilotsIn
    .map((p) => {
      const r = s.pilots[p.id];
      const v = d.pilotView[p.id];
      const st = pilotStats(p.alloc);
      const wasWounded = prevWounded.has(p.id);
      const unitR = r.unitId ? s.units[r.unitId] : null;
      const unitDead = unitR && isDestroyed(unitR.condition);
      const src = portraitSrc(p);
      return `<div class="pilot-rep ${r.present ? '' : 'absent'}">
        <div class="pt ${r.kia ? 'kia' : ''}">${src ? `<img src="${src}" alt="">` : '<div class="none">?</div>'}</div>
        <div class="rep-body">
          <div class="rep-top">
            <div class="nm">${esc(pilotLabel(p)).toUpperCase()} <span class="tiny-t dim">${p.type} · SKILL ${st.skill} · EDGE ${st.edge}</span></div>
            ${wasWounded ? '<span class="tag warn">WOUNDED LAST SORTIE</span>' : ''}
            ${seg(`pilots.${p.id}.present`, [['true', 'DEPLOYED'], ['false', 'SAT OUT']], String(!!r.present), dis, `pilot.${p.id}.present`)}
            <button class="lbtn ${s.mvp === p.id ? 'on' : ''}" data-act="mvp" data-pid="${p.id}" ${dis || (!r.present || r.kia ? 'disabled' : '')} data-field="mvp">★ MVP</button>
          </div>
          <div class="rep-grid">
            <label class="fld unitsel"><span class="fld-l">UNIT PILOTED</span>
              <select class="sel" data-bind="pilots.${p.id}.unitId" data-rerender data-field="pilot.${p.id}.unitId" ${dis}>${fieldedOpts(r.unitId, p.type)}</select></label>
            ${killCells(`pilots.${p.id}.kills`, r.kills, dis)}
          </div>
          <div class="rep-flags">
            ${check('pdestroy', unitDead, "UNIT DESTROYED", dis || (!r.unitId ? 'disabled' : ''), `data-pid="${p.id}"`)}
            ${unitDead ? check('ptruly', unitR.condition === 'truly', 'UNSALVAGEABLE (LOST)', dis, `data-pid="${p.id}"`) : ''}
            ${check('pwound', r.wounded && !r.kia, 'WOUNDED / EJECTION INJURY', dis, `data-pid="${p.id}"`)}
            ${check('pkia', r.kia, 'KILLED IN ACTION', dis, `data-pid="${p.id}"`)}
          </div>
          <div class="rep-sp">
            <span class="fld-l">SP EARNED</span>
            <input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="pilots.${p.id}.sp" data-field="pilot.${p.id}.sp" value="${esc(r.sp)}" placeholder="—" ${dis}>
            ${s.mvp === p.id ? `<span class="tag solid">+${MVP_BONUS} MVP BONUS</span>` : ''}
            <span class="tiny-t dim">${r.kia ? 'KIA EARN 0 SP' : r.present ? 'FULL SHARE' : 'HALF SHARE (SAT OUT)'} · CARD TOTAL ${fmt(v.totalSP)} SP</span>
          </div>
        </div>
      </div>`;
    })
    .join('');

  const html = `<div class="toolbar">
      <span class="plate">AFTER-ACTION REVIEW · SORTIE ${esc(s.number || '??')}</span><span class="spacer"></span>
      ${!logged && !ctx.ro ? '<button class="bigkey reset small" data-act="delete" type="button"><span>DELETE DRAFT</span></button>' : ''}
      ${logged && !s.editing && !ctx.ro ? '<button class="bigkey reset small" data-act="unlock" type="button"><span>EDIT AAR</span></button>' : ''}
      <button class="bigkey small" data-href="#/campaign/${c.id}/log" type="button"><span>◀ LOG</span></button>
    </div>
    <div class="bezel"><div class="lcd lcd-pane" data-scroll="aar-${s.id}" data-root="main">
      ${logged && !s.editing ? `<div class="logged-banner"><span class="stamp">LOGGED</span><span class="small">${dateStr(s.loggedAt)} · RESULTS ARE COUNTED IN THE CAMPAIGN.${ctx.ro ? ' CAMPAIGN LOCKED.' : ' USE EDIT AAR TO CORRECT.'}</span></div>` : ''}
      ${s.editing ? `<div class="logged-banner"><span class="stamp alert-t">EDITING</span><span class="small">CHANGES APPLY IMMEDIATELY. PRESS RE-LOG SORTIE WHEN DONE.</span></div>` : ''}

      <div class="h2">1 · SORTIE</div>
      <div class="grid4">
        <label class="fld"><span class="fld-l">SORTIE NO.</span><input class="inp" data-bind="number" data-field="number" value="${esc(s.number)}" maxlength="8" ${dis}></label>
        <label class="fld span2"><span class="fld-l">SORTIE NAME</span><input class="inp" data-bind="name" data-field="name" value="${esc(s.name)}" maxlength="70" placeholder="e.g. Ambush at Kessel Ridge" ${dis}></label>
        <label class="fld"><span class="fld-l">DATE PLAYED</span><input class="inp" type="date" data-bind="date" data-field="date" value="${esc(s.date)}" ${dis}></label>
        <label class="fld span2"><span class="fld-l">OBJECTIVES</span><textarea class="txt" data-bind="objectives" data-field="objectives" placeholder="Primary: … / Secondary: …" ${dis}>${esc(s.objectives)}</textarea></label>
        <div class="fld span2">
          <span class="fld-l">OUTCOME</span>
          ${seg('outcome', [['win', 'VICTORY'], ['loss', 'DEFEAT']], s.outcome, dis, 'outcome')}
          <span class="fld-l" style="margin-top:10px">KEYWORDS GAINED</span>
          <input class="inp" data-bind="keywords" value="${esc(s.keywords || '')}" placeholder="e.g. EXAMPLE" ${dis}>
        </div>
      </div>

      <div class="h2">2 · BATTLE REPORT</div>
      <textarea class="txt tall" data-bind="narrative" data-field="narrative" placeholder="What happened out there, MechWarrior?" ${dis}>${esc(s.narrative)}</textarea>

      <div class="h2" data-field="units">3 · FORCE DEPLOYED &amp; DAMAGE <span class="r">${fielded.length} UNITS · ${fieldedPV} PV FIELDED</span></div>
      ${unitsIn.length ? `<table class="tbl unit-status">
        <tr><th>FLD</th><th>UNIT</th><th>CONDITION AFTER SORTIE</th><th>CREW</th><th class="n">REPAIR</th></tr>
        ${unitRows}</table>
        <div class="hint">Salvage check (2D6): 'Mech 4+, vehicle 6+, BA 8+, infantry 10+. Ammo/fuel crit without CASE = truly destroyed. LOST units leave the 'Mechbay. Vehicles/BA/infantry repair at half Size.</div>`
        : `<div class="empty">NO UNITS IN THE 'MECHBAY<small><button class="lbtn sm" data-href="#/campaign/${c.id}/mechbay">OPEN 'MECHBAY</button></small></div>`}

      <div class="h2">4 · NAMED PILOT REPORTS <span class="r">${pilotsIn.length} PILOTS</span></div>
      ${pilotCards || `<div class="empty">NO NAMED PILOTS<small><button class="lbtn sm" data-href="#/campaign/${c.id}/pilots">OPEN PILOT ROSTER</button></small></div>`}
      <div class="h3">KILLS BY UNNAMED CREWS</div>
      ${killCells('generic.kills', s.generic?.kills, dis)}

      <div class="h2">5 · ACCOUNTING</div>
      <div class="grid2">
        <table class="acct">
          <tr class="sect"><td colspan="3">INCOME</td></tr>
          <tr><td>PRIMARY OBJECTIVE</td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="income.primary" data-field="income.primary" value="${esc(s.income.primary)}" placeholder="0" ${dis}></td></tr>
          <tr><td>OTHER OBJECTIVE(S)</td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="income.other" value="${esc(s.income.other)}" placeholder="0" ${dis}></td></tr>
          <tr><td>DIFFICULTY MODIFIER</td><td class="calc">× %</td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="income.diffPct" value="${esc(s.income.diffPct)}" ${dis}></td></tr>
          <tr><td>OTHER INCOME <span class="tiny-t dim">(BONUS, SALVAGE…)</span></td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="income.extra" value="${esc(s.income.extra)}" placeholder="0" ${dis}></td></tr>
          <tr class="sub"><td>TOTAL INCOME</td><td></td><td class="amt" data-out="income"></td></tr>
        </table>
        <table class="acct">
          <tr class="sect"><td colspan="3">EXPENSES</td></tr>
          <tr><td>RECONNAISSANCE</td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="expenses.recon" value="${esc(s.expenses.recon)}" placeholder="0" ${dis}></td></tr>
          <tr><td>WAYPOINTS <span class="tiny-t dim">(− IF GAINED)</span></td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="expenses.waypoints" value="${esc(s.expenses.waypoints)}" placeholder="0" ${dis}></td></tr>
          <tr><td>REARMING</td><td class="calc" data-out="rearmCalc"></td><td class="amt" data-out="rearm"></td></tr>
          <tr><td>PERSONNEL — WOUNDED / KILLED CREW</td><td class="calc" data-out="persCalc"></td><td class="amt" data-out="personnel"></td></tr>
          <tr><td>NEW / REPLACEMENT NAMED PILOTS</td><td class="calc">× ${NEW_PILOT_COST}</td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="expenses.newPilots" value="${esc(s.expenses.newPilots)}" placeholder="0" ${dis}></td></tr>
          <tr><td>REPAIRS — DESTROYED</td><td class="calc" data-out="rDcalc"></td><td class="amt" data-out="rD"></td></tr>
          <tr><td>REPAIRS — CRIPPLED</td><td class="calc" data-out="rCcalc"></td><td class="amt" data-out="rC"></td></tr>
          <tr><td>REPAIRS — STRUCTURE / CRITS</td><td class="calc" data-out="rScalc"></td><td class="amt" data-out="rS"></td></tr>
          <tr><td>REPAIRS — ARMOR ONLY</td><td class="calc" data-out="rAcalc"></td><td class="amt" data-out="rA"></td></tr>
          <tr><td>OTHER EXPENSES</td><td class="calc"></td><td class="amt"><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="expenses.other" value="${esc(s.expenses.other)}" placeholder="0" ${dis}></td></tr>
          <tr class="sub"><td>TOTAL EXPENSES</td><td></td><td class="amt" data-out="expenses"></td></tr>
        </table>
      </div>
      <table class="acct" style="margin-top:10px">
        <tr class="grand"><td>EARNINGS <span class="tiny-t dim">(INCOME − EXPENSES)</span></td><td class="amt" data-out="earnings" style="width:220px"></td></tr>
        <tr><td>NAMED PILOT SP <span class="tiny-t dim">(FROM EARNINGS; MVP BONUS IS EXTRA)</span></td><td class="amt" data-out="payout"></td></tr>
        <tr class="sub"><td>NET TO WARCHEST</td><td class="amt" data-out="net"></td></tr>
      </table>

      <div class="h2">6 · NAMED PILOT SP SHARE</div>
      <div class="mono-row">
        <label class="fld" style="width:260px"><span class="fld-l">MAX SP PER PILOT (OUTCOME)</span><input class="inp num" type="number" inputmode="numeric" data-type="num" data-bind="maxSP" value="${esc(s.maxSP)}" placeholder="e.g. 80" ${dis}></label>
        <button class="lbtn" data-act="autoSP" ${dis}>DISTRIBUTE SP</button>
        <span class="small dim" data-out="spHint"></span>
      </div>
      <div class="hint">Rulebook p. 35: deployed pilots get up to the max; pilots who sat out get half; KIA get nothing. If earnings can't cover it, they're split evenly. No earnings = no pilot SP. Adjust any pilot's SP above by hand.</div>
      <div data-out="warn" class="small"></div>

      ${locked ? '' : `<div class="logbar" style="margin-top:22px">
        <span class="small dim">CHECKS ALL FIELDS BEFORE LOCKING</span>
        <div class="guard big"><button class="bigkey fire huge" style="width:340px" data-act="log" type="button"><span>${logged ? 'RE-LOG SORTIE' : 'LOG SORTIE'}</span></button></div>
      </div>`}
    </div></div>`;

  const outputs = () => {
    const a = sortieAccounts(s, c.units, c.pilots);
    const rz = a.repairSize;
    const share = suggestPilotShares(s.maxSP, a.earnings, s.pilots);
    const demand = Object.values(share).reduce((t, v) => t + v, 0);
    let warn = '';
    if (a.earnings <= 0 && a.pilotPayout > 0) warn = '<span class="inv">NO EARNINGS — NAMED PILOTS EARN 0 SP THIS SORTIE</span>';
    else if (a.earnings > 0 && a.pilotPayout > a.earnings) warn = '<span class="inv">PILOT SP EXCEEDS EARNINGS</span>';
    return {
      income: fmt(a.income),
      rearmCalc: `${a.rearmUnits} × ${REARM_COST}`,
      rearm: fmt(a.rearm),
      persCalc: `${a.personnelCount} × ${PERSONNEL_COST}`,
      personnel: fmt(a.personnel),
      rDcalc: `SZ ${+rz.destroyed.toFixed(2)} × 100`, rD: fmt(rz.destroyed * 100),
      rCcalc: `SZ ${+rz.crippled.toFixed(2)} × 60`, rC: fmt(rz.crippled * 60),
      rScalc: `SZ ${+rz.structure.toFixed(2)} × 40`, rS: fmt(rz.structure * 40),
      rAcalc: `SZ ${+rz.armor.toFixed(2)} × 20`, rA: fmt(rz.armor * 20),
      expenses: fmt(a.expenses),
      earnings: `${signed(a.earnings)} SP`,
      payout: a.earnings > 0 ? '−' + fmt(a.pilotPayout) : '0',
      net: `${signed(a.net)} SP`,
      spHint: num(s.maxSP) ? `SUGGESTED TOTAL ${fmt(demand)} SP` : '',
      warn,
    };
  };

  const actions = {
    set(el) {
      let v = el.dataset.val;
      if (v === 'true') v = true;
      else if (v === 'false') v = false;
      setPath(s, el.dataset.path, v);
      // sitting out clears the sortie-only fields
      const m = el.dataset.path.match(/^pilots\.(.+)\.present$/);
      if (m && v === false) {
        const r = s.pilots[m[1]];
        r.unitId = '';
        r.wounded = false;
        r.kia = false;
        if (s.mvp === m[1]) s.mvp = '';
      }
      store.commit();
    },
    kstep(el) {
      const cur = num(getPath(s, el.dataset.path));
      const nv = Math.max(0, cur + +el.dataset.dir);
      sfxStep(+el.dataset.dir > 0);
      setPath(s, el.dataset.path, nv);
      store.commit();
    },
    fieldUnit(el) {
      const r = s.units[el.dataset.uid];
      r.fielded = !r.fielded;
      if (!r.fielded) {
        r.condition = 'none';
        r.crew = 'ok';
        for (const pr of Object.values(s.pilots)) if (pr.unitId === el.dataset.uid) pr.unitId = '';
      }
      store.commit();
    },
    mvp(el) {
      s.mvp = s.mvp === el.dataset.pid ? '' : el.dataset.pid;
      store.commit();
    },
    pdestroy(el) {
      const r = s.pilots[el.dataset.pid];
      const ur = s.units[r.unitId];
      if (!ur) return;
      ur.condition = isDestroyed(ur.condition) ? 'none' : 'destroyed';
      store.commit();
    },
    ptruly(el) {
      const r = s.pilots[el.dataset.pid];
      const ur = s.units[r.unitId];
      if (!ur) return;
      ur.condition = ur.condition === 'truly' ? 'destroyed' : 'truly';
      store.commit();
    },
    pwound(el) {
      const r = s.pilots[el.dataset.pid];
      r.wounded = !r.wounded;
      if (r.wounded) r.kia = false;
      store.commit();
    },
    async pkia(el) {
      const r = s.pilots[el.dataset.pid];
      if (!r.kia) {
        const p = c.pilots.find((x) => x.id === el.dataset.pid);
        const ok = await confirmBox('KILLED IN ACTION', `MARK ${esc(pilotLabel(p)).toUpperCase()} AS KILLED IN ACTION?<br><span class="small">Once logged, the pilot leaves the roster for the memorial and earns no SP.</span>`, { yes: 'CONFIRM KIA', danger: true });
        if (!ok) return;
      }
      r.kia = !r.kia;
      if (r.kia) {
        r.wounded = false;
        r.sp = 0;
        if (s.mvp === el.dataset.pid) s.mvp = '';
      }
      store.commit();
    },
    autoSP() {
      const a = sortieAccounts(s, c.units, c.pilots);
      if (!num(s.maxSP) && a.earnings > 0) return alertBox('MAX SP NEEDED', "ENTER THE SORTIE OUTCOME'S MAXIMUM SP PER NAMED PILOT FIRST.", 'bad');
      const share = suggestPilotShares(s.maxSP, a.earnings, s.pilots);
      for (const [pid, v] of Object.entries(share)) s.pilots[pid].sp = v;
      store.commit();
      toast('PILOT SP DISTRIBUTED');
    },
    async delete() {
      if (!(await confirmBox('DELETE DRAFT', `DELETE THE DRAFT AAR FOR SORTIE ${esc(s.number)}?`, { yes: 'DELETE', danger: true }))) return;
      c.sorties = c.sorties.filter((x) => x.id !== s.id);
      store.commit({ silent: true });
      app.go(`#/campaign/${c.id}/log`);
    },
    async unlock() {
      const ok = await confirmBox('EDIT LOGGED SORTIE', 'UNLOCK THIS AAR FOR CORRECTIONS?<br><span class="small">Warchest, pilot SP and unit losses update as you edit. Re-log when finished.</span>', { yes: 'UNLOCK' });
      if (!ok) return;
      s.editing = true;
      store.commit();
    },
    async log() {
      const issues = validateSortie(s, c, prevWounded);
      missingBySortie[s.id] = true;
      if (issues.length) {
        sfxError();
        app.render();
        await modal({
          title: 'AAR INCOMPLETE',
          body: `<div class="msg-pane">FILL IN THE FOLLOWING BEFORE LOGGING:<ul>${[...new Set(issues.map((i) => i.msg))].map((m) => `<li>${esc(m)}</li>`).join('')}</ul><span class="small">Missing fields are outlined in red on the form.</span></div>`,
          buttons: [{ label: 'BACK TO AAR', value: true }],
        });
        const first = document.querySelector('.missing');
        first?.scrollIntoView({ block: 'center' });
        return;
      }
      const a = sortieAccounts(s, c.units, c.pilots);
      const lost = Object.entries(s.units).filter(([, r]) => r.fielded && r.condition === 'truly').map(([id]) => unitLabel(c.units.find((u) => u.id === id)).toUpperCase());
      const kia = Object.entries(s.pilots).filter(([, r]) => r.kia).map(([id]) => pilotLabel(c.pilots.find((p) => p.id === id)).toUpperCase());
      const ok = await modal({
        title: 'CONFIRM LOG SORTIE',
        body: `<div class="msg-pane">SORTIE ${esc(s.number)} — ${esc(s.name).toUpperCase()}<ul>
          <li>EARNINGS ${signed(a.earnings)} SP · NET TO WARCHEST ${signed(a.net)} SP</li>
          <li>NAMED PILOTS RECEIVE ${fmt(a.earnings > 0 ? a.pilotPayout : 0)} SP${s.mvp ? ' (+' + MVP_BONUS + ' MVP)' : ''}</li>
          ${lost.length ? `<li>REMOVED FROM 'MECHBAY: ${esc(lost.join(', '))}</li>` : ''}
          ${kia.length ? `<li>KILLED IN ACTION: ${esc(kia.join(', '))}</li>` : ''}
        </ul></div>`,
        buttons: [{ label: 'CANCEL', value: false, kind: 'reset' }, { label: 'LOG SORTIE', value: true, kind: 'fire', guard: true }],
      });
      if (ok !== true) return;
      s.status = 'logged';
      s.editing = false;
      s.loggedAt = Date.now();
      delete missingBySortie[s.id];
      sfxStamp();
      store.commit({ silent: true });
      toast(`SORTIE ${s.number} LOGGED`);
      const nd = deriveCampaign(c);
      const pending = c.pilots.filter((p) => nd.pilotView[p.id].unallocated > 0 && !['kia', 'dismissed'].includes(nd.pilotView[p.id].status));
      if (pending.length) {
        const go = await confirmBox(
          'PILOT SP TO ALLOCATE',
          `${pending.map((p) => esc(pilotLabel(p)).toUpperCase() + ': ' + fmt(nd.pilotView[p.id].unallocated) + ' SP').join('<br>')}<br><br>Pilots must allocate all SP as they earn it. Open the Pilot Roster now?`,
          { yes: 'PILOT ROSTER', no: 'LATER' },
        );
        if (go) return app.go(`#/campaign/${c.id}/pilots`);
      }
      app.go(`#/campaign/${c.id}/log`);
    },
  };

  return {
    crumbs: [{ label: `SORTIE ${s.number || '??'}`, href: '' }],
    html,
    roots: { main: s },
    outputs,
    actions,
    after(root) {
      // After a failed LOG attempt, keep marking only the fields that are still missing.
      if (!missingBySortie[s.id] || locked) return;
      for (const i of validateSortie(s, c, prevWounded)) {
        $$(`[data-field="${CSS.escape(i.field)}"]`, root).forEach((el) => el.classList.add('missing'));
      }
    },
  };
}
