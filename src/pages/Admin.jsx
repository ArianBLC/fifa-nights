import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { call } from '../lib/api.js';
import { buildPhased, DEFAULT_PHASES, MAX_PHASES } from '../lib/phases.js';
import { toSections, MONTHS, typeOf, phaseCountOf, legsOf } from '../lib/live.js';
import { leagueFixtures, leagueExpected, sameFixture } from '../lib/league.js';
import { standings } from '../lib/stats.js';
import { model, fileSettings } from '../data/model.js';
import { buildSchedule, parseSettingsInput } from '../lib/schedule.js';
import { downloadXlsx } from '../lib/export.js';

const PIN_KEY = 'fifa-admin-pin';
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const pairKey = (a, b) => [a, b].sort().join('|');
/** The phase structure of a phases tournament (null for a round-robin or when nothing is started). */
const builtOf = (data) => (data.tournament && typeOf(data) === 'phases' ? buildPhased(toSections(data), { phases: phaseCountOf(data) }) : null);

// ISO string <-> value of <input type="datetime-local"> (in the phone's own time zone)
const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function Admin() {
  const [pin, setPin] = useState(() => localStorage.getItem(PIN_KEY) || '');
  const [data, setData] = useState(null); // admin view from the API
  // the open tab lives in the URL (#/admin?tab=timetable), so a refresh keeps you where you were
  const [params, setParams] = useSearchParams();
  const tab = ['results', 'timetable', 'groups', 'night'].includes(params.get('tab')) ? params.get('tab') : 'results';
  const setTab = (k) => setParams(k === 'results' ? {} : { tab: k }, { replace: true });
  const [msg, setMsg] = useState(null); // { ok: bool, text }
  const [busy, setBusy] = useState(false);

  const signOut = useCallback(() => { localStorage.removeItem(PIN_KEY); setPin(''); setData(null); }, []);

  // one place for every request: shows the outcome, keeps the PIN only if the server accepted it
  const act = useCallback(async (path, method, body, okText) => {
    setBusy(true); setMsg(null);
    try {
      const res = await call(path, { method, pin, body });
      setData(res);
      if (okText) setMsg({ ok: true, text: okText });
      return res;
    } catch (e) {
      if (/PIN/.test(e.message)) signOut();
      setMsg({ ok: false, text: e.message });
      return null;
    } finally { setBusy(false); }
  }, [pin, signOut]);

  useEffect(() => { if (pin && !data) act('/api/admin', 'GET'); }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!pin || !data) {
    return <PinGate pin={pin} busy={busy} msg={msg} onSubmit={(p) => { localStorage.setItem(PIN_KEY, p); setPin(p); setData(null); setMsg(null); }} />;
  }

  return (
    <div className="admin">
      <h1 className="admin-title">Admin <button className="link-btn" onClick={signOut}>Sign out</button></h1>
      <div className="admin-tabs">
        {[['results', 'Results'], ['timetable', 'Timetable'], ['groups', 'Setup'], ['night', 'Night']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setMsg(null); }}>{label}</button>
        ))}
      </div>
      {msg && <div className={'admin-msg ' + (msg.ok ? 'ok' : 'bad')} role="status">{msg.text}</div>}
      {tab === 'results' && <Results data={data} act={act} busy={busy} goGroups={() => setTab('groups')} goTimetable={() => setTab('timetable')} />}
      {tab === 'timetable' && <Timetable data={data} act={act} busy={busy} />}
      {tab === 'groups' && <Setup data={data} act={act} busy={busy} />}
      {tab === 'night' && <Night data={data} act={act} busy={busy} />}
    </div>
  );
}

function PinGate({ pin, busy, msg, onSubmit }) {
  const [v, setV] = useState('');
  return (
    <form className="admin card" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
      <h2>Admin</h2>
      <p className="muted">Enter the admin PIN. It is remembered on this device.</p>
      <input className="admin-input" type="password" autoComplete="current-password" placeholder="PIN" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="admin-btn primary" disabled={busy || !v.trim()}>{busy ? 'Checking…' : 'Unlock'}</button>
      {pin && busy && <p className="muted">Checking the PIN…</p>}
      {msg && !msg.ok && <div className="admin-msg bad">{msg.text}</div>}
    </form>
  );
}

// ---------------------------------------------------------------- results
/** The timetable in force: the one set in admin, otherwise the rows of the Excel file with the same number. */
const settingsOf = (data) => data.settings ?? (data.tournament ? fileSettings(data.tournament.number) : null);

function Results(props) {
  return typeOf(props.data) === 'roundrobin' && props.data.tournament ? <LeagueResults {...props} /> : <PhasedResults {...props} />;
}

/** A round-robin league: every fixture round by round, the table on top. */
function LeagueResults({ data, act, busy }) {
  const legs = legsOf(data);
  const fixtures = useMemo(() => leagueFixtures(data.players, legs), [data.players, legs]);
  const same = sameFixture(legs);
  const expected = leagueExpected(data.players.length, legs);
  const table = useMemo(() => standings(data.matches, data.players), [data.matches, data.players]);
  const rounds = [...new Set(fixtures.map((f) => f.round))];
  const find = (f) => data.matches.find((m) => same(m, f.home, f.away));
  const firstOpen = fixtures.find((f) => !find(f));
  return (
    <>
      <p className="muted">{data.tournament.month} {data.tournament.year} · tournament {data.tournament.number} · round-robin{legs === 2 ? ', home and away' : ''} · {data.matches.length}/{expected} matches</p>
      {data.matches.length >= expected && <Finish data={data} settings={null} act={act} busy={busy} />}
      <section className="card">
        <h3>Table</h3>
        <table className="mini">
          <thead><tr><th>#</th><th className="left">Player</th><th>P</th><th>GD</th><th>Pts</th></tr></thead>
          <tbody>
            {table.map((r) => <tr key={r.player}><td>{r.pos}</td><td className="left">{r.player}</td><td>{r.p}</td><td>{r.gd > 0 ? `+${r.gd}` : r.gd}</td><td className="strong">{r.pts}</td></tr>)}
          </tbody>
        </table>
      </section>
      {rounds.map((r) => (
        <section className={'card admin-sec' + (firstOpen?.round === r ? ' next' : '')} key={r}>
          <h3>Round {r}{firstOpen?.round === r && <span className="admin-up">Up next</span>}</h3>
          {fixtures.filter((f) => f.round === r).map((f) => {
            const saved = find(f);
            return (
              <Fixture key={`${f.home}>${f.away}`} f={{ a: f.home, b: f.away, match: saved }} busy={busy}
                onSave={(hg, ag) => act('/api/results', 'POST', { home: f.home, away: f.away, hg, ag }, `Saved ${f.home} ${hg}–${ag} ${f.away}`)}
                onRemove={() => window.confirm(`Remove ${f.home} vs ${f.away}?`) && act(`/api/results/${saved.id}`, 'DELETE', null, 'Removed')} />
            );
          })}
        </section>
      ))}
      <section className="card">
        <h3>Recent changes</h3>
        {data.log?.length ? (
          <>
            <ul className="admin-log">
              {data.log.map((l) => <li key={l.ts + l.text}><span className="muted">{new Date(l.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> {l.text}</li>)}
            </ul>
            <button className="admin-btn" disabled={busy} onClick={() => act('/api/undo', 'POST', null, 'Undone')}>Undo last change</button>
          </>
        ) : <p className="muted">Nothing yet.</p>}
      </section>
      <Archive data={data} />
    </>
  );
}

function PhasedResults({ data, act, busy, goGroups, goTimetable }) {
  const built = useMemo(() => builtOf(data), [data]);
  const settings = settingsOf(data);
  const sch = useMemo(() => (built ? buildSchedule(built, settings) : null), [built, settings]);
  const [phase, setPhase] = useState(null);
  if (!built) {
    // the tournament that is currently on the site, read from the Excel file
    const file = model.live.find((x) => x.phased);
    const groups = file?.phased.phases[0].sections.map((s) => s.players);
    const ok = groups?.length === 2 && groups.every((g) => g?.length === 4);
    return (
      <>
        <div className="card">
          {ok ? (
            <>
              <h3>Tournament {file.number} ({file.month} {file.year})</h3>
              <p className="muted">Group A: {groups[0].join(', ')}<br />Group B: {groups[1].join(', ')}</p>
              <button className="admin-btn primary" disabled={busy}
                onClick={() => act('/api/tournament', 'POST', { type: 'phases', phases: file.phaseCount ?? DEFAULT_PHASES, number: file.number, year: file.year, month: file.month, groups: { A: groups[0], B: groups[1] } }, 'Ready. Enter scores below.')}>
                Use these groups and start
              </button>
              <p className="muted">Wrong groups? Change them in the Setup tab first.</p>
            </>
          ) : (
            <>
              <p className="muted">There is no tournament to continue. Create one first.</p>
              <button className="admin-btn primary" onClick={goGroups}>Create a tournament</button>
            </>
          )}
        </div>
        <Archive data={data} />
      </>
    );
  }
  const shown = phase ?? built.current;
  const ph = built.phases[shown - 1];
  const sp = sch.phases[shown - 1];
  const next = shown === built.current && ph.sections[0].players
    ? sp.slots.findIndex((slot) => slot.matches.some((m) => !m.f.match)) : -1;
  const idOf = (p, g, a, b) => data.matches.find((m) => m.phase === p && m.group === g && pairKey(m.home, m.away) === pairKey(a, b))?.id;

  return (
    <>
      <p className="muted">{data.tournament.month} {data.tournament.year} · tournament {data.tournament.number} · {data.matches.length}/{built.expected} matches</p>
      <TimetableLine settings={settings} fromAdmin={!!data.settings} goTimetable={goTimetable} />
      {built.status === 'done' && <Finish data={data} settings={settings} act={act} busy={busy} />}
      <div className="admin-tabs small">
        {built.phases.map((p) => (
          <button key={p.phase} className={shown === p.phase ? 'on' : ''} onClick={() => setPhase(p.phase)}>Phase {p.phase}</button>
        ))}
      </div>
      <Tables ph={ph} count={built.count} />
      {!ph.sections[0].players && <p className="muted">Decided when the previous phase is finished. The slots below show who will play where.</p>}
      {sp.slots.map((slot, k) => {
        const groups = [...new Set(slot.matches.map((m) => m.group))].join(' + ');
        return (
          <section className={'card admin-sec' + (k === next ? ' next' : '')} key={k}>
            <h3>
              {slot.time ? <>{slot.time} <span className="muted">to {slot.end}</span></> : <>Match {slot.n}</>}
              <span className="muted"> · {groups}</span>
              {k === next && <span className="admin-up">Up next</span>}
            </h3>
            {slot.matches.map((m) => {
              const group = m.group[0]; // "A1" -> "A", what the API expects
              const f = m.f;
              return (
                <Fixture key={`${f.a}|${f.b}`} f={f} room={m.station} busy={busy}
                  onSave={(hg, ag) => act('/api/results', 'POST', { phase: shown, group, home: f.a, away: f.b, hg, ag }, `Saved ${f.a} ${hg}–${ag} ${f.b}`)}
                  onRemove={() => window.confirm(`Remove ${f.a} vs ${f.b}?`) && act(`/api/results/${idOf(shown, group, f.a, f.b)}`, 'DELETE', null, 'Removed')} />
              );
            })}
          </section>
        );
      })}
      <section className="card">
        <h3>Recent changes</h3>
        {data.log?.length ? (
          <>
            <ul className="admin-log">
              {data.log.map((l) => <li key={l.ts + l.text}><span className="muted">{new Date(l.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> {l.text}</li>)}
            </ul>
            <button className="admin-btn" disabled={busy} onClick={() => act('/api/undo', 'POST', null, 'Undone')}>Undo last change</button>
          </>
        ) : <p className="muted">Nothing yet.</p>}
      </section>
      <Archive data={data} />
    </>
  );
}

/** One line saying whether a timetable is in force, and where it comes from. */
function TimetableLine({ settings, fromAdmin, goTimetable }) {
  if (!settings) {
    return <p className="muted">No timetable set. <button className="link-btn" onClick={goTimetable}>Set one</button></p>;
  }
  const pins = Object.entries(settings.pins || {}).map(([p, st]) => `${p} → ${st}`).join(', ');
  const parts = [
    settings.start && `${settings.start} start`,
    settings.game && `${settings.game} min games${settings.changeover ? ` + ${settings.changeover} min changeover` : ''}`,
    settings.stations?.length && `${settings.stations.length} room${settings.stations.length > 1 ? 's' : ''}`,
    pins,
  ].filter(Boolean);
  return <p className="muted">Timetable ({fromAdmin ? 'set in admin' : 'from the Excel file'}): {parts.join(' · ')}. <button className="link-btn" onClick={goTimetable}>Change</button></p>;
}

/** Small live table per group of the open phase. */
function Tables({ ph, count }) {
  const secs = ph.sections.filter((x) => x.table);
  if (!secs.length) return null;
  return (
    <section className="card">
      <h3>Tables</h3>
      <div className="admin-tables">
        {secs.map((x) => (
          <div key={x.id}>
            <b>{x.label}</b> <span className="muted">{x.played}/6</span>
            <table className="mini">
              <thead><tr><th>#</th><th className="left">Player</th><th>P</th><th>GD</th><th>Pts</th></tr></thead>
              <tbody>
                {x.table.map((r) => (
                  <tr key={r.player} className={x.played > 0 && ph.phase < count ? `z-${r.zone}${r.locked ? ' locked' : ''}` : ''}>
                    <td>{r.pos}</td><td className="left">{r.player}</td><td>{r.p}</td><td>{r.gd > 0 ? `+${r.gd}` : r.gd}</td><td className="strong">{r.pts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}

/** All 36 matches are in: download the Excel file and free the live slot (the results stay in the archive). */
function Finish({ data, settings, act, busy }) {
  const download = () => downloadXlsx(data, settings).catch((e) => window.alert(`Could not make the Excel file: ${e.message}`));
  const finish = async () => {
    if (!window.confirm('Finish this tournament?\n\nThe Excel file is downloaded first. The results stay on the site (archived) and the live slot is freed, so you can start the next tournament.')) return;
    try { await downloadXlsx(data, settings); } catch (e) { window.alert(`Could not make the Excel file, so nothing was changed: ${e.message}`); return; }
    act('/api/finish', 'POST', null, 'Finished. Put the downloaded Excel file in the data/ folder and commit it. Until then the site keeps the archived copy.');
  };
  return (
    <section className="card admin-finish">
      <h3>All matches are played 🎉</h3>
      <p className="muted">Finishing downloads the Excel file for <code>data/</code> and frees the slot for the next tournament. Nothing is lost: the site keeps an archived copy until the file is committed.</p>
      <div className="fx-actions">
        <button className="admin-btn" disabled={busy} onClick={download}>Download Excel only</button>
        <button className="admin-btn primary" disabled={busy} onClick={finish}>Finish and download</button>
      </div>
    </section>
  );
}

/** Finished tournaments kept by the API, each with its Excel file. */
function Archive({ data }) {
  const list = data.archived || [];
  if (!list.length) return null;
  return (
    <section className="card">
      <h3>Finished tournaments</h3>
      <p className="muted">Kept here until their Excel file is in <code>data/</code>. Download it again any time.</p>
      <ul className="admin-log">
        {list.map((a) => (
          <li key={a.tournament.number}>
            <span>Tournament {a.tournament.number} <span className="muted">({a.tournament.month} {a.tournament.year}) · {a.matches.length} matches</span></span>
            <button className="admin-btn" onClick={() => downloadXlsx(a, a.settings)}>Excel</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Fixture({ f, room, busy, onSave, onRemove }) {
  // The saved match may have been entered the other way round: show it in fixture order.
  const saved = f.match ? (f.match.home === f.a ? [f.match.hg, f.match.ag] : [f.match.ag, f.match.hg]) : null;
  const [h, setH] = useState(saved ? String(saved[0]) : '');
  const [a, setA] = useState(saved ? String(saved[1]) : '');
  useEffect(() => { setH(saved ? String(saved[0]) : ''); setA(saved ? String(saved[1]) : ''); }, [saved?.[0], saved?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const valid = /^\d{1,2}$/.test(h) && /^\d{1,2}$/.test(a);
  const dirty = !saved || String(saved[0]) !== h || String(saved[1]) !== a;
  const score = (value, set, label) => (
    <input className="score" type="number" inputMode="numeric" min="0" max="99" aria-label={label} value={value}
      disabled={f.placeholder} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} />
  );
  return (
    <div className={'fixture' + (saved ? ' done' : '')}>
      {room && <div className="fx-meta">📍 {room}</div>}
      <span className="who">{f.a}</span>
      {score(h, setH, `${f.a} goals`)}<span className="dash">–</span>{score(a, setA, `${f.b} goals`)}
      <span className="who right">{f.b}</span>
      <div className="fx-actions">
        {!f.placeholder && (
          <button className="admin-btn primary" disabled={busy || !valid || !dirty} onClick={() => onSave(Number(h), Number(a))}>
            {saved ? (dirty ? 'Update' : 'Saved ✓') : 'Save'}
          </button>
        )}
        {saved && <button className="admin-btn danger" disabled={busy} onClick={onRemove}>Remove</button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- timetable
function Timetable({ data, act, busy }) {
  const built = useMemo(() => builtOf(data), [data]);
  const fileLive = model.live.find((x) => x.phased);
  const fromFile = data.tournament ? fileSettings(data.tournament.number) : fileLive?.settings ?? null;
  const base = data.settings ?? fromFile;
  const players = built?.players?.length ? built.players : (fileLive?.players ?? []);

  const [start, setStart] = useState(base?.start ?? '');
  const [game, setGame] = useState(base?.game ? String(base.game) : '');
  const [changeover, setChangeover] = useState(base?.changeover ? String(base.changeover) : '');
  const [brk, setBrk] = useState(base?.break ? String(base.break) : '');
  const [stations, setStations] = useState((base?.stations ?? []).join(', '));
  const [pins, setPins] = useState(base?.pins ?? {});
  const [pairing, setPairing] = useState(base?.pairing ?? 'mixed');

  const names = stations.split(',').map((x) => x.trim()).filter(Boolean);
  const input = { start, game, changeover, break: brk, stations: names, always: pins, pairing };
  const parsed = useMemo(() => parseSettingsInput(input), [start, game, changeover, brk, stations, pins, pairing]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useMemo(() => (built && parsed.settings ? buildSchedule(built, parsed.settings) : null), [built, parsed]);
  const setPin = (player, station) => setPins((p) => { const n = { ...p }; if (station) n[player] = station; else delete n[player]; return n; });

  if (typeOf(data) === 'roundrobin' && data.tournament) {
    return <div className="card"><h3>Timetable</h3><p className="muted">Timetables with rooms are for phases tournaments. A round-robin is played in round order (see the Results tab).</p></div>;
  }

  return (
    <>
      <form className="card" onSubmit={(e) => { e.preventDefault(); act('/api/settings', 'POST', input, 'Timetable saved. The site follows it from now on.'); }}>
        <h3>Timetable</h3>
        <p className="muted">
          {data.settings ? 'Set in admin.' : fromFile ? 'Read from the Excel file. Saving here overrides it.' : 'No timetable yet.'} All fields are optional.
        </p>
        <div className="admin-row two">
          <label>First game<input className="admin-input" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Minutes per game<input className="admin-input" type="number" inputMode="numeric" min="1" placeholder="8" value={game} onChange={(e) => setGame(e.target.value)} /></label>
        </div>
        <div className="admin-row two">
          <label>Changeover (min)<input className="admin-input" type="number" inputMode="numeric" min="0" placeholder="7" value={changeover} onChange={(e) => setChangeover(e.target.value)} /></label>
          <label>Rest between phases (min)<input className="admin-input" type="number" inputMode="numeric" min="0" placeholder="60" value={brk} onChange={(e) => setBrk(e.target.value)} /></label>
        </div>
        <label className="admin-field">Rooms (stations), separated by commas
          <input className="admin-input" placeholder="Living room, Office" value={stations} onChange={(e) => setStations(e.target.value)} />
        </label>
        {names.length > 1 && (
          <label className="admin-field">Who plays at the same time
            <select className="admin-input" value={pairing} onChange={(e) => setPairing(e.target.value)}>
              <option value="mixed">One match of A next to one of B (each group's last round together)</option>
              <option value="group">Both matches of the same group</option>
            </select>
          </label>
        )}
        {names.length > 0 && players.length > 0 && (
          <fieldset className="admin-group">
            <legend>Always play in</legend>
            {players.map((pl) => (
              <label className="admin-pin" key={pl}>
                <span>{pl}</span>
                <select className="admin-input" value={pins[pl] ?? ''} onChange={(e) => setPin(pl, e.target.value)}>
                  <option value="">any room</option>
                  {names.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        {parsed.errors.map((er) => <div className="admin-msg bad" key={er}>{er}</div>)}
        <div className="fx-actions">
          <button type="button" className="admin-btn danger" disabled={busy || !data.settings}
            onClick={() => act('/api/settings', 'POST', { clear: true }, fromFile ? 'Removed. The Excel timetable applies again.' : 'Timetable removed.')}>
            {fromFile ? 'Use the Excel timetable' : 'Remove'}
          </button>
          <button className="admin-btn primary" disabled={busy || parsed.errors.length > 0}>Save timetable</button>
        </div>
      </form>

      <section className="card">
        <h3>Preview</h3>
        {!built && <p className="muted">Start the tournament to see the schedule here.</p>}
        {built && !parsed.settings && <p className="muted">Nothing to show yet: {parsed.errors.length ? 'fix the message above.' : 'fill in a start time and minutes per game.'}</p>}
        {preview && preview.phases.map((p) => (
          <div className="tt-prev" key={p.phase}>
            <b>Phase {p.phase}</b> <span className="muted">{p.start ? `${p.start} – ${p.end}` : ''}</span>
            {p.slots.map((sl) => (
              <div className="tt-prev-row" key={sl.n}>
                <span className="t">{sl.time ?? `#${sl.n}`}</span>
                <span className="muted g">{[...new Set(sl.matches.map((m) => m.group))].join('+')}</span>
                <span className="m">{sl.matches.map((m) => `${m.station ? `${m.station}: ` : ''}${m.f.a} v ${m.f.b}`).join('  ·  ')}</span>
              </div>
            ))}
          </div>
        ))}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- setup (type, groups / players)
const TYPE_LABELS = { phases: 'Phases (groups, then phases)', roundrobin: 'Round-robin (one league)' };

function Setup({ data, act, busy }) {
  const t = data.tournament;
  const [fresh, setFresh] = useState(false); // true: replacing the current tournament by a new one
  const locked = !!data.matches.length && !fresh;
  const nextNumber = Math.max(0, ...model.tournaments.map((x) => x.number), ...model.live.map((x) => x.number), ...(data.archived || []).map((x) => x.tournament.number), t?.number ?? 0) + 1;
  // Nothing in the API yet: start from the Excel tournament that is still in progress, if there is one.
  const file = t ? null : model.live.find((x) => x.phased);
  const fileGroups = file?.phased.phases[0].sections.map((x) => x.players);

  const [type, setType] = useState(typeOf(data) === 'roundrobin' && t ? 'roundrobin' : 'phases');
  const [number, setNumber] = useState(String(t?.number ?? file?.number ?? nextNumber));
  const [month, setMonth] = useState(t ? t.month.toLowerCase() : file ? file.month.toLowerCase() : MONTHS[new Date().getMonth()]);
  const [year, setYear] = useState(String(t?.year ?? file?.year ?? new Date().getFullYear()));
  const [phases, setPhases] = useState(String(t?.phases ?? file?.phaseCount ?? DEFAULT_PHASES));
  const [legs, setLegs] = useState(String(t?.legs ?? 2));
  const [names, setNames] = useState(() => ({
    A: data.groups?.A ?? fileGroups?.[0] ?? ['', '', '', ''],
    B: data.groups?.B ?? fileGroups?.[1] ?? ['', '', '', ''],
  }));
  const [players, setPlayers] = useState(() => (data.players?.length ? data.players : ['', '', '', '']));
  const setName = (g, i, v) => setNames((n) => ({ ...n, [g]: n[g].map((x, j) => (j === i ? v : x)) }));
  const setPlayer = (i, v) => setPlayers((p) => p.map((x, j) => (j === i ? v : x)));
  const clean = (v) => v.replace(/\s/g, '');

  const body = () => ({
    type, number: Number(number), year: Number(year), month: cap(month),
    ...(type === 'phases'
      ? { phases: Number(phases), groups: { A: names.A.map((x) => x.trim()), B: names.B.map((x) => x.trim()) } }
      : { legs: Number(legs), players: players.map((x) => x.trim()).filter(Boolean) }),
  });
  const startFresh = () => {
    setFresh(true); setNumber(String(nextNumber));
    setNames({ A: ['', '', '', ''], B: ['', '', '', ''] }); setPlayers(['', '', '', '']);
  };
  const cancelFresh = () => {
    setFresh(false); setNumber(String(t.number)); setYear(String(t.year)); setMonth(t.month.toLowerCase());
    setType(typeOf(data)); setPhases(String(t.phases ?? DEFAULT_PHASES)); setLegs(String(t.legs ?? 2));
    setNames({ A: data.groups?.A ?? ['', '', '', ''], B: data.groups?.B ?? ['', '', '', ''] }); setPlayers(data.players ?? ['', '', '', '']);
  };
  const submit = (e) => {
    e.preventDefault();
    if (fresh) {
      if (!window.confirm(`Throw away the ${data.matches.length} results of tournament ${t.number} and start a new tournament?\n\nThis cannot be undone. If tournament ${t.number} is finished, use Finish on the Results tab instead: it keeps the results.`)) return;
      act('/api/tournament', 'POST', { ...body(), reset: true }, 'New tournament created. Add results in the Results tab.').then((r) => r && setFresh(false));
      return;
    }
    if (t) act('/api/tournament', 'PUT', body(), 'Saved. Fixtures were regenerated.');
    else act('/api/tournament', 'POST', body(), 'Tournament created. Add results in the Results tab.');
  };
  const total = type === 'phases' ? Number(phases) * 12 : leagueExpected(players.filter((x) => x.trim()).length, Number(legs));

  return (
    <form className="card" onSubmit={submit}>
      <h3>{fresh ? 'Start a new tournament' : t ? 'Edit the tournament' : 'Create the tournament'}</h3>
      {locked && <div className="admin-msg bad">Results have been entered, so the setup is locked. Remove all results (Results tab) to change it.</div>}

      <fieldset className="admin-group" disabled={locked}>
        <legend>Type</legend>
        {Object.entries(TYPE_LABELS).map(([k, label]) => (
          <label className="admin-radio" key={k}>
            <input type="radio" name="type" value={k} checked={type === k} onChange={() => setType(k)} /> {label}
          </label>
        ))}
      </fieldset>

      <div className="admin-row">
        <label>No.<input className="admin-input" type="number" min="1" value={number} disabled={locked} onChange={(e) => setNumber(e.target.value)} /></label>
        <label>Month<select className="admin-input" value={month} disabled={locked} onChange={(e) => setMonth(e.target.value)}>
          {MONTHS.map((m) => <option key={m} value={m}>{cap(m)}</option>)}
        </select></label>
        <label>Year<input className="admin-input" type="number" value={year} disabled={locked} onChange={(e) => setYear(e.target.value)} /></label>
      </div>
      <datalist id="known-players">{model.allPlayers.map((p) => <option key={p} value={p} />)}</datalist>

      {type === 'phases' ? (
        <>
          <label className="admin-field">Number of phases (3 for the usual night)
            <select className="admin-input" value={phases} disabled={locked} onChange={(e) => setPhases(e.target.value)}>
              {Array.from({ length: MAX_PHASES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} phase{n > 1 ? 's' : ''} · {n * 12} matches</option>)}
            </select>
          </label>
          {['A', 'B'].map((g) => (
            <fieldset key={g} className="admin-group" disabled={locked}>
              <legend>Group {g}</legend>
              {names[g].map((n, i) => (
                <input key={i} className="admin-input" list="known-players" placeholder={`Player ${i + 1}`} autoCapitalize="words"
                  value={n} onChange={(e) => setName(g, i, clean(e.target.value))} />
              ))}
            </fieldset>
          ))}
        </>
      ) : (
        <>
          <label className="admin-field">Matches per pair
            <select className="admin-input" value={legs} disabled={locked} onChange={(e) => setLegs(e.target.value)}>
              <option value="2">Home and away (twice)</option>
              <option value="1">Once</option>
            </select>
          </label>
          <fieldset className="admin-group" disabled={locked}>
            <legend>Players ({players.filter((x) => x.trim()).length})</legend>
            {players.map((n, i) => (
              <div className="admin-player" key={i}>
                <input className="admin-input" list="known-players" placeholder={`Player ${i + 1}`} autoCapitalize="words"
                  value={n} onChange={(e) => setPlayer(i, clean(e.target.value))} />
                {players.length > 3 && <button type="button" className="admin-btn danger" aria-label={`Remove player ${i + 1}`} onClick={() => setPlayers((p) => p.filter((_, j) => j !== i))}>×</button>}
              </div>
            ))}
            {players.length < 12 && <button type="button" className="admin-btn" onClick={() => setPlayers((p) => [...p, ''])}>+ Add player</button>}
          </fieldset>
        </>
      )}
      <p className="muted">
        {total > 0 ? `${total} matches in total. ` : ''}Names must match the spelling used everywhere else (pick from the suggestions). Saving regenerates all fixtures.
      </p>
      {!locked && <button className={'admin-btn ' + (fresh ? 'danger' : 'primary')} disabled={busy}>{fresh ? 'Discard results and start' : t ? 'Save' : 'Create tournament'}</button>}
      {fresh && <button type="button" className="admin-btn" disabled={busy} onClick={cancelFresh}>Cancel</button>}
      {t && locked && <button type="button" className="admin-btn danger" disabled={busy} onClick={startFresh}>Discard these results and start a new tournament…</button>}
    </form>
  );
}

// ---------------------------------------------------------------- next night
function Night({ data, act, busy }) {
  const [when, setWhen] = useState(toLocalInput(data.nextNight?.date));
  const [note, setNote] = useState(data.nextNight?.note || '');
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); act('/api/next-night', 'POST', { date: new Date(when).toISOString(), note }, 'Next night saved'); }}>
      <h3>Next tournament night</h3>
      <p className="muted">Shown in the countdown on the home page. Uses this phone's time zone.</p>
      <input className="admin-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      <input className="admin-input" placeholder="Note (optional), e.g. Bring snacks" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="fx-actions">
        <button className="admin-btn primary" disabled={busy || !when}>Save date</button>
        <button type="button" className="admin-btn danger" disabled={busy || !data.nextNight?.date}
          onClick={() => { setWhen(''); setNote(''); act('/api/next-night', 'POST', { date: null }, 'Date cleared'); }}>Clear</button>
      </div>
    </form>
  );
}
