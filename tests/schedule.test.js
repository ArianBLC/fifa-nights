import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhased, roundRobin } from '../src/lib/phases.js';
import { buildSchedule, parseSettings, settingsRows, stationSlug } from '../src/lib/schedule.js';

const A = ['Amir', 'Arian', 'Salman', 'Ozan'], B = ['Murat', 'Mehdi', 'Ito', 'Mehran'];
const sweep = (players) => roundRobin([...players].sort()).map(({ a, b }) => (
  players.indexOf(a) < players.indexOf(b)
    ? { home: a, away: b, hg: 1, ag: 0 } : { home: a, away: b, hg: 0, ag: 1 }));
const sec = (phase, name, players, matches = []) => ({ phase, name, players, matches });

const settings = (rows) => parseSettings(rows.map(([key, value], i) => ({ key, value, row: i + 2 })));
const FULL = [['start', '15:30'], ['game', '15'], ['break', '10'], ['stations', 'Living room, Office'], ['always', 'Amir = Living room']];

const groupsOnly = () => buildPhased([sec(1, 'Group A', A), sec(1, 'Group B', B)]);
const afterPhase1 = () => buildPhased([sec(1, 'Group A', A, sweep(A)), sec(1, 'Group B', B, sweep(B))]);

test('settings: valid file', () => {
  const { settings: s, errors } = settings(FULL);
  assert.deepEqual(errors, []);
  assert.equal(s.start, '15:30'); assert.equal(s.startMin, 930);
  assert.equal(s.game, 15); assert.equal(s.break, 10);
  assert.deepEqual(s.stations, ['Living room', 'Office']);
  assert.deepEqual(s.pins, { Amir: 'Living room' });
});

test('settings: nothing set -> null; helpful errors otherwise', () => {
  assert.equal(parseSettings([]).settings, null);
  assert.match(settings([['start', '25:00'], ['game', '15']]).errors[0], /time like 15:30/);
  assert.match(settings([['start', '15:30']]).errors[0], /needs a "game"/);
  assert.match(settings([['game', '15']]).errors[0], /needs a "start"/);
  assert.match(settings([['stations', 'Office'], ['always', 'Amir = Garage']]).errors[0], /not one of the stations/);
  assert.match(settings([['always', 'Amir = Office']]).errors[0], /add a "stations:" row/);
  assert.match(settings([['stations', 'Office, office']]).errors[0], /twice/);
  assert.match(settings([['game', 'fast'], ['start', '9:00']]).errors[0], /whole number/);
  assert.equal(settings([['start', '25:99'], ['game', '15']]).errors.length, 1); // no second, redundant message
});

test('changeover: slots are game + changeover apart, the span ends with the last game', () => {
  const { settings: s, errors } = settings([['start', '13:00'], ['game', '8'], ['changeover', '7'], ['break', '60'], ['stations', 'Living room, Office']]);
  assert.deepEqual(errors, []);
  const sch = buildSchedule(groupsOnly(), s);
  const p1 = sch.phases[0];
  assert.deepEqual(p1.slots.map((x) => x.time), ['13:00', '13:15', '13:30', '13:45', '14:00', '14:15']);
  assert.equal(p1.slots[0].end, '13:08');                // 8 minutes of play
  assert.equal(p1.start, '13:00'); assert.equal(p1.end, '14:23');
  assert.equal(sch.phases[1].start, '15:30');            // 6 x 15 min + 60 min rest
  assert.equal(sch.phases[2].start, '18:00');
  assert.equal(sch.phases[2].end, '19:23');
});

test('station slug matches the image file name', () => {
  assert.equal(stationSlug('Living room'), 'living-room');
  assert.equal(stationSlug(' Office '), 'office');
});

test('no stations: old pairing (A next to B), times only when start is set', () => {
  const plain = buildSchedule(groupsOnly(), null);
  assert.equal(plain.timed, false);
  assert.equal(plain.phases[0].slots.length, 6);
  assert.deepEqual(plain.phases[0].slots[0].matches.map((m) => m.group), ['A1', 'B1']);
  assert.equal(plain.phases[0].slots[0].time, null);
  assert.equal(plain.phases[0].slots[0].matches[0].station, null);

  const { settings: s } = settings([['start', '15:30'], ['game', '20'], ['break', '10']]);
  const timed = buildSchedule(groupsOnly(), s);
  assert.equal(timed.phases[0].slots[1].time, '15:50');
  assert.equal(timed.phases[0].start, '15:30');
  assert.equal(timed.phases[0].end, '17:30');         // 6 slots x 20 min
  assert.equal(timed.phases[1].start, '17:40');       // + 10 min break
});

test('pairing: group - the 2 matches of one group play together, groups alternate', () => {
  const { settings: s } = settings([...FULL, ['pairing', 'group']]);
  const sch = buildSchedule(groupsOnly(), s);
  const p1 = sch.phases[0].slots;
  assert.equal(p1.length, 6);
  assert.deepEqual(p1.map((x) => x.matches[0].group), ['A1', 'B1', 'A1', 'B1', 'A1', 'B1']);
  p1.forEach((slot) => {
    assert.equal(slot.matches.length, 2);
    assert.equal(new Set(slot.matches.map((m) => m.group)).size, 1); // same group in one slot
    const names = slot.matches.flatMap((m) => [m.f.a, m.f.b]);
    assert.equal(new Set(names).size, 4);                              // four different players
  });
  assert.deepEqual(p1.map((x) => x.time), ['15:30', '15:45', '16:00', '16:15', '16:30', '16:45']);
  assert.equal(sch.phases[1].start, '17:10');                         // 17:00 + 10 min break
});

test('Amir is always on the living room, the other match on the office', () => {
  const { settings: s } = settings(FULL);
  const sch = buildSchedule(groupsOnly(), s);
  let amirGames = 0;
  for (const slot of sch.phases[0].slots) {
    const stations = slot.matches.map((m) => m.station);
    assert.equal(new Set(stations).size, 2);                           // two different stations
    for (const m of slot.matches) {
      if (m.f.a === 'Amir' || m.f.b === 'Amir') { amirGames++; assert.equal(m.station, 'Living room'); }
    }
  }
  assert.equal(amirGames, 3);

  // once phase 2 is decided, Amir's phase 2 games follow the same rule
  const decided = buildSchedule(afterPhase1(), s);
  const amir2 = decided.phases[1].slots.flatMap((x) => x.matches).filter((m) => m.f.a === 'Amir' || m.f.b === 'Amir');
  assert.equal(amir2.length, 3);
  amir2.forEach((m) => assert.equal(m.station, 'Living room'));
  assert.deepEqual(decided.warnings, []);
});

test('undecided phases: time is known, station only when nobody is pinned', () => {
  const { settings: s } = settings(FULL);
  const sch = buildSchedule(groupsOnly(), s);
  const m = sch.phases[1].slots[0].matches[0];
  assert.equal(m.f.placeholder, true);
  assert.equal(m.station, null);                                       // Amir's group is not known yet
  assert.equal(sch.phases[1].slots[0].time, '17:10');

  const { settings: free } = settings([['stations', 'Living room, Office']]);
  const open = buildSchedule(groupsOnly(), free);
  open.phases[1].slots.forEach((sl) => assert.equal(new Set(sl.matches.map((x) => x.station)).size, 2)); // two different rooms, none left open
});

test('one station: one match at a time', () => {
  const { settings: s } = settings([['start', '10:00'], ['game', '10'], ['stations', 'Office']]);
  const sch = buildSchedule(groupsOnly(), s);
  assert.equal(sch.phases[0].slots.length, 12);
  assert.ok(sch.phases[0].slots.every((x) => x.matches.length === 1 && x.matches[0].station === 'Office'));
  assert.equal(sch.phases[0].slots[11].time, '11:50');
});

test('two pinned players meeting in one slot is reported, not hidden', () => {
  const { settings: s } = settings([['stations', 'Living room, Office'], ['always', 'Amir = Living room; Ozan = Living room']]);
  const sch = buildSchedule(groupsOnly(), s);
  assert.ok(sch.warnings.length > 0);
  assert.match(sch.warnings[0], /taken at the same time/);
});

test('pairing: mixed (default) - one match of A next to one of B, the last round of each group together', () => {
  const { settings: s } = settings(FULL);
  assert.equal(s.pairing, 'mixed');
  const slots = buildSchedule(groupsOnly(), s).phases[0].slots;
  assert.equal(slots.length, 6);
  slots.slice(0, 4).forEach((sl) => assert.deepEqual(sl.matches.map((m) => m.group), ['A1', 'B1']));      // different groups, different rooms
  assert.deepEqual(slots[4].matches.map((m) => m.group), ['A1', 'A1']);                                    // A's last round together
  assert.deepEqual(slots[5].matches.map((m) => m.group), ['B1', 'B1']);                                    // B's last round together
  [slots[4], slots[5]].forEach((sl) => assert.equal(new Set(sl.matches.flatMap((m) => [m.f.a, m.f.b])).size, 4));
  const every = slots.flatMap((sl) => sl.matches.map((m) => [m.f.a, m.f.b].sort().join('|')));
  assert.equal(every.length, 12);
  assert.equal(new Set(every).size, 12);                                                                    // each fixture exactly once
  slots.forEach((sl) => assert.equal(new Set(sl.matches.map((m) => m.station)).size, sl.matches.length)); // never two matches in one room
});

test('pairing: mixed keeps Amir in the living room, also when his group plays its last round together', () => {
  const { settings: s } = settings(FULL);
  const slots = buildSchedule(groupsOnly(), s).phases[0].slots;
  const amir = slots.flatMap((sl) => sl.matches).filter((m) => m.f.a === 'Amir' || m.f.b === 'Amir');
  assert.equal(amir.length, 3);
  amir.forEach((m) => assert.equal(m.station, 'Living room'));
});

test('pairing: only mixed or group; written back to Excel only when not the default', () => {
  assert.match(settings([['pairing', 'random']]).errors[0], /mixed|group/);
  assert.equal(settings([['pairing', 'GROUP']]).settings.pairing, 'group');
  assert.ok(settingsRows(settings([['pairing', 'group']]).settings).includes('pairing: group'));
  assert.ok(!settingsRows(settings(FULL).settings).some((r) => r.startsWith('pairing')));
});

test('more or fewer phases: the schedule and the phase count follow', () => {
  const two = buildPhased([sec(1, 'Group A', A), sec(1, 'Group B', B)], { phases: 2 });
  assert.equal(two.phases.length, 2);
  assert.equal(two.expected, 24);
  const { settings: s } = settings(FULL);
  assert.equal(buildSchedule(two, s).phases.length, 2);
  const five = buildPhased([sec(1, 'Group A', A), sec(1, 'Group B', B)], { phases: 5 });
  assert.equal(buildSchedule(five, s).phases[4].start, '22:10');                  // 15:30 + 4 x (6 x 15 min + 10 min break)
  assert.equal(five.phases[4].sections[0].slots[0], '1st A4');
});

/** Games per player in each room, over the first phase. */
function roomCounts(settingsObj) {
  const counts = {};
  for (const sl of buildSchedule(groupsOnly(), settingsObj).phases[0].slots) {
    for (const m of sl.matches) for (const p of [m.f.a, m.f.b]) {
      counts[p] = counts[p] || {};
      counts[p][m.station] = (counts[p][m.station] || 0) + 1;
    }
  }
  return counts;
}

test('rooms are shared fairly: no group is always in the same room', () => {
  const { settings: s } = settings(FULL);                                   // Amir is pinned to the living room
  const slots = buildSchedule(groupsOnly(), s).phases[0].slots;
  for (const group of ['A1', 'B1']) {
    const rooms = new Set(slots.slice(0, 4).flatMap((sl) => sl.matches).filter((m) => m.group === group).map((m) => m.station));
    assert.equal(rooms.size, 2, `${group} used only one room in the mixed slots`);
  }
  // before the balancing, Arian played all 3 games in the living room and Mehran all 3 in the office
  const counts = roomCounts(s);
  for (const p of ['Arian', 'Ozan', 'Salman', 'Mehdi', 'Mehran', 'Murat']) {
    const lr = counts[p]['Living room'] || 0, of = counts[p].Office || 0;
    assert.ok(lr >= 1 && of >= 1, `${p} played ${lr} in the living room and ${of} in the office`);
  }
});

test('rooms are shared fairly without any pinned player: both groups use both rooms', () => {
  const { settings: s } = settings([['stations', 'Living room, Office']]);
  const slots = buildSchedule(groupsOnly(), s).phases[0].slots;
  for (const group of ['A1', 'B1']) {
    const rooms = new Set(slots.slice(0, 4).flatMap((sl) => sl.matches).filter((m) => m.group === group).map((m) => m.station));
    assert.equal(rooms.size, 2, `${group} used only one room in the mixed slots`);
  }
});

test('the room plan is the same every time (no real randomness, so every phone shows the same)', () => {
  const { settings: s } = settings(FULL);
  const plan = () => buildSchedule(groupsOnly(), s).phases.flatMap((p) => p.slots.flatMap((sl) => sl.matches.map((m) => m.station)));
  assert.deepEqual(plan(), plan());
});
