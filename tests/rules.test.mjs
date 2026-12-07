import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pilotStats, nextThreshold, sortieAccounts, suggestPilotShares, deriveCampaign, validateSortie,
  campaignIssues, veteranPvMod,
} from '../js/rules.js';

const unit = (id, type, size, pv, extra = {}) => ({ id, chassis: id, type, size, pv, ...extra });
const kills = () => ({ bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0 });

test('pilot card thresholds (Rulebook p. 27)', () => {
  assert.deepEqual(pilotStats({ skill: 0, edge: 0, abil: 0 }), { skill: 4, edge: 1, abil: 0 });
  assert.deepEqual(pilotStats({ skill: 400, edge: 60, abil: 60 }), { skill: 3, edge: 2, abil: 1 });
  assert.deepEqual(pilotStats({ skill: 3400, edge: 1100, abil: 900 }), { skill: 0, edge: 10, abil: 5 });
  // Harlan: 120 on Edge tokens -> 3 tokens; 30 on abilities -> none yet
  assert.deepEqual(pilotStats({ skill: 0, edge: 120, abil: 30 }), { skill: 4, edge: 3, abil: 0 });
  // +70 on abilities -> 100 -> one ability, needs 80 more for the next (180)
  assert.equal(pilotStats({ abil: 100 }).abil, 1);
  assert.deepEqual(nextThreshold('abil', 100), { next: 180, need: 80 });
  assert.equal(nextThreshold('skill', 3400), null);
});

test('After Sortie Steps example (Rulebook p. 36-37): 1800 income, 940 expenses, 860 earned', () => {
  const units = [
    unit('timber', 'BM', 3, 63), unit('atlas', 'BM', 4, 55), unit('archer', 'BM', 3, 50),
    unit('whm', 'BM', 2, 32), unit('locust', 'BM', 1, 25), unit('pxh', 'BM', 2, 32, { ene: true }),
    unit('maxim', 'CV', 2, 29),
  ];
  const pilots = [{ id: 'gus' }, { id: 'harlan' }, { id: 'doc' }, { id: 'jabal' }];
  const s = {
    income: { primary: 1200, other: 600, diffPct: 100 },
    expenses: { recon: 100, waypoints: '', newPilots: 0 },
    units: {
      timber: { fielded: true, condition: 'none' },
      atlas: { fielded: true, condition: 'armor' },
      archer: { fielded: true, condition: 'crippled' },
      whm: { fielded: true, condition: 'truly', crew: 'ok' },
      locust: { fielded: true, condition: 'destroyed' },
      pxh: { fielded: true, condition: 'structure' },
      maxim: { fielded: true, condition: 'destroyed', crew: 'wounded' },
    },
    pilots: {
      gus: { present: true, unitId: 'locust', wounded: true, sp: 80 },
      harlan: { present: true, unitId: 'timber', sp: 80 },
      doc: { present: true, unitId: 'atlas', sp: 80 },
      jabal: { present: false, sp: 40 },
    },
  };
  const a = sortieAccounts(s, units, pilots);
  assert.equal(a.income, 1800);
  assert.equal(a.rearmUnits, 5); // 7 fielded, WHM truly destroyed, PXH has ENE
  assert.equal(a.rearm, 100);
  assert.equal(a.personnelCount, 2); // Gus (named) + Maxim crew
  assert.equal(a.personnel, 200);
  assert.equal(a.repairSize.destroyed, 2); // Locust 1 + Maxim 2/2
  assert.equal(a.repairs, 200 + 180 + 80 + 80);
  assert.equal(a.expenses, 940);
  assert.equal(a.earnings, 860);
  assert.equal(a.pilotPayout, 280);
  assert.equal(a.net, 580);
});

test('pilot SP shares (Rulebook p. 35 example: 410 earned, max 70)', () => {
  const rows = { a: { present: true }, b: { present: true }, c: { present: true }, d: { present: false } };
  assert.deepEqual(suggestPilotShares(70, 410, rows), { a: 70, b: 70, c: 70, d: 35 });
  // not enough earnings: split evenly, sitting-out pilots at half weight
  assert.deepEqual(suggestPilotShares(100, 140, rows), { a: 40, b: 40, c: 40, d: 20 });
  // no earnings -> nothing; KIA -> nothing
  assert.deepEqual(suggestPilotShares(70, -50, rows), { a: 0, b: 0, c: 0, d: 0 });
  assert.equal(suggestPilotShares(70, 1000, { a: { present: true, kia: true } }).a, 0);
});

test('derived campaign: warchest, MVP bonus, truly destroyed, wounded status', () => {
  const c = {
    startingWarchest: 400,
    difficulty: 'standard',
    units: [unit('u1', 'BM', 2, 30), unit('u2', 'BM', 3, 40)],
    pilots: [{ id: 'p1', baseSP: 150, alloc: { skill: 0, edge: 150, abil: 0 } }, { id: 'p2', baseSP: 150, alloc: { skill: 150 } }],
    ledger: [],
    sorties: [
      {
        id: 's1', status: 'logged', outcome: 'win', mvp: 'p1',
        income: { primary: 1000, other: 0, diffPct: 100 }, expenses: {},
        units: { u1: { fielded: true, condition: 'truly' }, u2: { fielded: true, condition: 'none' } },
        pilots: {
          p1: { present: true, unitId: 'u2', sp: 50, kills: { ...kills(), bm: 2 } },
          p2: { present: true, unitId: 'u1', sp: 50, wounded: true, kills: kills() },
        },
        generic: { kills: { ...kills(), cv: 1 } },
      },
    ],
  };
  const d = deriveCampaign(c);
  // income 1000 - rearm 20 (u2 only; u1 truly destroyed) = 980 earnings, -100 pilots, -100 personnel (p2 wounded)
  assert.equal(d.rows[0].acc.expenses, 120);
  assert.equal(d.balance, 400 + 880 - 100);
  assert.equal(d.unitState.u1.status, 'lost');
  assert.equal(d.pilotView.p1.totalSP, 150 + 50 + 20);
  assert.equal(d.pilotView.p1.unallocated, 70);
  assert.equal(d.pilotView.p2.status, 'wounded');
  assert.equal(d.tallies.enemy.bm, 2);
  assert.equal(d.tallies.enemy.cv, 1);
  assert.equal(d.tallies.friendlyLost.bm, 1);
  assert.equal(d.forcePV, 40);
  // a sale credits PV x 20 and removes the unit
  c.ledger.push({ id: 'l1', kind: 'sale', unitId: 'u2', amount: 800, afterSortieId: 's1' });
  const d2 = deriveCampaign(c);
  assert.equal(d2.unitState.u2.status, 'sold');
  assert.equal(d2.balance, d.balance + 800);
});

test('validation flags missing AAR info and campaign issues', () => {
  const c = { units: [unit('u1', 'BM', 2, 30)], pilots: [{ id: 'p1', callsign: 'Ace', baseSP: 150, alloc: {} }], sorties: [], ledger: [], startingWarchest: 400 };
  const s = { id: 's', number: '', name: '', date: '2026-01-01', objectives: '', outcome: '', narrative: '', income: { primary: '' }, units: { u1: { fielded: false } }, pilots: { p1: { present: true, unitId: '', sp: '' } } };
  const fields = validateSortie(s, c).map((x) => x.field);
  for (const f of ['number', 'name', 'objectives', 'outcome', 'narrative', 'income.primary', 'units', 'pilot.p1.unitId', 'pilot.p1.sp', 'mvp']) assert.ok(fields.includes(f), f);
  c.sorties.push({ ...s, status: 'draft' });
  const issues = campaignIssues(c);
  assert.ok(issues.some((i) => i.startsWith('AAR INCOMPLETE')));
  assert.ok(issues.some((i) => i.includes('150 SP UNALLOCATED')));
});

test('veteran force PV modifier (p. 29)', () => {
  assert.equal(veteranPvMod(3000), 0);
  assert.equal(veteranPvMod(3300), -10);
  assert.equal(veteranPvMod(12001), -40);
});
