import raw from './generated.json';
import fallbackNext from '../../data/next-night.json';
import { store } from './liveStore.js';
import { buildModel, records } from '../lib/stats.js';
import { prepareTournaments } from '../lib/phases.js';
import { liveToRaw } from '../lib/live.js';

// The live tournament from the API replaces a built one with the same number. Results come from the API,
// but the optional timetable (start time, stations ...) is still written in the Excel file, so keep it.
const withFileSettings = (live) => {
  const file = raw.tournaments.find((t) => t.number === live.tournament.number);
  return { ...liveToRaw(live), ...(file?.settings ? { settings: file.settings } : {}) };
};
// Finished tournaments kept by the API stay on the site until the Excel file for them is committed.
// If the Excel file of the same number is still the empty skeleton (fewer matches), the archived copy wins;
// once the finished file is in data/, the file wins.
const archivedWins = (a) => {
  const file = raw.tournaments.find((t) => t.number === a.tournament.number);
  return !file || (file.format === 'phases' && file.matches.length < a.matches.length);
};
const archived = (store.archived || [])
  .filter((a) => a.tournament.number !== store.live?.tournament?.number && archivedWins(a))
  .map((a) => ({ ...liveToRaw(a), ...(a.settings ? { settings: a.settings } : {}) }));
const replaced = new Set([...archived.map((t) => t.number), ...(store.live?.tournament ? [store.live.tournament.number] : [])]);
const tournaments = [
  ...raw.tournaments.filter((t) => !replaced.has(t.number)),
  ...(store.live?.tournament ? [withFileSettings(store.live)] : []),
  ...archived,
].sort((a, b) => a.number - b.number);

// The timetable set in the admin page beats the rows in the Excel file, for the tournament in progress.
export const model = buildModel(prepareTournaments(tournaments)
  .map((t) => (t.status === 'live' && store.settings ? { ...t, settings: store.settings } : t)));
/** The timetable rows written in the Excel file of tournament n (null if none). */
export const fileSettings = (n) => raw.tournaments.find((t) => t.number === n)?.settings ?? null;
export const recs = records(model);
export const nextNight = store.next?.date ? { date: store.next.date, note: store.next.note || '' } : fallbackNext;
