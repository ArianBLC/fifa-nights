import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles.css';
import './trophies.css';
import { fetchLive, liveSignature } from './lib/api.js';
import { store } from './data/liveStore.js';

const root = createRoot(document.getElementById('root'));
root.render(<div className="container"><p className="muted" style={{ marginTop: 24 }}>Loading…</p></div>);

// Ask the live API first (short timeout, falls back to the built data), then load the app:
// everything else reads the data synchronously from data/model.js, which is evaluated by this import.
fetchLive().then((data) => {
  if (data) {
    store.live = data.tournament ? data : null; store.next = data.nextNight; store.sig = liveSignature(data);
    store.settings = data.settings || null; store.archived = data.archived || [];
  }
  return import('./App.jsx');
}).then(({ default: App }) => {
  // HashRouter works on static hosting without any server-side redirects.
  root.render(<HashRouter><App /></HashRouter>);
});
