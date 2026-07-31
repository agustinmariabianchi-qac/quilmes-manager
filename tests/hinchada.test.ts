// La tercera punta del triángulo del DT (GDD §9): el humor de la hinchada.
// No alcanza con que exista una flag más — tiene que pesar en el juego. Acá se
// verifica que pesa en las tres cosas que el jugador siente: la localía del
// Centenario, la taquilla y el clima del vestuario.

import { beforeEach, describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import { useGameStore } from '../src/state/gameStore';
import { simularPartido, type AlineacionEquipo } from '../src/engine/matchEngine';
import {
  asistenciaPorHumor,
  calcularIngresosJornada,
  aplicarBalanceJornada,
} from '../src/engine/financeEngine';
import { relacionHinchada } from '../src/engine/eventEngine';
import type { Equipo, Jugador, Posicion, SaveGame, ValorFlag } from '../src/domain/types';

const POSICIONES_11: Posicion[] = [
  'ARQ',
  'DEF', 'DEF', 'DEF', 'DEF',
  'MED', 'MED', 'MED', 'MED',
  'DEL', 'DEL',
];

function jugadorSintetico(id: string, posicion: Posicion, media: number): Jugador {
  const atributos =
    posicion === 'ARQ'
      ? { ataque: 1, defensa: media, pase: media, fisico: media, arquero: media }
      : { ataque: media, defensa: media, pase: media, fisico: media, arquero: 1 };
  return {
    id,
    nombre: id,
    posicion,
    edad: 25,
    dorsal: 1,
    nacionalidad: 'ARG',
    atributos,
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

function crearAlineacion(id: string, media: number, esDelJugador: boolean): AlineacionEquipo {
  const titulares = POSICIONES_11.map((pos, i) => jugadorSintetico(`${id}-${i}`, pos, media));
  const equipo: Equipo = {
    id,
    nombre: id,
    nombreCorto: id,
    estadio: 'Centenario',
    colores: { primario: '#000000', secundario: '#ffffff' },
    jugadores: titulares.map((j) => j.id),
    presupuesto: 0,
    reputacion: 50,
    hinchada: 70,
    categoriaActual: 'primera-nacional-2026',
    esControladoPorJugador: esDelJugador,
  };
  return { equipo, titulares };
}

/** Goles del local sumados en N partidos con el mismo humor de tribuna. */
function golesLocalEn(partidos: number, flags: Record<string, ValorFlag>): number {
  const local = crearAlineacion('quilmes', 70, true);
  const visitante = crearAlineacion('rival', 70, false);
  let total = 0;
  for (let i = 0; i < partidos; i++) {
    total += simularPartido({
      id: `p-${i}`,
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local,
      visitante,
      rng: crearRng(`hinchada-${i}`),
      flags,
    }).golesLocal;
  }
  return total;
}

describe('la tribuna se siente en la cancha', () => {
  it('con la gente enamorada el Centenario rinde más que con la gente caliente', () => {
    const conFiesta = golesLocalEn(400, { relacionHinchada: 100 });
    const conSilbidos = golesLocalEn(400, { relacionHinchada: 0 });
    expect(conFiesta).toBeGreaterThan(conSilbidos);
  });

  it('en el neutral (50) el resultado es idéntico a no tener la flag (saves viejos)', () => {
    expect(golesLocalEn(60, { relacionHinchada: 50 })).toBe(golesLocalEn(60, {}));
  });

  it('el humor del club del jugador NO cambia los partidos de los rivales entre sí', () => {
    const entreRivales = (flags: Record<string, ValorFlag>): number => {
      const local = crearAlineacion('rival-a', 70, false);
      const visitante = crearAlineacion('rival-b', 70, false);
      return simularPartido({
        id: 'p-neutral',
        competicionId: 'primera-nacional-2026',
        fecha: 1,
        local,
        visitante,
        rng: crearRng('neutral'),
        flags,
      }).golesLocal;
    };
    expect(entreRivales({ relacionHinchada: 100 })).toBe(entreRivales({ relacionHinchada: 0 }));
  });
});

describe('la tribuna se siente en la taquilla', () => {
  it('la asistencia sigue al humor y el neutral deja el 70 % de siempre', () => {
    expect(asistenciaPorHumor(50)).toBe(70);
    expect(asistenciaPorHumor(100)).toBe(90);
    expect(asistenciaPorHumor(0)).toBe(50);
  });

  it('una hinchada enamorada recauda más que una hinchada caliente', () => {
    const club: Equipo = crearAlineacion('quilmes', 70, true).equipo;
    const llena = calcularIngresosJornada(club, true, asistenciaPorHumor(90));
    const vacia = calcularIngresosJornada(club, true, asistenciaPorHumor(10));
    expect(llena).toBeGreaterThan(vacia);
  });

  it('aplicarBalanceJornada cobra la taquilla según el humor de la tribuna', () => {
    const jugadores: Record<string, Jugador> = {};
    const club: Equipo = {
      ...crearAlineacion('quilmes', 70, true).equipo,
      jugadores: [],
      presupuesto: 0,
    };
    const base: SaveGame = {
      version: '0.2.5',
      seed: 'taquilla',
      fechaCreacion: '2026-01-01T00:00:00.000Z',
      temporadaActual: 2026,
      jornadaActual: 2,
      equipos: { quilmes: club },
      jugadores,
      competiciones: {},
      partidos: {
        p1: {
          id: 'p1',
          competicionId: 'liga',
          fecha: 2,
          localId: 'quilmes',
          visitanteId: 'rival',
          jugado: true,
          golesLocal: 1,
          golesVisitante: 0,
          eventos: [],
        },
      },
      clubJugador: 'quilmes',
      flags: {},
      bandejaEntrada: [],
      palmares: [],
    };

    const conFiesta = aplicarBalanceJornada(
      { ...base, flags: { relacionHinchada: 95 } },
      2,
    ).equipos.quilmes.presupuesto;
    const conSilbidos = aplicarBalanceJornada(
      { ...base, flags: { relacionHinchada: 5 } },
      2,
    ).equipos.quilmes.presupuesto;

    expect(conFiesta).toBeGreaterThan(conSilbidos);
    // El save sin la flag recauda exactamente lo de siempre (neutral = 70 %).
    expect(aplicarBalanceJornada(base, 2).equipos.quilmes.presupuesto).toBe(
      aplicarBalanceJornada({ ...base, flags: { relacionHinchada: 50 } }, 2).equipos.quilmes
        .presupuesto,
    );
  });
});

describe('relacionHinchada — lectura', () => {
  it('un save sin la flag arranca neutral', () => {
    const save = { flags: {} } as unknown as SaveGame;
    expect(relacionHinchada(save)).toBe(50);
  });
});

describe('la tribuna mira los resultados, no las conferencias', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  function resolverDecisionesPendientes(): void {
    for (let guard = 0; guard < 50; guard++) {
      const save = useGameStore.getState().save!;
      const pendiente = save.bandejaEntrada.find(
        (m) => !m.resuelto && (m.opciones.length > 0 || m.oferta),
      );
      if (!pendiente) return;
      const store = useGameStore.getState();
      if (pendiente.oferta) store.resolverOfertaExterior(pendiente.id, false);
      else store.elegirOpcionMensaje(pendiente.id, 0);
    }
  }

  it('ganar la levanta y perder la calienta', () => {
    useGameStore.getState().nuevaPartida('test-humor-tribuna');
    resolverDecisionesPendientes();
    const antes = relacionHinchada(useGameStore.getState().save!);

    useGameStore.getState().avanzarJornada();
    const save = useGameStore.getState().save!;
    const quilmesId = save.clubJugador;
    const partido = Object.values(save.partidos).find(
      (p) => p.fecha === save.jornadaActual && (p.localId === quilmesId || p.visitanteId === quilmesId),
    )!;
    const esLocal = partido.localId === quilmesId;
    const gf = esLocal ? partido.golesLocal : partido.golesVisitante;
    const gc = esLocal ? partido.golesVisitante : partido.golesLocal;
    const despues = relacionHinchada(save);

    if (gf > gc) expect(despues).toBeGreaterThan(antes);
    else if (gf < gc) expect(despues).toBeLessThan(antes);
    else expect(despues).toBe(antes);
  });

  it('con la gente en contra el vestuario se desgasta fecha a fecha', () => {
    useGameStore.getState().nuevaPartida('test-humor-vestuario');
    resolverDecisionesPendientes();

    // Mismo escenario, distinto humor de tribuna: se compara la moral resultante.
    const moralTras = (humor: number): number => {
      const base = useGameStore.getState().save!;
      const conHumor: SaveGame = { ...base, flags: { ...base.flags, relacionHinchada: humor } };
      useGameStore.setState({ save: conHumor });
      useGameStore.getState().avanzarJornada();
      const save = useGameStore.getState().save!;
      const plantel = save.equipos[save.clubJugador].jugadores.map((id) => save.jugadores[id]!);
      const moral = plantel.reduce((s, j) => s + j.moral, 0) / plantel.length;
      useGameStore.setState({ save: base });
      return moral;
    };

    expect(moralTras(10)).toBeLessThan(moralTras(95));
  });
});
