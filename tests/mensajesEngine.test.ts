// Tests del motor de mensajes de ambiente (comisión / hinchada).

import { describe, expect, it } from 'vitest';
import {
  generarMensajeResultado,
  mensajeRecordDescenso,
  mensajeVeteranoLibertadores,
  mensajeCopaVisitante,
  RADIO_BARRIO,
  UTILERO,
  CANILLITA,
  HINCHA_VETERANO,
} from '../src/engine/mensajesEngine';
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

// ── Voces del barrio: la radio alarmista, el utilero sabio, el canillita ──────

describe('generarMensajeResultado — voces del barrio', () => {
  it('racha de derrotas: con el dado a favor habla la radio alarmista', () => {
    const partidos = [matchQ('p1', 1, 0, 1), matchQ('p2', 2, 0, 2), matchQ('p3', 3, 1, 2)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[2], fakeRng(true));
    expect(msg!.remitente).toBe(RADIO_BARRIO);
    expect(msg!.cuerpo).toContain('3');
  });

  it('racha de victorias: con el dado a favor aconseja el utilero', () => {
    const partidos = [matchQ('p1', 1, 2, 0), matchQ('p2', 2, 1, 0), matchQ('p3', 3, 3, 1)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[2], fakeRng(true));
    expect(msg!.remitente).toBe(UTILERO);
  });

  it('goleada a favor: con el dado a favor chicanea el canillita', () => {
    const partidos = [matchQ('p1', 1, 4, 0)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[0], fakeRng(true));
    expect(msg!.remitente).toBe(CANILLITA);
  });

  it('goleada en contra: con el dado a favor la radio declara la crisis', () => {
    const partidos = [matchQ('p1', 1, 0, 4)];
    const save = saveCon(partidos);
    const msg = generarMensajeResultado(save, partidos[0], fakeRng(true));
    expect(msg!.remitente).toBe(RADIO_BARRIO);
  });
});

// ── Récord de descensos y noches de copa ──────────────────────────────────────

describe('mensajeRecordDescenso', () => {
  it('anuncia el descenso N° 13 con humor negro autoconsciente', () => {
    const msg = mensajeRecordDescenso(saveCon([]), 13);
    expect(msg.remitente).toBe('Prensa');
    expect(msg.titulo).toContain('descenso N° 13');
    expect(msg.cuerpo).toContain('se levantó');
  });
});

describe('mensajeVeteranoLibertadores', () => {
  it('recuerda las campañas reales del 79 y 2005', () => {
    const msg = mensajeVeteranoLibertadores(saveCon([]), 2028);
    expect(msg.remitente).toBe(HINCHA_VETERANO);
    expect(msg.cuerpo).toContain('Millonarios');
    expect(msg.cuerpo).toContain('Colo-Colo');
    expect(msg.cuerpo).toContain('São Paulo');
  });
});

describe('mensajeCopaVisitante', () => {
  const partidoCopa = (local: boolean, gf: number, gc: number): Partido => ({
    id: 'copa-1',
    competicionId: 'copa-libertadores-2028',
    fecha: 3001,
    localId: local ? 'quilmes' : 'rival',
    visitanteId: local ? 'rival' : 'quilmes',
    jugado: true,
    golesLocal: local ? gf : gc,
    golesVisitante: local ? gc : gf,
    eventos: [],
  });

  it('celebra la victoria de visitante en copa', () => {
    const msg = mensajeCopaVisitante(saveCon([]), partidoCopa(false, 2, 1));
    expect(msg).not.toBeNull();
    expect(msg!.remitente).toBe(HINCHA_VETERANO);
  });

  it('no dice nada si Quilmes fue local, empató o perdió afuera', () => {
    expect(mensajeCopaVisitante(saveCon([]), partidoCopa(true, 3, 0))).toBeNull();
    expect(mensajeCopaVisitante(saveCon([]), partidoCopa(false, 1, 1))).toBeNull();
    expect(mensajeCopaVisitante(saveCon([]), partidoCopa(false, 0, 2))).toBeNull();
  });
});
