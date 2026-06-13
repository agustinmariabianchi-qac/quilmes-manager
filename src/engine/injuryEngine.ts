// Motor de lesiones y fatiga — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { EventoPartido, Jugador, SaveGame } from '../domain/types';

const FATIGA_TITULAR = 12; // puntos que pierde un titular por jornada
const FATIGA_DESCANSO = 8; // puntos que recupera quien no jugó
const SEMANAS_LESION_MIN = 2;
const SEMANAS_LESION_MAX = 6;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Aplica fatiga al plantel de Quilmes tras una jornada:
 * - Titulares: bajan FATIGA_TITULAR puntos de condicionFisica.
 * - No convocados / suplentes: suben FATIGA_DESCANSO puntos.
 * - Jugadores lesionados no cambian (ya están fuera).
 * No baja de 0 ni sube de 100.
 */
export function procesarFatiga(
  jugadores: Record<string, Jugador>,
  titularesIds: string[],
  plantelIds: string[],
): Record<string, Jugador> {
  const resultado = { ...jugadores };
  const titularesSet = new Set(titularesIds);

  for (const id of plantelIds) {
    const j = jugadores[id];
    if (!j || j.lesionado.activa) continue;

    if (titularesSet.has(id)) {
      resultado[id] = {
        ...j,
        condicionFisica: clamp(j.condicionFisica - FATIGA_TITULAR, 0, 100),
      };
    } else {
      resultado[id] = {
        ...j,
        condicionFisica: clamp(j.condicionFisica + FATIGA_DESCANSO, 0, 100),
      };
    }
  }

  return resultado;
}

/**
 * Activa lesión en los jugadores que tuvieron evento 'lesion' en el partido.
 * La duración (2-6 semanas) es determinista: se deriva del jugadorId
 * para no necesitar un Rng adicional en este paso.
 */
export function procesarLesiones(
  save: SaveGame,
  partidoEventos: EventoPartido[],
): SaveGame {
  const eventosLesion = partidoEventos.filter((e) => e.tipo === 'lesion');
  if (eventosLesion.length === 0) return save;

  const jugadoresActualizados = { ...save.jugadores };
  for (const evento of eventosLesion) {
    const j = jugadoresActualizados[evento.jugadorId];
    if (!j || j.lesionado.activa) continue;
    // Hash del id → duración reproducible sin seed extra
    const hash = evento.jugadorId
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const rango = SEMANAS_LESION_MAX - SEMANAS_LESION_MIN + 1;
    const duracion = SEMANAS_LESION_MIN + (hash % rango);
    jugadoresActualizados[evento.jugadorId] = {
      ...j,
      lesionado: { activa: true, semanasRestantes: duracion },
      condicionFisica: 0,
    };
  }

  return { ...save, jugadores: jugadoresActualizados };
}

/**
 * Reduce semanasRestantes en 1 para cada jugador lesionado del plantel.
 * Cuando llega a 0 desactiva la lesión y restaura condicionFisica a 30.
 */
export function recuperarJugadores(
  jugadores: Record<string, Jugador>,
): Record<string, Jugador> {
  const resultado = { ...jugadores };
  for (const [id, j] of Object.entries(jugadores)) {
    if (!j.lesionado.activa) continue;
    const restantes = j.lesionado.semanasRestantes - 1;
    if (restantes <= 0) {
      resultado[id] = {
        ...j,
        lesionado: { activa: false, semanasRestantes: 0 },
        condicionFisica: 30, // vuelve con baja condición — necesita recuperar
      };
    } else {
      resultado[id] = { ...j, lesionado: { activa: true, semanasRestantes: restantes } };
    }
  }
  return resultado;
}
