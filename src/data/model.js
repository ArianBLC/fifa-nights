import raw from './generated.json';
import fallbackNext from '../../data/next-night.json';
import { store } from './liveStore.js';
import { buildModel, records } from '../lib/stats.js';
import { prepareTournaments } from '../lib/phases.js';
import { liveToRaw } from '../lib/live.js';

// The live tournament from the API replaces a built one with the same number.
const tournaments = store.live?.tournament
  ? [...raw.tournaments.filter((t) => t.number !== store.live.tournament.number), liveToRaw(store.live)].sort((a, b) => a.number - b.number)
  : raw.tournaments;

export const model = buildModel(prepareTournaments(tournaments));
export const recs = records(model);
export const nextNight = store.next?.date ? { date: store.next.date, note: store.next.note || '' } : fallbackNext;
