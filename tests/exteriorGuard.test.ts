// Tests de regresión de la Sesión 2 (PLAN-EXTERIOR §2/§3): los equipos del
// exterior viven en save.equipos SOLO para consulta/mercado y JAMÁS entran en
// una competición argentina ni cruzan el rollover de temporada.

import { describe, expect, it } from 'vitest';
import type { Competicion, Partido, SaveGame, TacticaJugador } from '../src/domain/types';
import { esEquipoExterior } from '../src/domain/categorias';
import { cargarMundoInicial } from '../src/data/loader';
import { crearRng } from '../src/engine/rng';
import { generarFixture } from '../src/engine/tournamentEngine';
import { simularTemporada, resolverCierreTemporada, avanzarTemporada } from '../src/engine/seasonEngine';
import { procesarMercadoIA } from '../src/engine/aiTransferEngine';

const TACTICA: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

/** Construye un save inicial completo (sin depender de gameStore/localStorage). */
function crearSaveDePrueba(seed: string): SaveGame {
  const mundo = cargarMundoInicial();
  const partidos: Record<string, Partido> = {};
  for (const comp of Object.values(mundo.competiciones)) {
    const rngFixture = crearRng(`${seed}:fixture:${comp.id}`);
    for (const p of generarFixture(comp, rngFixture)) partidos[p.id] = p;
  }
  return {
    version: '0.1.0',
    seed,
    fechaCreacion: '2026-07-02T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: mundo.equipos,
    jugadores: mundo.jugadores,
    competiciones: mundo.competiciones,
    partidos,
    clubJugador: 'quilmes',
    tacticaJugador: { ...TACTICA },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
    cantera: {},
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

/** Todos los ids de equipos que participan en alguna competición (equipos + zonas). */
function idsEnCompeticiones(competiciones: Record<string, Competicion>): Set<string> {
  const ids = new Set<string>();
  for (const comp of Object.values(competiciones)) {
    for (const id of comp.equipos) ids.add(id);
    for (const zona of comp.zonaEquipos ?? []) for (const id of zona) ids.add(id);
  }
  return ids;
}

const idsExterior = (save: SaveGame): string[] =>
  Object.keys(save.equipos).filter((id) => esEquipoExterior(save.equipos[id].categoriaActual));

// ── 1. Carga inicial ──────────────────────────────────────────────────────────

describe('carga inicial del exterior', () => {
  it('carga 258 equipos del exterior con metadata de tier/region/liga', () => {
    // 246 del CSV FC26 (13 ligas, incl. MLS) + 12 brasileños curados (libertadores-brasil).
    const save = crearSaveDePrueba('carga');
    const exterior = idsExterior(save);
    expect(exterior).toHaveLength(258);
    for (const id of exterior) {
      const eq = save.equipos[id];
      expect(eq.tierExterior).toBeGreaterThanOrEqual(1);
      expect(eq.tierExterior).toBeLessThanOrEqual(4);
      expect(eq.region).toBeTruthy();
      expect(eq.liga).toBeTruthy();
      expect(eq.categoriaActual.startsWith('exterior-')).toBe(true);
    }
  });

  it('ningún equipo del exterior aparece en competicion.equipos ni en zonaEquipos', () => {
    const save = crearSaveDePrueba('carga2');
    const enComp = idsEnCompeticiones(save.competiciones);
    for (const id of idsExterior(save)) {
      expect(enComp.has(id)).toBe(false);
    }
  });

  it('los tiers aplican premium/presupuesto/reputación (spot-check T1 Real Madrid)', () => {
    const save = crearSaveDePrueba('carga3');
    const madrid = save.equipos['laliga-real-madrid'];
    expect(madrid).toBeDefined();
    expect(madrid.tierExterior).toBe(1);
    expect(madrid.reputacion).toBe(95);
    expect(madrid.presupuesto).toBe(200_000_000);
  });

  it('los contratos del exterior no vencen todos en la misma temporada', () => {
    const save = crearSaveDePrueba('carga4');
    const vencimientos = new Set<number>();
    for (const id of idsExterior(save)) {
      const eq = save.equipos[id];
      for (const jId of eq.jugadores) vencimientos.add(save.jugadores[jId].contrato.expiraTemporada);
    }
    // 2027 + hash%3 → {2027, 2028, 2029}
    expect([...vencimientos].sort()).toEqual([2027, 2028, 2029]);
  });
});

// ── 2. Rollover multi-temporada ────────────────────────────────────────────────

describe('rollover: 5 temporadas seguidas no descuajeringan nada', () => {
  it('mantiene el tamaño exacto de cada competición y aísla al exterior', () => {
    let save = crearSaveDePrueba('rollover');
    const rng = crearRng('rollover:sim');

    // Estado esperado invariante, capturado del mundo inicial.
    const tamaniosEsperados: Record<string, number> = {};
    for (const comp of Object.values(save.competiciones)) {
      tamaniosEsperados[comp.nombre] = comp.equipos.length;
    }
    const exteriorInicial = new Set(idsExterior(save));
    const noExteriorInicial = new Set(
      Object.keys(save.equipos).filter((id) => !exteriorInicial.has(id)),
    );
    expect(tamaniosEsperados['Liga Profesional']).toBe(30);
    expect(tamaniosEsperados['Primera Nacional']).toBe(36);

    for (let t = 0; t < 5; t++) {
      // a. Simular todos los partidos de todas las competiciones (seed fija).
      const nuevosPartidos = { ...save.partidos };
      for (const comp of Object.values(save.competiciones)) {
        const fixture = Object.values(save.partidos).filter((p) => p.competicionId === comp.id);
        for (const p of simularTemporada(comp, fixture, save.equipos, save.jugadores, rng)) {
          nuevosPartidos[p.id] = p;
        }
      }
      save = { ...save, partidos: nuevosPartidos };

      // b. Cierre + avance de temporada.
      save = avanzarTemporada(resolverCierreTemporada(save, rng).save, rng);

      // c. Invariantes por temporada.
      for (const comp of Object.values(save.competiciones)) {
        expect(comp.equipos.length).toBe(tamaniosEsperados[comp.nombre]);
        if (comp.zonaEquipos) {
          expect(comp.zonaEquipos.flat().length).toBe(tamaniosEsperados[comp.nombre]);
        }
      }

      // Ningún equipo del exterior entró a una competición.
      const enComp = idsEnCompeticiones(save.competiciones);
      for (const id of exteriorInicial) expect(enComp.has(id)).toBe(false);

      // El conjunto exterior es EXACTAMENTE el mismo: nadie entró ni salió.
      const exteriorActual = new Set(idsExterior(save));
      expect(exteriorActual).toEqual(exteriorInicial);

      // Ningún equipo argentino pasó a "exterior-".
      for (const id of noExteriorInicial) {
        expect(esEquipoExterior(save.equipos[id]?.categoriaActual)).toBe(false);
      }
    }
  });
});

// ── 3. Mercado IA ──────────────────────────────────────────────────────────────

describe('procesarMercadoIA no compra ni vende jugadores del exterior', () => {
  it('deja intactos plantel y presupuesto de cada equipo del exterior', () => {
    const save = crearSaveDePrueba('mercado');
    const rng = crearRng('mercado:sim');

    // El mercado IA solo actúa en ventana; forzamos jornada 0 (apertura).
    const enVentana = { ...save, jornadaActual: 0 };
    const antesPlantel: Record<string, string[]> = {};
    const antesPresupuesto: Record<string, number> = {};
    const jugadorAEquipoAntes = new Map<string, string>();
    for (const id of idsExterior(enVentana)) {
      antesPlantel[id] = [...enVentana.equipos[id].jugadores];
      antesPresupuesto[id] = enVentana.equipos[id].presupuesto;
      for (const jId of enVentana.equipos[id].jugadores) jugadorAEquipoAntes.set(jId, id);
    }

    const despues = procesarMercadoIA(enVentana, rng);

    // Ningún equipo exterior cambió su plantel ni su plata.
    for (const id of Object.keys(antesPlantel)) {
      expect(despues.equipos[id].jugadores).toEqual(antesPlantel[id]);
      expect(despues.equipos[id].presupuesto).toBe(antesPresupuesto[id]);
    }

    // Ningún jugador del exterior terminó en un equipo NO-exterior.
    for (const [jId, eqOrigen] of jugadorAEquipoAntes) {
      for (const [eqId, eq] of Object.entries(despues.equipos)) {
        if (eq.jugadores.includes(jId)) {
          expect(eqId).toBe(eqOrigen);
          expect(esEquipoExterior(eq.categoriaActual)).toBe(true);
        }
      }
    }
  });
});

// ── 4. Tamaño del save (riesgo R5) ─────────────────────────────────────────────

describe('tamaño del save inicial', () => {
  it('serializa por debajo de 4 MB', () => {
    const save = crearSaveDePrueba('tamanio');
    const bytes = Buffer.byteLength(JSON.stringify(save), 'utf8');
    const mb = bytes / (1024 * 1024);
    // Visible en la salida del test para el reporte del plan.
    console.log(`Tamaño del save inicial: ${(bytes / 1024).toFixed(1)} KB (${mb.toFixed(3)} MB)`);
    expect(bytes).toBeLessThan(4 * 1024 * 1024);
  });
});
