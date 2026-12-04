import raw from './generated.json';
import next from '../../data/next-night.json';
import { buildModel, records } from '../lib/stats.js';
import { prepareTournaments } from '../lib/phases.js';

export const model = buildModel(prepareTournaments(raw.tournaments));
export const recs = records(model);
export const nextNight = next;
