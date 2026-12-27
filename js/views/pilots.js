// PILOT ROSTER and the digital Named Pilot card (SP allocation, Edge, awards).
import * as store from '../store.js';
import {
  deriveCampaign, pilotStats, nextThreshold, SKILL_T, EDGE_T, ABIL_T, BASE_SKILL, BASE_EDGE, PILOT_TYPES,
  KILL_TYPES, killSum, emptyKills, num, pilotLabel, unitLabel, loggedSorties, NEW_PILOT_COST, NEW_PILOT_SP, UNIT_TYPES,
} from '../rules.js';
import { esc, fmt, modal, confirmBox, alertBox, toast, dateStr, portraitSrc, svgUp, svgDown } from '../ui.js';
import { PORTRAITS } from '../portraits.js';
import { sfxStep, sfxUnlock, sfxError } from '../audio.js';

export const AWARDS = {
  mvp: { label: 'MOST VALUABLE PILOT', short: 'MVP' },
  purple: { label: 'PURPLE HEART', short: 'PURPLE HEART' },
  kia: { label: 'KILLED IN ACTION', short: 'IN MEMORIAM' },
  ace: { label: 'ACE — 5+ KILLS', short: 'ACE' },
  veteran: { label: 'CAMPAIGN VETERAN', short: 'VETERAN' },
  valor: { label: 'MEDAL OF VALOR', short: 'VALOR' },
  service: { label: 'DISTINGUISHED SERVICE', short: 'DIST. SERVICE' },
  survivor: { label: "SURVIVOR'S CROSS", short: 'SURVIVOR' },
  custom: { label: 'CUSTOM COMMENDATION', short: 'COMMENDATION' },
};

/** Career record for a pilot lineage across every campaign of the company. */
export function career(companyId, lineage) {
  const out = { sorties: 0, kills: emptyKills(), mvp: 0, wounds: 0, unitDestroyed: 0, campaigns: [], awards: [] };
  const camps = store.campaignsOf(companyId).sort((a, b) => a.createdAt - b.createdAt);
  for (const c of camps) {
    const p = c.pilots.find((x) => (x.lineage || x.id) === lineage);
    if (!p) continue;
    const d = deriveCampaign(c);
    const v = d.pilotView[p.id];
    out.sorties += v.sorties;
    out.mvp += v.mvp;
    out.wounds += v.wounds;
    out.unitDestroyed += v.unitDestroyed;
    for (const k of KILL_TYPES) out.kills[k.key] += v.kills[k.key];
    out.campaigns.push({ c, sorties: v.sorties, status: c.status });
    for (const a of v.awards) out.awards.push({ ...a, campaign: c });
    if (c.status === 'complete' && v.sorties > 0) out.awards.push({ kind: 'veteran', auto: true, campaign: c, note: c.name });
  }
  if (killSum(out.kills) >= 5) out.awards.push({ kind: 'ace', auto: true });
  return out;
}

const ribbon = (a, removable = false) => {
  const def = AWARDS[a.kind] || AWARDS.custom;
  const label = (a.kind === 'custom' && a.note ? a.note.toUpperCase() : def.short) + (a.count > 1 ? ' ×' + a.count : '');
  const title = [def.label, a.note, a.campaign?.name, a.sortieNo ? 'SORTIE ' + a.sortieNo : ''].filter(Boolean).join(' · ');
  return `<span class="ribbon rb-${a.kind}" title="${esc(title)}"><i></i>${esc(label)}${removable ? `<span class="x" data-act="delAward" data-id="${a.id}" role="button" aria-label="remove">✕</span>` : ''}</span>`;
};

/** Collapse repeated auto awards (e.g. 3× MVP) into one ribbon with a count. */
function ribbonsFor(p, car) {
  const counts = {};
  for (const a of car.awards) counts[a.kind] = (counts[a.kind] || 0) + 1;
  const autos = Object.entries(counts).map(([kind, count]) => ribbon({ kind, count }));
  const manual = (p.awards || []).map((a) => ribbon(a, true));
  return [...autos, ...manual].join('');
}

function usedPortraits(c, exceptId) {
  return new Set(c.pilots.filter((p) => p.id !== exceptId && p.portrait).map((p) => p.portrait));
}

function randomPortrait(c, gender, exceptId, current) {
  const used = usedPortraits(c, exceptId);
  const all = PORTRAITS[gender].map((n) => `${gender}/${n}`);
  let pool = all.filter((x) => !used.has(x) && x !== current);
  if (!pool.length) pool = all.filter((x) => x !== current);
  return pool[Math.floor(Math.random() * pool.length)];
}

const pt = (p, kia, cls = '') => {
  const src = portraitSrc(p);
  return `<div class="pt ${kia ? 'kia' : ''} ${cls}">${src ? `<img src="${src}" alt="" loading="lazy">` : '<div class="none">?</div>'}</div>`;
};

// ============ ROSTER ============
export function renderRoster(ctx) {
  const { c, d, ro, app } = ctx;
  const living = c.pilots.filter((p) => !['kia', 'dismissed'].includes(d.pilotView[p.id].status));
  const fallen = c.pilots.filter((p) => ['kia', 'dismissed'].includes(d.pilotView[p.id].status));
  const card = (p) => {
    const v = d.pilotView[p.id];
    const kia = v.status === 'kia';
    return `<div class="pcard ${kia ? 'kia' : ''}" data-href="#/campaign/${c.id}/pilots/${p.id}" role="button">
      ${pt(p, kia)}
      <div style="min-width:0">
        <div class="nm">${esc(p.callsign || 'NO CALLSIGN').toUpperCase()}</div>
        <div class="real">${esc(p.name || '—').toUpperCase()} · ${p.type}</div>
        <div class="pstats">
          <div class="pstat"><div class="k">SKILL</div><div class="v">${v.stats.skill}</div></div>
          <div class="pstat"><div class="k">EDGE</div><div class="v">${v.stats.edge}</div></div>
          <div class="pstat"><div class="k">ABIL</div><div class="v">${v.stats.abil}</div></div>
          <div class="pstat"><div class="k">SP</div><div class="v">${fmt(v.totalSP)}</div></div>
        </div>
        <div class="flags">
          ${v.status === 'wounded' ? '<span class="tag solid">WOUNDED</span>' : ''}
          ${kia ? '<span class="tag solid">KIA</span>' : ''}${v.status === 'dismissed' ? '<span class="tag">RETIRED</span>' : ''}
          ${v.unallocated > 0 && !kia ? `<span class="tag warn">${fmt(v.unallocated)} SP TO ALLOCATE</span>` : ''}
          ${v.learned < v.stats.abil && !kia ? '<span class="tag warn">CHOOSE EDGE ABILITY</span>' : ''}
          ${v.mvp ? `<span class="tag">★ MVP ×${v.mvp}</span>` : ''}
          <span class="tag">${v.sorties} SORTIES · ${killSum(v.kills)} KILLS</span>
        </div>
      </div>
    </div>`;
  };
  return {
    html: `<div class="toolbar">
        <span class="plate">${living.length} NAMED PILOTS · 2–6 ALLOWED</span><span class="spacer"></span>
        ${ro ? '' : '<button class="bigkey amber" data-act="hire" type="button"><span>+ ADD PILOT</span></button>'}
      </div>
      <div class="bezel"><div class="lcd lcd-pane" data-scroll="roster">
        ${living.length > 6 ? '<div class="small"><span class="inv">MORE THAN 6 NAMED PILOTS</span></div>' : ''}
        <div class="h2">ACTIVE ROSTER</div>
        ${living.length ? `<div class="roster">${living.map(card).join('')}</div>` : `<div class="empty">NO NAMED PILOTS<small>${ro ? '' : 'ADD 2–6 PILOTS · 4 RECOMMENDED FOR A FIRST CAMPAIGN'}</small></div>`}
        ${fallen.length ? `<div class="h2">FALLEN &amp; RETIRED</div><div class="roster">${fallen.map(card).join('')}</div>` : ''}
      </div></div>`,
    actions: {
      async hire() {
        const started = loggedSorties(c).length > 0;
        let charge = false;
        if (started) {
          const r = await modal({
            title: 'HIRE NAMED PILOT',
            body: `<div class="msg-pane">A NEW NAMED PILOT JOINS WITH ${NEW_PILOT_SP} SP TO ALLOCATE.<br><br>
              Hiring costs ${NEW_PILOT_COST} SP (Rulebook p. 34). Charge the warchest now? Choose NO CHARGE if you're recording it on a sortie's Personnel line instead.</div>`,
            buttons: [
              { label: 'CANCEL', value: null, kind: 'reset' },
              { label: 'NO CHARGE', value: 'free' },
              { label: `CHARGE ${NEW_PILOT_COST} SP`, value: 'charge', kind: 'amber' },
            ],
          });
          if (!r) return;
          charge = r === 'charge';
        }
        const gender = Math.random() < 0.5 ? 'male' : 'female';
        const p = store.newPilot(c, { gender, portrait: randomPortrait(c, gender), origin: started ? 'hired' : 'initial' });
        if (charge) store.addLedger(c, { kind: 'hire', amount: -NEW_PILOT_COST, note: 'Hired named pilot', pilotId: p.id });
        store.commit({ silent: true });
        app.go(`#/campaign/${c.id}/pilots/${p.id}`);
      },
    },
  };
}

// ============ PILOT CARD ============
function thrTable(col, list, spent, labelFn) {
  const next = list.find((t) => t > spent);
  return `<table class="thr">${list
    .map((t, i) => `<tr class="${spent >= t ? 'hit' : t === next ? 'nextup' : ''}"><td>${labelFn(i)}</td><td>${t}</td></tr>`)
    .join('')}</table>`;
}

export function renderPilot(ctx) {
  const { c, d, ro, app, co } = ctx;
  const p = c.pilots.find((x) => x.id === ctx.params.sub);
  if (!p) return { redirect: `#/campaign/${c.id}/pilots` };
  const v = d.pilotView[p.id];
  const kia = v.status === 'kia';
  const locked = ro || kia;
  const dis = locked ? 'disabled' : '';
  const car = career(co.id, p.lineage || p.id);
  const locks = p.lockedAlloc || { skill: 0, edge: 0, abil: 0 };
  const typeLocked = loggedSorties(c).some((s) => s.pilots?.[p.id]?.present) || p.origin === 'carried';

  const col = (key, title, statVal, list, labelFn, unit) => {
    const spent = num(p.alloc[key]);
    const nt = nextThreshold(key, spent);
    const prevT = [0, ...list].filter((t) => t <= spent).pop();
    const pct = nt ? Math.round(((spent - prevT) / (nt.next - prevT)) * 100) : 100;
    return `<div class="alloc-col">
      <div class="cap"><span class="k">${title}</span><span class="tiny-t dim">${unit}</span></div>
      <div class="stat" data-stat="${key}">${statVal}</div>
      <div class="clicker-row">
        <button class="arrow lg" data-act="alloc" data-col="${key}" data-dir="-1" data-repeat ${dis || (spent <= num(locks[key]) ? 'disabled' : '')} aria-label="remove 10 SP">${svgDown}</button>
        <div class="minilcd">${spent}</div>
        <button class="arrow lg" data-act="alloc" data-col="${key}" data-dir="1" data-repeat ${dis || (v.unallocated <= 0 ? 'disabled' : '')} aria-label="add 10 SP">${svgUp}</button>
      </div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="tiny-t">${nt ? `NEXT AT ${nt.next} · NEED ${nt.need} SP` : 'MAXIMUM REACHED'}${num(locks[key]) ? ` · ${locks[key]} LOCKED` : ''}</div>
      ${thrTable(key, list, spent, labelFn)}
    </div>`;
  };

  const slots = Math.max(v.stats.abil, (p.abilities || []).length);
  const allAbilities = new Set();
  for (const cc of store.campaignsOf(co.id)) for (const pp of cc.pilots) for (const a of pp.abilities || []) if (a) allAbilities.add(a);

  const genderBtns = ['male', 'female'].map((g) => `<button class="lbtn sm ${p.gender === g ? 'on' : ''}" data-act="gender" data-g="${g}" ${dis}>${g === 'male' ? 'MALE' : 'FEMALE'}</button>`).join('');

  const sortiesHere = loggedSorties(c).filter((s) => s.pilots?.[p.id]);
  const history = sortiesHere
    .map((s) => {
      const r = s.pilots[p.id];
      const u = c.units.find((x) => x.id === r.unitId);
      const k = killSum(r.kills);
      return `<tr class="clickable" data-href="#/campaign/${c.id}/log/${s.id}"><td>${esc(s.number)}</td><td>${esc(s.name).toUpperCase()}</td>
        <td>${r.present ? esc(unitLabel(u)).toUpperCase() : '<span class="dim">SAT OUT</span>'}</td><td class="n">${r.present ? k : ''}</td>
        <td>${s.mvp === p.id ? '★MVP ' : ''}${r.kia ? 'KIA' : r.wounded ? 'WOUNDED' : ''}${r.present && r.unitId && ['destroyed', 'truly'].includes(s.units?.[r.unitId]?.condition) ? ' UNIT DESTROYED' : ''}</td>
        <td class="n">+${fmt(num(r.sp) + (s.mvp === p.id ? 20 : 0))}</td></tr>`;
    })
    .join('');

  const html = `<div class="toolbar">
      <span class="plate">NAMED PILOT CARD</span><span class="spacer"></span>
      ${!ro && !kia ? `<button class="bigkey reset small" data-act="retire" type="button"><span>${v.status === 'dismissed' ? 'REINSTATE' : sortiesHere.length ? 'RETIRE' : 'DELETE'}</span></button>` : ''}
      <button class="bigkey small" data-href="#/campaign/${c.id}/pilots" type="button"><span>◀ ROSTER</span></button>
    </div>
    <div class="bezel"><div class="lcd lcd-pane" data-scroll="pilot-${p.id}" data-root="main">
      <div class="pdetail">
        <div>
          ${pt(p, kia)}
          <div class="pt-ctrls">${genderBtns}</div>
          <div class="pt-ctrls">
            <button class="lbtn" data-act="shuffle" ${dis}>⟳ SHUFFLE</button>
            <button class="lbtn" data-act="pickPortrait" ${dis}>PICK</button>
          </div>
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px">
            ${kia ? '<span class="tag solid">KILLED IN ACTION</span>' : v.status === 'wounded' ? '<span class="tag solid">WOUNDED — SITS OUT NEXT SORTIE</span>' : v.status === 'dismissed' ? '<span class="tag">RETIRED</span>' : '<span class="tag">FIT FOR DUTY</span>'}
            <span class="tag">${p.origin === 'carried' ? 'VETERAN OF PRIOR CAMPAIGN' : p.origin === 'hired' ? 'HIRED MID-CAMPAIGN' : 'FOUNDING PILOT'}</span>
          </div>
        </div>
        <div style="min-width:0">
          <div class="grid4">
            <label class="fld span2"><span class="fld-l">CALLSIGN</span><input class="inp" data-bind="callsign" value="${esc(p.callsign)}" maxlength="30" placeholder="e.g. Wiley" ${dis}></label>
            <label class="fld"><span class="fld-l">NAME</span><input class="inp" data-bind="name" value="${esc(p.name)}" maxlength="40" placeholder="Full name" ${dis}></label>
            <label class="fld"><span class="fld-l">TYPE ${typeLocked ? '(LOCKED)' : ''}</span><select class="sel" data-bind="type" data-rerender ${dis || (typeLocked ? 'disabled' : '')}>
              ${PILOT_TYPES.map((t) => `<option value="${t}" ${p.type === t ? 'selected' : ''}>${t} — ${UNIT_TYPES[t].long.toUpperCase()}</option>`).join('')}</select></label>
          </div>

          <div class="unalloc ${v.unallocated > 0 && !locked ? 'pending' : ''}">
            <div><div class="fld-l">TOTAL SP EARNED</div><div class="v">${fmt(v.totalSP)}</div></div>
            <div style="font-size:48px">=</div>
            <div><div class="fld-l">ALLOCATED</div><div class="v">${fmt(v.allocated)}</div></div>
            <div style="font-size:48px">+</div>
            <div><div class="fld-l">UNALLOCATED</div><div class="v">${fmt(v.unallocated)}</div></div>
            <div class="small" style="margin-left:auto;text-align:right">${v.unallocated > 0 ? 'USE THE ▲▼ KEYS: 10 SP PER PRESS<br>(HOLD TO REPEAT)' : v.unallocated < 0 ? '<span class="inv">OVER-ALLOCATED</span>' : 'ALL SP ALLOCATED'}<br>
              <span class="tiny-t dim">START ${fmt(p.baseSP)} · SORTIES +${fmt(v.spFromSorties)}</span></div>
          </div>

          <div class="alloc-cols">
            ${col('skill', 'SKILL', v.stats.skill, SKILL_T, (i) => `SKILL ${BASE_SKILL - 1 - i}`, 'BASE 4')}
            ${col('edge', 'EDGE TOKENS', v.stats.edge, EDGE_T, (i) => `${BASE_EDGE + 1 + i} TOKENS`, 'BASE 1')}
            ${col('abil', '# EDGE ABILITIES', v.stats.abil, ABIL_T, (i) => `${i + 1} ABILIT${i ? 'IES' : 'Y'}`, 'BASE 0')}
          </div>
        </div>
      </div>

      <div class="grid2" style="margin-top:6px">
        <div>
          <div class="h2">EDGE ABILITIES LEARNED <span class="r">${v.learned}/${v.stats.abil}</span></div>
          <datalist id="abilList">${[...allAbilities].map((a) => `<option value="${esc(a)}"></option>`).join('')}</datalist>
          <div class="abil-list">
            ${slots ? Array.from({ length: slots }, (_, i) => {
              const val = p.abilities?.[i] || '';
              const over = i >= v.stats.abil;
              return `<div class="abil-row"><span class="ix">${i + 1}</span>
                <input class="inp ${!val && !over && !locked ? 'missing' : ''}" list="abilList" data-bind="abilities.${i}" value="${esc(val)}" placeholder="${over ? 'NOT YET UNLOCKED' : 'CHOOSE FROM YOUR EDGE ABILITY CARDS'}" ${dis}>
                ${over && !locked ? `<button class="lbtn sm" data-act="delAbility" data-i="${i}">✕</button>` : '<span></span>'}</div>`;
            }).join('') : '<div class="hint">ALLOCATE 60 SP TO # EDGE ABILITIES TO UNLOCK THE FIRST ONE.</div>'}
          </div>
          <div class="h2">AWARDS <span class="r">${!locked ? '<button class="lbtn sm" data-act="addAward">+ AWARD</button>' : ''}</span></div>
          <div class="ribbons">${ribbonsFor(p, car) || '<span class="hint">NO AWARDS YET. MVP, PURPLE HEART, ACE AND VETERAN RIBBONS ARE AWARDED AUTOMATICALLY.</span>'}</div>
          <div class="h2">NOTES / BIO</div>
          <textarea class="txt" data-bind="notes" placeholder="Background, personality, grudges…" ${dis}>${esc(p.notes || '')}</textarea>
        </div>
        <div>
          <div class="h2">SERVICE RECORD <span class="r">THIS CAMPAIGN / CAREER</span></div>
          <table class="tbl">
            <tr><th>RECORD</th><th class="n">CAMPAIGN</th><th class="n">CAREER</th></tr>
            <tr><td>SORTIES DEPLOYED</td><td class="n">${v.sorties}</td><td class="n">${car.sorties}</td></tr>
            ${KILL_TYPES.map((k) => `<tr><td>${k.label} DESTROYED</td><td class="n">${v.kills[k.key]}</td><td class="n">${car.kills[k.key]}</td></tr>`).join('')}
            <tr class="total"><td>TOTAL KILLS</td><td class="n">${killSum(v.kills)}</td><td class="n">${killSum(car.kills)}</td></tr>
            <tr><td>OWN UNIT DESTROYED (DEATHS)</td><td class="n">${v.unitDestroyed}</td><td class="n">${car.unitDestroyed}</td></tr>
            <tr><td>K/D RATIO</td><td class="n">${v.unitDestroyed ? (killSum(v.kills) / v.unitDestroyed).toFixed(2) : killSum(v.kills) ? '∞' : '—'}</td><td class="n">${car.unitDestroyed ? (killSum(car.kills) / car.unitDestroyed).toFixed(2) : killSum(car.kills) ? '∞' : '—'}</td></tr>
            <tr><td>WOUNDS</td><td class="n">${v.wounds}</td><td class="n">${car.wounds}</td></tr>
            <tr><td>MVP AWARDS</td><td class="n">${v.mvp}</td><td class="n">${car.mvp}</td></tr>
          </table>
          <div class="h2">CAMPAIGNS &amp; SORTIES PLAYED</div>
          <table class="tbl">${car.campaigns.map((x) => `<tr class="clickable" data-href="#/campaign/${x.c.id}"><td>${esc(x.c.name).toUpperCase()}</td><td>${x.status === 'complete' ? 'COMPLETE' : 'ACTIVE'}</td><td class="n">${x.sorties} SORTIES</td></tr>`).join('')}</table>
          ${history ? `<div class="h2">SORTIE HISTORY</div><table class="tbl"><tr><th>NO.</th><th>SORTIE</th><th>UNIT</th><th class="n">KILLS</th><th>NOTES</th><th class="n">SP</th></tr>${history}</table>` : ''}
        </div>
      </div>
    </div></div>`;

  const actions = {
    alloc(el) {
      const key = el.dataset.col;
      const dir = +el.dataset.dir;
      const cur = deriveCampaign(c).pilotView[p.id];
      const spent = num(p.alloc[key]);
      const before = pilotStats(p.alloc)[key];
      let step;
      if (dir > 0) {
        if (cur.unallocated <= 0) return sfxError();
        // 10 SP per press; an odd remainder (e.g. a 35 SP half share) rounds back onto the 10s grid.
        step = Math.min(10 - (spent % 10), cur.unallocated);
      } else {
        const floor = num(locks[key]);
        if (spent <= floor) return sfxError();
        step = -Math.min(spent % 10 || 10, spent - floor);
      }
      p.alloc[key] = spent + step;
      const after = pilotStats(p.alloc)[key];
      if (after !== before && dir > 0) {
        sfxUnlock();
        flashKey = key;
        if (key === 'abil') toast('EDGE ABILITY UNLOCKED — CHOOSE ONE');
        else if (key === 'skill') toast(`SKILL ${after} REACHED`);
        else toast(`${after} EDGE TOKENS`);
      } else sfxStep(dir > 0);
      store.commit();
    },
    gender(el) {
      if (p.gender === el.dataset.g) return;
      p.gender = el.dataset.g;
      p.portrait = randomPortrait(c, p.gender, p.id);
      store.commit();
    },
    shuffle() {
      p.portrait = randomPortrait(c, p.gender || 'male', p.id, p.portrait);
      store.commit();
    },
    async pickPortrait() {
      const used = usedPortraits(c, p.id);
      let gender = p.gender || 'male';
      const grid = (g) =>
        PORTRAITS[g]
          .map((n) => {
            const id = `${g}/${n}`;
            return `<button class="${id === p.portrait ? 'sel-on' : ''} ${used.has(id) ? 'taken' : ''}" data-pp="${id}" title="${used.has(id) ? 'IN USE BY ANOTHER PILOT' : ''}"><img src="assets/portraits/${id}.jpg" alt="" loading="lazy"></button>`;
          })
          .join('');
      const r = await modal({
        title: 'SELECT PORTRAIT',
        wide: true,
        body: `<div class="seg" style="margin-bottom:10px"><button class="lbtn ${gender === 'male' ? 'on' : ''}" data-pg="male">MALE</button><button class="lbtn ${gender === 'female' ? 'on' : ''}" data-pg="female">FEMALE</button><span class="small dim" style="align-self:center">DIMMED = ALREADY ON YOUR ROSTER</span></div><div class="portrait-grid">${grid(gender)}</div>`,
        buttons: [{ label: 'CANCEL', value: null, kind: 'reset' }],
        onOpen(panel, done) {
          panel.addEventListener('click', (e) => {
            const g = e.target.closest('[data-pg]');
            if (g) {
              gender = g.dataset.pg;
              panel.querySelectorAll('[data-pg]').forEach((b) => b.classList.toggle('on', b === g));
              panel.querySelector('.portrait-grid').innerHTML = grid(gender);
            }
            const pp = e.target.closest('[data-pp]');
            if (pp) done(pp.dataset.pp);
          });
        },
      });
      if (!r) return;
      p.portrait = r;
      p.gender = r.split('/')[0];
      store.commit();
    },
    delAbility(el) {
      p.abilities.splice(+el.dataset.i, 1);
      store.commit();
    },
    async addAward() {
      const r = await modal({
        title: 'AWARD COMMENDATION',
        body: `<div class="seg" data-kinds>${['valor', 'service', 'survivor', 'custom']
          .map((k, i) => `<button class="lbtn ${i === 0 ? 'on' : ''}" data-k="${k}">${AWARDS[k].label}</button>`)
          .join('')}</div>
          <label class="fld" style="margin-top:12px"><span class="fld-l">CITATION / NAME (REQUIRED FOR CUSTOM)</span><input class="inp" name="note" maxlength="50" placeholder="e.g. Held the bridge at Kessel"></label>`,
        buttons: [{ label: 'CANCEL', value: null, kind: 'reset' }, { label: 'AWARD', value: true, kind: 'amber' }],
        onOpen: (panel) =>
          panel.addEventListener('click', (e) => {
            const k = e.target.closest('[data-k]');
            if (k) panel.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('on', b === k));
          }),
        collect: (panel) => {
          const kind = panel.querySelector('[data-k].on').dataset.k;
          const note = panel.querySelector('[name=note]').value.trim();
          if (kind === 'custom' && !note) {
            panel.querySelector('[name=note]').classList.add('missing');
            return false;
          }
          return { kind, note };
        },
      });
      if (!r) return;
      p.awards = p.awards || [];
      p.awards.push({ id: store.uid(), kind: r.data.kind, note: r.data.note, date: store.today(), campaignId: c.id });
      store.commit();
      toast('AWARD GRANTED');
    },
    delAward(el) {
      p.awards = (p.awards || []).filter((a) => a.id !== el.dataset.id);
      store.commit();
    },
    async retire() {
      if (v.status === 'dismissed') {
        p.dismissed = false;
        return store.commit();
      }
      if (!sortiesHere.length && p.origin !== 'carried') {
        if (!(await confirmBox('DELETE PILOT', `DELETE ${esc(pilotLabel(p)).toUpperCase()}? THIS PILOT HAS NO SORTIE HISTORY.`, { yes: 'DELETE', danger: true }))) return;
        c.pilots = c.pilots.filter((x) => x.id !== p.id);
        c.ledger = c.ledger.filter((l) => l.pilotId !== p.id);
        for (const s of c.sorties) {
          delete s.pilots[p.id];
          if (s.mvp === p.id) s.mvp = '';
        }
        store.commit({ silent: true });
        return app.go(`#/campaign/${c.id}/pilots`);
      }
      if (!(await confirmBox('RETIRE PILOT', `RETIRE ${esc(pilotLabel(p)).toUpperCase()} FROM ACTIVE DUTY? THEY KEEP THEIR RECORD BUT WON'T APPEAR IN NEW AARS OR CARRY TO THE NEXT CAMPAIGN.`, { yes: 'RETIRE' }))) return;
      p.dismissed = true;
      store.commit();
    },
  };

  return {
    crumbs: [{ label: (p.callsign || 'PILOT').toUpperCase(), href: '' }],
    html,
    roots: { main: p },
    actions,
    onBind(path) {
      if (path.startsWith('abilities.')) p.abilities = (p.abilities || []).map((a) => a ?? '');
    },
    after(root) {
      if (flashKey) {
        root.querySelector(`[data-stat="${flashKey}"]`)?.classList.add('flash');
        flashKey = null;
      }
    },
  };
}
let flashKey = null;
