// Estado efímero de UI (pantalla activa, selecciones). No se serializa en el save.

import { create } from 'zustand';

export type Pantalla =
  | 'escritorio'
  | 'plantel'
  | 'tactica'
  | 'fixture'
  | 'tabla'
  | 'partido'
  | 'mercado'
  | 'finanzas'
  | 'bandeja'
  | 'editor';

interface UiState {
  pantalla: Pantalla;
  irA: (pantalla: Pantalla) => void;
}

export const useUiStore = create<UiState>((set) => ({
  pantalla: 'escritorio',
  irA: (pantalla) => set({ pantalla }),
}));
