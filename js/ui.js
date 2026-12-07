// Small DOM helpers: escaping, modals, toasts, clickers.
import { sfxKey, sfxBigKey, sfxError, sfxTeletype } from './audio.js';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmt = (n) => {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US');
};
export const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
export function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

export const dateStr = (ts) => {
  if (!ts) return '—';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts + 'T12:00:00');
  if (isNaN(d)) return String(ts);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
};

// ---------- toast ----------
let toastTimer;
export function toast(msg, kind = '') {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.className = 'toast show ' + kind;
  t.innerHTML = `<span class="led ${kind === 'bad' ? 'bad' : 'good'}"></span><span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- modal ----------
/**
 * Open a modal panel. `body` is HTML. `buttons` = [{label, value, kind:'fire'|'reset'|'', guard}]
 * Resolves with the clicked button's value (or null on CLOSE). `onOpen(panel)` may wire
 * extra behaviour; `collect(panel)` (if provided) is called on a non-null result and its
 * return value is passed back as {value, data}.
 */
export function modal({ title, body, buttons = [{ label: 'OK', value: true }], onOpen, collect, wide = false, closable = true }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `
      <div class="cfg-panel ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <span class="screw tl"></span><span class="screw tr"></span>
        <span class="screw bl"></span><span class="screw br"></span>
        <div class="cfg-head">
          <span>${esc(title)}</span>
          ${closable ? '<button class="bigkey small reset" data-x type="button"><span>CLOSE</span></button>' : ''}
        </div>
        <div class="bezel modal-bezel"><div class="lcd lcd-pane modal-body">${body}</div></div>
        <div class="modal-btns">
          ${buttons
            .map((b, i) => {
              const btn = `<button class="bigkey ${b.kind || ''}" data-i="${i}" type="button"><span>${esc(b.label)}</span></button>`;
              return b.guard ? `<div class="guard">${btn}</div>` : btn;
            })
            .join('')}
        </div>
      </div>`;
    document.body.appendChild(ov);
    sfxTeletype(5);
    const panel = ov.querySelector('.cfg-panel');
    const done = (v) => {
      let out = v;
      if (v !== null && collect) {
        const data = collect(panel, v);
        if (data === false) return; // collect vetoed (validation)
        out = { value: v, data };
      }
      ov.remove();
      document.removeEventListener('keydown', onKey);
      resolve(out);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && closable) done(null);
    };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]');
      if (x) {
        sfxKey();
        return done(null);
      }
      const b = e.target.closest('[data-i]');
      if (b && b.closest('.modal-btns')) {
        const def = buttons[+b.dataset.i];
        def.kind === 'fire' ? sfxBigKey() : sfxKey();
        done(def.value);
      }
    });
    onOpen?.(panel, done);
    const first = panel.querySelector('input:not([type=checkbox]):not([type=file]), textarea');
    if (first && !matchMedia('(pointer: coarse)').matches) setTimeout(() => first.focus(), 30);
  });
}

export const alertBox = (title, msg, kind = '') => {
  if (kind === 'bad') sfxError();
  return modal({ title, body: `<div class="msg-pane">${msg}</div>`, buttons: [{ label: 'ACKNOWLEDGE', value: true }] });
};

export const confirmBox = (title, msg, { yes = 'CONFIRM', no = 'CANCEL', danger = false } = {}) =>
  modal({
    title,
    body: `<div class="msg-pane">${msg}</div>`,
    buttons: [
      { label: no, value: false, kind: 'reset' },
      { label: yes, value: true, kind: danger ? 'fire' : '', guard: danger },
    ],
  }).then((v) => v === true);

export async function promptBox(title, label, value = '', { placeholder = '', maxlength = 60 } = {}) {
  const r = await modal({
    title,
    body: `<label class="fld"><span class="fld-l">${esc(label)}</span>
      <input class="inp" type="text" name="v" value="${esc(value)}" maxlength="${maxlength}" placeholder="${esc(placeholder)}" autocomplete="off"></label>`,
    buttons: [
      { label: 'CANCEL', value: false, kind: 'reset' },
      { label: 'ENTER', value: true },
    ],
    onOpen: (p, done) => p.querySelector('input').addEventListener('keydown', (e) => e.key === 'Enter' && done(true)),
    collect: (p) => p.querySelector('input').value.trim(),
  });
  return r && r.value ? r.data : null;
}

// ---------- widgets ----------
export const svgUp = '<svg viewBox="0 0 16 10" aria-hidden="true"><path d="M8 0 16 10H0z"/></svg>';
export const svgDown = '<svg viewBox="0 0 16 10" aria-hidden="true"><path d="M0 0h16L8 10z"/></svg>';

/** A small LCD number with up/down keys. `act` identifies the action for delegation. */
export function clicker({ act, value, label = '', disabledUp = false, disabledDown = false, attrs = '' }) {
  return `<div class="clicker" ${attrs}>
    ${label ? `<div class="ctl-label">${esc(label)}</div>` : ''}
    <div class="clicker-row">
      <button class="arrow sm" data-act="${act}" data-dir="-1" type="button" ${disabledDown ? 'disabled' : ''} aria-label="decrease">${svgDown}</button>
      <div class="minilcd val">${esc(value)}</div>
      <button class="arrow sm" data-act="${act}" data-dir="1" type="button" ${disabledUp ? 'disabled' : ''} aria-label="increase">${svgUp}</button>
    </div>
  </div>`;
}

export const led = (kind) => `<span class="led ${kind}"></span>`;

/** Read an image file and downscale it to a PNG data URL (keeps storage small). */
export function readImage(file, max = 320) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('READ FAILED'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('NOT AN IMAGE'));
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k);
        cv.height = Math.round(img.height * k);
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/png'));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      resolve(inp.files?.[0] || null);
      inp.remove();
    });
    inp.click();
  });
}

/** Pixel-art emblem placeholder (a stencilled shield) when no emblem is uploaded. */
export function emblemHTML(co, cls = '') {
  if (co?.emblem) return `<img class="emblem ${cls}" src="${co.emblem}" alt="">`;
  const initials = esc(
    (co?.name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 3)
      .toUpperCase(),
  );
  return `<div class="emblem placeholder ${cls}"><svg viewBox="0 0 40 46" shape-rendering="crispEdges" aria-hidden="true">
    <path d="M4 2h32v22c0 10-8 16-16 20C12 40 4 34 4 24z" fill="none" stroke="currentColor" stroke-width="3"/></svg><span>${initials}</span></div>`;
}

export function portraitSrc(p) {
  if (!p?.portrait) return null;
  return `assets/portraits/${p.portrait}.jpg`;
}
