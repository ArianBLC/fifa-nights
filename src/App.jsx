import React, { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Tournaments from './pages/Tournaments.jsx';
import TournamentDetail from './pages/TournamentDetail.jsx';
import Players from './pages/Players.jsx';
import PlayerDetail from './pages/PlayerDetail.jsx';
import HallOfFame from './pages/HallOfFame.jsx';
import AllTime from './pages/AllTime.jsx';
import Trophies from './pages/Trophies.jsx';
import { model } from './data/model.js';
import { StatusBadge } from './components/ui.jsx';
import { useNightState } from './lib/useNight.js';
import { liveKind } from './lib/night.js';
import { fetchLive, liveSignature } from './lib/api.js';
import { store } from './data/liveStore.js';
import Admin from './pages/Admin.jsx';

const links = [
  ['/', 'Home', '🏠'], ['/tournaments', 'Tournaments', '🏟️'], ['/players', 'Players', '👥'],
  ['/all-time', 'All-time', '📊'], ['/hall-of-fame', 'Hall of Fame', '🏛️'], ['/trophies', 'Trophies', '🏆'],
];

// While a tournament is in progress, check every 30 s whether new results / a new next-night date
// were saved in the live API, or a newer build of the site was published.
function useNewVersion(active) {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const loaded = [...document.scripts].map((s) => s.src.match(/assets\/index-[\w-]+\.js/)?.[0]).find(Boolean);
    const check = async () => {
      const data = await fetchLive();
      if (data && liveSignature(data) !== store.sig) { setStale(true); return; }
      if (!loaded || import.meta.env.DEV) return;
      try {
        const html = await (await fetch(`${import.meta.env.BASE_URL}index.html?_=${Date.now()}`, { cache: 'no-store' })).text();
        const latest = html.match(/assets\/index-[\w-]+\.js/)?.[0];
        if (latest && latest !== loaded) setStale(true);
      } catch { /* offline: try again next time */ }
    };
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, [active]);
  return stale;
}

export default function App() {
  const [open, setOpen] = useState(false);
  const night = useNightState();
  const stale = useNewVersion(model.live.length > 0 && night === 'today'); // only poll on the night itself
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]); // close the mobile menu after navigating
  return (
    <>
      <nav>
        <div className="inner">
          <NavLink to="/" className="brand">⚽ FIFA Nights</NavLink>
          <button className={'menu-btn' + (open ? ' open' : '')} aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span /><span /><span />
          </button>
          <div className={'links' + (open ? ' open' : '')}>
            {model.live.map((t) => (
              <NavLink key={t.number} to={`/tournaments/${t.number}`} className={({ isActive }) => 'link live-link' + (isActive ? ' active' : '')}>
                <StatusBadge kind={liveKind(t, night)} small />
              </NavLink>
            ))}
            {links.map(([to, label, icon]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => 'link' + (isActive ? ' active' : '')}>
                <span className="ico">{icon}</span>{label}
              </NavLink>
            ))}
          </div>
        </div>
      </nav>
      {stale && <button className="update-bar" onClick={() => window.location.reload()}>🔄 New results available — tap to update</button>}
      {open && <div className="nav-backdrop" onClick={() => setOpen(false)} />}
      <div className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tournaments" element={<Tournaments />} />
          <Route path="/tournaments/:n" element={<TournamentDetail />} />
          <Route path="/players" element={<Players />} />
          <Route path="/players/:name" element={<PlayerDetail />} />
          <Route path="/all-time" element={<AllTime />} />
          <Route path="/hall-of-fame" element={<HallOfFame />} />
          <Route path="/trophies" element={<Trophies />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/head-to-head" element={<Navigate to="/players" replace />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </div>
    </>
  );
}
