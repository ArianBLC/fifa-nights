// Turns a live tournament (the state kept by the API) into the rows of the Excel file the site reads,
// so a finished night can be dropped into data/ as it is. Pure logic: no xlsx / DOM in here.
import { buildPhased } from './phases.js';
import { GROUPS, toSections, typeOf, phaseCountOf } from './live.js';
import { settingsRows } from './schedule.js';

export const exportFileName = (state) => {
  const { number, month, year } = state.tournament;
  return `Fifa Tournement ${number} (${month} ${year}).xlsx`;
};

/** One string per row, in the format scripts/import.mjs reads. A round-robin league is just its match rows. */
export function exportRows(state, settings) {
  if (typeOf(state) === 'roundrobin') return state.matches.map((m) => `${m.home} ${m.hg} ${m.ag} ${m.away}`);
  const rows = ['format: phases', `phases: ${phaseCountOf(state)}`, ...settingsRows(settings)];
  const built = buildPhased(toSections(state), { phases: phaseCountOf(state) });
  for (const phase of built.phases) {
    phase.sections.forEach((s, i) => {
      const g = GROUPS[i];
      rows.push(`# Phase ${phase.phase} | Group ${g}${phase.phase === 1 ? ` | ${state.groups[g].join(', ')}` : ''}`);
      s.matches.forEach((m) => rows.push(`${m.home} ${m.hg} ${m.ag} ${m.away}`));
    });
  }
  return rows;
}

/** Downloads the .xlsx in the browser. SheetJS is loaded only now, so the rest of the site stays light. */
export async function downloadXlsx(state, settings) {
  const XLSX = (await import('xlsx')).default ?? (await import('xlsx'));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(exportRows(state, settings).map((r) => [r])), 'Sheet1');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = exportFileName(state);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
