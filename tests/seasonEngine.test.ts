// Tests de Fase 6 — Multi-temporada: resolverFinTemporada y avanzarTemporada.
// Usa saves sintéticos para aislar cada comportamiento sin depender de datos reales.

import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import {
  resolverFinTemporada,
  resolverCierreTemporada,
  avanzarTemporada,
  quilmesPerdioFinalReducido,
} from '../src/engine/seasonEngine';
import type { ResultadoReducido } from '../src/engine/tournamentEngine';
import type { Competicion, Equipo, Jugador, Partido, Posicion, SaveGame } from '../src/domain/types';

// ── Fábrica de datos sintéticos ───────────────────────────────────────────────

const FORMACION: Posicion[] = [
  'ARQ', 'DEF', 'DEF', 'DEF', 'DEF',
  'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL',
];

function jugadorSintetico(
  id: string,
  posicion: Posicion,
  media: number,
  dorsal: number,
  expiraTemporada = 2028,
): Jugador {
  const atributos =
    posicion === 'ARQ'
      ? { ataque: 1, defensa: media, pase: media, fisico: media, arquero: media }
      : { ataque: media, defensa: media, pase: media, fisico: media, arquero: 1 };
  return {
    id,
    nombre: id,
    posicion,
    edad: 25,
    dorsal,
    nacionalidad: 'ARG',
    atributos,
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

function crearEquipo(
  id: string,
  media: number,
  esQuilmes = false,
  expiraTemporada = 2028,
): { equipo: Equipo; jugadores: Jugador[] } {
  const jugadores = FORMACION.map((pos, i) =>
    jugadorSintetico(`${id}-j${i}`, pos, media, i + 1, expiraTemporada),
  );
  const equipo: Equipo = {
    id,
    nombre: id,
    nombreCorto: id,
    estadio: 'Test',
    colores: { primario: '#000', secundario: '#fff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: 500_000,
    reputacion: 50,
    hinchada: 50,
    categoriaActual: 'test-comp-2026',
    esControladoPorJugador: esQuilmes,
  };
  return { equipo, jugadores };
}

function crearCompeticion(ids: string[]): Competicion {
  return {
    id: 'test-comp-2026',
    nombre: 'Test Liga',
    temporada: 2026,
    nivel: 2,
    formato: 'liga-unica',
    cantidadEquipos: ids.length,
    equipos: ids,
    ascenderA: 'primera-div-2027',
    descenderA: 'primera-b-2027',
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Campeón asciende' }],
      descensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Último desciende' }],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
    },
  };
}

/** Partido ya jugado con resultado fijo. */
function partidoJugado(
  id: string,
  localId: string,
  visitanteId: string,
  golesLocal: number,
  golesVisitante: number,
  fecha: number,
): Partido {
  return {
    id,
    competicionId: 'test-comp-2026',
    fecha,
    localId,
    visitanteId,
    jugado: true,
    golesLocal,
    golesVisitante,
    eventos: [],
  };
}

/**
 * Crea un save con 4 equipos y partidos ya jugados de forma determinista:
 * - quilmes gana TODOS sus partidos → 1° (ascenso directo)
 * - t3 pierde TODOS sus partidos → 4° (descenso)
 *
 * Tabla final: quilmes 18pts, t1 ~7pts, t2 ~5pts, t3 0pts
 */
function crearSaveConTemporadaJugada(expiraQuilmesOverride?: number): SaveGame {
  const { equipo: quilmes, jugadores: jq } = crearEquipo('quilmes', 70, true);
  const { equipo: t1, jugadores: j1 } = crearEquipo('t1', 65);
  const { equipo: t2, jugadores: j2 } = crearEquipo('t2', 65);
  const { equipo: t3, jugadores: j3 } = crearEquipo('t3', 65);

  const equipos: Record<string, Equipo> = {
    quilmes,
    t1,
    t2,
    t3,
  };

  // Pisar expira de jugadores de Quilmes si se pide
  if (expiraQuilmesOverride !== undefined) {
    for (const j of jq) {
      j.contrato = { ...j.contrato, expiraTemporada: expiraQuilmesOverride };
    }
  }

  const jugadores: Record<string, Jugador> = {};
  for (const j of [...jq, ...j1, ...j2, ...j3]) jugadores[j.id] = j;

  const comp = crearCompeticion(['quilmes', 't1', 't2', 't3']);
  const competiciones: Record<string, Competicion> = { [comp.id]: comp };

  // Partidos manuales con resultado garantizado:
  // Jornada 1: quilmes 3-0 t1 | t2 1-1 t3
  // Jornada 2: quilmes 3-0 t2 | t1 2-0 t3
  // Jornada 3: quilmes 3-0 t3 | t1 1-1 t2
  // Jornada 4 (vuelta): t1 0-3 quilmes | t3 0-2 t2
  // Jornada 5: t2 0-3 quilmes | t3 0-2 t1
  // Jornada 6: t3 0-3 quilmes | t2 0-1 t1
  const partidos: Record<string, Partido> = {};
  const pp = [
    partidoJugado('p01', 'quilmes', 't1', 3, 0, 1),
    partidoJugado('p02', 't2', 't3', 1, 1, 1),
    partidoJugado('p03', 'quilmes', 't2', 3, 0, 2),
    partidoJugado('p04', 't1', 't3', 2, 0, 2),
    partidoJugado('p05', 'quilmes', 't3', 3, 0, 3),
    partidoJugado('p06', 't1', 't2', 1, 1, 3),
    partidoJugado('p07', 't1', 'quilmes', 0, 3, 4),
    partidoJugado('p08', 't3', 't2', 0, 2, 4),
    partidoJugado('p09', 't2', 'quilmes', 0, 3, 5),
    partidoJugado('p10', 't3', 't1', 0, 2, 5),
    partidoJugado('p11', 't3', 'quilmes', 0, 3, 6),
    partidoJugado('p12', 't2', 't1', 0, 1, 6),
  ];
  for (const p of pp) partidos[p.id] = p;

  return {
    version: '0.1.0',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 6,
    equipos,
    jugadores,
    competiciones,
    partidos,
    clubJugador: 'quilmes',
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

// ── Tests: resolverFinTemporada ───────────────────────────────────────────────

describe('resolverFinTemporada — mueve equipos de categoría', () => {
  it('el campeón (quilmes) recibe categoriaActual = comp.ascenderA', () => {
    const save = crearSaveConTemporadaJugada();
    const rng = crearRng('rf-test-1');
    const { save: nuevoSave, ascienden } = resolverFinTemporada(save, 'test-comp-2026', rng);

    expect(ascienden).toContain('quilmes');
    expect(nuevoSave.equipos['quilmes'].categoriaActual).toBe('primera-div-2027');
  });

  it('el último (t3) recibe categoriaActual = comp.descenderA', () => {
    const save = crearSaveConTemporadaJugada();
    const rng = crearRng('rf-test-2');
    const { save: nuevoSave, descienden } = resolverFinTemporada(save, 'test-comp-2026', rng);

    expect(descienden).toContain('t3');
    expect(nuevoSave.equipos['t3'].categoriaActual).toBe('primera-b-2027');
  });

  it('registra ascenso en palmares cuando Quilmes asciende', () => {
    const save = crearSaveConTemporadaJugada();
    const rng = crearRng('rf-test-3');
    const { save: nuevoSave } = resolverFinTemporada(save, 'test-comp-2026', rng);

    const entrada = nuevoSave.palmares.find((p) => p.temporada === 2026);
    expect(entrada).toBeDefined();
    expect(entrada!.logro).toContain('Ascenso');
  });

  it('NO registra en palmares si Quilmes no asciende', () => {
    // Invertimos: quilmes tiene expira = 2026 (no afecta resultado) pero seguimos
    // usando la misma tabla donde quilmes es 1°. Mejor: creamos save donde quilmes pierde todo.
    const save = crearSaveConTemporadaJugada();
    // Hacemos que "t1" sea el club del jugador, no quilmes
    const saveModificado: SaveGame = {
      ...save,
      clubJugador: 't1',
      equipos: {
        ...save.equipos,
        quilmes: { ...save.equipos['quilmes'], esControladoPorJugador: false },
        t1: { ...save.equipos['t1'], esControladoPorJugador: true },
      },
    };
    const rng = crearRng('rf-test-4');
    const { save: nuevoSave } = resolverFinTemporada(saveModificado, 'test-comp-2026', rng);

    // t1 terminó 2° → no debería ascender ni descender → palmares vacío
    expect(nuevoSave.palmares).toHaveLength(0);
  });

  it('los equipos de en medio no cambian de categoriaActual', () => {
    const save = crearSaveConTemporadaJugada();
    const rng = crearRng('rf-test-5');
    const { save: nuevoSave } = resolverFinTemporada(save, 'test-comp-2026', rng);

    // t1 y t2 no ascendieron ni descendieron → categoriaActual sin cambio
    expect(nuevoSave.equipos['t1'].categoriaActual).toBe('test-comp-2026');
    expect(nuevoSave.equipos['t2'].categoriaActual).toBe('test-comp-2026');
  });

  it('determinismo: misma seed → mismo resultado', () => {
    const save = crearSaveConTemporadaJugada();
    const result1 = resolverFinTemporada(save, 'test-comp-2026', crearRng('det-rf'));
    const result2 = resolverFinTemporada(save, 'test-comp-2026', crearRng('det-rf'));

    expect(result1.ascienden).toEqual(result2.ascienden);
    expect(result1.descienden).toEqual(result2.descienden);
  });
});

// ── Tests: avanzarTemporada ───────────────────────────────────────────────────

describe('avanzarTemporada', () => {
  it('incrementa la edad de todos los jugadores en 1', () => {
    const save = crearSaveConTemporadaJugada();
    const edadesAntes: Record<string, number> = {};
    for (const [id, j] of Object.entries(save.jugadores)) {
      edadesAntes[id] = j.edad;
    }

    const nuevoSave = avanzarTemporada(save, crearRng('at-edad'));

    for (const [id, j] of Object.entries(nuevoSave.jugadores)) {
      // Los juveniles de la nueva camada son nuevos: no estaban antes.
      if (edadesAntes[id] === undefined) continue;
      expect(j.edad, `jugador ${id} debe tener edad += 1`).toBe(edadesAntes[id] + 1);
    }
  });

  it('elimina del plantel los jugadores con contrato vencido', () => {
    const save = crearSaveConTemporadaJugada();
    // Expirar los primeros 3 jugadores de Quilmes manualmente
    const quilmesJugadores = save.equipos['quilmes'].jugadores;
    const expirados = quilmesJugadores.slice(0, 3);
    const saveModificado: SaveGame = {
      ...save,
      jugadores: {
        ...save.jugadores,
        ...Object.fromEntries(
          expirados.map((id) => [
            id,
            { ...save.jugadores[id], contrato: { ...save.jugadores[id].contrato, expiraTemporada: 2026 } },
          ]),
        ),
      },
    };

    const nuevoSave = avanzarTemporada(saveModificado, crearRng('at-contratos'));

    const plantelNuevo = nuevoSave.equipos['quilmes'].jugadores;
    for (const id of expirados) {
      expect(plantelNuevo, `jugador expirado ${id} debe salir del plantel`).not.toContain(id);
    }
    // Los que no expiraron deben seguir
    const activos = quilmesJugadores.slice(3);
    for (const id of activos) {
      expect(plantelNuevo, `jugador activo ${id} debe permanecer`).toContain(id);
    }
  });

  it('los jugadores con contrato vencido permanecen en el diccionario global', () => {
    const save = crearSaveConTemporadaJugada();
    const expirado = save.equipos['quilmes'].jugadores[0];
    const saveModificado: SaveGame = {
      ...save,
      jugadores: {
        ...save.jugadores,
        [expirado]: {
          ...save.jugadores[expirado],
          contrato: { ...save.jugadores[expirado].contrato, expiraTemporada: 2026 },
        },
      },
    };

    const nuevoSave = avanzarTemporada(saveModificado, crearRng('at-libre'));

    // El jugador sigue en el diccionario (queda libre, no se borra)
    expect(nuevoSave.jugadores[expirado]).toBeDefined();
    // Pero no está en ningún plantel
    for (const eq of Object.values(nuevoSave.equipos)) {
      expect(eq.jugadores).not.toContain(expirado);
    }
  });

  it('todos los partidos del nuevo fixture tienen jugado = false', () => {
    const save = crearSaveConTemporadaJugada();
    const nuevoSave = avanzarTemporada(save, crearRng('at-fixture'));

    const partidos = Object.values(nuevoSave.partidos);
    expect(partidos.length).toBeGreaterThan(0);
    for (const p of partidos) {
      expect(p.jugado, `partido ${p.id} debe tener jugado=false`).toBe(false);
    }
  });

  it('jornadaActual se resetea a 0', () => {
    const save = crearSaveConTemporadaJugada();
    expect(save.jornadaActual).toBe(6); // sanity check

    const nuevoSave = avanzarTemporada(save, crearRng('at-jornada'));

    expect(nuevoSave.jornadaActual).toBe(0);
  });

  it('temporadaActual se incrementa en 1', () => {
    const save = crearSaveConTemporadaJugada();
    const nuevoSave = avanzarTemporada(save, crearRng('at-temporada'));
    expect(nuevoSave.temporadaActual).toBe(2027);
  });

  it('la competición actualiza su id y temporada al nuevo año', () => {
    const save = crearSaveConTemporadaJugada();
    const nuevoSave = avanzarTemporada(save, crearRng('at-comp'));

    const comps = Object.values(nuevoSave.competiciones);
    expect(comps).toHaveLength(1);
    expect(comps[0].id).toBe('test-comp-2027');
    expect(comps[0].temporada).toBe(2027);
  });

  it('statsTemporada de todos los jugadores se resetea a ceros', () => {
    const save = crearSaveConTemporadaJugada();
    // Simular algunas stats antes
    const primerJugador = Object.keys(save.jugadores)[0];
    const saveConStats: SaveGame = {
      ...save,
      jugadores: {
        ...save.jugadores,
        [primerJugador]: {
          ...save.jugadores[primerJugador],
          statsTemporada: { partidos: 10, goles: 5, asistencias: 3, amarillas: 2, rojas: 0 },
        },
      },
    };

    const nuevoSave = avanzarTemporada(saveConStats, crearRng('at-stats'));

    for (const j of Object.values(nuevoSave.jugadores)) {
      expect(j.statsTemporada.partidos).toBe(0);
      expect(j.statsTemporada.goles).toBe(0);
      expect(j.statsTemporada.asistencias).toBe(0);
      expect(j.statsTemporada.amarillas).toBe(0);
      expect(j.statsTemporada.rojas).toBe(0);
    }
  });

  it('condicionFisica se resetea a 100 y lesiones a inactiva', () => {
    const save = crearSaveConTemporadaJugada();
    const primerJugador = Object.keys(save.jugadores)[0];
    const saveModificado: SaveGame = {
      ...save,
      jugadores: {
        ...save.jugadores,
        [primerJugador]: {
          ...save.jugadores[primerJugador],
          condicionFisica: 40,
          lesionado: { activa: true, semanasRestantes: 4 },
        },
      },
    };

    const idsAntes = new Set(Object.keys(saveModificado.jugadores));
    const nuevoSave = avanzarTemporada(saveModificado, crearRng('at-condicion'));

    for (const [id, j] of Object.entries(nuevoSave.jugadores)) {
      // Solo los jugadores preexistentes se resetean; los juveniles nuevos (camada
      // de la temporada, propios o promovidos por la IA) arrancan frescos.
      if (!idsAntes.has(id)) continue;
      expect(j.condicionFisica).toBe(100);
      expect(j.lesionado.activa).toBe(false);
      expect(j.lesionado.semanasRestantes).toBe(0);
    }
  });

  it('determinismo: misma seed → misma extensión de contratos', () => {
    const save = crearSaveConTemporadaJugada();
    const nuevoSave1 = avanzarTemporada(save, crearRng('det-at'));
    const nuevoSave2 = avanzarTemporada(save, crearRng('det-at'));

    for (const id of Object.keys(nuevoSave1.jugadores)) {
      const j1 = nuevoSave1.jugadores[id];
      const j2 = nuevoSave2.jugadores[id];
      if (j1 && j2) {
        expect(j1.contrato.expiraTemporada).toBe(j2.contrato.expiraTemporada);
      }
    }
  });
});

// ── Tests: finalesPerdidas (final del Reducido) ───────────────────────────────

describe('quilmesPerdioFinalReducido', () => {
  // El último partido del bracket es la final.
  const semi = partidoJugado('semi', 'quilmes', 't2', 2, 0, 1001);
  const finalGanada = partidoJugado('fin', 'quilmes', 't1', 2, 1, 1002);
  const finalPerdida = partidoJugado('fin', 'quilmes', 't1', 0, 1, 1002);
  const finalSinQuilmes = partidoJugado('fin', 't1', 't2', 1, 0, 1002);

  it('true cuando Quilmes disputó la final y no fue campeón', () => {
    const reducido: ResultadoReducido = { campeon: 't1', partidos: [semi, finalPerdida] };
    expect(quilmesPerdioFinalReducido(reducido, 'quilmes')).toBe(true);
  });

  it('false cuando Quilmes ganó la final', () => {
    const reducido: ResultadoReducido = { campeon: 'quilmes', partidos: [semi, finalGanada] };
    expect(quilmesPerdioFinalReducido(reducido, 'quilmes')).toBe(false);
  });

  it('false cuando Quilmes no llegó a la final', () => {
    const reducido: ResultadoReducido = { campeon: 't1', partidos: [finalSinQuilmes] };
    expect(quilmesPerdioFinalReducido(reducido, 'quilmes')).toBe(false);
  });

  it('false sin Reducido', () => {
    expect(quilmesPerdioFinalReducido(null, 'quilmes')).toBe(false);
  });

  it('resolverFinTemporada NO toca finalesPerdidas cuando no hay Reducido', () => {
    // La competición de la fábrica resuelve por ascenso/descenso directo (sin Reducido):
    // no hay final que perder, así que la flag no debe aparecer.
    const save = crearSaveConTemporadaJugada();
    const { save: nuevoSave } = resolverFinTemporada(save, 'test-comp-2026', crearRng('fp-test'));
    expect(nuevoSave.flags.finalesPerdidas).toBeUndefined();
  });
});

// ── Tests: resolverCierreTemporada — rollover entre categorías ─────────────────

/**
 * Save sintético con DOS competiciones:
 *   - 'nac-2026'  (nivel 2, Liga B): 4 equipos — quilmes gana, b4 pierde
 *   - 'pd-2026'   (nivel 1, Liga A): 4 equipos — a1 gana, a4 pierde
 *
 * nac-2026.ascenderA = 'pd-2027'   → quilmes.categoriaActual = 'pd-2027' al ascender
 * pd-2026.descenderA = 'nac-2027'  → a4.categoriaActual = 'nac-2027' al descender
 *
 * Los partidos están fijados manualmente para garantizar posiciones.
 */
function crearSaveDosCompeticiones(): SaveGame {
  function equipoSintetico(id: string, categoria: string): Equipo {
    return {
      id,
      nombre: id,
      nombreCorto: id,
      estadio: 'Test',
      colores: { primario: '#000', secundario: '#fff' },
      jugadores: FORMACION.map((_, i) => `${id}-j${i}`),
      presupuesto: 500_000,
      reputacion: 50,
      hinchada: 50,
      categoriaActual: categoria,
      esControladoPorJugador: id === 'quilmes',
    };
  }

  const nacIds = ['quilmes', 'nb', 'nc', 'nd'];
  const pdIds = ['a1', 'a2', 'a3', 'a4'];

  const equipos: Record<string, Equipo> = {};
  const jugadores: Record<string, Jugador> = {};

  for (const id of nacIds) {
    equipos[id] = equipoSintetico(id, 'nac-2026');
    for (let i = 0; i < FORMACION.length; i++) {
      const j = jugadorSintetico(`${id}-j${i}`, FORMACION[i], 65, i + 1);
      jugadores[j.id] = j;
    }
  }
  for (const id of pdIds) {
    equipos[id] = equipoSintetico(id, 'pd-2026');
    for (let i = 0; i < FORMACION.length; i++) {
      const j = jugadorSintetico(`${id}-j${i}`, FORMACION[i], 70, i + 1);
      jugadores[j.id] = j;
    }
  }

  const nacComp: Competicion = {
    id: 'nac-2026',
    nombre: 'Liga B',
    temporada: 2026,
    nivel: 2,
    formato: 'liga-unica',
    cantidadEquipos: 4,
    equipos: nacIds,
    ascenderA: 'pd-2027',
    descenderA: 'c-2027',
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Campeón asciende' }],
      descensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Último desciende' }],
      criteriosDesempate: ['puntos', 'dif-gol'],
    },
  };

  const pdComp: Competicion = {
    id: 'pd-2026',
    nombre: 'Liga A',
    temporada: 2026,
    nivel: 1,
    formato: 'liga-unica',
    cantidadEquipos: 4,
    equipos: pdIds,
    descenderA: 'nac-2027',
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [],
      descensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Último desciende' }],
      criteriosDesempate: ['puntos', 'dif-gol'],
    },
  };

  // Partidos Liga B: quilmes gana todo (18pts), nd pierde todo (0pts)
  const nacPartidos: Record<string, Partido> = {};
  const nacP = [
    partidoJugado('n01', 'quilmes', 'nb', 3, 0, 1),
    partidoJugado('n02', 'nc', 'nd', 1, 0, 1),
    partidoJugado('n03', 'quilmes', 'nc', 3, 0, 2),
    partidoJugado('n04', 'nb', 'nd', 2, 0, 2),
    partidoJugado('n05', 'quilmes', 'nd', 3, 0, 3),
    partidoJugado('n06', 'nb', 'nc', 1, 1, 3),
    partidoJugado('n07', 'nb', 'quilmes', 0, 3, 4),
    partidoJugado('n08', 'nd', 'nc', 0, 2, 4),
    partidoJugado('n09', 'nc', 'quilmes', 0, 3, 5),
    partidoJugado('n10', 'nd', 'nb', 0, 2, 5),
    partidoJugado('n11', 'nd', 'quilmes', 0, 3, 6),
    partidoJugado('n12', 'nc', 'nb', 0, 1, 6),
  ];
  for (const p of nacP) nacPartidos[p.id] = { ...p, competicionId: 'nac-2026' };

  // Partidos Liga A: a1 gana todo (18pts), a4 pierde todo (0pts)
  const pdPartidos: Record<string, Partido> = {};
  const pdP = [
    partidoJugado('d01', 'a1', 'a2', 3, 0, 1),
    partidoJugado('d02', 'a3', 'a4', 1, 0, 1),
    partidoJugado('d03', 'a1', 'a3', 3, 0, 2),
    partidoJugado('d04', 'a2', 'a4', 2, 0, 2),
    partidoJugado('d05', 'a1', 'a4', 3, 0, 3),
    partidoJugado('d06', 'a2', 'a3', 1, 1, 3),
    partidoJugado('d07', 'a2', 'a1', 0, 3, 4),
    partidoJugado('d08', 'a4', 'a3', 0, 2, 4),
    partidoJugado('d09', 'a3', 'a1', 0, 3, 5),
    partidoJugado('d10', 'a4', 'a2', 0, 2, 5),
    partidoJugado('d11', 'a4', 'a1', 0, 3, 6),
    partidoJugado('d12', 'a3', 'a2', 0, 1, 6),
  ];
  for (const p of pdP) pdPartidos[p.id] = { ...p, competicionId: 'pd-2026' };

  return {
    version: '0.1.0',
    seed: 'rollover-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 6,
    equipos,
    jugadores,
    competiciones: { [nacComp.id]: nacComp, [pdComp.id]: pdComp },
    partidos: { ...nacPartidos, ...pdPartidos },
    clubJugador: 'quilmes',
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

describe('resolverCierreTemporada — rollover Primera↔Nacional', () => {
  it('el ascendido de la Liga B pasa a categoriaActual de la Liga A (ascenderA)', () => {
    const save = crearSaveDosCompeticiones();
    const { save: nuevo } = resolverCierreTemporada(save, crearRng('rollover-1'));
    // quilmes ganó nac-2026 → categoriaActual = nacComp.ascenderA = 'pd-2027'
    expect(nuevo.equipos['quilmes'].categoriaActual).toBe('pd-2027');
  });

  it('el descendido de la Liga A pasa a categoriaActual de la Liga B (descenderA)', () => {
    const save = crearSaveDosCompeticiones();
    const { save: nuevo } = resolverCierreTemporada(save, crearRng('rollover-2'));
    // a4 perdió pd-2026 → categoriaActual = pdComp.descenderA = 'nac-2027'
    expect(nuevo.equipos['a4'].categoriaActual).toBe('nac-2027');
  });

  it('los resultados de ambas competiciones están presentes en resultados', () => {
    const save = crearSaveDosCompeticiones();
    const { resultados } = resolverCierreTemporada(save, crearRng('rollover-3'));
    expect(resultados['nac-2026']).toBeDefined();
    expect(resultados['pd-2026']).toBeDefined();
    expect(resultados['nac-2026'].ascienden).toContain('quilmes');
    expect(resultados['pd-2026'].descienden).toContain('a4');
  });

  it('avanzarTemporada incluye al ascendido en el fixture de la Liga A', () => {
    const save = crearSaveDosCompeticiones();
    const { save: cerrado } = resolverCierreTemporada(save, crearRng('rollover-4'));
    const avanzado = avanzarTemporada(cerrado, crearRng('rollover-4-av'));
    // Liga A nueva = 'pd-2027'
    const pdNueva = avanzado.competiciones['pd-2027'];
    expect(pdNueva).toBeDefined();
    expect(pdNueva!.equipos).toContain('quilmes');
  });

  it('determinismo: misma seed → mismo rollover', () => {
    const save = crearSaveDosCompeticiones();
    const { save: n1 } = resolverCierreTemporada(save, crearRng('rollover-det'));
    const { save: n2 } = resolverCierreTemporada(save, crearRng('rollover-det'));
    expect(n1.equipos['quilmes'].categoriaActual).toBe(n2.equipos['quilmes'].categoriaActual);
    expect(n1.equipos['a4'].categoriaActual).toBe(n2.equipos['a4'].categoriaActual);
  });
});
