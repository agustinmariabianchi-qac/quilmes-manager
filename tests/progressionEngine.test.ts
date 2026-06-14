// Tests Fase 8 — progressionEngine: progresión por edad y desempeño.

import { describe, expect, it } from 'vitest';
import type { Jugador } from '../src/domain/types';
import { crearRng } from '../src/engine/rng';
import { calcularMedia } from '../src/data/proceduralGen';
import {
  progresarJugador,
  deltaEdad,
  deltaDesempeno,
  valorDesdeMedia,
} from '../src/engine/progressionEngine';

function jugador(overrides: Partial<Jugador> = {}): Jugador {
  return {
    id: 'j1',
    nombre: 'Test',
    posicion: 'DEL',
    edad: 25,
    dorsal: 9,
    nacionalidad: 'ARG',
    atributos: { ataque: 70, defensa: 50, pase: 64, fisico: 72, arquero: 1 },
    moral: 70,
    condicionFisica: 80,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
    valorMercado: 100_000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
    ...overrides,
  };
}

describe('valorDesdeMedia', () => {
  it('es monótona creciente con la media', () => {
    expect(valorDesdeMedia(75)).toBeGreaterThan(valorDesdeMedia(68));
    expect(valorDesdeMedia(68)).toBeGreaterThan(valorDesdeMedia(58));
  });

  it('respeta el ancla de la calibración (68 ≈ 175k)', () => {
    expect(valorDesdeMedia(68)).toBeGreaterThan(150_000);
    expect(valorDesdeMedia(68)).toBeLessThan(210_000);
  });
});

describe('deltaEdad', () => {
  it('los pibes crecen y los veteranos decaen', () => {
    expect(deltaEdad(17)).toBeGreaterThan(2);
    expect(deltaEdad(19)).toBeGreaterThan(0);
    expect(deltaEdad(26)).toBeGreaterThanOrEqual(0);
    expect(deltaEdad(32)).toBeLessThan(0);
    expect(deltaEdad(36)).toBeLessThan(deltaEdad(32));
  });
});

describe('deltaDesempeno', () => {
  it('es 0 si no jugó', () => {
    expect(deltaDesempeno(jugador())).toBe(0);
  });

  it('premia goles y asistencias a un delantero', () => {
    const sin = deltaDesempeno(jugador({ statsTemporada: { partidos: 20, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 } }));
    const con = deltaDesempeno(jugador({ statsTemporada: { partidos: 20, goles: 12, asistencias: 6, amarillas: 0, rojas: 0 } }));
    expect(con).toBeGreaterThan(sin);
  });

  it('premia vallas invictas a un defensor', () => {
    const def = jugador({ posicion: 'DEF', atributos: { ataque: 50, defensa: 70, pase: 58, fisico: 70, arquero: 1 } });
    const sin = deltaDesempeno({ ...def, statsTemporada: { partidos: 20, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 } });
    const con = deltaDesempeno({ ...def, statsTemporada: { partidos: 20, goles: 0, asistencias: 0, amarillas: 0, rojas: 0, vallasInvictas: 10 } });
    expect(con).toBeGreaterThan(sin);
  });
});

describe('progresarJugador', () => {
  it('un juvenil de 18 con buena temporada sube de media', () => {
    const pibe = jugador({
      edad: 18,
      atributos: { ataque: 55, defensa: 45, pase: 50, fisico: 60, arquero: 1 },
      statsTemporada: { partidos: 22, goles: 10, asistencias: 5, amarillas: 0, rojas: 0 },
    });
    const antes = calcularMedia(pibe.posicion, pibe.atributos);
    const despues = progresarJugador(pibe, crearRng('prog-pibe'));
    expect(calcularMedia(despues.posicion, despues.atributos)).toBeGreaterThan(antes);
  });

  it('un veterano de 35 baja de media', () => {
    const veterano = jugador({ edad: 35 });
    const antes = calcularMedia(veterano.posicion, veterano.atributos);
    const despues = progresarJugador(veterano, crearRng('prog-vet'));
    expect(calcularMedia(despues.posicion, despues.atributos)).toBeLessThan(antes);
  });

  it('no supera el potencial al crecer', () => {
    const pibe = jugador({
      edad: 17,
      potencial: 56,
      atributos: { ataque: 56, defensa: 48, pase: 52, fisico: 58, arquero: 1 },
      statsTemporada: { partidos: 25, goles: 20, asistencias: 10, amarillas: 0, rojas: 0 },
    });
    const despues = progresarJugador(pibe, crearRng('prog-cap'));
    expect(calcularMedia(despues.posicion, despues.atributos)).toBeLessThanOrEqual(57);
  });

  it('es determinista: misma seed → mismo resultado', () => {
    const j = jugador({ edad: 19 });
    const a = progresarJugador(j, crearRng('det'));
    const b = progresarJugador(j, crearRng('det'));
    expect(a.atributos).toEqual(b.atributos);
    expect(a.valorMercado).toBe(b.valorMercado);
  });

  it('recalcula el valor de mercado acorde a la nueva media', () => {
    const veterano = jugador({ edad: 36, valorMercado: 500_000 });
    const despues = progresarJugador(veterano, crearRng('prog-valor'));
    expect(despues.valorMercado).toBeLessThan(veterano.valorMercado);
  });
});
