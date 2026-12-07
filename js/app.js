// A.C.E.S. — app shell: router, top bar, data/config panels, input binding.
import * as store from './store.js';
import { installAudioUnlock, setSoundEnabled, sfxKey, sfxBigKey, sfxNav, sfxError } from './audio.js';
import { esc, $, $$, modal, toast, setPath, getPath, alertBox, confirmBox, dateStr, pickFile } from './ui.js';
import * as mainView from './views/main.js';
import * as companyView from './views/company.js';
import * as campaignView from './views/campaign.js';

const BODIES = [
  ['olive', '#5a5f32', 'OLIVE'], ['navy', '#22314f', 'NAVY'], ['tan', '#b89d6b', 'TAN'],
  ['gray', '#6a6e70', 'GRAY'], ['black', '#1e1f20', 'BLACK'],
];
const LCDS = [
  ['wht-red', '#b0221c', '#fff1ea', 'WHT/RED'], ['blk-org', '#ff8a1e', '#1a0d04', 'BLK/ORG'],
  ['wht-org', '#d9661a', '#fff7ea', 'WHT/ORG'], ['amb-blk', '#140c04', '#ffb000', 'AMB/BLK'],
  ['grn-blk', '#08120a', '#62ff7e', 'GRN/BLK'], ['blk-grn', '#9db278', '#1d2913', 'BLK/GRN'],
  ['cyn-blu', '#0b2a6a', '#a8ecff', 'CYN/BLU'],
];

let current = null; // { view, params, out }
const scrollMemory = {};

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'company' && parts[1]) return { view: companyView, params: { companyId: parts[1] } };
  if (parts[0] === 'campaign' && parts[1])
    return { view: campaignView, params: { campaignId: parts[1], tab: parts[2] || 'log', sub: parts[3] || null, sub2: parts[4] || null } };
  return { view: mainView, params: {} };
}

export function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

export function render({ keepScroll = true } = {}) {
  const r = parseRoute();
  const root = $('#view');
  const routeKey = location.hash;
  // remember scroll positions of panes
  if (current) $$('.lcd-pane[data-scroll]', root).forEach((p) => (scrollMemory[current.key + '|' + p.dataset.scroll] = p.scrollTop));

  let out;
  try {
    out = r.view.render(r.params, ctxApi);
  } catch (err) {
    console.error(err);
    out = { crumbs: [], html: `<div class="bezel"><div class="lcd lcd-pane"><div class="empty">SYSTEM FAULT<small>${esc(err.message)}</small></div></div></div>` };
  }
  if (out.redirect) return go(out.redirect);
  root.innerHTML = out.html;
  current = { view: r.view, params: r.params, out, key: routeKey };

  $('#crumbs').innerHTML = (out.crumbs || [])
    .map((c, i, a) => {
      const here = i === a.length - 1;
      return `${i ? '<span class="crumb-sep">▶</span>' : ''}<button class="crumb ${here ? 'here' : ''}" type="button" ${here ? '' : `data-href="${esc(c.href)}"`}>${esc(c.label)}</button>`;
    })
    .join('');

  if (keepScroll) $$('.lcd-pane[data-scroll]', root).forEach((p) => {
    const v = scrollMemory[routeKey + '|' + p.dataset.scroll];
    if (v) p.scrollTop = v;
  });
  refreshOutputs();
  out.after?.(root);
  renderBackupStat();
}

function refreshOutputs() {
  if (!current?.out?.outputs) return;
  const vals = current.out.outputs();
  for (const [k, v] of Object.entries(vals)) $$(`[data-out="${k}"]`).forEach((el) => (el.innerHTML = v));
}

// API handed to views
const ctxApi = { go, render: () => render(), refresh: refreshOutputs };

// ---------- input binding ----------
function rootFor(el) {
  const name = el.closest('[data-root]')?.dataset.root || 'main';
  return current?.out?.roots?.[name];
}

function readValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.type === 'num') {
    const raw = el.value.trim();
    if (raw === '') return '';
    const n = Number(raw);
    return Number.isFinite(n) ? n : '';
  }
  return el.value;
}

function onInput(e) {
  const el = e.target.closest('[data-bind]');
  if (!el) return;
  const root = rootFor(el);
  if (!root) return;
  const v = readValue(el);
  setPath(root, el.dataset.bind, v);
  el.classList.remove('missing');
  current.out.onBind?.(el.dataset.bind, v, el);
  const rerender = el.dataset.rerender !== undefined && (e.type === 'change' || el.tagName === 'SELECT');
  store.commit({ silent: !rerender }); // a non-silent commit re-renders via subscribe
  if (!rerender) refreshOutputs();
}

// ---------- clicks ----------
function onClick(e) {
  const href = e.target.closest('[data-href]');
  if (href) {
    sfxNav();
    go(href.dataset.href);
    return;
  }
  const a = e.target.closest('[data-act]');
  if (a && a.dataset.repeat !== undefined && repeatFired) {
    repeatFired = false; // the hold already applied the steps
    return;
  }
  if (a && !a.disabled && current?.out?.actions) {
    const fn = current.out.actions[a.dataset.act];
    if (fn) {
      soundFor(a);
      Promise.resolve(fn(a, e)).catch((err) => {
        console.error(err);
        sfxError();
        toast(String(err.message || err).toUpperCase(), 'bad');
      });
    }
  }
}

// Hold-to-repeat for ▲▼ keys marked data-repeat (like Targeting Solution's arrows).
let repeatTimer = null;
let repeatFired = false;
function startRepeat(e) {
  const a = e.target.closest('[data-repeat]');
  if (!a || a.disabled) return;
  const ds = { ...a.dataset };
  const sel = Object.entries(ds)
    .filter(([k]) => k !== 'repeat')
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}="${CSS.escape(v)}"]`)
    .join('');
  repeatFired = false;
  const loop = () => {
    const live = document.querySelector(sel);
    const fn = current?.out?.actions?.[ds.act];
    if (!live || live.disabled || !fn) return stopRepeat();
    repeatFired = true;
    live.classList.add('pressed');
    fn(live);
    repeatTimer = setTimeout(loop, 85);
  };
  repeatTimer = setTimeout(loop, 420);
}
function stopRepeat() {
  clearTimeout(repeatTimer);
  repeatTimer = null;
}

function soundFor(el) {
  if (el.closest('.modal-btns')) return;
  if (el.dataset.silent !== undefined) return;
  if (el.classList.contains('fire')) sfxBigKey();
  else if (el.classList.contains('arrow')) return; // views play step sounds
  else if (el.classList.contains('tab')) sfxNav();
  else if (el.classList.contains('bigkey')) sfxBigKey();
  else sfxKey(el.classList.contains('lbtn') ? 1.15 : 1);
}

// ---------- top bar ----------
function renderBackupStat() {
  const s = store.getState();
  const el = $('#backupStat');
  let ledCls = 'good';
  let label = 'BACKED UP';
  const age = s.lastBackup ? Date.now() - s.lastBackup : Infinity;
  if (!s.lastBackup) {
    ledCls = s.campaigns.length ? 'busy' : 'off';
    label = 'NO BACKUP';
  } else if (s.changedSinceBackup) {
    ledCls = age > 3 * 864e5 ? 'busy' : 'warn';
    label = 'CHANGES NOT BACKED UP';
  }
  el.innerHTML = `<span class="led ${ledCls}"></span><span>${label}<br>${s.lastBackup ? 'LAST ' + dateStr(s.lastBackup) : 'USE DATA ▶ SAVE'}</span>`;
}

function contextCampaignId() {
  return current?.params?.campaignId || null;
}

async function openData() {
  sfxKey();
  const s = store.getState();
  const cid = contextCampaignId();
  const c = cid && store.campaign(cid);
  const coId = c?.companyId || current?.params?.companyId;
  const co = coId && store.company(coId);
  const focusCamp = c || (co ? store.sortedCampaigns(co.id)[0] : null);
  let est = '';
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      est = `${(e.usage / 1024).toFixed(0)} KB USED`;
    }
  } catch {}
  let persisted = false;
  try { persisted = await navigator.storage?.persisted?.(); } catch {}
  const r = await modal({
    title: 'DATA TRANSFER',
    wide: false,
    body: `
      <div class="h2">LOCAL STORAGE</div>
      <div class="small">ALL DATA IS SAVED ON THIS DEVICE AUTOMATICALLY ${est ? '· ' + est : ''}<br>
      STORAGE PROTECTION: ${persisted ? 'PERSISTENT' : '<span class="inv">BEST-EFFORT</span>'}<br>
      LAST FILE BACKUP: ${s.lastBackup ? dateStr(s.lastBackup) + ' ' + new Date(s.lastBackup).toLocaleTimeString() : 'NEVER'}</div>
      <div class="hint">Clearing website data / browser cache can erase local storage. Save a file regularly
      (on iPad: it goes to Files ▶ Downloads; keep a copy in iCloud Drive).</div>
      <div class="h2">SAVE</div>
      <div class="grid2">
        <button class="lbtn" data-v="camp" ${focusCamp ? '' : 'disabled'}>SAVE CAMPAIGN FILE<br><span class="tiny-t">${focusCamp ? esc((store.company(focusCamp.companyId)?.name || '') + ' / ' + focusCamp.name).toUpperCase() : 'OPEN A CAMPAIGN FIRST'}</span></button>
        <button class="lbtn" data-v="all">SAVE FULL BACKUP<br><span class="tiny-t">EVERY COMPANY + CAMPAIGN</span></button>
      </div>
      <div class="h2">LOAD</div>
      <div class="grid2">
        <button class="lbtn" data-v="load">LOAD FILE…<br><span class="tiny-t">CAMPAIGN FILE OR FULL BACKUP</span></button>
      </div>`,
    buttons: [{ label: 'DONE', value: null }],
    onOpen: (panel, done) => {
      panel.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b && !b.disabled) {
          sfxKey();
          done(b.dataset.v);
        }
      });
    },
  });
  if (r === 'camp' && focusCamp) {
    const name = store.exportCampaign(focusCamp.id);
    toast('SAVED ' + name);
  } else if (r === 'all') {
    const name = store.exportAll();
    toast('SAVED ' + name);
  } else if (r === 'load') {
    await loadFile();
  }
  renderBackupStat();
}

async function loadFile() {
  const file = await pickFile('application/json,.json');
  if (!file) return;
  let parsed;
  try {
    parsed = store.parseImport(await file.text());
  } catch (err) {
    return alertBox('LOAD FAILED', esc(err.message || 'UNREADABLE FILE').toUpperCase(), 'bad');
  }
  if (parsed.kind === 'full') {
    const n = parsed.data.state.companies?.length || 0;
    const ok = await confirmBox(
      'RESTORE FULL BACKUP',
      `THIS FILE HOLDS ${n} COMPANIES (SAVED ${dateStr(Date.parse(parsed.data.exportedAt))}).<br><br>RESTORING <span class="inv">REPLACES ALL DATA</span> ON THIS DEVICE.`,
      { yes: 'RESTORE', danger: true },
    );
    if (!ok) return;
    store.applyFullImport(parsed.data);
    toast('BACKUP RESTORED');
    go('#/');
  } else {
    const d = parsed.data;
    const exists = store.company(d.company.id);
    let mode = 'replace';
    if (exists) {
      const r = await modal({
        title: 'COMPANY ALREADY ON FILE',
        body: `<div class="msg-pane">"${esc(d.company.name).toUpperCase()}" ALREADY EXISTS ON THIS DEVICE.<br><br>
          OVERWRITE IT WITH THE FILE (SAVED ${dateStr(Date.parse(d.exportedAt))}), OR IMPORT THE FILE AS A SEPARATE COPY?</div>`,
        buttons: [
          { label: 'CANCEL', value: null, kind: 'reset' },
          { label: 'IMPORT COPY', value: 'copy' },
          { label: 'OVERWRITE', value: 'replace', kind: 'fire', guard: true },
        ],
      });
      if (!r) return;
      mode = r;
    }
    const co = store.applyCampaignImport(d, mode);
    toast('LOADED ' + co.name.toUpperCase());
    const focus = mode === 'copy' ? null : d.focus;
    go(focus && store.campaign(focus) ? `#/campaign/${focus}` : `#/company/${co.id}`);
  }
}

async function openCfg() {
  sfxKey();
  const s = store.getState();
  const swatchBody = () => `
    <div class="cfg-body">
      <div><div class="cfg-label">HOUSING</div><div class="swatches">
        ${BODIES.map(([k, col, n]) => `<button class="swatch ${s.settings.body === k ? 'active' : ''}" data-body="${k}"><span class="chip" style="background:${col}"></span><span class="sw-name">${n}</span></button>`).join('')}
      </div></div>
      <div><div class="cfg-label">DISPLAY</div><div class="swatches">
        ${LCDS.map(([k, bg, fg, n]) => `<button class="swatch ${s.settings.lcd === k ? 'active' : ''}" data-lcd="${k}"><span class="mini" style="background:${bg};color:${fg}">88</span><span class="sw-name">${n}</span></button>`).join('')}
      </div></div>
      <div style="display:flex;gap:14px;align-items:center">
        <div class="cfg-label" style="margin:0">AUDIO</div>
        <button class="toggle ${s.settings.sound ? 'active' : ''}" data-sound>${s.settings.sound ? 'SOUND ON' : 'SOUND OFF'}</button>
        <div class="cfg-note">SAME HOUSING, DISPLAY AND SOUND PALETTE AS TARGETING SOLUTION. RULES: BATTLETECH: ACES CAMPAIGN (AFTER-SORTIE STEPS).</div>
      </div>
    </div>`;
  // CFG uses the housing panel directly (like Targeting Solution), not an LCD.
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="cfg-panel">
      <span class="screw tl"></span><span class="screw tr"></span><span class="screw bl"></span><span class="screw br"></span>
      <div class="cfg-head"><span>CONFIG</span><button class="bigkey small reset" data-x type="button"><span>CLOSE</span></button></div>
      <div class="cfg-inner">${swatchBody()}</div></div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', (e) => {
    if (e.target === ov || e.target.closest('[data-x]')) {
      sfxKey();
      ov.remove();
      return;
    }
    const b = e.target.closest('[data-body]');
    const l = e.target.closest('[data-lcd]');
    const snd = e.target.closest('[data-sound]');
    if (b) s.settings.body = b.dataset.body;
    if (l) s.settings.lcd = l.dataset.lcd;
    if (snd) s.settings.sound = !s.settings.sound;
    if (b || l || snd) {
      applySettings();
      store.commit({ silent: true, backupRelevant: false });
      sfxKey();
      ov.querySelector('.cfg-inner').innerHTML = swatchBody();
    }
  });
}

function applySettings() {
  const s = store.getState().settings;
  document.body.dataset.body = s.body;
  document.body.dataset.lcd = s.lcd;
  setSoundEnabled(!!s.sound);
}

// ---------- boot ----------
async function boot() {
  installAudioUnlock();
  await store.loadState();
  applySettings();
  const view = $('#view');
  view.addEventListener('input', onInput);
  view.addEventListener('change', onInput);
  document.addEventListener('click', onClick);
  document.addEventListener('pointerdown', startRepeat);
  ['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, stopRepeat));
  document.addEventListener('contextmenu', (e) => e.target.closest('[data-repeat]') && e.preventDefault());
  $('#btnData').addEventListener('click', openData);
  $('#btnCfg').addEventListener('click', openCfg);
  window.addEventListener('hashchange', () => render({ keepScroll: true }));
  store.subscribe(() => {
    // Any non-silent commit re-renders the current view.
    render();
  });
  render();
  const b = $('#boot');
  b.classList.add('gone');
  setTimeout(() => b.remove(), 400);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();
