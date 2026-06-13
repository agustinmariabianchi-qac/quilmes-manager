// Motor de entrenamiento/desarrollo — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Atributos, Jugador } from '../domain/types';
import type { Rng } from './rng';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Avanza el desarrollo de los jugadores del plantel activo una semana:
 * - Jóvenes (<24): 8 % de prob. de subir 1 punto por atributo.
 * - Veteranos (>32): 4 % de prob. de bajar 1 punto por atributo.
 * - El arquero irrelevante a una posición (ej. campo) no sube/baja de 1.
 * - Rango siempre 1-99.
 * Solo toca los jugadores en plantelIds; los del resto del mundo quedan igual.
 */
export function avanzarSemana(
  jugadores: Record<string, Jugador>,
  plantelIds: string[],
  rng: Rng,
): Record<string, Jugador> {
  const resultado = { ...jugadores };

  for (const id of plantelIds) {
    const j = jugadores[id];
    if (!j) continue;

    const esJoven = j.edad < 24;
    const esVeterano = j.edad > 32;
    if (!esJoven && !esVeterano) continue;

    const atributos: Atributos = { ...j.atributos };
    const claves: (keyof Atributos)[] = ['ataque', 'defensa', 'pase', 'fisico', 'arquero'];

    for (const attr of claves) {
      if (esJoven && rng.chance(0.08)) {
        atributos[attr] = clamp(atributos[attr] + 1, 1, 99);
      } else if (esVeterano && rng.chance(0.04)) {
        atributos[attr] = clamp(atributos[attr] - 1, 1, 99);
      }
    }

    resultado[id] = { ...j, atributos };
  }

  return resultado;
}
