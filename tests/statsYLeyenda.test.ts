// Tests de los contadores de estadísticas (asistente y arquero persistidos en
// el Partido) y del tratamiento de leyendas (Messi en la MLS): media 91, sin
// declive hasta los 45 y aura de equipo en el motor de partido.

import { describe, expect, it } from 'vitest';
import type { Equipo, Jugador, Partido, Posicion, SaveGame, TacticaJugador } from '../src/domain/types';
import { crearRng } from '../src/engine/rng';
import { calcularFuerzas, simularPartido, type AlineacionEquipo } from '../src/engine/matchEngine';
import { calcularEstadisticasTorneo } from '../src/engine/statsEngine';
import { progresarJugador } from '../src/engine/progressionEngine';
import { calcularMedia } from '../src/data/proceduralGen';
import { cargarMundoInicial } from '../src/data/loader';

const TACTICA: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

function jugadorSintetico(id: string, posicion: Posicion, media: number, dorsal: number): Jugador {
  const atributos =
    posicion === 'ARQ'
      ? { ataque: 1, defensa: media, pase: media, fisico: media, arquero: media }
      : { ataque: media, defensa: media, pase: media, fisico: media, arquero: 1 };
  return {
    id,
    nombre: id,
    posicion,
    edad: 25,
    dorsal,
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

const POSICIONES_11: Posicion[] = [
  'ARQ',
  'DEF', 'DEF', 'DEF', 'DEF',
  'MED', 'MED', 'MED', 'MED',
  'DEL', 'DEL',
];

function crearAlineacion(idEquipo: string, media: number): AlineacionEquipo {
  const titulares = POSICIONES_11.map((pos, i) =>
    jugadorSintetico(`${idEquipo}-${i}`, pos, media, i + 1),
  );
  const equipo: Equipo = {
    id: idEquipo,
    nombre: idEquipo,
    nombreCorto: idEquipo,
    estadio: 'Estadio',
    colores: { primario: '#000', secundario: '#fff' },
    jugadores: titulares.map((j) => j.id),
    presupuesto: 0,
    reputacion: 50,
    hinchada: 50,
    categoriaActual: 'liga-test',
    esControladoPorJugador: false,
  };
  return { equipo, titulares };
}

/** Save mínimo con dos equipos sintéticos y sus jugadores, sin partidos. */
function saveMinimo(
  alineaciones: AlineacionEquipo[],
  extraJugadores: Jugador[] = [],
): SaveGame {
  const equipos: Record<string, Equipo> = {};
  const jugadores: Record<string, Jugador> = {};
  for (const a of alineaciones) {
    equipos[a.equipo.id] = a.equipo;
    for (const j of a.titulares) jugadores[j.id] = j;
  }
  for (const j of extraJugadores) jugadores[j.id] = j;
  return {
    version: '0.1.5',
    seed: 'stats-test',
    fechaCreacion: '2026-07-16T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 1,
    equipos,
    jugadores,
    competiciones: {},
    partidos: {},
    clubJugador: 'local',
    tacticaJugador: { ...TACTICA },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
    cantera: {},
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

// ── Persistencia de asistente y arquero en el Partido ─────────────────────────

describe('simularPartido persiste asistente y arquero', () => {
  it('setea arqueroLocalId/arqueroVisitanteId con el ARQ titular de cada lado', () => {
    const local = crearAlineacion('local', 70);
    const visitante = crearAlineacion('visita', 70);
    const partido = simularPartido({
      id: 'p1', competicionId: 'liga-test', fecha: 1, local, visitante,
      rng: crearRng('arqueros'),
    });
    expect(partido.arqueroLocalId).toBe('local-0');
    expect(partido.arqueroVisitanteId).toBe('visita-0');
  });

  it('cada asistencia es de un compañero en cancha del equipo que anotó (nunca el goleador)', () => {
    const local = crearAlineacion('local', 80);
    const visitante = crearAlineacion('visita', 60);
    const idsLocal = new Set(local.titulares.map((j) => j.id));
    const idsVisitante = new Set(visitante.titulares.map((j) => j.id));

    let goles = 0;
    for (let i = 0; i < 30; i++) {
      const partido = simularPartido({
        id: `p${i}`, competicionId: 'liga-test', fecha: 1, local, visitante,
        rng: crearRng(`asist-${i}`),
      });
      for (const ev of partido.eventos) {
        if (ev.tipo !== 'gol') continue;
        goles++;
        if (ev.asistenteId === undefined) continue;
        expect(ev.asistenteId).not.toBe(ev.jugadorId);
        const poolGoleador = idsLocal.has(ev.jugadorId) ? idsLocal : idsVisitante;
        expect(poolGoleador.has(ev.asistenteId)).toBe(true);
      }
    }
    expect(goles).toBeGreaterThan(0);
  });
});

// ── Contadores de torneo (statsEngine) ────────────────────────────────────────

describe('calcularEstadisticasTorneo', () => {
  it('acredita la valla invicta al arquero persistido, no al primero del plantel', () => {
    const local = crearAlineacion('local', 70);
    const visitante = crearAlineacion('visita', 70);
    // El plantel del local lista PRIMERO a un arquero suplente que nunca jugó
    // (el bug reportado: se llevaba todas las vallas del titular).
    const suplente = jugadorSintetico('local-suplente-arq', 'ARQ', 60, 25);
    const save = saveMinimo([local, visitante], [suplente]);
    save.equipos.local = {
      ...save.equipos.local,
      jugadores: [suplente.id, ...local.titulares.map((j) => j.id)],
    };

    save.partidos.p1 = {
      id: 'p1', competicionId: 'liga-test', fecha: 1,
      localId: 'local', visitanteId: 'visita', jugado: true,
      golesLocal: 1, golesVisitante: 0, eventos: [],
      arqueroLocalId: 'local-0', arqueroVisitanteId: 'visita-0',
    };

    const stats = calcularEstadisticasTorneo(save, 'liga-test');
    const vallaTitular = stats.vallas.find((v) => v.jugadorId === 'local-0');
    expect(vallaTitular?.vallasInvictas).toBe(1);
    expect(vallaTitular?.pj).toBe(1);
    expect(stats.vallas.find((v) => v.jugadorId === suplente.id)).toBeUndefined();
  });

  it('sin arquero persistido (save viejo) cae al MEJOR arquero del plantel', () => {
    const local = crearAlineacion('local', 70);
    const visitante = crearAlineacion('visita', 70);
    const suplente = jugadorSintetico('local-suplente-arq', 'ARQ', 60, 25);
    const save = saveMinimo([local, visitante], [suplente]);
    // Suplente flojo primero en el array: el fallback debe ignorar el orden.
    save.equipos.local = {
      ...save.equipos.local,
      jugadores: [suplente.id, ...local.titulares.map((j) => j.id)],
    };

    save.partidos.p1 = {
      id: 'p1', competicionId: 'liga-test', fecha: 1,
      localId: 'local', visitanteId: 'visita', jugado: true,
      golesLocal: 2, golesVisitante: 0, eventos: [],
    };

    const stats = calcularEstadisticasTorneo(save, 'liga-test');
    expect(stats.vallas.find((v) => v.jugadorId === 'local-0')?.vallasInvictas).toBe(1);
    expect(stats.vallas.find((v) => v.jugadorId === suplente.id)).toBeUndefined();
  });

  it('cuenta las asistencias desde el asistenteId del evento', () => {
    const local = crearAlineacion('local', 70);
    const visitante = crearAlineacion('visita', 70);
    const save = saveMinimo([local, visitante]);

    save.partidos.p1 = {
      id: 'p1', competicionId: 'liga-test', fecha: 1,
      localId: 'local', visitanteId: 'visita', jugado: true,
      golesLocal: 2, golesVisitante: 0,
      eventos: [
        { minuto: 10, tipo: 'gol', equipoId: 'local', jugadorId: 'local-9', relato: 'gol', asistenteId: 'local-5' },
        // Gol sin asistencia (jugada individual): no debe inventarse una.
        { minuto: 70, tipo: 'gol', equipoId: 'local', jugadorId: 'local-10', relato: 'gol' },
      ],
      arqueroLocalId: 'local-0', arqueroVisitanteId: 'visita-0',
    };

    const stats = calcularEstadisticasTorneo(save, 'liga-test');
    expect(stats.goleadores.find((g) => g.jugadorId === 'local-9')?.goles).toBe(1);
    expect(stats.asistidores.find((a) => a.jugadorId === 'local-5')?.asistencias).toBe(1);
    expect(stats.asistidores).toHaveLength(1);
  });
});

// ── Leyenda: Messi en la MLS ──────────────────────────────────────────────────

describe('Messi (leyenda de la MLS)', () => {
  const mundo = cargarMundoInicial();
  const interMiami = mundo.equipos['mls-inter-miami-cf'];
  const messi = Object.values(mundo.jugadores).find((j) => j.nombre === 'Lionel Messi');

  it('está en el Inter Miami de la MLS con media 91 y marcado como leyenda', () => {
    expect(interMiami).toBeDefined();
    expect(interMiami.liga).toBe('mls');
    expect(interMiami.region).toBe('norteamerica');
    expect(messi).toBeDefined();
    expect(interMiami.jugadores).toContain(messi!.id);
    expect(messi!.leyenda).toBe(true);
    expect(calcularMedia(messi!.posicion, messi!.atributos)).toBe(91);
  });

  it('no declina con la progresión de temporada hasta los 45', () => {
    for (const edad of [38, 40, 44]) {
      const j: Jugador = { ...messi!, edad };
      const progresado = progresarJugador(j, crearRng(`leyenda-${edad}`));
      expect(calcularMedia(progresado.posicion, progresado.atributos)).toBe(91);
    }
    // A los 45 ya declina como cualquier veterano.
    const a45 = progresarJugador({ ...messi!, edad: 45 }, crearRng('leyenda-45'));
    expect(calcularMedia(a45.posicion, a45.atributos)).toBeLessThan(91);
  });

  it('su aura potencia las fuerzas de todo el equipo en cancha', () => {
    const base = crearAlineacion('equipo', 70);
    const sinAura = calcularFuerzas(base.titulares);
    const conLeyenda = base.titulares.map((j, i) => (i === 9 ? { ...j, leyenda: true } : j));
    const conAura = calcularFuerzas(conLeyenda);
    expect(conAura.ataque).toBeGreaterThan(sinAura.ataque);
    expect(conAura.defensa).toBeGreaterThan(sinAura.defensa);
  });
});
