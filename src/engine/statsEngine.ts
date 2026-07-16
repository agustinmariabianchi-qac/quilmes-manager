// Motor de estadísticas de torneo — goleadores, asistidores y vallas invictas.
// Computa todo desde los eventos de partido. Los partidos nuevos traen la
// asistencia resuelta en el evento (asistenteId) y el arquero real de cada lado
// (arqueroLocalId/arqueroVisitanteId); los de saves viejos caen a una heurística
// determinista (síntesis por seed y mejor arquero del plantel).

import type { Jugador, Partido, SaveGame } from '../domain/types';
import { calcularMedia } from '../data/proceduralGen';
import { crearRng } from './rng';

const PESO_ASISTENCIA: Record<string, number> = { MED: 1, DEL: 0.75, DEF: 0.35, ARQ: 0.05 };

/** Síntesis legada de asistencias para partidos sin asistenteId en los eventos. */
function elegirAsistenteLegado(
  participantesIds: string[],
  goleadorId: string,
  jugadores: Record<string, Jugador>,
  rng: ReturnType<typeof crearRng>,
): string | null {
  if (rng.next() >= 0.65) return null;
  const candidatos = participantesIds
    .filter((id) => id !== goleadorId && jugadores[id])
    .map((id) => jugadores[id]);
  if (candidatos.length === 0) return null;
  const pesos = candidatos.map(
    (j) => (PESO_ASISTENCIA[j.posicion] ?? 0.2) * (j.atributos.pase / 100 + 0.5),
  );
  const total = pesos.reduce((a, b) => a + b, 0);
  if (total <= 0) return candidatos[candidatos.length - 1].id;
  let r = rng.next() * total;
  for (let i = 0; i < candidatos.length; i++) {
    r -= pesos[i];
    if (r <= 0) return candidatos[i].id;
  }
  return candidatos[candidatos.length - 1].id;
}

export interface FilaGoleador {
  jugadorId: string;
  nombre: string;
  equipo: string;
  goles: number;
}

export interface FilaAsistidor {
  jugadorId: string;
  nombre: string;
  equipo: string;
  asistencias: number;
}

export interface FilaValla {
  jugadorId: string;
  nombre: string;
  equipo: string;
  vallasInvictas: number;
  pj: number;
}

export interface EstadisticasTorneo {
  goleadores: FilaGoleador[];
  asistidores: FilaAsistidor[];
  vallas: FilaValla[];
}

export function calcularEstadisticasTorneo(
  save: SaveGame,
  compId: string,
): EstadisticasTorneo {
  const partidos = Object.values(save.partidos).filter(
    (p) => p.competicionId === compId && p.jugado,
  );

  // Mapa inverso jugadorId → equipoId (O(total jugadores))
  const jugadorAEquipo = new Map<string, string>();
  for (const [eqId, equipo] of Object.entries(save.equipos)) {
    for (const jId of equipo.jugadores) {
      jugadorAEquipo.set(jId, eqId);
    }
  }

  const golesMap = new Map<string, number>();
  const asistMap = new Map<string, number>();
  const vallasMap = new Map<string, number>();
  const pjArqMap = new Map<string, number>();

  // Fallback para partidos viejos sin arquero persistido: el mejor arquero del
  // plantel (el que elegirOnce pondría de titular), no el primero del array.
  const findMejorArq = (equipoId: string): string | null => {
    const equipo = save.equipos[equipoId];
    if (!equipo) return null;
    const arqueros = equipo.jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j) && j.posicion === 'ARQ')
      .sort((a, b) => calcularMedia(b.posicion, b.atributos) - calcularMedia(a.posicion, a.atributos));
    return arqueros[0]?.id ?? null;
  };

  const arqueroDe = (partido: Partido, lado: 'local' | 'visitante'): string | null => {
    const persistido = lado === 'local' ? partido.arqueroLocalId : partido.arqueroVisitanteId;
    if (persistido) return persistido;
    return findMejorArq(lado === 'local' ? partido.localId : partido.visitanteId);
  };

  for (const partido of partidos) {
    // Rng legado: mismo seed que usaba la síntesis vieja, para que los partidos
    // ya jugados sin asistenteId sigan mostrando las mismas asistencias.
    const rngAsist = crearRng(`${save.seed}:asist:${partido.id}`);

    const participantesLocal = save.equipos[partido.localId]?.jugadores ?? [];
    const participantesVisitante = save.equipos[partido.visitanteId]?.jugadores ?? [];

    for (const ev of partido.eventos) {
      if (ev.tipo !== 'gol') continue;
      golesMap.set(ev.jugadorId, (golesMap.get(ev.jugadorId) ?? 0) + 1);

      if (ev.asistenteId !== undefined) {
        asistMap.set(ev.asistenteId, (asistMap.get(ev.asistenteId) ?? 0) + 1);
      } else if (partido.arqueroLocalId === undefined) {
        // Partido de save viejo (sin datos persistidos): síntesis legada con el
        // pool del equipo que anotó.
        const esLocal = participantesLocal.includes(ev.jugadorId);
        const pool = esLocal ? participantesLocal : participantesVisitante;
        const asistente = elegirAsistenteLegado(pool, ev.jugadorId, save.jugadores, rngAsist);
        if (asistente) {
          asistMap.set(asistente, (asistMap.get(asistente) ?? 0) + 1);
        }
      }
      // Partido nuevo sin asistenteId = gol sin asistencia (jugada individual).
    }

    // Vallas invictas: se acreditan al arquero que jugó el partido.
    const arqLocal = arqueroDe(partido, 'local');
    const arqVisitante = arqueroDe(partido, 'visitante');
    if (arqLocal) pjArqMap.set(arqLocal, (pjArqMap.get(arqLocal) ?? 0) + 1);
    if (arqVisitante) pjArqMap.set(arqVisitante, (pjArqMap.get(arqVisitante) ?? 0) + 1);
    if (partido.golesVisitante === 0 && arqLocal) {
      vallasMap.set(arqLocal, (vallasMap.get(arqLocal) ?? 0) + 1);
    }
    if (partido.golesLocal === 0 && arqVisitante) {
      vallasMap.set(arqVisitante, (vallasMap.get(arqVisitante) ?? 0) + 1);
    }
  }

  const toNombre = (id: string) => save.jugadores[id]?.nombre ?? id;
  const toEquipo = (id: string) => {
    const eqId = jugadorAEquipo.get(id) ?? '';
    return save.equipos[eqId]?.nombreCorto ?? save.equipos[eqId]?.nombre ?? eqId;
  };

  const goleadores: FilaGoleador[] = Array.from(golesMap.entries())
    .filter(([id]) => Boolean(save.jugadores[id]))
    .map(([id, goles]) => ({ jugadorId: id, nombre: toNombre(id), equipo: toEquipo(id), goles }))
    .sort((a, b) => b.goles - a.goles)
    .slice(0, 20);

  const asistidores: FilaAsistidor[] = Array.from(asistMap.entries())
    .filter(([id]) => Boolean(save.jugadores[id]))
    .map(([id, asistencias]) => ({
      jugadorId: id,
      nombre: toNombre(id),
      equipo: toEquipo(id),
      asistencias,
    }))
    .sort((a, b) => b.asistencias - a.asistencias)
    .slice(0, 20);

  const vallas: FilaValla[] = Array.from(vallasMap.entries())
    .filter(([id]) => Boolean(save.jugadores[id]))
    .map(([id, v]) => ({
      jugadorId: id,
      nombre: toNombre(id),
      equipo: toEquipo(id),
      vallasInvictas: v,
      pj: pjArqMap.get(id) ?? 0,
    }))
    .sort((a, b) => b.vallasInvictas - a.vallasInvictas)
    .slice(0, 20);

  return { goleadores, asistidores, vallas };
}
