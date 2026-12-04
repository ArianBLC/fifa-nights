// Pure logic for the "phases" tournament format (8 players, 3 phases). No React / DOM in here.
//
//   Phase 1: Group A + Group B (4 players each, single round robin)
//   Phase 2: Group A = top 2 of A + top 2 of B     Group B = bottom 2 of A + bottom 2 of B
//   Phase 3: Group A = top 2 of A + top 2 of B (of phase 2)     Group B = the other four
//   Final table: every match of every phase summed.
import { standings } from './stats.js';

export const MATCHES_PER_SECTION = 6;
export const SECTIONS_PER_PHASE = 2;
export const PHASE_COUNT = 3;
export const TOTAL_MATCHES = MATCHES_PER_SECTION * SECTIONS_PER_PHASE * PHASE_COUNT; // 36

// Where each section's players come from (labels shown while the section is still empty).
const GA = { key: 'group a', name: 'Group A' };
const GB = { key: 'group b', name: 'Group B' };
// Groups are named by letter + phase: A1, B1 (phase 1), A2, B2 (phase 2), A3, B3 (phase 3).
// Placeholders say where a player comes from: "1st A1" = winner of group A1.
const from = (n) => [`1st A${n}`, `2nd A${n}`, `1st B${n}`, `2nd B${n}`];
const rest = (n) => [`3rd A${n}`, `4th A${n}`, `3rd B${n}`, `4th B${n}`];
const TEMPLATE = [
  { phase: 1, sections: [{ ...GA, slots: [] }, { ...GB, slots: [] }] },
  { phase: 2, sections: [{ ...GA, slots: from(1) }, { ...GB, slots: rest(1) }] },
  { phase: 3, sections: [{ ...GA, slots: from(2) }, { ...GB, slots: rest(2) }] },
];

/** Single round robin by the circle method: 4 players -> 3 rounds of 2 matches. */
export function roundRobin(players) {
  const list = [...players];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) out.push({ round: r + 1, a, b });
    }
    list.splice(1, 0, list.pop()); // rotate everyone except the first
  }
  return out;
}

const pairKey = (a, b) => [a, b].sort().join('|');
export const sectionId = (phase, key) => `${phase}:${key}`;
const ALIAS = { gold: 'group a', silver: 'group b' }; // older files may still say Gold / Silver
export const sectionKey = (name) => {
  const k = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
  return ALIAS[k] || k;
};

/**
 * rawSections: [{ phase, name, players: string[]|null, matches: [{home,away,hg,ag}] }]
 * Returns the full skeleton (every phase / section, filled in as far as the results allow).
 */
export function buildPhased(rawSections) {
  const errors = [];
  const raw = new Map();
  for (const s of rawSections) {
    const tpl = TEMPLATE.find((p) => p.phase === s.phase)?.sections.find((x) => x.key === sectionKey(s.name));
    if (!tpl) { errors.push(`Unknown section "Phase ${s.phase} | ${s.name}" (use Group A or Group B; phases 1-3)`); continue; }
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

  // ---- phase 2: from phase 1 -------------------------------------------
  const ready1 = doneAll(p1);
  const p2 = TEMPLATE[1].sections.map((tpl, i) => make(2, tpl,
    ready1 ? [...names(p1[0], i * 2, i * 2 + 2), ...names(p1[1], i * 2, i * 2 + 2)] : null));

  // ---- phase 3: from phase 2 -------------------------------------------
  const ready2 = ready1 && doneAll(p2);
  const p3 = TEMPLATE[2].sections.map((tpl, i) => make(3, tpl,
    ready2 ? [...names(p2[0], i * 2, i * 2 + 2), ...names(p2[1], i * 2, i * 2 + 2)] : null));

  // players written next to a later header must agree with what the results decided
  for (const s of [...p2, ...p3]) {
    const given = raw.get(s.id)?.players;
    if (given?.length && s.players && [...given].sort().join() !== s.players.join())
      errors.push(`Phase ${s.phase} ${s.name}: header lists ${given.join(', ')} but the results qualify ${s.players.join(', ')}`);
  }

  const phases = [[1, p1], [2, p2], [3, p3]].map(([phase, sections]) => {
    const all = (st) => sections.every((s) => s.state === st);
    const state = all('waiting') ? 'waiting' : all('done') ? 'done'
      : sections.some((s) => s.played > 0) ? 'live' : 'ready';
    return { phase, title: `Phase ${phase}`, state, sections };
  });
  const current = phases.find((p) => p.state !== 'done')?.phase ?? PHASE_COUNT;
  const players = [...new Set(p1.flatMap((s) => s.players || []))].sort((a, b) => a.localeCompare(b));

  // mark who is (or will be) moving on, so the page can shade the rows
  for (const phase of phases) {
    for (const s of phase.sections) {
      if (!s.table) continue;
      s.table = s.table.map((r) => ({ ...r, zone: phase.phase === 3 ? null : r.pos <= 2 ? 'up' : 'down', locked: s.state === 'done' }));
    }
  }

  return {
    phases, players, matches: flat, current, errors,
    status: phases.every((p) => p.state === 'done') ? 'done' : 'live',
    expected: TOTAL_MATCHES,
  };
}

/** Turns raw "phases" tournaments into the flat shape buildModel understands (leagues pass through untouched). */
export function prepareTournaments(raw) {
  return raw.map((t) => {
    if (t.format !== 'phases') return t;
    const ph = buildPhased(t.sections);
    return { ...t, matches: ph.matches, seed: ph.players, status: ph.status, phased: ph };
  });
}
