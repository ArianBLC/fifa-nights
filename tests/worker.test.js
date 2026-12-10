import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, startTournament, updateTournament, nextNightValue, addResult, removeResult, undo, publicView, adminView, HttpError } from '../worker/logic.js';

const groups = { A: ['Amir', 'Arian', 'Ozan', 'Salman'], B: ['Ito', 'Mehdi', 'Mehran', 'Murat'] };
const start = () => startTournament({ number: 4, year: 2026, month: 'December', groups }, 1);
const add = (s, o, id) => addResult(s, { phase: 1, group: 'A', hg: 1, ag: 0, ...o }, 2, () => id);
const fails = (fn, status, re) => assert.throws(fn, (e) => e instanceof HttpError && e.status === status && re.test(e.message));

test('start: needs a valid number, month and two groups of 4', () => {
  const s = start();
  assert.deepEqual(s.matches, []);
  assert.equal(s.tournament.month, 'December');
  fails(() => startTournament({ number: 4, year: 2026, month: 'December', groups: { A: ['a'], B: [] } }, 1), 400, /exactly 4/);
  fails(() => startTournament({ number: 0, year: 2026, month: 'x', groups }), 400, /number/);
  fails(() => startTournament({ number: 4, year: 2026, month: 'December', groups: { A: groups.A, B: ['Amir', 'Ito', 'Mehdi', 'Murat'] } }), 400, /twice/);
});

test('add result, then the same pair again edits it', () => {
  let s = add(start(), { home: 'Amir', away: 'Arian' }, 'r1');
  assert.equal(s.matches.length, 1);
  s = add(s, { home: 'Arian', away: 'Amir', hg: 3, ag: 3 }, 'r2'); // reversed order = same fixture
  assert.equal(s.matches.length, 1);
  assert.equal(s.matches[0].id, 'r1');
  assert.equal(s.matches[0].hg, 3);
  assert.match(s.log[0].text, /Edited/);
});

test('rejects bad input', () => {
  const s = start();
  fails(() => add(s, { home: 'Amir', away: 'Amir' }), 400, /themselves/);
  fails(() => add(s, { home: 'Amir', away: 'Ito' }), 400, /not in this/); // Ito is in group B
  fails(() => add(s, { home: 'Amir', away: 'Arian', hg: -1 }), 400, /scores/);
  fails(() => add(s, { home: 'Amir', away: 'Arian', hg: 1.5 }), 400, /scores/);
  fails(() => add(s, { home: 'Amir', away: 'Arian', phase: 4 }), 400, /phase/);
  fails(() => add(s, { home: 'Amir', away: 'Arian', group: 'C' }), 400, /group/);
  fails(() => add(s, { home: 'Amir', away: 'Arian', phase: 2 }), 400, /before its players are decided|finish the previous/);
  fails(() => addResult(emptyState(), { phase: 1, group: 'A', home: 'a', away: 'b', hg: 0, ag: 0 }), 409, /No live/);
});

test('remove, undo and change list', () => {
  let s = add(start(), { home: 'Amir', away: 'Arian' }, 'r1');
  s = add(s, { home: 'Amir', away: 'Ozan' }, 'r2');
  s = removeResult(s, 'r1', 5);
  assert.deepEqual(s.matches.map((m) => m.id), ['r2']);
  fails(() => removeResult(s, 'nope'), 404, /No such/);
  s = undo(s);
  assert.equal(s.matches.length, 2);
  s = undo(undo(s));
  assert.equal(s.matches.length, 0);
  fails(() => undo(s), 409, /Nothing to undo/);
});

test('cannot remove a Phase 1 result once Phase 2 depends on it', () => {
  let s = start(), n = 0;
  for (const g of ['A', 'B'])
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++)
      s = addResult(s, { phase: 1, group: g, home: groups[g][i], away: groups[g][j], hg: 1, ag: 0 }, 2, () => `m${n++}`);
  assert.equal(s.matches.length, 12);
  s = addResult(s, { phase: 2, group: 'A', home: 'Amir', away: 'Ito', hg: 2, ag: 1 }, 3, () => 'p2');
  fails(() => removeResult(s, 'm0'), 400, /./);
  assert.equal(removeResult(s, 'p2').matches.length, 12); // removing the later result is fine
});

test('views: public hides undo snapshots, admin shows readable log', () => {
  const s = add(start(), { home: 'Amir', away: 'Arian' }, 'r1');
  assert.equal('log' in publicView(s), false);
  assert.deepEqual(Object.keys(adminView(s).log[0]).sort(), ['text', 'ts']);
});

test('month must be a real month name and is normalised', () => {
  fails(() => startTournament({ number: 4, year: 2026, month: 'Smarch', groups }), 400, /month/);
  assert.equal(startTournament({ number: 4, year: 2026, month: ' march ', groups }).tournament.month, 'March');
});

test('groups can be edited only before the first result', () => {
  const s = start();
  const g2 = { A: ['Amir', 'Ito', 'Ozan', 'Salman'], B: ['Arian', 'Mehdi', 'Mehran', 'Murat'] };
  const e = updateTournament(s, { groups: g2 }, 9);
  assert.deepEqual(e.groups, g2);
  assert.equal(e.tournament.number, 4);
  assert.equal(updateTournament(s, { month: 'January', year: 2027 }).tournament.month, 'January');
  fails(() => updateTournament(s, { groups: { A: ['a'], B: [] } }), 400, /exactly 4/);
  fails(() => updateTournament(emptyState(), { groups: g2 }), 409, /No tournament/);
  const played = add(s, { home: 'Amir', away: 'Arian' }, 'r1');
  fails(() => updateTournament(played, { groups: g2 }), 409, /locked/);
  // after removing the result it is editable again, and the new groups give new fixtures
  const e2 = updateTournament(removeResult(played, 'r1'), { groups: g2 });
  assert.equal(e2.groups.A[1], 'Ito');
});

test('next night: valid date, clear, or reject', () => {
  assert.deepEqual(nextNightValue({ date: '2026-12-12T12:00:00Z', note: ' Bring snacks ' }), { date: '2026-12-12T12:00:00.000Z', note: 'Bring snacks' });
  assert.deepEqual(nextNightValue({ date: null }), { date: null, note: '' });
  assert.deepEqual(nextNightValue({ date: '' }), { date: null, note: '' });
  fails(() => nextNightValue({ date: 'banana' }), 400, /valid date/);
  fails(() => nextNightValue({ date: '2026-12-12T12:00:00Z', note: 'x'.repeat(201) }), 400, /note/);
});

test('site: a live state becomes a live tournament in the model', async () => {
  const { liveToRaw } = await import('../src/lib/live.js');
  const { prepareTournaments } = await import('../src/lib/phases.js');
  const { buildModel } = await import('../src/lib/stats.js');
  let s = add(start(), { home: 'Amir', away: 'Arian', hg: 2, ag: 1 }, 'r1');
  s = add(s, { home: 'Ozan', away: 'Salman', hg: 0, ag: 0 }, 'r2');
  const raw = liveToRaw(s);
  assert.equal(raw.number, 4);
  assert.equal(raw.monthIdx, 11);
  assert.equal(raw.name, 'Fifa tournament 4 (December 2026)');
  const model = buildModel(prepareTournaments([raw]));
  assert.equal(model.live.length, 1);
  assert.equal(model.live[0].matches.length, 2);
  assert.equal(model.live[0].phased.phases[0].sections[0].table[0].player, 'Amir');
  assert.equal(model.tournaments.length, 0); // not finished, so not in the all-time stats
});

// ---------------------------------------------------------------- timetable settings + finishing
import { settingsValue, finishTournament, addToArchive } from '../worker/logic.js';
import { roundRobin, buildPhased } from '../src/lib/phases.js';
import { toSections } from '../src/lib/live.js';

const FORM = { start: '13:00', game: 8, changeover: 7, break: 60, stations: ['Living room', 'Office'], always: { Amir: 'Living room' } };

test('settings: valid form is accepted, empty clears, mistakes are explained', () => {
  const s = settingsValue(FORM, start());
  assert.equal(s.startMin, 780);
  assert.deepEqual(s.pins, { Amir: 'Living room' });
  assert.equal(settingsValue(null, start()), null);
  assert.equal(settingsValue({ clear: true }, start()), null);
  assert.equal(settingsValue({ start: '', stations: [] }, start()), null);        // all empty = nothing set
  fails(() => settingsValue({ ...FORM, start: '25:00' }, start()), 400, /time like 15:30/);
  fails(() => settingsValue({ ...FORM, always: { Amir: 'Garage' } }, start()), 400, /not one of the stations/);
  fails(() => settingsValue({ ...FORM, always: { Nobody: 'Office' } }, start()), 400, /not in this tournament/);
  fails(() => settingsValue({ ...FORM, stations: ['Living, room'] }, start()), 400, /cannot contain/);
  fails(() => settingsValue({ start: '13:00' }, start()), 400, /needs a "game"/);
});

/** Plays all 36 matches: in every group the player listed first wins every game. */
function playAll() {
  let s = start();
  let built = buildPhased(toSections(s));
  for (const phase of [1, 2, 3]) {
    built = buildPhased(toSections(s));
    for (const sec of built.phases[phase - 1].sections) {
      const g = sec.key.slice(-1).toUpperCase();
      for (const f of roundRobin(sec.players)) s = addResult(s, { phase, group: g, home: f.a, away: f.b, hg: 2, ag: 1 }, 5, () => `${phase}${g}${f.a}${f.b}`);
    }
  }
  return s;
}

test('finish: refused until all 36 matches are in, then archived and the slot is freed', () => {
  fails(() => finishTournament(start(), null), 409, /0\/36/);
  fails(() => finishTournament(emptyState(), null), 409, /No live/);
  const full = playAll();
  assert.equal(full.matches.length, 36);
  const { archive, next } = finishTournament(full, settingsValue(FORM, full), 99);
  assert.equal(archive.tournament.number, 4);
  assert.equal(archive.matches.length, 36);
  assert.equal(archive.settings.start, '13:00');
  assert.equal(archive.finishedAt, 99);
  assert.equal(next.tournament, null);
  assert.deepEqual(next.matches, []);
  const created = startTournament({ number: 5, year: 2027, month: 'March', groups }, 100);   // a new one can start right away
  assert.equal(created.tournament.number, 5);
});

test('archive list: sorted by number, the same number is replaced', () => {
  const a = (n, x) => ({ tournament: { number: n }, x });
  const list = addToArchive(addToArchive([], a(5, 'five')), a(4, 'four'));
  assert.deepEqual(list.map((e) => e.tournament.number), [4, 5]);
  assert.equal(addToArchive(list, a(4, 'again')).find((e) => e.tournament.number === 4).x, 'again');
  assert.equal(addToArchive(list, a(4, 'again')).length, 2);
});

// ---------------------------------------------------------------- tournament types
import { leagueFixtures, leagueExpected } from '../src/lib/league.js';
import { liveToRaw } from '../src/lib/live.js';
import { prepareTournaments } from '../src/lib/phases.js';
import { buildModel } from '../src/lib/stats.js';

const players = ['Amir', 'Arian', 'Ito', 'Murat'];
const league = (extra = {}) => startTournament({ type: 'roundrobin', number: 5, year: 2027, month: 'March', players, ...extra }, 1);

test('phases: the number of phases is a choice (1-5, default 3)', () => {
  assert.equal(start().tournament.phases, 3);
  assert.equal(start().tournament.type, 'phases');
  assert.equal(startTournament({ number: 4, year: 2026, month: 'December', groups, phases: 2 }, 1).tournament.phases, 2);
  fails(() => startTournament({ number: 4, year: 2026, month: 'December', groups, phases: 6 }, 1), 400, /1 to 5/);
  fails(() => startTournament({ number: 4, year: 2026, month: 'December', groups, phases: 2.5 }, 1), 400, /whole number/);
  fails(() => startTournament({ number: 4, year: 2026, month: 'December', groups, type: 'swiss' }, 1), 400, /type must be/);
  // with 2 phases there is no phase 3
  const two = startTournament({ number: 4, year: 2026, month: 'December', groups, phases: 2 }, 1);
  fails(() => addResult(two, { phase: 3, group: 'A', home: 'Amir', away: 'Arian', hg: 1, ag: 0 }), 400, /1 to 2/);
});

test('round-robin: players and legs are validated', () => {
  const s = league();
  assert.equal(s.tournament.type, 'roundrobin');
  assert.equal(s.tournament.legs, 2);
  assert.deepEqual(s.players, players);
  assert.equal(s.groups, null);
  assert.equal(league({ legs: 1 }).tournament.legs, 1);
  fails(() => league({ players: ['Amir', 'Ito'] }), 400, /3 to 12/);
  fails(() => league({ players: ['Amir', 'Ito', 'Ito'] }), 400, /twice/);
  fails(() => league({ players: ['Amir', 'Ito', 'Mur at'] }), 400, /single-word/);
  fails(() => league({ legs: 3 }), 400, /legs/);
});

test('round-robin: home and away are separate fixtures; the same fixture again edits it', () => {
  let s = addResult(league(), { home: 'Amir', away: 'Ito', hg: 2, ag: 1 }, 2, () => 'a');
  s = addResult(s, { home: 'Ito', away: 'Amir', hg: 0, ag: 0 }, 3, () => 'b');   // the return leg is a different match
  assert.equal(s.matches.length, 2);
  s = addResult(s, { home: 'Amir', away: 'Ito', hg: 5, ag: 5 }, 4, () => 'c');   // same fixture: replaced
  assert.equal(s.matches.length, 2);
  assert.equal(s.matches.find((m) => m.id === 'a').hg, 5);
  assert.match(s.log[0].text, /^Edited: Amir 5-5 Ito/);
  fails(() => addResult(s, { home: 'Amir', away: 'Nobody', hg: 1, ag: 0 }), 400, /not in this tournament/);
  fails(() => addResult(s, { home: 'Amir', away: 'Amir', hg: 1, ag: 0 }), 400, /themselves/);
  // one leg: either way round is the same fixture
  const once = addResult(league({ legs: 1 }), { home: 'Amir', away: 'Ito', hg: 2, ag: 1 }, 2, () => 'a');
  assert.equal(addResult(once, { home: 'Ito', away: 'Amir', hg: 0, ag: 3 }, 3, () => 'b').matches.length, 1);
});

test('round-robin: finishing needs every fixture; the archive keeps the players', () => {
  let s = league({ legs: 1 });
  fails(() => finishTournament(s, null), 409, /0\/6/);
  for (const f of leagueFixtures(players, 1)) s = addResult(s, { home: f.home, away: f.away, hg: 1, ag: 0 }, 2, () => `${f.home}${f.away}`);
  assert.equal(s.matches.length, leagueExpected(4, 1));
  const { archive, next } = finishTournament(s, null, 9);
  assert.deepEqual(archive.players, players);
  assert.equal(archive.tournament.type, 'roundrobin');
  assert.equal(next.tournament, null);
});

test('league fixtures: every pair once (or twice with swapped home and away)', () => {
  assert.equal(leagueFixtures(players, 1).length, 6);
  const two = leagueFixtures(players, 2);
  assert.equal(two.length, 12);
  assert.equal(new Set(two.map((f) => `${f.home}>${f.away}`)).size, 12);
  assert.equal(leagueFixtures(['a', 'b', 'c'], 1).length, 3);          // odd number of players works
  assert.equal(leagueExpected(8, 2), 56);
});

test('site: a live round-robin is in progress (kept out of medals) until every fixture is played', () => {
  let s = addResult(league({ legs: 1 }), { home: 'Amir', away: 'Ito', hg: 2, ag: 1 }, 2, () => 'a');
  const model = buildModel(prepareTournaments([liveToRaw(s)]));
  assert.equal(model.tournaments.length, 0);
  assert.equal(model.live.length, 1);
  assert.equal(model.live[0].table.length, 4);                          // all four players, even those who have not played
  assert.equal(model.live[0].expected, 6);
  for (const f of leagueFixtures(players, 1)) if (!(f.home === 'Amir' && f.away === 'Ito') && !(f.home === 'Ito' && f.away === 'Amir'))
    s = addResult(s, { home: f.home, away: f.away, hg: 1, ag: 1 }, 2, () => `${f.home}${f.away}`);
  const done = buildModel(prepareTournaments([liveToRaw(s)]));
  assert.equal(done.tournaments.length, 1);                              // now it counts like tournaments 1-3
  assert.equal(done.live.length, 0);
});
