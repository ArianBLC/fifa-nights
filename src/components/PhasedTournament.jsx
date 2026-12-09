import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { model, nextNight } from '../data/model.js';
import { Avatar, LiveBadge, Pos, StandingsTable, StatusBadge, signed } from './ui.jsx';
import { useNightState } from '../lib/useNight.js';
import { formatNight, liveKind, statusLine } from '../lib/night.js';
import { Podium } from './TournamentCard.jsx';

/** Links to the player page when there is a profile; live-only players just get avatar + name. */
function Who({ name, size = 24, right }) {
  const inner = right
    ? <><span>{name}</span><Avatar name={name} size={size} /></>
    : <><Avatar name={name} size={size} /><span>{name}</span></>;
  return model.allPlayers.includes(name)
    ? <Link to={`/players/${encodeURIComponent(name)}`} className="player">{inner}</Link>
    : <span className="player">{inner}</span>;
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

/** Slot k = the k-th match of group A next to the k-th match of group B (no clock times). */
function Schedule({ p, current, live }) {
  const [a, b] = p.sections;
  const next = live && p.phase === current && a.players
    ? a.fixtures.findIndex((f, k) => !f.match || !b.fixtures[k].match) : -1;
  return (
    <div className="sched">
      <h3>Schedule</h3>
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
}

/** Table of one group. Groups that are not decided yet show the placeholders (1st A1 ...) with "-". */
function SectionCard({ s, phase, kind }) {
  const showZones = phase < 3 && s.played > 0;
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
    </div>
  );
}

function PhasePanel({ p, ph, live, kind }) {
  const played = p.sections.reduce((n, s) => n + s.played, 0);
  return (
    <section className="card">
      <div className="phase-head">
        <h2>Phase {p.phase}</h2>
        <span className="muted">{played}/12 matches</span>
      </div>
      <div className="phase-grid">
        {p.sections.map((s) => <SectionCard key={s.id} s={s} phase={p.phase} kind={kind} />)}
      </div>
      <Schedule p={p} current={ph.current} live={live} />
    </section>
  );
}

function Overall({ t, live }) {
  return (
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
  );
}

const TABS = ['1', '2', '3', 'overall'];

export default function PhasedTournament({ t }) {
  const ph = t.phased;
  const live = t.status === 'live';
  const played = t.matches.length;
  const night = useNightState();
  const kind = liveKind(t, night); // live | upcoming | paused | null (finished)

  // The open tab lives in the URL (?tab=2) so a link can point at it. Default: the running phase,
  // or the overall table once the tournament is finished.
  const [params, setParams] = useSearchParams();
  const fallback = live ? String(ph.current) : 'overall';
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : fallback;
  const pick = (v) => setParams(v === fallback ? {} : { tab: v }, { replace: true });
  const phase = ph.phases.find((p) => String(p.phase) === tab);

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

      <div className="pills" role="tablist" aria-label="Tournament sections">
        {ph.phases.map((p) => (
          <button key={p.phase} role="tab" aria-selected={tab === String(p.phase)} className={'pill' + (tab === String(p.phase) ? ' on' : '')} onClick={() => pick(String(p.phase))}>
            <span className="pill-top">
              Phase {p.phase}
              {p.state === 'done' && <i className="mark done">✓</i>}
              {p.state === 'live' && <i className={'mark dot' + (kind === 'live' ? ' hot' : '')} />}
            </span>
            <small>{p.sections.map((s) => s.label).join(' · ')}</small>
          </button>
        ))}
        <button role="tab" aria-selected={tab === 'overall'} className={'pill' + (tab === 'overall' ? ' on' : '')} onClick={() => pick('overall')}>
          <span className="pill-top">Overall{!live && <i className="mark done">🏆</i>}</span>
          <small>{live ? 'provisional' : 'final'}</small>
        </button>
      </div>

      {phase ? <PhasePanel p={phase} ph={ph} live={live} kind={kind} /> : <Overall t={t} live={live} />}
    </>
  );
}
