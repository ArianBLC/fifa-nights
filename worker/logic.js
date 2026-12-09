// Pure state logic for the live-results API (no Cloudflare APIs here, so it is unit-testable).
// Rules come from src/lib/phases.js, the same code the site uses, so the backend can never accept
// a result the site would reject.
import { buildPhased } from '../src/lib/phases.js';
import { GROUPS, MONTHS, toSections } from '../src/lib/live.js';

export { GROUPS };
const MAX_LOG = 10;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const emptyState = () => ({ tournament: null, groups: null, matches: [], log: [], updated: null });

/** Throws a 400 if the matches break any rule (unknown player, duplicate, phase not ready ...). */
function check(state) {
  const { errors } = buildPhased(toSections(state));
  if (errors.length) throw new HttpError(400, errors[0]);
}

const isScore = (n) => Number.isInteger(n) && n >= 0 && n <= 99;
const pair = (a, b) => [a, b].sort().join('|');
const text = (m) => `${m.home} ${m.hg}-${m.ag} ${m.away}`;

/** next = the state after the change; prev.matches is saved so the change can be undone. */
function commit(prev, next, message, now) {
  const log = [{ ts: now, text: message, before: prev.matches }, ...prev.log].slice(0, MAX_LOG);
  return { ...next, log, updated: now };
}

/** Start (or restart) a tournament: number, year, month and the two Phase 1 groups. */
export function startTournament(input, now = Date.now()) {
  const { number, year, month, groups } = input || {};
  if (!Number.isInteger(number) || number < 1) throw new HttpError(400, 'number must be a positive integer');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'year must look like 2026');
  const mi = typeof month === 'string' ? MONTHS.indexOf(month.trim().toLowerCase()) : -1;
  if (mi < 0) throw new HttpError(400, 'month must be a month name, e.g. "December"');
  if (!groups || !GROUPS.every((g) => Array.isArray(groups[g]) && groups[g].length === 4 && groups[g].every((p) => typeof p === 'string' && /^\S+$/.test(p))))
    throw new HttpError(400, 'groups needs A and B, each with exactly 4 single-word names');
  const state = {
    tournament: { number, year, month: MONTHS[mi][0].toUpperCase() + MONTHS[mi].slice(1) },
    groups: { A: [...groups.A], B: [...groups.B] },
    matches: [], log: [], updated: now,
  };
  check(state); // duplicate names across groups etc.
  return state;
}

/** Change number / month / year / groups. Only while no result has been entered. */
export function updateTournament(state, input, now = Date.now()) {
  if (!state.tournament) throw new HttpError(409, 'No tournament yet. Create one first.');
  if (state.matches.length) throw new HttpError(409, 'Groups are locked once a result is entered. Remove the results first.');
  return startTournament({ ...state.tournament, groups: state.groups, ...input }, now);
}

/** The date of the next night: an ISO date string, or empty to clear it. */
export function nextNightValue(input) {
  const { date, note } = input || {};
  if (date === null || date === '' || date === undefined) return { date: null, note: '' };
  if (typeof date !== 'string' || Number.isNaN(new Date(date).getTime())) throw new HttpError(400, 'date must be a valid date and time');
  if (note != null && (typeof note !== 'string' || note.length > 200)) throw new HttpError(400, 'note must be text, at most 200 characters');
  return { date: new Date(date).toISOString(), note: (note || '').trim() };
}

/** Add a result, or replace the existing one for the same pair in the same group. */
export function addResult(state, input, now = Date.now(), newId = () => Math.random().toString(36).slice(2, 10)) {
  if (!state.tournament) throw new HttpError(409, 'No live tournament. Start one first.');
  const { phase, group, home, away, hg, ag } = input || {};
  if (![1, 2, 3].includes(phase)) throw new HttpError(400, 'phase must be 1, 2 or 3');
  if (!GROUPS.includes(group)) throw new HttpError(400, 'group must be A or B');
  if (typeof home !== 'string' || typeof away !== 'string' || !home || !away) throw new HttpError(400, 'home and away are required');
  if (home === away) throw new HttpError(400, 'A player cannot play themselves');
  if (!isScore(hg) || !isScore(ag)) throw new HttpError(400, 'scores must be whole numbers 0-99');
  const same = (m) => m.phase === phase && m.group === group && pair(m.home, m.away) === pair(home, away);
  const prev = state.matches.find(same);
  const match = { id: prev ? prev.id : newId(), phase, group, home, away, hg, ag };
  const next = { ...state, matches: [...state.matches.filter((m) => !same(m)), match] };
  check(next);
  return commit(state, next, `${prev ? 'Edited' : 'Added'} P${phase}${group}: ${text(match)}`, now);
}

export function removeResult(state, id, now = Date.now()) {
  const m = state.matches.find((x) => x.id === id);
  if (!m) throw new HttpError(404, 'No such result');
  const next = { ...state, matches: state.matches.filter((x) => x.id !== id) };
  check(next); // e.g. removing a Phase 1 result that Phase 2 results depend on
  return commit(state, next, `Removed P${m.phase}${m.group}: ${text(m)}`, now);
}

/** Restore the matches as they were before the last change. */
export function undo(state, now = Date.now()) {
  if (!state.log.length) throw new HttpError(409, 'Nothing to undo');
  const [last, ...rest] = state.log;
  return { ...state, matches: last.before, log: rest, updated: now };
}

/** What anyone may read: the data, without the undo snapshots. */
export function publicView(state) {
  const { log, ...rest } = state;
  return rest;
}

/** What the admin sees: the public data plus a readable change list. */
export function adminView(state) {
  return { ...publicView(state), log: state.log.map(({ ts, text }) => ({ ts, text })) };
}
