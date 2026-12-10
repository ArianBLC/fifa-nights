import React from 'react';
import { nextNight } from '../data/model.js';
import { Pos, StatusBadge, signed } from './ui.jsx';
import Who from './Who.jsx';
import { useNightState } from '../lib/useNight.js';
import { formatNight, liveKind, statusLine } from '../lib/night.js';
import { leagueFixtures, sameFixture } from '../lib/league.js';

/** A round-robin league that is still being played (entered live from the admin page). */
export default function LiveLeague({ t }) {
  const night = useNightState();
  const kind = liveKind(t, night);
  const played = t.matches.length;
  const fixtures = leagueFixtures(t.players, t.legs);
  const same = sameFixture(t.legs);
  const rounds = [...new Set(fixtures.map((f) => f.round))];
  const find = (f) => t.matches.find((m) => same(m, f.home, f.away));

  return (
    <>
      <header className="tbanner" style={{ marginTop: 18, paddingBottom: 20 }}>
        <h1>Fifa tournament {t.number}</h1>
        <div className="tcard-date">{t.month} {t.year} · Round-robin{t.legs === 2 ? ', home and away' : ''}</div>
        <div className="tcard-icons">
          <span>👥 {t.players.length} players</span>
          <span>⚽ {played}/{t.expected} matches</span>
          <span>🥅 {t.goals} goals</span>
        </div>
        <div style={{ marginTop: 14 }}>
          <StatusBadge kind={kind} />
          <div className="muted" style={{ marginTop: 8 }}>
            {statusLine(t, kind)}
            {kind === 'upcoming' && night === 'before' ? ` · starts ${formatNight(nextNight.date)}` : ''}
          </div>
          <div className="progress"><div style={{ width: `${(played / t.expected) * 100}%` }} /></div>
        </div>
      </header>

      <section className="card">
        <h2>Table (provisional)</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th className="left">Player</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead>
            <tbody>
              {t.table.map((r) => (
                <tr key={r.player}>
                  <td><Pos n={r.pos} /></td><td className="left"><Who name={r.player} /></td>
                  <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td>{r.gf}</td><td>{r.ga}</td><td>{signed(r.gd)}</td><td className="strong">{r.pts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Matches</h2>
        {rounds.map((r) => (
          <div key={r}>
            <div className="round">Round {r}</div>
            {fixtures.filter((f) => f.round === r).map((f) => {
              const m = find(f);
              return (
                <div key={`${f.home}>${f.away}`} className={'fx' + (m ? ' played' : '')}>
                  <div className="fx-l"><Who name={f.home} size={22} right /></div>
                  <span className="fx-s">{m ? `${m.home === f.home ? m.hg : m.ag} – ${m.home === f.home ? m.ag : m.hg}` : 'vs'}</span>
                  <div className="fx-r"><Who name={f.away} size={22} /></div>
                </div>
              );
            })}
          </div>
        ))}
      </section>
    </>
  );
}
