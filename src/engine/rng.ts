// Wrapper de seedrandom — GDD sección 2 y 15.
// Toda la aleatoriedad del juego pasa por acá: misma seed → misma partida.

import seedrandom from 'seedrandom';

export interface Rng {
  /** Número en [0, 1) */
  next(): number;
  /** Entero en [min, max] inclusive */
  int(min: number, max: number): number;
  /** true con probabilidad p */
  chance(p: number): boolean;
  /** Elemento al azar de un array (el array no puede estar vacío) */
  pick<T>(items: T[]): T;
}

export function crearRng(seed: string): Rng {
  const random = seedrandom(seed);
  return {
    next: () => random(),
    int: (min, max) => min + Math.floor(random() * (max - min + 1)),
    chance: (p) => random() < p,
    pick: (items) => items[Math.floor(random() * items.length)],
  };
}
