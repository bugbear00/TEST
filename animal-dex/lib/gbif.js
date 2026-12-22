/** 무료 공개 생물 분류 DB(GBIF)로 학명과 상위 분류를 대조한다. */
const latin = (s) => s.trim().split(/\s+/).at(-1).toLowerCase();

// GBIF는 파충류·어류의 '강'을 다르게 나누므로 강은 비교하지 않는다.
const RANKS = [['phylum', '문'], ['order', '목'], ['family', '과'], ['genus', '속']];

export function compare(species, match) {
  if (match.matchType !== 'EXACT') return { ok: false, notes: ['GBIF에서 같은 학명을 찾지 못했어요.'] };
  const notes = RANKS.filter(([key]) => species[key] && match[key] && latin(species[key]) !== match[key].toLowerCase())
    .map(([key, ko]) => `${ko}: GBIF는 ${match[key]}`);
  if (match.synonym && match.species) notes.push(`GBIF에서 쓰는 이름: ${match.species}`);
  return { ok: notes.length === 0, notes };
}

export async function verify(species) {
  const url = `https://api.gbif.org/v1/species/match?kingdom=Animalia&name=${encodeURIComponent(species.sci)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GBIF ${res.status}`);
  return compare(species, await res.json());
}
