// Store global del save — GDD sección 3.
// Fase 4: incluye generación de fixture, avance de jornada con alineación manual
// y autosave en localStorage.

import { create } from 'zustand';
import type { Atributos, Jugador, Partido, SaveGame } from '../domain/types';
import { cargarMundoInicial } from '../data/loader';
import { generarFixture } from '../engine/tournamentEngine';
import { simularPartido, elegirOnce, type AlineacionEquipo } from '../engine/matchEngine';
import { crearRng } from '../engine/rng';

const LS_KEY = 'quilmes-save';

export function crearSaveVacio(seed: string): SaveGame {
  return {
    version: '0.1.0',
    seed,
    fechaCreacion: new Date().toISOString(),
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: {},
    jugadores: {},
    competiciones: {},
    partidos: {},
    clubJugador: 'quilmes',
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

export function crearSaveInicial(seed: string): SaveGame {
  const mundo = cargarMundoInicial();
  const base: SaveGame = {
    ...crearSaveVacio(seed),
    equipos: mundo.equipos,
    jugadores: mundo.jugadores,
    competiciones: mundo.competiciones,
  };
  const partidos: Record<string, Partido> = {};
  for (const comp of Object.values(mundo.competiciones)) {
    for (const p of generarFixture(comp)) {
      partidos[p.id] = p;
    }
  }
  return { ...base, partidos };
}

function autosave(save: SaveGame): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(save));
  } catch {
    // localStorage puede estar lleno o deshabilitado; no rompemos el juego
  }
}

function cargarDesdeLocalStorage(): SaveGame | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const save = JSON.parse(raw) as SaveGame;
    // Save sin fixture (versión anterior): arrancar de cero
    if (Object.keys(save.partidos).length === 0) return null;
    return save;
  } catch {
    return null;
  }
}

interface GameState {
  save: SaveGame | null;
  nuevaPartida: (seed: string) => void;
  cargarSave: (save: SaveGame) => void;
  cargarDesdeLocalStorage: () => void;
  /** Edición manual desde PlayerEditor: pisa atributos y baja la bandera de generado. */
  editarAtributosJugador: (jugadorId: string, atributos: Atributos) => void;
  /**
   * Simula todos los partidos de jornadaActual+1.
   * Si se pasan ids de titulares de Quilmes (exactamente 11), se usan para el
   * partido del club del jugador; en caso contrario se usa elegirOnce.
   */
  avanzarJornada: (titularesQuilmesIds?: string[]) => void;
}

export const useGameStore = create<GameState>((set, get) => ({
  save: cargarDesdeLocalStorage(),

  nuevaPartida: (seed) => {
    const save = crearSaveInicial(seed);
    autosave(save);
    set({ save });
  },

  cargarSave: (save) => {
    autosave(save);
    set({ save });
  },

  cargarDesdeLocalStorage: () => {
    const save = cargarDesdeLocalStorage();
    if (save) set({ save });
  },

  editarAtributosJugador: (jugadorId, atributos) =>
    set((state) => {
      if (!state.save) return state;
      const jugador = state.save.jugadores[jugadorId];
      if (!jugador) return state;
      const newSave = {
        ...state.save,
        jugadores: {
          ...state.save.jugadores,
          [jugadorId]: { ...jugador, atributos, esStatGenerado: false },
        },
      };
      autosave(newSave);
      return { save: newSave };
    }),

  avanzarJornada: (titularesQuilmesIds?: string[]) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      const jornada = save.jornadaActual + 1;
      const rng = crearRng(`${save.seed}:${save.temporadaActual}:${jornada}`);
      const quilmesId = save.clubJugador;

      const partidosDeJornada = Object.values(save.partidos).filter(
        (p) => p.fecha === jornada && !p.jugado,
      );

      const actualizados: Record<string, Partido> = {};

      for (const partido of partidosDeJornada) {
        const esQuilmes =
          partido.localId === quilmesId || partido.visitanteId === quilmesId;
        const usarManual =
          esQuilmes && titularesQuilmesIds && titularesQuilmesIds.length === 11;

        const getPlantel = (equipoId: string): Jugador[] =>
          (save.equipos[equipoId]?.jugadores ?? [])
            .map((id) => save.jugadores[id])
            .filter((j): j is Jugador => Boolean(j));

        let titularesLocal: Jugador[];
        let titularesVisitante: Jugador[];

        if (usarManual) {
          const manual = titularesQuilmesIds!
            .map((id) => save.jugadores[id])
            .filter((j): j is Jugador => Boolean(j));
          if (partido.localId === quilmesId) {
            titularesLocal = manual;
            titularesVisitante = elegirOnce(getPlantel(partido.visitanteId));
          } else {
            titularesLocal = elegirOnce(getPlantel(partido.localId));
            titularesVisitante = manual;
          }
        } else {
          titularesLocal = elegirOnce(getPlantel(partido.localId));
          titularesVisitante = elegirOnce(getPlantel(partido.visitanteId));
        }

        if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
          actualizados[partido.id] = {
            ...partido,
            jugado: true,
            golesLocal: titularesLocal.length < 11 ? 0 : 3,
            golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
          };
          continue;
        }

        const equipoLocal = save.equipos[partido.localId];
        const equipoVisitante = save.equipos[partido.visitanteId];
        const alineLocal: AlineacionEquipo = { equipo: equipoLocal, titulares: titularesLocal };
        const alineVisitante: AlineacionEquipo = { equipo: equipoVisitante, titulares: titularesVisitante };

        actualizados[partido.id] = simularPartido({
          id: partido.id,
          competicionId: partido.competicionId,
          fecha: partido.fecha,
          local: alineLocal,
          visitante: alineVisitante,
          rng,
        });
      }

      const newSave: SaveGame = {
        ...save,
        jornadaActual: jornada,
        partidos: { ...save.partidos, ...actualizados },
      };
      autosave(newSave);

      // Actualizar stats de temporada de los jugadores del partido de Quilmes
      const partidoQuilmes = Object.values(actualizados).find(
        (p) => p.localId === quilmesId || p.visitanteId === quilmesId,
      );
      if (partidoQuilmes) {
        const jugadoresActualizados = { ...newSave.jugadores };
        for (const evento of partidoQuilmes.eventos) {
          const j = jugadoresActualizados[evento.jugadorId];
          if (!j) continue;
          if (evento.tipo === 'gol') {
            jugadoresActualizados[j.id] = {
              ...j,
              statsTemporada: { ...j.statsTemporada, goles: j.statsTemporada.goles + 1 },
            };
          } else if (evento.tipo === 'amarilla') {
            jugadoresActualizados[j.id] = {
              ...j,
              statsTemporada: { ...j.statsTemporada, amarillas: j.statsTemporada.amarillas + 1 },
            };
          } else if (evento.tipo === 'roja') {
            jugadoresActualizados[j.id] = {
              ...j,
              statsTemporada: { ...j.statsTemporada, rojas: j.statsTemporada.rojas + 1 },
            };
          }
        }
        const club = newSave.equipos[quilmesId];
        if (club) {
          for (const id of club.jugadores) {
            const j = jugadoresActualizados[id];
            if (j) {
              const jugoDe = titularesQuilmesIds?.includes(id)
                ? true
                : get().save?.jugadores[id] !== undefined;
              if (jugoDe && (partidoQuilmes.localId === quilmesId || partidoQuilmes.visitanteId === quilmesId)) {
                jugadoresActualizados[id] = {
                  ...j,
                  statsTemporada: { ...j.statsTemporada, partidos: j.statsTemporada.partidos },
                };
              }
            }
          }
        }
        newSave.jugadores = jugadoresActualizados;
      }

      autosave(newSave);
      return { save: newSave };
    }),
}));
