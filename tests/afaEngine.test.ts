// Tests de la relación con la AFA — bienvenida del Chiqui, conferencia de
// prensa por arbitraje y sala de prensa (declaraciones públicas).
// Saves sintéticos mínimos, igual que eventEngine.test.ts.

import { describe, expect, it } from 'vitest';
import { crearRng, type Rng } from '../src/engine/rng';
import {
  CHIQUI,
  aplicarDeclaracion,
  circuloDe,
  estadoPrensa,
  etiquetaRelacionAfa,
  etiquetaRelacionHinchada,
  marcarPolemicaArbitral,
  mensajeBienvenidaTapia,
  proximoRivalId,
  puedeDeclarar,
  repercusionDe,
  ultimoPartidoQuilmes,
  type Declaracion,
} from '../src/engine/afaEngine';
import {
  evaluarEventos,
  relacionAfa,
  relacionHinchada,
  resolverElegirOpcion,
  crearMensajeDesdeEvento,
  aplicarEfecto,
  EVENTOS,
  type ContextoEvento,
} from '../src/engine/eventEngine';
import type {
  Competicion,
  Equipo,
  Jugador,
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
    equipos: ['quilmes', 'barracas-central', 'temperley'],
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Ascenso' }],
      descensos: [{ tipo: 'tabla-anual', cantidad: 2, descripcion: 'Descenso' }],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
    },
  };
}

function crearEquipo(id: string, nombreCorto: string): Equipo {
  return {
    id,
    nombre: nombreCorto,
    nombreCorto,
    estadio: 'Cancha',
    colores: { primario: '#fff', secundario: '#0a2240' },
    jugadores: [],
    presupuesto: 500000,
    reputacion: 55,
    hinchada: 70,
    categoriaActual: 'test-comp-2026',
    esControladoPorJugador: id === 'quilmes',
  };
}

function crearJugador(id: string, moral = 70): Jugador {
  return {
    id,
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
  };
}

function crearSaveBase(flags: Record<string, ValorFlag> = {}): SaveGame {
  const comp = crearCompeticion();
  return {
    version: '0.2.2',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 5,
    equipos: {
      quilmes: { ...crearEquipo('quilmes', 'Quilmes'), jugadores: ['j1'] },
      'barracas-central': crearEquipo('barracas-central', 'Barracas'),
      temperley: crearEquipo('temperley', 'Temperley'),
    },
    jugadores: { j1: crearJugador('j1') },
    competiciones: { [comp.id]: comp },
    partidos: {},
    clubJugador: 'quilmes',
    flags,
    bandejaEntrada: [],
    palmares: [],
  };
}

function crearPartido(sobre: Partial<Partido> = {}): Partido {
  return {
    id: 'p-test',
    competicionId: 'test-comp-2026',
    fecha: 5,
    localId: 'quilmes',
    visitanteId: 'temperley',
    jugado: true,
    golesLocal: 0,
    golesVisitante: 1,
    eventos: [],
    ...sobre,
  };
}

/** RNG que fuerza chance()=true pero mantiene pick() determinista. */
function rngForzado(seed = 'forzado'): Rng {
  const base = crearRng(seed);
  return { ...base, chance: () => true };
}

function contexto(jornada = 5, rng: Rng = crearRng('x')): ContextoEvento {
  return { jornada, jornadasTotales: 30, rng };
}

// ── 1. Bienvenida ─────────────────────────────────────────────────────────────

describe('mensajeBienvenidaTapia', () => {
  it('viene firmado por Tapia, ya resuelto y sin opciones (no frena la pre-temporada)', () => {
    const msg = mensajeBienvenidaTapia(crearSaveBase());
    expect(msg.remitente).toBe(CHIQUI);
    expect(msg.resuelto).toBe(true);
    expect(msg.opciones).toHaveLength(0);
    expect(msg.jornada).toBe(0);
    expect(msg.cuerpo).toContain('Casa Madre');
  });

  it('tiene id estable: no se duplica si se re-crea el save', () => {
    expect(mensajeBienvenidaTapia(crearSaveBase()).id).toBe(
      mensajeBienvenidaTapia(crearSaveBase()).id,
    );
  });
});

// ── 2. Polémica arbitral → conferencia de prensa ──────────────────────────────

describe('marcarPolemicaArbitral', () => {
  it('marca la polémica si Quilmes no ganó y le expulsaron a un jugador', () => {
    const save = crearSaveBase();
    const partido = crearPartido({
      eventos: [{ minuto: 60, tipo: 'roja', jugadorId: 'j1', equipoId: 'quilmes' }],
    });
    const nuevo = marcarPolemicaArbitral(save, partido);
    expect(nuevo.flags.polemicaArbitral).toBe(true);
    expect(nuevo.flags.polemicaArbitralRival).toBe('Temperley');
  });

  it('marca la polémica si perdió contra un club de la Casa Madre, sin roja', () => {
    const save = crearSaveBase();
    const partido = crearPartido({ visitanteId: 'barracas-central' });
    expect(marcarPolemicaArbitral(save, partido).flags.polemicaArbitral).toBe(true);
  });

  it('NO marca nada si Quilmes ganó', () => {
    const save = crearSaveBase();
    const partido = crearPartido({
      golesLocal: 2,
      golesVisitante: 0,
      eventos: [{ minuto: 60, tipo: 'roja', jugadorId: 'j1', equipoId: 'quilmes' }],
    });
    expect(marcarPolemicaArbitral(save, partido).flags.polemicaArbitral).toBeUndefined();
  });

  it('NO marca nada si expulsaron a un jugador del rival', () => {
    const save = crearSaveBase();
    const partido = crearPartido({
      eventos: [{ minuto: 60, tipo: 'roja', jugadorId: 'rival-1', equipoId: 'temperley' }],
    });
    expect(marcarPolemicaArbitral(save, partido).flags.polemicaArbitral).toBeUndefined();
  });

  it('respeta el cooldown de 5 fechas dentro de la misma temporada', () => {
    const save = crearSaveBase({
      polemicaArbitralTemporada: 2026,
      polemicaArbitralJornada: 3,
    });
    const partido = crearPartido({ visitanteId: 'barracas-central' });
    expect(marcarPolemicaArbitral(save, partido).flags.polemicaArbitral).toBeUndefined();

    const masTarde = { ...save, jornadaActual: 9 };
    expect(marcarPolemicaArbitral(masTarde, partido).flags.polemicaArbitral).toBe(true);
  });
});

describe('conferencia-el-arbitro (evento del catálogo)', () => {
  it('dispara con la flag puesta y resuelve el nombre del rival en el cuerpo', () => {
    const save = crearSaveBase({
      polemicaArbitral: true,
      polemicaArbitralRival: 'Barracas',
    });
    const disparo = evaluarEventos(save, contexto()).find(
      (d) => d.eventoId === 'conferencia-el-arbitro',
    );
    expect(disparo).toBeDefined();
    expect(disparo!.cuerpoMensaje).toContain('Barracas');
    expect(disparo!.cuerpoMensaje).not.toContain('{rivalPolemica}');
    expect(disparo!.opciones).toHaveLength(3);
  });

  it('NO dispara sin la flag', () => {
    const disparos = evaluarEventos(crearSaveBase(), contexto());
    expect(disparos.some((d) => d.eventoId === 'conferencia-el-arbitro')).toBe(false);
  });

  it('acusar a Viamonte baja la relación y apaga la flag (no se re-dispara)', () => {
    let save = crearSaveBase({ polemicaArbitral: true, polemicaArbitralRival: 'Barracas' });
    const disparo = evaluarEventos(save, contexto()).find(
      (d) => d.eventoId === 'conferencia-el-arbitro',
    )!;
    const mensaje = crearMensajeDesdeEvento(disparo, save);
    save = { ...save, bandejaEntrada: [mensaje] };

    const resuelto = resolverElegirOpcion(save, mensaje.id, 2);
    expect(relacionAfa(resuelto)).toBe(50 - 16);
    expect(resuelto.flags.polemicaArbitral).toBe(false);
    expect(evaluarEventos(resuelto, contexto(6)).some(
      (d) => d.eventoId === 'conferencia-el-arbitro',
    )).toBe(false);
  });

  it('bancar al árbitro sube la relación y baja la moral', () => {
    let save = crearSaveBase({ polemicaArbitral: true });
    const disparo = evaluarEventos(save, contexto()).find(
      (d) => d.eventoId === 'conferencia-el-arbitro',
    )!;
    const mensaje = crearMensajeDesdeEvento(disparo, save);
    save = { ...save, bandejaEntrada: [mensaje] };

    const resuelto = resolverElegirOpcion(save, mensaje.id, 0);
    expect(relacionAfa(resuelto)).toBe(57);
    expect(resuelto.jugadores.j1.moral).toBe(67);
  });
});

// ── 3. Mensajes del Chiqui en el catálogo ─────────────────────────────────────

describe('eventos de Tapia en events.json', () => {
  const deTapia = EVENTOS.filter((e) => e.remitente === CHIQUI);

  it('hay varios mensajes del Chiqui y todos piden una decisión', () => {
    expect(deTapia.length).toBeGreaterThanOrEqual(6);
    for (const e of deTapia) {
      expect(e.opciones.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('cada mensaje ofrece al menos una respuesta que sube y una que baja la relación', () => {
    for (const e of deTapia) {
      const deltas = e.opciones.map((o) =>
        o.efectos
          .filter((ef) => ef.tipo === 'modRelacionAfa')
          .reduce((s, ef) => s + (ef.delta ?? 0), 0),
      );
      expect(Math.max(...deltas)).toBeGreaterThan(0);
      expect(Math.min(...deltas)).toBeLessThan(0);
    }
  });

  it('ordena las opciones como espera el simulador: la 0 es la dócil, la última la audaz', () => {
    // simuladorTemporada elige el índice 0 con política "conservador" y el último
    // con "audaz". Para que simular una temporada no invierta el sentido del
    // vínculo, en todo mensaje de la AFA la primera opción tiene que ser la que
    // acompaña a Viamonte y la última la que se planta.
    const conferencia = EVENTOS.find((e) => e.id === 'conferencia-el-arbitro')!;
    for (const e of [...deTapia, conferencia]) {
      const delta = (i: number) =>
        e.opciones[i].efectos
          .filter((ef) => ef.tipo === 'modRelacionAfa')
          .reduce((s, ef) => s + (ef.delta ?? 0), 0);
      expect(delta(0)).toBeGreaterThan(0);
      expect(delta(e.opciones.length - 1)).toBeLessThan(0);
    }
  });

  it('"tapia-el-favor" dispara en la previa de un club de la Casa Madre', () => {
    const save: SaveGame = {
      ...crearSaveBase(),
      partidos: {
        p1: crearPartido({
          id: 'p1',
          fecha: 6,
          jugado: false,
          localId: 'quilmes',
          visitanteId: 'barracas-central',
        }),
      },
    };
    const disparos = evaluarEventos(save, contexto(5, rngForzado()));
    expect(disparos.some((d) => d.eventoId === 'tapia-el-favor')).toBe(true);
  });

  it('"tapia-el-favor" NO dispara contra un club sin padrinos', () => {
    const save: SaveGame = {
      ...crearSaveBase(),
      partidos: {
        p1: crearPartido({ id: 'p1', fecha: 6, jugado: false, visitanteId: 'temperley' }),
      },
    };
    const disparos = evaluarEventos(save, contexto(5, rngForzado()));
    expect(disparos.some((d) => d.eventoId === 'tapia-el-favor')).toBe(false);
  });

  it('"tapia-felicitaciones" dispara con 4 victorias al hilo y no con 3', () => {
    const conVictorias = (n: number): SaveGame => {
      const partidos: Record<string, Partido> = {};
      for (let i = 1; i <= n; i++) {
        partidos[`p${i}`] = crearPartido({
          id: `p${i}`,
          fecha: i,
          golesLocal: 2,
          golesVisitante: 0,
        });
      }
      return { ...crearSaveBase(), partidos };
    };

    const dispara = (s: SaveGame) =>
      evaluarEventos(s, contexto(5, rngForzado())).some(
        (d) => d.eventoId === 'tapia-felicitaciones',
      );

    expect(dispara(conVictorias(4))).toBe(true);
    expect(dispara(conVictorias(3))).toBe(false);
  });
});

// ── 4. Sala de prensa ─────────────────────────────────────────────────────────

// ── 4. Sala de prensa: la sala se abre solo cuando pasó algo ──────────────────

/**
 * Fixture de relleno sin jugar hasta la fecha 30: sin esto `jornadasTotales`
 * saldría del puñado de partidos del test y cualquier jornada caería dentro de
 * la "recta final", abriendo la sala por zona roja donde no corresponde.
 */
function conFixtureLargo(partidos: Record<string, Partido>): Record<string, Partido> {
  return {
    ...partidos,
    'filler-30': crearPartido({
      id: 'filler-30',
      fecha: 30,
      jugado: false,
      localId: 'barracas-central',
      visitanteId: 'temperley',
    }),
  };
}

/** Save con Quilmes habiendo jugado la fecha actual contra `rival`. */
function conPartidoJugado(
  rival: string,
  gf: number,
  gc: number,
  jornada = 5,
  sobre: Partial<SaveGame> = {},
): SaveGame {
  return {
    ...crearSaveBase(),
    jornadaActual: jornada,
    partidos: conFixtureLargo({
      [`p${jornada}`]: crearPartido({
        id: `p${jornada}`,
        fecha: jornada,
        visitanteId: rival,
        golesLocal: gf,
        golesVisitante: gc,
      }),
    }),
    ...sobre,
  };
}

/** Encadena N partidos con el mismo resultado, el último en `hasta`. */
function conRacha(resultado: 'V' | 'D', n: number, hasta = 5): SaveGame {
  const partidos: Record<string, Partido> = {};
  for (let i = hasta - n + 1; i <= hasta; i++) {
    partidos[`p${i}`] = crearPartido({
      id: `p${i}`,
      fecha: i,
      golesLocal: resultado === 'V' ? 2 : 0,
      golesVisitante: resultado === 'V' ? 0 : 1,
    });
  }
  return { ...crearSaveBase(), jornadaActual: hasta, partidos: conFixtureLargo(partidos) };
}

/**
 * Busca una partida (variando solo la seed) en la que el temario sorteado del
 * día incluya `id`. La sala recorta por sorteo, así que un test que necesita una
 * declaración concreta tiene que pedirle una mesa donde esa pregunta salga.
 */
function conTemarioQueIncluye(base: SaveGame, id: string): SaveGame {
  for (let n = 0; n < 60; n++) {
    const save: SaveGame = { ...base, seed: `test-seed-${n}` };
    if (estadoPrensa(save).declaraciones.some((d) => d.id === id)) return save;
  }
  throw new Error(`ninguna seed puso "${id}" en el temario`);
}

describe('estadoPrensa — cuándo se abre la sala', () => {
  it('en la jornada 0 hay conferencia de presentación, con temas suaves', () => {
    const estado = estadoPrensa({ ...crearSaveBase(), jornadaActual: 0 });
    expect(estado.abierta).toBe(true);
    expect(estado.motivos.map((m) => m.id)).toEqual(['inicio-temporada']);
    expect(estado.candidatas.map((d) => d.id).sort()).toEqual([
      'elogiar-organizacion',
      'pedir-refuerzos',
      'promesa-hinchada',
    ]);
  });

  it('en la presentación NO se puede pedir que no haya descensos ni hablar de árbitros', () => {
    const ids = estadoPrensa({ ...crearSaveBase(), jornadaActual: 0 }).candidatas.map(
      (d) => d.id,
    );
    expect(ids).not.toContain('pedir-sin-descensos');
    expect(ids).not.toContain('arbitraje-general');
    expect(ids.some((id) => id.startsWith('club:'))).toBe(false);
  });

  it('sin partido en la fecha (bye) la sala está cerrada', () => {
    const estado = estadoPrensa({ ...crearSaveBase(), jornadaActual: 7 });
    expect(estado.abierta).toBe(false);
    expect(estado.declaraciones).toHaveLength(0);
    expect(estado.motivoCierre).toContain('Fecha libre');
  });

  it('después de un empate anodino no hay conferencia', () => {
    const estado = estadoPrensa(conPartidoJugado('temperley', 1, 1));
    expect(estado.abierta).toBe(false);
    expect(estado.motivoCierre).toContain('Semana tranquila');
  });

  it('después de una derrota común tampoco hay conferencia', () => {
    expect(estadoPrensa(conPartidoJugado('temperley', 0, 1)).abierta).toBe(false);
  });
});

describe('estadoPrensa — motivos', () => {
  it('perder con un club de la Casa Madre abre la sala y habilita apuntarle', () => {
    const estado = estadoPrensa(conPartidoJugado('barracas-central', 0, 1));
    expect(estado.motivos.map((m) => m.id)).toContain('cayo-con-protegido');
    const ids = estado.candidatas.map((d) => d.id);
    expect(ids).toContain('club:barracas-central');
    expect(ids).toContain('arbitraje-general');
  });

  it('perder con un club sin padrinos NO abre la sala', () => {
    const estado = estadoPrensa(conPartidoJugado('temperley', 0, 1));
    expect(estado.motivos.map((m) => m.id)).not.toContain('cayo-con-protegido');
  });

  it('GANARLE a un club protegido no abre la sala: el motivo es la derrota', () => {
    expect(estadoPrensa(conPartidoJugado('barracas-central', 2, 0)).abierta).toBe(false);
  });

  it('una goleada en contra habilita bancar al plantel', () => {
    const estado = estadoPrensa(conPartidoJugado('temperley', 0, 4));
    expect(estado.motivos.map((m) => m.id)).toContain('goleada-en-contra');
    expect(estado.candidatas.map((d) => d.id)).toContain('bancar-plantel');
  });

  it('3 derrotas al hilo abren la crisis; 2 no alcanzan', () => {
    expect(estadoPrensa(conRacha('D', 3)).motivos.map((m) => m.id)).toContain('crisis');
    expect(estadoPrensa(conRacha('D', 2)).motivos.map((m) => m.id)).not.toContain('crisis');
  });

  it('3 victorias al hilo habilitan elogiar al plantel y a la organización', () => {
    const estado = estadoPrensa(conRacha('V', 3));
    expect(estado.motivos.map((m) => m.id)).toContain('racha-ganadora');
    const ids = estado.candidatas.map((d) => d.id);
    expect(ids).toContain('elogiar-plantel');
    expect(ids).toContain('elogiar-organizacion');
  });

  it('la zona roja solo es tema en la recta final, no en la fecha 5', () => {
    // Mismo escenario (Quilmes último tras perder), distinta altura del torneo.
    const temprano = estadoPrensa(conPartidoJugado('temperley', 0, 1, 5));
    expect(temprano.motivos.map((m) => m.id)).not.toContain('zona-roja');

    const rectaFinal = estadoPrensa(conPartidoJugado('temperley', 0, 1, 28));
    expect(rectaFinal.motivos.map((m) => m.id)).toContain('zona-roja');
    expect(rectaFinal.candidatas.map((d) => d.id)).toContain('pedir-sin-descensos');
  });

  it('la previa contra un club protegido abre la sala aunque el último partido fuera tranquilo', () => {
    const save = conPartidoJugado('temperley', 1, 1);
    const conProxima: SaveGame = {
      ...save,
      partidos: {
        ...save.partidos,
        prox: crearPartido({
          id: 'prox',
          fecha: 6,
          jugado: false,
          visitanteId: 'barracas-central',
        }),
      },
    };
    const estado = estadoPrensa(conProxima);
    expect(estado.motivos.map((m) => m.id)).toContain('previa-caliente');
    expect(estado.candidatas.map((d) => d.id)).toContain('club:barracas-central');
  });

  it('con el vínculo roto aparece pedir audiencia; con el vínculo fuerte, respaldar', () => {
    const roto = estadoPrensa({ ...conRacha('D', 3), flags: { relacionAfa: 20 } });
    expect(roto.candidatas.map((d) => d.id)).toContain('pedir-audiencia');

    const fuerte = estadoPrensa({ ...conRacha('V', 3), flags: { relacionAfa: 80 } });
    expect(fuerte.candidatas.map((d) => d.id)).toContain('respaldar-gestion');
    expect(fuerte.candidatas.map((d) => d.id)).not.toContain('pedir-audiencia');
  });

  it('no repite declaraciones cuando varios motivos habilitan la misma', () => {
    // Goleada en contra + crisis: las dos traen reclamar-calendario.
    const save: SaveGame = { ...conRacha('D', 3), partidos: {} };
    const partidos: Record<string, Partido> = {};
    for (let i = 3; i <= 5; i++) {
      partidos[`p${i}`] = crearPartido({
        id: `p${i}`,
        fecha: i,
        golesLocal: 0,
        golesVisitante: i === 5 ? 4 : 1,
      });
    }
    const estado = estadoPrensa({ ...save, partidos });
    expect(estado.motivos.map((m) => m.id)).toEqual(
      expect.arrayContaining(['goleada-en-contra', 'crisis']),
    );
    const ids = estado.candidatas.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('castiga mucho más apuntar a un club de la Casa Madre que a uno cualquiera', () => {
    const contraBarracas = estadoPrensa(
      conPartidoJugado('barracas-central', 0, 1),
    ).candidatas.find((d) => d.id === 'club:barracas-central')!;

    expect(circuloDe('barracas-central')).toBe('circulo');
    expect(circuloDe('temperley')).toBeNull();
    expect(contraBarracas.deltaAfa).toBe(-16);
  });

  it('proximoRivalId y ultimoPartidoQuilmes leen el fixture del club del jugador', () => {
    const save: SaveGame = {
      ...crearSaveBase(),
      partidos: {
        p1: crearPartido({ id: 'p1' }),
        p2: crearPartido({ id: 'p2', fecha: 6, jugado: false, visitanteId: 'barracas-central' }),
      },
    };
    expect(ultimoPartidoQuilmes(save)!.id).toBe('p1');
    expect(proximoRivalId(save)).toBe('barracas-central');
  });
});

describe('aplicarDeclaracion', () => {
  /** Save con la sala abierta por crisis (3 derrotas), que habilita arbitraje-general. */
  const enCrisis = () => conTemarioQueIncluye(conRacha('D', 3), 'arbitraje-general');

  it('mueve las tres puntas del triángulo y deja el eco de prensa', () => {
    const save = enCrisis();
    const decl = estadoPrensa(save).declaraciones.find((d) => d.id === 'arbitraje-general')!;
    const publicado = repercusionDe(save, decl);
    const nuevo = aplicarDeclaracion(save, 'arbitraje-general');

    // Lo aplicado es la repercusión publicada, no el delta nominal del catálogo.
    expect(relacionAfa(nuevo)).toBe(50 + publicado.deltaAfa);
    expect(relacionHinchada(nuevo)).toBe(50 + publicado.deltaHinchada);
    expect(nuevo.jugadores.j1.moral).toBe(70 + publicado.deltaMoral);
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'Prensa')).toBe(true);

    // Y va en el sentido esperado: contra la AFA, a favor de plantel y tribuna.
    expect(relacionAfa(nuevo)).toBeLessThan(50);
    expect(relacionHinchada(nuevo)).toBeGreaterThan(50);
  });

  it('la repercusión es reproducible: la misma fecha siempre publica lo mismo', () => {
    const save = enCrisis();
    const decl = estadoPrensa(save).declaraciones.find((d) => d.id === 'arbitraje-general')!;
    expect(repercusionDe(save, decl)).toEqual(repercusionDe(save, decl));
  });

  it('una declaración fuerte contra la AFA se gana una respuesta del Chiqui', () => {
    // Solo cuando el titular sale con la fuerza suficiente (<= -9 publicado).
    let conRespuesta = 0;
    for (let n = 0; n < 20; n++) {
      const base: SaveGame = { ...conRacha('D', 3), seed: `chiqui-${n}` };
      if (!estadoPrensa(base).declaraciones.some((d) => d.id === 'arbitraje-general')) continue;
      const nuevo = aplicarDeclaracion(base, 'arbitraje-general');
      if (nuevo.bandejaEntrada.some((m) => m.remitente === CHIQUI)) conRespuesta++;
    }
    expect(conRespuesta).toBeGreaterThan(0);
  });

  it('apuntar contra un club de la Casa Madre trae el llamado del Chiqui', () => {
    const save = conTemarioQueIncluye(
      conPartidoJugado('barracas-central', 0, 1),
      'club:barracas-central',
    );
    const nuevo = aplicarDeclaracion(save, 'club:barracas-central');
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === CHIQUI)).toBe(true);
    expect(relacionAfa(nuevo)).toBeLessThan(50);
  });

  it('solo se puede declarar una vez por jornada', () => {
    const save = enCrisis();
    expect(puedeDeclarar(save)).toBe(true);

    const primera = aplicarDeclaracion(save, 'arbitraje-general');
    expect(puedeDeclarar(primera)).toBe(false);
    const afaTrasPrimera = relacionAfa(primera);

    const segunda = aplicarDeclaracion(primera, 'reclamar-calendario');
    expect(segunda).toBe(primera);
    expect(relacionAfa(segunda)).toBe(afaTrasPrimera);
  });

  it('ignora la declaración si la sala está cerrada', () => {
    const tranquilo = conPartidoJugado('temperley', 1, 1);
    expect(estadoPrensa(tranquilo).abierta).toBe(false);
    expect(aplicarDeclaracion(tranquilo, 'arbitraje-general')).toBe(tranquilo);
  });

  it('ignora ids que no están habilitados por los motivos de hoy', () => {
    const save = enCrisis();
    // La crisis no habilita pedir-sin-descensos (eso es de la zona roja).
    expect(aplicarDeclaracion(save, 'pedir-sin-descensos')).toBe(save);
    expect(aplicarDeclaracion(save, 'inventado')).toBe(save);
  });

  it('ignora una declaración que hoy no salió sorteada, aunque el motivo la habilite', () => {
    const save = conRacha('D', 3);
    const estado = estadoPrensa(save);
    const fueraDelTemario = estado.candidatas.find(
      (c) => !estado.declaraciones.some((d) => d.id === c.id),
    );
    expect(fueraDelTemario).toBeDefined();
    expect(aplicarDeclaracion(save, fueraDelTemario!.id)).toBe(save);
  });

  it('las relaciones quedan siempre en el rango 0-100', () => {
    const casiRoto: SaveGame = { ...enCrisis(), flags: { relacionAfa: 5, relacionHinchada: 97 } };
    expect(relacionAfa(aplicarDeclaracion(casiRoto, 'arbitraje-general'))).toBe(0);
    expect(relacionHinchada(aplicarDeclaracion(casiRoto, 'arbitraje-general'))).toBe(100);
  });
});

// ── 4b. El triángulo: plantel / tribuna / AFA ────────────────────────────────

describe('el triángulo del DT', () => {
  /** Todas las declaraciones del catálogo, juntando los motivos de varios saves. */
  function todasLasDeclaraciones(): Declaracion[] {
    const saves: SaveGame[] = [
      { ...crearSaveBase(), jornadaActual: 0 },
      conRacha('D', 3),
      conRacha('V', 3),
      conPartidoJugado('temperley', 0, 4),
      conPartidoJugado('barracas-central', 0, 1),
      conPartidoJugado('temperley', 0, 1, 28),
      { ...conRacha('D', 3), flags: { relacionAfa: 20 } },
      { ...conRacha('V', 3), flags: { relacionAfa: 80 } },
      { ...conRacha('D', 3), flags: { relacionHinchada: 12 } },
      { ...conRacha('V', 3), flags: { relacionHinchada: 88 } },
    ];
    const porId = new Map<string, Declaracion>();
    for (const s of saves) {
      for (const d of estadoPrensa(s).candidatas) porId.set(d.id, d);
    }
    return [...porId.values()];
  }

  it('ninguna declaración suma en las tres puntas: quedar bien con todos es imposible', () => {
    for (const d of todasLasDeclaraciones()) {
      const suman = [d.deltaAfa, d.deltaMoral, d.deltaHinchada].filter((x) => x > 0).length;
      expect(suman, `${d.id} suma en las tres`).toBeLessThan(3);
    }
  });

  it('ninguna declaración es gratis: toda frase paga en algún lado', () => {
    for (const d of todasLasDeclaraciones()) {
      const restan = [d.deltaAfa, d.deltaMoral, d.deltaHinchada].filter((x) => x < 0).length;
      expect(restan, `${d.id} no cuesta nada`).toBeGreaterThan(0);
    }
  });

  it('hay declaraciones que apuntan a cada punta del triángulo', () => {
    const todas = todasLasDeclaraciones();
    expect(todas.some((d) => d.deltaAfa > 0)).toBe(true);
    expect(todas.some((d) => d.deltaMoral > 0)).toBe(true);
    expect(todas.some((d) => d.deltaHinchada > 0)).toBe(true);
  });

  it('hablar bien de la AFA enfría la tribuna y hablar mal la levanta', () => {
    const conVinculo = { ...conRacha('V', 3), flags: { relacionAfa: 80 } };
    const respaldar = estadoPrensa(conVinculo).candidatas.find(
      (d) => d.id === 'respaldar-gestion',
    )!;
    expect(respaldar.deltaAfa).toBeGreaterThan(0);
    expect(respaldar.deltaHinchada).toBeLessThan(0);

    const arbitraje = estadoPrensa(conRacha('D', 3)).candidatas.find(
      (d) => d.id === 'arbitraje-general',
    )!;
    expect(arbitraje.deltaAfa).toBeLessThan(0);
    expect(arbitraje.deltaHinchada).toBeGreaterThan(0);
  });

  it('con la tribuna caliente aparece el tema de los silbidos, con la sala ya abierta', () => {
    const caliente: SaveGame = { ...conRacha('D', 3), flags: { relacionHinchada: 12 } };
    const estado = estadoPrensa(caliente);
    expect(estado.motivos.map((m) => m.id)).toContain('tribuna-caliente');
    expect(estado.candidatas.map((d) => d.id)).toContain('responder-a-la-tribuna');

    // Pero por sí solo no convoca a conferencia: sin partido caliente no hay sala.
    const tranquilo: SaveGame = {
      ...conPartidoJugado('temperley', 1, 1),
      flags: { relacionHinchada: 12 },
    };
    expect(estadoPrensa(tranquilo).abierta).toBe(false);
  });

  it('el temario del día es un recorte: nunca más de 3 preguntas', () => {
    const estado = estadoPrensa(conRacha('D', 3));
    expect(estado.candidatas.length).toBeGreaterThan(3);
    expect(estado.declaraciones.length).toBe(3);
    for (const d of estado.declaraciones) {
      expect(estado.candidatas.map((c) => c.id)).toContain(d.id);
    }
  });

  it('el temario cambia de fecha en fecha (no siempre está la declaración cómoda)', () => {
    const temarios = new Set<string>();
    for (let j = 5; j <= 20; j++) {
      const save = conRacha('D', 3, j);
      temarios.add(estadoPrensa(save).declaraciones.map((d) => d.id).sort().join(','));
    }
    expect(temarios.size).toBeGreaterThan(1);
  });

  it('a veces el titular sale torcido y lo que iba a sumar no suma', () => {
    let torcidas = 0;
    const decl = estadoPrensa(conRacha('D', 3)).candidatas.find(
      (d) => d.id === 'bancar-plantel',
    )!;
    for (let n = 0; n < 40; n++) {
      const save: SaveGame = { ...conRacha('D', 3), seed: `torcida-${n}` };
      if (repercusionDe(save, decl).torcida) torcidas++;
    }
    expect(torcidas).toBeGreaterThan(0);
    expect(torcidas).toBeLessThan(40);
  });
});

describe('etiquetaRelacionHinchada', () => {
  it('cubre toda la escala sin mostrar el número', () => {
    expect(etiquetaRelacionHinchada(5)).toBe('Insoportable');
    expect(etiquetaRelacionHinchada(25)).toBe('Caliente');
    expect(etiquetaRelacionHinchada(50)).toBe('Expectante');
    expect(etiquetaRelacionHinchada(65)).toBe('Contenta');
    expect(etiquetaRelacionHinchada(80)).toBe('Enamorada');
    expect(etiquetaRelacionHinchada(95)).toBe('Idolatría');
  });
});

describe('etiquetaRelacionAfa', () => {
  it('cubre toda la escala sin mostrar el número', () => {
    expect(etiquetaRelacionAfa(0)).toBe('Pésima');
    expect(etiquetaRelacionAfa(20)).toBe('Tensa');
    expect(etiquetaRelacionAfa(50)).toBe('Neutral');
    expect(etiquetaRelacionAfa(65)).toBe('Cordial');
    expect(etiquetaRelacionAfa(80)).toBe('Buena');
    expect(etiquetaRelacionAfa(95)).toBe('Excelente');
  });

  it('los umbrales de la etiqueta acompañan a los del sesgo arbitral (25 / 75)', () => {
    // El matchEngine sesga los fallos parejos con <=25 y >=75: la etiqueta tiene
    // que cambiar exactamente ahí para que el jugador pueda leerlo sin el número.
    expect(etiquetaRelacionAfa(25)).toBe('Tensa');
    expect(etiquetaRelacionAfa(26)).toBe('Neutral');
    expect(etiquetaRelacionAfa(74)).toBe('Cordial');
    expect(etiquetaRelacionAfa(75)).toBe('Buena');
  });
});


// ── 5. El círculo se cierra: declaración → relación → eventos de la AFA ──────

describe('el vínculo cierra el círculo', () => {
  it('hablar de más repetidas veces termina activando "viamonte-no-atiende"', () => {
    // Cinco fechas seguidas de crisis (3 derrotas al hilo) con el DT apuntando
    // al arbitraje: la sala se abre cada vez y la relación se hunde.
    let save: SaveGame = { ...conRacha('D', 3, 5), flags: { relacionAfa: 30 } };
    for (let j = 5; j <= 9; j++) {
      const conFecha: SaveGame = { ...conRacha('D', 5, j), flags: save.flags };
      save = aplicarDeclaracion(conFecha, 'arbitraje-general');
    }
    expect(relacionAfa(save)).toBeLessThanOrEqual(15);

    const disparos = evaluarEventos(save, contexto(9));
    expect(disparos.some((d) => d.eventoId === 'viamonte-no-atiende')).toBe(true);
  });

  it('acompañar sin chistar termina activando "amigos-de-la-casa"', () => {
    let save: SaveGame = { ...conRacha('V', 3, 5), flags: { relacionAfa: 72 } };
    for (let j = 5; j <= 10; j++) {
      const conFecha: SaveGame = { ...conRacha('V', 5, j), flags: save.flags };
      save = aplicarDeclaracion(conFecha, 'respaldar-gestion');
    }
    expect(relacionAfa(save)).toBeGreaterThanOrEqual(90);

    const disparos = evaluarEventos(save, contexto(10));
    expect(disparos.some((d) => d.eventoId === 'amigos-de-la-casa')).toBe(true);
  });

  it('el efecto modRelacionAfa clampea igual que siempre (regresión)', () => {
    const save = crearSaveBase({ relacionAfa: 95 });
    expect(relacionAfa(aplicarEfecto(save, { tipo: 'modRelacionAfa', delta: 20 }))).toBe(100);
  });
});
