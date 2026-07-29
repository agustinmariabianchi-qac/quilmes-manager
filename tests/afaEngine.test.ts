// Tests de la relación con la AFA — bienvenida del Chiqui, conferencia de
// prensa por arbitraje y sala de prensa (declaraciones públicas).
// Saves sintéticos mínimos, igual que eventEngine.test.ts.

import { describe, expect, it } from 'vitest';
import { crearRng, type Rng } from '../src/engine/rng';
import {
  CHIQUI,
  aplicarDeclaracion,
  circuloDe,
  declaracionesDisponibles,
  etiquetaRelacionAfa,
  marcarPolemicaArbitral,
  mensajeBienvenidaTapia,
  proximoRivalId,
  puedeDeclarar,
  ultimoPartidoQuilmes,
} from '../src/engine/afaEngine';
import {
  evaluarEventos,
  relacionAfa,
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

describe('declaracionesDisponibles', () => {
  it('siempre ofrece las tres declaraciones base', () => {
    const ids = declaracionesDisponibles(crearSaveBase()).map((d) => d.id);
    expect(ids).toContain('elogiar-organizacion');
    expect(ids).toContain('reclamar-calendario');
    expect(ids).toContain('arbitraje-general');
  });

  it('ofrece denunciar el arbitraje solo si el último partido no se ganó', () => {
    const perdido: SaveGame = { ...crearSaveBase(), partidos: { p1: crearPartido() } };
    expect(declaracionesDisponibles(perdido).map((d) => d.id)).toContain('arbitraje-ultimo');

    const ganado: SaveGame = {
      ...crearSaveBase(),
      partidos: { p1: crearPartido({ golesLocal: 3, golesVisitante: 0 }) },
    };
    expect(declaracionesDisponibles(ganado).map((d) => d.id)).not.toContain('arbitraje-ultimo');
  });

  it('castiga mucho más apuntar a un club de la Casa Madre que a uno cualquiera', () => {
    const save: SaveGame = {
      ...crearSaveBase(),
      partidos: {
        p1: crearPartido({ visitanteId: 'barracas-central' }),
        p2: crearPartido({ id: 'p2', fecha: 6, jugado: false, visitanteId: 'temperley' }),
      },
    };
    const lista = declaracionesDisponibles(save);
    const contraBarracas = lista.find((d) => d.id === 'club:barracas-central')!;
    const contraTemperley = lista.find((d) => d.id === 'club:temperley')!;

    expect(circuloDe('barracas-central')).toBe('circulo');
    expect(circuloDe('temperley')).toBeNull();
    expect(contraBarracas.deltaAfa).toBeLessThan(contraTemperley.deltaAfa - 10);
  });

  it('ofrece reconciliarse solo con la relación baja y respaldar solo con la alta', () => {
    const baja = declaracionesDisponibles(crearSaveBase({ relacionAfa: 20 })).map((d) => d.id);
    expect(baja).toContain('pedir-audiencia');
    expect(baja).not.toContain('respaldar-gestion');

    const alta = declaracionesDisponibles(crearSaveBase({ relacionAfa: 80 })).map((d) => d.id);
    expect(alta).toContain('respaldar-gestion');
    expect(alta).not.toContain('pedir-audiencia');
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
  it('mueve la relación con la AFA, la moral y deja el eco de prensa', () => {
    const save = crearSaveBase();
    const nuevo = aplicarDeclaracion(save, 'arbitraje-general');

    expect(relacionAfa(nuevo)).toBe(40);
    expect(nuevo.jugadores.j1.moral).toBe(74);
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === 'Prensa')).toBe(true);
  });

  it('una declaración fuerte contra la AFA se gana una respuesta del Chiqui', () => {
    const nuevo = aplicarDeclaracion(crearSaveBase(), 'arbitraje-general');
    expect(nuevo.bandejaEntrada.some((m) => m.remitente === CHIQUI)).toBe(true);
  });

  it('apuntar contra un club de la Casa Madre trae el llamado; contra uno cualquiera, no', () => {
    const base: SaveGame = {
      ...crearSaveBase(),
      partidos: {
        p1: crearPartido({ visitanteId: 'barracas-central' }),
        p2: crearPartido({ id: 'p2', fecha: 6, jugado: false, visitanteId: 'temperley' }),
      },
    };

    const conBarracas = aplicarDeclaracion(base, 'club:barracas-central');
    expect(conBarracas.bandejaEntrada.some((m) => m.remitente === CHIQUI)).toBe(true);
    expect(relacionAfa(conBarracas)).toBe(34);

    const conTemperley = aplicarDeclaracion(base, 'club:temperley');
    expect(conTemperley.bandejaEntrada.some((m) => m.remitente === CHIQUI)).toBe(false);
    expect(relacionAfa(conTemperley)).toBe(49);
  });

  it('solo se puede declarar una vez por jornada', () => {
    const save = crearSaveBase();
    expect(puedeDeclarar(save)).toBe(true);

    const primera = aplicarDeclaracion(save, 'elogiar-organizacion');
    expect(puedeDeclarar(primera)).toBe(false);

    const segunda = aplicarDeclaracion(primera, 'reclamar-calendario');
    expect(segunda).toBe(primera);
    expect(relacionAfa(segunda)).toBe(57);
  });

  it('la sala se reabre en la jornada siguiente', () => {
    const hablo = aplicarDeclaracion(crearSaveBase(), 'elogiar-organizacion');
    expect(puedeDeclarar({ ...hablo, jornadaActual: 6 })).toBe(true);
  });

  it('ignora ids que no están disponibles en el contexto actual', () => {
    const save = crearSaveBase({ relacionAfa: 50 });
    expect(aplicarDeclaracion(save, 'respaldar-gestion')).toBe(save);
    expect(aplicarDeclaracion(save, 'inventado')).toBe(save);
  });

  it('la relación queda siempre en el rango 0-100', () => {
    const casiRoto = crearSaveBase({ relacionAfa: 5 });
    expect(relacionAfa(aplicarDeclaracion(casiRoto, 'arbitraje-general'))).toBe(0);

    const casiPerfecto = crearSaveBase({ relacionAfa: 97 });
    expect(relacionAfa(aplicarDeclaracion(casiPerfecto, 'elogiar-organizacion'))).toBe(100);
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
    let save = crearSaveBase({ relacionAfa: 30 });
    for (let j = 5; j <= 9; j++) {
      save = aplicarDeclaracion({ ...save, jornadaActual: j }, 'arbitraje-general');
    }
    expect(relacionAfa(save)).toBeLessThanOrEqual(15);

    const disparos = evaluarEventos(save, contexto(9));
    expect(disparos.some((d) => d.eventoId === 'viamonte-no-atiende')).toBe(true);
  });

  it('acompañar sin chistar termina activando "amigos-de-la-casa"', () => {
    let save = crearSaveBase({ relacionAfa: 60 });
    for (let j = 5; j <= 10; j++) {
      save = aplicarDeclaracion({ ...save, jornadaActual: j }, 'respaldar-gestion');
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
