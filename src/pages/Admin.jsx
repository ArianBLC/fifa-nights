import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../lib/api.js';
import { buildPhased } from '../lib/phases.js';
import { toSections, MONTHS } from '../lib/live.js';
import { model } from '../data/model.js';

const PIN_KEY = 'fifa-admin-pin';
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const pairKey = (a, b) => [a, b].sort().join('|');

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
  const [tab, setTab] = useState('results');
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
        {[['results', 'Results'], ['groups', 'Groups'], ['night', 'Next night']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setMsg(null); }}>{label}</button>
        ))}
      </div>
      {msg && <div className={'admin-msg ' + (msg.ok ? 'ok' : 'bad')} role="status">{msg.text}</div>}
      {tab === 'results' && <Results data={data} act={act} busy={busy} goGroups={() => setTab('groups')} />}
      {tab === 'groups' && <Groups data={data} act={act} busy={busy} />}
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
function Results({ data, act, busy, goGroups }) {
  const built = useMemo(() => (data.tournament ? buildPhased(toSections(data)) : null), [data]);
  const [phase, setPhase] = useState(null);
  if (!built) {
    // the tournament that is currently on the site, read from the Excel file
    const file = model.live.find((x) => x.phased);
    const groups = file?.phased.phases[0].sections.map((s) => s.players);
    const ok = groups?.length === 2 && groups.every((g) => g?.length === 4);
    return (
      <div className="card">
        {ok ? (
          <>
            <h3>Tournament {file.number} ({file.month} {file.year})</h3>
            <p className="muted">Group A: {groups[0].join(', ')}<br />Group B: {groups[1].join(', ')}</p>
            <button className="admin-btn primary" disabled={busy}
              onClick={() => act('/api/tournament', 'POST', { number: file.number, year: file.year, month: file.month, groups: { A: groups[0], B: groups[1] } }, 'Ready. Enter scores below.')}>
              Use these groups and start
            </button>
            <p className="muted">Wrong groups? Change them in the Groups tab first.</p>
          </>
        ) : (
          <>
            <p className="muted">There is no tournament to continue. Create one first.</p>
            <button className="admin-btn primary" onClick={goGroups}>Create a tournament</button>
          </>
        )}
      </div>
    );
  }
  const shown = phase ?? built.current;
  const idOf = (p, g, a, b) => data.matches.find((m) => m.phase === p && m.group === g && pairKey(m.home, m.away) === pairKey(a, b))?.id;

  return (
    <>
      <p className="muted">{data.tournament.month} {data.tournament.year} · tournament {data.tournament.number} · {data.matches.length}/{built.expected} matches</p>
      <div className="admin-tabs small">
        {built.phases.map((p) => (
          <button key={p.phase} className={shown === p.phase ? 'on' : ''} onClick={() => setPhase(p.phase)}>Phase {p.phase}</button>
        ))}
      </div>
      {built.phases.find((p) => p.phase === shown).sections.map((s) => {
        const group = s.key.slice(-1).toUpperCase();
        return (
          <section className="card admin-sec" key={s.id}>
            <h3>{s.name} <span className="muted">· {s.label}</span></h3>
            {!s.players && <p className="muted">Decided when the previous phase is finished ({s.slots.join(', ')}).</p>}
            {s.players && <p className="muted">{s.players.join(' · ')}</p>}
            {s.players && s.fixtures.map((f) => (
              <Fixture key={`${f.a}|${f.b}`} f={f} busy={busy}
                onSave={(hg, ag) => act('/api/results', 'POST', { phase: s.phase, group, home: f.a, away: f.b, hg, ag }, `Saved ${f.a} ${hg}–${ag} ${f.b}`)}
                onRemove={() => window.confirm(`Remove ${f.a} vs ${f.b}?`) && act(`/api/results/${idOf(s.phase, group, f.a, f.b)}`, 'DELETE', null, 'Removed')} />
            ))}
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
    </>
  );
}

function Fixture({ f, busy, onSave, onRemove }) {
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

// ---------------------------------------------------------------- groups
function Groups({ data, act, busy }) {
  const t = data.tournament;
  const locked = !!data.matches.length;
  const nextNumber = Math.max(0, ...model.tournaments.map((x) => x.number), ...model.live.map((x) => x.number)) + 1;
  // Nothing in the API yet: start from the Excel tournament that is still in progress, if there is one.
  const file = t ? null : model.live.find((x) => x.phased);
  const fileGroups = file?.phased.phases[0].sections.map((s) => s.players);
  const [number, setNumber] = useState(String(t?.number ?? file?.number ?? nextNumber));
  const [month, setMonth] = useState(t ? t.month.toLowerCase() : file ? file.month.toLowerCase() : MONTHS[new Date().getMonth()]);
  const [year, setYear] = useState(String(t?.year ?? file?.year ?? new Date().getFullYear()));
  const [names, setNames] = useState(() => ({
    A: data.groups?.A ?? fileGroups?.[0] ?? ['', '', '', ''],
    B: data.groups?.B ?? fileGroups?.[1] ?? ['', '', '', ''],
  }));
  const setName = (g, i, v) => setNames((n) => ({ ...n, [g]: n[g].map((x, j) => (j === i ? v : x)) }));
  const body = () => ({
    number: Number(number), year: Number(year), month: cap(month),
    groups: { A: names.A.map((x) => x.trim()), B: names.B.map((x) => x.trim()) },
  });
  const submit = (e) => {
    e.preventDefault();
    if (t) act('/api/tournament', 'PUT', body(), 'Saved. Fixtures were regenerated from the new groups.');
    else act('/api/tournament', 'POST', body(), 'Tournament created. Add results in the Results tab.');
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>{t ? 'Edit groups' : 'Create the tournament'}</h3>
      {locked && <div className="admin-msg bad">Results have been entered, so the groups are locked. Remove all results (Results tab) to change them.</div>}
      <div className="admin-row">
        <label>No.<input className="admin-input" type="number" min="1" value={number} disabled={locked} onChange={(e) => setNumber(e.target.value)} /></label>
        <label>Month<select className="admin-input" value={month} disabled={locked} onChange={(e) => setMonth(e.target.value)}>
          {MONTHS.map((m) => <option key={m} value={m}>{cap(m)}</option>)}
        </select></label>
        <label>Year<input className="admin-input" type="number" value={year} disabled={locked} onChange={(e) => setYear(e.target.value)} /></label>
      </div>
      <datalist id="known-players">{model.allPlayers.map((p) => <option key={p} value={p} />)}</datalist>
      {['A', 'B'].map((g) => (
        <fieldset key={g} className="admin-group" disabled={locked}>
          <legend>Group {g}</legend>
          {names[g].map((n, i) => (
            <input key={i} className="admin-input" list="known-players" placeholder={`Player ${i + 1}`} autoCapitalize="words"
              value={n} onChange={(e) => setName(g, i, e.target.value.replace(/\s/g, ''))} />
          ))}
        </fieldset>
      ))}
      <p className="muted">Names must match the spelling used everywhere else (pick from the suggestions). Saving regenerates all fixtures.</p>
      {!locked && <button className="admin-btn primary" disabled={busy}>{t ? 'Save groups' : 'Create tournament'}</button>}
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
