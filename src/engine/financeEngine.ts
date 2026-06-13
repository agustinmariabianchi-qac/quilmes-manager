// Motor de finanzas — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Equipo, Jugador, SaveGame } from '../domain/types';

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
 * Aplica el balance de una jornada al save:
 * - Descuenta sueldos semanales en jornadas impares (cada "semana" = 2 jornadas).
 * - Suma la taquilla si Quilmes jugó de local esa jornada.
 * Devuelve un nuevo save con el presupuesto actualizado.
 */
export function aplicarBalanceJornada(save: SaveGame, jornada: number): SaveGame {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  if (!club) return save;

  const sueldos =
    jornada % 2 === 1
      ? calcularSueldosSemana(save.jugadores, club.jugadores)
      : 0;

  const partido = Object.values(save.partidos).find(
    (p) =>
      p.fecha === jornada &&
      p.jugado &&
      (p.localId === quilmesId || p.visitanteId === quilmesId),
  );
  const esLocal = partido?.localId === quilmesId;
  const ingresos = partido ? calcularIngresosJornada(club, esLocal) : 0;

  return {
    ...save,
    equipos: {
      ...save.equipos,
      [quilmesId]: { ...club, presupuesto: club.presupuesto - sueldos + ingresos },
    },
  };
}
