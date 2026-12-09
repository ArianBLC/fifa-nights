// Optional timetable for the "phases" format: start time, game length, breaks, stations, fixed stations.
// Pure logic (no React / DOM) so the importer, the page and the tests can share it.
//
// Excel header rows (all optional), written before the first "# Phase" row:
//   start: 15:30                    time of the first game
//   game: 8                         minutes of play per game (e.g. 2 halves of 4); matches played together share the slot
//   changeover: 7                   minutes after each game to change squad / move rooms (default 0)
//   break: 60                       minutes of rest between phases
//   stations: Living room, Office   consoles; with stations, the 2 matches of one group round are played together
//   always: Amir = Living room      this player's games are always on that station
//
// Without "stations" the old pairing is kept: match k of group A is played next to match k of group B.

export const SETTING_KEYS = ['start', 'game', 'changeover', 'break', 'stations', 'always'];

const pad = (n) => String(n).padStart(2, '0');
export const formatClock = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
/** "Living room" -> "living-room": the file name of public/rooms/<slug>.webp */
export const stationSlug = (name) => String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * entries: [{ key, value, row }] read from the first rows of the sheet.
 * Returns { settings, errors } - settings is null when nothing was set.
 */
export function parseSettings(entries) {
  const errors = [];
  if (!entries.length) return { settings: null, errors };
  const s = { start: null, startMin: null, game: null, changeover: 0, break: 0, stations: null, pins: {} };
  const seen = new Set();
  const at = (e) => `row ${e.row}: "${e.key}"`;
  let pinRows = [];

  for (const e of entries) {
    const key = e.key.toLowerCase();
    if (key !== 'always' && seen.has(key)) { errors.push(`${at(e)} is set twice`); continue; }
    seen.add(key);
    const v = e.value.trim();
    if (key === 'start') {
      const m = v.match(/^(\d{1,2})[:.](\d{2})$/);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) errors.push(`${at(e)} must be a time like 15:30 (got "${v}")`);
      else { s.start = `${pad(Number(m[1]))}:${m[2]}`; s.startMin = Number(m[1]) * 60 + Number(m[2]); }
    } else if (key === 'game' || key === 'break' || key === 'changeover') {
      if (!/^\d+$/.test(v) || (key === 'game' && Number(v) < 1)) errors.push(`${at(e)} must be a whole number of minutes (got "${v}")`);
      else s[key] = Number(v);
    } else if (key === 'stations') {
      const names = v.split(',').map((x) => x.trim()).filter(Boolean);
      const lower = names.map((n) => n.toLowerCase());
      if (!names.length) errors.push(`${at(e)} needs at least one name, e.g. "Living room, Office"`);
      else if (new Set(lower).size !== names.length) errors.push(`${at(e)} lists the same station twice`);
      else s.stations = names;
    } else if (key === 'always') {
      pinRows.push(e);
    }
  }

  for (const e of pinRows) {
    for (const part of e.value.split(';').map((x) => x.trim()).filter(Boolean)) {
      const m = part.match(/^(\S+)\s*=\s*(.+)$/);
      if (!m) { errors.push(`${at(e)} must look like "Amir = Living room" (got "${part}")`); continue; }
      const station = (s.stations || []).find((n) => n.toLowerCase() === m[2].trim().toLowerCase());
      if (!s.stations) errors.push(`${at(e)}: add a "stations:" row first`);
      else if (!station) errors.push(`${at(e)}: "${m[2].trim()}" is not one of the stations (${s.stations.join(', ')})`);
      else s.pins[m[1]] = station;
    }
  }

  // only point out a missing partner row when that row was not written (and reported) already
  if (s.start !== null && s.game === null && !seen.has('game')) errors.push('"start" needs a "game" row (minutes per game)');
  if (s.game !== null && s.start === null && !seen.has('start')) errors.push('"game" needs a "start" row (e.g. start: 15:30)');
  return { settings: errors.length ? null : s, errors };
}

/** Puts a slot's matches on stations: pinned players first, the rest on whatever is free. */
function assignStations(matches, stations, pins, warnings, where) {
  const taken = new Set();
  const res = matches.map(() => null);
  const hasPins = Object.keys(pins).length > 0;
  const pinnedTo = (f) => (f.placeholder ? null : pins[f.a] || pins[f.b] || null);

  matches.forEach((m, i) => {
    const want = pinnedTo(m.f);
    if (!want) return;
    if (taken.has(want)) { warnings.push(`${where}: ${m.f.a} vs ${m.f.b} also needs ${want}, but it is taken at the same time`); return; }
    res[i] = want; taken.add(want);
  });
  matches.forEach((m, i) => {
    if (res[i]) return;
    if (m.f.placeholder && hasPins) return; // players unknown yet, so the station is too
    const free = stations.find((x) => !taken.has(x));
    if (free) { res[i] = free; taken.add(free); }
  });
  return res;
}

/**
 * ph: result of buildPhased. settings: from parseSettings (or null).
 * Returns { phases: [{ phase, start, end, slots: [{ n, time, end, matches: [{ group, f, station }] }] }], warnings, timed, stations }.
 * A slot starts every (game + changeover) minutes; `end` is when the play stops (before the changeover).
 */
export function buildSchedule(ph, settings) {
  const stations = settings?.stations?.length ? settings.stations : null;
  const parallel = stations ? Math.min(stations.length, 2) : 2; // a round of 4 players has at most 2 matches at once
  const timed = settings?.startMin != null;
  const game = settings?.game || 0;
  const step = game + (settings?.changeover || 0); // distance between two slots
  const pause = settings?.break || 0;
  const pins = settings?.pins || {};
  const warnings = [];
  let clock = settings?.startMin ?? 0;

  const phases = ph.phases.map((p) => {
    const [a, b] = p.sections;
    let groups = [];
    if (!stations) {
      // old pairing: match k of group A next to match k of group B
      groups = a.fixtures.map((f, k) => [{ group: a.label, f }, { group: b.label, f: b.fixtures[k] }]);
    } else {
      // A round 1, B round 1, A round 2, ... so nobody plays two slots in a row
      const rounds = [...new Set(a.fixtures.map((f) => f.round))];
      for (const r of rounds) {
        for (const sec of [a, b]) {
          const ms = sec.fixtures.filter((f) => f.round === r).map((f) => ({ group: sec.label, f }));
          for (let i = 0; i < ms.length; i += parallel) groups.push(ms.slice(i, i + parallel));
        }
      }
    }
    const slots = groups.map((matches, i) => {
      const on = stations ? assignStations(matches, stations, pins, warnings, `Phase ${p.phase} slot ${i + 1}`) : matches.map(() => null);
      return {
        n: i + 1,
        time: timed ? formatClock(clock + i * step) : null,
        end: timed ? formatClock(clock + i * step + game) : null,
        matches: matches.map((m, j) => ({ ...m, station: on[j] })),
      };
    });
    const out = {
      phase: p.phase, slots,
      start: timed ? formatClock(clock) : null,
      end: timed ? formatClock(clock + (slots.length - 1) * step + game) : null, // last game ends
    };
    clock += slots.length * step + pause; // the next phase starts after the last changeover plus the rest
    return out;
  });

  return { phases, warnings, timed, stations };
}
