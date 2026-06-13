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
 * Ingresos estimados de la jornada.
 * Solo hay taquilla cuando Quilmes juega de local; el monto escala por hinchada
 * y por la asistencia estimada (porcentaje 0-100).
 */
export function calcularIngresosJornada(
  equipo: Equipo,
  esLocal: boolean,
  asistencia: number,
): number {
  if (!esLocal) return 0;
  const capacidadBase = 20_000;
  const precioEntrada = 2_500;
  const factorHinchada = 0.5 + (equipo.hinchada / 100) * 0.5; // 0.50 – 1.00
  const entradas = Math.floor(capacidadBase * factorHinchada * (asistencia / 100));
  return entradas * precioEntrada;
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
  const ingresos = partido ? calcularIngresosJornada(club, esLocal, 65) : 0;

  return {
    ...save,
    equipos: {
      ...save.equipos,
      [quilmesId]: { ...club, presupuesto: club.presupuesto - sueldos + ingresos },
    },
  };
}
