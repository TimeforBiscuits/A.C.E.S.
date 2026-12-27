import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildReport, jpegSize } from '../js/pdf.js';
import { sampleCampaign } from './fixture.mjs';

const latin = (b) => Buffer.from(b).toString('latin1');

test('campaign PDF report is a well-formed PDF', () => {
  const { c, co } = sampleCampaign();
  const portrait = fs.readFileSync(new URL('../assets/portraits/male/pilot_01.jpg', import.meta.url));
  const pdf = buildReport(c, co, { portraits: { p1: new Uint8Array(portrait) } });
  const s = latin(pdf);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  // xref offsets point at the objects they name
  const xref = +s.match(/startxref\n(\d+)/)[1];
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const entries = s.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l));
  entries.forEach((l, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, +l.slice(0, 10)), `object ${i + 1}`));
  // content: AARs, units, pilots, memorial
  for (const t of ['SORTIE 01', 'NIGHT RAID', 'UNIT SERVICE RECORD', 'TIMBER WOLF PRIME', 'NOTABLE ACHIEVEMENTS', 'IN MEMORIAM', 'Top scorer', 'DEPLOYED']) {
    assert.ok(s.toUpperCase().includes(t.toUpperCase()), t);
  }
  assert.ok(s.includes('/DCTDecode'), 'portrait embedded');
  assert.ok(s.includes('\x93Hold the line,\x94'), 'smart quotes mapped to WinAnsi');
});

test('JPEG dimensions are read from the SOF marker', () => {
  const b = fs.readFileSync(new URL('../assets/portraits/male/pilot_01.jpg', import.meta.url));
  const sz = jpegSize(b);
  assert.equal(sz.w, 320);
  assert.ok(sz.h > 0);
});
