// Tests de la Sesión 6 (PLAN-EXTERIOR §3 R4 / §4): el mundo del exterior es
// VISIBLE y no se degrada con los años. Al avanzar 10 temporadas con seed fija:
//  · ningún plantel del exterior baja de 16 jugadores (regeneración procedural),
//  · hay campeones del exterior registrados por temporada y por liga,
//  · los retirados del exterior se ELIMINAN de save.jugadores (el save no crece
//    sin límite por el exterior),
//  · los guards de las sesiones anteriores siguen verdes (aislamiento del mundo).

import { describe, expect, it } from 'vitest';
import type { Partido, SaveGame, TacticaJugador } from '../src/domain/types';
import { esEquipoExterior } from '../src/domain/categorias';
import { cargarMundoInicial } from '../src/data/loader';
import { crearRng } from '../src/engine/rng';
import { generarFixture } from '../src/engine/tournamentEngine';
import { avanzarTemporada } from '../src/engine/seasonEngine';

const TACTICA: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

function crearSaveDePrueba(seed: string): SaveGame {
  const mundo = cargarMundoInicial();
  const partidos: Record<string, Partido> = {};
  for (const comp of Object.values(mundo.competiciones)) {
    const rngFixture = crearRng(`${seed}:fixture:${comp.id}`);
    for (const p of generarFixture(comp, rngFixture)) partidos[p.id] = p;
  }
  return {
    version: '0.1.0',
    seed,
    fechaCreacion: '2026-07-02T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: mundo.equipos,
    jugadores: mundo.jugadores,
    competiciones: mundo.competiciones,
    partidos,
    clubJugador: 'quilmes',
    tacticaJugador: { ...TACTICA },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
    cantera: {},
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

const idsEquiposExterior = (save: SaveGame): string[] =>
  Object.keys(save.equipos).filter((id) => esEquipoExterior(save.equipos[id].categoriaActual));

const ligasExterior = (save: SaveGame): Set<string> => {
  const ligas = new Set<string>();
  for (const id of idsEquiposExterior(save)) {
    const l = save.equipos[id].liga;
    if (l) ligas.add(l);
  }
  return ligas;
};

const referenciados = (save: SaveGame): Set<string> => {
  const ids = new Set<string>();
  for (const eq of Object.values(save.equipos)) for (const jId of eq.jugadores) ids.add(jId);
  return ids;
};

describe('mundo exterior: 10 temporadas sin degradarse', () => {
  it('ningún plantel del exterior baja de 16 jugadores', () => {
    let save = crearSaveDePrueba('mundo:tamanio');
    const rng = crearRng('mundo:tamanio:rng');

    for (let t = 0; t < 10; t++) {
      save = avanzarTemporada(save, rng);
      for (const id of idsEquiposExterior(save)) {
        expect(save.equipos[id].jugadores.length).toBeGreaterThanOrEqual(16);
      }
    }
  });

  it('regenera con jugadores marcados como generados y de edad 19-24', () => {
    let save = crearSaveDePrueba('mundo:regen');
    const rng = crearRng('mundo:regen:rng');

    save = avanzarTemporada(save, rng);

    const regenerados = Object.keys(save.jugadores).filter((id) => id.includes('-regen-'));
    expect(regenerados.length).toBeGreaterThan(0);
    for (const id of regenerados) {
      const j = save.jugadores[id];
      expect(j.esStatGenerado).toBe(true);
      // Recién generado: edad 19-24 (envejece +1 recién en la próxima temporada).
      expect(j.edad).toBeGreaterThanOrEqual(19);
      expect(j.edad).toBeLessThanOrEqual(24);
      expect(j.potencial ?? 0).toBeGreaterThan(0);
    }
  });

  it('registra un campeón del exterior por liga y por temporada', () => {
    let save = crearSaveDePrueba('mundo:campeones');
    const rng = crearRng('mundo:campeones:rng');
    const nLigas = ligasExterior(save).size;
    expect(nLigas).toBeGreaterThanOrEqual(13);

    for (let t = 0; t < 10; t++) {
      const temporadaQueCierra = save.temporadaActual;
      save = avanzarTemporada(save, rng);

      const delTemporada = (save.campeonesHistoricos ?? []).filter(
        (c) => c.tipo === 'exterior' && c.temporada === temporadaQueCierra,
      );
      // Exactamente un campeón por liga del exterior.
      expect(delTemporada.length).toBe(nLigas);
      const ligasCampeonas = new Set(
        delTemporada.map((c) => c.competicionId.replace('exterior-', '')),
      );
      expect(ligasCampeonas.size).toBe(nLigas);

      // El campeón de cada liga es un club real de esa liga.
      for (const c of delTemporada) {
        const liga = c.competicionId.replace('exterior-', '');
        const eq = save.equipos[c.equipoId];
        expect(eq).toBeDefined();
        expect(eq.liga).toBe(liga);
        expect(c.competicionNombre).toBeTruthy();
      }
    }

    // Acumulado: 10 temporadas × nLigas campeones.
    const totalExterior = (save.campeonesHistoricos ?? []).filter((c) => c.tipo === 'exterior');
    expect(totalExterior.length).toBe(10 * nLigas);
  });

  it('elimina de save.jugadores a los retirados del exterior (no crece sin límite)', () => {
    let save = crearSaveDePrueba('mundo:limpieza');
    const rng = crearRng('mundo:limpieza:rng');

    // Set de jugadores del exterior del mundo inicial.
    const exteriorInicial = new Set<string>();
    for (const id of idsEquiposExterior(save)) {
      for (const jId of save.equipos[id].jugadores) exteriorInicial.add(jId);
    }

    for (let t = 0; t < 10; t++) {
      save = avanzarTemporada(save, rng);
    }

    const refs = referenciados(save);
    // NINGÚN jugador original del exterior que sobreviva en save.jugadores puede
    // estar huérfano: si sigue en el save, tiene que estar en algún plantel.
    for (const id of exteriorInicial) {
      if (save.jugadores[id]) {
        expect(refs.has(id)).toBe(true);
      }
    }

    // Y de hecho ALGUNOS se retiraron y fueron eliminados (la limpieza actúa).
    const sobrevivientes = [...exteriorInicial].filter((id) => save.jugadores[id]);
    expect(sobrevivientes.length).toBeLessThan(exteriorInicial.size);

    // Ningún jugador huérfano generado por el exterior: todo id "-regen-" está
    // referenciado por algún plantel.
    for (const id of Object.keys(save.jugadores)) {
      if (id.includes('-regen-')) {
        expect(refs.has(id)).toBe(true);
      }
    }
  });

  it('guard: los clubes del exterior siguen sin entrar en ninguna competición', () => {
    let save = crearSaveDePrueba('mundo:guard');
    const rng = crearRng('mundo:guard:rng');
    const exteriorInicial = new Set(idsEquiposExterior(save));

    for (let t = 0; t < 10; t++) {
      save = avanzarTemporada(save, rng);

      // El conjunto de clubes del exterior es el mismo (nadie entró ni salió).
      expect(new Set(idsEquiposExterior(save))).toEqual(exteriorInicial);

      // Ningún club del exterior aparece en una competición.
      for (const comp of Object.values(save.competiciones)) {
        for (const id of comp.equipos) {
          expect(exteriorInicial.has(id)).toBe(false);
        }
      }
    }
  });
});
