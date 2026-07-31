// Tests de Fase 7 — Sistema de eventos (eventEngine).
// Saves sintéticos mínimos para aislar disparadores, efectos y resolución de
// opciones sin depender de los datos reales del mundo.

import { describe, expect, it } from 'vitest';
import { crearRng, type Rng } from '../src/engine/rng';
import {
  evaluarEventos,
  aplicarEfecto,
  crearMensajeDesdeEvento,
  decisionesPendientes,
  resolverElegirOpcion,
  resolverOperativoPapelitos,
  resolverClasicoFantasma,
  descensosHistoricos,
  relacionAfa,
  relacionHinchada,
  puedeAscender,
  EVENTOS,
  type ContextoEvento,
} from '../src/engine/eventEngine';
import type {
  Competicion,
  Equipo,
  MensajeInbox,
  Partido,
  SaveGame,
  ValorFlag,
} from '../src/domain/types';

// ── Fábrica de datos sintéticos ───────────────────────────────────────────────

function crearCompeticion(): Competicion {
  return {
    id: 'test-comp-2026',
    nombre: 'Test Liga',
    temporada: 2026,
    nivel: 2,
    formato: 'liga-unica',
    cantidadEquipos: 4,
    equipos: ['quilmes'],
    ascenderA: 'primera-div-2027',
    descenderA: 'primera-b-2027',
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [
        { tipo: 'directo', cantidad: 2, descripcion: 'Ascenso directo' },
        { tipo: 'reducido', cantidad: 1, descripcion: 'Reducido' },
      ],
      descensos: [{ tipo: 'tabla-anual', cantidad: 3, descripcion: 'Descenso' }],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
    },
  };
}

function crearEquipoQuilmes(): Equipo {
  return {
    id: 'quilmes',
    nombre: 'Quilmes',
    nombreCorto: 'Quilmes',
    estadio: 'Centenario',
    colores: { primario: '#fff', secundario: '#0a2240' },
    jugadores: [],
    presupuesto: 500000,
    reputacion: 55,
    hinchada: 70,
    categoriaActual: 'test-comp-2026',
    esControladoPorJugador: true,
  };
}

function crearSaveBase(flags: Record<string, ValorFlag> = {}): SaveGame {
  const comp = crearCompeticion();
  return {
    version: '0.1.0',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: { quilmes: crearEquipoQuilmes() },
    jugadores: {},
    competiciones: { [comp.id]: comp },
    partidos: {},
    clubJugador: 'quilmes',
    flags,
    bandejaEntrada: [],
    palmares: [],
  };
}

/** RNG que fuerza chance()=true (p=1) pero mantiene pick() determinista por seed. */
function rngForzado(seed = 'forzado'): Rng {
  const base = crearRng(seed);
  return { ...base, chance: () => true };
}

/** Partido sintético de la competición de test. */
function crearPartido(sobre: Partial<Partido> = {}): Partido {
  return {
    id: 'p-test',
    competicionId: 'test-comp-2026',
    fecha: 2,
    localId: 'quilmes',
    visitanteId: 'banfield',
    jugado: false,
    golesLocal: 0,
    golesVisitante: 0,
    eventos: [],
    ...sobre,
  };
}

/** Save con un jugador en el plantel para verificar efectos sobre la moral. */
function conJugador(save: SaveGame, moral = 70): SaveGame {
  return {
    ...save,
    jugadores: {
      j1: {
        id: 'j1',
        nombre: 'Tester',
        posicion: 'DEL',
        edad: 25,
        dorsal: 9,
        nacionalidad: 'ARG',
        atributos: { ataque: 70, defensa: 40, pase: 60, fisico: 65, arquero: 1 },
        moral,
        condicionFisica: 100,
        lesionado: { activa: false, semanasRestantes: 0 },
        contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
        valorMercado: 100000,
        statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
        esStatGenerado: true,
      },
    },
    equipos: { quilmes: { ...save.equipos.quilmes, jugadores: ['j1'] } },
  };
}

/** Contexto fuera de la mitad de torneo (AFA no puede disparar). */
function contextoNeutro(rng: Rng = crearRng('x')): ContextoEvento {
  return { jornada: 1, jornadasTotales: 10, rng };
}

// ── evaluarEventos: disparadores ──────────────────────────────────────────────

describe('evaluarEventos — La Bruja', () => {
  it('dispara "la-bruja" cuando temporadasSinAscender >= 3', () => {
    const save = crearSaveBase({ temporadasSinAscender: 3 });
    const disparos = evaluarEventos(save, contextoNeutro());

    const bruja = disparos.find((d) => d.eventoId === 'la-bruja');
    expect(bruja).toBeDefined();
    expect(bruja!.opciones.length).toBe(2);
  });

  it('NO dispara "la-bruja" si ya tiene la flag de consumido (unaVezPorPartida)', () => {
    const save = crearSaveBase({
      temporadasSinAscender: 3,
      'evento:la-bruja:consumido': true,
    });
    const disparos = evaluarEventos(save, contextoNeutro());

    expect(disparos.find((d) => d.eventoId === 'la-bruja')).toBeUndefined();
  });

  it('dispara "la-bruja" también por finalesPerdidas >= 2', () => {
    const save = crearSaveBase({ finalesPerdidas: 2 });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'la-bruja')).toBeDefined();
  });

  it('NO dispara "la-bruja" sin condiciones cumplidas', () => {
    const save = crearSaveBase({ temporadasSinAscender: 1, finalesPerdidas: 1 });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'la-bruja')).toBeUndefined();
  });

  it('NO dispara por sequía de ascensos si el club ya está en la máxima categoría', () => {
    // En Primera no hay a dónde ascender: la señora no puede venir a cobrar por
    // un ascenso que no existe (y `puedeAscender` lo dice).
    const base = crearSaveBase({ temporadasSinAscender: 5 });
    const comp = base.competiciones['test-comp-2026'];
    const enPrimera: SaveGame = {
      ...base,
      competiciones: {
        'test-comp-2026': {
          ...comp,
          ascenderA: undefined,
          reglas: { ...comp.reglas, ascensos: [] },
        },
      },
    };
    expect(puedeAscender(enPrimera)).toBe(false);
    expect(puedeAscender(base)).toBe(true);

    const disparos = evaluarEventos(enPrimera, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'la-bruja')).toBeUndefined();

    // Pero perder finales (que solo pasa peleando un ascenso) la sigue trayendo.
    const conFinales: SaveGame = { ...enPrimera, flags: { finalesPerdidas: 2 } };
    expect(
      evaluarEventos(conFinales, contextoNeutro()).find((d) => d.eventoId === 'la-bruja'),
    ).toBeDefined();
  });
});

describe('evaluarEventos — La AFA', () => {
  it('dispara "afa-cambia-reglas" en mitad de torneo con p forzado a 1', () => {
    const save = crearSaveBase();
    const ctx: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado() };
    const disparos = evaluarEventos(save, ctx);

    const afa = disparos.find((d) => d.eventoId === 'afa-cambia-reglas');
    expect(afa).toBeDefined();
    // La variante (impuesta) se aplica ya; las opciones son la reacción del DT
    // ante el comunicado (acatar/quejarse), no una elección de la variante.
    expect(afa!.opciones).toHaveLength(2);
    expect(afa!.efectosInmediatos.some((e) => e.tipo === 'modConfigCompeticion')).toBe(true);
  });

  it('NO dispara "afa-cambia-reglas" fuera de la mitad de torneo', () => {
    const save = crearSaveBase();
    const ctx: ContextoEvento = { jornada: 4, jornadasTotales: 10, rng: rngForzado() };
    const disparos = evaluarEventos(save, ctx);
    expect(disparos.find((d) => d.eventoId === 'afa-cambia-reglas')).toBeUndefined();
  });

  it('determinismo: misma seed → mismo evento AFA elegido', () => {
    const save = crearSaveBase();
    const ctx1: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado('det') };
    const ctx2: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado('det') };

    const afa1 = evaluarEventos(save, ctx1).find((d) => d.eventoId === 'afa-cambia-reglas');
    const afa2 = evaluarEventos(save, ctx2).find((d) => d.eventoId === 'afa-cambia-reglas');

    expect(afa1).toBeDefined();
    expect(afa2).toBeDefined();
    expect(afa1!.cuerpoMensaje).toBe(afa2!.cuerpoMensaje);
    expect(afa1!.efectosInmediatos).toEqual(afa2!.efectosInmediatos);
  });
});

// ── aplicarEfecto ──────────────────────────────────────────────────────────────

describe('aplicarEfecto', () => {
  it('setFlag escribe correctamente en save.flags', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, { tipo: 'setFlag', flag: 'maldicionBruja', valor: true });
    expect(nuevo.flags.maldicionBruja).toBe(true);
    // No muta el original
    expect(save.flags.maldicionBruja).toBeUndefined();
  });

  it('modPresupuesto suma el delta al club del jugador', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, { tipo: 'modPresupuesto', delta: -150000 });
    expect(nuevo.equipos.quilmes.presupuesto).toBe(350000);
  });

  it('modRelacionHinchada arranca en 50 y clampea igual que la AFA', () => {
    const save = crearSaveBase();
    expect(relacionHinchada(save)).toBe(50);

    const contenta = aplicarEfecto(save, { tipo: 'modRelacionHinchada', delta: 20 });
    expect(relacionHinchada(contenta)).toBe(70);

    const idolatria = aplicarEfecto(contenta, { tipo: 'modRelacionHinchada', delta: 99 });
    expect(relacionHinchada(idolatria)).toBe(100);

    const rota = aplicarEfecto(save, { tipo: 'modRelacionHinchada', delta: -99 });
    expect(relacionHinchada(rota)).toBe(0);
  });

  it('la moral tiene rendimientos decrecientes: arriba de 85 subirla cuesta el triple', () => {
    const conPlantel = (moral: number): SaveGame => {
      const base = crearSaveBase();
      return {
        ...base,
        equipos: { quilmes: { ...base.equipos.quilmes, jugadores: ['j1'] } },
        jugadores: {
          j1: {
            id: 'j1',
            nombre: 'Tester',
            posicion: 'DEL',
            edad: 25,
            dorsal: 9,
            nacionalidad: 'ARG',
            atributos: { ataque: 70, defensa: 40, pase: 60, fisico: 65, arquero: 1 },
            moral,
            condicionFisica: 100,
            lesionado: { activa: false, semanasRestantes: 0 },
            contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
            valorMercado: 100000,
            statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
            esStatGenerado: true,
          },
        },
      };
    };
    const subir = (moral: number): number =>
      aplicarEfecto(conPlantel(moral), { tipo: 'modMoralPlantel', delta: 10 }).jugadores.j1.moral;

    expect(subir(60)).toBe(70); // completo
    expect(subir(78)).toBe(85); // +6.5 → 84.5 redondeado
    expect(subir(90)).toBe(94); // +3.5 → 93.5 redondeado

    // Las bajadas siguen pegando enteras: la euforia no protege de un golpe.
    expect(
      aplicarEfecto(conPlantel(90), { tipo: 'modMoralPlantel', delta: -10 }).jugadores.j1.moral,
    ).toBe(80);
  });

  it('modConfigCompeticion suspende descensos en caliente', () => {
    const save = crearSaveBase();
    expect(save.competiciones['test-comp-2026'].reglas.descensos).toHaveLength(1);

    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { suspenderDescensos: true },
    });
    expect(nuevo.competiciones['test-comp-2026'].reglas.descensos).toHaveLength(0);
    // El original sigue intacto (pureza)
    expect(save.competiciones['test-comp-2026'].reglas.descensos).toHaveLength(1);
  });

  it('modConfigCompeticion soloUnAscenso deja un único ascenso directo', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { soloUnAscenso: true },
    });
    const ascensos = nuevo.competiciones['test-comp-2026'].reglas.ascensos;
    expect(ascensos).toHaveLength(1);
    expect(ascensos[0].tipo).toBe('directo');
    expect(ascensos[0].cantidad).toBe(1);
  });

  it('modConfigCompeticion ampliarCategoria aumenta cantidadEquipos', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { ampliarCategoria: 2 },
    });
    expect(nuevo.competiciones['test-comp-2026'].cantidadEquipos).toBe(6);
  });

  it('modConfigCompeticion nuevoCriterioDesempate reemplaza los criterios', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { nuevoCriterioDesempate: ['puntos', 'goles-favor', 'sorteo'] },
    });
    expect(nuevo.competiciones['test-comp-2026'].reglas.criteriosDesempate).toEqual([
      'puntos', 'goles-favor', 'sorteo',
    ]);
  });

  it('modConfigCompeticion ascensoDirectoPorZona reescribe reglas.ascensos con un solo directo', () => {
    const save = crearSaveBase();
    // liga-unica: nZonas = 1 → cantidad total = 2 × 1 = 2
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { ascensoDirectoPorZona: 2 },
    });
    const ascensos = nuevo.competiciones['test-comp-2026'].reglas.ascensos;
    expect(ascensos).toHaveLength(1);
    expect(ascensos[0].tipo).toBe('directo');
    expect(ascensos[0].cantidad).toBe(2);
    // El original no se mutó
    expect(save.competiciones['test-comp-2026'].reglas.ascensos).toHaveLength(2);
  });

  it('modConfigCompeticion ascensoDirectoPorZona multiplica por zonas cuando hay zonaEquipos', () => {
    const comp = crearCompeticion();
    const compZonas: Competicion = {
      ...comp,
      formato: 'zonas',
      zonaEquipos: [['quilmes', 'r1'], ['r2', 'r3']],
    };
    const save: SaveGame = {
      ...crearSaveBase(),
      competiciones: { [compZonas.id]: compZonas },
    };
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { ascensoDirectoPorZona: 2 },
    });
    // 2 zonas × 2 = 4 ascensos directos
    expect(nuevo.competiciones['test-comp-2026'].reglas.ascensos[0].cantidad).toBe(4);
  });

  it('modConfigCompeticion nuevoSistemaDescenso reemplaza reglas.descensos', () => {
    const save = crearSaveBase();
    const nuevoDescenso = [
      { tipo: 'tabla-anual' as const, cantidad: 3, descripcion: 'Tres bajan (AFA)' },
    ];
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { nuevoSistemaDescenso: nuevoDescenso },
    });
    const descensos = nuevo.competiciones['test-comp-2026'].reglas.descensos;
    expect(descensos).toHaveLength(1);
    expect(descensos[0].cantidad).toBe(3);
    // El original no se mutó
    expect(save.competiciones['test-comp-2026'].reglas.descensos).toHaveLength(1);
  });

  it('modConfigCompeticion golVisitanteDobleReducido setea comp.flags', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, {
      tipo: 'modConfigCompeticion',
      cambioConfig: { golVisitanteDobleReducido: true },
    });
    expect(nuevo.competiciones['test-comp-2026'].flags?.golVisitanteDobleReducido).toBe(true);
    // El save original no tiene ese flag
    expect(save.competiciones['test-comp-2026'].flags).toBeUndefined();
  });

  it('mostrarMensaje agrega un mensaje resuelto a la bandeja', () => {
    const save = crearSaveBase();
    const nuevo = aplicarEfecto(save, {
      tipo: 'mostrarMensaje',
      remitente: 'AFA',
      titulo: 'Hola',
      cuerpo: 'Mundo',
    });
    expect(nuevo.bandejaEntrada).toHaveLength(1);
    expect(nuevo.bandejaEntrada[0].resuelto).toBe(true);
    expect(nuevo.bandejaEntrada[0].titulo).toBe('Hola');
  });

  it('modRelacionAfa suma el delta y clampea 0-100', () => {
    const save = crearSaveBase({ relacionAfa: 95 });
    const subeClampeado = aplicarEfecto(save, { tipo: 'modRelacionAfa', delta: 20 });
    expect(subeClampeado.flags.relacionAfa).toBe(100);

    const baja = aplicarEfecto(crearSaveBase({ relacionAfa: 30 }), {
      tipo: 'modRelacionAfa',
      delta: -50,
    });
    expect(baja.flags.relacionAfa).toBe(0);

    // Sin flag previa, parte del default (50)
    const desdeDefault = aplicarEfecto(crearSaveBase(), { tipo: 'modRelacionAfa', delta: 8 });
    expect(desdeDefault.flags.relacionAfa).toBe(58);

    // No muta el original (pureza)
    expect(save.flags.relacionAfa).toBe(95);
  });
});

// ── relacionAfa (GDD §9) ─────────────────────────────────────────────────────

describe('relacionAfa', () => {
  it('arranca en 50 sin flag y lee la flag cuando existe', () => {
    expect(relacionAfa(crearSaveBase())).toBe(50);
    expect(relacionAfa(crearSaveBase({ relacionAfa: 80 }))).toBe(80);
  });
});

// ── Ponderación de variantesImpuesto por relación con la AFA ─────────────────

describe('evaluarEventos — ponderación de variantes AFA por relación', () => {
  const eventoAfa = EVENTOS.find((e) => e.id === 'afa-cambia-reglas')!;

  function tonoDeVariante(cuerpoMensaje: string): string {
    return eventoAfa.variantesImpuesto?.find((v) => v.cuerpoMensaje === cuerpoMensaje)?.tono ?? 'sin-tono';
  }

  function frecuenciaTono(relacionAfaFlag: number | undefined, N = 300): Record<string, number> {
    const freq: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const save = crearSaveBase(relacionAfaFlag === undefined ? {} : { relacionAfa: relacionAfaFlag });
      const ctx: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado(`peso-${relacionAfaFlag}-${i}`) };
      const disparo = evaluarEventos(save, ctx).find((d) => d.eventoId === 'afa-cambia-reglas')!;
      const tono = tonoDeVariante(disparo.cuerpoMensaje);
      freq[tono] = (freq[tono] ?? 0) + 1;
    }
    return freq;
  }

  it('relación alta (>=75) favorece las variantes "favorable" frente a la zona neutral', () => {
    const neutral = frecuenciaTono(50);
    const alta = frecuenciaTono(90);
    expect(alta.favorable ?? 0).toBeGreaterThan(neutral.favorable ?? 0);
  });

  it('relación baja (<=25) favorece las variantes "desfavorable" frente a la zona neutral', () => {
    const neutral = frecuenciaTono(50);
    const baja = frecuenciaTono(10);
    expect(baja.desfavorable ?? 0).toBeGreaterThan(neutral.desfavorable ?? 0);
  });

  it('sin flag (default 50) se comporta igual que relacionAfa=50 explícito — mismo seed, misma variante', () => {
    const ctxSinFlag: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado('sin-flag-det') };
    const ctxConFlag: ContextoEvento = { jornada: 5, jornadasTotales: 10, rng: rngForzado('sin-flag-det') };
    const sinFlag = evaluarEventos(crearSaveBase(), ctxSinFlag).find(
      (d) => d.eventoId === 'afa-cambia-reglas',
    )!;
    const conFlag = evaluarEventos(crearSaveBase({ relacionAfa: 50 }), ctxConFlag).find(
      (d) => d.eventoId === 'afa-cambia-reglas',
    )!;
    expect(sinFlag.cuerpoMensaje).toBe(conFlag.cuerpoMensaje);
  });
});

// ── Eventos umbral de relación con la AFA ────────────────────────────────────

describe('evaluarEventos — eventos umbral de relación con la AFA', () => {
  it('relación <= 15 dispara "viamonte-no-atiende" con una multa chica', () => {
    const save = crearSaveBase({ relacionAfa: 10 });
    const disparo = evaluarEventos(save, contextoNeutro()).find(
      (d) => d.eventoId === 'viamonte-no-atiende',
    );
    expect(disparo).toBeDefined();
    expect(
      disparo!.efectosInmediatos.some((e) => e.tipo === 'modPresupuesto' && (e.delta ?? 0) < 0),
    ).toBe(true);
  });

  it('relación >= 90 dispara "amigos-de-la-casa" con un ingreso', () => {
    const save = crearSaveBase({ relacionAfa: 95 });
    const disparo = evaluarEventos(save, contextoNeutro()).find(
      (d) => d.eventoId === 'amigos-de-la-casa',
    );
    expect(disparo).toBeDefined();
    expect(
      disparo!.efectosInmediatos.some((e) => e.tipo === 'modPresupuesto' && (e.delta ?? 0) > 0),
    ).toBe(true);
  });

  it('con relación neutral (50) ninguno de los dos eventos umbral dispara', () => {
    const save = crearSaveBase({ relacionAfa: 50 });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'viamonte-no-atiende')).toBeUndefined();
    expect(disparos.find((d) => d.eventoId === 'amigos-de-la-casa')).toBeUndefined();
  });

  it('cada uno es unaVezPorPartida: no vuelve a disparar tras consumirse', () => {
    const save = crearSaveBase({ relacionAfa: 10, 'evento:viamonte-no-atiende:consumido': true });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'viamonte-no-atiende')).toBeUndefined();
  });
});

// ── crearMensajeDesdeEvento ─────────────────────────────────────────────────────

describe('crearMensajeDesdeEvento', () => {
  it('un evento con opciones queda sin resolver; uno sin opciones (informativo) queda resuelto', () => {
    const save = crearSaveBase({ temporadasSinAscender: 3 });
    const bruja = evaluarEventos(save, contextoNeutro())[0];
    const mensaje = crearMensajeDesdeEvento(bruja, save);
    expect(mensaje.resuelto).toBe(false);
    expect(mensaje.opciones).toHaveLength(2);

    const informativo = { ...bruja, opciones: [] };
    const mensajeInformativo = crearMensajeDesdeEvento(informativo, save);
    expect(mensajeInformativo.resuelto).toBe(true);
  });

  it('afa-cambia-reglas ahora tiene opciones de reacción: el mensaje queda sin resolver', () => {
    const afa = evaluarEventos(crearSaveBase(), {
      jornada: 5,
      jornadasTotales: 10,
      rng: rngForzado(),
    }).find((d) => d.eventoId === 'afa-cambia-reglas')!;
    const mensajeAfa = crearMensajeDesdeEvento(afa, crearSaveBase());
    expect(mensajeAfa.resuelto).toBe(false);
    expect(mensajeAfa.opciones).toHaveLength(2);
  });
});

// ── resolverElegirOpcion ────────────────────────────────────────────────────────

describe('resolverElegirOpcion', () => {
  function saveConMensajeBruja(): SaveGame {
    const base = crearSaveBase({ temporadasSinAscender: 3 });
    const bruja = evaluarEventos(base, contextoNeutro())[0];
    const mensaje: MensajeInbox = crearMensajeDesdeEvento(bruja, base);
    return { ...base, bandejaEntrada: [mensaje] };
  }

  it('aplica los efectos de la opción elegida (pagar a la bruja) y marca resuelto', () => {
    const save = saveConMensajeBruja();
    const mensajeId = save.bandejaEntrada[0].id;

    const nuevo = resolverElegirOpcion(save, mensajeId, 0); // opción "Pagar"

    expect(nuevo.flags.favorBruja).toBe(true);
    expect(nuevo.equipos.quilmes.presupuesto).toBe(350000); // 500000 - 150000
    const msg = nuevo.bandejaEntrada.find((m) => m.id === mensajeId)!;
    expect(msg.resuelto).toBe(true);
    expect(msg.leido).toBe(true);
  });

  it('la opción "no pagar" setea maldicionBruja y baja moral', () => {
    const base = saveConMensajeBruja();
    // Agregar un jugador para verificar la baja de moral
    const save: SaveGame = {
      ...base,
      jugadores: {
        j1: {
          id: 'j1',
          nombre: 'Tester',
          posicion: 'DEL',
          edad: 25,
          dorsal: 9,
          nacionalidad: 'ARG',
          atributos: { ataque: 70, defensa: 40, pase: 60, fisico: 65, arquero: 1 },
          moral: 70,
          condicionFisica: 100,
          lesionado: { activa: false, semanasRestantes: 0 },
          contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
          valorMercado: 100000,
          statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
          esStatGenerado: true,
        },
      },
      equipos: {
        quilmes: { ...base.equipos.quilmes, jugadores: ['j1'] },
      },
    };
    const mensajeId = save.bandejaEntrada[0].id;

    const nuevo = resolverElegirOpcion(save, mensajeId, 1); // opción "No pagar"

    expect(nuevo.flags.maldicionBruja).toBe(true);
    expect(nuevo.flags.temporadasMaldito).toBe(3);
    expect(nuevo.jugadores.j1.moral).toBe(62); // 70 - 8
  });

  it('es idempotente: un mensaje ya resuelto no vuelve a aplicar efectos', () => {
    const save = saveConMensajeBruja();
    const mensajeId = save.bandejaEntrada[0].id;
    const unaVez = resolverElegirOpcion(save, mensajeId, 0);
    const dosVeces = resolverElegirOpcion(unaVez, mensajeId, 0);
    expect(dosVeces.equipos.quilmes.presupuesto).toBe(unaVez.equipos.quilmes.presupuesto);
  });
});

// ── La deuda de la bruja ────────────────────────────────────────────────────────

describe('evaluarEventos — La deuda de la bruja', () => {
  it('dispara con maldicionBruja activa y finalesPerdidas >= 3', () => {
    const save = crearSaveBase({ maldicionBruja: true, finalesPerdidas: 3 });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'la-deuda-de-la-bruja')).toBeDefined();
  });

  it('NO dispara sin la maldición aunque haya finales perdidas (compuerta flagRequerida)', () => {
    const save = crearSaveBase({ finalesPerdidas: 4 });
    const disparos = evaluarEventos(save, contextoNeutro());
    expect(disparos.find((d) => d.eventoId === 'la-deuda-de-la-bruja')).toBeUndefined();
  });

  it('pagar la deuda levanta la maldición y descuenta $400.000', () => {
    const base = crearSaveBase({ maldicionBruja: true, temporadasMaldito: 2, finalesPerdidas: 3 });
    const deuda = evaluarEventos(base, contextoNeutro()).find(
      (d) => d.eventoId === 'la-deuda-de-la-bruja',
    )!;
    const mensaje = crearMensajeDesdeEvento(deuda, base);
    const save = { ...base, bandejaEntrada: [mensaje] };

    const nuevo = resolverElegirOpcion(save, mensaje.id, 0); // opción "Pagar la deuda"

    expect(nuevo.flags.maldicionBruja).toBeFalsy();
    expect(nuevo.flags.temporadasMaldito).toBe(0);
    expect(nuevo.equipos.quilmes.presupuesto).toBe(100000); // 500000 - 400000
  });

  it('no pagar extiende la maldición a 5 temporadas', () => {
    const base = crearSaveBase({ maldicionBruja: true, temporadasMaldito: 1, finalesPerdidas: 3 });
    const deuda = evaluarEventos(base, contextoNeutro()).find(
      (d) => d.eventoId === 'la-deuda-de-la-bruja',
    )!;
    const mensaje = crearMensajeDesdeEvento(deuda, base);
    const save = { ...base, bandejaEntrada: [mensaje] };

    const nuevo = resolverElegirOpcion(save, mensaje.id, 1); // opción "Ni un peso"

    expect(nuevo.flags.maldicionBruja).toBe(true);
    expect(nuevo.flags.temporadasMaldito).toBe(5);
  });
});

// ── Operativo papelitos ─────────────────────────────────────────────────────────

describe('evaluarEventos — Operativo papelitos (proximoRivalClasico)', () => {
  it('dispara cuando el próximo partido es contra un clásico rival', () => {
    const save = { ...crearSaveBase(), partidos: { 'p-test': crearPartido() } };
    const ctx: ContextoEvento = { jornada: 1, jornadasTotales: 10, rng: rngForzado() };
    const disparos = evaluarEventos(save, ctx);
    expect(disparos.find((d) => d.eventoId === 'operativo-papelitos')).toBeDefined();
  });

  it('NO dispara si el próximo rival no es clásico', () => {
    const save = {
      ...crearSaveBase(),
      partidos: { 'p-test': crearPartido({ visitanteId: 'ferro' }) },
    };
    const ctx: ContextoEvento = { jornada: 1, jornadasTotales: 10, rng: rngForzado() };
    const disparos = evaluarEventos(save, ctx);
    expect(disparos.find((d) => d.eventoId === 'operativo-papelitos')).toBeUndefined();
  });

  it('NO dispara si el clásico no es la próxima jornada o ya se jugó', () => {
    const lejos = { ...crearSaveBase(), partidos: { 'p-test': crearPartido({ fecha: 5 }) } };
    const jugado = { ...crearSaveBase(), partidos: { 'p-test': crearPartido({ jugado: true }) } };
    const ctx = (): ContextoEvento => ({ jornada: 1, jornadasTotales: 10, rng: rngForzado() });
    expect(evaluarEventos(lejos, ctx()).find((d) => d.eventoId === 'operativo-papelitos')).toBeUndefined();
    expect(evaluarEventos(jugado, ctx()).find((d) => d.eventoId === 'operativo-papelitos')).toBeUndefined();
  });
});

describe('resolverOperativoPapelitos', () => {
  const clasicoJugado = (golesLocal: number, golesVisitante: number): Partido =>
    crearPartido({ jugado: true, golesLocal, golesVisitante });

  it('ganar el clásico con operativo sube la moral y limpia la flag', () => {
    const save = conJugador(crearSaveBase({ operativoPapelitos: true }));
    const nuevo = resolverOperativoPapelitos(save, clasicoJugado(2, 0));

    expect(nuevo.flags.operativoPapelitos).toBeUndefined();
    expect(nuevo.jugadores.j1.moral).toBe(78); // 70 + 8
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'Peña Cervecera')).toBe(true);
  });

  it('perder el clásico con operativo golpea la moral y la prensa se burla', () => {
    const save = conJugador(crearSaveBase({ operativoPapelitos: true }));
    // Quilmes es local y pierde 0-3
    const nuevo = resolverOperativoPapelitos(save, clasicoJugado(0, 3));

    expect(nuevo.flags.operativoPapelitos).toBeUndefined();
    expect(nuevo.jugadores.j1.moral).toBe(65); // 70 - 5
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'Prensa')).toBe(true);
  });

  it('sin la flag no hace nada', () => {
    const save = conJugador(crearSaveBase());
    const nuevo = resolverOperativoPapelitos(save, clasicoJugado(2, 0));
    expect(nuevo).toBe(save);
  });
});

// ── Aniversario del Decano ──────────────────────────────────────────────────────

describe('evaluarEventos — Aniversario del Decano (jornadaExacta)', () => {
  it('dispara exactamente en la jornada 12 y no en otras', () => {
    const save = crearSaveBase();
    const en12 = evaluarEventos(save, { jornada: 12, jornadasTotales: 30, rng: crearRng('x') });
    const en13 = evaluarEventos(save, { jornada: 13, jornadasTotales: 30, rng: crearRng('x') });

    expect(en12.find((d) => d.eventoId === 'aniversario-decano')).toBeDefined();
    expect(en13.find((d) => d.eventoId === 'aniversario-decano')).toBeUndefined();
  });

  it('es anual: sin flag de consumido puede volver a disparar (no es unaVezPorPartida)', () => {
    const deco = evaluarEventos(crearSaveBase(), {
      jornada: 12,
      jornadasTotales: 30,
      rng: crearRng('x'),
    }).find((d) => d.eventoId === 'aniversario-decano')!;
    // Un evento anual no debe marcar la flag evento:*:consumido
    expect(deco.efectosInmediatos.some((e) => e.tipo === 'setFlag')).toBe(false);
  });

  it('la fiesta grande cuesta $120.000 y sube la moral', () => {
    const base = conJugador(crearSaveBase());
    const deco = evaluarEventos(base, {
      jornada: 12,
      jornadasTotales: 30,
      rng: crearRng('x'),
    }).find((d) => d.eventoId === 'aniversario-decano')!;
    const mensaje = crearMensajeDesdeEvento(deco, base);
    const save = { ...base, bandejaEntrada: [mensaje] };

    const nuevo = resolverElegirOpcion(save, mensaje.id, 0); // fiesta grande

    expect(nuevo.equipos.quilmes.presupuesto).toBe(380000); // 500000 - 120000
    expect(nuevo.jugadores.j1.moral).toBe(76); // 70 + 6
  });
});

// ── El clásico fantasma ─────────────────────────────────────────────────────────

describe('evaluarEventos — El clásico fantasma (Quilmes vs Argentino de Quilmes)', () => {
  const previaFantasma = (save: SaveGame) =>
    evaluarEventos(save, { jornada: 1, jornadasTotales: 10, rng: rngForzado() }).find(
      (d) => d.eventoId === 'el-clasico-fantasma',
    );

  it('dispara la previa cuando el próximo partido es contra argentino-quilmes', () => {
    const save = {
      ...crearSaveBase(),
      partidos: { 'p-test': crearPartido({ visitanteId: 'argentino-quilmes' }) },
    };
    const disparo = previaFantasma(save);
    expect(disparo).toBeDefined();
    // La previa arma la flag para la resolución post-partido...
    expect(
      disparo!.efectosInmediatos.some((e) => e.tipo === 'setFlag' && e.flag === 'clasicoFantasma'),
    ).toBe(true);
    // ...y se consume para toda la partida (después de 45 años, solo hay una primera vez).
    expect(
      disparo!.efectosInmediatos.some(
        (e) => e.tipo === 'setFlag' && e.flag === 'evento:el-clasico-fantasma:consumido',
      ),
    ).toBe(true);
  });

  it('NO dispara contra otros clásicos ni si ya se consumió', () => {
    const otroClasico = {
      ...crearSaveBase(),
      partidos: { 'p-test': crearPartido({ visitanteId: 'banfield' }) },
    };
    expect(previaFantasma(otroClasico)).toBeUndefined();

    const consumido = {
      ...crearSaveBase({ 'evento:el-clasico-fantasma:consumido': true }),
      partidos: { 'p-test': crearPartido({ visitanteId: 'argentino-quilmes' }) },
    };
    expect(previaFantasma(consumido)).toBeUndefined();
  });
});

describe('resolverClasicoFantasma', () => {
  const clasico = (golesLocal: number, golesVisitante: number): Partido =>
    crearPartido({ visitanteId: 'argentino-quilmes', jugado: true, golesLocal, golesVisitante });

  it('ganar el clásico fantasma sube la moral +12 y consume la flag', () => {
    const save = conJugador(crearSaveBase({ clasicoFantasma: true }));
    const nuevo = resolverClasicoFantasma(save, clasico(2, 1));

    expect(nuevo.flags.clasicoFantasma).toBeUndefined();
    expect(nuevo.jugadores.j1.moral).toBe(82); // 70 + 12
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'La Hinchada')).toBe(true);
  });

  it('perderlo golpea la moral -12 (apuesta más fuerte que un clásico normal)', () => {
    const save = conJugador(crearSaveBase({ clasicoFantasma: true }));
    const nuevo = resolverClasicoFantasma(save, clasico(0, 1));

    expect(nuevo.flags.clasicoFantasma).toBeUndefined();
    expect(nuevo.jugadores.j1.moral).toBe(58); // 70 - 12
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'Prensa')).toBe(true);
  });

  it('el empate no mueve la moral pero deja mensaje, y la flag se consume', () => {
    const save = conJugador(crearSaveBase({ clasicoFantasma: true }));
    const nuevo = resolverClasicoFantasma(save, clasico(1, 1));

    expect(nuevo.flags.clasicoFantasma).toBeUndefined();
    expect(nuevo.jugadores.j1.moral).toBe(70);
    expect(nuevo.bandejaEntrada).toHaveLength(1);
  });

  it('no consume la flag si el partido jugado no fue contra Argentino', () => {
    const save = conJugador(crearSaveBase({ clasicoFantasma: true }));
    const otroPartido = crearPartido({
      visitanteId: 'banfield', jugado: true, golesLocal: 2, golesVisitante: 0,
    });
    const nuevo = resolverClasicoFantasma(save, otroPartido);
    expect(nuevo).toBe(save);
  });

  it('sin la flag no hace nada', () => {
    const save = conJugador(crearSaveBase());
    expect(resolverClasicoFantasma(save, clasico(2, 0))).toBe(save);
  });
});

// ── La zona roja (récord de descensos) ─────────────────────────────────────────

describe('evaluarEventos — La zona roja (zonaDescenso)', () => {
  /** Liga de 4 con un descenso: partidos que dejan a Quilmes último. */
  function saveEnZonaRoja(quilmesUltimo = true): SaveGame {
    const base = crearSaveBase();
    const comp: Competicion = {
      ...crearCompeticion(),
      equipos: ['quilmes', 'r1', 'r2', 'r3'],
      reglas: {
        ...crearCompeticion().reglas,
        descensos: [{ tipo: 'tabla-anual', cantidad: 1, descripcion: 'Desciende el último' }],
      },
    };
    const p = (id: string, localId: string, visitanteId: string, gl: number, gv: number, fecha: number) =>
      crearPartido({ id, localId, visitanteId, golesLocal: gl, golesVisitante: gv, fecha, jugado: true });
    const partidos = quilmesUltimo
      ? [p('a', 'quilmes', 'r1', 0, 3, 1), p('b', 'r2', 'quilmes', 2, 0, 2)]
      : [p('a', 'quilmes', 'r3', 4, 0, 1), p('b', 'r1', 'r3', 3, 0, 2)];
    return {
      ...base,
      competiciones: { [comp.id]: comp },
      partidos: Object.fromEntries(partidos.map((x) => [x.id, x])),
    };
  }

  const zonaRoja = (save: SaveGame, jornada: number, jornadasTotales = 6) =>
    evaluarEventos(save, { jornada, jornadasTotales, rng: rngForzado() }).find(
      (d) => d.eventoId === 'la-zona-roja',
    );

  it('dispara en la recta final con Quilmes en zona de descenso', () => {
    const disparo = zonaRoja(saveEnZonaRoja(), 5);
    expect(disparo).toBeDefined();
    // El contador de descensos históricos arranca en 12 (récord real del club).
    expect(disparo!.cuerpoMensaje).toContain('12 veces');
  });

  it('interpola {descensosHistoricos} con la flag si el jugador ya sumó descensos', () => {
    const save = { ...saveEnZonaRoja(), flags: { descensosHistoricos: 14 } };
    expect(zonaRoja(save, 5)!.cuerpoMensaje).toContain('14 veces');
  });

  it('NO dispara lejos del final, fuera de zona, ni en fechas especiales (999+)', () => {
    expect(zonaRoja(saveEnZonaRoja(), 1)).toBeUndefined(); // temprano
    expect(zonaRoja(saveEnZonaRoja(false), 5)).toBeUndefined(); // Quilmes puntero
    expect(zonaRoja(saveEnZonaRoja(), 3001)).toBeUndefined(); // jornada de copa
  });
});

describe('descensosHistoricos', () => {
  it('arranca en 12 sin flag y lee la flag cuando existe', () => {
    expect(descensosHistoricos(crearSaveBase())).toBe(12);
    expect(descensosHistoricos(crearSaveBase({ descensosHistoricos: 13 }))).toBe(13);
  });
});

// ── Decisiones pendientes: el freno de la bandeja ─────────────────────────────

/** Mensaje sintético de la bandeja, pendiente o resuelto, ligado a un evento. */
function mensajeDeEvento(eventoId: string, resuelto: boolean): MensajeInbox {
  return {
    id: `evt-${eventoId}-2026-12`,
    temporada: 2026,
    jornada: 12,
    remitente: 'Test',
    titulo: 'Mensaje de test',
    cuerpo: '...',
    leido: false,
    resuelto,
    opciones: [
      { etiqueta: 'Sí', eventoId, indiceOpcion: 0 },
      { etiqueta: 'No', eventoId, indiceOpcion: 1 },
    ],
  };
}

describe('decisionesPendientes', () => {
  it('devuelve solo los mensajes sin resolver que piden una decisión', () => {
    const save = crearSaveBase();
    save.bandejaEntrada = [
      mensajeDeEvento('aniversario-decano', false), // pendiente
      mensajeDeEvento('operativo-papelitos', true), // ya decidido
      {
        ...mensajeDeEvento('x', false),
        id: 'informativo',
        opciones: [], // informativo puro: no frena nada
      },
    ];
    const pendientes = decisionesPendientes(save);
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0].id).toBe('evt-aniversario-decano-2026-12');
  });
});

describe('evaluarEventos — no apila decisiones repetidas', () => {
  it('un evento repetible NO vuelve a disparar mientras su mensaje siga sin decidirse', () => {
    // aniversario-decano dispara todas las temporadas en la jornada 12; si la
    // decisión del año pasado (o de un save colgado) sigue abierta, no se apila.
    const save = crearSaveBase();
    save.bandejaEntrada = [mensajeDeEvento('aniversario-decano', false)];
    const disparos = evaluarEventos(save, {
      jornada: 12,
      jornadasTotales: 34,
      rng: rngForzado(),
    });
    expect(disparos.find((d) => d.eventoId === 'aniversario-decano')).toBeUndefined();
  });

  it('con la decisión anterior ya tomada, el evento repetible puede volver a disparar', () => {
    const save = crearSaveBase();
    save.bandejaEntrada = [mensajeDeEvento('aniversario-decano', true)];
    const disparos = evaluarEventos(save, {
      jornada: 12,
      jornadasTotales: 34,
      rng: rngForzado(),
    });
    expect(disparos.find((d) => d.eventoId === 'aniversario-decano')).toBeDefined();
  });
});
