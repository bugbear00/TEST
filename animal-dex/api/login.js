import { checkPassword, HttpError, json, readJson, route, sessionCookie } from '../lib/auth.js';

export const POST = route(async (request) => {
  const { password } = await readJson(request);
  if (!checkPassword(password)) {
    await new Promise((r) => setTimeout(r, 1000));
    throw new HttpError(401, '비밀번호가 달라요.');
  }
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie() });
});
