// Pure logic for the "phases" tournament format (8 players, a chosen number of phases, 3 by default). No React / DOM in here.
//
//   Phase 1: Group A + Group B (4 players each, single round robin)
//   Phase k: Group A = top 2 of A + top 2 of B of phase k-1     Group B = the other four
//   Final table: every match of every phase summed.
import { standings } from './stats.js';
import { leagueExpected, roundRobin } from './league.js';

export const MATCHES_PER_SECTION = 6;
export const SECTIONS_PER_PHASE = 2;
export const DEFAULT_PHASES = 3;
export const MAX_PHASES = 5;
/** Matches in a phased tournament with n phases (12 per phase). */
export const matchesFor = (n = DEFAULT_PHASES) => MATCHES_PER_SECTION * SECTIONS_PER_PHASE * n;

// Where each section's players come from (labels shown while the section is still empty).
const GA = { key: 'group a', name: 'Group A' };
const GB = { key: 'group b', name: 'Group B' };
// Groups are named by letter + phase: A1, B1 (phase 1), A2, B2 (phase 2), A3, B3 (phase 3).
// Placeholders say where a player comes from: "1st A1" = winner of group A1.
const from = (n) => [`1st A${n}`, `2nd A${n}`, `1st B${n}`, `2nd B${n}`];
const rest = (n) => [`3rd A${n}`, `4th A${n}`, `3rd B${n}`, `4th B${n}`];
/** The shape of a tournament with `count` phases: which sections exist and where their players come from. */
const templateFor = (count) => Array.from({ length: count }, (_, i) => {
  const phase = i + 1;
  return { phase, sections: phase === 1
    ? [{ ...GA, slots: [] }, { ...GB, slots: [] }]
    : [{ ...GA, slots: from(phase - 1) }, { ...GB, slots: rest(phase - 1) }] };
});

export { roundRobin };

const pairKey = (a, b) => [a, b].sort().join('|');
export const sectionId = (phase, key) => `${phase}:${key}`;
const ALIAS = { gold: 'group a', silver: 'group b' }; // older files may still say Gold / Silver
export const sectionKey = (name) => {
  const k = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
  return ALIAS[k] || k;
};

/**
 * rawSections: [{ phase, name, players: string[]|null, matches: [{home,away,hg,ag}] }]
 * opts.phases: how many phases the tournament has (default 3).
 * Returns the full skeleton (every phase / section, filled in as far as the results allow).
 */
export function buildPhased(rawSections, opts = {}) {
  const count = Number.isInteger(opts.phases) && opts.phases >= 1 ? opts.phases : DEFAULT_PHASES;
  const TEMPLATE = templateFor(count);
  const errors = [];
  const raw = new Map();
  for (const s of rawSections) {
    const tpl = TEMPLATE.find((p) => p.phase === s.phase)?.sections.find((x) => x.key === sectionKey(s.name));
    if (!tpl) { errors.push(`Unknown section "Phase ${s.phase} | ${s.name}" (use Group A or Group B; phases 1-${count})`); continue; }
    const id = sectionId(s.phase, tpl.key);
    if (raw.has(id)) { errors.push(`Section "Phase ${s.phase} | ${tpl.name}" appears twice`); continue; }
    raw.set(id, s);
  }

  const built = new Map(); // id -> section
  const flat = [];

  const make = (phase, tpl, players) => {
    const id = sectionId(phase, tpl.key);
    const label = `Phase ${phase} ${tpl.name}`;
    const src = raw.get(id);
    const ps = players ? [...players].sort((a, b) => a.localeCompare(b)) : null;
    const valid = [];
    if (src) {
      if (!ps && src.matches.length) errors.push(phase === 1
        ? `${label}: add the players to the header, e.g. "# Phase 1 | ${tpl.name} | Amir, Arian, Murat, Salman"`
        : `${label}: results entered before its players are decided (finish the previous phase first)`);
      const seen = new Set();
      for (const m of ps ? src.matches : []) {
        if (!ps.includes(m.home) || !ps.includes(m.away)) {
          errors.push(`${label}: "${m.home} ${m.hg} ${m.ag} ${m.away}" - ${[m.home, m.away].filter((x) => !ps.includes(x)).join(' and ')} is not in this ${phase === 1 ? 'group' : 'league'} (${ps.join(', ')})`);
          continue;
        }
        const k = pairKey(m.home, m.away);
        if (seen.has(k)) { errors.push(`${label}: ${m.home} vs ${m.away} was entered twice`); continue; }
        seen.add(k);
        valid.push({ ...m, phase, group: tpl.name });
      }
    }
    // not decided yet: fixtures between the placeholders (1st A1 vs 2nd B1 ...), so the page keeps its shape
    const fixtures = ps ? roundRobin(ps).map((f) => {
      const match = valid.find((m) => pairKey(m.home, m.away) === pairKey(f.a, f.b)) || null;
      return { round: f.round, a: f.a, b: f.b, match };
    }) : roundRobin(tpl.slots).map((f) => ({ round: f.round, a: f.a, b: f.b, match: null, placeholder: true }));
    const played = valid.length;
    const table = ps ? standings(valid, ps) : null;
    const state = !ps ? 'waiting' : played === 0 ? 'ready' : played < MATCHES_PER_SECTION ? 'live' : 'done';
    const sec = { id, phase, key: tpl.key, name: tpl.name, label: `${tpl.name.slice(-1)}${phase}`, players: ps, slots: tpl.slots, fixtures, matches: valid, played, table, state };
    built.set(id, sec);
    flat.push(...valid);
    return sec;
  };

  // ---- phase 1: players are declared in the file ------------------------
  const declared = TEMPLATE[0].sections.map((tpl) => {
    const src = raw.get(sectionId(1, tpl.key));
    return { tpl, players: src?.players?.length ? src.players : null };
  });
  const seenNames = new Set();
  for (const d of declared) {
    if (!d.players) continue;
    if (d.players.length !== 4) errors.push(`Phase 1 ${d.tpl.name}: needs exactly 4 players, found ${d.players.length}`);
    for (const p of d.players) {
      if (seenNames.has(p)) errors.push(`${p} is listed twice in the Phase 1 groups`);
      seenNames.add(p);
    }
  }
  const p1 = declared.map((d) => make(1, d.tpl, d.players));
  const doneAll = (secs) => secs.every((s) => s.state === 'done');
  const names = (s, from, to) => s.table.slice(from, to).map((r) => r.player);

  // ---- phases 2..n: each is decided by the one before ----------------------
  const perPhase = [p1];
  for (let k = 2; k <= count; k++) {
    const prev = perPhase[k - 2];
    const ready = doneAll(prev);
    perPhase.push(TEMPLATE[k - 1].sections.map((tpl, i) => make(k, tpl,
      ready ? [...names(prev[0], i * 2, i * 2 + 2), ...names(prev[1], i * 2, i * 2 + 2)] : null)));
  }

  // players written next to a later header must agree with what the results decided
  for (const s2 of perPhase.slice(1).flat()) {
    const given = raw.get(s2.id)?.players;
    if (given?.length && s2.players && [...given].sort().join() !== s2.players.join())
      errors.push(`Phase ${s2.phase} ${s2.name}: header lists ${given.join(', ')} but the results qualify ${s2.players.join(', ')}`);
  }

  const phases = perPhase.map((sections, i) => {
    const phase = i + 1;
    const all = (st) => sections.every((s) => s.state === st);
    const state = all('waiting') ? 'waiting' : all('done') ? 'done'
      : sections.some((s) => s.played > 0) ? 'live' : 'ready';
    return { phase, title: `Phase ${phase}`, state, sections };
  });
  const current = phases.find((p) => p.state !== 'done')?.phase ?? count;
  const players = [...new Set(p1.flatMap((s) => s.players || []))].sort((a, b) => a.localeCompare(b));

  // mark who is (or will be) moving on, so the page can shade the rows
  for (const phase of phases) {
    for (const s of phase.sections) {
      if (!s.table) continue;
      s.table = s.table.map((r) => ({ ...r, zone: phase.phase === count ? null : r.pos <= 2 ? 'up' : 'down', locked: s.state === 'done' }));
    }
  }

  return {
    phases, players, matches: flat, current, errors,
    status: phases.every((p) => p.state === 'done') ? 'done' : 'live',
    expected: matchesFor(count), count,
  };
}

/** Turns raw "phases" tournaments into the flat shape buildModel understands (leagues pass through untouched). */
export function prepareTournaments(raw) {
  return raw.map((t) => {
    if (t.format === 'roundrobin') { // a league run live from the admin page: in progress until every fixture is played
      const expected = leagueExpected(t.players.length, t.legs);
      return { ...t, seed: t.players, expected, status: t.matches.length >= expected ? 'done' : 'live' };
    }
    if (t.format !== 'phases') return t;
    const ph = buildPhased(t.sections, { phases: t.phaseCount });
    return { ...t, matches: ph.matches, seed: ph.players, status: ph.status, phased: ph };
  });
}
