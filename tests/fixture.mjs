// A small but complete campaign used by tests (and handy for eyeballing the PDF).
const K = (o = {}) => ({ bm: 0, cv: 0, ba: 0, ci: 0, em: 0, ot: 0, ...o });
export function sampleCampaign() {
  const units = [
    { id: 'u1', chassis: 'Timber Wolf', variant: 'Prime', type: 'BM', pv: 63, size: 3, origin: 'initial' },
    { id: 'u2', chassis: 'Warhammer', variant: 'WHM-6R', type: 'BM', pv: 32, size: 2, origin: 'initial' },
    { id: 'u3', chassis: 'Locust', variant: 'LCT-1V', type: 'BM', pv: 18, size: 1, origin: 'initial' },
    { id: 'u4', chassis: 'Maxim Hover Transport', variant: '', type: 'CV', pv: 29, size: 2, origin: 'initial' },
    { id: 'u5', chassis: 'Phoenix Hawk', variant: 'PXH-1', type: 'BM', pv: 30, size: 2, origin: 'purchase' },
  ];
  const pilots = [
    { id: 'p1', lineage: 'p1', callsign: 'Hammer', name: 'Gus Ortega', type: 'BM', portrait: 'male/pilot_01', baseSP: 150, alloc: { skill: 0, edge: 60, abil: 60 }, abilities: ['Sniper'], awards: [{ id: 'a1', kind: 'valor' }], notes: 'Former Lyran regular.' },
    { id: 'p2', lineage: 'p2', callsign: 'Doc', name: 'Rhea Okafor', type: 'BM', portrait: null, baseSP: 150, alloc: { skill: 0, edge: 120, abil: 0 }, abilities: [], awards: [] },
    { id: 'p3', lineage: 'p3', callsign: '', name: 'Jabal Price', type: 'CV', portrait: null, baseSP: 150, alloc: { skill: 0, edge: 60, abil: 0 }, abilities: [], awards: [] },
  ];
  const pr = (o) => ({ present: true, unitId: '', kills: K(), wounded: false, kia: false, sp: '', ...o });
  const sorties = [
    {
      id: 's1', number: '01', name: 'Crossing at Halvor’s Ford', date: '2026-11-02', status: 'logged', outcome: 'win',
      objectives: 'Seize the ford and hold it for six turns.', narrative: 'The lance pushed through the river valley under LRM fire — “Hold the line,” ordered Hammer.',
      keywords: 'River, Fog', income: { primary: 1200, other: 300, diffPct: 100, extra: '' }, expenses: { recon: 100, waypoints: '', newPilots: 0, other: '' },
      units: { u1: { fielded: true, condition: 'armor', crew: 'ok' }, u2: { fielded: true, condition: 'crippled', crew: 'ok' }, u3: { fielded: true, condition: 'destroyed', crew: 'ok' }, u4: { fielded: true, condition: 'none', crew: 'ok' } },
      pilots: { p1: pr({ unitId: 'u1', kills: K({ bm: 2, cv: 1 }), sp: 70 }), p2: pr({ unitId: 'u3', kills: K({ ba: 1 }), wounded: true, sp: 70 }), p3: pr({ unitId: 'u4', sp: 70 }) },
      generic: { kills: K({ ci: 1 }) }, maxSP: 70, mvp: 'p1',
    },
    {
      id: 's2', number: '02', name: 'Night Raid', date: '2026-11-09', status: 'logged', outcome: 'loss',
      objectives: 'Destroy the supply depot.', narrative: 'Ambushed on approach.', keywords: '',
      income: { primary: 600, other: 0, diffPct: 100, extra: '' }, expenses: { recon: 0, waypoints: '', newPilots: 0, other: '' },
      units: { u1: { fielded: true, condition: 'structure', crew: 'ok' }, u2: { fielded: true, condition: 'truly', crew: 'killed' }, u3: { fielded: false, condition: 'none', crew: 'ok' }, u4: { fielded: true, condition: 'none', crew: 'ok' } },
      pilots: { p1: pr({ unitId: 'u1', kills: K({ bm: 3 }), sp: 20 }), p2: pr({ present: false, sp: 10 }), p3: pr({ unitId: 'u4', kia: true, sp: 0 }) },
      generic: { kills: K() }, maxSP: 40, mvp: 'p1',
    },
  ];
  const c = {
    id: 'c1', companyId: 'co1', name: 'Operation Ice Hammer', difficulty: 'veteran', status: 'complete',
    createdAt: Date.UTC(2026, 10, 1), completedAt: Date.UTC(2026, 11, 1), startingWarchest: 400, notes: 'Contract for House Steiner.',
    units, pilots, sorties, ledger: [{ id: 'l1', kind: 'purchase', amount: -1200, unitId: 'u5', afterSortieId: 's1', note: 'Bought Phoenix Hawk PXH-1 (30 PV)' }],
  };
  const co = { id: 'co1', name: 'Somerset Strikers', motto: 'First in, last out', emblem: null };
  return { c, co };
}
