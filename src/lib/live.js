// Shared by the site and the worker: turns the live state stored in the API into the raw
// tournament shape the rest of the site understands. No React / Cloudflare APIs in here.
import { DEFAULT_PHASES } from './phases.js';

export const GROUPS = ['A', 'B'];
export const TYPES = ['phases', 'roundrobin'];
export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** 'phases' (groups + phases, e.g. tournament 4) or 'roundrobin' (one league). Older stored states have no type: phases. */
export const typeOf = (state) => state?.tournament?.type ?? 'phases';
export const phaseCountOf = (state) => state?.tournament?.phases ?? DEFAULT_PHASES;
export const legsOf = (state) => state?.tournament?.legs ?? 2;

/** live state (phases) -> the raw sections buildPhased understands. */
export function toSections(state) {
  const out = [];
  for (let phase = 1; phase <= phaseCountOf(state); phase++)
    for (const g of GROUPS)
      out.push({
        phase, name: `Group ${g}`,
        players: phase === 1 ? state.groups[g] : null,
        matches: state.matches.filter((m) => m.phase === phase && m.group === g)
          .map(({ home, away, hg, ag }) => ({ home, away, hg, ag })),
      });
  return out;
}

/** live state -> a raw tournament (same shape scripts/import.mjs writes to generated.json). */
export function liveToRaw(state) {
  const { number, year, month } = state.tournament;
  const monthIdx = MONTHS.indexOf(month.toLowerCase());
  const base = { number, year, monthIdx, month, name: `Fifa tournament ${number} (${month} ${year})` };
  if (typeOf(state) === 'roundrobin') {
    return {
      ...base, format: 'roundrobin', players: state.players, legs: legsOf(state),
      matches: state.matches.map(({ home, away, hg, ag }) => ({ home, away, hg, ag })),
    };
  }
  return { ...base, format: 'phases', phaseCount: phaseCountOf(state), sections: toSections(state), matches: [] };
}
