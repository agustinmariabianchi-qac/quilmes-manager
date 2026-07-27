// Forma (racha anímica) — GDD §8. A diferencia de la moral (reacciona al
// resultado del PARTIDO DE QUILMES únicamente), la forma se actualiza para
// TODOS los equipos con eventos registrados en la jornada: cada gol, cada
// asistencia, cada valla invicta y el resultado del partido suman o restan
// puntos al jugador que lo protagonizó; el resto del plantel decae hacia la
// base. Es un modificador chico y acotado (igual que moral y aura de leyenda):
// solo entra en matchEngine.factorEstado, nunca toca atributos.

import type { Jugador, Partido } from '../domain/types';

export const FORMA_BASE = 50;
export const UMBRAL_RACHA = 85;
export const UMBRAL_FRIO = 20;

const FORMA_GOL = 10;
const FORMA_ASISTENCIA = 6;
const FORMA_VALLA = 5;
const FORMA_VICTORIA = 3;
const FORMA_DERROTA = -4;
const FORMA_DECAIMIENTO = 3;

/** Forma de un jugador; default 50 para saves viejos de la beta sin el campo. */
export function formaDe(j: Jugador): number {
  return j.forma ?? FORMA_BASE;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Ids de un equipo tal como participaron en un partido, para la forma. */
export interface LadoForma {
  /** Todo el plantel del club (para decaer a los que no jugaron). */
  plantelIds: string[];
  /** Quienes efectivamente disputaron el partido (titulares + ingresados). */
  jugaronIds: string[];
}

/**
 * Actualiza la forma de ambos lados tras un partido jugado. Puro: no muta
 * `jugadores`, devuelve una copia con los deltas aplicados y clampeados 0-100.
 */
export function actualizarFormaPartido(
  jugadores: Record<string, Jugador>,
  partido: Partido,
  local: LadoForma,
  visitante: LadoForma,
): Record<string, Jugador> {
  const deltas = new Map<string, number>();
  const sumar = (id: string, delta: number) => deltas.set(id, (deltas.get(id) ?? 0) + delta);

  const resultado = (favor: number, contra: number): number =>
    favor > contra ? FORMA_VICTORIA : favor === contra ? 0 : FORMA_DERROTA;

  const deltaLocal = resultado(partido.golesLocal, partido.golesVisitante);
  const deltaVisitante = resultado(partido.golesVisitante, partido.golesLocal);
  for (const id of local.jugaronIds) sumar(id, deltaLocal);
  for (const id of visitante.jugaronIds) sumar(id, deltaVisitante);

  for (const evento of partido.eventos) {
    if (evento.tipo !== 'gol') continue;
    sumar(evento.jugadorId, FORMA_GOL);
    if (evento.asistenteId) sumar(evento.asistenteId, FORMA_ASISTENCIA);
  }

  // Valla invicta: solo suma para ARQ/DEF del lado que no recibió goles.
  if (partido.golesVisitante === 0) {
    for (const id of local.jugaronIds) {
      const j = jugadores[id];
      if (j && (j.posicion === 'ARQ' || j.posicion === 'DEF')) sumar(id, FORMA_VALLA);
    }
  }
  if (partido.golesLocal === 0) {
    for (const id of visitante.jugaronIds) {
      const j = jugadores[id];
      if (j && (j.posicion === 'ARQ' || j.posicion === 'DEF')) sumar(id, FORMA_VALLA);
    }
  }

  const jugaron = new Set([...local.jugaronIds, ...visitante.jugaronIds]);
  const decaer = new Set<string>();
  for (const id of local.plantelIds) if (!jugaron.has(id)) decaer.add(id);
  for (const id of visitante.plantelIds) if (!jugaron.has(id)) decaer.add(id);

  const actualizados = { ...jugadores };
  for (const [id, delta] of deltas) {
    const j = actualizados[id];
    if (!j || delta === 0) continue;
    actualizados[id] = { ...j, forma: clamp(formaDe(j) + delta, 0, 100) };
  }
  for (const id of decaer) {
    const j = actualizados[id];
    if (!j) continue;
    const actual = formaDe(j);
    const paso = Math.sign(FORMA_BASE - actual) * Math.min(FORMA_DECAIMIENTO, Math.abs(FORMA_BASE - actual));
    if (paso === 0) continue;
    actualizados[id] = { ...j, forma: clamp(actual + paso, 0, 100) };
  }

  return actualizados;
}
