// Talks to the live-results worker (see worker/). The URL is public; writes need the PIN.
export const API = import.meta.env.VITE_API_URL || 'https://fifa-nights-api.fifa-nights.workers.dev';

/** One request. Throws an Error with the server's message on failure. */
export async function call(path, { method = 'GET', pin, body, ms = 15000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(`${API}${path}`, {
      method, cache: 'no-store', signal: ctl.signal,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(pin ? { 'X-Admin-Pin': pin } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The server did not answer in time');
    if (e instanceof TypeError) throw new Error('Could not reach the server. Check your connection.');
    throw e;
  } finally { clearTimeout(timer); }
}

/** Public live data, or null if the server cannot be reached (the site then uses the built data). */
export const fetchLive = (ms = 3500) => call('/api/live', { ms }).catch(() => null);

/** Changes whenever results or the next night change, so open pages can notice. */
export const liveSignature = (d) => (d ? `${d.updated}|${d.nextNight?.date}|${d.nextNight?.note}|${JSON.stringify(d.settings)}|${(d.archived || []).length}` : '');
