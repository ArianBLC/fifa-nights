import React from 'react';
import { Link } from 'react-router-dom';
import { model, nextNight } from '../data/model.js';
import { Avatar, LiveBadge, Pos, StandingsTable, StatusBadge, signed } from './ui.jsx';
import { useNightState } from '../lib/useNight.js';
import { formatNight, liveKind, statusLine } from '../lib/night.js';
import { Podium } from './TournamentCard.jsx';

const STATE = { live: 'In progress', done: 'Done ✓' }; // not-started phases get no label: the dashed boxes already say it

/** Links to the player page when there is a profile; live-only players just get avatar + name. */
function Who({ name, size = 24, right }) {
  const inner = right
    ? <><span>{name}</span><Avatar name={name} size={size} /></>
    : <><Avatar name={name} size={size} /><span>{name}</span></>;
  return model.allPlayers.includes(name)
    ? <Link to={`/players/${encodeURIComponent(name)}`} className="player">{inner}</Link>
    : <span className="player">{inner}</span>;
}

function Fixture({ f }) {
  const m = f.match;
  if (f.placeholder) {
    return (
      <div className="fx pending">
        <div className="fx-l"><span className="code">{f.a}</span></div><span className="fx-s">vs</span><div className="fx-r"><span className="code">{f.b}</span></div>
      </div>
    );
  }
  const [home, away] = m ? [m.home, m.away] : [f.a, f.b];
  return (
    <div className={'fx' + (m ? ' played' : '')}>
      <div className="fx-l"><Who name={home} size={22} right /></div>
      <span className="fx-s">{m ? `${m.hg} – ${m.ag}` : 'vs'}</span>
      <div className="fx-r"><Who name={away} size={22} /></div>
    </div>
  );
}

/** One match in the schedule: names with avatars, "vs", or the score once it has been played. */
function MatchCard({ f, group }) {
  const m = f.match;
  const left = f.placeholder ? f.a : m ? m.home : f.a;
  const right = f.placeholder ? f.b : m ? m.away : f.b;
  const side = (name, flip) => (f.placeholder
    ? <span className="code">{name}</span>
    : <Who name={name} size={30} right={flip} />);
  return (
    <div className={'mcard' + (m ? ' played' : '')}>
      <div className="mcard-group">{group}</div>
      <div className="mcard-row">
        <div className="mcard-l">{side(left, true)}</div>
        <span className="mcard-s">{m ? `${m.hg} – ${m.ag}` : 'vs'}</span>
        <div className="mcard-r">{side(right, false)}</div>
      </div>
    </div>
  );
}

/** Match schedule: slot k = the k-th match of group A next to the k-th match of group B (no clock times). */
function Schedule({ ph, live }) {
  return (
    <>
      {ph.phases.map((p) => {
        const [a, b] = p.sections;
        const next = live && p.phase === ph.current && a.players
          ? a.fixtures.findIndex((f, k) => !f.match || !b.fixtures[k].match) : -1;
        return (
          <div key={p.phase} className="sched">
            <h3>Phase {p.phase} <span className="muted">· {a.label} and {b.label}</span></h3>
            {a.fixtures.map((f, k) => {
              const both = f.match && b.fixtures[k].match;
              return (
                <div key={k} className={'sl-row' + (both ? ' done' : '') + (k === next ? ' next' : '')}>
                  <div className="sl-n">
                    <b>{k + 1}</b>
                    {k === next && <span className="up">Up next</span>}
                  </div>
                  <div className="sl-pair">
                    <MatchCard f={f} group={a.label} />
                    <MatchCard f={b.fixtures[k]} group={b.label} />
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

/** Row 1: who is in the group, or where the players will come from. */
function FlowSection({ s }) {
  return (
    <div className={`fsec ${s.state}`}>
      <div className="fsec-head">
        <b>{s.label}</b>
        {STATE[s.state] && <span className="chip-s">{STATE[s.state]}</span>}
      </div>
      <div className="slots">
        {s.players
          ? s.players.map((p) => <div className="slot filled" key={p}><Who name={p} size={26} /></div>)
          : s.slots.map((x) => <div className="slot" key={x}><span className="code">{x}</span></div>)}
      </div>
    </div>
  );
}

/** Row 2: table + all fixtures. Phases that are not decided yet show "-" everywhere. */
function SectionCard({ s, phase, kind }) {
  const showZones = phase < 3 && s.played > 0;
  const rounds = [...new Set(s.fixtures.map((f) => f.round))];
  const rows = s.table || s.slots.map((code, i) => ({ pos: i + 1, player: null, code }));
  return (
    <div className={`fsec ${s.state}`}>
      <div className="fsec-head">
        <b>{s.label}</b>
        {s.state === 'live' && kind === 'live' ? <LiveBadge small /> : s.players && <span className="chip-s">{s.played}/6</span>}
      </div>
      <table className="mini">
        <thead><tr><th>#</th><th className="left">Player</th><th>P</th><th>GD</th><th>Pts</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.pos} className={showZones ? `z-${r.zone}${r.locked ? ' locked' : ''}` : ''}>
              <td><Pos n={r.pos} /></td>
              {r.player
                ? <><td className="left"><Who name={r.player} size={22} /></td><td>{r.p}</td><td>{signed(r.gd)}</td><td className="strong">{r.pts}</td></>
                : <><td className="left"><span className="code">{r.code}</span></td><td className="muted">-</td><td className="muted">-</td><td className="muted">-</td></>}
            </tr>
          ))}
        </tbody>
      </table>
      {rounds.map((rd) => (
        <div key={rd}>
          <div className="round">Round {rd}</div>
          {s.fixtures.filter((f) => f.round === rd).map((f, i) => <Fixture key={`${f.a}${f.b}${i}`} f={f} />)}
        </div>
      ))}
    </div>
  );
}

export default function PhasedTournament({ t }) {
  const ph = t.phased;
  const live = t.status === 'live';
  const played = t.matches.length;
  const night = useNightState();
  const kind = liveKind(t, night); // live | upcoming | paused | null (finished)
  return (
    <>
      <header className="tbanner" style={{ marginTop: 18, paddingBottom: live ? 20 : 0 }}>
        <h1>Fifa tournament {t.number}</h1>
        <div className="tcard-date">{t.month} {t.year}</div>
        <div className="tcard-icons">
          <span>👥 {t.players.length} players</span>
          <span>⚽ {played}/{ph.expected} matches</span>
          <span>🥅 {t.goals} goals</span>
        </div>
        {live ? (
          <div style={{ marginTop: 14 }}>
            <StatusBadge kind={kind} />
            <div className="muted" style={{ marginTop: 8 }}>
              {statusLine(t, kind)}
              {kind === 'upcoming' && night === 'before' ? ` · starts ${formatNight(nextNight.date)}` : ''}
            </div>
            <div className="progress"><div style={{ width: `${(played / ph.expected) * 100}%` }} /></div>
          </div>
        ) : <Podium t={t} scale={1.4} />}
      </header>

      <section className="card">
        <h2>Tournament flow</h2>
        <div className="flow">
          {ph.phases.map((p) => (
            <div key={p.phase} className={`fphase ${p.state}`}>
              <div className="fhead">
                <div><b>Phase {p.phase}</b> {STATE[p.state] && <span className="chip-s">{STATE[p.state]}</span>}</div>
              </div>
              {p.sections.map((s) => <FlowSection key={s.id} s={s} />)}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Tables and matches</h2>
        <div className="flow">
          {ph.phases.map((p) => (
            <div key={p.phase} className={`fphase ${p.state}`}>
              <div className="fhead"><b>Phase {p.phase}</b> {STATE[p.state] && <span className="chip-s">{STATE[p.state]}</span>}</div>
              {p.sections.map((s) => <SectionCard key={s.id} s={s} phase={p.phase} kind={kind} />)}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Match schedule</h2>
        <div className="muted" style={{ fontSize: '.85rem' }}>Both groups play at the same time: match 1 of A next to match 1 of B, and so on.</div>
        <Schedule ph={ph} live={live} />
      </section>

      <section className="card">
        <h2>{live ? 'Overall table (provisional)' : 'Final table'}</h2>
        <div className="muted" style={{ fontSize: '.85rem' }}>All matches of all phases summed.</div>
        {live ? (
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
        ) : <StandingsTable rows={t.table} />}
      </section>
    </>
  );
}
