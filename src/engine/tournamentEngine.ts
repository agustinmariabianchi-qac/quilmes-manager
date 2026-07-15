// Motor de torneo — GDD §6.
// Funciones puras: fixture, tabla y resolución de fin de temporada.
// Lee SIEMPRE las reglas del objeto Competicion (nunca hardcode de categoría).

import type { Competicion, Equipo, HistorialPromedios, Jugador, Partido, PlayoffRonda, ReglaAscenso, ResultadoPlayoff, ValorFlag } from '../domain/types';
import type { Rng } from './rng';

/** Fisher-Yates shuffle — devuelve una copia, no muta el original. */
function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
import { simularPartido, elegirOnce, type AlineacionEquipo } from './matchEngine';

// ── Tipos exportados ─────────────────────────────────────────────────────────

export interface FilaTabla {
  equipoId: string;
  /** Índice de zona (0, 1, …). -1 si la tabla es general. */
  zona: number;
  puntos: number;
  pj: number;
  pg: number;
  pe: number;
  pp: number;
  gf: number;
  gc: number;
  dg: number;
  /** Posición dentro de su tabla (1-indexed), asignada después del sort. */
  posicion: number;
}

export interface ResultadoReducido {
  campeon: string;
  partidos: Partido[];
}

export interface ResultadoFinalZonas {
  ganador: string;
  perdedor: string;
  partido: Partido;
}

export interface ResultadoTemporada {
  ascendeDirecto: string[];
  asciendePorReducido: ResultadoReducido | null;
  finalZonas: ResultadoFinalZonas | null;
  desciende: string[];
}

// ── Fixture ───────────────────────────────────────────────────────────────────

/**
 * Round-robin con el método del círculo (N par): fija equipo[0] y rota el
 * resto. Si N es impar agrega un "bye" invisible y descarta los partidos que
 * lo involucran. Devuelve una lista de rondas con pares [local, visitante].
 */
function roundRobin(equipos: string[]): [string, string][][] {
  const arr = [...equipos];
  if (arr.length % 2 !== 0) arr.push('__bye__');
  const n = arr.length;
  const rondas: [string, string][][] = [];

  for (let r = 0; r < n - 1; r++) {
    const pares: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const t1 = arr[i];
      const t2 = arr[n - 1 - i];
      if (t1 !== '__bye__' && t2 !== '__bye__') {
        pares.push([t1, t2]);
      }
    }
    rondas.push(pares);
    // Rotar: mantener [0] fijo, mover el último al índice 1
    const ultimo = arr.pop()!;
    arr.splice(1, 0, ultimo);
  }
  return rondas;
}

let _nextId = 1;
function generarId(): string {
  return `p${(_nextId++).toString().padStart(5, '0')}`;
}

/**
 * Genera el fixture completo de la competición.
 * - 'liga-unica': todos contra todos ida y vuelta.
 * - 'zonas': round-robin interno por zona (ida y vuelta).
 * - 'apertura-clausura': dos torneos (Apertura + Clausura) por temporada, cada uno
 *   con una fase de zonas (single round-robin) + 2 rondas interzonales.
 *   Los playoffs se generan dinámicamente al cerrar cada fase de zonas (seasonEngine).
 */
export function generarFixture(competicion: Competicion, rng?: Rng): Partido[] {
  if (competicion.formato === 'apertura-clausura') {
    return generarFixtureAperturaClausura(competicion, rng);
  }

  const partidos: Partido[] = [];
  const compId = competicion.id;

  if (competicion.formato === 'zonas' && competicion.zonaEquipos) {
    // Genera fixture por zona; las jornadas de ambas zonas se numeran juntas
    const fixturesPorZona = competicion.zonaEquipos.map((equipos) => {
      const equiposOrdenados = rng ? shuffle(equipos, rng) : equipos;
      const rondasIda = roundRobin(equiposOrdenados);
      const rondasVuelta = rondasIda.map((ronda) => ronda.map(([h, v]) => [v, h] as [string, string]));
      return [...rondasIda, ...rondasVuelta];
    });

    const maxRondas = Math.max(...fixturesPorZona.map((f) => f.length));
    for (let jornada = 0; jornada < maxRondas; jornada++) {
      for (const rondas of fixturesPorZona) {
        for (const [localId, visitanteId] of rondas[jornada] ?? []) {
          partidos.push({
            id: generarId(),
            competicionId: compId,
            fecha: jornada + 1,
            localId,
            visitanteId,
            jugado: false,
            golesLocal: 0,
            golesVisitante: 0,
            eventos: [],
          });
        }
      }
    }
  } else {
    // Liga única: todos contra todos ida y vuelta
    const equiposOrdenados = rng ? shuffle(competicion.equipos, rng) : competicion.equipos;
    const rondasIda = roundRobin(equiposOrdenados);
    const rondasVuelta = rondasIda.map((ronda) =>
      ronda.map(([h, v]) => [v, h] as [string, string]),
    );
    const todasRondas = [...rondasIda, ...rondasVuelta];
    todasRondas.forEach((ronda, idx) => {
      for (const [localId, visitanteId] of ronda) {
        partidos.push({
          id: generarId(),
          competicionId: compId,
          fecha: idx + 1,
          localId,
          visitanteId,
          jugado: false,
          golesLocal: 0,
          golesVisitante: 0,
          eventos: [],
        });
      }
    });
  }

  return partidos;
}

/**
 * Genera el fixture de fase de zonas para formato 'apertura-clausura' (Liga Profesional).
 *
 * Estructura por torneo (Apertura y Clausura):
 *   - Single round-robin intrazona para cada zona (N-1 rondas si N par; N rondas con bye si N impar)
 *   - 2 rondas interzonales: emparejamiento aleatorio zona A vs zona B
 *     (local alterna: zona A en ronda 1, zona B en ronda 2)
 *
 * Las jornadas se numeran globalmente: Apertura primero, luego Clausura.
 * Los playoffs NO se generan acá — se añaden al save en seasonEngine al cerrar cada fase.
 *
 * Cada partido lleva `subTorneo: 'apertura' | 'clausura'` para filtrar en UI y motor.
 */
export function generarFixtureAperturaClausura(competicion: Competicion, rng?: Rng): Partido[] {
  const partidos: Partido[] = [];
  const compId = competicion.id;

  if (!competicion.zonaEquipos || competicion.zonaEquipos.length < 2) return partidos;

  const [rawZonaA, rawZonaB] = competicion.zonaEquipos;
  let jornadaGlobal = 1;

  for (const subTorneo of ['apertura', 'clausura'] as const) {
    // Shuffle independiente para que cada torneo tenga distinto orden de partidos
    const zonaA = rng ? shuffle(rawZonaA, rng) : [...rawZonaA];
    const zonaB = rng ? shuffle(rawZonaB, rng) : [...rawZonaB];

    // ── Intrazona: single round-robin (sin ida-vuelta) ────────────────────────
    const rondasA = roundRobin(zonaA);
    const rondasB = roundRobin(zonaB);
    const maxRondasIntra = Math.max(rondasA.length, rondasB.length);

    for (let r = 0; r < maxRondasIntra; r++) {
      const jornada = jornadaGlobal + r;
      for (const [localId, visitanteId] of rondasA[r] ?? []) {
        partidos.push({ id: generarId(), competicionId: compId, subTorneo, fecha: jornada, localId, visitanteId, jugado: false, golesLocal: 0, golesVisitante: 0, eventos: [] });
      }
      for (const [localId, visitanteId] of rondasB[r] ?? []) {
        partidos.push({ id: generarId(), competicionId: compId, subTorneo, fecha: jornada, localId, visitanteId, jugado: false, golesLocal: 0, golesVisitante: 0, eventos: [] });
      }
    }
    jornadaGlobal += maxRondasIntra;

    // ── Interzonales: 2 rondas, emparejamiento aleatorio zona A vs zona B ─────
    // Ronda 1: zona A es local. Ronda 2: zona B es local.
    // Usamos shuffles distintos para evitar repetir los mismos cruces.
    for (let r = 0; r < 2; r++) {
      const bMezclado = rng ? shuffle(zonaB, rng) : [...zonaB];
      const zonaALocal = r % 2 === 0;
      const nPares = Math.min(zonaA.length, zonaB.length);
      for (let i = 0; i < nPares; i++) {
        const aId = zonaA[i];
        const bId = bMezclado[i];
        partidos.push({
          id: generarId(),
          competicionId: compId,
          subTorneo,
          fecha: jornadaGlobal + r,
          localId: zonaALocal ? aId : bId,
          visitanteId: zonaALocal ? bId : aId,
          jugado: false,
          golesLocal: 0,
          golesVisitante: 0,
          eventos: [],
        });
      }
    }
    jornadaGlobal += 2;
  }

  return partidos;
}

// ── Tabla ─────────────────────────────────────────────────────────────────────

/** Fila vacía para un equipo. */
function filaVacia(equipoId: string, zona: number): FilaTabla {
  return { equipoId, zona, puntos: 0, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, dg: 0, posicion: 0 };
}

/**
 * Calcula las tablas de la competición a partir de los partidos jugados.
 * - Para 'zonas': devuelve las filas de zona A primero (zona 0), luego zona B (zona 1), etc.
 * - Para 'liga-unica': devuelve todos los equipos en una sola tabla (zona = -1).
 * Los criterios de desempate se aplican en el orden de reglas.criteriosDesempate.
 * Se pasa un rng opcional solo para el criterio 'sorteo'.
 */
export function calcularTabla(
  competicion: Competicion,
  partidos: Partido[],
  rng?: Rng,
): FilaTabla[] {
  const { puntosVictoria, puntosEmpate } = competicion.reglas;

  // ── Acumular stats por equipoId ──────────────────────────────────────────
  const stats = new Map<string, FilaTabla>();

  const getZona = (equipoId: string): number => {
    if (!competicion.zonaEquipos) return -1;
    const idx = competicion.zonaEquipos.findIndex((z) => z.includes(equipoId));
    return idx;
  };

  const initFila = (id: string) => {
    if (!stats.has(id)) stats.set(id, filaVacia(id, getZona(id)));
  };

  // Inicializar todos los equipos de la competición (incluso los que no jugaron)
  for (const id of competicion.equipos) initFila(id);

  const partidosComp = partidos.filter((p) => p.competicionId === competicion.id && p.jugado);

  for (const p of partidosComp) {
    initFila(p.localId);
    initFila(p.visitanteId);
    const local = stats.get(p.localId)!;
    const visit = stats.get(p.visitanteId)!;

    local.pj++;
    visit.pj++;
    local.gf += p.golesLocal;
    local.gc += p.golesVisitante;
    visit.gf += p.golesVisitante;
    visit.gc += p.golesLocal;
    local.dg = local.gf - local.gc;
    visit.dg = visit.gf - visit.gc;

    if (p.golesLocal > p.golesVisitante) {
      local.pg++;
      visit.pp++;
      local.puntos += puntosVictoria;
    } else if (p.golesLocal < p.golesVisitante) {
      visit.pg++;
      local.pp++;
      visit.puntos += puntosVictoria;
    } else {
      local.pe++;
      visit.pe++;
      local.puntos += puntosEmpate;
      visit.puntos += puntosEmpate;
    }
  }

  // ── Comparador de desempate ───────────────────────────────────────────────
  function comparar(a: FilaTabla, b: FilaTabla): number {
    for (const criterio of competicion.reglas.criteriosDesempate) {
      switch (criterio) {
        case 'puntos': {
          const diff = b.puntos - a.puntos;
          if (diff !== 0) return diff;
          break;
        }
        case 'dif-gol': {
          const diff = b.dg - a.dg;
          if (diff !== 0) return diff;
          break;
        }
        case 'goles-favor': {
          const diff = b.gf - a.gf;
          if (diff !== 0) return diff;
          break;
        }
        case 'enfrentamiento-directo': {
          // Mini-tabla solo con partidos entre a y b
          const encA = enfrentamientoDirecto(a.equipoId, b.equipoId, partidosComp, puntosVictoria, puntosEmpate);
          const diff = encA - enfrentamientoDirecto(b.equipoId, a.equipoId, partidosComp, puntosVictoria, puntosEmpate);
          // diff: encA son los puntos de `a` contra `b`; si positivo, `a` ganó más
          if (diff !== 0) return -diff; // si a tiene más puntos contra b, a va primero
          break;
        }
        case 'sorteo': {
          if (!rng) break;
          return rng.next() < 0.5 ? -1 : 1;
        }
      }
    }
    return 0;
  }

  // ── Ordenar por zona ─────────────────────────────────────────────────────
  const filas = Array.from(stats.values());

  if (competicion.zonaEquipos) {
    const resultado: FilaTabla[] = [];
    for (let z = 0; z < competicion.zonaEquipos.length; z++) {
      const zona = filas.filter((f) => f.zona === z);
      zona.sort(comparar);
      zona.forEach((f, i) => { f.posicion = i + 1; });
      resultado.push(...zona);
    }
    return resultado;
  } else {
    filas.sort(comparar);
    filas.forEach((f, i) => { f.posicion = i + 1; });
    return filas;
  }
}

// Puntos de `equipoA` en los partidos directos contra `equipoB`
function enfrentamientoDirecto(
  equipoA: string,
  equipoB: string,
  partidos: Partido[],
  puntosV: number,
  puntosE: number,
): number {
  let pts = 0;
  for (const p of partidos) {
    if (p.localId === equipoA && p.visitanteId === equipoB) {
      if (p.golesLocal > p.golesVisitante) pts += puntosV;
      else if (p.golesLocal === p.golesVisitante) pts += puntosE;
    } else if (p.visitanteId === equipoA && p.localId === equipoB) {
      if (p.golesVisitante > p.golesLocal) pts += puntosV;
      else if (p.golesLocal === p.golesVisitante) pts += puntosE;
    }
  }
  return pts;
}

// ── Reducido ─────────────────────────────────────────────────────────────────

/**
 * Simula el Reducido: mini-torneo de eliminación directa.
 * `participantes` son los equipoIds ordenados por ranking (mejor en [0]).
 * Se usa seeding estilo copa: seed 1 vs N, seed 2 vs N-1, etc.
 * El equipo de mayor seed es local en cada partido.
 * Si `flags.golVisitanteDobleReducido` es true, los goles de visitante valen doble
 * al determinar el ganador de cada cruce.
 */
function simularReducido(
  participantes: string[],
  compId: string,
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  flags?: Record<string, ValorFlag>,
  entraEnSemis?: string,
): ResultadoReducido {
  const todosPartidos: Partido[] = [];
  let rondaActual = [...participantes];

  // Si no es potencia de 2, dar bye al mejor seed
  const potencia2 = Math.pow(2, Math.ceil(Math.log2(rondaActual.length)));
  while (rondaActual.length < potencia2) {
    rondaActual.push('__bye__');
  }

  let rondaNum = 1000; // offset de jornada para no solapar con el campeonato
  let porInsertar = entraEnSemis;

  while (rondaActual.length > 1) {
    // El perdedor de la Gran Final entra como semilla 1 cuando quedan 4
    // sobrevivientes (misma estructura que el flujo interactivo de Quilmes).
    if (porInsertar && rondaActual.filter((p) => p !== '__bye__').length <= 4) {
      rondaActual = [porInsertar, ...rondaActual.filter((p) => p !== '__bye__')];
      const pot = Math.pow(2, Math.ceil(Math.log2(Math.max(rondaActual.length, 2))));
      while (rondaActual.length < pot) rondaActual.push('__bye__');
      porInsertar = undefined;
    }
    const sigRonda: string[] = [];
    for (let i = 0; i < rondaActual.length / 2; i++) {
      const semillaAlta = rondaActual[i];
      const semillaBaja = rondaActual[rondaActual.length - 1 - i];
      if (semillaBaja === '__bye__') {
        sigRonda.push(semillaAlta);
        continue;
      }
      if (semillaAlta === '__bye__') {
        sigRonda.push(semillaBaja);
        continue;
      }
      const partido = simularPartidoReducido(
        semillaAlta, semillaBaja, compId, rondaNum, equipos, jugadores, rng, 'reducido',
      );
      todosPartidos.push(partido);
      const golesVisEf = partido.golesVisitante * (flags?.golVisitanteDobleReducido ? 2 : 1);
      const ganador =
        partido.golesLocal > golesVisEf
          ? partido.localId
          : golesVisEf > partido.golesLocal
          ? partido.visitanteId
          : rng.next() < 0.5
          ? partido.localId
          : partido.visitanteId; // desempate por penales (RNG)
      sigRonda.push(ganador);
    }
    rondaActual = sigRonda;
    rondaNum++;
  }

  return { campeon: rondaActual[0], partidos: todosPartidos };
}

function simularPartidoReducido(
  localId: string,
  visitanteId: string,
  compId: string,
  fecha: number,
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  subTorneo?: string,
): Partido {
  const plantelLocal = (equipos[localId]?.jugadores ?? []).map((id) => jugadores[id]).filter(Boolean);
  const plantelVisitante = (equipos[visitanteId]?.jugadores ?? []).map((id) => jugadores[id]).filter(Boolean);

  const titularesLocal = elegirOnce(plantelLocal);
  const titularesVisitante = elegirOnce(plantelVisitante);

  if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
    // Plantel insuficiente: resultado forfait 0-3
    return {
      id: generarId(),
      competicionId: compId,
      fecha,
      localId,
      visitanteId,
      jugado: true,
      golesLocal: titularesLocal.length < 11 ? 0 : 3,
      golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
      eventos: [],
      ...(subTorneo ? { subTorneo } : {}),
    };
  }

  const alineLocal: AlineacionEquipo = { equipo: equipos[localId], titulares: titularesLocal };
  const alineVisitante: AlineacionEquipo = { equipo: equipos[visitanteId], titulares: titularesVisitante };

  const resultado = simularPartido({
    id: generarId(),
    competicionId: compId,
    fecha,
    local: alineLocal,
    visitante: alineVisitante,
    rng,
  });
  return subTorneo ? { ...resultado, subTorneo } : resultado;
}

// ── Fin de temporada ─────────────────────────────────────────────────────────

/**
 * Simula la Gran Final entre los primeros de cada zona.
 * Si se pasa `partidos` y hay un partido de Gran Final ya jugado (subTorneo='gran-final'),
 * usa ese resultado en lugar de simular. El ganador asciende directo.
 */
function resolverFinalZonas(
  competicion: Competicion,
  tabla: FilaTabla[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  partidos?: Partido[],
): ResultadoFinalZonas | null {
  if (!competicion.zonaEquipos || competicion.zonaEquipos.length < 2) return null;

  const primerosPorZona: string[] = [];
  for (let z = 0; z < competicion.zonaEquipos.length; z++) {
    const filaZona = tabla
      .filter((f) => f.zona === z)
      .sort((a, b) => a.posicion - b.posicion);
    if (filaZona.length > 0) primerosPorZona.push(filaZona[0].equipoId);
  }

  if (primerosPorZona.length < 2) return null;

  // Si ya se jugó la Gran Final de forma interactiva, usar ese resultado.
  if (partidos) {
    const gfJugada = partidos.find((p) => p.subTorneo === 'gran-final' && p.jugado);
    if (gfJugada) {
      let ganador: string;
      if (gfJugada.penalesLocal !== undefined && gfJugada.penalesVisitante !== undefined) {
        ganador = gfJugada.penalesLocal > gfJugada.penalesVisitante ? gfJugada.localId : gfJugada.visitanteId;
      } else if (gfJugada.golesLocal > gfJugada.golesVisitante) {
        ganador = gfJugada.localId;
      } else if (gfJugada.golesVisitante > gfJugada.golesLocal) {
        ganador = gfJugada.visitanteId;
      } else {
        ganador = rng.next() < 0.5 ? gfJugada.localId : gfJugada.visitanteId;
      }
      const perdedor = ganador === gfJugada.localId ? gfJugada.visitanteId : gfJugada.localId;
      return { ganador, perdedor, partido: gfJugada };
    }
  }

  // Zona A es local por convención
  const [localId, visitanteId] = primerosPorZona;
  let partido = simularPartidoReducido(localId, visitanteId, competicion.id, 999, equipos, jugadores, rng, 'gran-final');

  let ganador: string;
  if (partido.golesLocal > partido.golesVisitante) {
    ganador = localId;
  } else if (partido.golesVisitante > partido.golesLocal) {
    ganador = visitanteId;
  } else {
    // Empate: se define por penales (quedan en el partido para el historial)
    const [penL, penV] = simularPenales(rng);
    partido = { ...partido, penalesLocal: penL, penalesVisitante: penV };
    ganador = penL > penV ? localId : visitanteId;
  }
  const perdedor = ganador === localId ? visitanteId : localId;

  return { ganador, perdedor, partido };
}

/**
 * Resuelve los ascensos y descensos al finalizar la temporada.
 * Lee SIEMPRE reglas.ascensos y reglas.descensos del objeto Competicion.
 *
 * Para 'final-zonas': los primeros de cada zona juegan entre sí; el ganador
 *   asciende directo y el perdedor entra al Reducido en semifinales (cuando
 *   quedan 4 sobrevivientes), igual que en el flujo interactivo.
 * Para ascensos directos en formato 'zonas':
 *   - cantidad = total de ascensos directos → cantidad / nZonas por zona
 * Para el Reducido:
 *   - Toma los mejores equipos de cada zona (excluyendo los ya ascendidos)
 *   - Simula la mini-eliminatoria con el matchEngine
 * Para descensos 'tabla-anual':
 *   - Usa la tabla general (todos los equipos de todas las zonas, ordenados por puntos).
 */
export function resolverFinTemporada(
  competicion: Competicion,
  partidos: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
): ResultadoTemporada {
  // La tabla se calcula SOLO con la fase regular: los partidos de fase final
  // (Gran Final fecha=999, Reducido fecha>=1001) pueden venir ya jugados en
  // `partidos` (flujo interactivo de Quilmes) y contaminarían puntos/PJ,
  // haciendo que un finalista del Reducido "gane" también su zona y ascienda
  // dos veces (dejando a la categoría superior con un equipo menos).
  const tabla = calcularTabla(competicion, partidos.filter((p) => p.fecha < 999), rng);
  const ascendeDirecto: string[] = [];
  let asciendePorReducido: ResultadoReducido | null = null;
  let finalZonas: ResultadoFinalZonas | null = null;
  const desciende: string[] = [];
  const excluidos = new Set<string>(); // ya promovidos; no pueden descender ni entrar al Reducido

  let perdedorGranFinal: string | undefined;

  for (const regla of competicion.reglas.ascensos) {
    if (regla.tipo === 'final-zonas') {
      const resultado = resolverFinalZonas(competicion, tabla, equipos, jugadores, rng, partidos);
      if (resultado) {
        finalZonas = resultado;
        excluidos.add(resultado.ganador);
        ascendeDirecto.push(resultado.ganador);
        // El perdedor no juega las primeras rondas del Reducido: se excluye del
        // bracket inicial y entra directo cuando quedan 4 sobrevivientes.
        excluidos.add(resultado.perdedor);
        perdedorGranFinal = resultado.perdedor;
      }
    } else if (regla.tipo === 'directo') {
      const directos = resolverAscensoDirecto(competicion, tabla, regla, excluidos);
      directos.forEach((id) => excluidos.add(id));
      ascendeDirecto.push(...directos);
    } else if (regla.tipo === 'reducido') {
      const resultado = resolverReducido(
        competicion, tabla, regla, excluidos, partidos, equipos, jugadores, rng,
        competicion.flags, perdedorGranFinal,
      );
      if (resultado) {
        excluidos.add(resultado.campeon);
        asciendePorReducido = resultado;
      }
    }
    // 'promocion' no implementado en Fase 3
  }

  for (const regla of competicion.reglas.descensos) {
    if (regla.porZona && competicion.zonaEquipos && competicion.zonaEquipos.length > 0) {
      // Descenso simétrico: los últimos `cantidad` de CADA zona (por posición de zona).
      for (let z = 0; z < competicion.zonaEquipos.length; z++) {
        const filaZona = tabla
          .filter((f) => f.zona === z && !excluidos.has(f.equipoId))
          .sort((a, b) => a.posicion - b.posicion);
        const descensos = filaZona.slice(filaZona.length - regla.cantidad).map((f) => f.equipoId);
        desciende.push(...descensos);
      }
    } else if (regla.tipo === 'tabla-anual') {
      const tablaGeneral = tablaAnual(tabla);
      const candidatos = tablaGeneral.filter((f) => !excluidos.has(f.equipoId));
      const descensos = candidatos.slice(candidatos.length - regla.cantidad).map((f) => f.equipoId);
      desciende.push(...descensos);
    } else if (regla.tipo === 'directo') {
      // Últimos de la tabla general
      const tablaGeneral = tablaAnual(tabla);
      const descensos = tablaGeneral
        .filter((f) => !excluidos.has(f.equipoId))
        .slice(-regla.cantidad)
        .map((f) => f.equipoId);
      desciende.push(...descensos);
    }
    // 'promedios' no implementado en Fase 3 (requiere historial multi-temporada)
  }

  return { ascendeDirecto, asciendePorReducido, finalZonas, desciende };
}

/** Tabla general combinando todas las zonas, ordenada por puntos totales. */
function tablaAnual(tabla: FilaTabla[]): FilaTabla[] {
  // Merge: si un equipo aparece en varias zonas (no debería), sumamos stats
  const general = new Map<string, FilaTabla>();
  for (const fila of tabla) {
    const prev = general.get(fila.equipoId);
    if (!prev) {
      general.set(fila.equipoId, { ...fila, zona: -1, posicion: 0 });
    } else {
      prev.puntos += fila.puntos;
      prev.pj += fila.pj;
      prev.pg += fila.pg;
      prev.pe += fila.pe;
      prev.pp += fila.pp;
      prev.gf += fila.gf;
      prev.gc += fila.gc;
      prev.dg += fila.dg;
    }
  }
  const lista = Array.from(general.values());
  lista.sort((a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf);
  lista.forEach((f, i) => { f.posicion = i + 1; });
  return lista;
}

export function resolverAscensoDirecto(
  competicion: Competicion,
  tabla: FilaTabla[],
  regla: ReglaAscenso,
  excluidos: Set<string>,
): string[] {
  const directos: string[] = [];

  if (competicion.zonaEquipos && competicion.zonaEquipos.length > 0) {
    // En formato zonas, tomar los mejores de cada zona
    const cantPorZona = Math.max(1, Math.floor(regla.cantidad / competicion.zonaEquipos.length));
    for (let z = 0; z < competicion.zonaEquipos.length; z++) {
      const filaZona = tabla
        .filter((f) => f.zona === z && !excluidos.has(f.equipoId))
        .sort((a, b) => a.posicion - b.posicion);
      directos.push(...filaZona.slice(0, cantPorZona).map((f) => f.equipoId));
    }
  } else {
    const tablaGeneral = tablaAnual(tabla);
    const candidatos = tablaGeneral.filter((f) => !excluidos.has(f.equipoId));
    directos.push(...candidatos.slice(0, regla.cantidad).map((f) => f.equipoId));
  }

  return directos;
}

// ── Playoff LPF ──────────────────────────────────────────────────────────────

export function nombreRondaPlayoff(totalEquipos: number): string {
  if (totalEquipos <= 2) return 'Final';
  if (totalEquipos <= 4) return 'Semifinales';
  if (totalEquipos <= 8) return 'Cuartos de final';
  return 'Octavos de final';
}

/** Ganador de un partido único (penales incluidos; empate sin penales → local). */
function ganadorPartidoUnico(p: Partido): string {
  if (p.penalesLocal !== undefined && p.penalesVisitante !== undefined) {
    return p.penalesLocal > p.penalesVisitante ? p.localId : p.visitanteId;
  }
  return p.golesVisitante > p.golesLocal ? p.visitanteId : p.localId;
}

function simularPartidoPlayoff(
  localId: string,
  visitanteId: string,
  compId: string,
  fecha: number,
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  subTorneo: string,
): Partido {
  const p = simularPartidoReducido(localId, visitanteId, compId, fecha, equipos, jugadores, rng);
  return { ...p, subTorneo };
}

/**
 * Simula el playoff de un torneo Apertura o Clausura (LPF).
 *
 * Toma los mejores `playoffPorZona` equipos de cada zona (según la tabla del
 * sub-torneo recibido), los empareja en cross-bracket (1°A vs N°B, 1°B vs N°A,
 * 2°A vs (N-1)°B, etc.) y corre la eliminatoria en partido único.
 * El mejor clasificado es local en todas las rondas excepto la final (campo neutro).
 *
 * Las jornadas empiezan en el offset 1001 (Apertura) o 2001 (Clausura), según
 * el caller, avanzando 1 por cada ronda.
 */
export function resolverPlayoffLPF(
  competicion: Competicion,
  partidos: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  subTorneo: 'playoff-apertura' | 'playoff-clausura',
): ResultadoPlayoff {
  // ── Playoff ya jugado (flujo interactivo en temporada): leerlo, no re-simular ─
  // Los partidos con este subTorneo persisten en el save cuando el playoff se
  // disputó al cierre de la fase de zonas (gameStore). Se reconstruyen las
  // rondas por fecha para que campeón, etapas y premios salgan de lo jugado.
  const yaJugados = partidos
    .filter((p) => p.subTorneo === subTorneo && p.jugado)
    .sort((a, b) => a.fecha - b.fecha);
  if (yaJugados.length > 0) {
    const fechas = [...new Set(yaJugados.map((p) => p.fecha))].sort((a, b) => a - b);
    const rondas: PlayoffRonda[] = fechas.map((f) => {
      const ps = yaJugados.filter((p) => p.fecha === f);
      return {
        nombre: nombreRondaPlayoff(ps.length * 2),
        partidos: ps,
        ganadores: ps.map(ganadorPartidoUnico),
      };
    });
    let ultima = rondas[rondas.length - 1];
    // Defensa ante brackets incompletos (no debería pasar: cerrarTemporada exige
    // el playoff completo): si la última ronda no es la final, se continúa la
    // eliminatoria simulando desde los ganadores.
    while (ultima.ganadores.length > 1) {
      const pares: [string, string][] = [];
      for (let i = 0; i + 1 < ultima.ganadores.length; i += 2) {
        pares.push([ultima.ganadores[i], ultima.ganadores[i + 1]]);
      }
      const fechaSig = ultima.partidos[0].fecha + 1;
      const partidosRonda: Partido[] = [];
      const ganadores: string[] = [];
      for (const [localId, visitanteId] of pares) {
        const partido = simularPartidoPlayoff(
          localId, visitanteId, competicion.id, fechaSig, equipos, jugadores, rng, subTorneo,
        );
        partidosRonda.push(partido);
        yaJugados.push(partido);
        ganadores.push(
          partido.golesLocal > partido.golesVisitante ? localId :
          partido.golesVisitante > partido.golesLocal ? visitanteId :
          rng.next() < 0.5 ? localId : visitanteId,
        );
      }
      ultima = { nombre: nombreRondaPlayoff(pares.length * 2), partidos: partidosRonda, ganadores };
      rondas.push(ultima);
    }
    const campeon = ultima.ganadores[0];
    const finalPartido = ultima.partidos[0];
    const subcampeon = finalPartido.localId === campeon
      ? finalPartido.visitanteId
      : finalPartido.localId;
    return { campeon, subcampeon, partidos: yaJugados, rondas };
  }

  const N = competicion.configAperturaClausura?.playoffPorZona ?? 8;
  // Para la tabla de posiciones solo cuentan los partidos de fase de zonas del
  // torneo correspondiente (el caller puede pasar el listado completo).
  const subZonas = subTorneo === 'playoff-apertura' ? 'apertura' : 'clausura';
  const partidosZonas = partidos.filter((p) => p.subTorneo === subZonas);
  const tabla = calcularTabla(competicion, partidosZonas, rng);

  const zonaA = tabla
    .filter((f) => f.zona === 0)
    .sort((a, b) => a.posicion - b.posicion)
    .slice(0, N)
    .map((f) => f.equipoId);

  const zonaB = tabla
    .filter((f) => f.zona === 1)
    .sort((a, b) => a.posicion - b.posicion)
    .slice(0, N)
    .map((f) => f.equipoId);

  // Cross-bracket: [A[k] vs B[N-1-k], B[k] vs A[N-1-k]] para k = 0..N/2-1
  const primerRonda: [string, string][] = [];
  for (let k = 0; k < Math.floor(N / 2); k++) {
    if (zonaA[k] && zonaB[N - 1 - k]) primerRonda.push([zonaA[k], zonaB[N - 1 - k]]);
    if (zonaB[k] && zonaA[N - 1 - k]) primerRonda.push([zonaB[k], zonaA[N - 1 - k]]);
  }
  // Caso N impar o N=2 sin cubrir el último par
  if (N % 2 !== 0) {
    const mid = Math.floor(N / 2);
    if (zonaA[mid] && zonaB[mid]) primerRonda.push([zonaA[mid], zonaB[mid]]);
  }

  const todosPartidos: Partido[] = [];
  const todasRondas: PlayoffRonda[] = [];
  let rondaActual = primerRonda;
  let jornadaOffset = subTorneo === 'playoff-apertura' ? 1001 : 2001;

  while (rondaActual.length >= 1) {
    const esLaFinal = rondaActual.length === 1;
    const nombre = nombreRondaPlayoff(rondaActual.length * 2);
    const partidosRonda: Partido[] = [];
    const ganadores: string[] = [];

    for (const [localId, visitanteId] of rondaActual) {
      const partido = simularPartidoPlayoff(
        localId, visitanteId, competicion.id, jornadaOffset,
        equipos, jugadores, rng, subTorneo,
      );
      partidosRonda.push(partido);
      todosPartidos.push(partido);

      const ganador =
        partido.golesLocal > partido.golesVisitante ? localId :
        partido.golesVisitante > partido.golesLocal ? visitanteId :
        rng.next() < 0.5 ? localId : visitanteId;
      ganadores.push(ganador);
    }

    todasRondas.push({ nombre, partidos: partidosRonda, ganadores });
    if (esLaFinal) break;

    // Siguiente ronda: pares consecutivos de ganadores
    const sigRonda: [string, string][] = [];
    for (let i = 0; i + 1 < ganadores.length; i += 2) {
      sigRonda.push([ganadores[i], ganadores[i + 1]]);
    }
    rondaActual = sigRonda;
    jornadaOffset++;
  }

  const finalRonda = todasRondas[todasRondas.length - 1];
  const campeon = finalRonda.ganadores[0];
  const finalPartido = finalRonda.partidos[0];
  const subcampeon = finalPartido.localId === campeon
    ? finalPartido.visitanteId
    : finalPartido.localId;

  return { campeon, subcampeon, partidos: todosPartidos, rondas: todasRondas };
}

/**
 * Tabla anual combinada del formato apertura-clausura.
 * Solo cuenta partidos con subTorneo 'apertura' o 'clausura' (sin playoffs).
 * Combina ambas zonas en un ranking único.
 */
export function calcularTablaAnualLPF(
  competicion: Competicion,
  partidos: Partido[],
  rng?: Rng,
): FilaTabla[] {
  const partidosZona = partidos.filter(
    (p) => p.subTorneo === 'apertura' || p.subTorneo === 'clausura',
  );
  const tabla = calcularTabla(competicion, partidosZona, rng);
  return tablaAnual(tabla);
}

/**
 * Tabla de promedios (LPF): promedio de puntos por partido acumulado en las
 * últimas N temporadas (por defecto 3), incluyendo la actual.
 *
 * Solo cuenta partidos de fase de zonas ('apertura' | 'clausura').
 * El campo `puntos` de cada FilaTabla devuelve el promedio × 100 (entero)
 * para poder ordenar sin floats. El último de esta tabla es candidato al descenso.
 */
export function calcularTablaPromedios(
  competicion: Competicion,
  partidosActuales: Partido[],
  historialPromedios: Record<string, HistorialPromedios>,
  rng?: Rng,
): FilaTabla[] {
  const regla = competicion.reglas.descensos.find((d) => d.tipo === 'promedios');
  const N = regla?.temporadasAcumular ?? 3;

  const partidosZona = partidosActuales.filter(
    (p) => p.subTorneo === 'apertura' || p.subTorneo === 'clausura',
  );
  const tablaActual = calcularTabla(competicion, partidosZona, rng);

  // Mapa equipoId → stats de la temporada actual
  const statsActuales = new Map<string, { pts: number; pj: number }>();
  for (const fila of tablaActual) {
    const prev = statsActuales.get(fila.equipoId);
    if (!prev) {
      statsActuales.set(fila.equipoId, { pts: fila.puntos, pj: fila.pj });
    } else {
      prev.pts += fila.puntos;
      prev.pj += fila.pj;
    }
  }

  const resultado: FilaTabla[] = [];
  for (const equipoId of competicion.equipos) {
    const historico = historialPromedios[equipoId];
    // Últimas N-1 temporadas del historial
    const temporadasHist = (historico?.temporadas ?? []).slice(-(N - 1));
    const ptsHist = temporadasHist.reduce((s, t) => s + t.puntosZonas, 0);
    const pjHist = temporadasHist.reduce((s, t) => s + t.pjZonas, 0);

    const actual = statsActuales.get(equipoId) ?? { pts: 0, pj: 0 };
    const ptsTotal = ptsHist + actual.pts;
    const pjTotal = pjHist + actual.pj;
    const promedio100 = pjTotal > 0 ? Math.round((ptsTotal / pjTotal) * 100) : 0;

    // Tomar la fila de la tabla actual como base y reemplazar puntos por el promedio
    const filaBase = tablaActual.find((f) => f.equipoId === equipoId) ?? {
      equipoId,
      zona: competicion.zonaEquipos?.findIndex((z) => z.includes(equipoId)) ?? -1,
      puntos: 0, pj: actual.pj, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, dg: 0, posicion: 0,
    };
    resultado.push({ ...filaBase, puntos: promedio100 });
  }

  resultado.sort((a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf);
  resultado.forEach((f, i) => { f.posicion = i + 1; });
  return resultado;
}

function resolverReducido(
  competicion: Competicion,
  tabla: FilaTabla[],
  regla: ReglaAscenso,
  excluidos: Set<string>,
  partidos: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
  flags?: Record<string, ValorFlag>,
  entraEnSemis?: string,
): ResultadoReducido | null {
  // Si ya existen partidos del Reducido interactivo (fecha >= 1001, subTorneo='reducido'),
  // determinar el campeón a partir de ellos en lugar de re-simular.
  const reducidoJugados = partidos.filter(
    (p) => p.subTorneo === 'reducido' && p.fecha >= 1001 && p.jugado,
  );
  if (reducidoJugados.length > 0) {
    const sorted = [...reducidoJugados].sort((a, b) => b.fecha - a.fecha);
    const final = sorted[0];
    let campeon: string;
    if (final.penalesLocal !== undefined && final.penalesVisitante !== undefined) {
      campeon = final.penalesLocal > final.penalesVisitante ? final.localId : final.visitanteId;
    } else if (final.golesLocal > final.golesVisitante) {
      campeon = final.localId;
    } else if (final.golesVisitante > final.golesLocal) {
      campeon = final.visitanteId;
    } else {
      campeon = rng.next() < 0.5 ? final.localId : final.visitanteId;
    }
    return { campeon, partidos: reducidoJugados };
  }

  const totalParticipantes = regla.participantes ?? 16;
  const participantes: string[] = [];

  if (competicion.zonaEquipos && competicion.zonaEquipos.length > 0) {
    // Tomar los mejores por zona y entremezclar (seed 1 zona A, seed 1 zona B, seed 2 A, 2 B …)
    const porZona: string[][] = [];
    for (let z = 0; z < competicion.zonaEquipos.length; z++) {
      const elegibles = tabla
        .filter((f) => f.zona === z && !excluidos.has(f.equipoId))
        .sort((a, b) => a.posicion - b.posicion)
        .map((f) => f.equipoId);
      porZona.push(elegibles);
    }
    const maxPorZona = Math.ceil(totalParticipantes / porZona.length);
    for (let k = 0; k < maxPorZona; k++) {
      for (const zona of porZona) {
        if (zona[k] && participantes.length < totalParticipantes) {
          participantes.push(zona[k]);
        }
      }
    }
  } else {
    const tablaGeneral = tablaAnual(tabla);
    tablaGeneral
      .filter((f) => !excluidos.has(f.equipoId))
      .slice(0, totalParticipantes)
      .forEach((f) => participantes.push(f.equipoId));
  }

  if (participantes.length < 2) return null;

  return simularReducido(participantes, competicion.id, equipos, jugadores, rng, flags, entraEnSemis);
}

// ── Reducido interactivo ──────────────────────────────────────────────────────

/**
 * Obtiene los participantes del Reducido en orden de semilla, rellenado a
 * potencia de 2 con '__bye__'. No simula nada; solo calcula el ranking.
 */
export function obtenerParticipantesReducido(
  competicion: Competicion,
  tabla: FilaTabla[],
  regla: ReglaAscenso,
  excluidos: Set<string>,
): string[] {
  const totalParticipantes = regla.participantes ?? 16;
  const participantes: string[] = [];

  if (competicion.zonaEquipos && competicion.zonaEquipos.length > 0) {
    const porZona: string[][] = [];
    for (let z = 0; z < competicion.zonaEquipos.length; z++) {
      const elegibles = tabla
        .filter((f) => f.zona === z && !excluidos.has(f.equipoId))
        .sort((a, b) => a.posicion - b.posicion)
        .map((f) => f.equipoId);
      porZona.push(elegibles);
    }
    const maxPorZona = Math.ceil(totalParticipantes / porZona.length);
    for (let k = 0; k < maxPorZona; k++) {
      for (const zona of porZona) {
        if (zona[k] && participantes.length < totalParticipantes) {
          participantes.push(zona[k]);
        }
      }
    }
  } else {
    const tg = tablaAnual(tabla);
    tg.filter((f) => !excluidos.has(f.equipoId))
      .slice(0, totalParticipantes)
      .forEach((f) => participantes.push(f.equipoId));
  }

  // Rellenar a potencia de 2 con byes
  const pot2 = Math.pow(2, Math.ceil(Math.log2(Math.max(participantes.length, 2))));
  while (participantes.length < pot2) participantes.push('__bye__');
  return participantes;
}

/**
 * Genera los Partido (no jugados) para una ronda de bracket (Reducido o
 * playoff LPF). Los byes se resuelven sin generar partido; se devuelven en
 * `avancesDirectos`. Los partidos llevan el `subTorneo` indicado
 * ('reducido' por defecto).
 */
export function generarPartidosRondaReducido(
  participantes: string[],
  compId: string,
  rondaNum: number,
  subTorneo = 'reducido',
): { partidos: Partido[]; avancesDirectos: string[] } {
  const n = participantes.length;
  const partidos: Partido[] = [];
  const avancesDirectos: string[] = [];

  for (let i = 0; i < n / 2; i++) {
    const semillaAlta = participantes[i];
    const semillaBaja = participantes[n - 1 - i];
    if (semillaBaja === '__bye__') {
      avancesDirectos.push(semillaAlta);
    } else if (semillaAlta === '__bye__') {
      avancesDirectos.push(semillaBaja);
    } else {
      partidos.push({
        id: generarId(),
        competicionId: compId,
        fecha: rondaNum,
        localId: semillaAlta,
        visitanteId: semillaBaja,
        jugado: false,
        golesLocal: 0,
        golesVisitante: 0,
        eventos: [],
        subTorneo,
      });
    }
  }
  return { partidos, avancesDirectos };
}

/** Simula una tanda de penales: 3-5 goles por lado, nunca iguales. */
export function simularPenales(rng: Rng): [number, number] {
  let a: number, b: number;
  do {
    a = 3 + Math.floor(rng.next() * 3);
    b = 3 + Math.floor(rng.next() * 3);
  } while (a === b);
  return [a, b];
}
