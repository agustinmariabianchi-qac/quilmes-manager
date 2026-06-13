// Motor de transferencias — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Jugador, SaveGame } from '../domain/types';
import type { Rng } from './rng';

export interface OfertaIA {
  jugadorId: string;
  equipoOfertanteId: string;
  monto: number;
}

/**
 * La IA genera ofertas por jugadores de Quilmes.
 * ~15 % de probabilidad por jugador por llamada.
 * Monto: 80-120 % del valorMercado, redondeado a miles.
 */
export function generarOfertasIA(save: SaveGame, rng: Rng): OfertaIA[] {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  if (!club) return [];

  const equiposRivales = Object.keys(save.equipos).filter((id) => id !== quilmesId);
  if (equiposRivales.length === 0) return [];

  const ofertas: OfertaIA[] = [];
  for (const jugadorId of club.jugadores) {
    const j = save.jugadores[jugadorId];
    if (!j) continue;
    if (!rng.chance(0.15)) continue;
    const factor = 0.8 + rng.next() * 0.4; // 80-120 %
    const monto = Math.round((j.valorMercado * factor) / 1000) * 1000;
    const ofertanteId = rng.pick(equiposRivales);
    ofertas.push({ jugadorId, equipoOfertanteId: ofertanteId, monto });
  }
  return ofertas;
}

/**
 * Mueve un jugador de equipoOrigen a equipoDestino y transfiere el monto
 * al equipo que vende (origen).
 * No valida presupuesto — la UI debe hacerlo antes de llamar.
 */
export function procesarTransferencia(
  save: SaveGame,
  jugadorId: string,
  equipoOrigenId: string,
  equipoDestinoId: string,
  monto: number,
): SaveGame {
  const origen = save.equipos[equipoOrigenId];
  const destino = save.equipos[equipoDestinoId];
  if (!origen || !destino || !save.jugadores[jugadorId]) return save;

  return {
    ...save,
    equipos: {
      ...save.equipos,
      [equipoOrigenId]: {
        ...origen,
        jugadores: origen.jugadores.filter((id) => id !== jugadorId),
        presupuesto: origen.presupuesto + monto,
      },
      [equipoDestinoId]: {
        ...destino,
        jugadores: [...destino.jugadores, jugadorId],
        presupuesto: destino.presupuesto - monto,
      },
    },
  };
}

/**
 * Lista jugadores de otros equipos cuyo valorMercado <= presupuesto de Quilmes,
 * ordenados de mayor a menor valor.
 */
export function buscarJugadoresDisponibles(
  save: SaveGame,
  presupuesto: number,
): { jugador: Jugador; equipoActualId: string }[] {
  const quilmesId = save.clubJugador;
  const resultado: { jugador: Jugador; equipoActualId: string }[] = [];

  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (equipoId === quilmesId) continue;
    for (const jugadorId of equipo.jugadores) {
      const j = save.jugadores[jugadorId];
      if (!j) continue;
      if (j.valorMercado <= presupuesto) {
        resultado.push({ jugador: j, equipoActualId: equipoId });
      }
    }
  }

  return resultado.sort((a, b) => b.jugador.valorMercado - a.jugador.valorMercado);
}
