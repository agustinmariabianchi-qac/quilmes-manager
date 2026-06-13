// Store global del save — GDD sección 3.
// Fase 5: integra financeEngine, transferEngine, trainingEngine e injuryEngine
// tras cada avance de jornada.

import { create } from 'zustand';
import type { Atributos, Jugador, Partido, SaveGame } from '../domain/types';
import { cargarMundoInicial } from '../data/loader';
import { generarFixture } from '../engine/tournamentEngine';
import { simularPartido, elegirOnce, type AlineacionEquipo } from '../engine/matchEngine';
import { crearRng } from '../engine/rng';
import { aplicarBalanceJornada } from '../engine/financeEngine';
import { procesarTransferencia as _procesarTransferencia } from '../engine/transferEngine';
import { avanzarSemana } from '../engine/trainingEngine';
import { procesarFatiga, procesarLesiones, recuperarJugadores } from '../engine/injuryEngine';
import {
  resolverFinTemporada as resolverFinTemporadaSeason,
  avanzarTemporada,
} from '../engine/seasonEngine';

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
   * Simula todos los partidos de jornadaActual+1 y aplica los engines de
   * management (fatiga, lesiones, finanzas, entrenamiento).
   * Si se pasan ids de titulares de Quilmes (exactamente 11), se usan para el
   * partido del club del jugador; en caso contrario se usa elegirOnce.
   */
  avanzarJornada: (titularesQuilmesIds?: string[]) => void;
  /**
   * Mueve un jugador entre equipos y ajusta presupuestos.
   * La UI debe validar el presupuesto antes de llamar.
   */
  realizarTransferencia: (
    jugadorId: string,
    equipoOrigenId: string,
    equipoDestinoId: string,
    monto: number,
  ) => void;
  /**
   * Cierra la temporada actual: resuelve ascensos/descensos y avanza al siguiente año.
   * Solo invocable cuando la temporada está terminada (jornadaActual >= jornadasTotales).
   */
  cerrarTemporada: () => void;
}

export const useGameStore = create<GameState>((set) => ({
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
      let titularesQuilmesEnPartido: string[] = [];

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
          titularesQuilmesEnPartido = manual.map((j) => j.id);
        } else {
          titularesLocal = elegirOnce(getPlantel(partido.localId));
          titularesVisitante = elegirOnce(getPlantel(partido.visitanteId));
          if (esQuilmes) {
            const tq =
              partido.localId === quilmesId ? titularesLocal : titularesVisitante;
            titularesQuilmesEnPartido = tq.map((j) => j.id);
          }
        }

        if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
          actualizados[partido.id] = {
            ...partido,
            jugado: true,
            golesLocal: titularesLocal.length < 11 ? 0 : 3,
            golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
            eventos: [],
          };
          continue;
        }

        const equipoLocal = save.equipos[partido.localId];
        const equipoVisitante = save.equipos[partido.visitanteId];
        const alineLocal: AlineacionEquipo = { equipo: equipoLocal, titulares: titularesLocal };
        const alineVisitante: AlineacionEquipo = {
          equipo: equipoVisitante,
          titulares: titularesVisitante,
        };

        actualizados[partido.id] = simularPartido({
          id: partido.id,
          competicionId: partido.competicionId,
          fecha: partido.fecha,
          local: alineLocal,
          visitante: alineVisitante,
          rng,
        });
      }

      // ── Save base con jornada y partidos actualizados ─────────────────────
      let nuevoSave: SaveGame = {
        ...save,
        jornadaActual: jornada,
        partidos: { ...save.partidos, ...actualizados },
      };

      // ── 1. Stats de temporada del partido de Quilmes ──────────────────────
      const partidoQuilmes = Object.values(actualizados).find(
        (p) => p.localId === quilmesId || p.visitanteId === quilmesId,
      );
      if (partidoQuilmes) {
        const jugadoresActualizados = { ...nuevoSave.jugadores };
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
              statsTemporada: {
                ...j.statsTemporada,
                amarillas: j.statsTemporada.amarillas + 1,
              },
            };
          } else if (evento.tipo === 'roja') {
            jugadoresActualizados[j.id] = {
              ...j,
              statsTemporada: { ...j.statsTemporada, rojas: j.statsTemporada.rojas + 1 },
            };
          }
        }
        nuevoSave = { ...nuevoSave, jugadores: jugadoresActualizados };
      }

      // ── 2. Fatiga del plantel de Quilmes ──────────────────────────────────
      const club = nuevoSave.equipos[quilmesId];
      const plantelIds = club?.jugadores ?? [];
      nuevoSave = {
        ...nuevoSave,
        jugadores: procesarFatiga(
          nuevoSave.jugadores,
          titularesQuilmesEnPartido,
          plantelIds,
        ),
      };

      // ── 3. Lesiones del partido de Quilmes ────────────────────────────────
      if (partidoQuilmes) {
        nuevoSave = procesarLesiones(nuevoSave, partidoQuilmes.eventos);
      }

      // ── 4. Recuperación semanal de lesionados ─────────────────────────────
      nuevoSave = {
        ...nuevoSave,
        jugadores: recuperarJugadores(nuevoSave.jugadores),
      };

      // ── 5. Balance financiero ─────────────────────────────────────────────
      nuevoSave = aplicarBalanceJornada(nuevoSave, jornada);

      // ── 6. Entrenamiento (cada 2 jornadas = 1 semana de desarrollo) ───────
      if (jornada % 2 === 0) {
        const rngTraining = crearRng(`${save.seed}:training:${jornada}`);
        nuevoSave = {
          ...nuevoSave,
          jugadores: avanzarSemana(nuevoSave.jugadores, plantelIds, rngTraining),
        };
      }

      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  realizarTransferencia: (jugadorId, equipoOrigenId, equipoDestinoId, monto) =>
    set((state) => {
      if (!state.save) return state;
      const newSave = _procesarTransferencia(
        state.save,
        jugadorId,
        equipoOrigenId,
        equipoDestinoId,
        monto,
      );
      autosave(newSave);
      return { save: newSave };
    }),

  cerrarTemporada: () =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      const comp = Object.values(save.competiciones)[0];
      if (!comp) return state;

      const rngCerrar = crearRng(`${save.seed}:cerrar:${save.temporadaActual}`);
      const { save: saveResuelto } = resolverFinTemporadaSeason(save, comp.id, rngCerrar);

      const rngAvanzar = crearRng(`${save.seed}:avanzar:${save.temporadaActual}`);
      const nuevoSave = avanzarTemporada(saveResuelto, rngAvanzar);

      autosave(nuevoSave);
      return { save: nuevoSave };
    }),
}));
