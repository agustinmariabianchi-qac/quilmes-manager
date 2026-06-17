// Tests del motor de finanzas — GDD §8.
// Cubre la escala de la economía: la recaudación de un partido debe estar en la
// misma escala que los sueldos (regresión del bug donde un partido de local
// disparaba el presupuesto de $500k a ~$28M).

import { describe, expect, it } from 'vitest';
import {
  calcularSueldosSemana,
  calcularIngresosJornada,
  aplicarBalanceJornada,
} from '../src/engine/financeEngine';
import type { Equipo, Jugador, Partido, SaveGame } from '../src/domain/types';

// ── Fábrica de datos sintéticos ───────────────────────────────────────────────

function jugadorConSueldo(id: string, salarioSemanal: number): Jugador {
  return {
    id,
    nombre: id,
    posicion: 'MED',
    edad: 25,
    dorsal: 5,
    nacionalidad: 'ARG',
    atributos: { ataque: 60, defensa: 60, pase: 60, fisico: 60, arquero: 1 },
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal, expiraTemporada: 2028 },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

function crearEquipo(id: string, hinchada: number, presupuesto = 500000): Equipo {
  return {
    id,
    nombre: id,
    nombreCorto: id,
    estadio: 'Test',
    colores: { primario: '#000', secundario: '#fff' },
    jugadores: [],
    presupuesto,
    reputacion: 50,
    hinchada,
    categoriaActual: 'test-comp-2026',
    esControladoPorJugador: id === 'quilmes',
  };
}

function partidoJugado(
  id: string,
  localId: string,
  visitanteId: string,
  fecha: number,
): Partido {
  return {
    id,
    competicionId: 'test-comp-2026',
    fecha,
    localId,
    visitanteId,
    jugado: true,
    golesLocal: 1,
    golesVisitante: 0,
    eventos: [],
  };
}

function crearSave(partidos: Partido[], hinchada = 70): SaveGame {
  const quilmes = crearEquipo('quilmes', hinchada);
  const rival = crearEquipo('rival', 50);
  // 25 jugadores a $1.490/semana → $37.250 totales (escala real del plantel)
  const ids: string[] = [];
  const jugadores: Record<string, Jugador> = {};
  for (let i = 0; i < 25; i++) {
    const id = `q${i}`;
    ids.push(id);
    jugadores[id] = jugadorConSueldo(id, 1490);
  }
  quilmes.jugadores = ids;
  const partidosMap: Record<string, Partido> = {};
  for (const p of partidos) partidosMap[p.id] = p;
  return {
    version: '0.1.0',
    seed: 'fin-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: { quilmes, rival },
    jugadores,
    competiciones: {},
    partidos: partidosMap,
    clubJugador: 'quilmes',
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

// ── calcularSueldosSemana ───────────────────────────────────────────────────────

describe('calcularSueldosSemana', () => {
  it('suma los salarios del plantel', () => {
    const jugadores = {
      a: jugadorConSueldo('a', 1000),
      b: jugadorConSueldo('b', 2500),
      c: jugadorConSueldo('c', 500),
    };
    expect(calcularSueldosSemana(jugadores, ['a', 'b', 'c'])).toBe(4000);
  });

  it('ignora ids inexistentes', () => {
    const jugadores = { a: jugadorConSueldo('a', 1000) };
    expect(calcularSueldosSemana(jugadores, ['a', 'fantasma'])).toBe(1000);
  });
});

// ── calcularIngresosJornada ─────────────────────────────────────────────────────

describe('calcularIngresosJornada', () => {
  it('no genera ingresos de visitante', () => {
    expect(calcularIngresosJornada(crearEquipo('quilmes', 70), false)).toBe(0);
  });

  it('la recaudación de local está en la escala de los sueldos (miles, no millones)', () => {
    const ingreso = calcularIngresosJornada(crearEquipo('quilmes', 70), true);
    // Quilmes (hinchada 70): 50000 × 1.1 × 0.70 = 38.500
    expect(ingreso).toBe(38500);
    // Regresión del bug: jamás del orden de los millones
    expect(ingreso).toBeLessThan(100_000);
  });

  it('escala con la hinchada: más hinchada → más recaudación', () => {
    const chico = calcularIngresosJornada(crearEquipo('chico', 30), true);
    const grande = calcularIngresosJornada(crearEquipo('grande', 100), true);
    expect(grande).toBeGreaterThan(chico);
  });
});

// ── aplicarBalanceJornada ───────────────────────────────────────────────────────

describe('aplicarBalanceJornada', () => {
  it('partido de local en jornada par: suma recaudación, sin descuento de sueldos', () => {
    const save = crearSave([partidoJugado('p1', 'quilmes', 'rival', 2)]);
    const nuevo = aplicarBalanceJornada(save, 2);
    // +38.500, sin sueldos (jornada par)
    expect(nuevo.equipos.quilmes.presupuesto).toBe(500000 + 38500);
  });

  it('jornada impar: descuenta sueldos y suma socios/sponsors', () => {
    const save = crearSave([partidoJugado('p1', 'rival', 'quilmes', 1)]); // Quilmes visitante
    const nuevo = aplicarBalanceJornada(save, 1);
    // -37.250 (25 × 1.490) + 15.000 socios (hinchada 70: factor 1.0)
    expect(nuevo.equipos.quilmes.presupuesto).toBe(500000 - 37250 + 15000);
  });

  it('jornada impar de local: descuenta sueldos, suma recaudación y socios', () => {
    const save = crearSave([partidoJugado('p1', 'quilmes', 'rival', 1)]);
    const nuevo = aplicarBalanceJornada(save, 1);
    // -37.250 + 38.500 + 15.000 socios = +16.250
    expect(nuevo.equipos.quilmes.presupuesto).toBe(500000 - 37250 + 38500 + 15000);
    const delta = nuevo.equipos.quilmes.presupuesto - 500000;
    // Con socios el balance neto semanal es positivo (leve superávit)
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeLessThan(30_000);
  });

  it('jornada de bye (sin partido) en jornada par: presupuesto sin cambios', () => {
    const save = crearSave([]); // no hay partidos
    const nuevo = aplicarBalanceJornada(save, 2);
    expect(nuevo.equipos.quilmes.presupuesto).toBe(500000);
  });

  it('regresión: un partido de local NO multiplica el presupuesto', () => {
    const save = crearSave([partidoJugado('p1', 'quilmes', 'rival', 2)]);
    const nuevo = aplicarBalanceJornada(save, 2);
    // El presupuesto crece de forma creíble, no se dispara a millones
    expect(nuevo.equipos.quilmes.presupuesto).toBeLessThan(600_000);
  });
});
