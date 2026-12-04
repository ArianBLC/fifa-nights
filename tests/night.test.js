import test from 'node:test';
import assert from 'node:assert/strict';
import { nightState, liveKind } from '../src/lib/night.js';

const night = '2026-12-12T13:00:00+01:00';
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h); // local time, like the viewer's clock

test('night state: before, today, after, no date', () => {
  const d = new Date(night);
  assert.equal(nightState(night, new Date(d.getFullYear(), d.getMonth(), d.getDate() - 3, 9)), 'before');
  assert.equal(nightState(night, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 5)), 'today'); // just after midnight
  assert.equal(nightState(night, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59)), 'today');
  assert.equal(nightState(night, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 1)), 'after');
  assert.equal(nightState('', at(2026, 12, 1)), 'tba');
  assert.equal(nightState(null, at(2026, 12, 1)), 'tba');
  assert.equal(nightState('garbage', at(2026, 12, 1)), 'tba');
});

test('a tournament is LIVE only on the day of the night', () => {
  const t = { status: 'live', matches: [] };
  assert.equal(liveKind(t, 'today'), 'live');
  assert.equal(liveKind(t, 'before'), 'upcoming');
  assert.equal(liveKind(t, 'after'), 'paused');
  assert.equal(liveKind({ ...t, matches: [{}] }, 'tba'), 'paused'); // started, no new date yet
  assert.equal(liveKind(t, 'tba'), 'upcoming');                      // not started, no date yet
  assert.equal(liveKind({ status: 'done', matches: [{}] }, 'today'), null);
});
