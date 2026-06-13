// Store global del save — GDD sección 3.
// Fase 0: solo el esqueleto del SaveGame; la lógica de juego llega en fases posteriores.

import { create } from 'zustand';
import type { SaveGame } from '../domain/types';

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

interface GameState {
  save: SaveGame | null;
  nuevaPartida: (seed: string) => void;
  cargarSave: (save: SaveGame) => void;
}

export const useGameStore = create<GameState>((set) => ({
  save: null,
  nuevaPartida: (seed) => set({ save: crearSaveVacio(seed) }),
  cargarSave: (save) => set({ save }),
}));
