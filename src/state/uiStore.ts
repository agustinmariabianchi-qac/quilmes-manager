// Estado efímero de UI (pantalla activa, selecciones). No se serializa en el save.

import { create } from 'zustand';

export type Pantalla =
  | 'titulo'
  | 'escritorio'
  | 'plantel'
  | 'tactica'
  | 'fixture'
  | 'tabla'
  | 'partido'
  | 'mercado'
  | 'finanzas'
  | 'cantera'
  | 'primera'
  | 'otras-ligas'
  | 'bandeja'
  | 'prensa'
  | 'scout'
  | 'simular-temporada'
  | 'campeones-historicos'
  | 'creditos'
  | 'guia';

interface UiState {
  pantalla: Pantalla;
  irA: (pantalla: Pantalla) => void;
  /** ID del partido que se muestra en MatchView. */
  partidoActualId: string | null;
  setPartidoActual: (id: string | null) => void;
  /** IDs de los 11 titulares elegidos en Táctica para el próximo partido. */
  alineacionManual: string[];
  setAlineacionManual: (ids: string[]) => void;
  /**
   * Placa de fin de temporada reabierta a mano desde el escritorio. La primera
   * vez la placa se muestra sola (save.resumenTemporada sin `visto`); este flag
   * es solo para volver a verla después.
   */
  resumenAbierto: boolean;
  setResumenAbierto: (abierto: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  pantalla: 'titulo',
  irA: (pantalla) => set({ pantalla }),
  partidoActualId: null,
  setPartidoActual: (id) => set({ partidoActualId: id }),
  alineacionManual: [],
  setAlineacionManual: (ids) => set({ alineacionManual: ids }),
  resumenAbierto: false,
  setResumenAbierto: (abierto) => set({ resumenAbierto: abierto }),
}));
