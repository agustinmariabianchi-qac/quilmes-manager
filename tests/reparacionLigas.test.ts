// Reparación de saves con categorías incompletas: versiones viejas del rollover
// "perdían" un equipo de Primera por temporada (descendían 2, subía 1). El código
// nuevo no pierde equipos, pero los saves de la beta ya quedaron cortos: al
// avanzar de temporada, avanzarTemporada debe completar el cupo promoviendo
// equipos extra desde la categoría inferior (plazas por reestructuración).

import { describe, expect, it } from 'vitest';
import { crearSaveInicial } from '../src/state/gameStore';
import { avanzarTemporada } from '../src/engine/seasonEngine';
import { crearRng } from '../src/engine/rng';
import type { SaveGame } from '../src/domain/types';

/** Saca `n` equipos de la Primera del save, dejándolos en el pool (como el bug viejo). */
function corromperPrimera(save: SaveGame, n: number): SaveGame {
  const primera = Object.values(save.competiciones).find((c) => c.nivel === 1);
  if (!primera) throw new Error('sin Primera en el save');

  const removidos = primera.equipos.slice(-n);
  const removidosSet = new Set(removidos);

  const equipos = { ...save.equipos };
  for (const id of removidos) {
    equipos[id] = { ...equipos[id], categoriaActual: 'primera-b' };
  }

  const compCorrupta = {
    ...primera,
    equipos: primera.equipos.filter((id) => !removidosSet.has(id)),
    zonaEquipos: primera.zonaEquipos?.map((z) => z.filter((id) => !removidosSet.has(id))),
  };

  return {
    ...save,
    equipos,
    competiciones: { ...save.competiciones, [primera.id]: compCorrupta },
  };
}

describe('reparación de categorías con déficit (saves de la beta)', () => {
  it('una Primera con 28 equipos vuelve a 30 en el siguiente rollover', () => {
    const base = crearSaveInicial('test-reparacion');
    const primeraOriginal = Object.values(base.competiciones).find((c) => c.nivel === 1)!;
    const corrupto = corromperPrimera(base, 2);

    const primeraCorrupta = Object.values(corrupto.competiciones).find((c) => c.nivel === 1)!;
    expect(primeraCorrupta.equipos.length).toBe(primeraOriginal.cantidadEquipos - 2);

    const rng = crearRng('test-reparacion:avance');
    const avanzado = avanzarTemporada(corrupto, rng);

    // Todas las competiciones quedan con su cupo completo, sin duplicados y con
    // categoriaActual coherente (mismos invariantes que el harness de 5 temporadas).
    for (const comp of Object.values(avanzado.competiciones)) {
      expect(comp.equipos.length).toBe(comp.cantidadEquipos);
      expect(new Set(comp.equipos).size).toBe(comp.equipos.length);
      if (comp.zonaEquipos) {
        expect(comp.zonaEquipos.flat().sort()).toEqual([...comp.equipos].sort());
      }
      for (const id of comp.equipos) {
        expect(avanzado.equipos[id]?.categoriaActual).toBe(comp.id);
      }
    }

    // El club del jugador no sube gratis por la reestructuración.
    const catQuilmes = avanzado.equipos[avanzado.clubJugador].categoriaActual;
    expect(catQuilmes).toContain('primera-nacional');
  });

  it('un save sano no se ve afectado por la reparación', () => {
    const base = crearSaveInicial('test-sano');
    const rng = crearRng('test-sano:avance');
    const avanzado = avanzarTemporada(base, rng);
    for (const comp of Object.values(avanzado.competiciones)) {
      expect(comp.equipos.length).toBe(comp.cantidadEquipos);
    }
  });
});
