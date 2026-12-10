import test from 'node:test';
import assert from 'node:assert/strict';
import { exportRows, exportFileName } from '../src/lib/export.js';
import { parseSettings, SETTING_KEYS } from '../src/lib/schedule.js';
import { buildPhased } from '../src/lib/phases.js';

const state = {
  tournament: { number: 4, year: 2026, month: 'December' },
  groups: { A: ['Amir', 'Arian', 'Ozan', 'Salman'], B: ['Ito', 'Mehdi', 'Mehran', 'Murat'] },
  matches: [
    { id: 'a', phase: 1, group: 'A', home: 'Amir', away: 'Salman', hg: 2, ag: 1 },
    { id: 'b', phase: 1, group: 'B', home: 'Ito', away: 'Murat', hg: 0, ag: 0 },
  ],
};
const settings = { start: '13:00', startMin: 780, game: 8, changeover: 7, break: 60, stations: ['Living room', 'Office'], pins: { Amir: 'Living room' }, pairing: 'mixed' };

test('file name matches what the importer expects', () => {
  assert.equal(exportFileName(state), 'Fifa Tournement 4 (December 2026).xlsx');
});

test('rows: format line, timetable, group headers with players, then the matches', () => {
  const rows = exportRows(state, settings);
  assert.deepEqual(rows.slice(0, 8), [
    'format: phases', 'phases: 3', 'start: 13:00', 'game: 8', 'changeover: 7', 'break: 60', 'stations: Living room, Office', 'always: Amir = Living room',
  ]);
  assert.ok(rows.includes('# Phase 1 | Group A | Amir, Arian, Ozan, Salman'));
  assert.ok(rows.includes('# Phase 1 | Group B | Ito, Mehdi, Mehran, Murat'));
  assert.ok(rows.includes('Amir 2 1 Salman'));
  assert.ok(rows.includes('Ito 0 0 Murat'));
  assert.ok(rows.includes('# Phase 3 | Group B'));
  assert.deepEqual(exportRows(state, null).slice(0, 3), ['format: phases', 'phases: 3', '# Phase 1 | Group A | Amir, Arian, Ozan, Salman']);
});

test('the number of phases is exported, and only that many phases', () => {
  const rows = exportRows({ ...state, tournament: { ...state.tournament, phases: 2 } }, null);
  assert.equal(rows[1], 'phases: 2');
  assert.ok(rows.includes('# Phase 2 | Group B'));
  assert.ok(!rows.some((r) => r.startsWith('# Phase 3')));
});

test('a round-robin league exports as plain match rows (the format of tournaments 1-3)', () => {
  const league = {
    tournament: { number: 6, year: 2027, month: 'May', type: 'roundrobin', legs: 2 }, players: ['Amir', 'Ito', 'Murat'], groups: null,
    matches: [{ id: 'x', home: 'Amir', away: 'Ito', hg: 3, ag: 1 }, { id: 'y', home: 'Ito', away: 'Amir', hg: 0, ag: 0 }],
  };
  assert.deepEqual(exportRows(league, null), ['Amir 3 1 Ito', 'Ito 0 0 Amir']);
  assert.equal(exportFileName(league), 'Fifa Tournement 6 (May 2027).xlsx');
});

test('round trip: the exported rows read back as the same tournament (same parsing as scripts/import.mjs)', () => {
  const rows = exportRows(state, settings);
  const settingRows = []; const sections = []; let cur = null; let phaseCount = 3;
  rows.slice(1).forEach((text, i) => {
    const sm = text.match(/^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/);
    if (!sections.length && sm) {
      if (sm[1] === 'phases') { phaseCount = Number(sm[2]); return; }
      assert.ok(SETTING_KEYS.includes(sm[1]));
      settingRows.push({ key: sm[1], value: sm[2], row: i + 2 });
      return;
    }
    if (text.startsWith('#')) {
      const parts = text.replace(/^#\s*/, '').split('|').map((x) => x.trim());
      cur = { phase: Number(parts[0].match(/\d+/)[0]), name: parts[1], players: parts[2] ? parts[2].split(',').map((x) => x.trim()) : null, matches: [] };
      sections.push(cur); return;
    }
    const m = text.match(/^\s*(\S+)\s+(\d+)\s+(\d+)\s+(\S+)\s*$/);
    assert.ok(m, `unreadable row: ${text}`);
    cur.matches.push({ home: m[1], away: m[4], hg: Number(m[2]), ag: Number(m[3]) });
  });
  const back = parseSettings(settingRows);
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.settings, settings);
  const built = buildPhased(sections, { phases: phaseCount });
  assert.deepEqual(built.errors, []);
  assert.equal(built.matches.length, 2);
  assert.deepEqual(built.phases[0].sections[0].players, ['Amir', 'Arian', 'Ozan', 'Salman']);
});
