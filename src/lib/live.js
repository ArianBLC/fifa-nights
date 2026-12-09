// Shared by the site and the worker: turns the live state stored in the API into the raw
// tournament shape the rest of the site understands. No React / Cloudflare APIs in here.
import { PHASE_COUNT } from './phases.js';

export const GROUPS = ['A', 'B'];
export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** live state -> the raw sections buildPhased understands. */
export function toSections(state) {
  const out = [];
  for (let phase = 1; phase <= PHASE_COUNT; phase++)
    for (const g of GROUPS)
      out.push({
        phase, name: `Group ${g}`,
        players: phase === 1 ? state.groups[g] : null,
        matches: state.matches.filter((m) => m.phase === phase && m.group === g)
          .map(({ home, away, hg, ag }) => ({ home, away, hg, ag })),
      });
  return out;
}

/** live state -> a raw "phases" tournament (same shape scripts/import.mjs writes to generated.json). */
export function liveToRaw(state) {
  const { number, year, month } = state.tournament;
  const monthIdx = MONTHS.indexOf(month.toLowerCase());
  return {
    number, year, monthIdx, month,
    name: `Fifa tournament ${number} (${month} ${year})`,
    format: 'phases',
    sections: toSections(state),
    matches: [],
  };
}
