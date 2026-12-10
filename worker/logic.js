// Pure state logic for the live-results API (no Cloudflare APIs here, so it is unit-testable).
// Rules come from src/lib (phases.js, league.js), the same code the site uses, so the backend can never
// accept a result the site would reject.
//
// Two tournament types:
//   phases     { tournament: {number, year, month, type:'phases', phases: 3}, groups: {A:[4], B:[4]}, matches: [{id, phase, group, home, away, hg, ag}] }
//   roundrobin { tournament: {number, year, month, type:'roundrobin', legs: 2}, players: [..], matches: [{id, home, away, hg, ag}] }
// A stored state without "type" is a phases tournament (how it was before types existed).
import { buildPhased, DEFAULT_PHASES, MAX_PHASES } from '../src/lib/phases.js';
import { GROUPS, MONTHS, TYPES, toSections, typeOf, phaseCountOf, legsOf } from '../src/lib/live.js';
import { leagueExpected, sameFixture } from '../src/lib/league.js';
import { parseSettingsInput } from '../src/lib/schedule.js';

export { GROUPS };
const MAX_LOG = 10;
const MIN_PLAYERS = 3, MAX_PLAYERS = 12;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const emptyState = () => ({ tournament: null, groups: null, players: null, matches: [], log: [], updated: null });

const oneWord = (p) => typeof p === 'string' && /^\S+$/.test(p);

/** Throws a 400 if the matches break any rule (unknown player, duplicate, phase not ready ...). */
function check(state) {
  if (typeOf(state) === 'roundrobin') {
    const same = sameFixture(legsOf(state));
    const seen = [];
    for (const m of state.matches) {
      const stranger = [m.home, m.away].find((p) => !state.players.includes(p));
      if (stranger) throw new HttpError(400, `${stranger} is not in this tournament`);
      if (m.home === m.away) throw new HttpError(400, 'A player cannot play themselves');
      if (seen.some((o) => same(o, m.home, m.away))) throw new HttpError(400, `${m.home} vs ${m.away} was entered twice`);
      seen.push(m);
    }
    return;
  }
  const { errors } = buildPhased(toSections(state), { phases: phaseCountOf(state) });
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

/**
 * Start (or restart) a tournament: number, year, month and its type.
 *   phases:     groups {A:[4], B:[4]} and phases (1-5, default 3)
 *   roundrobin: players (3-12) and legs (1 = once, 2 = home and away, default 2)
 */
export function startTournament(input, now = Date.now()) {
  const { number, year, month } = input || {};
  const type = input?.type ?? 'phases';
  if (!TYPES.includes(type)) throw new HttpError(400, 'type must be "phases" or "roundrobin"');
  if (!Number.isInteger(number) || number < 1) throw new HttpError(400, 'number must be a positive integer');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'year must look like 2026');
  const mi = typeof month === 'string' ? MONTHS.indexOf(month.trim().toLowerCase()) : -1;
  if (mi < 0) throw new HttpError(400, 'month must be a month name, e.g. "December"');
  const tournament = { number, year, month: MONTHS[mi][0].toUpperCase() + MONTHS[mi].slice(1), type };
  let groups = null, players = null;

  if (type === 'phases') {
    const g = input.groups;
    if (!g || !GROUPS.every((k) => Array.isArray(g[k]) && g[k].length === 4 && g[k].every(oneWord)))
      throw new HttpError(400, 'groups needs A and B, each with exactly 4 single-word names');
    const phases = input.phases ?? DEFAULT_PHASES;
    if (!Number.isInteger(phases) || phases < 1 || phases > MAX_PHASES) throw new HttpError(400, `phases must be a whole number from 1 to ${MAX_PHASES}`);
    tournament.phases = phases;
    groups = { A: [...g.A], B: [...g.B] };
  } else {
    const list = input.players;
    if (!Array.isArray(list) || list.length < MIN_PLAYERS || list.length > MAX_PLAYERS || !list.every(oneWord))
      throw new HttpError(400, `players needs ${MIN_PLAYERS} to ${MAX_PLAYERS} single-word names`);
    if (new Set(list).size !== list.length) throw new HttpError(400, 'A player is listed twice');
    const legs = input.legs ?? 2;
    if (![1, 2].includes(legs)) throw new HttpError(400, 'legs must be 1 (once) or 2 (home and away)');
    tournament.legs = legs;
    players = [...list];
  }

  const state = { tournament, groups, players, matches: [], log: [], updated: now };
  check(state); // duplicate names across groups etc.
  return state;
}

/** Change type / number / month / year / groups / players. Only while no result has been entered. */
export function updateTournament(state, input, now = Date.now()) {
  if (!state.tournament) throw new HttpError(409, 'No tournament yet. Create one first.');
  if (state.matches.length) throw new HttpError(409, 'The setup is locked once a result is entered. Remove the results first.');
  return startTournament({ ...state.tournament, groups: state.groups, players: state.players, ...input }, now);
}

/** The date of the next night: an ISO date string, or empty to clear it. */
export function nextNightValue(input) {
  const { date, note } = input || {};
  if (date === null || date === '' || date === undefined) return { date: null, note: '' };
  if (typeof date !== 'string' || Number.isNaN(new Date(date).getTime())) throw new HttpError(400, 'date must be a valid date and time');
  if (note != null && (typeof note !== 'string' || note.length > 200)) throw new HttpError(400, 'note must be text, at most 200 characters');
  return { date: new Date(date).toISOString(), note: (note || '').trim() };
}

/** Add a result, or replace the existing one for the same fixture. */
export function addResult(state, input, now = Date.now(), newId = () => Math.random().toString(36).slice(2, 10)) {
  if (!state.tournament) throw new HttpError(409, 'No live tournament. Start one first.');
  const { phase, group, home, away, hg, ag } = input || {};
  if (typeof home !== 'string' || typeof away !== 'string' || !home || !away) throw new HttpError(400, 'home and away are required');
  if (home === away) throw new HttpError(400, 'A player cannot play themselves');
  if (!isScore(hg) || !isScore(ag)) throw new HttpError(400, 'scores must be whole numbers 0-99');

  if (typeOf(state) === 'roundrobin') {
    const same = sameFixture(legsOf(state));
    const prev = state.matches.find((m) => same(m, home, away));
    const match = { id: prev ? prev.id : newId(), home, away, hg, ag };
    const next = { ...state, matches: [...state.matches.filter((m) => m !== prev), match] };
    check(next);
    return commit(state, next, `${prev ? 'Edited' : 'Added'}: ${text(match)}`, now);
  }

  const count = phaseCountOf(state);
  if (!Number.isInteger(phase) || phase < 1 || phase > count) throw new HttpError(400, `phase must be 1 to ${count}`);
  if (!GROUPS.includes(group)) throw new HttpError(400, 'group must be A or B');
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
  const where = typeOf(state) === 'roundrobin' ? '' : ` P${m.phase}${m.group}`;
  return commit(state, next, `Removed${where}: ${text(m)}`, now);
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

/**
 * The timetable (start, game, changeover, break, stations, always, pairing) from the admin form.
 * Returns the validated settings, or null to clear them. Same rules as the Excel rows.
 */
export function settingsValue(input, state) {
  if (input === null || input === undefined || input.clear === true) return null;
  const { settings, errors } = parseSettingsInput(input);
  if (errors.length) throw new HttpError(400, errors[0]);
  if (settings) {
    const players = state?.groups ? [...state.groups.A, ...state.groups.B] : state?.players;
    if (players) for (const p of Object.keys(settings.pins)) if (!players.includes(p)) throw new HttpError(400, `${p} is not in this tournament`);
  }
  return settings;
}

/**
 * Finish the tournament: only when every match is played. Returns the archive entry (kept, so nothing is lost)
 * and the empty state that replaces it, so the next tournament can be created.
 */
export function finishTournament(state, settings, now = Date.now()) {
  if (!state.tournament) throw new HttpError(409, 'No live tournament to finish.');
  let played = state.matches.length, expected, done;
  if (typeOf(state) === 'roundrobin') {
    expected = leagueExpected(state.players.length, legsOf(state));
    done = played >= expected;
  } else {
    const built = buildPhased(toSections(state), { phases: phaseCountOf(state) });
    expected = built.expected;
    done = built.status === 'done';
  }
  if (!done) throw new HttpError(409, `Not finished yet: ${played}/${expected} matches played.`);
  const archive = {
    tournament: state.tournament, groups: state.groups, players: state.players ?? null,
    matches: state.matches, settings: settings || null, finishedAt: now,
  };
  return { archive, next: { ...emptyState(), updated: now } };
}

/** Add (or replace, same number) a finished tournament in the archive list, kept sorted by number. */
export function addToArchive(list, entry) {
  return [...list.filter((a) => a.tournament.number !== entry.tournament.number), entry].sort((a, b) => a.tournament.number - b.tournament.number);
}
