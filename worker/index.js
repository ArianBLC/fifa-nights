// Cloudflare Worker: live results for the phased tournament. Storage: one KV key.
//   GET    /api/live             public   current state
//   GET    /api/admin            PIN      state + change list
//   POST   /api/tournament       PIN      create a tournament {number, year, month, groups:{A:[4],B:[4]}}
//                                         (replaces a live one that has results only with "reset": true)
//   PUT    /api/tournament       PIN      edit number / year / month / groups (only before the first result)
//   POST   /api/next-night       PIN      {date: ISO string | null, note}
//   POST   /api/settings         PIN      the timetable {start, game, changeover, break, stations[], always{}} (null = clear)
//   POST   /api/finish           PIN      archive a tournament with all matches played and free the live slot
//   POST   /api/results          PIN      add / edit {phase, group, home, away, hg, ag}
//   DELETE /api/results/:id      PIN      remove one result
//   POST   /api/undo             PIN      undo the last change
// The PIN is the secret ADMIN_PIN. Wrong PINs are rate limited per IP.
import {
  HttpError, emptyState, startTournament, updateTournament, nextNightValue, addResult, removeResult, undo, publicView, adminView,
  settingsValue, finishTournament, addToArchive,
} from './logic.js';

const KEY = 'state', NEXT_KEY = 'next', SETTINGS_KEY = 'settings', ARCHIVE_KEY = 'archive';
const MAX_FAILS = 10, FAIL_WINDOW_S = 900;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Pin',
  'Access-Control-Max-Age': '86400',
};
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...extra } });

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
async function pinMatches(given, secret) {
  const [a, b] = await Promise.all([digest(given), digest(secret)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function requirePin(request, env) {
  if (!env.ADMIN_PIN) throw new HttpError(500, 'ADMIN_PIN secret is not set on the worker');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const failKey = `fail:${ip}`;
  const fails = Number(await env.RESULTS.get(failKey)) || 0;
  if (fails >= MAX_FAILS) throw new HttpError(429, 'Too many wrong PINs. Try again in 15 minutes.');
  const given = request.headers.get('X-Admin-Pin') || '';
  if (!(await pinMatches(given, env.ADMIN_PIN))) {
    await env.RESULTS.put(failKey, String(fails + 1), { expirationTtl: FAIL_WINDOW_S });
    throw new HttpError(401, 'Wrong PIN');
  }
  if (fails) await env.RESULTS.delete(failKey);
}

const load = async (env) => (await env.RESULTS.get(KEY, 'json')) || emptyState();
const save = (env, state) => env.RESULTS.put(KEY, JSON.stringify(state));
const nextNight = async (env) => (await env.RESULTS.get(NEXT_KEY, 'json')) || null;
const settingsOf = async (env) => (await env.RESULTS.get(SETTINGS_KEY, 'json')) || null;
const archiveOf = async (env) => (await env.RESULTS.get(ARCHIVE_KEY, 'json')) || [];
// settings and archived tournaments are public too: the site needs them to draw the timetable and the history
const view = async (env, state, admin) => ({
  ...(admin ? adminView(state) : publicView(state)),
  nextNight: await nextNight(env), settings: await settingsOf(env), archived: await archiveOf(env),
});

async function readBody(request) {
  try { return await request.json(); } catch { throw new HttpError(400, 'Body must be JSON'); }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const { pathname } = new URL(request.url);
    const route = `${request.method} ${pathname.replace(/\/+$/, '')}`;
    try {
      if (route === 'GET /api/live') return json(await view(env, await load(env), false));

      // everything below needs the PIN
      let result;
      if (route === 'GET /api/admin') { await requirePin(request, env); return json(await view(env, await load(env), true)); }
      if (route === 'POST /api/tournament') {
        await requirePin(request, env);
        const body = await readBody(request);
        const current = await load(env);
        if (current.matches.length && body.reset !== true) throw new HttpError(409, 'A live tournament with results exists. Pass "reset": true to replace it.');
        result = startTournament(body);
      } else if (route === 'PUT /api/tournament') {
        await requirePin(request, env);
        result = updateTournament(await load(env), await readBody(request));
      } else if (route === 'POST /api/next-night') {
        await requirePin(request, env);
        await env.RESULTS.put(NEXT_KEY, JSON.stringify(nextNightValue(await readBody(request))));
        return json(await view(env, await load(env), true));
      } else if (route === 'POST /api/settings') {
        await requirePin(request, env);
        const value = settingsValue(await readBody(request), await load(env));
        if (value) await env.RESULTS.put(SETTINGS_KEY, JSON.stringify(value)); else await env.RESULTS.delete(SETTINGS_KEY);
        return json(await view(env, await load(env), true));
      } else if (route === 'POST /api/finish') {
        await requirePin(request, env);
        const { archive, next } = finishTournament(await load(env), await settingsOf(env));
        await env.RESULTS.put(ARCHIVE_KEY, JSON.stringify(addToArchive(await archiveOf(env), archive))); // keep first, then free the slot
        result = next;
      } else if (route === 'POST /api/results') {
        await requirePin(request, env);
        result = addResult(await load(env), await readBody(request));
      } else if (route === 'POST /api/undo') {
        await requirePin(request, env);
        result = undo(await load(env));
      } else if (request.method === 'DELETE' && /^\/api\/results\/[\w-]+$/.test(pathname)) {
        await requirePin(request, env);
        result = removeResult(await load(env), pathname.split('/').pop());
      } else {
        return json({ error: 'Not found' }, 404);
      }
      await save(env, result);
      return json(await view(env, result, true));
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Server error' }, 500);
    }
  },
};
