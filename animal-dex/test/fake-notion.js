// Notion과 GBIF의 응답 모양만 흉내 낸 가짜 서버.
const SP = '11111111-1111-1111-1111-111111111111';
const SI = '22222222-2222-2222-2222-222222222222';
const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const rt = (s) => ({ rich_text: [{ plain_text: s }] });

const animal = (n, name, sci, cls, order, family, genus) => ({
  id: uuid(n), parent: { data_source_id: SP },
  properties: {
    번호: { unique_id: { number: n } }, 이름: { title: [{ plain_text: name }] }, 학명: rt(sci), 계: rt('동물계 Animalia'),
    문: rt(cls.startsWith('곤충') ? '절지동물문 Arthropoda' : '척삭동물문 Chordata'), 강: { select: { name: cls } },
    목: rt(order), 과: rt(family), 속: rt(genus), 설명: rt(`${name} 설명이에요.`), 'GBIF 확인': { checkbox: false },
  },
});
const shot = (n, status, species, extra = {}) => ({
  id: uuid(100 + n), created_time: '2026-05-01T01:00:00Z', parent: { data_source_id: SI },
  properties: {
    번호: { unique_id: { number: n } }, 상태: { select: { name: status } }, 동물: { relation: species.map((id) => ({ id: uuid(id) })) },
    사진: { files: [{ file: { url: '/icon.svg' } }] }, 발견자: rt('엄마'), 장소명: rt('동네 공원'),
    촬영일시: { date: { start: '2026-05-01T10:20:30+09:00' } }, ...extra,
  },
});

export function installFakeNotion() {
  Object.assign(process.env, { NOTION_TOKEN: 'fake', NOTION_SPECIES_DS: SP, NOTION_SIGHTINGS_DS: SI, FAMILY_PASSWORD: 'test' });
  const db = {
    calls: [], uploads: [],
    [SP]: [
      animal(1, '고양이', 'Felis catus', '포유강 Mammalia', '식육목 Carnivora', '고양이과 Felidae', '고양이속 Felis'),
      animal(2, '호랑나비', 'Papilio xuthus', '곤충강 Insecta', '나비목 Lepidoptera', '호랑나비과 Papilionidae', '호랑나비속 Papilio'),
    ],
    [SI]: [
      shot(1, '완료', [1], { 위도: { number: 37.5 }, 경도: { number: 127 } }),
      shot(2, '완료', [2]),
      shot(3, '확인 필요', [], { '확정 단계': { select: { name: '속' } }, 후보: rt('큰부리까마귀 (Corvus macrorhynchos) / 까마귀 (Corvus corone)'), '판단 근거': rt('<b>검은 깃</b>과 굵은 부리') }),
    ],
  };
  const reply = (body, status = 200, headers) => Response.json(body, { status, headers });

  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url);
    if (u.host === 'api.gbif.org') {
      const cat = u.searchParams.get('name') === 'Felis catus';
      return reply(cat ? { matchType: 'EXACT', phylum: 'Chordata', order: 'Carnivora', family: 'Felidae', genus: 'Felis' } : { matchType: 'NONE' });
    }
    if (u.host !== 'api.notion.com') throw new Error(`예상하지 못한 요청: ${url}`);
    const path = u.pathname.slice(3);
    const data = typeof body === 'string' ? JSON.parse(body) : body;
    db.calls.push({ method, path, data });
    if (db.failNext) {
      const status = db.failNext;
      db.failNext = null;
      return reply({}, status, { 'retry-after': '0.01' });
    }

    let m;
    if ((m = /^\/data_sources\/(.+)\/query$/.exec(path))) {
      // 여러 쪽으로 나뉜 응답을 확인하려고 한 번에 2개씩만 준다.
      const start = Number(data.start_cursor ?? 0);
      const all = db[m[1]];
      const more = start + 2 < all.length;
      return reply({ results: all.slice(start, start + 2), has_more: more, next_cursor: more ? String(start + 2) : null });
    }
    if (path === '/file_uploads') return reply({ id: 'upload-1' });
    if (path === '/file_uploads/upload-1/send') {
      db.uploads.push(Buffer.from(await data.get('file').arrayBuffer()));
      return reply({ status: 'uploaded' });
    }
    if (path === '/pages') {
      const page = shot(db[SI].length + 1, '식별 대기', []);
      for (const key of ['발견자', '장소명', '메모']) page.properties[key] = rt(data.properties[key].rich_text[0]?.text.content ?? '');
      page.properties.위도 = data.properties.위도;
      page.properties.경도 = data.properties.경도;
      page.properties.촬영일시 = data.properties.촬영일시;
      db[SI].push(page);
      return reply(page);
    }
    if ((m = /^\/pages\/(.+)$/.exec(path))) {
      const page = [...db[SP], ...db[SI], { id: uuid(999), parent: { data_source_id: 'other' }, properties: {} }].find((p) => p.id === m[1]);
      if (!page) return reply({}, 404);
      if (method === 'PATCH') {
        for (const [key, v] of Object.entries(data.properties)) {
          page.properties[key] = v.rich_text ? rt(v.rich_text[0].text.content) : v;
        }
      }
      return reply(page);
    }
    return reply({}, 404);
  };
  return Object.assign(db, { uuid });
}
