// Pure logic for round-robin (league) tournaments: fixtures and how many matches there are. No React / DOM in here.

/** Single round robin by the circle method: 4 players -> 3 rounds of 2 matches (odd numbers get a bye). */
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

/** Number of matches in a league: every pair once (legs = 1) or home and away (legs = 2). */
export const leagueExpected = (players, legs = 2) => (players * (players - 1) / 2) * (legs === 1 ? 1 : 2);

/** All fixtures of a league, round by round. With two legs the second half repeats the rounds with home and away swapped. */
export function leagueFixtures(players, legs = 2) {
  const first = roundRobin(players).map((f) => ({ round: f.round, home: f.a, away: f.b }));
  if (legs === 1) return first;
  const last = Math.max(0, ...first.map((f) => f.round));
  return [...first, ...first.map((f) => ({ round: f.round + last, home: f.away, away: f.home }))];
}

/** The same fixture? Two legs: home and away matter. One leg: either way round. */
export const sameFixture = (legs) => (m, home, away) => (legs === 1
  ? [m.home, m.away].sort().join('|') === [home, away].sort().join('|')
  : m.home === home && m.away === away);
