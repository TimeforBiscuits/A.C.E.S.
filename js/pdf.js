// A.C.E.S. — campaign report as a PDF, written by hand (no library, works offline).
// Uses the 14 standard PDF fonts (Courier family: fixed width, so text can be
// measured exactly) and embeds JPEG images (emblem, portraits) as DCTDecode.
// buildReport() is pure and runs in Node for tests; downloadReport() is the
// browser wrapper that gathers images and saves the file.
import {
  deriveCampaign, loggedSorties, sortieAccounts, KILL_TYPES, CONDITIONS, UNIT_TYPES, num, killSum,
  unitLabel, pilotLabel, pilotStats, MVP_BONUS,
} from './rules.js';

// ---------------------------------------------------------------- text encoding
const WIN = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};
const SUBST = { '−': '-', '★': '*', '☆': '*', '▶': '>', '►': '>', '◀': '<', '✕': 'x', '✓': 'v', '→': '->', '←': '<-', '·': '\u00b7' };

/** Unicode string -> array of WinAnsi byte codes (unknown chars become '?'). */
function winAnsi(str) {
  const out = [];
  for (const ch of String(str ?? '')) {
    const c = SUBST[ch] ?? ch;
    if (c.length > 1) {
      for (const cc of c) out.push(cc.charCodeAt(0));
      continue;
    }
    const cp = c.codePointAt(0);
    if (cp === 9) out.push(32);
    else if (cp >= 32 && cp < 127) out.push(cp);
    else if (cp >= 0xa0 && cp <= 0xff) out.push(cp);
    else if (WIN[cp]) out.push(WIN[cp]);
    else out.push(63);
  }
  return out;
}
const clean = (s) => String(s ?? '').replace(/\r\n?/g, '\n');
function pdfString(str) {
  let s = '(';
  for (const b of winAnsi(str)) {
    if (b === 40 || b === 41 || b === 92) s += '\\' + String.fromCharCode(b);
    else s += String.fromCharCode(b);
  }
  return s + ')';
}

// ---------------------------------------------------------------- JPEG size
export function jpegSize(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const m = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8], comps: bytes[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}

// ---------------------------------------------------------------- low-level document
const FONTS = { R: 'Courier', B: 'Courier-Bold', H: 'Helvetica-Bold' };
const CW = 0.6; // Courier advance width per point size

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => +v.toFixed(3)).join(' ');
};

class Doc {
  constructor(w = 612, h = 792) {
    this.w = w;
    this.h = h;
    this.pages = [];
    this.images = {}; // name -> { bytes, w, h, comps }
  }
  addPage() {
    const p = { ops: [], imgs: new Set() };
    this.pages.push(p);
    this.cur = p;
    return p;
  }
  op(s) { this.cur.ops.push(s); }
  // y is measured from the TOP of the page (converted here).
  text(x, y, str, { font = 'R', size = 10, color = '#000000' } = {}) {
    this.op(`BT /${font} ${size} Tf ${rgb(color)} rg ${x.toFixed(2)} ${(this.h - y).toFixed(2)} Td ${pdfString(str)} Tj ET`);
  }
  rect(x, y, w, h, { fill = null, stroke = null, lw = 1 } = {}) {
    const r = `${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`;
    if (fill && stroke) this.op(`${rgb(fill)} rg ${rgb(stroke)} RG ${lw} w ${r} B`);
    else if (fill) this.op(`${rgb(fill)} rg ${r} f`);
    else if (stroke) this.op(`${rgb(stroke)} RG ${lw} w ${r} S`);
  }
  line(x1, y1, x2, y2, { color = '#000000', lw = 0.75, dash = null } = {}) {
    this.op(`${rgb(color)} RG ${lw} w ${dash ? `[${dash}] 0 d` : '[] 0 d'} ${x1.toFixed(2)} ${(this.h - y1).toFixed(2)} m ${x2.toFixed(2)} ${(this.h - y2).toFixed(2)} l S [] 0 d`);
  }
  poly(pts, color) {
    const [f, ...rest] = pts;
    this.op(`${rgb(color)} rg ${f[0].toFixed(2)} ${(this.h - f[1]).toFixed(2)} m ${rest.map((p) => `${p[0].toFixed(2)} ${(this.h - p[1]).toFixed(2)} l`).join(' ')} h f`);
  }
  addImage(name, bytes) {
    const sz = jpegSize(bytes);
    if (!sz) return false;
    this.images[name] = { bytes, ...sz };
    return true;
  }
  image(name, x, y, w, h) {
    if (!this.images[name]) return;
    this.cur.imgs.add(name);
    this.op(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} cm /${name} Do Q`);
  }
  save(info = {}) {
    const chunks = [];
    let len = 0;
    const offsets = [];
    const push = (x) => {
      const b = typeof x === 'string' ? latin1(x) : x;
      chunks.push(b);
      len += b.length;
    };
    const objs = []; // index = object number - 1; filled lazily
    const reserve = () => objs.push(null);
    // fixed objects: 1 catalog, 2 pages, 3.. fonts
    reserve(); reserve();
    const fontIds = {};
    for (const k of Object.keys(FONTS)) fontIds[k] = reserve();
    const imgIds = {};
    for (const k of Object.keys(this.images)) imgIds[k] = reserve();
    const pageIds = [];
    const contentIds = [];
    for (let i = 0; i < this.pages.length; i++) { pageIds.push(reserve()); contentIds.push(reserve()); }
    const infoId = reserve();

    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const begin = (id) => { offsets[id] = len; push(`${id} 0 obj\n`); };
    const end = () => push('\nendobj\n');

    begin(1); push('<< /Type /Catalog /Pages 2 0 R >>'); end();
    begin(2); push(`<< /Type /Pages /Count ${this.pages.length} /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] >>`); end();
    for (const [k, name] of Object.entries(FONTS)) {
      begin(fontIds[k]); push(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`); end();
    }
    for (const [k, im] of Object.entries(this.images)) {
      begin(imgIds[k]);
      const cs = im.comps === 1 ? '/DeviceGray' : im.comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length}${im.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} >>\nstream\n`);
      push(im.bytes);
      push('\nendstream');
      end();
    }
    const fontRes = Object.keys(FONTS).map((k) => `/${k} ${fontIds[k]} 0 R`).join(' ');
    this.pages.forEach((p, i) => {
      const xo = [...p.imgs].map((n) => `/${n} ${imgIds[n]} 0 R`).join(' ');
      begin(pageIds[i]);
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.w} ${this.h}] /Resources << /Font << ${fontRes} >>${xo ? ` /XObject << ${xo} >>` : ''} >> /Contents ${contentIds[i]} 0 R >>`);
      end();
      const body = latin1(p.ops.join('\n'));
      begin(contentIds[i]);
      push(`<< /Length ${body.length} >>\nstream\n`);
      push(body);
      push('\nendstream');
      end();
    });
    begin(infoId);
    push(`<< /Producer ${pdfString('A.C.E.S. Campaign Tracker')} /Title ${pdfString(info.title || 'Campaign Report')} /Creator ${pdfString('A.C.E.S.')} >>`);
    end();

    const xref = len;
    const n = objs.length + 1;
    let x = `xref\n0 ${n}\n0000000000 65535 f \n`;
    for (let id = 1; id < n; id++) x += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
    push(x);
    push(`trailer\n<< /Size ${n} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(len);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}
// Content strings are already WinAnsi bytes (0-255) held in JS chars.
function latin1(s) {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
  return b;
}

// ---------------------------------------------------------------- helpers
const fmtN = (n) => Math.round(num(n)).toLocaleString('en-US');
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '-' : '') + fmtN(Math.abs(n));
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function dstr(ts) {
  if (!ts) return '-';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts + 'T12:00:00');
  if (isNaN(d)) return String(ts);
  return `${String(d.getDate()).padStart(2, '0')} ${MON[d.getMonth()]} ${d.getFullYear()}`;
}
const up = (s) => clean(s).toUpperCase();
const textW = (s, size) => winAnsi(s).length * size * CW;

/** Word-wrap for Courier: maxChars per line, keeps paragraph breaks. */
function wrap(str, maxChars) {
  const out = [];
  for (const para of clean(str).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (w.length > maxChars) {
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, maxChars));
        w = w.slice(maxChars);
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= maxChars) line += ' ' + w;
      else { out.push(line); line = w; }
    }
    if (line) out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}
const fit = (s, chars) => {
  const t = clean(s).replace(/\n/g, ' ');
  return t.length > chars ? t.slice(0, Math.max(1, chars - 1)) + '~' : t;
};

// palette (print friendly, matches the app's gray housing + green display)
const INK = '#1b1d1c';
const DIM = '#5b605c';
const RULE = '#9aa09a';
const BAR = '#3e4244';
const LCD = '#9db278';
const LCD_INK = '#1d2913';
const RED = '#b3121b';
const SHADE = '#e9ece6';
const HAZ = '#f2c230';

// ---------------------------------------------------------------- page flow
const M = 44; // margin
class Flow {
  constructor(doc, header) {
    this.d = doc;
    this.header = header;
    this.y = 0;
    this.newPage();
  }
  get W() { return this.d.w - 2 * M; }
  get bottom() { return this.d.h - 50; }
  newPage() {
    this.d.addPage();
    this.d.rect(0, 0, this.d.w, 26, { fill: BAR });
    this.d.text(M, 17, 'A.C.E.S. // CAMPAIGN AFTER-ACTION REPORT', { font: 'B', size: 9, color: '#f2f1ea' });
    const h = up(this.header);
    this.d.text(this.d.w - M - textW(h, 9), 17, h, { font: 'B', size: 9, color: LCD });
    this.y = 50;
  }
  ensure(h) { if (this.y + h > this.bottom) this.newPage(); }
  gap(h = 8) { this.y += h; }
  // full-width section title bar
  section(title, right = '') {
    this.ensure(60);
    this.d.rect(M, this.y, this.W, 22, { fill: LCD });
    this.d.rect(M, this.y, 6, 22, { fill: LCD_INK });
    this.d.text(M + 14, this.y + 15.5, up(title), { font: 'B', size: 12, color: LCD_INK });
    if (right) this.d.text(M + this.W - 8 - textW(up(right), 10), this.y + 15, up(right), { font: 'B', size: 10, color: LCD_INK });
    this.y += 32;
  }
  label(t) {
    this.ensure(30);
    this.d.text(M, this.y + 8, up(t), { font: 'B', size: 9, color: DIM });
    this.d.line(M + textW(up(t), 9) + 6, this.y + 5, M + this.W, this.y + 5, { color: RULE, lw: 0.5 });
    this.y += 15;
  }
  para(str, { size = 10, font = 'R', color = INK, indent = 0, lead = 1.35, empty = '-' } = {}) {
    const maxC = Math.floor((this.W - indent) / (size * CW));
    const lines = wrap(str, maxC);
    if (!lines.length) lines.push(empty);
    for (const ln of lines) {
      this.ensure(size * lead);
      this.d.text(M + indent, this.y + size, ln, { font, size, color });
      this.y += size * lead;
    }
  }
  // key/value pairs laid out in columns
  kv(pairs, cols = 3, { size = 10 } = {}) {
    const cw = this.W / cols;
    for (let i = 0; i < pairs.length; i += cols) {
      this.ensure(30);
      pairs.slice(i, i + cols).forEach(([k, v, hot], j) => {
        const x = M + j * cw;
        this.d.text(x, this.y + 8, up(k), { font: 'B', size: 7.5, color: DIM });
        this.d.text(x, this.y + 21, fit(String(v), Math.floor((cw - 8) / (size * 1.15 * CW))), { font: 'B', size: size * 1.15, color: hot ? RED : INK });
      });
      this.y += 30;
    }
  }
  /**
   * Table. cols: [{ h, w (fraction), a: 'l'|'r'|'c' }]. rows: arrays of strings.
   * opts.foot: a totals row. opts.size.
   */
  table(cols, rows, { size = 8.5, foot = null, hot = () => false } = {}) {
    const W = this.W;
    const widths = cols.map((c) => c.w * W);
    const rowH = size + 6;
    const head = () => {
      this.d.rect(M, this.y, W, rowH + 2, { fill: BAR });
      let x = M;
      cols.forEach((c, i) => {
        this.cell(c.h, x, widths[i], this.y + size + 2.5, c.a, { font: 'B', size: size - 0.5, color: '#f2f1ea' });
        x += widths[i];
      });
      this.y += rowH + 2;
    };
    this.ensure(rowH * 3);
    head();
    const draw = (r, i, isFoot) => {
      if (this.y + rowH > this.bottom) { this.newPage(); head(); }
      if (isFoot) {
        this.d.rect(M, this.y, W, rowH, { fill: LCD });
      } else if (i % 2) this.d.rect(M, this.y, W, rowH, { fill: SHADE });
      let x = M;
      const red = !isFoot && hot(r, i);
      cols.forEach((c, j) => {
        this.cell(r[j] ?? '', x, widths[j], this.y + size + 1.5, c.a, { font: isFoot || j === 0 ? 'B' : 'R', size, color: red ? RED : isFoot ? LCD_INK : INK });
        x += widths[j];
      });
      this.y += rowH;
    };
    rows.forEach((r, i) => draw(r, i, false));
    if (foot) draw(foot, 0, true);
    this.d.line(M, this.y, M + W, this.y, { color: BAR, lw: 1 });
    this.y += 10;
  }
  cell(str, x, w, y, a = 'l', style) {
    const pad = 4;
    const maxC = Math.max(1, Math.floor((w - 2 * pad) / (style.size * CW)));
    const s = fit(String(str), maxC);
    const tw = textW(s, style.size);
    const tx = a === 'r' ? x + w - pad - tw : a === 'c' ? x + (w - tw) / 2 : x + pad;
    this.d.text(tx, y, s, style);
  }
}

function hazard(d, x, y, w, h) {
  d.rect(x, y, w, h, { fill: HAZ });
  d.op('q');
  d.op(`${x.toFixed(2)} ${(d.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re W n`);
  for (let i = -h; i < w + h; i += h * 1.4) {
    d.poly([[x + i, y + h], [x + i + h * 0.7, y + h], [x + i + h * 0.7 + h, y], [x + i + h, y]], '#161715');
  }
  d.op('Q');
}

// ---------------------------------------------------------------- report content
const AWARD_LABEL = {
  mvp: 'Most Valuable Pilot', purple: 'Purple Heart', kia: 'Killed in Action', ace: 'Ace (5+ kills)',
  veteran: 'Campaign Veteran', valor: 'Medal of Valor', service: 'Distinguished Service',
  survivor: "Survivor's Cross", custom: 'Commendation',
};
const killLine = (k) => {
  const parts = KILL_TYPES.filter((t) => num(k?.[t.key])).map((t) => `${num(k[t.key])} ${t.short}`);
  return parts.length ? parts.join(', ') : 'none';
};

/**
 * Build the campaign report.
 * @param {object} c campaign
 * @param {object} co company
 * @param {{ emblem?: Uint8Array, portraits?: Record<string, Uint8Array> }} images JPEG bytes
 * @returns {Uint8Array} PDF file
 */
export function buildReport(c, co, images = {}) {
  const d = deriveCampaign(c);
  const logged = loggedSorties(c);
  const doc = new Doc();
  const hasEmblem = images.emblem && doc.addImage('Em', images.emblem);
  const portraitName = {};
  (c.pilots || []).forEach((p, i) => {
    const b = images.portraits?.[p.id];
    if (b && doc.addImage('P' + i, b)) portraitName[p.id] = 'P' + i;
  });

  const f = new Flow(doc, `${co?.name || 'Company'} // ${c.name}`);
  const t = d.tallies;
  const unitById = Object.fromEntries((c.units || []).map((u) => [u.id, u]));
  const pilotById = Object.fromEntries((c.pilots || []).map((p) => [p.id, p]));
  const sortieNo = Object.fromEntries(logged.map((s) => [s.id, s.number]));

  // ======================= COVER
  {
    const D = doc;
    hazard(D, M, f.y, f.W, 12);
    f.y += 24;
    const top = f.y;
    const emW = 120;
    if (hasEmblem) {
      const im = doc.images.Em;
      const s = Math.min(emW / im.w, emW / im.h);
      D.rect(M, top, emW, emW, { fill: '#f2f1ea', stroke: BAR, lw: 1.5 });
      D.image('Em', M + (emW - im.w * s) / 2, top + (emW - im.h * s) / 2, im.w * s, im.h * s);
    } else {
      D.rect(M, top, emW, emW, { fill: LCD, stroke: BAR, lw: 1.5 });
      const ini = up(co?.name || 'A').split(/\s+/).map((w) => w[0]).join('').slice(0, 3);
      D.text(M + (emW - textW(ini, 40)) / 2, top + emW / 2 + 14, ini, { font: 'B', size: 40, color: LCD_INK });
    }
    const x = M + emW + 20;
    const tw = f.W - emW - 20;
    D.text(x, top + 12, 'MERCENARY COMPANY', { font: 'B', size: 9, color: DIM });
    const coLines = wrap(up(co?.name || 'Unknown company'), Math.floor(tw / (24 * CW)));
    let yy = top + 36;
    for (const ln of coLines.slice(0, 2)) { D.text(x, yy, ln, { font: 'B', size: 24, color: INK }); yy += 26; }
    if (co?.motto) { D.text(x, yy - 4, fit(`"${co.motto}"`, Math.floor(tw / (10 * CW))), { font: 'R', size: 10, color: DIM }); yy += 12; }
    D.text(x, yy + 10, 'CAMPAIGN', { font: 'B', size: 9, color: DIM });
    const cLines = wrap(up(c.name), Math.floor(tw / (18 * CW)));
    yy += 30;
    for (const ln of cLines.slice(0, 2)) { D.text(x, yy, ln, { font: 'B', size: 18, color: INK }); yy += 20; }
    f.y = Math.max(top + emW, yy) + 14;

    // stamp
    const stamp = c.status === 'complete' ? `CAMPAIGN COMPLETE // ${dstr(c.completedAt)}` : 'CAMPAIGN IN PROGRESS // PROVISIONAL';
    const sw = textW(stamp, 13) + 24;
    D.rect(M, f.y, sw, 26, { stroke: RED, lw: 2.5 });
    D.text(M + 12, f.y + 17.5, stamp, { font: 'B', size: 13, color: RED });
    D.text(M + sw + 14, f.y + 17, `GENERATED ${dstr(Date.now())}`, { font: 'R', size: 9, color: DIM });
    f.y += 42;

    f.section('Campaign summary', `${t.wins}W - ${t.losses}L`);
    f.kv([
      ['Difficulty', `${d.diff.label} (SP ${d.diff.sp}%/PV ${d.diff.pv >= 0 ? '+' : ''}${d.diff.pv}%)`],
      ['Started', dstr(c.createdAt)],
      ['Completed', c.completedAt ? dstr(c.completedAt) : 'In progress'],
      ['Sorties logged', logged.length],
      ['Victories / defeats', `${t.wins} / ${t.losses}`],
      ['Enemy units destroyed', killSum(t.enemy)],
      ['Total income', `${fmtN(t.income)} SP`],
      ['Total expenses', `${fmtN(t.expenses)} SP`],
      ['Net earnings', `${sgn(t.earnings)} SP`, t.earnings < 0],
      ['Paid to pilots', `${fmtN(t.payout)} SP`],
      ['MVP bonuses', `${fmtN(t.mvpBonus)} SP`],
      ['Final warchest', `${fmtN(d.balance)} SP`, d.balance < 0],
      ['Starting warchest', `${fmtN(c.startingWarchest)} SP`],
      ['Force PV at close', `${fmtN(d.forcePV)} PV (${d.activeUnits.length} units)`],
      ['Named pilot SP', `${fmtN(d.totalPilotSP)} SP`],
      ['Pilots wounded', t.namedWounded],
      ['Pilots killed', t.namedKIA, t.namedKIA > 0],
      ['Crew casualties', t.genericCasualties],
    ]);
    f.gap(4);
    f.label('Destruction tally');
    f.table(
      [{ h: 'CATEGORY', w: 0.22 }, ...KILL_TYPES.map((k) => ({ h: k.short, w: 0.11, a: 'r' })), { h: 'TOTAL', w: 0.12, a: 'r' }],
      [
        ['Enemy destroyed', ...KILL_TYPES.map((k) => t.enemy[k.key]), killSum(t.enemy)],
        ['Ours destroyed', ...KILL_TYPES.map((k) => t.friendlyDestroyed[k.key]), killSum(t.friendlyDestroyed)],
        ['Ours lost for good', ...KILL_TYPES.map((k) => t.friendlyLost[k.key]), killSum(t.friendlyLost)],
      ].map((r) => r.map(String)),
    );
    if (c.notes?.trim()) {
      f.label('Campaign notes');
      f.para(c.notes);
    }
    f.gap(6);
    f.label('Campaign log');
    f.table(
      [
        { h: '#', w: 0.06 }, { h: 'SORTIE', w: 0.33 }, { h: 'DATE', w: 0.13 }, { h: 'RESULT', w: 0.1, a: 'c' },
        { h: 'EARNED', w: 0.13, a: 'r' }, { h: 'NET', w: 0.12, a: 'r' }, { h: 'WARCHEST', w: 0.13, a: 'r' },
      ],
      d.rows.map((r) => [
        r.sortie.number, r.sortie.name || 'Unnamed', dstr(r.sortie.date), r.sortie.outcome === 'win' ? 'WIN' : r.sortie.outcome === 'loss' ? 'LOSS' : '-',
        sgn(r.acc.earnings), sgn(r.acc.earnings - r.payout + r.purchases), fmtN(r.balance),
      ]),
      { hot: (r) => r[3] === 'LOSS', foot: ['', 'TOTAL', '', `${t.wins}-${t.losses}`, sgn(t.earnings), '', fmtN(d.balance)] },
    );
    if (!d.rows.length) f.para('No sorties were logged.', { color: DIM });
  }

  // ======================= MISSION AARs
  f.newPage();
  for (const r of d.rows) {
    const s = r.sortie;
    const acc = r.acc;
    f.ensure(160);
    f.section(`Sortie ${s.number} // ${s.name || 'Unnamed'}`, `${dstr(s.date)} // ${s.outcome === 'win' ? 'VICTORY' : s.outcome === 'loss' ? 'DEFEAT' : '-'}`);
    f.label('Objectives');
    f.para(s.objectives);
    f.gap(4);
    f.label('Narrative');
    f.para(s.narrative);
    f.gap(4);

    // force deployed
    const pilotOfUnit = {};
    for (const [pid, pr] of Object.entries(s.pilots || {})) if (pr.present && pr.unitId) pilotOfUnit[pr.unitId] = pilotById[pid];
    const fielded = Object.entries(s.units || {}).filter(([uid, u]) => u.fielded && unitById[uid]);
    f.label(`Force deployed (${fielded.length} units, ${fmtN(fielded.reduce((a, [uid]) => a + num(unitById[uid].pv), 0))} PV)`);
    if (fielded.length) {
      f.table(
        [{ h: 'UNIT', w: 0.31 }, { h: 'TYPE', w: 0.07, a: 'c' }, { h: 'PV', w: 0.06, a: 'r' }, { h: 'PILOT', w: 0.2 }, { h: 'CONDITION', w: 0.26 }, { h: 'CREW', w: 0.1, a: 'c' }],
        fielded.map(([uid, ur]) => {
          const u = unitById[uid];
          const p = pilotOfUnit[uid];
          const cond = CONDITIONS.find((x) => x.key === (ur.condition || 'none'));
          return [unitLabel(u), u.type, String(num(u.pv)), p ? pilotLabel(p) : 'Unnamed crew', cond?.label || '-', p ? '-' : up(ur.crew || 'ok')];
        }),
        { hot: (row) => /DESTROYED/.test(row[4]) },
      );
    } else f.para('No units recorded.', { color: DIM });

    // pilots
    const prs = Object.entries(s.pilots || {}).filter(([pid]) => pilotById[pid]);
    if (prs.length) {
      f.label('Pilot performance');
      f.table(
        [{ h: 'PILOT', w: 0.2 }, { h: 'STATUS', w: 0.12 }, { h: 'UNIT', w: 0.24 }, { h: 'KILLS', w: 0.24 }, { h: 'SP', w: 0.1, a: 'r' }, { h: 'NOTE', w: 0.1, a: 'c' }],
        prs.map(([pid, pr]) => [
          pilotLabel(pilotById[pid]),
          pr.kia ? 'KIA' : pr.present ? (pr.wounded ? 'WOUNDED' : 'DEPLOYED') : 'SAT OUT',
          pr.present && pr.unitId ? unitLabel(unitById[pr.unitId]) : '-',
          pr.present ? `${killSum(pr.kills)}${killSum(pr.kills) ? ` (${killLine(pr.kills)})` : ''}` : '-',
          String(num(pr.sp) + (s.mvp === pid ? MVP_BONUS : 0)),
          s.mvp === pid ? 'MVP' : '',
        ]),
        { hot: (row) => row[1] === 'KIA' || row[1] === 'WOUNDED' },
      );
    }
    const gk = killSum(s.generic?.kills);
    if (gk) { f.para(`Kills by unnamed crews: ${gk} (${killLine(s.generic.kills)})`, { size: 9 }); f.gap(6); }

    // accounts
    f.label('Accounts');
    const exp = [
      ['Recon', acc.recon], ['Waypoints', acc.waypoints], [`Rearm (${acc.rearmUnits} units)`, acc.rearm],
      ['Repairs', acc.repairs], [`Personnel (${acc.personnelCount})`, acc.personnel], [`New pilots (${acc.newPilots})`, acc.hires], ['Other', acc.otherExp],
    ].filter(([, v]) => num(v));
    f.kv([
      ['Income', `${fmtN(acc.income)} SP`],
      ['Expenses', `${fmtN(acc.expenses)} SP`],
      ['Earnings', `${sgn(acc.earnings)} SP`, acc.earnings < 0],
      ['Pilot SP paid', `${fmtN(r.payout)} SP`],
      ['Warchest change', `${sgn(acc.earnings - r.payout)} SP`, acc.earnings - r.payout < 0],
      ['Warchest after', `${fmtN(r.balance)} SP`],
    ]);
    if (exp.length) f.para('Expenses: ' + exp.map(([k, v]) => `${k} ${fmtN(v)}`).join(' / '), { size: 8.5, color: DIM });
    const mvp = pilotById[s.mvp];
    const extra = [mvp ? `MVP: ${pilotLabel(mvp)} (+${MVP_BONUS} SP)` : '', s.keywords?.trim() ? `Keywords: ${s.keywords.trim()}` : ''].filter(Boolean).join('   ');
    if (extra) f.para(extra, { size: 9, font: 'B' });
    f.gap(16);
  }
  if (!d.rows.length) {
    f.section('Mission after-action reviews');
    f.para('No sorties were logged in this campaign.', { color: DIM });
  }

  // ======================= UNITS
  f.newPage();
  f.section('Unit service record', `${(c.units || []).length} units`);
  const units = (c.units || []).slice();
  const uRows = units.map((u) => {
    const us = d.unitState[u.id];
    const status = us.status === 'lost' ? `LOST (S${sortieNo[us.lostIn] || '?'})` : us.status === 'sold' ? 'SOLD' : 'ACTIVE';
    const origin = u.origin === 'purchase' ? 'Bought' : u.origin === 'carried' ? 'Veteran' : 'Initial';
    return [unitLabel(u), u.type, String(num(u.pv)), String(num(u.size) || '-'), origin, String(us.fielded), String(us.destroyedCount), String(killSum(us.kills)), status];
  });
  const sum = (key) => units.reduce((a, u) => a + d.unitState[u.id][key], 0);
  f.table(
    [
      { h: 'UNIT', w: 0.3 }, { h: 'TYPE', w: 0.07, a: 'c' }, { h: 'PV', w: 0.06, a: 'r' }, { h: 'SZ', w: 0.05, a: 'r' }, { h: 'ORIGIN', w: 0.1 },
      { h: 'SORTIES', w: 0.09, a: 'r' }, { h: 'DOWNED', w: 0.09, a: 'r' }, { h: 'KILLS', w: 0.08, a: 'r' }, { h: 'STATUS', w: 0.16 },
    ],
    uRows,
    {
      hot: (row) => row[8].startsWith('LOST'),
      foot: ['TOTAL', '', fmtN(units.reduce((a, u) => a + num(u.pv), 0)), '', '', String(sum('fielded')), String(sum('destroyedCount')), String(units.reduce((a, u) => a + killSum(d.unitState[u.id].kills), 0)), `${d.activeUnits.length} ACTIVE`],
    },
  );
  f.para('DOWNED counts sorties where the unit was destroyed (salvaged or lost). KILLS are credited to the unit its named pilot was piloting.', { size: 8, color: DIM });
  const ledger = (c.ledger || []).filter((l) => num(l.amount));
  if (ledger.length) {
    f.gap(6);
    f.label('Purchases, sales and adjustments');
    f.table(
      [{ h: 'WHEN', w: 0.16 }, { h: 'KIND', w: 0.14 }, { h: 'NOTE', w: 0.52 }, { h: 'SP', w: 0.18, a: 'r' }],
      ledger.map((l) => [l.afterSortieId && sortieNo[l.afterSortieId] ? `After S${sortieNo[l.afterSortieId]}` : 'Pre-campaign', up(l.kind || 'adjust'), l.note || '', sgn(l.amount)]),
    );
  }

  // ======================= PILOTS
  f.gap(18);
  const pilots = (c.pilots || []).slice();
  f.section("Pilots' notable achievements", `${pilots.length} named pilots`);
  const views = pilots.map((p) => ({ p, v: d.pilotView[p.id] }));
  const kills = (v) => killSum(v.kills);
  const maxKills = Math.max(0, ...views.map(({ v }) => kills(v)));
  const maxMvp = Math.max(0, ...views.map(({ v }) => v.mvp));
  const maxSorties = Math.max(0, ...views.map(({ v }) => v.sorties));
  const order = views.slice().sort((a, b) => kills(b.v) - kills(a.v) || b.v.mvp - a.v.mvp || b.v.sorties - a.v.sorties);

  for (const { p, v } of order) {
    const k = kills(v);
    const notes = [];
    if (k && k === maxKills) notes.push(`Top scorer of the campaign with ${k} kill${k === 1 ? '' : 's'}.`);
    if (k >= 5) notes.push('Earned ace status (5+ kills this campaign).');
    if (v.kills.bm >= 3) notes.push(`${v.kills.bm} enemy 'Mechs destroyed.`);
    if (v.mvp) {
      const mv = logged.filter((s) => s.mvp === p.id).map((s) => s.number);
      const most = v.mvp === maxMvp && views.filter((x) => x.v.mvp === maxMvp).length === 1;
      notes.push(`${most ? 'Most MVP honours: ' : 'MVP in '}sortie${mv.length > 1 ? 's' : ''} ${mv.join(', ')}.`);
    }
    if (v.sorties && v.sorties === maxSorties && v.sorties === logged.length) notes.push('Deployed in every sortie.');
    if (v.wounds) notes.push(`Wounded ${v.wounds} time${v.wounds === 1 ? '' : 's'} and returned to duty${v.status === 'kia' ? ' before falling' : ''}.`);
    if (v.unitDestroyed && v.status !== 'kia') notes.push(`Walked away from ${v.unitDestroyed} destroyed unit${v.unitDestroyed === 1 ? '' : 's'}.`);
    if (v.status === 'kia') {
      const s = logged.find((x) => x.id === v.kia);
      notes.push(`Killed in action${s ? ` in sortie ${s.number}${s.name ? ` (${s.name})` : ''}` : ''}.`);
    }
    if (!notes.length) notes.push(v.sorties ? `Served in ${v.sorties} sortie${v.sorties === 1 ? '' : 's'}.` : 'Did not deploy this campaign.');

    const awards = {};
    for (const a of v.awards) awards[a.kind] = (awards[a.kind] || 0) + 1;
    for (const a of p.awards || []) {
      const key = a.kind === 'custom' && a.note ? `custom:${a.note}` : a.kind;
      awards[key] = (awards[key] || 0) + 1;
    }
    if (k >= 5 && !awards.ace) awards.ace = 1;
    const awardTxt = Object.entries(awards).map(([key, n]) => {
      const lbl = key.startsWith('custom:') ? key.slice(7) : AWARD_LABEL[key] || key;
      return n > 1 ? `${lbl} x${n}` : lbl;
    });
    const abil = (p.abilities || []).filter((a) => a && a.trim());
    const st = v.stats || pilotStats(p.alloc);

    // block layout: portrait left, details right
    const textX = 86;
    const avail = f.W - textX;
    const maxC = Math.floor(avail / (9 * CW));
    const noteLines = notes.flatMap((n) => wrap('- ' + n, maxC));
    const extraLines = [
      awardTxt.length ? wrap('Awards: ' + awardTxt.join(', '), maxC) : [],
      abil.length ? wrap('Edge abilities: ' + abil.join(', '), maxC) : [],
      p.notes?.trim() ? wrap('Notes: ' + p.notes.trim(), maxC).slice(0, 3) : [],
    ].flat();
    const h = Math.max(96, 48 + (noteLines.length + extraLines.length) * 12.5) + 10;
    f.ensure(h);
    const y0 = f.y;
    const kia = v.status === 'kia';
    doc.rect(M, y0, f.W, h - 8, { stroke: kia ? RED : RULE, lw: kia ? 1.5 : 0.75 });
    const pn = portraitName[p.id];
    if (pn) {
      const im = doc.images[pn];
      const bw = 70;
      const bh = 88;
      const s = Math.max(bw / im.w, bh / im.h);
      doc.op('q');
      doc.op(`${(M + 6).toFixed(2)} ${(doc.h - y0 - 6 - bh).toFixed(2)} ${bw} ${bh} re W n`);
      doc.image(pn, M + 6 + (bw - im.w * s) / 2, y0 + 6 + (bh - im.h * s) / 2, im.w * s, im.h * s);
      doc.op('Q');
      doc.rect(M + 6, y0 + 6, bw, bh, { stroke: BAR, lw: 1 });
    } else {
      doc.rect(M + 6, y0 + 6, 70, 88, { fill: SHADE, stroke: BAR, lw: 1 });
      doc.text(M + 6 + 35 - textW('?', 30) / 2, y0 + 60, '?', { font: 'B', size: 30, color: DIM });
    }
    if (kia) {
      doc.rect(M + 6, y0 + 80, 70, 14, { fill: RED });
      doc.text(M + 6 + 35 - textW('KIA', 9) / 2, y0 + 90, 'KIA', { font: 'B', size: 9, color: '#ffffff' });
    }
    const x = M + textX;
    const callsign = p.callsign ? `"${up(p.callsign)}"` : '';
    const nm = [callsign, p.name ? up(p.name) : ''].filter(Boolean).join('  ') || 'UNNAMED';
    doc.text(x, y0 + 18, fit(nm, Math.floor((avail - 110) / (13 * CW))), { font: 'B', size: 13, color: INK });
    const stTxt = { active: 'ACTIVE', wounded: 'WOUNDED', kia: 'KIA', dismissed: 'RETIRED' }[v.status] || '';
    doc.text(M + f.W - 8 - textW(stTxt, 10), y0 + 18, stTxt, { font: 'B', size: 10, color: kia || v.status === 'wounded' ? RED : DIM });
    const line = `${UNIT_TYPES[p.type]?.long || p.type} pilot  //  Skill ${st.skill}  Edge ${st.edge}  Abilities ${st.abil}  //  ${fmtN(v.totalSP)} SP`;
    doc.text(x, y0 + 31, fit(line, Math.floor(avail / (8.5 * CW))), { font: 'R', size: 8.5, color: DIM });
    const line2 = `Sorties ${v.sorties}   Kills ${k}${k ? ` (${killLine(v.kills)})` : ''}   MVP ${v.mvp}   Wounds ${v.wounds}`;
    doc.text(x, y0 + 43, fit(line2, Math.floor(avail / (8.5 * CW))), { font: 'B', size: 8.5, color: INK });
    let yy = y0 + 57;
    for (const ln of noteLines) { doc.text(x, yy, ln, { font: 'R', size: 9, color: INK }); yy += 12.5; }
    for (const ln of extraLines) { doc.text(x, yy, ln, { font: 'R', size: 9, color: DIM }); yy += 12.5; }
    f.y = y0 + h;
  }
  if (!pilots.length) f.para('No named pilots on the roster.', { color: DIM });

  // memorial
  const fallen = views.filter(({ v }) => v.status === 'kia');
  if (fallen.length) {
    f.gap(6);
    f.ensure(40 + fallen.length * 14);
    f.label('In memoriam');
    for (const { p, v } of fallen) {
      const s = logged.find((x) => x.id === v.kia);
      f.para(`${pilotLabel(p)}${p.name && p.callsign ? ` (${p.name})` : ''}, fell in sortie ${s?.number || '?'}${s?.name ? ` - ${s.name}` : ''}, ${dstr(s?.date)}.`, { font: 'B', size: 9.5, color: RED });
    }
  }

  // page footers
  const n = doc.pages.length;
  doc.pages.forEach((pg, i) => {
    doc.cur = pg;
    doc.line(M, doc.h - 34, doc.w - M, doc.h - 34, { color: RULE, lw: 0.5 });
    doc.text(M, doc.h - 22, 'GENERATED BY A.C.E.S. // ADVANCED COMBAT ENGAGEMENT SYSTEM', { font: 'R', size: 7.5, color: DIM });
    const pgT = `PAGE ${i + 1} OF ${n}`;
    doc.text(doc.w - M - textW(pgT, 7.5), doc.h - 22, pgT, { font: 'B', size: 7.5, color: DIM });
  });

  return doc.save({ title: `${co?.name || ''} - ${c.name} - Campaign Report` });
}

// ---------------------------------------------------------------- browser side
/** Draw any image source onto a white canvas and return JPEG bytes. */
async function toJpeg(src, max = 400) {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s));
  const h = Math.max(1, Math.round(img.naturalHeight * s));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.86));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function reportImages(c, co, portraitSrc) {
  const out = { portraits: {} };
  if (co?.emblem) {
    try { out.emblem = await toJpeg(co.emblem, 480); } catch { /* skip unreadable emblem */ }
  }
  await Promise.all((c.pilots || []).map(async (p) => {
    const src = portraitSrc(p);
    if (!src) return;
    try { out.portraits[p.id] = await toJpeg(src, 240); } catch { /* missing portrait: placeholder box */ }
  }));
  return out;
}
