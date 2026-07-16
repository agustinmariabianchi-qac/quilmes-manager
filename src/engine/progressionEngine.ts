// Motor de progresión de jugadores — GDD §13 (Fase 8).
// Al cerrar la temporada, cada jugador sube o baja de nivel según:
//   1. Curva de edad: los pibes crecen, los veteranos se apagan.
//   2. Desempeño de la temporada: partidos, goles, asistencias (ofensivos) y
//      vallas invictas (defensivos). Solo el club del jugador acumula stats
//      individuales, así que el desempeño pesa sobre todo en el plantel propio;
//      el resto de la liga evoluciona por la curva de edad.
//   3. Un poco de ruido determinista (mismo seed → misma progresión).
// El crecimiento nunca supera el `potencial` del jugador (si está definido).
//
// Funciones puras: sin React, sin estado global. Determinista por el Rng.

import type { Atributos, Jugador, Posicion } from '../domain/types';
import type { Rng } from './rng';
import {
  PESOS_POSICION,
  ATRIBUTO_IRRELEVANTE,
  calcularMedia,
  type AtributoCampo,
} from '../data/proceduralGen';

// Calibración valor↔media de data/sources/fc26-calibration.json
// (rating = K·log10(valor) + C  →  valor = 10^((rating − C) / K)).
const VALOR_K = 14.5;
const VALOR_C = -8.0;

/** Valor de mercado coherente con una media dada (inverso de la calibración). */
export function valorDesdeMedia(media: number): number {
  const valor = Math.pow(10, (media - VALOR_C) / VALOR_K);
  return Math.max(25000, Math.round(valor / 1000) * 1000);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Delta de media por la curva de edad (puntos por temporada). Pico físico
 * ~24-27; antes se crece, después se decae. Es el componente que mueve a TODA
 * la liga aunque no haya stats individuales.
 */
export function deltaEdad(edad: number): number {
  if (edad <= 18) return 2.6;
  if (edad <= 20) return 2.0;
  if (edad <= 23) return 1.1;
  if (edad <= 27) return 0.2;
  if (edad <= 30) return -0.7;
  if (edad <= 33) return -1.6;
  return -2.6;
}

/**
 * Delta de media por desempeño de la temporada. Ofensivo (goles + asistencias)
 * para MED/DEL; defensivo (vallas invictas) para ARQ/DEF; los partidos jugados
 * suman para todos (rodaje). Devuelve 0 si no jugó. Tope ~+1.5.
 *
 * IMPORTANTE: solo el club del jugador acumula stats individuales, así que este
 * término solo mueve al plantel propio. Si pesa demasiado, Quilmes se dispara
 * por encima de toda la liga (que solo evoluciona por edad) y termina con un
 * plantel irreal. Por eso el aporte es moderado y con tope bajo.
 */
export function deltaDesempeno(j: Jugador): number {
  const s = j.statsTemporada;
  if (s.partidos <= 0) return 0;

  const rodaje = Math.min(1, s.partidos / 25) * 0.4; // hasta +0.4 por jugar seguido
  const aporte =
    j.posicion === 'DEL' || j.posicion === 'MED'
      ? s.goles * 0.10 + s.asistencias * 0.07
      : // ARQ / DEF: vallas invictas y, en menor medida, goles (pelota parada)
        (s.vallasInvictas ?? 0) * 0.10 + s.goles * 0.08;
  return Math.min(1.5, rodaje + aporte);
}

// Techo blando de progresión. Por encima de UMBRAL_FRENO el crecimiento se frena
// proporcionalmente y se anula del todo en TECHO_DURO. Ancla a los jugadores que
// no traen `potencial` explícito (planteles reales cargados de JSON, que NO tienen
// techo): sin esto un plantel entero escala a 90+ tras varias temporadas —irreal
// para un club que recién llega a Primera—. El declive por edad no se frena.
const UMBRAL_FRENO = 78;
const TECHO_DURO = 90;

function factorTechoBlando(media: number): number {
  if (media <= UMBRAL_FRENO) return 1;
  if (media >= TECHO_DURO) return 0;
  return (TECHO_DURO - media) / (TECHO_DURO - UMBRAL_FRENO);
}

/**
 * Progresa un jugador una temporada: combina edad + desempeño + ruido, respeta
 * el potencial como techo y recalcula el valor de mercado. NO envejece (de eso
 * se encarga avanzarTemporada); usa la edad vigente para la curva. Puro.
 */
export function progresarJugador(j: Jugador, rng: Rng): Jugador {
  // Las leyendas (Messi) no declinan: mantienen su media intacta hasta los 45.
  if (j.leyenda && j.edad < 45) return j;

  const mediaActual = calcularMedia(j.posicion, j.atributos);
  const ruido = (rng.next() - 0.5) * 0.8; // ±0.4
  let delta = deltaEdad(j.edad) + deltaDesempeno(j) + ruido;

  // El crecimiento se frena al acercarse al potencial; el declive no.
  if (delta > 0) {
    if (j.potencial !== undefined) {
      const margen = j.potencial - mediaActual;
      delta = margen <= 0 ? 0 : Math.min(delta, margen);
    }
    // Freno blando global: aplica también a jugadores sin `potencial` para que
    // nadie se dispare a 90+ acumulando temporadas buenas.
    delta *= factorTechoBlando(mediaActual);
  }

  if (Math.abs(delta) < 0.01) return j;

  const atributos = aplicarDeltaMedia(j.posicion, j.atributos, delta);
  const nuevaMedia = calcularMedia(j.posicion, atributos);
  return { ...j, atributos, valorMercado: valorDesdeMedia(nuevaMedia) };
}

/**
 * Desplaza en bloque los atributos relevantes de la posición para mover la media
 * ponderada ~`delta` (los pesos suman 1). Itera por si el clamp a [1,99] recorta.
 */
export function aplicarDeltaMedia(
  posicion: Posicion,
  atributos: Atributos,
  delta: number,
): Atributos {
  const pesos = PESOS_POSICION[posicion];
  const irrelevante = ATRIBUTO_IRRELEVANTE[posicion];
  const campos = (Object.keys(pesos) as AtributoCampo[]).filter((c) => c !== irrelevante);

  const valores: Record<string, number> = { ...atributos };
  let restante = delta;
  for (let i = 0; i < 8 && Math.abs(restante) > 0.05; i++) {
    let aplicado = 0;
    for (const campo of campos) {
      const antes = valores[campo];
      const despues = clamp(antes + restante, 1, 99);
      aplicado += (despues - antes) * (pesos[campo] ?? 0);
      valores[campo] = despues;
    }
    restante = delta - sumaPonderadaDesde(atributos, valores, campos, pesos);
    if (Math.abs(aplicado) < 0.01) break;
  }

  const out: Atributos = { ...atributos };
  for (const campo of campos) out[campo] = clamp(Math.round(valores[campo]), 1, 99);
  return out;
}

function sumaPonderadaDesde(
  base: Atributos,
  valores: Record<string, number>,
  campos: AtributoCampo[],
  pesos: Partial<Record<AtributoCampo, number>>,
): number {
  let suma = 0;
  for (const campo of campos) suma += (valores[campo] - base[campo]) * (pesos[campo] ?? 0);
  return suma;
}
