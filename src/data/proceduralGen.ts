// Generación procedural de atributos — GDD §12.
// Lee el perfil por posición de data/sources/fc26-calibration.json (categoría
// 'primera' o 'nacional') y muestrea cada atributo con la media/desvío reales.
// Si hay ratingObjetivo (Nacional, derivado del valor de mercado en
// transfermarkt), calibra los atributos para que la media ponderada por
// posición quede a ±1 del objetivo.
//
// Este módulo no tiene imports en runtime (solo tipos): así lo puede ejecutar
// Node directamente desde scripts/build-quilmes.ts además del bundle de Vite.

import type { Atributos, Posicion } from '../domain/types';
import type { Rng } from '../engine/rng';

export type AtributoCampo = keyof Atributos;

export interface PerfilAtributo {
  media: number;
  desvio: number;
  min: number;
  max: number;
}

/** Perfil de una posición en fc26-calibration.json ('ovr' aparte de los atributos). */
export interface PerfilPosicion {
  n: number;
  ovr: { media: number; desvio: number };
  ataque?: PerfilAtributo;
  defensa?: PerfilAtributo;
  pase?: PerfilAtributo;
  fisico?: PerfilAtributo;
  arquero?: PerfilAtributo;
}

export type CategoriaCalibracion = 'primera' | 'nacional';

export type PerfilCategoria = Record<Posicion, PerfilPosicion>;

/**
 * Pesos para la media derivada por posición (GDD §4.1: "media calculada según
 * posición, no se guarda"). Suman 1; el atributo irrelevante no pesa.
 */
export const PESOS_POSICION: Record<Posicion, Partial<Record<AtributoCampo, number>>> = {
  ARQ: { arquero: 0.55, defensa: 0.2, fisico: 0.15, pase: 0.1 },
  DEF: { defensa: 0.45, fisico: 0.25, pase: 0.2, ataque: 0.1 },
  MED: { pase: 0.35, ataque: 0.25, defensa: 0.2, fisico: 0.2 },
  DEL: { ataque: 0.45, fisico: 0.25, pase: 0.2, defensa: 0.1 },
};

/** Atributo que no aplica a la posición y queda en 1 (convención del converter FC26). */
export const ATRIBUTO_IRRELEVANTE: Record<Posicion, AtributoCampo> = {
  ARQ: 'ataque',
  DEF: 'arquero',
  MED: 'arquero',
  DEL: 'arquero',
};

/** Media ponderada por posición, redondeada. Es el "OVR" del juego. */
export function calcularMedia(posicion: Posicion, atributos: Atributos): number {
  const pesos = PESOS_POSICION[posicion];
  let suma = 0;
  for (const [campo, peso] of Object.entries(pesos)) {
    suma += atributos[campo as AtributoCampo] * peso;
  }
  return Math.round(suma);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Normal estándar vía Box-Muller sobre el Rng seedeado. */
function normalEstandar(rng: Rng): number {
  let u = 0;
  while (u === 0) u = rng.next(); // evita log(0)
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface OpcionesGeneracion {
  posicion: Posicion;
  /** Perfil de la categoría (calibracion.primera o calibracion.nacional). */
  perfil: PerfilCategoria;
  rng: Rng;
  /**
   * Media objetivo (Nacional: derivada del valor de mercado). Si está, los
   * atributos se desplazan en bloque para que calcularMedia ≈ objetivo (±1),
   * conservando la forma del perfil de la posición.
   */
  ratingObjetivo?: number;
}

/**
 * Genera los 5 atributos de un jugador muestreando N(media, desvío) por
 * atributo dentro de [min, max] del perfil real, y calibra al ratingObjetivo
 * si se pide. Determinista para un mismo Rng.
 */
export function generarAtributos(opts: OpcionesGeneracion): Atributos {
  const { posicion, perfil, rng, ratingObjetivo } = opts;
  const perfilPos = perfil[posicion];
  const irrelevante = ATRIBUTO_IRRELEVANTE[posicion];
  const campos = (Object.keys(PESOS_POSICION[posicion]) as AtributoCampo[]).filter(
    (c) => c !== irrelevante,
  );

  // 1. Muestreo dentro del rango observado en la calibración.
  const valores: Partial<Record<AtributoCampo, number>> = {};
  for (const campo of campos) {
    const p = perfilPos[campo];
    if (!p) throw new Error(`Perfil sin atributo '${campo}' para posición ${posicion}`);
    valores[campo] = clamp(p.media + p.desvio * normalEstandar(rng), p.min, p.max);
  }

  // 2. Calibración: desplazar en bloque hasta la media objetivo. Como los
  //    pesos suman 1, sumar delta a cada atributo mueve la media exactamente
  //    delta; se itera por si el clamp a [1, 99] recorta en los bordes.
  if (ratingObjetivo !== undefined) {
    const pesos = PESOS_POSICION[posicion];
    for (let i = 0; i < 8; i++) {
      let media = 0;
      for (const campo of campos) media += valores[campo]! * pesos[campo]!;
      const delta = ratingObjetivo - media;
      if (Math.abs(delta) < 0.25) break;
      for (const campo of campos) valores[campo] = clamp(valores[campo]! + delta, 1, 99);
    }
  }

  const atributos = { ataque: 1, defensa: 1, pase: 1, fisico: 1, arquero: 1 };
  for (const campo of campos) {
    atributos[campo] = clamp(Math.round(valores[campo]!), 1, 99);
  }
  return atributos;
}
