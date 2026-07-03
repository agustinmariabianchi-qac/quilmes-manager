// Tests del motor de copas internacionales (Libertadores / Sudamericana /
// Intercontinental) — clasificación, sorteo, fixture de grupos y máquina de fases.

import { describe, expect, it } from 'vitest';
import {
  clasificacionCopas,
  calcularTablaGrupo,
  generarFixtureGrupo,
  sortearRivalesGrupo,
  poolRivales,
  elegirCampeonRegion,
  iniciarFaseGrupos,
  procesarFaseCopa,
  FECHA_GRUPO_INICIO,
  FECHA_GRUPO_FIN,
  FECHA_POR_FASE,
} from '../src/engine/copaEngine';
import { crearSaveInicial } from '../src/state/gameStore';
import { crearRng } from '../src/engine/rng';
import type { CopaInternacionalState, Partido, SaveGame } from '../src/domain/types';

// ── Clasificación (regla argentina) ───────────────────────────────────────────

describe('clasificacionCopas', () => {
  const tabla = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n'];

  it('Libertadores: campeones Apertura/Clausura + mejores de tabla anual hasta 6', () => {
    const r = clasificacionCopas('x', 'y', tabla);
    expect(r.libertadores).toEqual(['x', 'y', 'a', 'b', 'c', 'd']);
    expect(r.sudamericana).toEqual(['e', 'f', 'g', 'h', 'i', 'j']);
  });

  it('sin duplicados cuando un campeón también lidera la tabla', () => {
    const r = clasificacionCopas('a', 'a', tabla);
    expect(r.libertadores).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(new Set(r.libertadores).size).toBe(6);
    expect(r.sudamericana).toEqual(['g', 'h', 'i', 'j', 'k', 'l']);
  });

  it('la Sudamericana nunca incluye clasificados a la Libertadores', () => {
    const r = clasificacionCopas('c', 'f', tabla);
    for (const id of r.sudamericana) expect(r.libertadores).not.toContain(id);
  });
});

// ── Fixture y tabla del grupo ─────────────────────────────────────────────────

describe('fase de grupos', () => {
  const grupo = ['quilmes', 'r1', 'r2', 'r3'];

  it('genera 12 partidos en 6 fechas y todos juegan todas las fechas', () => {
    const fixture = generarFixtureGrupo(grupo, 'copa-libertadores-2028');
    expect(fixture).toHaveLength(12);
    for (let f = FECHA_GRUPO_INICIO; f <= FECHA_GRUPO_FIN; f++) {
      const deFecha = fixture.filter((p) => p.fecha === f);
      expect(deFecha).toHaveLength(2);
      const equipos = deFecha.flatMap((p) => [p.localId, p.visitanteId]).sort();
      expect(equipos).toEqual([...grupo].sort());
    }
    // Ida y vuelta: cada par se enfrenta exactamente 2 veces con localía invertida
    for (const a of grupo) {
      for (const b of grupo) {
        if (a >= b) continue;
        const cruces = fixture.filter(
          (p) => (p.localId === a && p.visitanteId === b) || (p.localId === b && p.visitanteId === a),
        );
        expect(cruces).toHaveLength(2);
        expect(cruces[0].localId).not.toBe(cruces[1].localId);
      }
    }
  });

  it('la tabla del grupo ordena por puntos, dg y gf', () => {
    const partidos: Partido[] = [
      { id: '1', competicionId: 'c', fecha: 3001, localId: 'quilmes', visitanteId: 'r1', jugado: true, golesLocal: 2, golesVisitante: 0, eventos: [], subTorneo: 'copa-grupo' },
      { id: '2', competicionId: 'c', fecha: 3001, localId: 'r2', visitanteId: 'r3', jugado: true, golesLocal: 1, golesVisitante: 1, eventos: [], subTorneo: 'copa-grupo' },
    ];
    const tabla = calcularTablaGrupo(grupo, partidos);
    expect(tabla[0].equipoId).toBe('quilmes');
    expect(tabla[0].puntos).toBe(3);
    expect(tabla[1].puntos).toBe(1);
    expect(tabla[3].equipoId).toBe('r1');
  });
});

// ── Pools y sorteo sobre el mundo real del juego ─────────────────────────────

describe('pools del exterior', () => {
  const save = crearSaveInicial('copa-test');

  it('la Libertadores toma clubes sudamericanos (slugs libertadores + brasil)', () => {
    const pool = poolRivales(save, 'libertadores');
    expect(pool.length).toBeGreaterThanOrEqual(17); // alcanza para grupo + eliminatorias
    for (const eq of pool) {
      expect(['libertadores', 'libertadores-brasil']).toContain(eq.liga);
    }
  });

  it('la Sudamericana usa su propio pool', () => {
    const pool = poolRivales(save, 'sudamericana');
    expect(pool.length).toBeGreaterThanOrEqual(17);
    for (const eq of pool) expect(eq.liga).toBe('sudamericana');
  });

  it('sortea 3 rivales distintos, sin Quilmes', () => {
    const rivales = sortearRivalesGrupo(save, 'libertadores', crearRng('sorteo'));
    expect(rivales).toHaveLength(3);
    expect(new Set(rivales).size).toBe(3);
    expect(rivales).not.toContain('quilmes');
  });

  it('elige campeones continentales de Europa y Asia', () => {
    const europa = elegirCampeonRegion(save, 'europa', crearRng('eu'));
    const asia = elegirCampeonRegion(save, 'asia', crearRng('as'));
    expect(europa?.region).toBe('europa');
    expect(asia?.region).toBe('asia');
  });
});

// ── Máquina de fases ─────────────────────────────────────────────────────────

function saveConCopa(fase: CopaInternacionalState['fase']): SaveGame {
  const base = crearSaveInicial('copa-fases');
  const copa: CopaInternacionalState = {
    tipo: 'libertadores',
    temporada: base.temporadaActual,
    competicionId: `copa-libertadores-${base.temporadaActual}`,
    fase: 'pendiente',
    grupo: [],
    rivalesUsados: [],
  };
  let save: SaveGame = { ...base, copaInternacional: copa };
  save = iniciarFaseGrupos(save, crearRng('grupos'));
  if (fase === 'grupos') return save;
  throw new Error('solo grupos en este helper');
}

/** Marca como jugados todos los partidos de grupo con el resultado indicado para Quilmes. */
function jugarGrupoCompleto(save: SaveGame, golesQuilmes: number, golesRival: number): SaveGame {
  const copa = save.copaInternacional!;
  const partidos = { ...save.partidos };
  for (const p of Object.values(partidos)) {
    if (p.competicionId !== copa.competicionId) continue;
    const esQuilmes = p.localId === 'quilmes' || p.visitanteId === 'quilmes';
    const quilmesLocal = p.localId === 'quilmes';
    partidos[p.id] = {
      ...p,
      jugado: true,
      golesLocal: esQuilmes ? (quilmesLocal ? golesQuilmes : golesRival) : 1,
      golesVisitante: esQuilmes ? (quilmesLocal ? golesRival : golesQuilmes) : 0,
    };
  }
  return { ...save, partidos, jornadaActual: FECHA_GRUPO_FIN };
}

describe('procesarFaseCopa', () => {
  it('inicia la fase de grupos: fixture, premio y jornada en 3000', () => {
    const save = saveConCopa('grupos');
    const copa = save.copaInternacional!;
    expect(copa.fase).toBe('grupos');
    expect(copa.grupo).toHaveLength(4);
    expect(copa.grupo[0]).toBe('quilmes');
    expect(save.jornadaActual).toBe(FECHA_GRUPO_INICIO - 1);
    const partidos = Object.values(save.partidos).filter(
      (p) => p.competicionId === copa.competicionId,
    );
    expect(partidos).toHaveLength(12);
    // Premio de participación acreditado
    const base = crearSaveInicial('copa-fases');
    expect(save.equipos.quilmes.presupuesto).toBe(base.equipos.quilmes.presupuesto + 1_000_000);
  });

  it('grupo ganado → avanza a octavos con rival nuevo y partido en 3007', () => {
    let save = saveConCopa('grupos');
    save = jugarGrupoCompleto(save, 3, 0);
    save = procesarFaseCopa(save, crearRng('fase'));
    const copa = save.copaInternacional!;
    expect(copa.fase).toBe('octavos');
    expect(copa.rivalesUsados).toHaveLength(1);
    expect(copa.grupo).not.toContain(copa.rivalesUsados[0]);
    const octavos = Object.values(save.partidos).find((p) => p.fecha === FECHA_POR_FASE.octavos);
    expect(octavos).toBeDefined();
    expect(octavos!.localId).toBe('quilmes');
  });

  it('grupo perdido → copa terminada, eliminado en grupos', () => {
    let save = saveConCopa('grupos');
    save = jugarGrupoCompleto(save, 0, 3);
    save = procesarFaseCopa(save, crearRng('fase'));
    const copa = save.copaInternacional!;
    expect(copa.fase).toBe('terminada');
    expect(copa.eliminadoEn).toBe('grupos');
    expect(copa.campeonCopa).toBeUndefined();
  });

  it('camino completo: octavos→cuartos→semi→final→intercontinental→campeón del mundo', () => {
    let save = saveConCopa('grupos');
    save = jugarGrupoCompleto(save, 3, 0);
    save = procesarFaseCopa(save, crearRng('fase'));

    const fases: { fecha: number; siguiente: string }[] = [
      { fecha: FECHA_POR_FASE.octavos!, siguiente: 'cuartos' },
      { fecha: FECHA_POR_FASE.cuartos!, siguiente: 'semifinal' },
      { fecha: FECHA_POR_FASE.semifinal!, siguiente: 'final' },
      { fecha: FECHA_POR_FASE.final!, siguiente: 'inter-semifinal' },
      { fecha: FECHA_POR_FASE['inter-semifinal']!, siguiente: 'inter-final' },
      { fecha: FECHA_POR_FASE['inter-final']!, siguiente: 'terminada' },
    ];

    for (const { fecha, siguiente } of fases) {
      const copa = save.copaInternacional!;
      const partido = Object.values(save.partidos).find(
        (p) => p.competicionId === copa.competicionId && p.fecha === fecha,
      );
      expect(partido, `partido de fecha ${fecha}`).toBeDefined();
      const quilmesLocal = partido!.localId === 'quilmes';
      save = {
        ...save,
        jornadaActual: fecha,
        partidos: {
          ...save.partidos,
          [partido!.id]: {
            ...partido!,
            jugado: true,
            golesLocal: quilmesLocal ? 2 : 1,
            golesVisitante: quilmesLocal ? 1 : 2,
          },
        },
      };
      save = procesarFaseCopa(save, crearRng(`fase-${fecha}`));
      expect(save.copaInternacional!.fase).toBe(siguiente);
    }

    const copa = save.copaInternacional!;
    expect(copa.campeonCopa).toBe(true);
    expect(copa.campeonMundo).toBe(true);
    // Palmarés e historia registrados
    expect(save.palmares.some((p) => p.logro.includes('Copa Libertadores'))).toBe(true);
    expect(save.palmares.some((p) => p.logro.includes('Campeón del Mundo'))).toBe(true);
    const copasHist = save.campeonesHistoricos.filter((c) => c.tipo === 'copa');
    expect(copasHist.map((c) => c.competicionNombre).sort()).toEqual([
      'Copa Intercontinental',
      'Copa Libertadores',
    ]);
    // Rivales intercontinentales de las regiones correctas
    const interSemi = Object.values(save.partidos).find(
      (p) => p.fecha === FECHA_POR_FASE['inter-semifinal'],
    )!;
    const interFinal = Object.values(save.partidos).find(
      (p) => p.fecha === FECHA_POR_FASE['inter-final'],
    )!;
    const rivalAsia = interSemi.localId === 'quilmes' ? interSemi.visitanteId : interSemi.localId;
    const rivalEuropa = interFinal.localId === 'quilmes' ? interFinal.visitanteId : interFinal.localId;
    expect(save.equipos[rivalAsia].region).toBe('asia');
    expect(save.equipos[rivalEuropa].region).toBe('europa');
  });

  it('empate en eliminatoria se define por penales', () => {
    let save = saveConCopa('grupos');
    save = jugarGrupoCompleto(save, 3, 0);
    save = procesarFaseCopa(save, crearRng('fase'));
    const copa = save.copaInternacional!;
    const partido = Object.values(save.partidos).find(
      (p) => p.competicionId === copa.competicionId && p.fecha === FECHA_POR_FASE.octavos,
    )!;
    save = {
      ...save,
      jornadaActual: FECHA_POR_FASE.octavos!,
      partidos: {
        ...save.partidos,
        [partido.id]: { ...partido, jugado: true, golesLocal: 1, golesVisitante: 1 },
      },
    };
    save = procesarFaseCopa(save, crearRng('penales'));
    const jugado = save.partidos[partido.id];
    expect(jugado.penalesLocal).toBeDefined();
    expect(jugado.penalesVisitante).toBeDefined();
    expect(jugado.penalesLocal).not.toBe(jugado.penalesVisitante);
    // La copa avanzó o terminó según el ganador de los penales
    expect(['cuartos', 'terminada']).toContain(save.copaInternacional!.fase);
  });

  it('derrota en la final: subcampeón, sin intercontinental', () => {
    let save = saveConCopa('grupos');
    save = jugarGrupoCompleto(save, 3, 0);
    save = procesarFaseCopa(save, crearRng('fase'));
    for (const fecha of [FECHA_POR_FASE.octavos!, FECHA_POR_FASE.cuartos!, FECHA_POR_FASE.semifinal!]) {
      const copa = save.copaInternacional!;
      const partido = Object.values(save.partidos).find(
        (p) => p.competicionId === copa.competicionId && p.fecha === fecha,
      )!;
      const quilmesLocal = partido.localId === 'quilmes';
      save = {
        ...save,
        jornadaActual: fecha,
        partidos: {
          ...save.partidos,
          [partido.id]: {
            ...partido, jugado: true,
            golesLocal: quilmesLocal ? 2 : 0,
            golesVisitante: quilmesLocal ? 0 : 2,
          },
        },
      };
      save = procesarFaseCopa(save, crearRng(`w${fecha}`));
    }
    // Perder la final
    const copa = save.copaInternacional!;
    const final = Object.values(save.partidos).find(
      (p) => p.competicionId === copa.competicionId && p.fecha === FECHA_POR_FASE.final,
    )!;
    const quilmesLocal = final.localId === 'quilmes';
    save = {
      ...save,
      jornadaActual: FECHA_POR_FASE.final!,
      partidos: {
        ...save.partidos,
        [final.id]: {
          ...final, jugado: true,
          golesLocal: quilmesLocal ? 0 : 3,
          golesVisitante: quilmesLocal ? 3 : 0,
        },
      },
    };
    save = procesarFaseCopa(save, crearRng('final-perdida'));
    expect(save.copaInternacional!.fase).toBe('terminada');
    expect(save.copaInternacional!.eliminadoEn).toBe('final');
    expect(save.copaInternacional!.campeonCopa).toBeUndefined();
    expect(save.palmares.some((p) => p.logro.includes('Copa Libertadores'))).toBe(false);
  });
});
