import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';

describe('rng', () => {
  it('misma seed → misma secuencia (determinismo)', () => {
    const a = crearRng('quilmes');
    const b = crearRng('quilmes');
    for (let i = 0; i < 100; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('seeds distintas → secuencias distintas', () => {
    const a = crearRng('quilmes');
    const b = crearRng('cervecero');
    const iguales = Array.from({ length: 20 }, () => a.next() === b.next());
    expect(iguales.every(Boolean)).toBe(false);
  });

  it('int respeta los límites inclusive', () => {
    const rng = crearRng('limites');
    for (let i = 0; i < 1000; i++) {
      const n = rng.int(1, 99);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(99);
    }
  });
});
