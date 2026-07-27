// Tests del motor de eventos de vestuario (vestuarioEngine).
// Saves sintéticos mínimos: un plantel de Quilmes con personalidades forzadas,
// para aislar disparo, cooldown y resolución de cada opción sin depender del
// mundo real ni del gameStore.

import { describe, expect, it } from 'vitest';
import { crearRng, type Rng } from '../src/engine/rng';
import {
  BLOQUEO_FIESTERO,
  COOLDOWN_VESTUARIO,
  MULTA_MINIMA_DOPING,
  PORCENTAJE_MULTA_DOPING,
  PROB_ESCANDALO,
  SUSPENSION_MIN,
  VIGENCIA_MEJORA,
  asegurarPersonalidades,
  evaluarEscandaloDoping,
  evaluarEventosVestuario,
  hayEventoVestuarioPendiente,
  personalidadDe,
  resolverEventoVestuario,
} from '../src/engine/vestuarioEngine';
import type {
  Equipo,
  Jugador,
  MensajeInbox,
  Partido,
  Personalidad,
  SaveGame,
  ValorFlag,
} from '../src/domain/types';

// ── Fábrica de datos sintéticos ───────────────────────────────────────────────

function crearJugador(sobre: Partial<Jugador> & { id: string }): Jugador {
  return {
    nombre: `Jugador ${sobre.id}`,
    posicion: 'MED',
    edad: 26,
    dorsal: 5,
    nacionalidad: 'ARG',
    atributos: { ataque: 60, defensa: 60, pase: 60, fisico: 60, arquero: 1 },
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
    valorMercado: 100_000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
    ...sobre,
  };
}

function crearEquipo(jugadores: string[]): Equipo {
  return {
    id: 'quilmes',
    nombre: 'Quilmes Atlético Club',
    nombreCorto: 'Quilmes',
    estadio: 'Centenario',
    colores: { primario: '#fff', secundario: '#0a2240' },
    jugadores,
    presupuesto: 500_000,
    reputacion: 55,
    hinchada: 70,
    categoriaActual: 'test-comp-2026',
    esControladoPorJugador: true,
  };
}

/** Plantel de 8 jugadores; `sobre` permite forzar personalidad/moral por id. */
function crearSave(
  sobre: Record<string, Partial<Jugador>> = {},
  flags: Record<string, ValorFlag> = {},
): SaveGame {
  const ids = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'j7', 'j8'];
  const jugadores: Record<string, Jugador> = {};
  for (const id of ids) {
    jugadores[id] = crearJugador({ id, personalidad: 'profesional', ...sobre[id] });
  }
  return {
    version: '0.1.6',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 5,
    equipos: { quilmes: crearEquipo(ids) },
    jugadores,
    competiciones: {},
    partidos: {},
    clubJugador: 'quilmes',
    tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
    flags,
    bandejaEntrada: [],
    cantera: {},
    palmares: [],
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

/** RNG con chance() forzado a true (dispara todo) y pick determinista. */
function rngSi(seed = 'si'): Rng {
  return { ...crearRng(seed), chance: () => true };
}

/** RNG con chance() forzado a false (no dispara nada). */
function rngNo(seed = 'no'): Rng {
  return { ...crearRng(seed), chance: () => false };
}

function pendiente(save: SaveGame): MensajeInbox {
  const m = save.bandejaEntrada.find((x) => x.vestuario && !x.resuelto);
  if (!m) throw new Error('no hay evento de vestuario pendiente');
  return m;
}

// ── Personalidad ──────────────────────────────────────────────────────────────

describe('personalidadDe', () => {
  it('respeta la personalidad ya guardada en el jugador', () => {
    const j = crearJugador({ id: 'j1', personalidad: 'conflictivo' });
    expect(personalidadDe('otra-seed', j)).toBe('conflictivo');
  });

  it('es determinista para la misma seed + id, y cambia con la seed', () => {
    const j = crearJugador({ id: 'j1' });
    expect(personalidadDe('seed-a', j)).toBe(personalidadDe('seed-a', j));
    const conSeeds = new Set(
      Array.from({ length: 50 }, (_, i) => personalidadDe(`seed-${i}`, j)),
    );
    expect(conSeeds.size).toBeGreaterThan(1);
  });

  it('reparte ~60/15/15/10 sobre una muestra grande', () => {
    const conteo: Record<Personalidad, number> = {
      profesional: 0,
      lider: 0,
      fiestero: 0,
      conflictivo: 0,
    };
    const N = 4000;
    for (let i = 0; i < N; i++) {
      conteo[personalidadDe('seed-dist', crearJugador({ id: `p${i}` }))]++;
    }
    expect(conteo.profesional / N).toBeGreaterThan(0.55);
    expect(conteo.profesional / N).toBeLessThan(0.65);
    expect(conteo.lider / N).toBeGreaterThan(0.11);
    expect(conteo.lider / N).toBeLessThan(0.19);
    expect(conteo.fiestero / N).toBeGreaterThan(0.11);
    expect(conteo.fiestero / N).toBeLessThan(0.19);
    expect(conteo.conflictivo / N).toBeGreaterThan(0.07);
    expect(conteo.conflictivo / N).toBeLessThan(0.14);
  });

  it('asegurarPersonalidades solo completa las que faltan (saves viejos)', () => {
    const save = crearSave({ j1: { personalidad: undefined }, j2: { personalidad: 'lider' } });
    const nuevo = asegurarPersonalidades(save);
    expect(nuevo.jugadores.j1.personalidad).toBe(personalidadDe(save.seed, save.jugadores.j1));
    expect(nuevo.jugadores.j2.personalidad).toBe('lider');
    // Puro: el save original no se toca.
    expect(save.jugadores.j1.personalidad).toBeUndefined();
  });
});

// ── Disparo y cooldown ────────────────────────────────────────────────────────

describe('evaluarEventosVestuario — disparo', () => {
  it('no dispara nada si nadie está caliente ni hay fiesteros', () => {
    const save = crearSave();
    const nuevo = evaluarEventosVestuario(save, rngSi());
    expect(nuevo.bandejaEntrada).toHaveLength(0);
  });

  it('dispara "sacalo-del-plantel" con un jugador de moral baja', () => {
    const save = crearSave({ j1: { moral: 20 } });
    const nuevo = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(nuevo);
    expect(msg.vestuario?.tipo).toBe('sacalo-del-plantel');
    expect(msg.vestuario?.jugadorIds[0]).toBe('j1');
    expect(msg.opciones).toHaveLength(3);
    expect(msg.remitente).toBe('Vestuario');
  });

  it('dispara "sacalo-del-plantel" también por personalidad conflictiva', () => {
    const save = crearSave({ j3: { personalidad: 'conflictivo' } });
    const msg = pendiente(evaluarEventosVestuario(save, rngSi()));
    expect(msg.vestuario?.tipo).toBe('sacalo-del-plantel');
    expect(msg.vestuario?.jugadorIds[0]).toBe('j3');
  });

  it('elige como acusado a un compañero del mismo puesto con más partidos', () => {
    const save = crearSave({
      j1: { moral: 10, posicion: 'DEL' },
      j2: {
        posicion: 'DEL',
        statsTemporada: { partidos: 12, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      },
      j3: {
        posicion: 'DEL',
        statsTemporada: { partidos: 3, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      },
      j4: {
        posicion: 'MED',
        statsTemporada: { partidos: 30, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      },
    });
    const msg = pendiente(evaluarEventosVestuario(save, rngSi()));
    expect(msg.vestuario?.jugadorIds).toEqual(['j1', 'j2']);
  });

  it('dispara "el-fiestero" cuando no hay quejosos pero sí un fiestero', () => {
    const save = crearSave({ j5: { personalidad: 'fiestero' }, j2: { personalidad: 'lider' } });
    const msg = pendiente(evaluarEventosVestuario(save, rngSi()));
    expect(msg.vestuario?.tipo).toBe('el-fiestero');
    expect(msg.vestuario?.jugadorIds).toEqual(['j5']);
    expect(msg.vestuario?.liderId).toBe('j2');
    expect(msg.remitente).toBe('Cuerpo técnico');
  });

  it('no dispara si el RNG no acompaña', () => {
    const save = crearSave({ j1: { moral: 10 }, j5: { personalidad: 'fiestero' } });
    expect(evaluarEventosVestuario(save, rngNo()).bandejaEntrada).toHaveLength(0);
  });

  it('persiste las personalidades del plantel aunque no dispare nada', () => {
    const save = crearSave({ j1: { personalidad: undefined } });
    const nuevo = evaluarEventosVestuario(save, rngNo());
    expect(nuevo.jugadores.j1.personalidad).toBeDefined();
  });

  it('no dispara con plantel chico (no hay par plausible)', () => {
    const save = crearSave({ j1: { moral: 10 } });
    const chico: SaveGame = {
      ...save,
      equipos: { quilmes: { ...save.equipos.quilmes, jugadores: ['j1', 'j2', 'j3'] } },
    };
    expect(evaluarEventosVestuario(chico, rngSi()).bandejaEntrada).toHaveLength(0);
  });
});

describe('evaluarEventosVestuario — cooldown', () => {
  it('no dispara dos eventos en jornadas consecutivas', () => {
    let save = crearSave({ j1: { moral: 10 } });
    save = evaluarEventosVestuario(save, rngSi());
    expect(save.bandejaEntrada).toHaveLength(1);

    // Se resuelve para que el "un conflicto por vez" no sea el que frena.
    save = resolverEventoVestuario(save, pendiente(save).id, 2, rngSi());
    const conflictos = () => save.bandejaEntrada.filter((m) => m.vestuario).length;

    for (let i = 1; i < COOLDOWN_VESTUARIO; i++) {
      save = evaluarEventosVestuario(save, rngSi('otra'));
      expect(conflictos()).toBe(1);
    }
    // Cumplido el cooldown, puede volver a disparar.
    save = evaluarEventosVestuario(save, rngSi('otra'));
    expect(conflictos()).toBe(2);
  });

  it('no apila un segundo evento mientras hay uno sin resolver', () => {
    let save = crearSave({ j1: { moral: 10 } });
    save = evaluarEventosVestuario(save, rngSi());
    for (let i = 0; i < COOLDOWN_VESTUARIO * 3; i++) {
      save = evaluarEventosVestuario(save, rngSi('otra'));
    }
    expect(save.bandejaEntrada.filter((m) => m.vestuario)).toHaveLength(1);
    expect(hayEventoVestuarioPendiente(save)).toBe(true);
  });
});

// ── Resolución: "Sacalo del plantel" ──────────────────────────────────────────

describe('resolverEventoVestuario — sacalo del plantel', () => {
  function conConflicto(sobre: Record<string, Partial<Jugador>> = {}) {
    const save = evaluarEventosVestuario(crearSave({ j1: { moral: 50 }, ...sobre }), rngSi());
    return { save, mensaje: pendiente(save) };
  }

  it('(a) bancar al acusado: el quejoso pierde moral y queda en conflicto', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    const [quejosoId, acusadoId] = mensaje.vestuario!.jugadorIds;
    const antes = save.jugadores[quejosoId].moral;

    const resuelto = resolverEventoVestuario(save, mensaje.id, 0, rngNo());
    expect(resuelto.jugadores[quejosoId].moral).toBe(antes - 15);
    expect(resuelto.jugadores[quejosoId].enConflicto).toBe(true);
    expect(resuelto.jugadores[quejosoId].transferible).toBeFalsy();
    expect(resuelto.jugadores[acusadoId].moral).toBe(save.jugadores[acusadoId].moral);
    expect(resuelto.bandejaEntrada.find((m) => m.id === mensaje.id)?.resuelto).toBe(true);
  });

  it('(a) un conflictivo bancado puede pedir el pase', () => {
    const { save, mensaje } = conConflicto({ j1: { personalidad: 'conflictivo', moral: 30 } });
    const [quejosoId] = mensaje.vestuario!.jugadorIds;
    const resuelto = resolverEventoVestuario(save, mensaje.id, 0, rngSi());
    expect(resuelto.jugadores[quejosoId].transferible).toBe(true);
  });

  it('(b) transferible: el acusado queda listado y se hunde; el quejoso festeja', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    const [quejosoId, acusadoId] = mensaje.vestuario!.jugadorIds;
    const moralQuejoso = save.jugadores[quejosoId].moral;
    const moralAcusado = save.jugadores[acusadoId].moral;

    const resuelto = resolverEventoVestuario(save, mensaje.id, 1, rngSi());
    expect(resuelto.jugadores[acusadoId].transferible).toBe(true);
    expect(resuelto.jugadores[acusadoId].moral).toBe(moralAcusado - 20);
    expect(resuelto.jugadores[quejosoId].moral).toBe(moralQuejoso + 10);
  });

  it('(c) mediar con éxito: +5 de moral a los dos y nadie más se entera', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    const [quejosoId, acusadoId] = mensaje.vestuario!.jugadorIds;
    const moralTercero = save.jugadores.j7.moral;

    const resuelto = resolverEventoVestuario(save, mensaje.id, 2, rngSi());
    expect(resuelto.jugadores[quejosoId].moral).toBe(save.jugadores[quejosoId].moral + 5);
    expect(resuelto.jugadores[acusadoId].moral).toBe(save.jugadores[acusadoId].moral + 5);
    expect(resuelto.jugadores.j7.moral).toBe(moralTercero);
  });

  it('(c) mediar y que escale: -8 a los protagonistas y -3 a todo el vestuario', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    const [quejosoId, acusadoId] = mensaje.vestuario!.jugadorIds;
    const moralTercero = save.jugadores.j7.moral;

    const resuelto = resolverEventoVestuario(save, mensaje.id, 2, rngNo());
    expect(resuelto.jugadores[quejosoId].moral).toBe(save.jugadores[quejosoId].moral - 11);
    expect(resuelto.jugadores[acusadoId].moral).toBe(save.jugadores[acusadoId].moral - 11);
    expect(resuelto.jugadores.j7.moral).toBe(moralTercero - 3);
  });

  it('deja un aviso en la bandeja y es idempotente', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    const resuelto = resolverEventoVestuario(save, mensaje.id, 1, rngSi());
    expect(resuelto.bandejaEntrada.length).toBe(save.bandejaEntrada.length + 1);

    const otraVez = resolverEventoVestuario(resuelto, mensaje.id, 0, rngSi());
    expect(otraVez).toBe(resuelto);
  });

  it('un índice de opción inválido no hace nada', () => {
    const { save, mensaje } = conConflicto({ j1: { moral: 30 } });
    expect(resolverEventoVestuario(save, mensaje.id, 7, rngSi())).toBe(save);
  });
});

// ── Resolución: "El fiestero" ─────────────────────────────────────────────────

describe('resolverEventoVestuario — el fiestero', () => {
  function conFiesta(sobre: Record<string, Partial<Jugador>> = {}) {
    const save = evaluarEventosVestuario(
      crearSave({ j5: { personalidad: 'fiestero' }, ...sobre }),
      rngSi(),
    );
    return { save, mensaje: pendiente(save) };
  }

  it('(a) multa: entra plata al club, el jugador se baja y no reincide por 10 jornadas', () => {
    const { save, mensaje } = conFiesta();
    const presupuesto = save.equipos.quilmes.presupuesto;
    const moral = save.jugadores.j5.moral;

    let s = resolverEventoVestuario(save, mensaje.id, 0, rngSi());
    expect(s.equipos.quilmes.presupuesto).toBe(
      presupuesto + save.jugadores.j5.contrato.salarioSemanal * 2,
    );
    expect(s.jugadores.j5.moral).toBe(moral - 12);

    // Ni siquiera con el RNG a favor vuelve a mandarse una durante el bloqueo.
    for (let i = 0; i < BLOQUEO_FIESTERO - 1; i++) {
      s = evaluarEventosVestuario(s, rngSi('otra'));
    }
    expect(s.bandejaEntrada.filter((m) => m.vestuario)).toHaveLength(1);
    // Vencido el bloqueo, vuelve a estar habilitado.
    s = evaluarEventosVestuario(s, rngSi('otra'));
    expect(s.bandejaEntrada.filter((m) => m.vestuario)).toHaveLength(2);
  });

  it('(b) charla con líder: 75 % de éxito → +5 de moral y se acomoda', () => {
    const { save, mensaje } = conFiesta({ j2: { personalidad: 'lider' } });
    expect(mensaje.vestuario?.liderId).toBe('j2');
    const moral = save.jugadores.j5.moral;

    // chance(0.75) con una tirada baja → éxito.
    const resuelto = resolverEventoVestuario(save, mensaje.id, 1, {
      ...crearRng('x'),
      chance: (p: number) => p >= 0.75,
    });
    expect(resuelto.jugadores.j5.moral).toBe(moral + 5);
  });

  it('(b) sin líder en el plantel la charla es mucho más difícil', () => {
    const { save, mensaje } = conFiesta();
    expect(mensaje.vestuario?.liderId).toBeUndefined();

    // Tirada que alcanza para 0.75 pero no para 0.40 → sin líder, falla.
    const rng: Rng = { ...crearRng('x'), chance: (p: number) => p >= 0.75 };
    const resuelto = resolverEventoVestuario(save, mensaje.id, 1, rng);
    expect(resuelto.jugadores.j5.moral).toBe(save.jugadores.j5.moral);
  });

  it('(b) si la charla falla, reincide antes (probabilidad al doble)', () => {
    const { save, mensaje } = conFiesta();
    let s = resolverEventoVestuario(save, mensaje.id, 1, rngNo());
    expect(s.flags['vestuario:fiesteroReincidente']).toBe(true);

    // Pasado el cooldown vuelve a aparecer sin esperar las 10 jornadas de la multa.
    for (let i = 0; i < COOLDOWN_VESTUARIO; i++) {
      s = evaluarEventosVestuario(s, rngSi('otra'));
    }
    expect(s.bandejaEntrada.filter((m) => m.vestuario)).toHaveLength(2);
  });

  it('(c) vista gorda: -4 al vestuario entero y llega en llantas al partido', () => {
    const { save, mensaje } = conFiesta();
    const moralOtro = save.jugadores.j7.moral;
    const cond = save.jugadores.j5.condicionFisica;

    const resuelto = resolverEventoVestuario(save, mensaje.id, 2, rngSi());
    expect(resuelto.jugadores.j7.moral).toBe(moralOtro - 4);
    expect(resuelto.jugadores.j5.condicionFisica).toBe(cond - 25);
    expect(resuelto.flags['vestuario:fiesteroReincidente']).toBe(true);
  });

  it('el evento se resuelve aunque el protagonista ya no esté en el club', () => {
    const { save, mensaje } = conFiesta();
    const jugadores = { ...save.jugadores };
    delete jugadores.j5;
    const sinFiestero: SaveGame = { ...save, jugadores };

    const resuelto = resolverEventoVestuario(sinFiestero, mensaje.id, 0, rngSi());
    expect(resuelto.bandejaEntrada.find((m) => m.id === mensaje.id)?.resuelto).toBe(true);
  });
});

// ── Preparador dudoso ─────────────────────────────────────────────────────────

/** Save con 12 jugadores y 3 derrotas consecutivas (condición "viene mal"). */
function crearSaveConMal(
  flags: Record<string, ValorFlag> = {},
  sobreJugadores: Record<string, Partial<Jugador>> = {},
): SaveGame {
  const ids = Array.from({ length: 12 }, (_, i) => `j${i + 1}`);
  const jugadores: Record<string, Jugador> = {};
  for (const id of ids) {
    jugadores[id] = crearJugador({ id, personalidad: 'profesional', ...sobreJugadores[id] });
  }
  // 3 derrotas consecutivas de Quilmes como local
  const partidos: Record<string, import('../src/domain/types').Partido> = {
    p1: { id: 'p1', competicionId: 'comp', fecha: 1, localId: 'quilmes', visitanteId: 'rival', jugado: true, golesLocal: 0, golesVisitante: 2, eventos: [] },
    p2: { id: 'p2', competicionId: 'comp', fecha: 2, localId: 'quilmes', visitanteId: 'rival', jugado: true, golesLocal: 0, golesVisitante: 1, eventos: [] },
    p3: { id: 'p3', competicionId: 'comp', fecha: 3, localId: 'quilmes', visitanteId: 'rival', jugado: true, golesLocal: 1, golesVisitante: 1, eventos: [] },
  };
  return {
    version: '0.1.6',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 5,
    equipos: { quilmes: crearEquipo(ids) },
    jugadores,
    competiciones: {},
    partidos,
    clubJugador: 'quilmes',
    tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
    flags,
    bandejaEntrada: [],
    cantera: {},
    palmares: [],
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

describe('preparador dudoso — generación del evento', () => {
  it('dispara con rngSi y equipo en mala racha', () => {
    const save = crearSaveConMal();
    const nuevo = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(nuevo);
    expect(msg.vestuario?.tipo).toBe('preparador-dudoso');
    expect(msg.opciones).toHaveLength(3);
    expect(msg.remitente).toBe('Preparador físico');
  });

  it('no dispara si el equipo viene ganando (sin racha mala)', () => {
    // Save sin partidos → estaViniendoMal devuelve false (menos de 3 partidos)
    const save = crearSave(); // sin partidos cargados
    const nuevo = evaluarEventosVestuario(save, rngSi());
    // Sin quejosos ni fiesteros, tampoco hay sacalo/fiestero
    expect(nuevo.bandejaEntrada).toHaveLength(0);
  });

  it('no dispara dos veces en la misma temporada', () => {
    // Marcar como ya disparado esta temporada
    const save = crearSaveConMal({ 'vestuario:preparadorTemporada': 2026 });
    const nuevo = evaluarEventosVestuario(save, rngSi());
    expect(nuevo.bandejaEntrada).toHaveLength(0);
  });

  it('dispara de nuevo en temporada siguiente', () => {
    const save = crearSaveConMal({ 'vestuario:preparadorTemporada': 2025 });
    const nuevo = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(nuevo);
    expect(msg.vestuario?.tipo).toBe('preparador-dudoso');
  });

  it('no dispara si hay un evento pendiente', () => {
    const save = crearSaveConMal();
    const con1 = evaluarEventosVestuario(save, rngSi()); // primer evento
    const con2 = evaluarEventosVestuario(con1, rngSi()); // no apila
    expect(con2.bandejaEntrada.filter((m) => m.vestuario && !m.resuelto)).toHaveLength(1);
  });
});

describe('preparador dudoso — resolución opción 0 (rechazar)', () => {
  it('no aplica ningún efecto y agrega aviso informativo', () => {
    const save = crearSaveConMal();
    const con1 = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(con1);
    const resuelto = resolverEventoVestuario(con1, msg.id, 0, rngNo());
    // El flag mejoraDudosa no se setea
    expect(resuelto.flags.mejoraDudosa).toBeFalsy();
    // El mensaje queda marcado resuelto
    expect(resuelto.bandejaEntrada.find((m) => m.id === msg.id)?.resuelto).toBe(true);
    // Aparece un aviso informativo
    const avisos = resuelto.bandejaEntrada.filter((m) => m.resuelto && m.id !== msg.id);
    expect(avisos.length).toBeGreaterThan(0);
    // Moral sin cambios (dentro de la tolerancia)
    const moralAntes = Object.values(con1.jugadores).reduce((s, j) => s + j.moral, 0);
    const moralDespues = Object.values(resuelto.jugadores).reduce((s, j) => s + j.moral, 0);
    expect(moralDespues).toBe(moralAntes);
  });
});

describe('preparador dudoso — resolución opción 1 (denunciar)', () => {
  it('sube relacionAfa +10, baja moral −3 del plantel, no setea mejoraDudosa', () => {
    const save = crearSaveConMal({ relacionAfa: 50 });
    const con1 = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(con1);
    const resuelto = resolverEventoVestuario(con1, msg.id, 1, rngNo());

    expect(resuelto.flags.relacionAfa).toBe(60);
    expect(resuelto.flags.mejoraDudosa).toBeFalsy();

    const moralMedia = (save: SaveGame) =>
      Object.values(save.jugadores).reduce((s, j) => s + j.moral, 0) / Object.values(save.jugadores).length;
    expect(moralMedia(resuelto)).toBeLessThan(moralMedia(con1));
  });
});

describe('preparador dudoso — resolución opción 2 (aceptar)', () => {
  it('setea mejoraDudosa=true y guarda la jornada de inicio', () => {
    const save = crearSaveConMal();
    const con1 = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(con1);
    const resuelto = resolverEventoVestuario(con1, msg.id, 2, rngNo());

    expect(resuelto.flags.mejoraDudosa).toBe(true);
    expect(resuelto.flags['vestuario:mejoraDudosaDesde']).toBe(5); // jornadaActual del save
  });
});

describe('evaluarEscandaloDoping — sin flag activa', () => {
  it('devuelve el mismo save si mejoraDudosa no está activa', () => {
    const save = crearSaveConMal();
    const resultado = evaluarEscandaloDoping(save, rngSi());
    expect(resultado).toBe(save); // referencia igual, no se creó copia
  });
});

describe('evaluarEscandaloDoping — expiración sin escándalo', () => {
  it('expira en silencio al llegar a VIGENCIA_MEJORA jornadas', () => {
    const save: SaveGame = {
      ...crearSaveConMal({
        mejoraDudosa: true,
        'vestuario:mejoraDudosaDesde': 1,
      }),
      jornadaActual: 1 + VIGENCIA_MEJORA, // exactamente al límite
    };
    // rngNo para que no caiga el escándalo (aunque en expiración no importa)
    const resultado = evaluarEscandaloDoping(save, rngNo());
    expect(resultado.flags.mejoraDudosa).toBeFalsy();
    // Se agrega aviso informativo
    expect(resultado.bandejaEntrada.some((m) => m.remitente === 'Preparador físico')).toBe(true);
    // Ningún jugador suspendido
    expect(Object.values(resultado.jugadores).every((j) => !j.suspendidoHasta)).toBe(true);
  });
});

describe('evaluarEscandaloDoping — escándalo completo', () => {
  it('aplica suspensiones, multa, moral, relacionAfa y setea escandaloDoping', () => {
    // Jugadores con diferentes partidos para que el orden sea determinista
    const sobreJugadores: Record<string, Partial<Jugador>> = {};
    for (let i = 1; i <= 12; i++) {
      sobreJugadores[`j${i}`] = {
        statsTemporada: { partidos: i * 2, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      };
    }
    const presupuestoInicial = 1_000_000;
    const save: SaveGame = {
      ...crearSaveConMal(
        { mejoraDudosa: true, 'vestuario:mejoraDudosaDesde': 1, relacionAfa: 80 },
        sobreJugadores,
      ),
      jornadaActual: 3, // dentro de VIGENCIA_MEJORA
      equipos: {
        quilmes: {
          ...crearEquipo(Array.from({ length: 12 }, (_, i) => `j${i + 1}`)),
          presupuesto: presupuestoInicial,
        },
      },
    };
    const resultado = evaluarEscandaloDoping(save, rngSi());

    // mejoraDudosa se limpió
    expect(resultado.flags.mejoraDudosa).toBeFalsy();
    expect(resultado.flags.escandaloDoping).toBe(true);

    // relacionAfa cayó −30
    expect(resultado.flags.relacionAfa).toBe(50); // 80 - 30

    // Al menos 3 jugadores suspendidos
    const suspendidos = Object.values(resultado.jugadores).filter((j) => j.suspendidoHasta);
    expect(suspendidos.length).toBeGreaterThanOrEqual(3);
    expect(suspendidos.length).toBeLessThanOrEqual(5);

    // Suspendidos tienen forma = 20
    for (const j of suspendidos) {
      expect(j.forma).toBe(20);
    }

    // Suspendidos corresponden a los que más partidos tenían
    const partidos = suspendidos.map((j) => j.statsTemporada.partidos);
    expect(Math.min(...partidos)).toBeGreaterThan(10); // los de más minutos (i*2 con i alto)

    // Multa aplicada al presupuesto
    const multaEsperada = Math.max(MULTA_MINIMA_DOPING, Math.round(presupuestoInicial * PORCENTAJE_MULTA_DOPING));
    expect(resultado.equipos.quilmes.presupuesto).toBe(presupuestoInicial - multaEsperada);

    // Moral del plantel bajó −10
    const moralMedia = (s: SaveGame) =>
      Object.values(s.jugadores).reduce((sum, j) => sum + j.moral, 0) / Object.values(s.jugadores).length;
    expect(moralMedia(resultado)).toBeLessThan(moralMedia(save));

    // Aviso en la bandeja
    expect(resultado.bandejaEntrada.some((m) => m.remitente === 'AFA / Prensa')).toBe(true);
  });

  it('suspensión dura al menos SUSPENSION_MIN jornadas', () => {
    const save: SaveGame = {
      ...crearSaveConMal({ mejoraDudosa: true, 'vestuario:mejoraDudosaDesde': 1 }),
      jornadaActual: 3,
    };
    const resultado = evaluarEscandaloDoping(save, rngSi());
    const suspendidos = Object.values(resultado.jugadores).filter((j) => j.suspendidoHasta);
    for (const j of suspendidos) {
      expect((j.suspendidoHasta ?? 0) - 3).toBeGreaterThanOrEqual(SUSPENSION_MIN);
    }
  });

  it('promueve juveniles de cantera si quedan menos de 11 habilitados', () => {
    // Solo 4 jugadores disponibles; 8 van a ser suspendidos... pero en el save
    // tenemos 12 players y suspendemos hasta 5, entonces probamos con plantel chico.
    const idsChicos = ['j1', 'j2', 'j3', 'j4', 'j5'];
    const jugsChicos: Record<string, Jugador> = {};
    for (const id of idsChicos) {
      jugsChicos[id] = crearJugador({
        id,
        statsTemporada: { partidos: 10, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      });
    }
    const idCantera = ['jc1', 'jc2', 'jc3', 'jc4', 'jc5', 'jc6', 'jc7', 'jc8', 'jc9', 'jc10', 'jc11', 'jc12'];
    const juvsCantera: Record<string, Jugador> = {};
    for (const id of idCantera) {
      juvsCantera[id] = crearJugador({ id, esJuvenil: true });
    }
    const saveChico: SaveGame = {
      version: '0.1.6',
      seed: 'test-seed',
      fechaCreacion: '2026-01-01T00:00:00.000Z',
      temporadaActual: 2026,
      jornadaActual: 3,
      equipos: {
        quilmes: {
          ...crearEquipo(idsChicos),
          presupuesto: 500_000,
        },
      },
      jugadores: { ...jugsChicos, ...juvsCantera },
      competiciones: {},
      partidos: {},
      clubJugador: 'quilmes',
      tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
      flags: { mejoraDudosa: true, 'vestuario:mejoraDudosaDesde': 1 },
      bandejaEntrada: [],
      cantera: { quilmes: idCantera },
      palmares: [],
      campeonesHistoricos: [],
      historialPromedios: {},
    };

    const resultado = evaluarEscandaloDoping(saveChico, rngSi());
    const clubFinal = resultado.equipos.quilmes;
    const habilitados = clubFinal.jugadores.filter((id) => {
      const j = resultado.jugadores[id];
      return j && !j.lesionado.activa && !j.suspendidoHasta;
    });
    expect(habilitados.length).toBeGreaterThanOrEqual(11);
  });

  it('no dispara escándalo si rngNo (tirada cae en false)', () => {
    const save: SaveGame = {
      ...crearSaveConMal({ mejoraDudosa: true, 'vestuario:mejoraDudosaDesde': 1 }),
      jornadaActual: 3,
    };
    const resultado = evaluarEscandaloDoping(save, rngNo());
    // Sin cambios: los jugadores no están suspendidos
    expect(Object.values(resultado.jugadores).every((j) => !j.suspendidoHasta)).toBe(true);
    expect(resultado.flags.mejoraDudosa).toBe(true); // sigue activo
  });
});

describe('preparador dudoso — ciclo completo (aceptar → boost → escándalo)', () => {
  it('el boost desaparece después del escándalo', () => {
    const save = crearSaveConMal();

    // 1. Disparar evento
    const con1 = evaluarEventosVestuario(save, rngSi());
    const msg = pendiente(con1);

    // 2. Aceptar → mejoraDudosa activa
    const con2 = resolverEventoVestuario(con1, msg.id, 2, rngNo());
    expect(con2.flags.mejoraDudosa).toBe(true);

    // 3. Jornada siguiente: escándalo (rngSi fuerza el chance)
    const con3: SaveGame = { ...con2, jornadaActual: 6 }; // jornadaActual 5 + 1
    const con4 = evaluarEscandaloDoping(con3, rngSi());

    // 4. Boost limpiado
    expect(con4.flags.mejoraDudosa).toBeFalsy();
    expect(con4.flags.escandaloDoping).toBe(true);
  });
});

// ── Determinismo ──────────────────────────────────────────────────────────────

describe('vestuarioEngine — determinismo', () => {
  it('misma seed y mismo save → mismo evento', () => {
    const save = crearSave({ j1: { moral: 20 }, j5: { personalidad: 'fiestero' } });
    const a = evaluarEventosVestuario(save, crearRng('igual'));
    const b = evaluarEventosVestuario(save, crearRng('igual'));
    expect(a.bandejaEntrada.map((m) => m.vestuario?.jugadorIds)).toEqual(
      b.bandejaEntrada.map((m) => m.vestuario?.jugadorIds),
    );
  });

  it('la resolución con la misma tirada da el mismo resultado', () => {
    const save = evaluarEventosVestuario(crearSave({ j1: { moral: 20 } }), rngSi());
    const msg = pendiente(save);
    const a = resolverEventoVestuario(save, msg.id, 2, crearRng('tirada'));
    const b = resolverEventoVestuario(save, msg.id, 2, crearRng('tirada'));
    expect(a.jugadores).toEqual(b.jugadores);
  });

  it('no muta el save de entrada', () => {
    const save = crearSave({ j1: { moral: 20 } });
    const copia = JSON.parse(JSON.stringify(save)) as SaveGame;
    const nuevo = evaluarEventosVestuario(save, rngSi());
    resolverEventoVestuario(nuevo, pendiente(nuevo).id, 1, rngSi());
    expect(save).toEqual(copia);
  });
});
