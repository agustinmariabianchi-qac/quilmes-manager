// Versión del juego, visible en la pantalla de título y usada en el reporte de bugs.
export const VERSION = '0.1.0';

export const TALLY_BUG_REPORT_URL = 'https://tally.so/r/rjWy1p';

export function buildBugReportUrl(temporada?: number, jornada?: number): string {
  const params = new URLSearchParams({ version: VERSION });
  if (temporada !== undefined) params.set('temporada', String(temporada));
  if (jornada !== undefined) params.set('jornada', String(jornada));
  return `${TALLY_BUG_REPORT_URL}?${params.toString()}`;
}
