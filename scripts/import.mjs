// Reads every data/*.xlsx and writes src/data/generated.json
// Row format (first column): "Home HomeGoals AwayGoals Away", e.g. "Murat 3 1 Salman"
// Optional phased format: see README ("format: phases" + "# Phase 1 | Group A | names" header rows)
// File name format: "Fifa Tournement 3 (October 2026).xlsx"  -> number 3, month "October 2026"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';
import { buildPhased, DEFAULT_PHASES, MAX_PHASES } from '../src/lib/phases.js';
import { SETTING_KEYS, buildSchedule, parseSettings } from '../src/lib/schedule.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const outFile = path.join(root, 'src', 'data', 'generated.json');

const files = fs.readdirSync(dataDir).filter((f) => /\.xlsx$/i.test(f) && !f.startsWith('~$'));
const rowRe = /^\s*(\S+)\s+(\d+)\s+(\d+)\s+(\S+)\s*$/;
const nameRe = /(\d+)\s*\(\s*([A-Za-z]+)\s+(\d{4})\s*\)/;
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

const errors = [];
const scheduleWarnings = [];
const tournaments = [];

for (const file of files) {
  const m = file.match(nameRe);
  if (!m) { errors.push(`${file}: file name must look like "Fifa Tournement 3 (October 2026).xlsx"`); continue; }
  const number = Number(m[1]);
  const monthIdx = MONTHS.indexOf(m[2].toLowerCase());
  if (monthIdx < 0) { errors.push(`${file}: unknown month "${m[2]}"`); continue; }
  const year = Number(m[3]);
  const month = MONTHS[monthIdx][0].toUpperCase() + MONTHS[monthIdx].slice(1);

  const wb = XLSX.readFile(path.join(dataDir, file));
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
  const matches = [];
  // "phases" format: first row "format: phases", then header rows "# Phase 1 | Group A | Amir, Arian, ..."
  let format = 'league';
  let phaseCount = DEFAULT_PHASES; // "phases: 4" row
  const sections = [];
  let section = null;
  const settingRows = []; // optional timetable rows before the first "# Phase" row
  rows.forEach((r, i) => {
    // Accept either one cell "A 3 1 B" or separate cells A | 3 | 1 | B
    const cells = r.filter((c) => c !== null && String(c).trim() !== '');
    if (!cells.length) return;
    const text = cells.length === 1 ? String(cells[0]) : cells.join(' ');
    const fm = text.match(/^\s*format\s*:\s*(\S+)\s*$/i);
    if (fm && matches.length === 0 && !sections.length) {
      if (fm[1].toLowerCase() !== 'phases') errors.push(`${file} row ${i + 1}: unknown format "${fm[1]}" (only "phases" is supported; leave the row out for a normal league)`);
      else format = 'phases';
      return;
    }
    const sm = text.match(/^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/);
    if (format === 'phases' && !sections.length && sm) {
      const key = sm[1].toLowerCase();
      if (key === 'phases') {
        const n = Number(sm[2]);
        if (!Number.isInteger(n) || n < 1 || n > MAX_PHASES) errors.push(`${file} row ${i + 1}: "phases" must be a whole number from 1 to ${MAX_PHASES} (got "${sm[2]}")`);
        else phaseCount = n;
      } else if (SETTING_KEYS.includes(key)) settingRows.push({ key: sm[1], value: sm[2], row: i + 1 });
      else errors.push(`${file} row ${i + 1}: unknown setting "${sm[1]}" (use phases, ${SETTING_KEYS.join(', ')})`);
      return;
    }
    if (format === 'phases' && text.trim().startsWith('#')) {
      const parts = text.trim().replace(/^#\s*/, '').split('|').map((x) => x.trim());
      const pm = parts[0].match(/^phase\s+(\d+)$/i);
      if (!pm || !parts[1]) { errors.push(`${file} row ${i + 1}: header must look like "# Phase 1 | Group A | Amir, Arian, Murat, Salman" (got "${text}")`); section = null; return; }
      const players = parts[2] ? parts[2].split(/[,;]/).map((x) => x.trim()).filter(Boolean) : null;
      section = { phase: Number(pm[1]), name: parts[1], players, matches: [] };
      sections.push(section);
      return;
    }
    const mm = text.match(rowRe);
    if (!mm) { errors.push(`${file} row ${i + 1}: cannot read "${text}"`); return; }
    const match = { home: mm[1], away: mm[4], hg: Number(mm[2]), ag: Number(mm[3]) };
    if (format === 'phases') {
      if (!section) { errors.push(`${file} row ${i + 1}: match "${text}" comes before any "# Phase ..." header`); return; }
      section.matches.push(match);
    } else matches.push(match);
  });
  const base = { number, year, monthIdx, month, name: `Fifa tournament ${number} (${month} ${year})` };
  if (format === 'phases') {
    const ph = buildPhased(sections, { phases: phaseCount });
    ph.errors.forEach((e) => errors.push(`${file}: ${e}`));
    const { settings, errors: settingErrors } = parseSettings(settingRows);
    settingErrors.forEach((e) => errors.push(`${file}: ${e}`));
    if (settings) {
      Object.keys(settings.pins).forEach((p) => {
        if (ph.players.length && !ph.players.includes(p)) errors.push(`${file}: "always:" names ${p}, who is not in the tournament (${ph.players.join(', ')})`);
      });
      buildSchedule(ph, settings).warnings.forEach((w) => scheduleWarnings.push(`${file}: ${w}`));
    }
    tournaments.push({ ...base, format, phaseCount, sections, ...(settings ? { settings } : {}), matches: ph.matches.map(({ home, away, hg, ag }) => ({ home, away, hg, ag })), declared: ph.players });
  } else {
    tournaments.push({ ...base, matches });
  }
}

tournaments.sort((a, b) => a.number - b.number);

// --- sanity checks -------------------------------------------------------
const names = new Set();
tournaments.forEach((t) => { t.matches.forEach((x) => { names.add(x.home); names.add(x.away); }); (t.declared || []).forEach((p) => names.add(p)); });
const list = [...names];
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
const warnings = [...scheduleWarnings];
for (let i = 0; i < list.length; i++)
  for (let j = i + 1; j < list.length; j++)
    if (lev(list[i].toLowerCase(), list[j].toLowerCase()) <= 1)
      warnings.push(`Names "${list[i]}" and "${list[j]}" look almost identical - typo?`);

for (const t of tournaments) {
  if (t.format === 'phases') continue; // phased tournaments are validated by buildPhased
  const pc = new Map();
  t.matches.forEach((x) => {
    if (x.home === x.away) errors.push(`${t.name}: ${x.home} plays against themselves`);
    const k = [x.home, x.away].sort().join('|');
    pc.set(k, (pc.get(k) || 0) + 1);
  });
  const counts = new Set(pc.values());
  if (counts.size > 1) warnings.push(`${t.name}: pairs played an unequal number of times (${[...pc].filter(([, v]) => v !== [...counts][0]).map(([k, v]) => `${k.replace('|', ' vs ')} x${v}`).join(', ')})`);
}
for (let i = 1; i < tournaments.length; i++)
  if (tournaments[i].number === tournaments[i - 1].number) errors.push(`Tournament number ${tournaments[i].number} is used twice`);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
const avatarDir = path.join(root, 'public', 'avatars');
const avatars = fs.existsSync(avatarDir) ? fs.readdirSync(avatarDir) : [];
for (const n of list) if (!avatars.includes(`${n}.png`)) warnings.push(`No avatar found: public/avatars/${n}.png (initials will be shown)`);

if (errors.length) {
  console.error('IMPORT FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}
warnings.forEach((w) => console.warn('warning:', w));
tournaments.forEach((t) => { delete t.declared; });
fs.writeFileSync(outFile, JSON.stringify({ tournaments }, null, 2));
console.log(`Imported ${tournaments.length} tournaments, ${tournaments.reduce((s, t) => s + t.matches.length, 0)} matches, ${list.length} players -> src/data/generated.json`);
