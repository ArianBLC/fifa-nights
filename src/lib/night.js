// Pure helpers: where are we relative to the next FIFA night? No React / DOM in here.

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** 'before' (night is on a later day) | 'today' | 'after' (night has passed) | 'tba' (no date set). */
export function nightState(dateStr, now = new Date()) {
  if (!dateStr) return 'tba';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return 'tba';
  const today = startOfDay(now), day = startOfDay(d);
  return today < day ? 'before' : today === day ? 'today' : 'after';
}

/**
 * How to label a tournament that is not finished:
 * 'live' only on the day of the night, 'upcoming' before it, 'paused' once the night is over
 * (and no new date is set). Finished tournaments get null.
 */
export function liveKind(t, state) {
  if (t.status !== 'live') return null;
  if (state === 'today') return 'live';
  if (state === 'before') return 'upcoming';
  if (state === 'after') return 'paused';
  return t.matches.length ? 'paused' : 'upcoming'; // no date set yet
}

export function statusLine(t, kind) {
  const n = t.matches.length;
  if (!t.phased) { // a round-robin league run live
    if (kind === 'live') return n === 0 ? 'Round-robin · waiting for the first match' : `Round-robin · ${n}/${t.expected} matches played`;
    if (kind === 'paused') return `Paused after ${n}/${t.expected} matches · next night to be announced`;
    return n === 0 ? 'Players are set' : `${n}/${t.expected} matches played`;
  }
  const total = t.phased.expected, cur = t.phased.current;
  if (kind === 'live') return n === 0 ? 'Groups are set. Waiting for the first match.' : `Phase ${cur} in progress`;
  if (kind === 'paused') return `Paused after ${n}/${total} matches · next night to be announced`;
  return n === 0 ? 'Groups are set' : `Next up: Phase ${cur}`;
}

export function formatNight(dateStr) {
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
