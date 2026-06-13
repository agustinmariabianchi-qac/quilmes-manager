// Store global del save — GDD sección 3.
// Fase 1: el save nuevo carga el mundo desde /data (validado contra schema).

import { create } from 'zustand';
import type { Atributos, SaveGame } from '../domain/types';
import { cargarMundoInicial } from '../data/loader';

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
  return { ...crearSaveVacio(seed), equipos: mundo.equipos, jugadores: mundo.jugadores };
}

interface GameState {
  save: SaveGame | null;
  nuevaPartida: (seed: string) => void;
  cargarSave: (save: SaveGame) => void;
  /** Edición manual desde PlayerEditor: pisa atributos y baja la bandera de generado. */
  editarAtributosJugador: (jugadorId: string, atributos: Atributos) => void;
}

export const useGameStore = create<GameState>((set) => ({
  save: null,
  nuevaPartida: (seed) => set({ save: crearSaveInicial(seed) }),
  cargarSave: (save) => set({ save }),
  editarAtributosJugador: (jugadorId, atributos) =>
    set((state) => {
      if (!state.save) return state;
      const jugador = state.save.jugadores[jugadorId];
      if (!jugador) return state;
      return {
        save: {
          ...state.save,
          jugadores: {
            ...state.save.jugadores,
            [jugadorId]: { ...jugador, atributos, esStatGenerado: false },
          },
        },
      };
    }),
}));
