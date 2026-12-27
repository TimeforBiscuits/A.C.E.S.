// Persistence: the whole app state lives in one IndexedDB record (with a
// localStorage mirror as a fallback), saved shortly after every change.
// Backups are plain JSON files the user downloads / loads.

import { START_WARCHEST, deriveCampaign, NEW_PILOT_SP } from './rules.js';

const DB_NAME = 'aces-db';
const STORE = 'kv';
const KEY = 'state';
const LS_KEY = 'aces-state-v1';
export const SCHEMA = 1;

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function freshState() {
  return {
    schema: SCHEMA,
    settings: { body: 'gray', lcd: 'blk-grn', sound: true, themeRev: 2 },
    lastBackup: null,
    changedSinceBackup: false,
    companies: [{ id: uid(), name: 'Somerset Strikers', emblem: null, motto: '', createdAt: Date.now() }],
    campaigns: [],
    library: [],
  };
}

let state = null;
let db = null;
const listeners = new Set();

function openDB() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    let req;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch {
      return resolve(null);
    }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function idbGet() {
  return new Promise((resolve) => {
    if (!db) return resolve(null);
    try {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut(value) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadState() {
  db = await openDB();
  let s = await idbGet();
  if (!s) {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) s = JSON.parse(raw);
    } catch {}
  }
  state = migrate(s || freshState());
  // Ask the browser not to evict our storage (Safari/Chrome honour this for installed apps).
  try {
    if (navigator.storage?.persist) navigator.storage.persist();
  } catch {}
  return state;
}

function migrate(s) {
  s.schema = s.schema || SCHEMA;
  s.settings = { body: 'gray', lcd: 'blk-grn', sound: true, ...(s.settings || {}) };
  // v2 changed the default look to gray + blk/grn; move anyone still on the old default.
  if (!s.settings.themeRev) {
    if (s.settings.body === 'olive' && s.settings.lcd === 'wht-red') Object.assign(s.settings, { body: 'gray', lcd: 'blk-grn' });
    s.settings.themeRev = 2;
  }
  s.companies = s.companies || [];
  s.campaigns = s.campaigns || [];
  s.library = s.library || [];
  return s;
}

export const getState = () => state;

let saveTimer = null;
let saving = Promise.resolve();
export function commit({ silent = false, backupRelevant = true } = {}) {
  if (backupRelevant) state.changedSinceBackup = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
  if (!silent) listeners.forEach((fn) => fn());
}

export function flush() {
  clearTimeout(saveTimer);
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(async () => {
    const ok = await idbPut(snapshot);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
    } catch {
      // localStorage may be full because of emblems; IndexedDB is the primary store.
      if (!ok) console.warn('ACES: state could not be saved');
    }
  });
  return saving;
}
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => document.hidden && flush());

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------- lookups ----------
export const company = (id) => state.companies.find((c) => c.id === id);
export const campaign = (id) => state.campaigns.find((c) => c.id === id);
export const campaignsOf = (companyId) => state.campaigns.filter((c) => c.companyId === companyId);

/** Campaigns of a company: active first (newest first), then completed by completion date, newest first. */
export function sortedCampaigns(companyId) {
  return campaignsOf(companyId).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    if (a.status === 'complete') return (b.completedAt || 0) - (a.completedAt || 0);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

export function latestCompleted(companyId) {
  return sortedCampaigns(companyId).find((c) => c.status === 'complete') || null;
}

// ---------- mutations ----------
export function addCompany(name) {
  const c = { id: uid(), name: name || 'New Company', emblem: null, motto: '', createdAt: Date.now() };
  state.companies.push(c);
  commit();
  return c;
}

export function deleteCompany(id) {
  state.companies = state.companies.filter((c) => c.id !== id);
  state.campaigns = state.campaigns.filter((c) => c.companyId !== id);
  commit();
}

export function newCampaign(companyId, { name, difficulty = 'standard', carryFrom = null, startingWarchest = START_WARCHEST }) {
  const c = {
    id: uid(),
    companyId,
    name: name || 'New Campaign',
    difficulty,
    status: 'active',
    createdAt: Date.now(),
    completedAt: null,
    startingWarchest,
    carriedFrom: null,
    notes: '',
    keywords: '',
    units: [],
    pilots: [],
    sorties: [],
    ledger: [],
  };
  if (carryFrom) {
    const prev = campaign(carryFrom);
    if (prev) {
      const d = deriveCampaign(prev);
      c.carriedFrom = prev.id;
      // Rulebook p. 29: warchest below 400SP is topped up to 400SP.
      c.startingWarchest = Math.max(START_WARCHEST, Math.round(d.balance));
      c.carriedBalance = Math.round(d.balance);
      c.units = prev.units
        .filter((u) => d.unitState[u.id].status === 'active')
        .map((u) => ({ ...JSON.parse(JSON.stringify(u)), id: uid(), lineage: u.lineage || u.id, origin: 'carried' }));
      c.pilots = prev.pilots
        .filter((p) => ['active', 'wounded'].includes(d.pilotView[p.id].status))
        .map((p) => {
          const v = d.pilotView[p.id];
          const copy = JSON.parse(JSON.stringify(p));
          return {
            ...copy,
            id: uid(),
            lineage: p.lineage || p.id,
            origin: 'carried',
            baseSP: v.totalSP,
            alloc: { ...copy.alloc },
            lockedAlloc: { ...copy.alloc },
          };
        });
      c.keywords = prev.keywords || '';
    }
  }
  state.campaigns.push(c);
  commit();
  return c;
}

export function newPilot(c, opts = {}) {
  const p = {
    id: uid(),
    lineage: null,
    callsign: '',
    name: '',
    type: 'BM',
    gender: opts.gender || 'male',
    portrait: opts.portrait || null,
    baseSP: NEW_PILOT_SP,
    alloc: { skill: 0, edge: 0, abil: 0 },
    lockedAlloc: { skill: 0, edge: 0, abil: 0 },
    abilities: [],
    awards: [],
    origin: opts.origin || 'initial',
    createdAt: Date.now(),
    notes: '',
  };
  p.lineage = p.id;
  c.pilots.push(p);
  return p;
}

export function newUnit(c, data = {}) {
  const u = {
    id: uid(),
    lineage: null,
    chassis: '',
    variant: '',
    type: 'BM',
    pv: '',
    size: '',
    ene: false,
    origin: 'initial',
    createdAt: Date.now(),
    notes: '',
    stats: null,
    ...data,
  };
  u.lineage = u.lineage || u.id;
  c.units.push(u);
  rememberUnit(u);
  return u;
}

export function rememberUnit(u) {
  if (!u.chassis) return;
  const key = (u.chassis + ' ' + (u.variant || '')).trim().toLowerCase();
  const lib = state.library;
  const i = lib.findIndex((x) => (x.chassis + ' ' + (x.variant || '')).trim().toLowerCase() === key);
  const entry = { chassis: u.chassis, variant: u.variant || '', type: u.type, pv: u.pv, size: u.size, ene: !!u.ene, stats: u.stats || null };
  if (i >= 0) lib[i] = entry;
  else lib.push(entry);
}

export function lastLoggedSortieId(c) {
  const logged = c.sorties.filter((s) => s.status === 'logged');
  return logged.length ? logged[logged.length - 1].id : null;
}

export function addLedger(c, entry) {
  const l = { id: uid(), date: today(), afterSortieId: lastLoggedSortieId(c), createdAt: Date.now(), ...entry };
  c.ledger.push(l);
  return l;
}

export function newSortie(c) {
  const logged = c.sorties.length;
  const units = {};
  const pilots = {};
  const d = deriveCampaign(c);
  for (const u of c.units) {
    if (d.unitState[u.id].status === 'active') units[u.id] = { fielded: false, condition: 'none', crew: 'ok' };
  }
  for (const p of c.pilots) {
    const st = d.pilotView[p.id].status;
    if (st === 'kia' || st === 'dismissed') continue;
    pilots[p.id] = {
      present: st !== 'wounded',
      unitId: '',
      kills: { bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0 },
      wounded: false,
      kia: false,
      sp: '',
    };
  }
  const diff = d.diff.sp;
  const s = {
    id: uid(),
    number: String(logged + 1).padStart(2, '0'),
    name: '',
    date: today(),
    status: 'draft',
    createdAt: Date.now(),
    loggedAt: null,
    objectives: '',
    outcome: '',
    narrative: '',
    keywords: '',
    income: { primary: '', other: '', diffPct: diff, extra: '' },
    expenses: { recon: '', waypoints: '', newPilots: 0, other: '' },
    units,
    pilots,
    generic: { kills: { bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0 } },
    maxSP: '',
    mvp: '',
  };
  c.sorties.push(s);
  return s;
}

// ---------- files ----------
const slug = (s) =>
  String(s || 'untitled')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'untitled';

export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function download(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Download a finished PDF (bytes) as ACES_<Company>_<Campaign>_Report_<stamp>.pdf. Returns the filename. */
export function downloadReport(campaignId, bytes) {
  const c = campaign(campaignId);
  const co = company(c.companyId);
  const name = `ACES_${slug(co?.name)}_${slug(c.name)}_Report_${stamp()}.pdf`;
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return name;
}

export function exportCampaign(campaignId) {
  const c = campaign(campaignId);
  const co = company(c.companyId);
  // Include the company's other campaigns too, so career stats survive a restore.
  const file = {
    format: 'aces-campaign',
    schema: SCHEMA,
    exportedAt: new Date().toISOString(),
    company: co,
    campaigns: campaignsOf(co.id),
    focus: c.id,
  };
  const name = `ACES_${slug(co.name)}_${slug(c.name)}_${stamp()}.json`;
  download(name, file);
  markBackedUp();
  return name;
}

export function exportAll() {
  const file = { format: 'aces-backup', schema: SCHEMA, exportedAt: new Date().toISOString(), state };
  const name = `ACES_FullBackup_${stamp()}.json`;
  download(name, file);
  markBackedUp();
  return name;
}

function markBackedUp() {
  state.lastBackup = Date.now();
  state.changedSinceBackup = false;
  commit({ backupRelevant: false });
}

/** Parse a backup file. Returns {kind, data} or throws. */
export function parseImport(text) {
  const obj = JSON.parse(text);
  if (obj.format === 'aces-backup' && obj.state) return { kind: 'full', data: obj };
  if (obj.format === 'aces-campaign' && obj.company) return { kind: 'campaign', data: obj };
  throw new Error('NOT AN A.C.E.S. FILE');
}

export function applyFullImport(obj) {
  const settings = state.settings;
  state = migrate(obj.state);
  state.settings = settings;
  state.changedSinceBackup = false;
  commit({ backupRelevant: false });
}

/** Merge a company file. mode 'replace' overwrites the company with the same id; 'copy' imports as new. */
export function applyCampaignImport(obj, mode) {
  const co = JSON.parse(JSON.stringify(obj.company));
  let camps = JSON.parse(JSON.stringify(obj.campaigns || []));
  if (mode === 'copy') {
    // Import as a separate company: fresh ids throughout.
    const map = {};
    camps.forEach((c) => (map[c.id] = uid()));
    co.id = uid();
    co.name += ' (IMPORTED)';
    camps = camps.map((c) => ({ ...c, id: map[c.id], companyId: co.id, carriedFrom: c.carriedFrom ? map[c.carriedFrom] || null : null }));
  }
  // Replace the same company if present, and drop an empty placeholder with the same name
  // (e.g. the starter "Somerset Strikers" on a fresh device).
  const sameName = (c) => c.name.trim().toLowerCase() === co.name.trim().toLowerCase();
  const drop = new Set(
    state.companies.filter((c) => c.id === co.id || (sameName(c) && !campaignsOf(c.id).length)).map((c) => c.id),
  );
  state.companies = state.companies.filter((c) => !drop.has(c.id));
  state.campaigns = state.campaigns.filter((c) => !drop.has(c.companyId));
  state.companies.push(co);
  state.campaigns.push(...camps);
  for (const c of camps) for (const u of c.units || []) rememberUnit(u);
  commit();
  return co;
}

export function replaceState(s) {
  state = migrate(s);
  commit();
}
