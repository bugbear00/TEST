import { json, readJson, requireLogin, route } from '../lib/auth.js';
import { verify } from '../lib/gbif.js';
import { getSpecies, markVerified } from '../lib/notion.js';

export const POST = route(async (request) => {
  requireLogin(request);
  const { id } = await readJson(request);
  const result = await verify(await getSpecies(id));
  if (result.ok) await markVerified(id);
  return json(result);
});
