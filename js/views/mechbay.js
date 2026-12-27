// 'MECHBAY — force roster, purchases (PV × 40 SP), sales (PV × 20 SP), memorial.
import * as store from '../store.js';
import { UNIT_TYPES, num, unitLabel, pilotLabel, PV_TO_SP, SELL_RATE, FORCE_PV, killSum, loggedSorties } from '../rules.js';
import { esc, fmt, signed, modal, confirmBox, alertBox, toast, dateStr } from '../ui.js';
import { searchMUL, mulSearchUrl, mulUnitUrl } from '../mul.js';
import { adjustWarchest } from './sortie.js';

// Simplified Timber Wolf profile: beak cockpit, shoulder missile rack, reverse-jointed legs.
export const MECH_SVG = `<svg class="mech-sil" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor">
  <path fill-opacity=".45" d="M21.5 17h3l-4 6.5 6 5.5v1.5h-7v-1.5h2.5l-5.5-5z"/>
  <path fill-rule="evenodd" d="M2 12.5l5-2.5h7l-.5-4.5h9l.5 4.5h3l2.5 2v2.5l-2.5 2H9l-3.5-1.5z M4.5 12.4l3-1.2v1.4l-2.4.6z M15 7h6.6v1h-6.6z"/>
  <path d="M9.5 15h4v4.5l-1.5 2h-1.5l-1-2z M5 18.3h4.5v1.4H5z M16 15.5h6v3h-6z M17 17.5h3.5l-4.5 6 6 5.5h1.5v1.5H14v-1.5h3l-5-4.6z"/>
</svg>`;

function forceIssues(units) {
  const out = [];
  const bm = units.filter((u) => u.type === 'BM');
  const byChassis = {};
  for (const u of bm) (byChassis[(u.chassis || '').toLowerCase()] ||= []).push(u);
  for (const [k, list] of Object.entries(byChassis)) {
    if (!k) continue;
    if (list.length > 2) out.push(`MORE THAN 2 ${list[0].chassis.toUpperCase()} 'MECHS`);
    const vars = list.map((u) => (u.variant || '').toLowerCase());
    if (new Set(vars).size < vars.length) out.push(`DUPLICATE 'MECH VARIANT: ${unitLabel(list[0]).toUpperCase()}`);
  }
  const other = units.filter((u) => u.type !== 'BM');
  const byVar = {};
  for (const u of other) (byVar[unitLabel(u).toLowerCase()] ||= []).push(u);
  for (const list of Object.values(byVar)) if (list.length > 2) out.push(`MORE THAN 2 × ${unitLabel(list[0]).toUpperCase()}`);
  return out;
}

export function render(ctx) {
  const { c, d, ro } = ctx;
  const active = c.units.filter((u) => d.unitState[u.id].status === 'active');
  const gone = c.units.filter((u) => d.unitState[u.id].status !== 'active');
  const creation = !c.carriedFrom && loggedSorties(c).length === 0;
  const pvLeft = FORCE_PV - d.forcePV;
  const issues = forceIssues(active);

  // pilot currently associated with each unit (last sortie they piloted it)
  const lastPilot = {};
  for (const s of loggedSorties(c)) for (const [pid, r] of Object.entries(s.pilots || {})) if (r.present && r.unitId) lastPilot[r.unitId] = pid;

  const card = (u) => {
    const st = d.unitState[u.id];
    const t = UNIT_TYPES[u.type];
    const p = c.pilots.find((x) => x.id === lastPilot[u.id]);
    const k = killSum(st.kills);
    return `<div class="mech ${st.status !== 'active' ? 'gone' : ''}" data-act="editUnit" data-id="${u.id}" role="button">
      ${MECH_SVG}
      <div class="top"><div class="nm">${esc(u.chassis || 'UNNAMED').toUpperCase()}</div><div class="pv">${num(u.pv) || '??'}<small> PV</small></div></div>
      <div class="var">${esc(u.variant || '—').toUpperCase()}</div>
      <div class="row">
        <span class="tag">${u.type}</span><span class="tag">SZ ${num(u.size) || '?'}</span>${u.ene ? '<span class="tag">ENE</span>' : ''}
        ${u.origin === 'purchase' ? '<span class="tag">PURCHASED</span>' : u.origin === 'carried' ? '<span class="tag">VETERAN</span>' : ''}
        ${st.status === 'lost' ? '<span class="tag solid">LOST</span>' : st.status === 'sold' ? '<span class="tag solid">SOLD</span>' : ''}
      </div>
      ${u.stats ? `<div class="stat">MV ${esc(u.stats.move)} · A${esc(u.stats.armor)}/S${esc(u.stats.structure)} · DMG ${esc(u.stats.dmg)}</div>` : ''}
      <div class="stat">${st.fielded} SORTIES · ${k} KILLS · ${st.destroyedCount}× DESTROYED${p ? ' · ' + esc(pilotLabel(p)).toUpperCase() : ''}</div>
    </div>`;
  };

  const kia = c.pilots.filter((p) => d.pilotView[p.id].status === 'kia');
  const memorial = [
    ...gone.filter((u) => d.unitState[u.id].status === 'lost').map((u) => {
      const s = c.sorties.find((x) => x.id === d.unitState[u.id].lostIn);
      return `<tr><td>${esc(unitLabel(u)).toUpperCase()} (${num(u.pv)} PV)</td><td>UNIT LOST</td><td>SORTIE ${esc(s?.number || '?')} ${esc(s?.name || '').toUpperCase()}</td></tr>`;
    }),
    ...kia.map((p) => {
      const s = c.sorties.find((x) => x.id === d.pilotView[p.id].kia);
      return `<tr><td>${esc(pilotLabel(p)).toUpperCase()}${p.name && p.callsign ? ' (' + esc(p.name).toUpperCase() + ')' : ''}</td><td>KILLED IN ACTION</td><td>SORTIE ${esc(s?.number || '?')} ${esc(s?.name || '').toUpperCase()}</td></tr>`;
    }),
  ].join('');

  return {
    html: `<div class="toolbar">
        <span class="plate">${active.length} UNITS · ${d.forcePV} PV${creation ? ` · FORCE CREATION ${d.forcePV}/${FORCE_PV} PV` : ''}</span><span class="spacer"></span>
        ${ro ? '' : `<button class="bigkey reset small" data-act="adjust" type="button"><span>ADJUST WARCHEST</span></button>
        <button class="bigkey amber" data-act="addUnit" type="button"><span>+ ADD UNIT</span></button>`}
      </div>
      <div class="bezel"><div class="lcd lcd-pane" data-scroll="bay">
        ${creation ? `<div class="readouts" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:12px">
          <div class="readout ${pvLeft < 0 ? 'alert' : ''}"><div class="k">FORCE PV</div><div class="v">${d.forcePV}<small> / ${FORCE_PV}</small></div><div class="s">${pvLeft >= 0 ? pvLeft + ' PV UNSPENT' : -pvLeft + ' PV OVER'}</div></div>
          <div class="readout ${active.length < 8 ? 'alert' : ''}"><div class="k">UNITS</div><div class="v">${active.length}<small> / 8 MIN</small></div></div>
          <div class="readout"><div class="k">UNSPENT ▶ SP</div><div class="v">${fmt(Math.max(0, pvLeft) * PV_TO_SP)}</div><div class="s">40 SP PER PV</div></div>
          <div class="readout"><div class="k">WARCHEST</div><div class="v">${fmt(d.balance)}</div><div class="s">SP</div></div>
        </div>
        <div class="hint">New force (Rulebook p. 26): 400 PV at Skill 4, at least 8 units. Max two 'Mechs of one chassis (different variants); max two identical other units. Units added before your first logged sortie cost no SP.${pvLeft > 0 ? ' Unspent PV can be converted with ADJUST WARCHEST.' : ''}</div>` : ''}
        ${issues.length ? `<div class="small" style="margin-bottom:10px">${issues.map((i) => `<span class="inv">${esc(i)}</span>`).join(' ')}</div>` : ''}
        <div class="h2">ACTIVE FORCE <span class="r">${active.length} UNITS</span></div>
        ${active.length ? `<div class="bay">${active.map(card).join('')}</div>` : `<div class="empty">'MECHBAY EMPTY<small>${ro ? '' : 'TAP + ADD UNIT TO BUILD YOUR FORCE'}</small></div>`}
        ${gone.length ? `<div class="h2">LOST &amp; SOLD <span class="r">${gone.length}</span></div><div class="bay">${gone.map(card).join('')}</div>` : ''}
        <div class="h2">MEMORIAL <span class="r">UNITS LOST AND NAMED PILOTS KILLED IN ACTION</span></div>
        ${memorial ? `<table class="tbl">${memorial}</table>` : '<div class="hint">NO LOSSES RECORDED.</div>'}
      </div></div>`,
    actions: {
      adjust: () => adjustWarchest(c),
      addUnit: () => unitModal(ctx, null),
      editUnit: (el) => unitModal(ctx, c.units.find((u) => u.id === el.dataset.id)),
    },
  };
}

function libraryOptions() {
  return store
    .getState()
    .library.map((l) => `<option value="${esc((l.chassis + ' ' + (l.variant || '')).trim())}"></option>`)
    .join('');
}

async function unitModal(ctx, unit) {
  const { c, d, ro } = ctx;
  const isNew = !unit;
  const creation = !c.carriedFrom && loggedSorties(c).length === 0;
  const st = unit ? d.unitState[unit.id] : null;
  const locked = ro || (st && st.status !== 'active');
  const purchaseEntry = unit && c.ledger.find((l) => l.kind === 'purchase' && l.unitId === unit.id);
  const u = unit ? { ...unit } : { chassis: '', variant: '', type: 'BM', pv: '', size: '', ene: false, notes: '', stats: null, mulId: null };
  let acquire = isNew ? (creation ? 'initial' : 'purchase') : null;
  let costTouched = false;
  const dis = locked ? 'disabled' : '';

  const body = `
    ${isNew ? `<div class="h3" style="margin-top:0">MASTER UNIT LIST LOOKUP</div>
    <div class="mono-row" style="flex-wrap:nowrap">
      <input class="inp" name="q" placeholder="Search MUL, e.g. Warhammer WHM-6R" autocomplete="off" style="flex:1">
      <button class="lbtn" data-mul="go">QUERY MUL</button>
      <a class="lbtn" data-mul="open" href="https://masterunitlist.battletech.com" target="_blank" rel="noopener" style="text-decoration:none">OPEN MUL ↗</a>
    </div>
    <div class="mul-status" data-mul="status"></div>
    <div class="mul-results" data-mul="results" hidden></div>
    <div class="h3">UNIT DATA</div>` : ''}
    <datalist id="libList">${libraryOptions()}</datalist>
    <div class="grid4">
      <label class="fld span2"><span class="fld-l">CHASSIS / NAME</span><input class="inp" name="chassis" list="libList" value="${esc(u.chassis)}" placeholder="e.g. Warhammer" ${dis}></label>
      <label class="fld span2"><span class="fld-l">VARIANT</span><input class="inp" name="variant" value="${esc(u.variant)}" placeholder="e.g. WHM-6R" ${dis}></label>
      <label class="fld"><span class="fld-l">TYPE</span><select class="sel" name="type" ${dis}>
        ${Object.entries(UNIT_TYPES).map(([k, t]) => `<option value="${k}" ${k === u.type ? 'selected' : ''}>${k} — ${t.long.toUpperCase()}</option>`).join('')}</select></label>
      <label class="fld"><span class="fld-l">POINT VALUE (SKILL 4)</span><input class="inp num" name="pv" type="number" inputmode="numeric" value="${esc(u.pv)}" ${dis}></label>
      <label class="fld"><span class="fld-l">SIZE</span><input class="inp num" name="size" type="number" inputmode="numeric" min="1" max="4" value="${esc(u.size)}" ${dis}></label>
      <div class="fld"><span class="fld-l">ENE SPECIAL</span><button class="check ${u.ene ? 'on' : ''}" data-ene type="button" ${dis}><span class="box"></span>NO REARM COST</button></div>
      <label class="fld span-all"><span class="fld-l">NOTES</span><input class="inp" name="notes" value="${esc(u.notes || '')}" placeholder="Paint scheme, quirks, history…" ${dis}></label>
    </div>
    <div class="small dim" data-statline style="margin-top:6px">${u.stats ? `MUL: MV ${esc(u.stats.move)} · TMM ${esc(u.stats.tmm ?? '-')} · A${esc(u.stats.armor)}/S${esc(u.stats.structure)} · DMG ${esc(u.stats.dmg)} · OV ${esc(u.stats.ov)} · ${esc(u.stats.abilities)}` : ''}</div>
    ${u.mulId ? `<div class="small"><a href="${mulUnitUrl(u.mulId)}" target="_blank" rel="noopener" style="color:inherit">OPEN MUL ENTRY ↗</a></div>` : ''}
    ${isNew ? `<div class="h3">ACQUISITION</div>
      <div class="mono-row">
        <div class="seg" data-acq>
          <button class="lbtn ${acquire === 'initial' ? 'on' : ''}" data-acqv="initial">INITIAL FORCE (NO SP)</button>
          <button class="lbtn ${acquire === 'purchase' ? 'on' : ''}" data-acqv="purchase">PURCHASE</button>
        </div>
        <label class="fld" style="width:200px"><span class="fld-l">SP COST (PV × 40)</span><input class="inp num" name="cost" type="number" inputmode="numeric" value="${num(u.pv) * PV_TO_SP || ''}"></label>
        <span class="small">WARCHEST ${fmt(d.balance)} SP</span>
      </div>` : ''}
    ${!isNew && st ? `<div class="hint">${st.status === 'active' ? `ACQUIRED: ${u.origin === 'purchase' ? 'PURCHASED' + (purchaseEntry ? ' FOR ' + fmt(-purchaseEntry.amount) + ' SP' : '') : u.origin === 'carried' ? 'CARRIED FROM PREVIOUS CAMPAIGN' : 'INITIAL FORCE'} · RESALE VALUE ${fmt(num(u.pv) * SELL_RATE)} SP (PV × 20)` : st.status === 'lost' ? 'THIS UNIT WAS TRULY DESTROYED. EDIT THE AAR THAT LOST IT TO RESTORE IT.' : `SOLD FOR ${fmt(st.soldEntry?.amount)} SP.`}</div>` : ''}`;

  const buttons = [{ label: locked ? 'CLOSE' : 'CANCEL', value: null, kind: 'reset' }];
  if (!isNew && !locked) {
    buttons.push({ label: 'SELL', value: 'sell' });
    if (!st.fielded) buttons.push({ label: 'REMOVE', value: 'remove' });
  }
  if (!isNew && st?.status === 'sold' && !ro) buttons.push({ label: 'UNDO SALE', value: 'unsell' });
  if (!locked) buttons.push({ label: isNew ? 'ADD TO MECHBAY' : 'SAVE', value: 'save', kind: 'amber' });

  let mulResults = [];
  const r = await modal({
    title: isNew ? "ADD UNIT TO 'MECHBAY" : unitLabel(unit).toUpperCase() || 'UNIT',
    wide: true,
    body,
    buttons,
    onOpen(p) {
      const $ = (s) => p.querySelector(s);
      const fill = (m) => {
        $('[name=chassis]').value = m.chassis;
        $('[name=variant]').value = m.variant;
        $('[name=type]').value = m.type;
        $('[name=pv]').value = m.pv;
        $('[name=size]').value = m.size;
        u.ene = m.ene;
        u.stats = m.stats;
        u.mulId = m.mulId;
        $('[data-ene]').classList.toggle('on', u.ene);
        $('[data-statline]').textContent = m.stats ? `MUL: MV ${m.stats.move} · A${m.stats.armor}/S${m.stats.structure} · DMG ${m.stats.dmg} · ${m.stats.abilities}` : '';
        if ($('[name=cost]') && !costTouched) $('[name=cost]').value = num(m.pv) * PV_TO_SP;
      };
      p.addEventListener('click', async (e) => {
        if (e.target.closest('[data-ene]') && !locked) {
          u.ene = !u.ene;
          e.target.closest('[data-ene]').classList.toggle('on', u.ene);
        }
        const acq = e.target.closest('[data-acqv]');
        if (acq) {
          acquire = acq.dataset.acqv;
          p.querySelectorAll('[data-acqv]').forEach((b) => b.classList.toggle('on', b === acq));
        }
        const pick = e.target.closest('[data-pick]');
        if (pick) fill(mulResults[+pick.dataset.pick]);
        if (e.target.closest('[data-mul="go"]')) runQuery();
      });
      const runQuery = async () => {
        const q = $('[name=q]').value.trim();
        if (q.length < 2) return;
        const status = $('[data-mul="status"]');
        const res = $('[data-mul="results"]');
        status.innerHTML = '<span class="led warn"></span> QUERYING MASTER UNIT LIST…';
        $('[data-mul="open"]').href = mulSearchUrl(q);
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 9000);
          mulResults = await searchMUL(q, { signal: ctl.signal });
          clearTimeout(timer);
          if (!mulResults.length) {
            status.innerHTML = '<span class="led warn"></span> NO MATCHES. CHECK SPELLING OR ENTER MANUALLY.';
            res.hidden = true;
            return;
          }
          status.innerHTML = `<span class="led good"></span> ${mulResults.length} MATCHES — TAP ONE TO FILL THE FORM`;
          res.hidden = false;
          res.innerHTML = `<table class="tbl"><tr><th>UNIT</th><th>TYPE</th><th class="n">PV</th><th class="n">SZ</th><th>MV</th><th>DMG</th><th>ABILITIES</th></tr>
            ${mulResults.map((m, i) => `<tr class="clickable" data-pick="${i}"><td>${esc(m.chassis + ' ' + m.variant).toUpperCase()}</td><td>${esc(m.rawType || m.type)}</td><td class="n">${esc(m.pv)}</td><td class="n">${esc(m.size)}</td><td>${esc(m.stats.move)}</td><td>${esc(m.stats.dmg)}</td><td class="tiny-t">${esc(m.stats.abilities)}</td></tr>`).join('')}</table>`;
        } catch (err) {
          status.innerHTML = `<span class="led bad"></span> MUL LINK UNAVAILABLE FROM THIS BROWSER (OFFLINE OR BLOCKED). USE "OPEN MUL ↗" TO LOOK UP PV/SIZE, THEN ENTER THEM BELOW.`;
          res.hidden = true;
        }
      };
      $('[name=q]')?.addEventListener('keydown', (e) => e.key === 'Enter' && runQuery());
      $('[name=cost]')?.addEventListener('input', () => (costTouched = true));
      $('[name=pv]')?.addEventListener('input', () => {
        if ($('[name=cost]') && !costTouched) $('[name=cost]').value = num($('[name=pv]').value) * PV_TO_SP || '';
      });
      // Typing a known unit from the local library fills its data.
      $('[name=chassis]')?.addEventListener('change', () => {
        const v = $('[name=chassis]').value.trim().toLowerCase();
        const hit = store.getState().library.find((l) => (l.chassis + ' ' + (l.variant || '')).trim().toLowerCase() === v);
        if (hit) fill({ ...hit, mulId: null });
      });
    },
    collect(p, v) {
      if (v !== 'save') return null;
      const $ = (s) => p.querySelector(s);
      const data = {
        chassis: $('[name=chassis]').value.trim(),
        variant: $('[name=variant]').value.trim(),
        type: $('[name=type]').value,
        pv: $('[name=pv]').value === '' ? '' : +$('[name=pv]').value,
        size: $('[name=size]').value === '' ? '' : +$('[name=size]').value,
        notes: $('[name=notes]').value.trim(),
        cost: $('[name=cost]') ? num($('[name=cost]').value) : 0,
      };
      let bad = false;
      for (const k of ['chassis', 'pv', 'size']) {
        if (data[k] === '' || (k !== 'chassis' && !(data[k] > 0))) {
          $(`[name=${k}]`).classList.add('missing');
          bad = true;
        }
      }
      return bad ? false : data;
    },
  });
  if (!r) return;
  const action = r.value ?? r;

  if (action === 'save') {
    const data = r.data;
    if (isNew) {
      if (acquire === 'purchase' && data.cost > d.balance) {
        const ok = await confirmBox('INSUFFICIENT FUNDS', `COST ${fmt(data.cost)} SP EXCEEDS THE WARCHEST (${fmt(d.balance)} SP). BUY ON CREDIT ANYWAY?`, { yes: 'BUY ANYWAY' });
        if (!ok) return;
      }
      const nu = store.newUnit(c, {
        chassis: data.chassis, variant: data.variant, type: data.type, pv: data.pv, size: data.size,
        ene: !!u.ene, notes: data.notes, stats: u.stats, mulId: u.mulId, origin: acquire,
      });
      if (acquire === 'purchase' && data.cost) {
        store.addLedger(c, { kind: 'purchase', amount: -data.cost, unitId: nu.id, note: `Bought ${unitLabel(nu)} (${nu.pv} PV)` });
      }
      store.commit();
      toast(`${unitLabel(nu).toUpperCase()} ${acquire === 'purchase' ? 'PURCHASED ' + signed(-data.cost) + ' SP' : 'ADDED'}`);
    } else {
      Object.assign(unit, { chassis: data.chassis, variant: data.variant, type: data.type, pv: data.pv, size: data.size, ene: !!u.ene, notes: data.notes, stats: u.stats, mulId: u.mulId });
      store.rememberUnit(unit);
      store.commit();
    }
  } else if (action === 'sell') {
    const val = num(unit.pv) * SELL_RATE;
    const ok = await confirmBox('SELL UNIT', `SELL ${esc(unitLabel(unit)).toUpperCase()} FOR ${fmt(val)} SP (PV × 20)?`, { yes: 'SELL', danger: true });
    if (!ok) return;
    store.addLedger(c, { kind: 'sale', amount: val, unitId: unit.id, note: `Sold ${unitLabel(unit)} (${unit.pv} PV)` });
    store.commit();
    toast(`SOLD ${signed(val)} SP`);
  } else if (action === 'unsell') {
    c.ledger = c.ledger.filter((l) => !(l.kind === 'sale' && l.unitId === unit.id));
    store.commit();
  } else if (action === 'remove') {
    const refund = purchaseEntry ? ` THE PURCHASE (${fmt(-purchaseEntry.amount)} SP) WILL BE REFUNDED.` : '';
    const ok = await confirmBox('REMOVE UNIT', `DELETE ${esc(unitLabel(unit)).toUpperCase()} FROM THE RECORDS? USE THIS FOR DATA-ENTRY MISTAKES; USE SELL FOR A SALE.${refund}`, { yes: 'REMOVE', danger: true });
    if (!ok) return;
    c.units = c.units.filter((x) => x.id !== unit.id);
    c.ledger = c.ledger.filter((l) => l.unitId !== unit.id);
    for (const s of c.sorties) delete s.units[unit.id];
    store.commit();
  }
}
