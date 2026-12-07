// Master Unit List lookup (masterunitlist.battletech.com, Catalyst Game Labs).
// The MUL exposes a JSON quick-search used by its own site. Browsers only allow
// the call if the MUL sends CORS headers, so every lookup is best-effort: on
// failure the UI falls back to manual entry plus a link that opens the MUL.

const BASE = 'https://masterunitlist.battletech.com';

export const mulSearchUrl = (q) => `${BASE}/Unit/Filter?Name=${encodeURIComponent(q)}`;
export const mulUnitUrl = (id) => `${BASE}/Unit/Details/${id}`;

const TYPE_MAP = { BM: 'BM', OM: 'BM', IM: 'BM', CV: 'CV', SV: 'CV', BA: 'BA', CI: 'CI', PM: 'BM' };

export function normalizeUnit(u) {
  const name = u.Name || '';
  const variant = u.Variant || '';
  let chassis = u.Class || '';
  if (!chassis) chassis = variant && name.endsWith(variant) ? name.slice(0, -variant.length).trim() : name;
  const bfType = (u.BFType || u.Type?.Name || '').toUpperCase();
  const abilities = u.BFAbilities || '';
  return {
    mulId: u.Id ?? null,
    chassis,
    variant,
    type: TYPE_MAP[bfType] || (bfType.includes('VEHICLE') ? 'CV' : 'BM'),
    rawType: bfType,
    pv: u.BFPointValue ?? '',
    size: u.BFSize ?? '',
    ene: /\bENE\b/.test(abilities),
    stats: {
      tmm: u.BFTMM ?? null,
      move: u.BFMove ?? '',
      armor: u.BFArmor ?? '',
      structure: u.BFStructure ?? '',
      dmg: [u.BFDamageShort, u.BFDamageMedium, u.BFDamageLong].map((d) => d ?? '-').join('/'),
      ov: u.BFOverheat ?? '',
      abilities,
      tons: u.Tonnage ?? '',
      role: u.Role?.Name || '',
      era: u.EraName || u.Era?.Name || '',
      tech: u.Technology?.Name || '',
    },
  };
}

export async function searchMUL(query, { signal } = {}) {
  const url = `${BASE}/Unit/QuickList?Name=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('MUL HTTP ' + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.Units || [];
  return list
    .filter((u) => u.BFPointValue != null || u.BFSize != null)
    .slice(0, 60)
    .map(normalizeUnit);
}
