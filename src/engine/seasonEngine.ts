// Motor de temporada — GDD §7.
// Coordina la simulación jornada a jornada y la resolución al final de la
// temporada. Llama al matchEngine para cada partido; no tiene lógica propia
// de reglas (eso es del tournamentEngine y la config).

import type { Competicion, Equipo, Jugador, Partido } from '../domain/types';
import type { Rng } from './rng';
import { simularPartido, elegirOnce, type AlineacionEquipo } from './matchEngine';

/** Resultado de simular una jornada completa. */
export interface ResultadoJornada {
  partidosJugados: Partido[];
}

/**
 * Simula todos los partidos de una jornada específica.
 * Los partidos de Quilmes (esControladoPorJugador) también se simulan aquí;
 * en Fase 4 la UI los reemplazará por la alineación manual del jugador.
 */
export function avanzarJornada(
  jornada: number,
  fixture: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
): ResultadoJornada {
  const partidosJornada = fixture.filter((p) => p.fecha === jornada && !p.jugado);
  const jugados: Partido[] = [];

  for (const partido of partidosJornada) {
    const plantelLocal = (equipos[partido.localId]?.jugadores ?? [])
      .map((id) => jugadores[id])
      .filter(Boolean);
    const plantelVisitante = (equipos[partido.visitanteId]?.jugadores ?? [])
      .map((id) => jugadores[id])
      .filter(Boolean);

    const titularesLocal = elegirOnce(plantelLocal);
    const titularesVisitante = elegirOnce(plantelVisitante);

    if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
      // Forfait (plantel insuficiente): 0-3 contra quien no tiene plantel
      jugados.push({
        ...partido,
        jugado: true,
        golesLocal: titularesLocal.length < 11 ? 0 : 3,
        golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
      });
      continue;
    }

    const alineLocal: AlineacionEquipo = {
      equipo: equipos[partido.localId],
      titulares: titularesLocal,
    };
    const alineVisitante: AlineacionEquipo = {
      equipo: equipos[partido.visitanteId],
      titulares: titularesVisitante,
    };

    jugados.push(
      simularPartido({
        id: partido.id,
        competicionId: partido.competicionId,
        fecha: partido.fecha,
        local: alineLocal,
        visitante: alineVisitante,
        rng,
      }),
    );
  }

  return { partidosJugados: jugados };
}

/**
 * Simula toda la temporada: itera todas las jornadas del fixture y devuelve
 * la lista completa de partidos jugados. Útil para tests y para que la IA
 * avance temporadas cuando Quilmes no está en juego.
 */
export function simularTemporada(
  _competicion: Competicion,
  fixture: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
): Partido[] {
  const jornadasMax = Math.max(...fixture.map((p) => p.fecha), 0);
  const resultado: Partido[] = [];

  for (let j = 1; j <= jornadasMax; j++) {
    const { partidosJugados } = avanzarJornada(j, fixture, equipos, jugadores, rng);
    resultado.push(...partidosJugados);
  }

  return resultado;
}
