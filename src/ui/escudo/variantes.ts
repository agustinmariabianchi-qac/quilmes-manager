// Catálogo de variantes del escudo cervecero — la "base de datos" de diseños.
// El escudo evoluciona con los títulos ganados EN el juego: cada variante define
// el borde, el brillo y los adornos. Las estrellas se dibujan aparte (ver
// EscudoQuilmes.tsx): chicas para títulos locales, grandes para copas
// internacionales y una estrella especial por cada Intercontinental.
//
// Para agregar un diseño nuevo: sumar una entrada acá (ordenadas de mayor a
// menor exigencia) — el componente elige la primera cuyo requisito se cumpla.

export interface PalmaresEscudo {
  /** Títulos locales ganados en el juego (Apertura/Clausura de Primera). */
  locales: number;
  /** Copas internacionales ganadas (Libertadores / Sudamericana). */
  internacionales: number;
  /** Copas Intercontinentales (campeón del mundo). */
  mundiales: number;
}

export interface VarianteEscudo {
  id: string;
  nombre: string;
  /** Condición para lucir esta variante. */
  aplica: (p: PalmaresEscudo) => boolean;
  /** Color del borde del escudo. */
  borde: string;
  /** Color del glow alrededor (transparente = sin glow). */
  brillo: string;
  /** Laureles a los costados del escudo. */
  laureles: boolean;
}

const totales = (p: PalmaresEscudo) => p.locales + p.internacionales + p.mundiales;

export const VARIANTES_ESCUDO: VarianteEscudo[] = [
  {
    id: 'leyenda-mundial',
    nombre: 'Leyenda mundial',
    aplica: (p) => p.mundiales >= 1,
    borde: '#e8c44a',
    brillo: 'rgba(232, 196, 74, 0.55)',
    laureles: true,
  },
  {
    id: 'gloria-continental',
    nombre: 'Gloria continental',
    aplica: (p) => p.internacionales >= 1,
    borde: '#e8c44a',
    brillo: 'rgba(232, 196, 74, 0.35)',
    laureles: false,
  },
  {
    id: 'dinastia',
    nombre: 'Dinastía',
    aplica: (p) => totales(p) >= 4,
    borde: '#e8c44a',
    brillo: 'rgba(107, 184, 232, 0.3)',
    laureles: false,
  },
  {
    id: 'campeon',
    nombre: 'Campeón',
    aplica: (p) => totales(p) >= 1,
    borde: '#6bb8e8',
    brillo: 'rgba(107, 184, 232, 0.35)',
    laureles: false,
  },
  {
    id: 'clasico',
    nombre: 'Clásico cervecero',
    aplica: () => true,
    borde: '#c0c0c0',
    brillo: 'transparent',
    laureles: false,
  },
];

export function elegirVariante(p: PalmaresEscudo): VarianteEscudo {
  return VARIANTES_ESCUDO.find((v) => v.aplica(p)) ?? VARIANTES_ESCUDO[VARIANTES_ESCUDO.length - 1];
}
