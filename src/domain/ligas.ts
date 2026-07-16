// Metadata presentacional de las ligas del exterior — PLAN-EXTERIOR.md.
//
// Datos puros (sin imports) reutilizados por el motor (campeones del exterior),
// la pantalla Otras Ligas y las noticias del mundo. El slug de liga vive en
// `equipo.liga`; acá se le da nombre legible, región y orden.

/** Nombre legible por slug de liga del exterior. */
export const NOMBRE_LIGA: Record<string, string> = {
  'premier-league': 'Premier League',
  laliga: 'LaLiga',
  'serie-a': 'Serie A',
  bundesliga: 'Bundesliga',
  'ligue-1': 'Ligue 1',
  'liga-portugal': 'Liga Portugal',
  eredivisie: 'Eredivisie',
  'saudi-league': 'Saudi Pro League',
  'k-league': 'K League',
  csl: 'Superliga China',
  mls: 'MLS',
  libertadores: 'Copa Libertadores',
  'libertadores-brasil': 'Brasileirão',
  sudamericana: 'Copa Sudamericana',
};

/** Nombre legible de cada región. */
export const NOMBRE_REGION: Record<string, string> = {
  sudamerica: 'Sudamérica',
  europa: 'Europa',
  norteamerica: 'Norteamérica',
  asia: 'Asia',
};

/** Orden en que se muestran las regiones en la UI. */
export const ORDEN_REGION: string[] = ['europa', 'sudamerica', 'norteamerica', 'asia'];

/**
 * Ligas "top" (tier 1) cuyos campeones se anuncian en la bandeja como
 * "Noticias del mundo" al cerrar la temporada.
 */
export const LIGAS_TOP: string[] = [
  'premier-league',
  'laliga',
  'serie-a',
  'bundesliga',
  'ligue-1',
];

/** Nombre legible de una liga, con fallback al slug. */
export function nombreLiga(slug: string | undefined): string {
  if (!slug) return '';
  return NOMBRE_LIGA[slug] ?? slug;
}
