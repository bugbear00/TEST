import { HttpError, json, readJson, requireLogin, route } from '../lib/auth.js';
import { chooseAnimal, createSighting } from '../lib/notion.js';

const SOURCES = ['사진 GPS', '현재 위치', '직접 입력'];
const MAX_IMAGE = 3 * 1024 * 1024; // base64로 커져도 Vercel 요청 한도(4.5MB) 안쪽

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const coord = (v, limit) => (typeof v === 'number' && Math.abs(v) <= limit ? v : null);

export const POST = route(async (request) => {
  requireLogin(request);
  const body = await readJson(request);

  const image = Buffer.from(typeof body.image === 'string' ? body.image : '', 'base64');
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8) throw new HttpError(400, '사진을 읽을 수 없어요.');
  if (image.length > MAX_IMAGE) throw new HttpError(413, '사진이 너무 커요.');

  const takenAt = str(body.takenAt, 40);
  let [lat, lng] = [coord(body.lat, 90), coord(body.lng, 180)];
  if (lat === null || lng === null) lat = lng = null;

  const sighting = await createSighting({
    image,
    lat,
    lng,
    takenAt: takenAt && !Number.isNaN(Date.parse(takenAt)) ? takenAt : null,
    finder: str(body.finder, 30),
    place: str(body.place, 100),
    memo: str(body.memo, 500),
    locationSource: SOURCES.includes(body.locationSource) ? body.locationSource : null,
  });
  return json(sighting, 201);
});

export const PATCH = route(async (request) => {
  requireLogin(request);
  const { id, choice } = await readJson(request);
  const picked = str(choice, 100);
  if (!picked) throw new HttpError(400, '동물 이름을 적어 주세요.');
  return json(await chooseAnimal(id, picked));
});
