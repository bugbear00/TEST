import { env, HttpError } from './auth.js';

const BASE = 'https://api.notion.com/v1';
const VERSION = '2025-09-03';

async function notion(path, { method = 'GET', body, form } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${env('NOTION_TOKEN')}`,
        'Notion-Version': VERSION,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: form ?? (body && JSON.stringify(body)),
    });
    if (res.ok) return res.json();
    if (res.status === 429 && attempt < 3) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 1, 5);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    console.error('Notion', method, path, res.status, await res.text());
    if (res.status === 401) throw new HttpError(502, 'Notion 키가 올바르지 않아요.');
    if (res.status === 404) throw new HttpError(502, 'Notion에서 찾을 수 없어요. 연동이 도감 페이지에 연결됐는지 확인해 주세요.');
    throw new HttpError(502, 'Notion에 연결하지 못했어요. 잠시 후 다시 해 주세요.');
  }
}

async function queryAll(dataSource) {
  const rows = [];
  let cursor;
  do {
    const page = await notion(`/data_sources/${dataSource}/query`, {
      method: 'POST',
      body: { page_size: 100, ...(cursor && { start_cursor: cursor }) },
    });
    rows.push(...page.results);
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor);
  return rows;
}

const text = (p) => (p?.rich_text ?? p?.title ?? []).map((t) => t.plain_text).join('');
const richText = (s) => ({ rich_text: s ? [{ text: { content: s.slice(0, 2000) } }] : [] });

/** "고양이 (Felis catus) / 삵 (Prionailurus bengalensis)" → [{name, sci}] */
export const parseCandidates = (s) =>
  s.split(' / ').map((c) => c.trim()).filter(Boolean).map((c) => {
    const m = c.match(/^(.+?)\s*\(([^()]+)\)$/);
    return m ? { name: m[1], sci: m[2] } : { name: c, sci: '' };
  });

export function toSpecies({ id, properties: p }) {
  return {
    id,
    no: p['번호']?.number ?? p['번호']?.unique_id?.number ?? null,
    name: text(p['이름']),
    sci: text(p['학명']),
    kingdom: text(p['계']),
    phylum: text(p['문']),
    class: p['강']?.select?.name ?? '',
    order: text(p['목']),
    family: text(p['과']),
    genus: text(p['속']),
    about: text(p['설명']),
    verified: p['GBIF 확인']?.checkbox ?? false,
  };
}

export function toSighting({ id, created_time, properties: p }) {
  const file = p['사진']?.files?.[0];
  return {
    id,
    no: p['번호']?.unique_id?.number ?? null,
    status: p['상태']?.select?.name ?? '식별 대기',
    photo: file?.file?.url ?? file?.external?.url ?? null,
    species: (p['동물']?.relation ?? []).map((r) => r.id),
    finder: text(p['발견자']),
    takenAt: p['촬영일시']?.date?.start ?? null,
    createdAt: created_time,
    place: text(p['장소명']),
    lat: p['위도']?.number ?? null,
    lng: p['경도']?.number ?? null,
    rank: p['확정 단계']?.select?.name ?? '',
    confidence: p['확신도']?.select?.name ?? '',
    candidates: parseCandidates(text(p['후보'])),
    reason: text(p['판단 근거']),
    choice: text(p['사용자 선택']),
    breed: text(p['품종']),
    memo: text(p['메모']),
  };
}

export async function loadAll() {
  const [species, sightings] = await Promise.all([
    queryAll(env('NOTION_SPECIES_DS')),
    queryAll(env('NOTION_SIGHTINGS_DS')),
  ]);
  return {
    species: species.map(toSpecies).sort((a, b) => a.no - b.no),
    sightings: sightings.map(toSighting).sort((a, b) => b.no - a.no),
  };
}

export async function createSighting({ image, finder, takenAt, place, lat, lng, locationSource, memo }) {
  const filename = 'photo.jpg';
  const upload = await notion('/file_uploads', { method: 'POST', body: { filename, content_type: 'image/jpeg' } });
  const form = new FormData();
  form.append('file', new Blob([image], { type: 'image/jpeg' }), filename);
  await notion(`/file_uploads/${upload.id}/send`, { method: 'POST', form });

  const hasGps = lat !== null;
  const page = await notion('/pages', {
    method: 'POST',
    body: {
      parent: { type: 'data_source_id', data_source_id: env('NOTION_SIGHTINGS_DS') },
      properties: {
        제목: { title: [{ text: { content: [place, (takenAt ?? '').slice(0, 10)].filter(Boolean).join(' ') || '새 사진' } }] },
        상태: { select: { name: '식별 대기' } },
        사진: { files: [{ type: 'file_upload', file_upload: { id: upload.id }, name: filename }] },
        발견자: richText(finder),
        장소명: richText(place),
        메모: richText(memo),
        ...(takenAt && { 촬영일시: { date: { start: takenAt } } }),
        ...(hasGps && { 위도: { number: lat }, 경도: { number: lng } }),
        ...(locationSource && { '위치 출처': { select: { name: locationSource } } }),
      },
    },
  });
  return toSighting(page);
}

const sameId = (a, b) => a?.replaceAll('-', '') === b?.replaceAll('-', '');

/** 연동이 볼 수 있는 다른 Notion 페이지를 건드리지 않도록 소속을 확인한다. */
async function pageIn(id, dataSource) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{32,36}$/i.test(id)) throw new HttpError(400, '잘못된 번호예요.');
  const page = await notion(`/pages/${id}`);
  if (!sameId(page.parent?.data_source_id, dataSource)) throw new HttpError(404, '기록을 찾을 수 없어요.');
  return page;
}

export async function chooseAnimal(id, choice) {
  await pageIn(id, env('NOTION_SIGHTINGS_DS'));
  const page = await notion(`/pages/${id}`, {
    method: 'PATCH',
    body: { properties: { '사용자 선택': richText(choice), 상태: { select: { name: '사용자 선택' } } } },
  });
  return toSighting(page);
}

export const getSpecies = async (id) => toSpecies(await pageIn(id, env('NOTION_SPECIES_DS')));

export const markVerified = (id) =>
  notion(`/pages/${id}`, { method: 'PATCH', body: { properties: { 'GBIF 확인': { checkbox: true } } } });
