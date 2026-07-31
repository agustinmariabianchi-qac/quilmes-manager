// Motor de finanzas — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Equipo, Jugador, SaveGame } from '../domain/types';
import { relacionHinchada } from './eventEngine';

/** Total semanal de sueldos del plantel activo. */
export function calcularSueldosSemana(
  jugadores: Record<string, Jugador>,
  plantelIds: string[],
): number {
  return plantelIds.reduce((total, id) => {
    const j = jugadores[id];
    return total + (j?.contrato.salarioSemanal ?? 0);
  }, 0);
}

/**
 * Recaudación de la jornada (taquilla + TV de local).
 * Solo hay ingresos cuando Quilmes juega de local. La moneda del juego es
 * compacta (sueldos de cientos a miles por semana, GDD §8), así que la taquilla
 * se modela como una recaudación directa EN ESA escala —no como entradas reales
 * por un precio realista, que descalibraba todo—. El monto escala con la
 * hinchada (el factor que separa clubes rentables de deficitarios) y con la
 * asistencia estimada (porcentaje 0-100).
 *
 * Calibrado para que un club de hinchada media-alta (Quilmes ~70) quede cerca
 * del break-even sobre la temporada: ~19 partidos de local ≈ ~19 semanas de
 * sueldo. Clubes con mucha hinchada ganan plata; los de poca, pierden.
 */
const RECAUDACION_LOCAL_BASE = 50_000;

export function calcularIngresosJornada(
  equipo: Equipo,
  esLocal: boolean,
  asistencia = 70,
): number {
  if (!esLocal) return 0;
  const factorHinchada = 0.4 + equipo.hinchada / 100; // 0.40 – 1.40
  return Math.round(RECAUDACION_LOCAL_BASE * factorHinchada * (asistencia / 100));
}

/**
 * Asistencia estimada (0-100) según el HUMOR de la tribuna con el DT
 * (flags.relacionHinchada, GDD §9) — distinto de `equipo.hinchada`, que es el
 * tamaño estructural de la masa societaria. Con la gente caliente el Centenario
 * se vacía; con la gente enamorada, se llena. Neutral (50) deja la asistencia
 * histórica del 70 % y no cambia un peso respecto de saves viejos.
 */
export function asistenciaPorHumor(relacionHinchada: number): number {
  // 50 – 90, con 70 exacto en el neutral: ni el DT más odiado se queda sin los
  // socios de toda la vida, ni el más querido llena una cancha infinita. Mover
  // el piso más abajo hundía la caja de una temporada mala hasta la quiebra.
  return Math.round(50 + relacionHinchada * 0.4);
}

/**
 * Ingresos semanales fijos: socios, patrocinadores y derechos de TV regionales.
 * Se acreditan una vez por "semana" (jornadas impares). Escala con la hinchada
 * del club (más hinchas → más socios y mejor contrato de sponsor).
 */
const SOCIOS_BASE = 15_000;

export function calcularIngresosSocios(equipo: Equipo): number {
  const factor = 0.3 + equipo.hinchada / 100; // 0.30 – 1.30
  return Math.round(SOCIOS_BASE * factor);
}

/**
 * Aplica el balance de una jornada al save:
 * - Descuenta sueldos semanales en jornadas impares (cada "semana" = 2 jornadas).
 * - Suma la taquilla si Quilmes jugó de local esa jornada.
 * Devuelve un nuevo save con el presupuesto actualizado.
 */
// ── Premios de playoff y liga (LPF) ──────────────────────────────────────────

import type { EtapaPlayoff } from './mensajesEngine';

const PREMIOS_PLAYOFF: Partial<Record<EtapaPlayoff, number>> = {
  clasificado: 400_000,
  octavos: 600_000,
  cuartos: 900_000,
  semifinal: 1_400_000,
  campeon: 3_000_000,
};

/**
 * Suma los premios de todas las etapas de playoff alcanzadas (acumulativos).
 * Clasificar + ganar cada ronda suman sus montos independientemente.
 */
export function calcularPremioPlayoff(etapasAlcanzadas: EtapaPlayoff[]): number {
  return etapasAlcanzadas.reduce((total, e) => total + (PREMIOS_PLAYOFF[e] ?? 0), 0);
}

/**
 * Premio por posición en la tabla anual combinada (liga).
 */
export function calcularPremioLiga(posicionAnual: number): number {
  if (posicionAnual === 1) return 2_000_000;
  if (posicionAnual <= 4) return 800_000;
  if (posicionAnual <= 8) return 400_000;
  return 0;
}

/**
 * Salario propuesto para renovar el contrato de un jugador.
 * El jugador exige un aumento del 12 % sobre su sueldo actual.
 * Se usa tanto en la UI como en gameStore para mantener consistencia.
 */
export function calcularSalarioRenovacion(salarioActual: number): number {
  return Math.round(salarioActual * 1.12);
}

export function aplicarBalanceJornada(save: SaveGame, jornada: number): SaveGame {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  if (!club) return save;

  const esSemana = jornada % 2 === 1;

  const sueldos = esSemana
    ? calcularSueldosSemana(save.jugadores, club.jugadores)
    : 0;

  // Ingresos fijos semanales (socios + patrocinadores + TV regional)
  const ingresosSocios = esSemana ? calcularIngresosSocios(club) : 0;

  const partido = Object.values(save.partidos).find(
    (p) =>
      p.fecha === jornada &&
      p.jugado &&
      (p.localId === quilmesId || p.visitanteId === quilmesId),
  );
  const esLocal = partido?.localId === quilmesId;
  const ingresos = partido
    ? calcularIngresosJornada(club, esLocal, asistenciaPorHumor(relacionHinchada(save)))
    : 0;

  return {
    ...save,
    equipos: {
      ...save.equipos,
      [quilmesId]: {
        ...club,
        presupuesto: club.presupuesto - sueldos + ingresos + ingresosSocios,
      },
    },
  };
}
