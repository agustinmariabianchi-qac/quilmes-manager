// Tests de Fase 5 — injuryEngine: fatiga, lesiones y recuperación.

import { describe, expect, it } from 'vitest';
import type { EventoPartido, Jugador, SaveGame } from '../src/domain/types';
import {
  procesarFatiga,
  procesarLesiones,
  recuperarJugadores,
  fatigaPorPartido,
} from '../src/engine/injuryEngine';

// ── Fábrica de jugadores para tests ──────────────────────────────────────────

function jugadorBase(id: string, overrides: Partial<Jugador> = {}): Jugador {
  return {
    id,
    nombre: id,
    posicion: 'MED',
    edad: 25,
    dorsal: 1,
    nacionalidad: 'ARG',
    atributos: { ataque: 60, defensa: 60, pase: 60, fisico: 60, arquero: 1 },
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

function saveConJugadores(jugadores: Jugador[]): SaveGame {
  const map: Record<string, Jugador> = {};
  for (const j of jugadores) map[j.id] = j;
  return {
    version: '0.1.0',
    seed: 'test',
    fechaCreacion: '',
    temporadaActual: 2026,
    jornadaActual: 1,
    equipos: {},
    jugadores: map,
    competiciones: {},
    partidos: {},
    clubJugador: 'quilmes',
    flags: {},
    bandejaEntrada: [],
    palmares: [],
  };
}

// ── Resistencia (fisico) ──────────────────────────────────────────────────────

describe('fatigaPorPartido — resistencia', () => {
  it('a más físico, menos desgaste', () => {
    expect(fatigaPorPartido(90)).toBeLessThan(fatigaPorPartido(65));
    expect(fatigaPorPartido(65)).toBeLessThan(fatigaPorPartido(40));
  });

  it('procesarFatiga desgasta menos al titular con más resistencia', () => {
    const fuerte = jugadorBase('fuerte', {
      condicionFisica: 100,
      atributos: { ataque: 60, defensa: 60, pase: 60, fisico: 90, arquero: 1 },
    });
    const flojo = jugadorBase('flojo', {
      condicionFisica: 100,
      atributos: { ataque: 60, defensa: 60, pase: 60, fisico: 40, arquero: 1 },
    });
    const res = procesarFatiga({ fuerte, flojo }, ['fuerte', 'flojo'], ['fuerte', 'flojo']);
    const bajaFuerte = 100 - res.fuerte.condicionFisica;
    const bajaFlojo = 100 - res.flojo.condicionFisica;
    expect(bajaFuerte).toBeLessThan(bajaFlojo);
  });
});

// ── procesarFatiga ────────────────────────────────────────────────────────────

describe('procesarFatiga', () => {
  it('un titular fresco apenas pierde condición de fecha a fecha', () => {
    const j1 = jugadorBase('j1', { condicionFisica: 100 });
    const j2 = jugadorBase('j2', { condicionFisica: 100 });
    const jugadores = { j1, j2 };

    const resultado = procesarFatiga(jugadores, ['j1'], ['j1', 'j2']);

    // Pierde algo (jugó), pero el desgaste semanal es chico: queda alto.
    expect(resultado['j1'].condicionFisica).toBeLessThan(100);
    expect(resultado['j1'].condicionFisica).toBeGreaterThan(90);
  });

  it('un titular que venía cansado se recupera casi por completo', () => {
    const j1 = jugadorBase('j1', { condicionFisica: 50 });
    const resultado = procesarFatiga({ j1 }, ['j1'], ['j1']);
    // Descansó la semana: aunque sea titular, recupera fuerte hacia 100.
    expect(resultado['j1'].condicionFisica).toBeGreaterThan(75);
  });

  it('sube condicionFisica a los suplentes / no convocados', () => {
    const j1 = jugadorBase('j1', { condicionFisica: 60 });
    const jugadores = { j1 };

    const resultado = procesarFatiga(jugadores, [], ['j1']);

    expect(resultado['j1'].condicionFisica).toBeGreaterThan(60);
  });

  it('no supera 100 ni baja de 0', () => {
    const titular = jugadorBase('t', { condicionFisica: 0 });
    const suplente = jugadorBase('s', { condicionFisica: 100 });
    const res = procesarFatiga({ t: titular, s: suplente }, ['t'], ['t', 's']);
    expect(res['t'].condicionFisica).toBeGreaterThanOrEqual(0);
    expect(res['t'].condicionFisica).toBeLessThanOrEqual(100);
    expect(res['s'].condicionFisica).toBe(100);
  });

  it('no supera 100 cuando descansa con condición ya en 100', () => {
    const j = jugadorBase('j1', { condicionFisica: 100 });
    const resultado = procesarFatiga({ j1: j }, [], ['j1']);
    expect(resultado['j1'].condicionFisica).toBe(100);
  });

  it('no toca a jugadores lesionados', () => {
    const j = jugadorBase('j1', {
      condicionFisica: 50,
      lesionado: { activa: true, semanasRestantes: 3 },
    });
    const resultado = procesarFatiga({ j1: j }, ['j1'], ['j1']);
    expect(resultado['j1'].condicionFisica).toBe(50);
  });

  it('no toca a jugadores fuera del plantel', () => {
    const j1 = jugadorBase('j1', { condicionFisica: 80 }); // en plantel
    const j2 = jugadorBase('j2', { condicionFisica: 80 }); // fuera de plantel
    const resultado = procesarFatiga({ j1, j2 }, ['j1'], ['j1']);
    // j2 no está en plantelIds → sin cambio
    expect(resultado['j2'].condicionFisica).toBe(80);
  });
});

// ── procesarLesiones ──────────────────────────────────────────────────────────

describe('procesarLesiones', () => {
  it('activa lesión para el jugador del evento', () => {
    const j = jugadorBase('j1');
    const save = saveConJugadores([j]);
    const evento: EventoPartido = {
      minuto: 30,
      tipo: 'lesion',
      equipoId: 'quilmes',
      jugadorId: 'j1',
      relato: 'test',
    };
    const resultado = procesarLesiones(save, [evento]);
    expect(resultado.jugadores['j1'].lesionado.activa).toBe(true);
    expect(resultado.jugadores['j1'].lesionado.semanasRestantes).toBeGreaterThanOrEqual(2);
    expect(resultado.jugadores['j1'].lesionado.semanasRestantes).toBeLessThanOrEqual(6);
  });

  it('pone condicionFisica en 0 al lesionarse', () => {
    const j = jugadorBase('j1', { condicionFisica: 90 });
    const save = saveConJugadores([j]);
    const evento: EventoPartido = {
      minuto: 60,
      tipo: 'lesion',
      equipoId: 'quilmes',
      jugadorId: 'j1',
      relato: 'test',
    };
    const resultado = procesarLesiones(save, [evento]);
    expect(resultado.jugadores['j1'].condicionFisica).toBe(0);
  });

  it('no vuelve a lesionar a un jugador ya lesionado', () => {
    const j = jugadorBase('j1', {
      lesionado: { activa: true, semanasRestantes: 3 },
    });
    const save = saveConJugadores([j]);
    const evento: EventoPartido = {
      minuto: 10,
      tipo: 'lesion',
      equipoId: 'quilmes',
      jugadorId: 'j1',
      relato: 'test',
    };
    const resultado = procesarLesiones(save, [evento]);
    // semanas deben quedar igual (no reiniciar)
    expect(resultado.jugadores['j1'].lesionado.semanasRestantes).toBe(3);
  });

  it('no modifica el save si no hay eventos de lesión', () => {
    const j = jugadorBase('j1');
    const save = saveConJugadores([j]);
    const resultado = procesarLesiones(save, []);
    expect(resultado).toBe(save); // misma referencia → no hay copia innecesaria
  });
});

// ── recuperarJugadores ────────────────────────────────────────────────────────

describe('recuperarJugadores', () => {
  it('reduce semanasRestantes en 1', () => {
    const j = jugadorBase('j1', { lesionado: { activa: true, semanasRestantes: 4 } });
    const resultado = recuperarJugadores({ j1: j });
    expect(resultado['j1'].lesionado.semanasRestantes).toBe(3);
    expect(resultado['j1'].lesionado.activa).toBe(true);
  });

  it('desactiva la lesión cuando semanasRestantes llega a 0', () => {
    const j = jugadorBase('j1', { lesionado: { activa: true, semanasRestantes: 1 } });
    const resultado = recuperarJugadores({ j1: j });
    expect(resultado['j1'].lesionado.activa).toBe(false);
    expect(resultado['j1'].lesionado.semanasRestantes).toBe(0);
  });

  it('restaura condicionFisica a 30 al recuperarse', () => {
    const j = jugadorBase('j1', {
      condicionFisica: 0,
      lesionado: { activa: true, semanasRestantes: 1 },
    });
    const resultado = recuperarJugadores({ j1: j });
    expect(resultado['j1'].condicionFisica).toBe(30);
  });

  it('no toca a jugadores sanos', () => {
    const j = jugadorBase('j1', { condicionFisica: 90 });
    const resultado = recuperarJugadores({ j1: j });
    expect(resultado['j1']).toBe(j); // misma referencia
  });

  it('la condicion de lesionado activo nunca baja de 0 por procesarFatiga', () => {
    const j = jugadorBase('j1', {
      condicionFisica: 0,
      lesionado: { activa: true, semanasRestantes: 3 },
    });
    // Aplica fatiga (no debe cambiar porque está lesionado)
    const trasFatiga = procesarFatiga({ j1: j }, ['j1'], ['j1']);
    expect(trasFatiga['j1'].condicionFisica).toBe(0);
    // Después de recovery parcial sigue con condicion 0
    const trasRecovery = recuperarJugadores(trasFatiga);
    expect(trasRecovery['j1'].condicionFisica).toBe(0);
    expect(trasRecovery['j1'].lesionado.semanasRestantes).toBe(2);
  });
});
