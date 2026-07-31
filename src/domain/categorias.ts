// Discriminadores de categoría — PLAN-EXTERIOR.md §2 (regla de oro).
//
// Los equipos del exterior viven en `save.equipos` solo para consulta y mercado:
// NO pertenecen a ninguna `Competicion`. Su `categoriaActual` lleva el prefijo
// universal `exterior-` (ej: `exterior-premier-league`), que jamás coincide con
// un `competicion.id`, así el rollover de temporada (seasonEngine) nunca los ve.
//
// Este es el ÚNICO lugar donde vive el string "exterior-": todos los filtros
// deben usar `esEquipoExterior` en vez de repetir el literal suelto.

import type { SaveGame } from './types';

/** Prefijo universal de la categoría de los equipos del exterior. */
export const PREFIJO_EXTERIOR = 'exterior-';

/**
 * True si la categoría corresponde a un equipo del exterior (liga internacional
 * cargada solo para consulta/mercado, sin competición ni ascensos/descensos).
 */
export function esEquipoExterior(categoriaActual: string | undefined): boolean {
  return (categoriaActual ?? '').startsWith(PREFIJO_EXTERIOR);
}

/**
 * True si `categoriaActual` corresponde a una `Competicion` real con fixture
 * (ej: Primera División, Primera Nacional). False para pools sin liga jugable
 * como "primera-b" (descenso de la Nacional: solo reserva de equipos IA, sin
 * tabla ni fixture — ver GDD.md "Categorías inferiores (nivel 3)").
 */
export function categoriaEsJugable(save: SaveGame, categoriaActual: string): boolean {
  return categoriaActual in save.competiciones;
}
