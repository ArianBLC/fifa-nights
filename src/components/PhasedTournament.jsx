import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { model, nextNight } from '../data/model.js';
import { Avatar, LiveBadge, Pos, StandingsTable, StatusBadge, signed } from './ui.jsx';
import { useNightState } from '../lib/useNight.js';
import { formatNight, liveKind, statusLine } from '../lib/night.js';
import { buildSchedule, stationSlug } from '../lib/schedule.js';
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

/** A player as avatar with the name underneath (links to the profile when there is one). */
function Side({ name, code, win }) {
  if (code) return <div className="vs-side"><span className="code">{name}</span></div>;
  const inner = <><Avatar name={name} size={42} /><span>{name}</span></>;
  const cls = 'vs-side' + (win ? ' win' : '');
  return model.allPlayers.includes(name)
    ? <Link to={`/players/${encodeURIComponent(name)}`} className={cls}>{inner}</Link>
    : <div className={cls}>{inner}</div>;
}

/** One match: avatar + name, "vs" (or the score once played), avatar + name. */
function Cell({ m }) {
  if (!m) return <div className="vs-m empty">–</div>;
  const { f } = m;
  const played = f.match;
  const home = f.placeholder ? f.a : played ? played.home : f.a;
  const away = f.placeholder ? f.b : played ? played.away : f.b;
  return (
    <div className={'vs-m' + (played ? ' played' : '') + (f.placeholder ? ' pending' : '')}>
      <Side name={home} code={f.placeholder} win={played && played.hg > played.ag} />
      <span className="vs-mid">{played ? `${played.hg} – ${played.ag}` : 'vs'}</span>
      <Side name={away} code={f.placeholder} win={played && played.ag > played.hg} />
    </div>
  );
}

/** Which match goes in which column of a slot: its station, otherwise the next free column. */
function cellsFor(slot, cols) {
  const out = cols.map((col) => slot.matches.find((m) => m.station === col) || null);
  slot.matches.filter((m) => !m.station).forEach((m) => {
    const i = out.indexOf(null);
    if (i >= 0) out[i] = m;
  });
  return out;
}

/**
 * Timetable of one phase: a row per time slot, a column per station (or per group when no stations are set).
 * The room picture is shown once, at the top of its column.
 */
function Schedule({ sp, p, current, live, stations }) {
  const cols = stations || p.sections.map((x) => x.label);
  const next = live && p.phase === current && p.sections[0].players
    ? sp.slots.findIndex((slot) => slot.matches.some((m) => !m.f.match)) : -1;
  return (
    <div className="sched">
      <h3>Schedule</h3>
      <div className="tt" style={{ '--cols': cols.length }}>
        <div className="tt-head">
          <span />
          {cols.map((col) => (
            <div className="tt-col" key={col}>
              {stations
                ? (
                  <>
                    <span className="tt-room">
                      <img src={`${import.meta.env.BASE_URL}rooms/${stationSlug(col)}.webp`} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                    </span>
                    <b>{col}</b>
                  </>
                )
                : <b className="tt-tag">{col}</b>}
            </div>
          ))}
        </div>
        {sp.slots.map((slot, k) => {
          const done = slot.matches.every((m) => m.f.match);
          return (
            <div key={k} className={'tt-row' + (done ? ' done' : '') + (k === next ? ' next' : '')}>
              <div className="tt-time">
                <b>{slot.time || slot.n}</b>
                {slot.end && <small>to {slot.end}</small>}
                {stations && <span className="grp">{slot.matches[0].group}</span>}
                {k === next && <span className="up">Up next</span>}
              </div>
              {cellsFor(slot, cols).map((m, i) => <Cell key={i} m={m} />)}
            </div>
          );
        })}
      </div>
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

function PhasePanel({ p, sp, ph, live, kind, stations }) {
  const played = p.sections.reduce((n, s) => n + s.played, 0);
  return (
    <section className="card">
      <div className="phase-head">
        <h2>Phase {p.phase}</h2>
        <span className="muted">{sp.start ? `${sp.start} – ${sp.end} · ` : ''}{played}/12 matches</span>
      </div>
      <div className="phase-grid">
        {p.sections.map((s) => <SectionCard key={s.id} s={s} phase={p.phase} kind={kind} />)}
      </div>
      <Schedule sp={sp} p={p} current={ph.current} live={live} stations={stations} />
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
  const sched = useMemo(() => buildSchedule(ph, t.settings), [ph, t.settings]);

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

      {phase ? <PhasePanel p={phase} sp={sched.phases[phase.phase - 1]} ph={ph} live={live} kind={kind} stations={sched.stations} /> : <Overall t={t} live={live} />}
    </>
  );
}
