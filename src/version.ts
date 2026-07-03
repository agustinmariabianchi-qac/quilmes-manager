// Versión del juego, visible en la pantalla de título y usada en el reporte de bugs.
export const VERSION = '0.1.0';

// TODO: reemplazar por la URL real del formulario de Tally cuando esté creado.
export const TALLY_BUG_REPORT_URL = 'https://tally.so/r/XXXXX';

export function buildBugReportUrl(temporada?: number, jornada?: number): string {
  const params = new URLSearchParams({ version: VERSION });
  if (temporada !== undefined) params.set('temporada', String(temporada));
  if (jornada !== undefined) params.set('jornada', String(jornada));
  return `${TALLY_BUG_REPORT_URL}?${params.toString()}`;
}
