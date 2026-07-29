// Tests de la placa de fin de temporada (la imagen que se comparte por
// WhatsApp). Saves sintéticos mínimos, igual que afaEngine.test.ts.

import { describe, expect, it } from 'vitest';
import {
  construirResumenTemporada,
  etiquetaCategoria,
  fraseAfa,
  fraseVestuario,
} from '../src/engine/resumenEngine';
import { crearRng } from '../src/engine/rng';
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
    id: 'primera-nacional-2026',
    nombre: 'Primera Nacional',
    temporada: 2026,
    nivel: 2,
    formato: 'liga-unica',
    cantidadEquipos: 4,
    equipos: ['quilmes', 'temperley', 'almirante'],
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Ascenso' }],
      descensos: [{ tipo: 'tabla-anual', cantidad: 1, descripcion: 'Descenso' }],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
    },
  };
}

function crearEquipo(id: string, nombre: string, categoria: string): Equipo {
  return {
    id,
    nombre,
    nombreCorto: nombre,
    estadio: 'Centenario',
    colores: { primario: '#fff', secundario: '#0a2240' },
    jugadores: [],
    presupuesto: 500000,
    reputacion: 55,
    hinchada: 70,
    categoriaActual: categoria,
    esControladoPorJugador: id === 'quilmes',
  };
}

function crearJugador(id: string, moral: number, goles: number): Jugador {
  return {
    id,
    nombre: `Jugador ${id}`,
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
    statsTemporada: { partidos: 10, goles, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

function partido(sobre: Partial<Partido> = {}): Partido {
  return {
    id: `p-${Math.random()}`,
    competicionId: 'primera-nacional-2026',
    fecha: 1,
    localId: 'quilmes',
    visitanteId: 'temperley',
    jugado: true,
    golesLocal: 2,
    golesVisitante: 0,
    eventos: [],
    ...sobre,
  };
}

interface OpcionesSave {
  flags?: Record<string, ValorFlag>;
  moral?: number;
  partidos?: Partido[];
  categoriaQuilmes?: string;
}

function crearSave({
  flags = {},
  moral = 70,
  partidos = [],
  categoriaQuilmes = 'primera-nacional-2026',
}: OpcionesSave = {}): SaveGame {
  const comp = crearCompeticion();
  return {
    version: '0.2.4',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 38,
    equipos: {
      quilmes: {
        ...crearEquipo('quilmes', 'Quilmes Atlético Club', categoriaQuilmes),
        jugadores: ['j1', 'j2'],
      },
      temperley: crearEquipo('temperley', 'Temperley', 'primera-nacional-2026'),
      almirante: crearEquipo('almirante', 'Almirante Brown', 'primera-nacional-2026'),
    },
    jugadores: {
      j1: crearJugador('j1', moral, 14),
      j2: crearJugador('j2', moral, 3),
    },
    competiciones: { [comp.id]: comp },
    partidos: Object.fromEntries(partidos.map((p, i) => [`p${i}`, p])),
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

const OPCIONES_BASE = {
  compId: 'primera-nacional-2026',
  ascendio: false,
  descendio: false,
};

// ── 1. Récord de la temporada ────────────────────────────────────────────────

describe('construirResumenTemporada — récord', () => {
  it('cuenta TODOS los partidos jugados por Quilmes, no solo los de liga', () => {
    const r = construirResumenTemporada(
      crearSave({
        partidos: [
          partido({ golesLocal: 2, golesVisitante: 0 }), // ganó de local
          partido({ localId: 'temperley', visitanteId: 'quilmes', golesLocal: 3, golesVisitante: 1 }), // perdió de visita
          partido({ golesLocal: 1, golesVisitante: 1 }), // empate
          // Copa internacional: fecha 3001, otra competición — también cuenta
          partido({ competicionId: 'copa-libertadores-2026', fecha: 3001, golesLocal: 4, golesVisitante: 2 }),
        ],
      }),
      OPCIONES_BASE,
    );
    expect(r.pj).toBe(4);
    expect(r.pg).toBe(2);
    expect(r.pe).toBe(1);
    expect(r.pp).toBe(1);
    expect(r.gf).toBe(2 + 1 + 1 + 4);
    expect(r.gc).toBe(0 + 3 + 1 + 2);
  });

  it('ignora los partidos sin jugar y los de otros equipos', () => {
    const r = construirResumenTemporada(
      crearSave({
        partidos: [
          partido({ jugado: false }),
          partido({ localId: 'temperley', visitanteId: 'almirante' }),
        ],
      }),
      OPCIONES_BASE,
    );
    expect(r.pj).toBe(0);
  });
});

// ── 2. Veredicto y tono ──────────────────────────────────────────────────────

describe('construirResumenTemporada — veredicto', () => {
  it('el ascenso es gloria y aparece en los logros', () => {
    const save = crearSave({ categoriaQuilmes: 'primera-division-2027' });
    const r = construirResumenTemporada(save, { ...OPCIONES_BASE, ascendio: true });
    expect(r.tono).toBe('gloria');
    expect(r.veredicto).toContain('ASCENSO');
    expect(r.logros.some((l) => l.includes('Primera División'))).toBe(true);
  });

  it('el descenso es desastre', () => {
    const r = construirResumenTemporada(crearSave(), { ...OPCIONES_BASE, descendio: true });
    expect(r.tono).toBe('desastre');
    expect(r.veredicto).toBe('DESCENSO');
  });

  it('ganar la copa internacional corona la placa aunque no se haya ascendido', () => {
    const save = crearSave();
    save.copaInternacional = {
      tipo: 'libertadores',
      temporada: 2026,
      competicionId: 'copa-libertadores-2026',
      fase: 'terminada',
      grupo: [],
      rivalesUsados: [],
      campeonCopa: true,
    };
    const r = construirResumenTemporada(save, OPCIONES_BASE);
    expect(r.tono).toBe('gloria');
    expect(r.logros[0]).toContain('CAMPEÓN DE LA COPA LIBERTADORES');
  });

  it('la copa del año que viene (clasificación) no ensucia la placa de este año', () => {
    const save = crearSave();
    save.copaInternacional = {
      tipo: 'sudamericana',
      temporada: 2027,
      competicionId: 'copa-sudamericana-2027',
      fase: 'pendiente',
      grupo: [],
      rivalesUsados: [],
    };
    const r = construirResumenTemporada(save, OPCIONES_BASE);
    expect(r.logros.join(' ')).not.toContain('Sudamericana');
  });
});

// ── 3. Las dos oraciones (lo que le da la gracia) ────────────────────────────

describe('las dos oraciones', () => {
  it('el vestuario feliz y el vestuario roto dicen cosas distintas', () => {
    const contento = fraseVestuario(90, crearRng('a'));
    const roto = fraseVestuario(10, crearRng('a'));
    expect(contento).not.toBe(roto);
    expect(contento.length).toBeGreaterThan(20);
    expect(roto.length).toBeGreaterThan(20);
  });

  it('la relación con la AFA se refleja en la frase', () => {
    const amigo = fraseAfa(95, crearRng('a'));
    const enemigo = fraseAfa(5, crearRng('a'));
    expect(amigo).not.toBe(enemigo);
  });

  it('la placa siempre trae las dos oraciones, pase lo que pase', () => {
    const r = construirResumenTemporada(crearSave({ flags: { relacionAfa: 12 }, moral: 20 }), OPCIONES_BASE);
    expect(r.fraseVestuario.length).toBeGreaterThan(20);
    expect(r.fraseAfa.length).toBeGreaterThan(20);
    expect(r.remate.length).toBeGreaterThan(10);
  });
});

// ── 4. Determinismo: la placa se puede reabrir y es la misma ─────────────────

describe('determinismo', () => {
  it('el mismo save produce exactamente la misma placa', () => {
    const a = construirResumenTemporada(crearSave(), OPCIONES_BASE);
    const b = construirResumenTemporada(crearSave(), OPCIONES_BASE);
    expect(a).toEqual(b);
  });
});

// ── 5. Detalles de la placa ──────────────────────────────────────────────────

describe('detalles', () => {
  it('el goleador es el del plantel con más goles', () => {
    const r = construirResumenTemporada(crearSave(), OPCIONES_BASE);
    expect(r.goleador).toEqual({ nombre: 'Jugador j1', goles: 14 });
  });

  it('sin goles no hay goleador (no inventa un 0)', () => {
    const save = crearSave();
    save.jugadores.j1.statsTemporada.goles = 0;
    save.jugadores.j2.statsTemporada.goles = 0;
    const r = construirResumenTemporada(save, OPCIONES_BASE);
    expect(r.goleador).toBeNull();
  });

  it('la placa nunca sale sin logros: si no hubo nada, lo dice', () => {
    const r = construirResumenTemporada(
      crearSave({ partidos: [partido()] }),
      OPCIONES_BASE,
    );
    expect(r.logros.length).toBeGreaterThan(0);
  });

  it('como máximo muestra 4 logros (la placa no es infinita)', () => {
    const save = crearSave();
    save.campeonesHistoricos = [
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Apertura', equipoId: 'quilmes', tipo: 'apertura' },
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Clausura', equipoId: 'quilmes', tipo: 'clausura' },
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Liga', equipoId: 'quilmes', tipo: 'liga' },
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Otro', equipoId: 'quilmes', tipo: 'campeonato' },
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Otro 2', equipoId: 'quilmes', tipo: 'campeonato' },
    ];
    const r = construirResumenTemporada(save, { ...OPCIONES_BASE, ascendio: true });
    expect(r.logros.length).toBeLessThanOrEqual(4);
  });

  it('los títulos de otros equipos no se cuelgan del escudo de Quilmes', () => {
    const save = crearSave();
    save.campeonesHistoricos = [
      { temporada: 2026, competicionId: 'c', competicionNombre: 'Apertura', equipoId: 'temperley', tipo: 'apertura' },
    ];
    const r = construirResumenTemporada(save, OPCIONES_BASE);
    expect(r.palmares.locales).toBe(0);
    expect(r.logros.join(' ')).not.toContain('Campeón del Torneo Apertura');
  });

  it('etiquetaCategoria traduce ids de competición a nombres legibles', () => {
    expect(etiquetaCategoria('primera-division-2027')).toBe('Primera División');
    expect(etiquetaCategoria('primera-nacional-2026')).toBe('Primera Nacional');
  });
});
