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
