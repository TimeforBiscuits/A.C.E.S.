// A.C.E.S. rules engine — pure functions, no DOM.
// Everything about a campaign's current state (warchest, pilot stats, unit
// losses, awards) is DERIVED from its logged sorties + ledger, so editing an
// old sortie automatically corrects everything downstream.
//
// Rule references are to the BattleTech: Aces Rulebook (After-Sortie Steps,
// pp. 33-37; Named Pilot Setup p. 27; Difficulty p. 28-29).

export const UNIT_TYPES = {
  BM: { label: "'MECH", long: 'BattleMech', salvage: 4, repairMult: 1 },
  CV: { label: 'VEHICLE', long: 'Combat Vehicle', salvage: 6, repairMult: 0.5 },
  BA: { label: 'BATTLE ARMOR', long: 'Battle Armor', salvage: 8, repairMult: 0.5 },
  CI: { label: 'INFANTRY', long: 'Conventional Infantry', salvage: 10, repairMult: 0.5 },
};
export const PILOT_TYPES = ['BM', 'CV', 'BA'];

// Kill / loss categories used by AARs and stats.
export const KILL_TYPES = [
  { key: 'bm', label: "'MECHS", short: 'MECH' },
  { key: 'cv', label: 'VEHICLES', short: 'VEH' },
  { key: 'ba', label: 'BATTLE ARMOR', short: 'BA' },
  { key: 'ci', label: 'INFANTRY', short: 'INF' },
  { key: 'em', label: 'EMPLACEMENTS', short: 'EMPL' },
  { key: 'ot', label: 'OTHER / AERO', short: 'OTHER' },
];
export const typeToKill = { BM: 'bm', CV: 'cv', BA: 'ba', CI: 'ci' };

// Unit condition after a sortie -> repair cost per (effective) Size.
export const CONDITIONS = [
  { key: 'none', label: 'UNDAMAGED', short: 'OK', repair: 0 },
  { key: 'armor', label: 'ARMOR DAMAGE ONLY', short: 'ARMOR', repair: 20 },
  { key: 'structure', label: 'STRUCTURE / CRITS', short: 'STRUC', repair: 40 },
  { key: 'crippled', label: 'CRIPPLED', short: 'CRIPPLD', repair: 60 },
  { key: 'destroyed', label: 'DESTROYED (SALVAGED)', short: 'DESTROYD', repair: 100 },
  { key: 'truly', label: 'TRULY DESTROYED (LOST)', short: 'LOST', repair: 0 },
];
export const isDestroyed = (c) => c === 'destroyed' || c === 'truly';

// Named Pilot card thresholds (Rulebook p. 27).
export const SKILL_T = [400, 900, 1900, 3400]; // Skill 3,2,1,0
export const EDGE_T = [60, 120, 200, 300, 420, 560, 720, 900, 1100]; // tokens 2..10
export const ABIL_T = [60, 180, 360, 600, 900]; // abilities 1..5
export const BASE_SKILL = 4;
export const BASE_EDGE = 1;
export const NEW_PILOT_SP = 150;
export const MVP_BONUS = 20;
export const PV_TO_SP = 40;
export const SELL_RATE = 20;
export const REARM_COST = 20;
export const PERSONNEL_COST = 100;
export const NEW_PILOT_COST = 150;
export const START_WARCHEST = 400;
export const FORCE_PV = 400;

export const DIFFICULTY = {
  rookie: { label: 'ROOKIE', sp: 120, pv: 20 },
  standard: { label: 'STANDARD', sp: 100, pv: 0 },
  veteran: { label: 'VETERAN', sp: 90, pv: -10 },
  elite: { label: 'ELITE', sp: 80, pv: -20 },
  legendary: { label: 'LEGENDARY', sp: 70, pv: -30 },
};

// Existing-force difficulty modifier from total Named Pilot SP (p. 29).
export function veteranPvMod(totalPilotSP) {
  if (totalPilotSP <= 3000) return 0;
  if (totalPilotSP <= 6000) return -10;
  if (totalPilotSP <= 9000) return -20;
  if (totalPilotSP <= 12000) return -30;
  return -40;
}

export const num = (v) => {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const blank = (v) => v === '' || v === null || v === undefined;

const countReached = (arr, v) => arr.filter((t) => v >= t).length;

export function pilotStats(alloc) {
  const a = alloc || {};
  const skill = BASE_SKILL - countReached(SKILL_T, num(a.skill));
  const edge = BASE_EDGE + countReached(EDGE_T, num(a.edge));
  const abil = countReached(ABIL_T, num(a.abil));
  return { skill, edge, abil };
}

// Next threshold for a column: { next, need } or null when maxed.
export function nextThreshold(column, spent) {
  const t = column === 'skill' ? SKILL_T : column === 'edge' ? EDGE_T : ABIL_T;
  const next = t.find((x) => x > num(spent));
  return next === undefined ? null : { next, need: next - num(spent) };
}

export const allocTotal = (a) => num(a?.skill) + num(a?.edge) + num(a?.abil);

// ---------- Sortie accounting ----------

export function effectiveSize(unit) {
  const mult = UNIT_TYPES[unit?.type]?.repairMult ?? 1;
  return num(unit?.size) * mult;
}

/**
 * Compute the full Sortie Log accounting for one sortie.
 * @param sortie the sortie record
 * @param units  the campaign's units (to look up type/size/ENE)
 * @param pilots the campaign's pilots
 */
export function sortieAccounts(sortie, units, pilots) {
  const s = sortie;
  const unitById = Object.fromEntries(units.map((u) => [u.id, u]));
  const pilotRows = s.pilots || {};
  const pilotUnit = {}; // unitId -> pilotId (named pilot at the controls)
  for (const [pid, r] of Object.entries(pilotRows)) {
    if (r.present && r.unitId) pilotUnit[r.unitId] = pid;
  }

  const primary = num(s.income?.primary);
  const other = num(s.income?.other);
  const diffPct = blank(s.income?.diffPct) ? 100 : num(s.income?.diffPct);
  const incomeBase = primary + other;
  const income = Math.round((incomeBase * diffPct) / 100) + num(s.income?.extra);

  let rearmUnits = 0;
  let genericCasualties = 0;
  const repairSize = { destroyed: 0, crippled: 0, structure: 0, armor: 0 };
  for (const [uid, r] of Object.entries(s.units || {})) {
    if (!r.fielded) continue;
    const u = unitById[uid];
    if (!u) continue;
    const cond = r.condition || 'none';
    if (cond !== 'truly' && !u.ene) rearmUnits++;
    if (repairSize[cond] !== undefined) repairSize[cond] += effectiveSize(u);
    if (!pilotUnit[uid] && (r.crew === 'wounded' || r.crew === 'killed')) genericCasualties++;
  }
  let namedWounded = 0;
  for (const [pid, r] of Object.entries(pilotRows)) {
    if (r.present && r.wounded && !r.kia && pilots.some((p) => p.id === pid)) namedWounded++;
  }
  const personnelCount = genericCasualties + namedWounded;
  const newPilots = num(s.expenses?.newPilots);

  const recon = num(s.expenses?.recon);
  const waypoints = num(s.expenses?.waypoints);
  const rearm = rearmUnits * REARM_COST;
  const personnel = personnelCount * PERSONNEL_COST;
  const hires = newPilots * NEW_PILOT_COST;
  const repairs =
    repairSize.destroyed * 100 + repairSize.crippled * 60 + repairSize.structure * 40 + repairSize.armor * 20;
  const otherExp = num(s.expenses?.other);
  const expenses = Math.round(recon + waypoints + rearm + personnel + hires + repairs + otherExp);
  const earnings = income - expenses;

  let pilotPayout = 0;
  for (const [pid, r] of Object.entries(pilotRows)) {
    if (pilots.some((p) => p.id === pid)) pilotPayout += num(r.sp);
  }
  const net = earnings - (earnings > 0 ? pilotPayout : 0);

  return {
    primary, other, diffPct, incomeBase, income,
    recon, waypoints, rearmUnits, rearm, genericCasualties, namedWounded, personnelCount, personnel,
    newPilots, hires, repairSize, repairs, otherExp, expenses, earnings, pilotPayout, net,
  };
}

/**
 * Rulebook p. 35: split earnings among Named Pilots. Participants get up to the
 * sortie's max; non-participants half; KIA nothing. If earnings can't cover the
 * full shares, divide them evenly (non-participants still weighted at half).
 * Returns { [pilotId]: sp }.
 */
export function suggestPilotShares(maxSP, earnings, rows) {
  const out = {};
  const ids = Object.keys(rows);
  const P = ids.filter((id) => rows[id].present && !rows[id].kia);
  const N = ids.filter((id) => !rows[id].present && !rows[id].kia);
  ids.forEach((id) => (out[id] = 0));
  const max = num(maxSP);
  if (earnings <= 0 || max <= 0 || P.length + N.length === 0) return out;
  const demand = max * P.length + (max / 2) * N.length;
  let full = max;
  if (earnings < demand) full = earnings / (P.length + N.length / 2);
  full = Math.floor(full);
  P.forEach((id) => (out[id] = full));
  N.forEach((id) => (out[id] = Math.floor(full / 2)));
  return out;
}

// ---------- Campaign derivation ----------

export const loggedSorties = (c) => (c.sorties || []).filter((s) => s.status === 'logged');

export function deriveCampaign(c) {
  const units = c.units || [];
  const pilots = c.pilots || [];
  const logged = loggedSorties(c);

  // Unit status
  const unitState = {};
  for (const u of units) {
    unitState[u.id] = { status: 'active', lostIn: null, soldEntry: null, fielded: 0, destroyedCount: 0, kills: emptyKills() };
  }
  // Pilot state
  const pilotState = {};
  for (const p of pilots) {
    pilotState[p.id] = {
      spFromSorties: 0, mvp: 0, sorties: 0, kills: emptyKills(), unitDestroyed: 0, wounds: 0,
      kia: null, wounded: false, awards: [],
    };
  }

  const tallies = {
    enemy: emptyKills(), friendlyDestroyed: emptyKills(), friendlyLost: emptyKills(),
    wins: 0, losses: 0, income: 0, expenses: 0, earnings: 0, payout: 0, mvpBonus: 0,
    namedWounded: 0, namedKIA: 0, genericCasualties: 0,
  };
  const rows = []; // campaign-log rows
  let balance = num(c.startingWarchest);
  const ledger = c.ledger || [];
  const preLedger = ledger.filter((l) => !l.afterSortieId || !logged.some((s) => s.id === l.afterSortieId));
  const preAmt = preLedger.reduce((t, l) => t + num(l.amount), 0);
  balance += preAmt;

  logged.forEach((s, idx) => {
    const acc = sortieAccounts(s, units, pilots);
    tallies.income += acc.income;
    tallies.expenses += acc.expenses;
    tallies.earnings += acc.earnings;
    const payout = acc.earnings > 0 ? acc.pilotPayout : 0;
    tallies.payout += payout;
    tallies.genericCasualties += acc.genericCasualties;
    if (s.outcome === 'win') tallies.wins++;
    else if (s.outcome === 'loss') tallies.losses++;

    for (const [uid, r] of Object.entries(s.units || {})) {
      const us = unitState[uid];
      const u = units.find((x) => x.id === uid);
      if (!us || !u || !r.fielded) continue;
      us.fielded++;
      const k = typeToKill[u.type] || 'ot';
      if (isDestroyed(r.condition)) {
        us.destroyedCount++;
        tallies.friendlyDestroyed[k]++;
      }
      if (r.condition === 'truly') {
        us.status = 'lost';
        us.lostIn = s.id;
        tallies.friendlyLost[k]++;
      }
    }
    for (const kt of KILL_TYPES) tallies.enemy[kt.key] += num(s.generic?.kills?.[kt.key]);

    for (const [pid, r] of Object.entries(s.pilots || {})) {
      const ps = pilotState[pid];
      if (!ps) continue;
      ps.spFromSorties += num(r.sp);
      if (r.present) {
        ps.sorties++;
        for (const kt of KILL_TYPES) {
          const v = num(r.kills?.[kt.key]);
          ps.kills[kt.key] += v;
          tallies.enemy[kt.key] += v;
          if (r.unitId && unitState[r.unitId]) unitState[r.unitId].kills[kt.key] += v;
        }
        const ur = r.unitId ? s.units?.[r.unitId] : null;
        if (ur && isDestroyed(ur.condition)) ps.unitDestroyed++;
        if (r.kia) {
          ps.kia = s.id;
          tallies.namedKIA++;
          ps.awards.push({ kind: 'kia', sortieId: s.id, auto: true });
        } else if (r.wounded) {
          ps.wounds++;
          tallies.namedWounded++;
          ps.awards.push({ kind: 'purple', sortieId: s.id, auto: true });
        }
      }
    }
    if (s.mvp && pilotState[s.mvp]) {
      pilotState[s.mvp].mvp++;
      pilotState[s.mvp].spFromSorties += MVP_BONUS;
      pilotState[s.mvp].awards.push({ kind: 'mvp', sortieId: s.id, auto: true });
      tallies.mvpBonus += MVP_BONUS;
    }

    // ledger entries made after this sortie (purchases, sales, adjustments)
    const after = ledger.filter((l) => l.afterSortieId === s.id);
    const purchases = after.reduce((t, l) => t + num(l.amount), 0);
    balance += acc.earnings - payout + purchases;
    rows.push({ sortie: s, acc, payout, purchases, balance, index: idx });
  });

  // Wounded = wounded in the most recent logged sortie (they sit out the next one).
  const last = logged[logged.length - 1];
  if (last) {
    for (const [pid, r] of Object.entries(last.pilots || {})) {
      if (pilotState[pid] && r.present && r.wounded && !r.kia) pilotState[pid].wounded = true;
    }
  }

  // Sales
  for (const l of ledger) {
    if (l.kind === 'sale' && l.unitId && unitState[l.unitId] && unitState[l.unitId].status === 'active') {
      unitState[l.unitId].status = 'sold';
      unitState[l.unitId].soldEntry = l;
    }
  }

  // Pilot computed card values
  const pilotView = {};
  let totalPilotSP = 0;
  for (const p of pilots) {
    const ps = pilotState[p.id];
    const totalSP = num(p.baseSP) + ps.spFromSorties;
    const allocated = allocTotal(p.alloc);
    const stats = pilotStats(p.alloc);
    const learned = (p.abilities || []).filter((a) => a && a.trim()).length;
    const status = ps.kia ? 'kia' : p.dismissed ? 'dismissed' : ps.wounded ? 'wounded' : 'active';
    pilotView[p.id] = { ...ps, totalSP, allocated, unallocated: totalSP - allocated, stats, learned, status };
    if (status !== 'kia' && status !== 'dismissed') totalPilotSP += totalSP;
  }

  const activeUnits = units.filter((u) => unitState[u.id].status === 'active');
  const forcePV = activeUnits.reduce((t, u) => t + num(u.pv), 0);
  const diff = DIFFICULTY[c.difficulty] || DIFFICULTY.standard;
  const vetMod = veteranPvMod(totalPilotSP);

  return {
    unitState, pilotView, tallies, rows, balance, preLedgerAmount: preAmt,
    activeUnits, forcePV, totalPilotSP, diff, vetMod, fieldPvPct: 100 + diff.pv + vetMod,
    lastSortie: last || null,
  };
}

export function emptyKills() {
  return { bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0 };
}
export const killSum = (k) => Object.values(k || {}).reduce((t, v) => t + num(v), 0);

// ---------- Validation ----------

/** Missing-information check before LOG SORTIE. Returns [{field, msg}] */
export function validateSortie(s, c, prevWounded = new Set()) {
  const out = [];
  const miss = (field, msg) => out.push({ field, msg });
  if (blank(s.number)) miss('number', 'SORTIE NUMBER');
  if (blank(s.name) || !String(s.name).trim()) miss('name', 'SORTIE NAME');
  if (blank(s.date)) miss('date', 'DATE PLAYED');
  if (!s.objectives || !s.objectives.trim()) miss('objectives', 'OBJECTIVES');
  if (!s.outcome) miss('outcome', 'OUTCOME (VICTORY / DEFEAT)');
  if (!s.narrative || !s.narrative.trim()) miss('narrative', 'BATTLE REPORT NARRATIVE');
  if (blank(s.income?.primary)) miss('income.primary', 'PRIMARY OBJECTIVE SP (ENTER 0 IF NONE)');

  const fielded = Object.entries(s.units || {}).filter(([, r]) => r.fielded);
  if (!fielded.length) miss('units', 'AT LEAST ONE FIELDED UNIT');

  const pilots = (c.pilots || []).filter((p) => s.pilots?.[p.id]);
  const used = {};
  for (const p of pilots) {
    const r = s.pilots[p.id];
    const name = (p.callsign || p.name || 'PILOT').toUpperCase();
    if (r.present) {
      if (prevWounded.has(p.id)) miss(`pilot.${p.id}.present`, `${name} WAS WOUNDED LAST SORTIE AND MUST SIT OUT`);
      if (!r.unitId) miss(`pilot.${p.id}.unitId`, `${name}: ASSIGN A UNIT`);
      else {
        if (used[r.unitId]) miss(`pilot.${p.id}.unitId`, `${name}: UNIT ALREADY ASSIGNED TO ${used[r.unitId]}`);
        used[r.unitId] = name;
        if (!s.units?.[r.unitId]?.fielded) miss(`pilot.${p.id}.unitId`, `${name}: ASSIGNED UNIT IS NOT MARKED FIELDED`);
      }
    }
    if (blank(r.sp)) miss(`pilot.${p.id}.sp`, `${name}: SP EARNED (ENTER 0 IF NONE)`);
  }
  const acc = sortieAccounts(s, c.units || [], c.pilots || []);
  if (acc.earnings <= 0 && acc.pilotPayout > 0) miss('pilotsp', 'NO EARNINGS THIS SORTIE — NAMED PILOTS EARN 0 SP');
  if (acc.earnings > 0 && acc.pilotPayout > acc.earnings) miss('pilotsp', 'PILOT SP EXCEEDS SORTIE EARNINGS');
  const anyPresent = pilots.some((p) => s.pilots[p.id].present && !s.pilots[p.id].kia);
  if (anyPresent && !s.mvp) miss('mvp', 'MOST VALUABLE PILOT');
  if (s.mvp && !(s.pilots?.[s.mvp]?.present && !s.pilots?.[s.mvp]?.kia)) miss('mvp', 'MVP MUST HAVE PARTICIPATED AND SURVIVED');
  return out;
}

/** Issues to flag before COMPLETE CAMPAIGN. */
export function campaignIssues(c) {
  const d = deriveCampaign(c);
  const out = [];
  const drafts = (c.sorties || []).filter((s) => s.status !== 'logged');
  for (const s of (c.sorties || []).filter((x) => x.status === 'logged' && x.editing))
    out.push(`AAR UNLOCKED FOR EDITING: SORTIE ${s.number || '??'} — RE-LOG IT`);
  for (const s of drafts) out.push(`AAR INCOMPLETE: SORTIE ${s.number || '??'} ${s.name ? '"' + s.name.toUpperCase() + '"' : '(UNNAMED)'}`);
  if (!loggedSorties(c).length) out.push('NO SORTIES HAVE BEEN LOGGED');
  for (const p of c.pilots || []) {
    const v = d.pilotView[p.id];
    if (v.status === 'kia' || v.status === 'dismissed') continue;
    const name = (p.callsign || p.name || 'UNNAMED PILOT').toUpperCase();
    if (!p.callsign && !p.name) out.push('A PILOT HAS NO NAME OR CALLSIGN');
    if (v.unallocated > 0) out.push(`${name}: ${v.unallocated} SP UNALLOCATED`);
    if (v.unallocated < 0) out.push(`${name}: OVER-ALLOCATED BY ${-v.unallocated} SP`);
    if (v.learned < v.stats.abil) out.push(`${name}: ${v.stats.abil - v.learned} EDGE ABILITY NOT YET CHOSEN`);
  }
  for (const u of c.units || []) {
    if (blank(u.pv) || num(u.pv) <= 0) out.push(`UNIT ${(u.chassis || '?').toUpperCase()}: MISSING POINT VALUE`);
    if (blank(u.size) || num(u.size) <= 0) out.push(`UNIT ${(u.chassis || '?').toUpperCase()}: MISSING SIZE`);
  }
  const living = (c.pilots || []).filter((p) => !['kia', 'dismissed'].includes(d.pilotView[p.id].status));
  if (living.length < 2) out.push('FEWER THAN 2 NAMED PILOTS ON ROSTER');
  return out;
}

export function unitLabel(u) {
  if (!u) return '—';
  return [u.chassis, u.variant].filter(Boolean).join(' ');
}

export function pilotLabel(p) {
  if (!p) return '—';
  return p.callsign || p.name || 'UNNAMED';
}
