import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = 'dex_session';
const DAYS = 90;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function env(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new HttpError(500, `서버 설정이 빠졌어요: ${name}`);
  return value;
}

const digest = (s) => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

// 비밀번호나 Notion 키를 바꾸면 기존 로그인이 모두 풀린다.
const sign = (expires) =>
  createHmac('sha256', `${env('FAMILY_PASSWORD')}\n${env('NOTION_TOKEN')}`).update(String(expires)).digest('hex');

export const checkPassword = (input) => typeof input === 'string' && same(input, env('FAMILY_PASSWORD'));

export function sessionCookie(now = Date.now()) {
  const expires = now + DAYS * 86400_000;
  return `${COOKIE}=${expires}.${sign(expires)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DAYS * 86400}`;
}

export function requireLogin(request, now = Date.now()) {
  const raw = (request.headers.get('cookie') ?? '')
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const [expires, mac] = (raw ?? '').split('.');
  if (!mac || !(Number(expires) > now) || !same(mac, sign(expires))) {
    throw new HttpError(401, '가족 비밀번호를 입력해 주세요.');
  }
}

export const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** 오류를 한국어 JSON 응답으로 바꾸고, 내부 오류 내용은 로그에만 남긴다. */
export const route = (fn) => async (request) => {
  try {
    return await fn(request);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: '서버에서 문제가 생겼어요. 잠시 후 다시 해 주세요.' }, 500);
  }
};

export async function readJson(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new HttpError(415, '잘못된 요청이에요.');
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new HttpError(400, '잘못된 요청이에요.');
  return body;
}
