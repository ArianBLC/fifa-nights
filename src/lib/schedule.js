// Optional timetable for the "phases" format: start time, game length, breaks, stations, fixed stations.
// Pure logic (no React / DOM) so the importer, the page and the tests can share it.
//
// Excel header rows (all optional), written before the first "# Phase" row:
//   start: 15:30                    time of the first game
//   game: 8                         minutes of play per game (e.g. 2 halves of 4); matches played together share the slot
//   changeover: 7                   minutes after each game to change squad / move rooms (default 0)
//   break: 60                       minutes of rest between phases
//   stations: Living room, Office   consoles; two matches are played at the same time, one on each
//   pairing: mixed                  mixed (default): one match of group A next to one of group B; the last round of each
//                                   group is played together (both its matches at once). group: both matches of one group round
//   always: Amir = Living room      this player's games are always on that station
//
// Without "stations" the old pairing is kept: match k of group A is played next to match k of group B.

export const SETTING_KEYS = ['start', 'game', 'changeover', 'break', 'stations', 'always', 'pairing'];
export const PAIRINGS = ['mixed', 'group'];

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
  const s = { start: null, startMin: null, game: null, changeover: 0, break: 0, stations: null, pins: {}, pairing: 'mixed' };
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
    } else if (key === 'pairing') {
      if (!PAIRINGS.includes(v.toLowerCase())) errors.push(`${at(e)} must be "mixed" or "group" (got "${v}")`);
      else s.pairing = v.toLowerCase();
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

/** All ordered ways to pick k of the items. */
const permutations = (items, k) => (k === 0 ? [[]]
  : items.flatMap((x, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)], k - 1).map((rest) => [x, ...rest])));
/** A small fixed "random" number from a string: looks mixed, but is the same on every phone and every refresh. */
const hash = (str) => [...str].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

/**
 * Puts a slot's matches on stations. Pinned players keep their station. The other matches go to the room that keeps their
 * players' rooms most even so far (`usage`), so everybody gets a fair share of each room; ties are broken by a fixed
 * pseudo-random pick, so no group is always in the same room.
 */
function assignStations(matches, stations, pins, warnings, where, usage) {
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

  const open = matches.map((_, i) => i).filter((i) => !res[i] && !(matches[i].f.placeholder && hasPins)); // players unknown yet: station too
  const free = stations.filter((x) => !taken.has(x));
  const k = Math.min(open.length, free.length);
  if (k > 0) {
    const chosen = open.slice(0, k);
    // how uneven a player's rooms would be after this game (squared, so two small imbalances beat one big one)
    const unevenAfter = (player, st) => {
      const counts = stations.map((x) => (usage[player]?.[x] ?? 0) + (x === st ? 1 : 0));
      const mean = counts.reduce((sum, n) => sum + n, 0) / counts.length;
      return counts.reduce((sum, n) => sum + (n - mean) ** 2, 0);
    };
    const cost = (i, st) => {
      const f = matches[i].f;
      return f.placeholder ? 0 : unevenAfter(f.a, st) + unevenAfter(f.b, st);
    };
    const options = permutations(free, k).map((pick) => ({ pick, total: chosen.reduce((sum, i, j) => sum + cost(i, pick[j]), 0) }));
    const best = Math.min(...options.map((o) => o.total));
    const ties = options.filter((o) => o.total === best);
    const { pick } = ties[hash(where) % ties.length];
    chosen.forEach((i, j) => { res[i] = pick[j]; });
  }

  // remember who played where, so later slots even it out
  matches.forEach((m, i) => {
    if (!res[i] || m.f.placeholder) return;
    for (const player of [m.f.a, m.f.b]) {
      usage[player] = usage[player] || {};
      usage[player][res[i]] = (usage[player][res[i]] || 0) + 1;
    }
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
  const usage = {}; // player -> { station: games so far }, to share the rooms fairly
  let clock = settings?.startMin ?? 0;

  const phases = ph.phases.map((p) => {
    const [a, b] = p.sections;
    let groups = [];
    if (!stations) {
      // no stations: match k of group A next to match k of group B
      groups = a.fixtures.map((f, k) => [{ group: a.label, f }, { group: b.label, f: b.fixtures[k] }]);
    } else if (parallel === 2 && settings.pairing !== 'group') {
      // mixed: one match of A next to one match of B (different rooms); the last round of each group is played
      // together, both of its matches at once, so nobody can play to the other result
      const rounds = [...new Set(a.fixtures.map((f) => f.round))];
      const inRound = (sec, r) => sec.fixtures.filter((f) => f.round === r).map((f) => ({ group: sec.label, f }));
      rounds.forEach((r, idx) => {
        const A = inRound(a, r), B = inRound(b, r);
        if (idx < rounds.length - 1) {
          for (let i = 0; i < Math.max(A.length, B.length); i++) groups.push([A[i], B[i]].filter(Boolean));
        } else {
          for (let i = 0; i < A.length; i += 2) groups.push(A.slice(i, i + 2));
          for (let i = 0; i < B.length; i += 2) groups.push(B.slice(i, i + 2));
        }
      });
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
      const on = stations ? assignStations(matches, stations, pins, warnings, `Phase ${p.phase} slot ${i + 1}`, usage) : matches.map(() => null);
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

/**
 * Same as parseSettings, but from plain form / API input:
 * { start: '13:00', game: 8, changeover: 7, break: 60, stations: ['Living room', 'Office'], always: { Amir: 'Living room' } }
 * Empty fields are ignored. Returns { settings, errors }; settings is null when nothing is set.
 */
export function parseSettingsInput(input) {
  if (!input || typeof input !== 'object') return { settings: null, errors: [] };
  const rows = [];
  const add = (key, value) => {
    if (value === undefined || value === null || String(value).trim() === '') return;
    rows.push({ key, value: String(value), row: rows.length + 1 });
  };
  add('start', input.start);
  add('game', input.game);
  add('changeover', input.changeover);
  add('break', input.break);
  add('pairing', input.pairing);
  const names = Array.isArray(input.stations) ? input.stations.map((x) => String(x).trim()).filter(Boolean) : [];
  const bad = names.find((n) => /[,;=]/.test(n));
  if (bad) return { settings: null, errors: [`station name "${bad}" cannot contain , ; or =`] };
  if (names.length) add('stations', names.join(', '));
  const pins = Object.entries(input.always && typeof input.always === 'object' ? input.always : {}).filter(([, s]) => s);
  if (pins.length) add('always', pins.map(([p, s]) => `${p} = ${s}`).join('; '));
  const { settings, errors } = parseSettings(rows);
  return { settings, errors: errors.map((e) => e.replace(/^row \d+: /, '')) };
}

/** settings -> the Excel header rows ("start: 13:00" ...), for exporting a finished tournament. */
export function settingsRows(settings) {
  if (!settings) return [];
  const out = [];
  if (settings.start) out.push(`start: ${settings.start}`);
  if (settings.game) out.push(`game: ${settings.game}`);
  if (settings.changeover) out.push(`changeover: ${settings.changeover}`);
  if (settings.break) out.push(`break: ${settings.break}`);
  if (settings.stations?.length) out.push(`stations: ${settings.stations.join(', ')}`);
  if (settings.pairing === 'group') out.push('pairing: group'); // mixed is the default
  const pins = Object.entries(settings.pins || {});
  if (pins.length) out.push(`always: ${pins.map(([p, s]) => `${p} = ${s}`).join('; ')}`);
  return out;
}
