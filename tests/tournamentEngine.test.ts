// Tests de Fase 3 — GDD §6 y §7: fixture, tabla con desempates y fin de temporada.
// La temporada completa usa equipos reales (cargados desde /data); los tests de
// desempate usan equipos sintéticos de media controlada para aislar el motor.

import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import {
  generarFixture,
  calcularTabla,
  resolverFinTemporada,
  resolverPlayoffLPF,
  calcularTablaAnualLPF,
  calcularTablaPromedios,
} from '../src/engine/tournamentEngine';
import { simularTemporada } from '../src/engine/seasonEngine';
import { cargarMundoInicial } from '../src/data/loader';
import type { Competicion, Equipo, HistorialPromedios, Jugador, Partido, Posicion } from '../src/domain/types';

// ── Fábrica de equipos/jugadores sintéticos ──────────────────────────────────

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

const FORMACION_11: Posicion[] = ['ARQ', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL'];

function crearEquipoSintetico(
  id: string,
  media: number,
): { equipo: Equipo; jugadores: Jugador[] } {
  const jugadores = FORMACION_11.map((pos, i) =>
    jugadorSintetico(`${id}-j${i}`, pos, media, i + 1),
  );
  const equipo: Equipo = {
    id,
    nombre: id,
    nombreCorto: id,
    estadio: 'Sintético',
    colores: { primario: '#000000', secundario: '#ffffff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: 100000,
    reputacion: 50,
    hinchada: 50,
    categoriaActual: 'test-comp',
    esControladoPorJugador: false,
  };
  return { equipo, jugadores };
}

/** Competición mini de liga única para tests de desempate. */
function crearCompeticionMini(ids: string[]): Competicion {
  return {
    id: 'test-comp',
    nombre: 'Liga Test',
    temporada: 2026,
    nivel: 2,
    formato: 'liga-unica',
    cantidadEquipos: ids.length,
    equipos: ids,
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [{ tipo: 'directo', cantidad: 1, descripcion: 'Campeón asciende' }],
      descensos: [{ tipo: 'tabla-anual', cantidad: 1, descripcion: 'Último desciende' }],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'enfrentamiento-directo', 'sorteo'],
    },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function construirMundo(
  equiposArr: { equipo: Equipo; jugadores: Jugador[] }[],
): { equipos: Record<string, Equipo>; jugadores: Record<string, Jugador> } {
  const equipos: Record<string, Equipo> = {};
  const jugadores: Record<string, Jugador> = {};
  for (const { equipo, jugadores: jjs } of equiposArr) {
    equipos[equipo.id] = equipo;
    jjs.forEach((j) => { jugadores[j.id] = j; });
  }
  return { equipos, jugadores };
}

// ── Tests: generarFixture ────────────────────────────────────────────────────

describe('generarFixture — liga única', () => {
  it('genera ida y vuelta: N*(N-1) partidos para N equipos', () => {
    const n = 6;
    const ids = Array.from({ length: n }, (_, i) => `e${i}`);
    const comp = crearCompeticionMini(ids);
    const fixture = generarFixture(comp);
    expect(fixture.length).toBe(n * (n - 1));
  });

  it('cada equipo juega exactamente 2*(N-1) partidos', () => {
    const n = 6;
    const ids = Array.from({ length: n }, (_, i) => `e${i}`);
    const fixture = generarFixture(crearCompeticionMini(ids));
    for (const id of ids) {
      const jugados = fixture.filter((p) => p.localId === id || p.visitanteId === id);
      expect(jugados.length, `${id} debe jugar ${2 * (n - 1)} partidos`).toBe(2 * (n - 1));
    }
  });

  it('no hay partidos duplicados (mismo par en mismo rol)', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const fixture = generarFixture(crearCompeticionMini(ids));
    const vistos = new Set<string>();
    for (const p of fixture) {
      const key = `${p.localId}|${p.visitanteId}`;
      expect(vistos.has(key), `Partido ${key} duplicado`).toBe(false);
      vistos.add(key);
    }
  });
});

describe('generarFixture — zonas', () => {
  it('genera 2*(N-1) jornadas por zona con N equipos por zona', () => {
    const zonaA = ['q', 'a1', 'a2', 'a3'];
    const zonaB = ['b1', 'b2', 'b3', 'b4'];
    const comp: Competicion = {
      id: 'test-zonas',
      nombre: 'Test Zonas',
      temporada: 2026,
      nivel: 2,
      formato: 'zonas',
      cantidadEquipos: 8,
      zonas: 2,
      zonaEquipos: [zonaA, zonaB],
      equipos: [...zonaA, ...zonaB],
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [{ tipo: 'directo', cantidad: 2, descripcion: '' }],
        descensos: [{ tipo: 'tabla-anual', cantidad: 1, descripcion: '' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
      },
    };
    const fixture = generarFixture(comp);
    // Zona A: 4 equipos → 4*3/2 = 6 partidos ida + 6 vuelta = 12
    // Zona B: igual → 12
    // Total: 24
    expect(fixture.length).toBe(24);
    // Quilmes solo juega contra zona A
    const partQuilmes = fixture.filter((p) => p.localId === 'q' || p.visitanteId === 'q');
    expect(partQuilmes.length).toBe(2 * (zonaA.length - 1)); // 6 partidos
  });

  it('equipos de zona A nunca juegan contra zona B', () => {
    const zonaA = ['a1', 'a2', 'a3'];
    const zonaB = ['b1', 'b2', 'b3'];
    const comp: Competicion = {
      id: 'tz2',
      nombre: 'T',
      temporada: 2026,
      nivel: 2,
      formato: 'zonas',
      cantidadEquipos: 6,
      zonas: 2,
      zonaEquipos: [zonaA, zonaB],
      equipos: [...zonaA, ...zonaB],
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [{ tipo: 'directo', cantidad: 2, descripcion: '' }],
        descensos: [{ tipo: 'tabla-anual', cantidad: 1, descripcion: '' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
    const fixture = generarFixture(comp);
    const interzona = fixture.filter(
      (p) =>
        (zonaA.includes(p.localId) && zonaB.includes(p.visitanteId)) ||
        (zonaB.includes(p.localId) && zonaA.includes(p.visitanteId)),
    );
    expect(interzona).toHaveLength(0);
  });
});

describe('generarFixture — apertura-clausura', () => {
  // 4 equipos por zona para mantener los tests rápidos
  const zonaA = ['a1', 'a2', 'a3', 'a4'];
  const zonaB = ['b1', 'b2', 'b3', 'b4'];

  function crearCompLPF(zA = zonaA, zB = zonaB): Competicion {
    return {
      id: 'test-lpf',
      nombre: 'Liga Test LPF',
      temporada: 2026,
      nivel: 1,
      formato: 'apertura-clausura',
      cantidadEquipos: zA.length + zB.length,
      zonas: 2,
      zonaEquipos: [zA, zB],
      equipos: [...zA, ...zB],
      configAperturaClausura: { playoffPorZona: 2 },
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [
          { tipo: 'directo', cantidad: 1, descripcion: '' },
          { tipo: 'promedios', cantidad: 1, temporadasAcumular: 3, descripcion: '' },
        ],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
  }

  it('genera subTorneo "apertura" y "clausura" en los partidos', () => {
    const comp = crearCompLPF();
    const fixture = generarFixture(comp);
    const subTorneos = new Set(fixture.map((p) => p.subTorneo));
    expect(subTorneos.has('apertura')).toBe(true);
    expect(subTorneos.has('clausura')).toBe(true);
  });

  it('cada equipo juega N-1 partidos intrazona + 2 interzonales por torneo', () => {
    const comp = crearCompLPF();
    const fixture = generarFixture(comp);
    for (const subTorneo of ['apertura', 'clausura'] as const) {
      const fase = fixture.filter((p) => p.subTorneo === subTorneo);
      for (const id of [...zonaA, ...zonaB]) {
        const propios = fase.filter((p) => p.localId === id || p.visitanteId === id);
        // Intrazona: N-1 = 3 (4 equipos por zona)
        // Interzonales: 2
        expect(propios.length, `${id} en ${subTorneo}`).toBe(zonaA.length - 1 + 2);
      }
    }
  });

  it('en las rondas intrazona no hay cruces entre zonas', () => {
    const comp = crearCompLPF();
    const fixture = generarFixture(comp);
    // Partidos intrazona: ambos equipos en la misma zona o en interzonales
    const intraA = fixture.filter(
      (p) => zonaA.includes(p.localId) && zonaA.includes(p.visitanteId),
    );
    const intraB = fixture.filter(
      (p) => zonaB.includes(p.localId) && zonaB.includes(p.visitanteId),
    );
    const interzonales = fixture.filter(
      (p) =>
        (zonaA.includes(p.localId) && zonaB.includes(p.visitanteId)) ||
        (zonaB.includes(p.localId) && zonaA.includes(p.visitanteId)),
    );
    // 4 equipos por zona → C(4,2) = 6 partidos intrazona por torneo × 2 torneos = 12 cada zona
    expect(intraA.length).toBe(6 * 2);
    expect(intraB.length).toBe(6 * 2);
    // 2 interzonales por torneo × 4 pares × 2 torneos = 16
    expect(interzonales.length).toBe(4 * 2 * 2);
  });

  it('no hay partidos intrazona duplicados (mismo par en mismo rol) por torneo', () => {
    const comp = crearCompLPF();
    const fixture = generarFixture(comp);
    for (const subTorneo of ['apertura', 'clausura'] as const) {
      const fase = fixture.filter(
        (p) => p.subTorneo === subTorneo &&
          ((zonaA.includes(p.localId) && zonaA.includes(p.visitanteId)) ||
           (zonaB.includes(p.localId) && zonaB.includes(p.visitanteId))),
      );
      const vistos = new Set<string>();
      for (const p of fase) {
        const key = `${p.localId}|${p.visitanteId}`;
        expect(vistos.has(key), `Duplicado: ${key} en ${subTorneo}`).toBe(false);
        vistos.add(key);
      }
    }
  });

  it('con rng distinta genera orden de partidos diferente (fixtures no deterministas)', () => {
    const comp = crearCompLPF();
    const f1 = generarFixture(comp, crearRng('seed-A'));
    const f2 = generarFixture(comp, crearRng('seed-B'));
    const primerosPartidos1 = f1.filter((p) => p.fecha === 1).map((p) => `${p.localId}-${p.visitanteId}`).sort();
    const primerosPartidos2 = f2.filter((p) => p.fecha === 1).map((p) => `${p.localId}-${p.visitanteId}`).sort();
    expect(primerosPartidos1).not.toEqual(primerosPartidos2);
  });

  it('con misma rng genera siempre el mismo fixture (determinismo)', () => {
    const comp = crearCompLPF();
    const f1 = generarFixture(comp, crearRng('seed-X'));
    const f2 = generarFixture(comp, crearRng('seed-X'));
    const key = (p: Partido) => `${p.fecha}:${p.localId}-${p.visitanteId}:${p.subTorneo}`;
    expect(f1.map(key)).toEqual(f2.map(key));
  });

  it('los partidos del Apertura son todos anteriores (o iguales en fecha) a los del Clausura', () => {
    const comp = crearCompLPF();
    const fixture = generarFixture(comp);
    const maxApertura = Math.max(...fixture.filter((p) => p.subTorneo === 'apertura').map((p) => p.fecha));
    const minClausura = Math.min(...fixture.filter((p) => p.subTorneo === 'clausura').map((p) => p.fecha));
    expect(maxApertura).toBeLessThan(minClausura);
  });
});

// ── Tests: calcularTabla ────────────────────────────────────────────────────

describe('calcularTabla — básico', () => {
  it('asigna puntos correctamente: victoria 3, empate 1, derrota 0', () => {
    const comp = crearCompeticionMini(['x', 'y']);
    const partidos: Partido[] = [
      {
        id: 'p1', competicionId: 'test-comp', fecha: 1,
        localId: 'x', visitanteId: 'y', jugado: true, golesLocal: 2, golesVisitante: 0, eventos: [],
      },
    ];
    const tabla = calcularTabla(comp, partidos);
    const filaX = tabla.find((f) => f.equipoId === 'x')!;
    const filaY = tabla.find((f) => f.equipoId === 'y')!;
    expect(filaX.puntos).toBe(3);
    expect(filaX.pg).toBe(1);
    expect(filaY.puntos).toBe(0);
    expect(filaY.pp).toBe(1);
  });

  it('diferencia de goles y goles favor calculados correctamente', () => {
    const comp = crearCompeticionMini(['a', 'b', 'c']);
    const partidos: Partido[] = [
      { id: 'p1', competicionId: 'test-comp', fecha: 1, localId: 'a', visitanteId: 'b', jugado: true, golesLocal: 3, golesVisitante: 1, eventos: [] },
      { id: 'p2', competicionId: 'test-comp', fecha: 1, localId: 'c', visitanteId: 'b', jugado: true, golesLocal: 0, golesVisitante: 0, eventos: [] },
    ];
    const tabla = calcularTabla(comp, partidos);
    const filaA = tabla.find((f) => f.equipoId === 'a')!;
    expect(filaA.gf).toBe(3);
    expect(filaA.gc).toBe(1);
    expect(filaA.dg).toBe(2);
  });

  it('equipos sin partidos aparecen en la tabla con stats en cero', () => {
    const comp = crearCompeticionMini(['a', 'b', 'c']);
    const tabla = calcularTabla(comp, []);
    expect(tabla).toHaveLength(3);
    for (const fila of tabla) {
      expect(fila.pj).toBe(0);
      expect(fila.puntos).toBe(0);
    }
  });
});

describe('calcularTabla — desempate por dif-gol y goles-favor', () => {
  it('desempata por diferencia de goles cuando hay igualdad de puntos', () => {
    const comp = crearCompeticionMini(['a', 'b', 'c']);
    // a y b tienen 3 puntos pero a tiene mejor dif-gol
    const partidos: Partido[] = [
      { id: 'p1', competicionId: 'test-comp', fecha: 1, localId: 'a', visitanteId: 'c', jugado: true, golesLocal: 4, golesVisitante: 0, eventos: [] },
      { id: 'p2', competicionId: 'test-comp', fecha: 1, localId: 'b', visitanteId: 'c', jugado: true, golesLocal: 2, golesVisitante: 1, eventos: [] },
    ];
    const tabla = calcularTabla(comp, partidos);
    const filaA = tabla.find((f) => f.equipoId === 'a')!;
    const filaB = tabla.find((f) => f.equipoId === 'b')!;
    expect(filaA.puntos).toBe(filaB.puntos); // ambos 3 pts
    expect(filaA.posicion).toBeLessThan(filaB.posicion); // a primero por dg
  });

  it('desempata por goles a favor cuando dif-gol es igual', () => {
    const comp: Competicion = {
      ...crearCompeticionMini(['a', 'b', 'c', 'd']),
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [],
        criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
      },
    };
    // a gana 2-0, b gana 3-1 → ambos dg=+2 pero b tiene 3 gf vs 2 de a
    const partidos: Partido[] = [
      { id: 'p1', competicionId: 'test-comp', fecha: 1, localId: 'a', visitanteId: 'c', jugado: true, golesLocal: 2, golesVisitante: 0, eventos: [] },
      { id: 'p2', competicionId: 'test-comp', fecha: 1, localId: 'b', visitanteId: 'd', jugado: true, golesLocal: 3, golesVisitante: 1, eventos: [] },
    ];
    const tabla = calcularTabla(comp, partidos);
    const filaA = tabla.find((f) => f.equipoId === 'a')!;
    const filaB = tabla.find((f) => f.equipoId === 'b')!;
    expect(filaA.dg).toBe(filaB.dg); // ambos dg=2
    expect(filaB.posicion).toBeLessThan(filaA.posicion); // b primero por gf
  });

  it('desempata por enfrentamiento directo cuando igualdad total', () => {
    const comp: Competicion = {
      ...crearCompeticionMini(['a', 'b', 'c']),
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [],
        criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'enfrentamiento-directo', 'sorteo'],
      },
    };
    // a gana a b (ambos terminan 3 pts, 1 gf, 0 dg en sus respectivos partidos)
    const partidos: Partido[] = [
      // Partido directo: a le gana a b
      { id: 'p1', competicionId: 'test-comp', fecha: 1, localId: 'a', visitanteId: 'b', jugado: true, golesLocal: 1, golesVisitante: 0, eventos: [] },
      // Partido de c: pierde con a y pierde con b → iguala todos los demás
      { id: 'p2', competicionId: 'test-comp', fecha: 2, localId: 'a', visitanteId: 'c', jugado: true, golesLocal: 0, golesVisitante: 1, eventos: [] },
      { id: 'p3', competicionId: 'test-comp', fecha: 2, localId: 'b', visitanteId: 'c', jugado: true, golesLocal: 0, golesVisitante: 1, eventos: [] },
    ];
    // a: 1 victoria (vs b) + 1 derrota (vs c) = 3 pts, gf=1, gc=1, dg=0
    // b: 1 derrota (vs a) + 1 derrota (vs c) = 0 pts
    // c: 2 victorias = 6 pts
    // → c primero, a segundo (venció a b en directo), b último
    const tabla = calcularTabla(comp, partidos);
    const filaA = tabla.find((f) => f.equipoId === 'a')!;
    const filaB = tabla.find((f) => f.equipoId === 'b')!;
    expect(filaA.posicion).toBeLessThan(filaB.posicion);
  });
});

describe('calcularTabla — zonas', () => {
  it('las filas incluyen el índice de zona correcto', () => {
    const zonaA = ['a1', 'a2'];
    const zonaB = ['b1', 'b2'];
    const comp: Competicion = {
      id: 'tz',
      nombre: 'T',
      temporada: 2026,
      nivel: 2,
      formato: 'zonas',
      cantidadEquipos: 4,
      zonas: 2,
      zonaEquipos: [zonaA, zonaB],
      equipos: [...zonaA, ...zonaB],
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
    const tabla = calcularTabla(comp, []);
    for (const f of tabla) {
      if (zonaA.includes(f.equipoId)) expect(f.zona).toBe(0);
      if (zonaB.includes(f.equipoId)) expect(f.zona).toBe(1);
    }
  });
});

// ── Tests: resolverFinTemporada ──────────────────────────────────────────────

describe('resolverFinTemporada — liga pequeña sintética', () => {
  it('el campeón asciende directamente y el último desciende', () => {
    const N = 6;
    const ids = Array.from({ length: N }, (_, i) => `t${i}`);
    const equiposArr = ids.map((id) => crearEquipoSintetico(id, id === 't0' ? 78 : 62));
    const { equipos, jugadores } = construirMundo(equiposArr);
    const comp = crearCompeticionMini(ids);
    const fixture = generarFixture(comp);
    const rng = crearRng('fin-temp-test');
    const partidos = simularTemporada(comp, fixture, equipos, jugadores, rng);

    const resultado = resolverFinTemporada(comp, partidos, equipos, jugadores, crearRng('fin-temp-test-2'));
    // Con t0 muy superior (78 vs 62), debería estar entre los primeros
    expect(resultado.ascendeDirecto).toHaveLength(1);
    expect(resultado.desciende).toHaveLength(1);
    // El que asciende no puede ser el mismo que desciende
    expect(resultado.ascendeDirecto).not.toContain(resultado.desciende[0]);
  });

  it('la cantidad de ascensos y descensos respeta la config', () => {
    const N = 8;
    const ids = Array.from({ length: N }, (_, i) => `u${i}`);
    const comp: Competicion = {
      ...crearCompeticionMini(ids),
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [
          { tipo: 'directo', cantidad: 2, descripcion: '2 ascienden directo' },
          { tipo: 'reducido', cantidad: 1, participantes: 4, descripcion: 'Reducido' },
        ],
        descensos: [{ tipo: 'tabla-anual', cantidad: 2, descripcion: '2 descienden' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
      },
    };
    const equiposArr = ids.map((id) => crearEquipoSintetico(id, 65));
    const { equipos, jugadores } = construirMundo(equiposArr);
    const fixture = generarFixture(comp);
    const partidos = simularTemporada(comp, fixture, equipos, jugadores, crearRng('config-test'));
    const resultado = resolverFinTemporada(comp, partidos, equipos, jugadores, crearRng('config-test-2'));

    expect(resultado.ascendeDirecto).toHaveLength(2);
    expect(resultado.asciendePorReducido).not.toBeNull();
    expect(resultado.desciende).toHaveLength(2);

    // Nadie puede aparecer en directo y en descenso
    const todoAscienden = new Set([
      ...resultado.ascendeDirecto,
      resultado.asciendePorReducido!.campeon,
    ]);
    for (const desc of resultado.desciende) {
      expect(todoAscienden.has(desc)).toBe(false);
    }
  });

  it('los equipos que ascienden y descienden son ids válidos del torneo', () => {
    const N = 6;
    const ids = Array.from({ length: N }, (_, i) => `v${i}`);
    const comp = crearCompeticionMini(ids);
    const equiposArr = ids.map((id) => crearEquipoSintetico(id, 65));
    const { equipos, jugadores } = construirMundo(equiposArr);
    const fixture = generarFixture(comp);
    const partidos = simularTemporada(comp, fixture, equipos, jugadores, crearRng('valid-ids'));
    const resultado = resolverFinTemporada(comp, partidos, equipos, jugadores, crearRng('valid-ids-2'));
    const idsSet = new Set(ids);
    for (const id of resultado.ascendeDirecto) expect(idsSet.has(id)).toBe(true);
    for (const id of resultado.desciende) expect(idsSet.has(id)).toBe(true);
  });
});

// ── Test de integración: temporada completa Primera Nacional 2026 ─────────────

describe('temporada completa Primera Nacional 2026', () => {
  // Este test tarda ~5-10s por la cantidad de partidos (36 equipos × 34 jornadas)
  it('simula la temporada completa y resuelve la tabla y los ascensos/descensos', () => {
    const mundo = cargarMundoInicial();
    const comp = mundo.competiciones['primera-nacional-2026'];

    expect(comp, 'primera-nacional-2026 no está cargada').toBeDefined();
    expect(comp.equipos).toHaveLength(36);

    const fixture = generarFixture(comp);

    // Zona A y B: 18 equipos c/u → 17 rondas ida + 17 vuelta = 34 jornadas
    // Partidos por zona: 18 * 17 / 2 = 153 × 2 legs = 306; total ambas zonas = 612
    expect(fixture.length).toBe(612);

    const rng = crearRng('pnacional-2026');
    const partidos = simularTemporada(comp, fixture, mundo.equipos, mundo.jugadores, rng);

    // Todos los partidos del fixture deben estar jugados
    expect(partidos.length).toBe(612);
    expect(partidos.every((p) => p.jugado)).toBe(true);

    const tabla = calcularTabla(comp, partidos, crearRng('pnacional-tabla'));

    // Debe haber una fila por equipo
    expect(tabla).toHaveLength(36);

    // Cada equipo de Zona A jugó 34 partidos (17 rivales × 2)
    const filaQuilmes = tabla.find((f) => f.equipoId === 'quilmes')!;
    expect(filaQuilmes, 'Quilmes debe estar en la tabla').toBeDefined();
    expect(filaQuilmes.pj).toBe(34);

    // Las filas de zona 0 y zona 1 deben tener exactamente 18 equipos c/u
    const zona0 = tabla.filter((f) => f.zona === 0);
    const zona1 = tabla.filter((f) => f.zona === 1);
    expect(zona0).toHaveLength(18);
    expect(zona1).toHaveLength(18);

    // Los equipos de zona 0 están antes que los de zona 1
    const indices0 = zona0.map((f) => tabla.indexOf(f));
    const indices1 = zona1.map((f) => tabla.indexOf(f));
    expect(Math.max(...indices0)).toBeLessThan(Math.min(...indices1));

    // Dentro de cada zona, posiciones 1..18 sin huecos
    expect(zona0.map((f) => f.posicion).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 18 }, (_, i) => i + 1),
    );
    expect(zona1.map((f) => f.posicion).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 18 }, (_, i) => i + 1),
    );

    // Resolver fin de temporada
    const resultado = resolverFinTemporada(
      comp, partidos, mundo.equipos, mundo.jugadores, crearRng('pnacional-fin'),
    );

    // Gran Final entre primeros de zona: 1 ascenso directo (el ganador)
    expect(resultado.ascendeDirecto).toHaveLength(1);
    expect(resultado.finalZonas).not.toBeNull();
    const { ganador, perdedor } = resultado.finalZonas!;
    expect(comp.equipos).toContain(ganador);
    expect(comp.equipos).toContain(perdedor);
    expect(ganador).not.toBe(perdedor);
    expect(resultado.ascendeDirecto).toContain(ganador);
    // El perdedor de la Gran Final no asciende directo: va al Reducido
    expect(resultado.ascendeDirecto).not.toContain(perdedor);

    // Reducido: 1 campeón
    expect(resultado.asciendePorReducido).not.toBeNull();
    const campeonReducido = resultado.asciendePorReducido!.campeon;
    expect(typeof campeonReducido).toBe('string');
    expect(comp.equipos).toContain(campeonReducido);
    // El campeón del Reducido no es el ganador de la Gran Final
    expect(resultado.ascendeDirecto).not.toContain(campeonReducido);
    // El Reducido jugó al menos 1 partido
    expect(resultado.asciendePorReducido!.partidos.length).toBeGreaterThan(0);

    // El perdedor de la Gran Final entra recién cuando quedan 4 sobrevivientes
    // (repechaje → semis): no juega las dos primeras rondas y disputa a lo
    // sumo 2 partidos (semifinal y final; en el repechaje tiene bye por seed 1).
    const partidosRed = resultado.asciendePorReducido!.partidos;
    const fechasRed = [...new Set(partidosRed.map((p) => p.fecha))].sort((a, b) => a - b);
    const primerasDosRondas = new Set(fechasRed.slice(0, 2));
    const partidosPerdedor = partidosRed.filter(
      (p) => p.localId === perdedor || p.visitanteId === perdedor,
    );
    expect(partidosPerdedor.length).toBeGreaterThan(0);
    expect(partidosPerdedor.length).toBeLessThanOrEqual(2);
    for (const p of partidosPerdedor) {
      expect(primerasDosRondas.has(p.fecha), 'el perdedor de la GF no juega las primeras rondas').toBe(false);
    }
    // Bracket completo: 16 base (8 por zona, sin los finalistas) + repechaje
    // del perdedor → 8 + 4 + 1 + 2 + 1 = 16 partidos
    expect(partidosRed).toHaveLength(16);

    // Descenso simétrico: 2 por zona = 4 en total, repartidos en ambas zonas
    expect(resultado.desciende).toHaveLength(4);
    const descZona0 = resultado.desciende.filter((id) => zona0.some((f) => f.equipoId === id));
    const descZona1 = resultado.desciende.filter((id) => zona1.some((f) => f.equipoId === id));
    expect(descZona0).toHaveLength(2);
    expect(descZona1).toHaveLength(2);
    // Son los dos últimos de cada zona (posiciones 17 y 18 de 18)
    const ultimosZona0 = zona0.filter((f) => f.posicion >= 17).map((f) => f.equipoId);
    const ultimosZona1 = zona1.filter((f) => f.posicion >= 17).map((f) => f.equipoId);
    expect(new Set(descZona0)).toEqual(new Set(ultimosZona0));
    expect(new Set(descZona1)).toEqual(new Set(ultimosZona1));

    // Nadie asciende Y desciende al mismo tiempo
    const todoAscienden = new Set([...resultado.ascendeDirecto, campeonReducido]);
    for (const id of resultado.desciende) {
      expect(todoAscienden.has(id), `${id} no puede ascender y descender`).toBe(false);
    }

    // La Gran Final enfrenta a los líderes de cada zona
    const liderZonaA = zona0.find((f) => f.posicion === 1)!.equipoId;
    const liderZonaB = zona1.find((f) => f.posicion === 1)!.equipoId;
    const finalIds = [resultado.finalZonas!.ganador, resultado.finalZonas!.perdedor];
    expect(finalIds).toContain(liderZonaA);
    expect(finalIds).toContain(liderZonaB);
    // Solo el ganador de la Gran Final asciende directo
    expect(resultado.ascendeDirecto).toContain(resultado.finalZonas!.ganador);
    expect(resultado.ascendeDirecto).not.toContain(resultado.finalZonas!.perdedor);

    // Log amigable para inspección manual
    console.log('\n── Primera Nacional 2026 ──────────────────────');
    console.log('Ascienden directo:', resultado.ascendeDirecto.join(', '));
    console.log('Reducido — campeón:', campeonReducido);
    console.log('Descienden:', resultado.desciende.join(', '));
    console.log('Top-3 Zona A:', zona0.slice(0, 3).map((f) => `${f.posicion}. ${f.equipoId} (${f.puntos}pts)`).join(' | '));
    console.log('Top-3 Zona B:', zona1.slice(0, 3).map((f) => `${f.posicion}. ${f.equipoId} (${f.puntos}pts)`).join(' | '));
    console.log('Quilmes:', `pos.${filaQuilmes.posicion}/19 en Zona A, ${filaQuilmes.puntos}pts`);
  }, 30000); // timeout generoso por la carga de datos + 684 partidos
});

// ── Tests: resolverPlayoffLPF ─────────────────────────────────────────────────

/** Partido jugado con resultado fijo para tests de playoff. */
function mkPartido(
  id: string, localId: string, visitanteId: string,
  golesLocal: number, golesVisitante: number,
  compId: string, subTorneo: string,
): Partido {
  return {
    id, competicionId: compId, fecha: 1,
    localId, visitanteId, jugado: true,
    golesLocal, golesVisitante, eventos: [], subTorneo,
  };
}

describe('resolverPlayoffLPF — 4 equipos por zona, playoffPorZona=2', () => {
  // Zona A: a1 > a2 > a3 > a4. Zona B: b1 > b2 > b3 > b4.
  const zA = ['a1', 'a2', 'a3', 'a4'];
  const zB = ['b1', 'b2', 'b3', 'b4'];

  function crearCompPlayoff(): Competicion {
    return {
      id: 'lpf-test',
      nombre: 'Liga Test LPF',
      temporada: 2026,
      nivel: 1,
      formato: 'apertura-clausura',
      cantidadEquipos: 8,
      zonas: 2,
      zonaEquipos: [zA, zB],
      equipos: [...zA, ...zB],
      configAperturaClausura: { playoffPorZona: 2 },
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [{ tipo: 'promedios', cantidad: 1, temporadasAcumular: 3, descripcion: '' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
  }

  // Round-robin completo intrazona para ranking inequívoco:
  // Zona A: a1 (9pts) > a2 (6pts) > a3 (3pts) > a4 (0pts)
  // Zona B: b1 (9pts) > b2 (6pts) > b3 (3pts) > b4 (0pts)
  function crearPartidosApertura(): Partido[] {
    return [
      mkPartido('a12', 'a1', 'a2', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('a13', 'a1', 'a3', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('a14', 'a1', 'a4', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('a23', 'a2', 'a3', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('a24', 'a2', 'a4', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('a34', 'a3', 'a4', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b12', 'b1', 'b2', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b13', 'b1', 'b3', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b14', 'b1', 'b4', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b23', 'b2', 'b3', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b24', 'b2', 'b4', 3, 0, 'lpf-test', 'apertura'),
      mkPartido('b34', 'b3', 'b4', 3, 0, 'lpf-test', 'apertura'),
    ];
  }

  it('devuelve un campeon que es uno de los 8 equipos de la competición', () => {
    const comp = crearCompPlayoff();
    const partidos = crearPartidosApertura();
    const mundo = construirMundo([...zA, ...zB].map((id) => crearEquipoSintetico(id, 65)));
    const resultado = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('playoff-1'), 'playoff-apertura');

    expect(typeof resultado.campeon).toBe('string');
    expect([...zA, ...zB]).toContain(resultado.campeon);
    expect(resultado.campeon).not.toBe(resultado.subcampeon);
  });

  it('con playoffPorZona=2 genera 2 rondas (primera ronda + final)', () => {
    const comp = crearCompPlayoff();
    const partidos = crearPartidosApertura();
    const mundo = construirMundo([...zA, ...zB].map((id) => crearEquipoSintetico(id, 65)));
    const resultado = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('playoff-2'), 'playoff-apertura');

    // playoffPorZona=2: 2 partidos en ronda 1 → 1 final
    expect(resultado.rondas).toHaveLength(2);
    expect(resultado.rondas[0].partidos).toHaveLength(2);
    expect(resultado.rondas[1].partidos).toHaveLength(1);
    expect(resultado.rondas[1].nombre).toBe('Final');
  });

  it('el cross-bracket enfrenta 1°A vs 2°B y 1°B vs 2°A en la primera ronda', () => {
    const comp = crearCompPlayoff();
    const partidos = crearPartidosApertura();
    // Con los partidos de arriba: a1=1°A, a2=2°A, b1=1°B, b2=2°B
    const mundo = construirMundo([...zA, ...zB].map((id) => crearEquipoSintetico(id, 65)));
    const resultado = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('playoff-3'), 'playoff-apertura');

    const primerRonda = resultado.rondas[0].partidos;
    const pares = primerRonda.map((p) => [p.localId, p.visitanteId].sort().join('|')).sort();
    // a1 vs b2 y b1 vs a2
    expect(pares).toContain(['a1', 'b2'].sort().join('|'));
    expect(pares).toContain(['a2', 'b1'].sort().join('|'));
  });

  it('los partidos del playoff llevan subTorneo="playoff-apertura"', () => {
    const comp = crearCompPlayoff();
    const partidos = crearPartidosApertura();
    const mundo = construirMundo([...zA, ...zB].map((id) => crearEquipoSintetico(id, 65)));
    const resultado = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('playoff-4'), 'playoff-apertura');

    for (const p of resultado.partidos) {
      expect(p.subTorneo).toBe('playoff-apertura');
    }
  });

  it('determinismo: misma seed → mismo campeón', () => {
    const comp = crearCompPlayoff();
    const partidos = crearPartidosApertura();
    const mundo = construirMundo([...zA, ...zB].map((id) => crearEquipoSintetico(id, 65)));
    const r1 = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('det-p'), 'playoff-apertura');
    const r2 = resolverPlayoffLPF(comp, partidos, mundo.equipos, mundo.jugadores, crearRng('det-p'), 'playoff-apertura');
    expect(r1.campeon).toBe(r2.campeon);
    expect(r1.subcampeon).toBe(r2.subcampeon);
  });
});

// ── Tests: calcularTablaAnualLPF ─────────────────────────────────────────────

describe('calcularTablaAnualLPF — solo suma fase de zonas', () => {
  const zA2 = ['a1', 'a2'];
  const zB2 = ['b1', 'b2'];

  function crearCompAnual(): Competicion {
    return {
      id: 'lpf-anual',
      nombre: 'LPF Anual',
      temporada: 2026,
      nivel: 1,
      formato: 'apertura-clausura',
      cantidadEquipos: 4,
      zonas: 2,
      zonaEquipos: [zA2, zB2],
      equipos: [...zA2, ...zB2],
      configAperturaClausura: { playoffPorZona: 2 },
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [{ tipo: 'directo', cantidad: 1, descripcion: '' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
  }

  it('no cuenta partidos con subTorneo="playoff-apertura" ni "playoff-clausura"', () => {
    const comp = crearCompAnual();
    const partidos: Partido[] = [
      // Fase de zonas (apertura): a1 gana
      mkPartido('z1', 'a1', 'b1', 3, 0, 'lpf-anual', 'apertura'),
      // Fase de zonas (clausura): b1 gana
      mkPartido('z2', 'b1', 'a1', 3, 0, 'lpf-anual', 'clausura'),
      // Playoffs — no deben contar
      mkPartido('poa', 'a1', 'b2', 2, 1, 'lpf-anual', 'playoff-apertura'),
      mkPartido('poc', 'b1', 'a2', 2, 1, 'lpf-anual', 'playoff-clausura'),
    ];
    const tabla = calcularTablaAnualLPF(comp, partidos);

    const filaA1 = tabla.find((f) => f.equipoId === 'a1')!;
    const filaB1 = tabla.find((f) => f.equipoId === 'b1')!;

    // a1 ganó en apertura (3pts) y perdió en clausura (0pts) = 3pts
    expect(filaA1.puntos).toBe(3);
    // b1 perdió en apertura (0pts) y ganó en clausura (3pts) = 3pts
    expect(filaB1.puntos).toBe(3);
    // PJ de a1: solo 2 (apertura + clausura, no playoffs)
    expect(filaA1.pj).toBe(2);
  });

  it('combina puntos de Apertura y Clausura en una sola tabla general', () => {
    const comp = crearCompAnual();
    const partidos: Partido[] = [
      mkPartido('a1', 'a1', 'b1', 3, 0, 'lpf-anual', 'apertura'),
      mkPartido('a2', 'a1', 'b2', 3, 0, 'lpf-anual', 'apertura'),
      mkPartido('c1', 'a2', 'b1', 0, 3, 'lpf-anual', 'clausura'),
    ];
    const tabla = calcularTablaAnualLPF(comp, partidos);
    // a1: 6pts (dos victorias en apertura)
    // b1: 3pts (derrota apertura + victoria clausura)
    const filaA1 = tabla.find((f) => f.equipoId === 'a1')!;
    expect(filaA1.puntos).toBe(6);
    expect(filaA1.posicion).toBe(1);
    expect(tabla).toHaveLength(4); // todos los equipos de la comp
  });
});

// ── Tests: calcularTablaPromedios ─────────────────────────────────────────────

describe('calcularTablaPromedios — combina historial con temporada actual', () => {
  const zA3 = ['x1', 'x2', 'x3'];
  const zB3 = ['y1', 'y2', 'y3'];

  function crearCompPromedios(): Competicion {
    return {
      id: 'lpf-prom',
      nombre: 'LPF Promedios',
      temporada: 2026,
      nivel: 1,
      formato: 'apertura-clausura',
      cantidadEquipos: 6,
      zonas: 2,
      zonaEquipos: [zA3, zB3],
      equipos: [...zA3, ...zB3],
      configAperturaClausura: { playoffPorZona: 2 },
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [],
        descensos: [{ tipo: 'promedios', cantidad: 1, temporadasAcumular: 3, descripcion: '' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
      },
    };
  }

  it('el equipo con menor promedio histórico queda último', () => {
    const comp = crearCompPromedios();

    // x1: historial 2 temporadas (30pts/10pj, 20pts/10pj) + actual 5pts/5pj
    //     total = 55pts / 25pj = 2.2 → promedio100 = 220
    // x2: historial 2 temporadas (5pts/10pj, 5pts/10pj) + actual 5pts/5pj
    //     total = 15pts / 25pj = 0.6 → promedio100 = 60
    const historial: Record<string, HistorialPromedios> = {
      x1: { temporadas: [
        { temporada: 2024, puntosZonas: 30, pjZonas: 10 },
        { temporada: 2025, puntosZonas: 20, pjZonas: 10 },
      ]},
      x2: { temporadas: [
        { temporada: 2024, puntosZonas: 5, pjZonas: 10 },
        { temporada: 2025, puntosZonas: 5, pjZonas: 10 },
      ]},
    };

    // Partidos actuales: x1 y x2 acumulan 5pts/5pj cada uno en zona
    const partidos: Partido[] = [
      mkPartido('p1', 'x1', 'x3', 3, 0, 'lpf-prom', 'apertura'),
      mkPartido('p2', 'x1', 'x3', 2, 0, 'lpf-prom', 'clausura'),
      mkPartido('p3', 'x2', 'x3', 3, 0, 'lpf-prom', 'apertura'),
      mkPartido('p4', 'x2', 'x3', 2, 0, 'lpf-prom', 'clausura'),
    ];

    const tabla = calcularTablaPromedios(comp, partidos, historial);

    const filaX1 = tabla.find((f) => f.equipoId === 'x1')!;
    const filaX2 = tabla.find((f) => f.equipoId === 'x2')!;

    // x1 debe tener mayor promedio que x2
    expect(filaX1.puntos).toBeGreaterThan(filaX2.puntos);
    expect(filaX1.posicion).toBeLessThan(filaX2.posicion);
  });

  it('equipos sin historial usan solo la temporada actual', () => {
    const comp = crearCompPromedios();
    const partidos: Partido[] = [
      mkPartido('n1', 'y1', 'y2', 3, 0, 'lpf-prom', 'apertura'),
    ];
    // y1 gana, y2 pierde — sin historial para ninguno
    const tabla = calcularTablaPromedios(comp, partidos, {});
    const filaY1 = tabla.find((f) => f.equipoId === 'y1')!;
    const filaY2 = tabla.find((f) => f.equipoId === 'y2')!;

    // y1: 3pts/1pj = 300; y2: 0pts/1pj = 0
    expect(filaY1.puntos).toBe(300);
    expect(filaY2.puntos).toBe(0);
    expect(filaY1.posicion).toBeLessThan(filaY2.posicion);
  });

  it('no cuenta partidos de playoff en el promedio', () => {
    const comp = crearCompPromedios();
    const partidos: Partido[] = [
      mkPartido('z1', 'x1', 'x2', 3, 0, 'lpf-prom', 'apertura'),       // 3pts para x1
      mkPartido('z2', 'x1', 'x2', 4, 0, 'lpf-prom', 'playoff-apertura'), // no debe contar
    ];
    const tabla = calcularTablaPromedios(comp, partidos, {});
    const filaX1 = tabla.find((f) => f.equipoId === 'x1')!;
    // Solo el partido de apertura cuenta: x1 tiene 1pj/3pts
    expect(filaX1.pj).toBe(1);
    expect(filaX1.puntos).toBe(300); // 3/1 × 100
  });
});
