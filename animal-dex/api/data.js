import { json, requireLogin, route } from '../lib/auth.js';
import { loadAll } from '../lib/notion.js';

export const GET = route(async (request) => {
  requireLogin(request);
  return json(await loadAll());
});
