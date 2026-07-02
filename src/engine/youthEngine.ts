// Motor de cantera / juveniles — GDD §13 (Fase 8).
// Cada temporada, todos los clubes producen una camada de juveniles (16-18) con
// stats bajos; al azar aparecen una o dos "joyas" con stats y potencial altos.
// El club decide si los suma al plantel o los descarta (en cualquier momento).
//
// Función pura: determinista por el Rng. Reutiliza la calibración y el
// generador de atributos de proceduralGen.

import type { Jugador, Posicion } from '../domain/types';
import type { Rng } from './rng';
import { generarAtributos, calcularMedia, type PerfilCategoria } from '../data/proceduralGen';
import { valorDesdeMedia } from './progressionEngine';
import nombres from '../../data/names/nombres.json';
import apellidos from '../../data/names/apellidos.json';
import regionales from '../../data/names/regionales.json';

/** Distribución de posiciones de una camada juvenil (ARQ es raro). */
const POSICIONES: { pos: Posicion; peso: number }[] = [
  { pos: 'ARQ', peso: 0.12 },
  { pos: 'DEF', peso: 0.34 },
  { pos: 'MED', peso: 0.34 },
  { pos: 'DEL', peso: 0.2 },
];

/** Probabilidad de que un juvenil sea "joya" (stats y potencial por encima de la media). */
const PROB_JOYA = 0.16;

function elegirPosicion(rng: Rng): Posicion {
  const r = rng.next();
  let acum = 0;
  for (const { pos, peso } of POSICIONES) {
    acum += peso;
    if (r <= acum) return pos;
  }
  return 'MED';
}

export function nombreProcedural(rng: Rng): string {
  const n = (nombres as string[])[Math.floor(rng.next() * (nombres as string[]).length)];
  const a = (apellidos as string[])[Math.floor(rng.next() * (apellidos as string[]).length)];
  return `${n} ${a}`;
}

type PoolRegional = { nombres: string[]; apellidos: string[] };
const POOLS_REGIONALES = regionales as Record<string, PoolRegional>;

/**
 * Nombre procedural sesgado a la región/liga del club del exterior (PLAN-EXTERIOR
 * §Sesión 6 / R4): Brasil usa nombres portugueses, Europa y Asia sus propios
 * pools; el resto (Sudamérica de habla hispana) cae al pool argentino por defecto.
 */
export function nombreProceduralRegion(
  rng: Rng,
  region: string | undefined,
  liga: string | undefined,
): string {
  let clave: string | null = null;
  if (liga === 'libertadores-brasil') clave = 'bra';
  else if (region === 'europa') clave = 'europa';
  else if (region === 'asia') clave = 'asia';

  const pool = clave ? POOLS_REGIONALES[clave] : null;
  if (!pool) return nombreProcedural(rng);

  const n = pool.nombres[Math.floor(rng.next() * pool.nombres.length)];
  const a = pool.apellidos[Math.floor(rng.next() * pool.apellidos.length)];
  return `${n} ${a}`;
}

export interface OpcionesCantera {
  equipoId: string;
  temporada: number;
  perfil: PerfilCategoria;
  rng: Rng;
  /** Cuántos juveniles produce el club esta temporada (default 3). */
  cantidad?: number;
}

/**
 * Genera la camada de juveniles de un club para una temporada. Ids estables del
 * estilo `${equipoId}-juv-${temporada}-${i}`. Los juveniles arrancan con stats
 * bajos salvo las joyas; todos traen `potencial` (techo de desarrollo) para que
 * el motor de progresión los haga crecer si juegan.
 */
export function generarCantera(opts: OpcionesCantera): Jugador[] {
  const { equipoId, temporada, perfil, rng } = opts;
  const cantidad = opts.cantidad ?? 3;
  const juveniles: Jugador[] = [];

  for (let i = 0; i < cantidad; i++) {
    const posicion = elegirPosicion(rng);
    const esJoya = rng.next() < PROB_JOYA;

    // Media objetivo: floja para el común, decente para la joya.
    const objetivo = esJoya
      ? Math.round(62 + rng.next() * 9) // 62-71
      : Math.round(47 + rng.next() * 10); // 47-57

    const atributos = generarAtributos({
      posicion,
      perfil,
      rng,
      ratingObjetivo: objetivo,
    });
    const media = calcularMedia(posicion, atributos);

    // Potencial: cuánto puede crecer si se desarrolla. Las joyas llegan más alto.
    const headroom = esJoya ? 12 + rng.next() * 14 : 5 + rng.next() * 11;
    const potencial = Math.min(88, Math.round(media + headroom));

    const edad = 16 + Math.floor(rng.next() * 3); // 16-18
    const nombre = nombreProcedural(rng);

    juveniles.push({
      id: `${equipoId}-juv-${temporada}-${i}`,
      nombre,
      posicion,
      edad,
      dorsal: 0, // se asigna al promoverlo
      nacionalidad: 'ARG',
      atributos,
      moral: 75,
      condicionFisica: 100,
      lesionado: { activa: false, semanasRestantes: 0 },
      contrato: {
        salarioSemanal: Math.max(250, Math.round(media * 8)),
        expiraTemporada: temporada + 3,
      },
      valorMercado: valorDesdeMedia(media),
      statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      esStatGenerado: true,
      potencial,
      esJuvenil: true,
    });
  }

  return juveniles;
}

/** ¿El juvenil es una joya? (media >= umbral). Útil para que la IA decida promoverlo. */
export function esPromesa(j: Jugador): boolean {
  return calcularMedia(j.posicion, j.atributos) >= 60 || (j.potencial ?? 0) >= 70;
}
