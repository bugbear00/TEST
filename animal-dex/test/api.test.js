import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as data from '../api/data.js';
import * as login from '../api/login.js';
import * as sightings from '../api/sightings.js';
import * as verify from '../api/verify.js';
import { requireLogin, sessionCookie } from '../lib/auth.js';
import { compare } from '../lib/gbif.js';
import { parseCandidates } from '../lib/notion.js';
import { exifDate } from '../public/photo.js';
import { installFakeNotion } from './fake-notion.js';

let db;
beforeEach(() => { db = installFakeNotion(); });
console.error = () => {};

const req = (method, body, cookie = sessionCookie().split(';')[0]) => new Request('http://x/api', {
  method, headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: body && JSON.stringify(body),
});
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

test('로그인: 맞는 비밀번호만 통과', async () => {
  assert.equal((await login.POST(req('POST', { password: 'nope' }, null))).status, 401);
  const ok = await login.POST(req('POST', { password: 'test' }, null));
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
});

test('로그인 없이는 모든 API가 막히고 Notion도 부르지 않는다', async () => {
  for (const r of [data.GET(req('GET', null, null)), sightings.POST(req('POST', {}, null)), sightings.PATCH(req('PATCH', {}, null)), verify.POST(req('POST', {}, null))]) {
    assert.equal((await r).status, 401);
  }
  assert.equal(db.calls.length, 0);
});

test('위조·만료된 쿠키는 거부', () => {
  const [name, value] = sessionCookie().split(';')[0].split('=');
  const [exp, mac] = value.split('.');
  const check = (v, now) => requireLogin(req('GET', null, `${name}=${v}`), now);
  assert.doesNotThrow(() => check(value));
  assert.throws(() => check(`${Number(exp) + 1}.${mac}`));
  assert.throws(() => check(value, Number(exp) + 1));
});

test('목록: 여러 쪽을 모두 읽고 번호로 정렬', async () => {
  const body = await (await data.GET(req('GET'))).json();
  assert.deepEqual(body.species.map((s) => s.no), [1, 2]);
  assert.deepEqual(body.sightings.map((s) => s.no), [3, 2, 1]);
  assert.equal(body.sightings[0].candidates[1].sci, 'Corvus corone');
});

test('등록: 사진과 위치를 저장하고 식별 대기로 둔다', async () => {
  const res = await sightings.POST(req('POST', { image: JPEG, finder: '아빠', place: '공원', lat: 37.5, lng: 127.1, locationSource: '사진 GPS', takenAt: '2026-05-01T10:00:00+09:00' }));
  assert.equal(res.status, 201);
  assert.deepEqual(db.uploads[0], Buffer.from(JPEG, 'base64'));
  const p = db.calls.at(-1).data.properties;
  assert.equal(p.상태.select.name, '식별 대기');
  assert.equal(p.위도.number, 37.5);
  assert.equal(p['위치 출처'].select.name, '사진 GPS');
});

test('등록: JPEG가 아니면 거부, 반쪽 좌표는 버린다', async () => {
  assert.equal((await sightings.POST(req('POST', { image: 'aGVsbG8=' }))).status, 400);
  await sightings.POST(req('POST', { image: JPEG, lat: 37.5, lng: 999 }));
  assert.equal('위도' in db.calls.at(-1).data.properties, false);
});

test('선택: 기록은 바꾸고, 다른 Notion 페이지는 거부', async () => {
  const ok = await (await sightings.PATCH(req('PATCH', { id: db.uuid(103), choice: '까마귀' }))).json();
  assert.equal(ok.status, '사용자 선택');
  assert.equal(ok.choice, '까마귀');
  assert.equal((await sightings.PATCH(req('PATCH', { id: db.uuid(999), choice: 'x' }))).status, 404);
  assert.equal((await sightings.PATCH(req('PATCH', { id: '../users', choice: 'x' }))).status, 400);
});

test('Notion이 바쁘면(429) 다시 시도하고, 다른 오류는 502', async () => {
  db.failNext = 429;
  assert.equal((await data.GET(req('GET'))).status, 200);
  db.failNext = 500;
  assert.equal((await data.GET(req('GET'))).status, 502);
});

test('GBIF: 일치할 때만 확인 표시', async () => {
  assert.equal((await (await verify.POST(req('POST', { id: db.uuid(1) }))).json()).ok, true);
  assert.equal(db.calls.at(-1).data.properties['GBIF 확인'].checkbox, true);
  assert.equal((await (await verify.POST(req('POST', { id: db.uuid(2) }))).json()).ok, false);
  const r = compare({ genus: '까치속 Pica', family: '까마귀과 Corvidae' }, { matchType: 'EXACT', genus: 'Pica', family: 'Other' });
  assert.deepEqual(r.notes, ['과: GBIF는 Other']);
});

test('후보와 촬영일 해석', () => {
  assert.deepEqual(parseCandidates('삵 (Prionailurus bengalensis) / 고양이'), [{ name: '삵', sci: 'Prionailurus bengalensis' }, { name: '고양이', sci: '' }]);
  assert.deepEqual(parseCandidates(''), []);
  assert.equal(exifDate('2026:05:01 10:20:30', '+09:00'), '2026-05-01T10:20:30+09:00');
  assert.equal(exifDate('0000:00:00 00:00:00'), null);
  assert.equal(exifDate(undefined), null);
});
