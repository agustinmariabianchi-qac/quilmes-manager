// Tests del motor de mensajes de ambiente (comisión / hinchada).

import { describe, expect, it } from 'vitest';
import { generarMensajeResultado } from '../src/engine/mensajesEngine';
import type { Partido, SaveGame } from '../src/domain/types';
import type { Rng } from '../src/engine/rng';

function fakeRng(chanceVal: boolean): Rng {
  return {
    next: () => 0,
    int: (min) => min,
    chance: () => chanceVal,
    pick: (arr) => arr[0],
  };
}

function matchQ(id: string, fecha: number, gf: number, gc: number, local = true): Partido {
  return {
    id,
    competicionId: 'c',
    fecha,
    localId: local ? 'quilmes' : 'rival',
    visitanteId: local ? 'rival' : 'quilmes',
    jugado: true,
    golesLocal: local ? gf : gc,
    golesVisitante: local ? gc : gf,
    eventos: [],
  };
}

function saveCon(partidos: Partido[]): SaveGame {
  const map: Record<string, Partido> = {};
  for (const p of partidos) map[p.id] = p;
  return {
    version: '0.1.0',
    seed: 'test',
    fechaCreacion: '',
    temporadaActual: 2026,
    jornadaActual: partidos.length,
    equipos: {},
    jugadores: {},
    competiciones: {},
    partidos: map,
    clubJugador: 'quilmes',
    tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

describe('generarMensajeResultado', () => {
  it('3 derrotas al hilo → la Comisión amenaza', () => {
    const partidos = [matchQ('p1', 1, 0, 1), matchQ('p2', 2, 0, 2), matchQ('p3', 3, 1, 2)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[2], fakeRng(false));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe('Comisión Directiva');
    expect(msg!.resuelto).toBe(true);
  });

  it('3 victorias al hilo → la hinchada en éxtasis', () => {
    const partidos = [matchQ('p1', 1, 2, 0), matchQ('p2', 2, 1, 0), matchQ('p3', 3, 3, 1)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[2], fakeRng(false));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe('La Hinchada');
  });

  it('goleada a favor puntual → mensaje de aliento de la hinchada', () => {
    const partidos = [matchQ('p1', 1, 4, 0)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[0], fakeRng(false));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe('La Hinchada');
  });

  it('goleada en contra puntual → la comisión acusa el golpe', () => {
    const partidos = [matchQ('p1', 1, 0, 4)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[0], fakeRng(false));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe('Comisión Directiva');
  });

  it('derrota ajustada: a veces no hay mensaje (no spamea)', () => {
    const partidos = [matchQ('p1', 1, 0, 1)];
    const save = saveCon(partidos);
    expect(generarMensajeResultado(save, partidos[0], fakeRng(false))).toBeNull();
  });

  it('derrota ajustada: la hinchada se hace escuchar si el dado lo permite', () => {
    const partidos = [matchQ('p1', 1, 0, 1)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[0], fakeRng(true));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe('La Hinchada');
  });

  it('empate normal → sin mensaje', () => {
    const partidos = [matchQ('p1', 1, 1, 1)];
    const save = saveCon(partidos);
    expect(generarMensajeResultado(save, partidos[0], fakeRng(true))).toBeNull();
  });
});
