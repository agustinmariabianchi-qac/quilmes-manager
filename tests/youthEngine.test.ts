// Tests Fase 8 — youthEngine: generación de camadas juveniles.

import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import { cargarCalibracion } from '../src/data/loader';
import { calcularMedia } from '../src/data/proceduralGen';
import { generarCantera, esPromesa } from '../src/engine/youthEngine';

const perfil = cargarCalibracion('nacional');

function camada(seed: string, cantidad = 3) {
  return generarCantera({
    equipoId: 'quilmes',
    temporada: 2027,
    perfil,
    rng: crearRng(seed),
    cantidad,
  });
}

describe('generarCantera', () => {
  it('genera la cantidad pedida de juveniles válidos', () => {
    const juv = camada('c1', 4);
    expect(juv).toHaveLength(4);
    for (const j of juv) {
      expect(j.edad).toBeGreaterThanOrEqual(16);
      expect(j.edad).toBeLessThanOrEqual(18);
      expect(j.esJuvenil).toBe(true);
      expect(j.potencial).toBeGreaterThan(0);
      expect(j.id).toContain('quilmes-juv-2027');
      expect(j.valorMercado).toBeGreaterThan(0);
    }
  });

  it('el potencial es >= la media actual (techo de desarrollo)', () => {
    for (const j of camada('c2', 6)) {
      expect(j.potencial!).toBeGreaterThanOrEqual(calcularMedia(j.posicion, j.atributos));
    }
  });

  it('ids estables y sin colisión dentro de una camada', () => {
    const ids = camada('c3', 5).map((j) => j.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('es determinista: misma seed → misma camada', () => {
    expect(camada('det', 4)).toEqual(camada('det', 4));
  });

  it('sobre muchas temporadas aparece al menos una promesa', () => {
    let promesas = 0;
    for (let i = 0; i < 40; i++) {
      promesas += camada(`joya-${i}`, 3).filter(esPromesa).length;
    }
    expect(promesas).toBeGreaterThan(0);
  });
});
