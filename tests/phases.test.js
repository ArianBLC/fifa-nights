import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhased, roundRobin, prepareTournaments, TOTAL_MATCHES } from '../src/lib/phases.js';
import { buildModel } from '../src/lib/stats.js';

const A = ['Amir', 'Arian', 'Salman', 'Ozan'], B = ['Murat', 'Mehdi', 'Ito', 'Mehran'];
// earlier name in the list always wins 1-0 -> predictable tables
const sweep = (players) => roundRobin([...players].sort()).map(({ a, b }) => {
  const order = players.indexOf(a) < players.indexOf(b);
  return order ? { home: a, away: b, hg: 1, ag: 0 } : { home: a, away: b, hg: 0, ag: 1 };
});
const sec = (phase, name, players, matches = []) => ({ phase, name, players, matches });

test('round robin: 4 players -> 3 rounds, 6 distinct pairs', () => {
  const f = roundRobin(['a', 'b', 'c', 'd']);
  assert.equal(f.length, 6);
  assert.equal(new Set(f.map((x) => [x.a, x.b].sort().join())).size, 6);
  assert.deepEqual([...new Set(f.map((x) => x.round))], [1, 2, 3]);
});

test('groups only: skeleton with empty later phases', () => {
  const r = buildPhased([sec(1, 'Group A', A), sec(1, 'Group B', B)]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.status, 'live');
  assert.equal(r.players.length, 8);
  assert.deepEqual(r.phases[0].sections[0].players, ['Amir', 'Arian', 'Ozan', 'Salman']); // alphabetical
  assert.equal(r.phases[0].state, 'ready');
  assert.equal(r.phases[1].state, 'waiting');
  assert.equal(r.phases[1].sections[0].players, null);
  assert.deepEqual(r.phases[1].sections[0].slots, ['1st A1', '2nd A1', '1st B1', '2nd B1']);
  assert.deepEqual(r.phases.map((p) => p.sections.map((x) => x.label)), [['A1', 'B1'], ['A2', 'B2'], ['A3', 'B3']]);
  assert.deepEqual(r.phases[2].sections[1].slots, ['3rd A2', '4th A2', '3rd B2', '4th B2']);
  assert.equal(r.phases[1].sections[0].fixtures.length, 6); // placeholder fixtures
  assert.equal(r.phases[1].sections[0].fixtures[0].placeholder, true);
  assert.match(r.phases[1].sections[0].fixtures[0].a, /^1st|2nd|3rd|4th/);
  assert.equal(r.phases[0].sections[0].fixtures.length, 6);
});

test('phase 2 fills only once phase 1 is finished', () => {
  const a = sweep(A);
  const partial = buildPhased([sec(1, 'Group A', A, a), sec(1, 'Group B', B, sweep(B).slice(0, 5))]);
  assert.equal(partial.phases[1].state, 'waiting');
  const full = buildPhased([sec(1, 'Group A', A, a), sec(1, 'Group B', B, sweep(B))]);
  assert.equal(full.phases[0].state, 'done');
  // A order: Amir, Arian, Salman, Ozan -> winners Amir, Arian; B: Murat, Mehdi
  assert.deepEqual(full.phases[1].sections[0].players, ['Amir', 'Arian', 'Mehdi', 'Murat']);
  assert.deepEqual(full.phases[1].sections[1].players, ['Ito', 'Mehran', 'Ozan', 'Salman']);
  assert.equal(full.phases[2].state, 'waiting');
});

test('full tournament: 36 matches, phase 3 re-mixes top 2 + top 2', () => {
  const g2 = ['Amir', 'Arian', 'Mehdi', 'Murat'], s2 = ['Ozan', 'Salman', 'Ito', 'Mehran'];
  const g3 = ['Amir', 'Arian', 'Ozan', 'Salman'], s3 = ['Mehdi', 'Murat', 'Ito', 'Mehran'];
  const secs = [
    sec(1, 'Group A', A, sweep(A)), sec(1, 'Group B', B, sweep(B)),
    sec(2, 'Group A', g2, sweep(g2)), sec(2, 'Group B', s2, sweep(s2)),
    sec(3, 'Group A', null, sweep(g3)), sec(3, 'Group B', null, sweep(s3)),
  ];
  const r = buildPhased(secs);
  assert.deepEqual(r.errors, []);
  assert.equal(r.matches.length, TOTAL_MATCHES);
  assert.equal(r.status, 'done');
  const p3g = r.phases[2].sections[0].players;
  assert.equal(p3g.length, 4);
  assert.equal(new Set(r.matches.flatMap((m) => [m.home, m.away])).size, 8);
});

test('validation: stranger in group, duplicate pair, early results, wrong header', () => {
  const bad = buildPhased([sec(1, 'Group A', A, [{ home: 'Amir', away: 'Murat', hg: 1, ag: 0 }]), sec(1, 'Group B', B)]);
  assert.match(bad.errors[0], /Murat is not in this group/);
  const dup = buildPhased([sec(1, 'Group A', A, [{ home: 'Amir', away: 'Arian', hg: 1, ag: 0 }, { home: 'Arian', away: 'Amir', hg: 2, ag: 2 }]), sec(1, 'Group B', B)]);
  assert.match(dup.errors[0], /entered twice/);
  const early = buildPhased([sec(1, 'Group A', A), sec(1, 'Group B', B), sec(2, 'Group A', null, [{ home: 'Amir', away: 'Arian', hg: 1, ag: 0 }])]);
  assert.match(early.errors[0], /before its players are decided/);
  const hdr = buildPhased([sec(1, 'Group A', A, sweep(A)), sec(1, 'Group B', B, sweep(B)), sec(2, 'Group A', ['Ito', 'Ozan', 'Amir', 'Murat'])]);
  assert.match(hdr.errors[0], /header lists/);
  assert.match(buildPhased([sec(1, 'Group C', A)]).errors[0], /Unknown section/);
});

test('model: a tournament in progress is kept out of medals and the all-time table', () => {
  const league = { number: 1, name: 'T1', matches: [{ home: 'Amir', away: 'Murat', hg: 2, ag: 1 }] };
  const phased = { number: 2, name: 'T2', format: 'phases', matches: [], sections: [sec(1, 'Group A', A), sec(1, 'Group B', B)] };
  const model = buildModel(prepareTournaments([league, phased]));
  assert.equal(model.tournaments.length, 1);
  assert.equal(model.live.length, 1);
  assert.equal(model.live[0].table.length, 8);
  assert.equal(model.live[0].champion, undefined);
  assert.equal(model.medals.find((m) => m.player === 'Amir').gold, 1);
  assert.equal(model.allPlayers.includes('Ozan'), false);
});

test('older files that say Gold / Silver still work', () => {
  const r = buildPhased([sec(1, 'Group A', A, sweep(A)), sec(1, 'Group B', B, sweep(B)), sec(2, 'Gold', null), sec(2, 'Silver', null)]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.phases[1].sections[0].name, 'Group A');
});
