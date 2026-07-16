// Motor de temporada — GDD §7.
// Coordina la simulación jornada a jornada y la resolución al final de la
// temporada. Llama al matchEngine para cada partido; no tiene lógica propia
// de reglas (eso es del tournamentEngine y la config).

import type { CampeonHistorico, Competicion, Equipo, Jugador, MensajeInbox, Partido, Posicion, ResultadoPlayoff, SaveGame, TemporadaPromedios } from '../domain/types';
import { mensajePlayoffEtapa, type EtapaPlayoff } from './mensajesEngine';
import { calcularPremioPlayoff, calcularPremioLiga } from './financeEngine';
import { crearRng, type Rng } from './rng';
import { simularPartido, elegirOnce, type AlineacionEquipo } from './matchEngine';
import {
  resolverFinTemporada as resolverFinTemporadaTorneo,
  generarFixture,
  resolverPlayoffLPF,
  calcularTablaAnualLPF,
  calcularTablaPromedios,
  type ResultadoReducido,
  type ResultadoFinalZonas,
} from './tournamentEngine';
import { progresarJugador } from './progressionEngine';
import { generarCantera, esPromesa, nombreProcedural, nombreProceduralRegion } from './youthEngine';
import { cargarCalibracion } from '../data/loader';
import { esEquipoExterior } from '../domain/categorias';
import { LIGAS_TOP, nombreLiga } from '../domain/ligas';
import { generarAtributos, calcularMedia } from '../data/proceduralGen';
import { valorDesdeMedia } from './progressionEngine';

/** Resultado de simular una jornada completa. */
export interface ResultadoJornada {
  partidosJugados: Partido[];
}

/**
 * Simula todos los partidos de una jornada específica.
 * Los partidos de Quilmes (esControladoPorJugador) también se simulan aquí;
 * en Fase 4 la UI los reemplazará por la alineación manual del jugador.
 */
export function avanzarJornada(
  jornada: number,
  fixture: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
): ResultadoJornada {
  const partidosJornada = fixture.filter((p) => p.fecha === jornada && !p.jugado);
  const jugados: Partido[] = [];

  for (const partido of partidosJornada) {
    const plantelLocal = (equipos[partido.localId]?.jugadores ?? [])
      .map((id) => jugadores[id])
      .filter(Boolean);
    const plantelVisitante = (equipos[partido.visitanteId]?.jugadores ?? [])
      .map((id) => jugadores[id])
      .filter(Boolean);

    const titularesLocal = elegirOnce(plantelLocal);
    const titularesVisitante = elegirOnce(plantelVisitante);

    if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
      // Forfait (plantel insuficiente): 0-3 contra quien no tiene plantel
      jugados.push({
        ...partido,
        jugado: true,
        golesLocal: titularesLocal.length < 11 ? 0 : 3,
        golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
      });
      continue;
    }

    const alineLocal: AlineacionEquipo = {
      equipo: equipos[partido.localId],
      titulares: titularesLocal,
    };
    const alineVisitante: AlineacionEquipo = {
      equipo: equipos[partido.visitanteId],
      titulares: titularesVisitante,
    };

    const simulado = simularPartido({
      id: partido.id,
      competicionId: partido.competicionId,
      fecha: partido.fecha,
      local: alineLocal,
      visitante: alineVisitante,
      rng,
    });
    // simularPartido arma el Partido desde cero: preservar el subTorneo del
    // fixture (apertura/clausura/etc.) o las tablas por torneo quedan vacías.
    jugados.push(partido.subTorneo ? { ...simulado, subTorneo: partido.subTorneo } : simulado);
  }

  return { partidosJugados: jugados };
}

/**
 * Simula toda la temporada: itera todas las jornadas del fixture y devuelve
 * la lista completa de partidos jugados. Útil para tests y para que la IA
 * avance temporadas cuando Quilmes no está en juego.
 */
export function simularTemporada(
  _competicion: Competicion,
  fixture: Partido[],
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  rng: Rng,
): Partido[] {
  const jornadasMax = Math.max(...fixture.map((p) => p.fecha), 0);
  const resultado: Partido[] = [];

  for (let j = 1; j <= jornadasMax; j++) {
    const { partidosJugados } = avanzarJornada(j, fixture, equipos, jugadores, rng);
    resultado.push(...partidosJugados);
  }

  return resultado;
}

// ── Fin de temporada y avance ─────────────────────────────────────────────────

export interface ResultadoFinTemporada {
  /** Ids de equipos que ascienden (directo + campeón del Reducido). */
  ascienden: string[];
  /** Ids de equipos que descienden. */
  descienden: string[];
  /** Resultado de la Gran Final entre los primeros de zona, si la hubo. */
  finalZonas: ResultadoFinalZonas | null;
  /**
   * Campeones del formato apertura-clausura (solo si la competición es LPF).
   * Los usa la clasificación a copas internacionales (copaEngine).
   */
  lpf?: { campeonApertura: string; campeonClausura: string; campeonLiga: string };
  save: SaveGame;
}

// ── Formato apertura-clausura (LPF) ──────────────────────────────────────────

export interface ResultadoFinTemporadaLPF {
  ascienden: string[];
  descienden: string[];
  campeonApertura: string;
  campeonClausura: string;
  campeonLiga: string;
  playoffApertura: ResultadoPlayoff;
  playoffClausura: ResultadoPlayoff;
  save: SaveGame;
}

/**
 * Determina qué etapas del playoff LPF alcanzó un equipo (ganando rondas).
 * Devuelve ['clasificado', 'octavos', 'cuartos', ...] según hasta dónde llegó.
 */
function etapasAlcanzadasPlayoff(
  playoff: ResultadoPlayoff,
  equipoId: string,
): EtapaPlayoff[] {
  const etapas: EtapaPlayoff[] = [];
  const enPlayoff = playoff.partidos.some(
    (p) => p.localId === equipoId || p.visitanteId === equipoId,
  );
  if (!enPlayoff) return etapas;

  etapas.push('clasificado');

  const nRondas = playoff.rondas.length;
  const MAPA: EtapaPlayoff[] = ['octavos', 'cuartos', 'semifinal', 'campeon'];
  const mapRonda = MAPA.slice(MAPA.length - nRondas);

  for (let i = 0; i < playoff.rondas.length; i++) {
    if (playoff.rondas[i].ganadores.includes(equipoId)) {
      const etapa = mapRonda[i];
      if (etapa) etapas.push(etapa);
    } else break;
  }

  return etapas;
}

/**
 * Resuelve el cierre de temporada para el formato 'apertura-clausura' (LPF).
 *
 * Pasos:
 *  a. Playoff Apertura → campeonApertura
 *  b. Playoff Clausura → campeonClausura
 *  c. Tabla anual combinada (zonas, sin playoffs) → campeonLiga (1°) y descenso directo
 *  d. Tabla de promedios → descenso por promedios
 *  e. Registra campeonesHistoricos (apertura, clausura, liga)
 *  f. Actualiza historialPromedios con la temporada actual
 *  g. Añade partidos de playoff al save
 *  h. Actualiza categoriaActual de los que descienden/ascienden
 *
 * Función pura: no muta el save recibido.
 */
export function resolverFinTemporadaLPF(
  save: SaveGame,
  competicionId: string,
  rng: Rng,
): ResultadoFinTemporadaLPF {
  const comp = save.competiciones[competicionId];
  if (!comp) {
    return {
      ascienden: [], descienden: [],
      campeonApertura: '', campeonClausura: '', campeonLiga: '',
      playoffApertura: { campeon: '', subcampeon: '', partidos: [], rondas: [] },
      playoffClausura: { campeon: '', subcampeon: '', partidos: [], rondas: [] },
      save,
    };
  }

  const todos = Object.values(save.partidos).filter((p) => p.competicionId === competicionId);

  // ¿Los playoffs ya se jugaron durante la temporada (flujo interactivo)?
  // En ese caso resolverPlayoffLPF los LEE en lugar de re-simular, y los
  // mensajes de etapa ya se vivieron en vivo (no se duplican al cierre).
  const playoffsPrejugados = todos.some(
    (p) => (p.subTorneo === 'playoff-apertura' || p.subTorneo === 'playoff-clausura') && p.jugado,
  );

  // a. Playoff Apertura (se pasa el listado completo: resolverPlayoffLPF filtra
  //    la fase de zonas para la tabla y detecta playoffs ya jugados)
  const playoffApertura = resolverPlayoffLPF(
    comp, todos, save.equipos, save.jugadores, rng, 'playoff-apertura',
  );
  const campeonApertura = playoffApertura.campeon;

  // b. Playoff Clausura
  const playoffClausura = resolverPlayoffLPF(
    comp, todos, save.equipos, save.jugadores, rng, 'playoff-clausura',
  );
  const campeonClausura = playoffClausura.campeon;

  // c. Tabla anual combinada
  const tablaAnual = calcularTablaAnualLPF(comp, todos, rng);
  const campeonLiga = tablaAnual[0]?.equipoId ?? '';

  // d. Tabla de promedios
  const tablaPromedios = calcularTablaPromedios(comp, todos, save.historialPromedios, rng);

  // e-f. Ascensos y descensos
  const ascienden: string[] = [];
  const descienden: string[] = [];

  for (const regla of comp.reglas.ascensos) {
    if (regla.tipo === 'directo') {
      const candidatos = tablaAnual.filter((f) => !ascienden.includes(f.equipoId));
      ascienden.push(...candidatos.slice(0, regla.cantidad).map((f) => f.equipoId));
    }
  }

  const yaDescienden = new Set<string>();
  for (const regla of comp.reglas.descensos) {
    if (regla.tipo === 'directo' || regla.tipo === 'tabla-anual') {
      const candidatos = tablaAnual.filter((f) => !yaDescienden.has(f.equipoId));
      candidatos.slice(-regla.cantidad).forEach((f) => {
        yaDescienden.add(f.equipoId);
        descienden.push(f.equipoId);
      });
    } else if (regla.tipo === 'promedios') {
      const candidatos = tablaPromedios.filter((f) => !yaDescienden.has(f.equipoId));
      candidatos.slice(-regla.cantidad).forEach((f) => {
        yaDescienden.add(f.equipoId);
        descienden.push(f.equipoId);
      });
    }
  }

  // g. Registrar campeonesHistoricos
  const reglaPromedios = comp.reglas.descensos.find((d) => d.tipo === 'promedios');
  const nTemporadas = reglaPromedios?.temporadasAcumular ?? 3;

  const nuevosCampeones: CampeonHistorico[] = [
    ...(save.campeonesHistoricos ?? []),
    { temporada: save.temporadaActual, competicionId: comp.id, competicionNombre: comp.nombre, equipoId: campeonApertura, tipo: 'apertura' },
    { temporada: save.temporadaActual, competicionId: comp.id, competicionNombre: comp.nombre, equipoId: campeonClausura, tipo: 'clausura' },
    { temporada: save.temporadaActual, competicionId: comp.id, competicionNombre: comp.nombre, equipoId: campeonLiga, tipo: 'liga' },
  ];

  // h. Actualizar historialPromedios (usa tabla anual para pts/pj de zonas)
  const nuevoHistorial = { ...(save.historialPromedios ?? {}) };
  for (const fila of tablaAnual) {
    const temporadaNueva: TemporadaPromedios = {
      temporada: save.temporadaActual,
      puntosZonas: fila.puntos,
      pjZonas: fila.pj,
    };
    const histExistente = nuevoHistorial[fila.equipoId]?.temporadas ?? [];
    nuevoHistorial[fila.equipoId] = {
      temporadas: [...histExistente, temporadaNueva].slice(-nTemporadas),
    };
  }

  // i. Añadir partidos de playoff al save
  const nuevosPartidos = { ...save.partidos };
  for (const p of [...playoffApertura.partidos, ...playoffClausura.partidos]) {
    nuevosPartidos[p.id] = p;
  }

  // j. Actualizar categoriaActual
  const nuevosEquipos = { ...save.equipos };
  for (const id of ascienden) {
    if (nuevosEquipos[id]) {
      nuevosEquipos[id] = { ...nuevosEquipos[id], categoriaActual: comp.ascenderA ?? comp.id };
    }
  }
  for (const id of descienden) {
    if (nuevosEquipos[id]) {
      nuevosEquipos[id] = { ...nuevosEquipos[id], categoriaActual: comp.descenderA ?? comp.id };
    }
  }

  // Palmares del club del jugador
  const quilmesId = save.clubJugador;
  const nuevoPalmares = [...save.palmares];
  if (campeonLiga === quilmesId) {
    nuevoPalmares.push({ temporada: save.temporadaActual, logro: `Campeón de Liga (${save.temporadaActual})` });
  }
  if (campeonApertura === quilmesId) {
    nuevoPalmares.push({ temporada: save.temporadaActual, logro: `Campeón Torneo Apertura (${save.temporadaActual})` });
  }
  if (campeonClausura === quilmesId) {
    nuevoPalmares.push({ temporada: save.temporadaActual, logro: `Campeón Torneo Clausura (${save.temporadaActual})` });
  }

  // k. Efectos económicos, reputación, moral y mensajes — solo si Quilmes está en esta comp
  const quilmesEnComp = comp.equipos.includes(quilmesId);
  let nuevosJugadores = save.jugadores;
  let nuevaBandeja: MensajeInbox[] = save.bandejaEntrada;

  if (quilmesEnComp) {
    // Etapas alcanzadas
    const etapasA = etapasAlcanzadasPlayoff(playoffApertura, quilmesId);
    const etapasC = etapasAlcanzadasPlayoff(playoffClausura, quilmesId);

    // Premios económicos
    const premioAp = calcularPremioPlayoff(etapasA);
    const premioCl = calcularPremioPlayoff(etapasC);
    const posAnual = tablaAnual.find((f) => f.equipoId === quilmesId)?.posicion ?? tablaAnual.length;
    const premioLiga = calcularPremioLiga(posAnual);

    // Deltas de reputación y moral
    let repDelta = 0;
    let moralDelta = 0;
    if (etapasA.includes('clasificado')) { repDelta += 2; moralDelta += 5; }
    if (etapasC.includes('clasificado')) { repDelta += 2; moralDelta += 5; }
    const rondasA = etapasA.filter((e) => e !== 'clasificado' && e !== 'campeon').length;
    const rondasC = etapasC.filter((e) => e !== 'clasificado' && e !== 'campeon').length;
    moralDelta += (rondasA + rondasC) * 3;
    if (etapasA.includes('campeon')) { repDelta += 8; moralDelta += 15; }
    if (etapasC.includes('campeon')) { repDelta += 8; moralDelta += 15; }
    const quilmesDescendio = descienden.includes(quilmesId);
    if (quilmesDescendio) { repDelta -= 10; moralDelta -= 20; }

    // Aplicar a Quilmes
    const clubQ = nuevosEquipos[quilmesId];
    if (clubQ) {
      nuevosEquipos[quilmesId] = {
        ...clubQ,
        presupuesto: clubQ.presupuesto + premioAp + premioCl + premioLiga,
        reputacion: Math.min(100, Math.max(0, clubQ.reputacion + repDelta)),
      };
    }

    // Moral del plantel
    if (moralDelta !== 0) {
      nuevosJugadores = { ...save.jugadores };
      for (const jId of (nuevosEquipos[quilmesId]?.jugadores ?? [])) {
        const j = nuevosJugadores[jId];
        if (j) {
          nuevosJugadores[jId] = {
            ...j,
            moral: Math.min(100, Math.max(0, j.moral + moralDelta)),
          };
        }
      }
    }

    // Mensajes para la bandeja. Si los playoffs se jugaron en vivo durante la
    // temporada, las etapas ya se contaron partido a partido: no se repiten acá
    // (los premios/reputación/moral sí se liquidan al cierre, una sola vez).
    const msgs: MensajeInbox[] = [];
    if (!playoffsPrejugados) {
      for (const etapa of etapasA) {
        const m = mensajePlayoffEtapa(save, etapa, true, 'apertura');
        if (m) msgs.push(m);
      }
      for (const etapa of etapasC) {
        const m = mensajePlayoffEtapa(save, etapa, true, 'clausura');
        if (m) msgs.push(m);
      }
    }
    if (quilmesDescendio) {
      const m = mensajePlayoffEtapa(save, 'descenso', true);
      if (m) msgs.push(m);
    } else {
      const m = mensajePlayoffEtapa(save, 'permanencia', true);
      if (m) msgs.push(m);
    }
    if (campeonLiga === quilmesId) {
      const m = mensajePlayoffEtapa(save, 'campeon-liga', true);
      if (m) msgs.push(m);
    }
    nuevaBandeja = [...save.bandejaEntrada, ...msgs];
  }

  return {
    ascienden,
    descienden,
    campeonApertura,
    campeonClausura,
    campeonLiga,
    playoffApertura,
    playoffClausura,
    save: {
      ...save,
      equipos: nuevosEquipos,
      jugadores: nuevosJugadores,
      partidos: nuevosPartidos,
      campeonesHistoricos: nuevosCampeones,
      historialPromedios: nuevoHistorial,
      palmares: nuevoPalmares,
      bandejaEntrada: nuevaBandeja,
    },
  };
}

/**
 * True si el club del jugador disputó la final del Reducido y la perdió. La
 * final es el último partido del bracket (eliminación directa, GDD §6). Se usa
 * para llevar la flag `finalesPerdidas`, disparador de "la bruja" (GDD §9.2).
 */
export function quilmesPerdioFinalReducido(
  reducido: ResultadoReducido | null,
  quilmesId: string,
): boolean {
  if (!reducido || reducido.partidos.length === 0) return false;
  const final = reducido.partidos[reducido.partidos.length - 1];
  const jugoFinal = final.localId === quilmesId || final.visitanteId === quilmesId;
  return jugoFinal && reducido.campeon !== quilmesId;
}

/**
 * Resuelve los ascensos/descensos de una competición y actualiza el save:
 * - Cambia equipo.categoriaActual de los equipos movidos.
 * - Registra el logro en save.palmares si el club del jugador asciende.
 * - Añade los partidos del Reducido al save (historial).
 * - Incrementa la flag `finalesPerdidas` si Quilmes perdió la final del Reducido.
 *
 * Función pura: no muta el save recibido.
 */
export function resolverFinTemporada(
  save: SaveGame,
  competicionId: string,
  rng: Rng,
): ResultadoFinTemporada {
  const comp = save.competiciones[competicionId];
  if (!comp) return { ascienden: [], descienden: [], finalZonas: null, save };

  // Formato apertura-clausura (LPF): flujo propio con playoffs por torneo
  if (comp.formato === 'apertura-clausura') {
    const res = resolverFinTemporadaLPF(save, competicionId, rng);
    return {
      ascienden: res.ascienden,
      descienden: res.descienden,
      finalZonas: null,
      lpf: {
        campeonApertura: res.campeonApertura,
        campeonClausura: res.campeonClausura,
        campeonLiga: res.campeonLiga,
      },
      save: res.save,
    };
  }

  const partidosComp = Object.values(save.partidos).filter(
    (p) => p.competicionId === competicionId,
  );

  const resultado = resolverFinTemporadaTorneo(
    comp, partidosComp, save.equipos, save.jugadores, rng,
  );

  const ascienden = [
    ...resultado.ascendeDirecto,
    ...(resultado.asciendePorReducido ? [resultado.asciendePorReducido.campeon] : []),
  ];
  const descienden = resultado.desciende;

  const nuevosEquipos = { ...save.equipos };

  for (const id of ascienden) {
    if (nuevosEquipos[id]) {
      nuevosEquipos[id] = {
        ...nuevosEquipos[id],
        categoriaActual: comp.ascenderA ?? comp.id,
      };
    }
  }

  for (const id of descienden) {
    if (nuevosEquipos[id]) {
      nuevosEquipos[id] = {
        ...nuevosEquipos[id],
        categoriaActual: comp.descenderA ?? comp.id,
      };
    }
  }

  const quilmesId = save.clubJugador;
  const nuevoPalmares = [...save.palmares];
  if (ascienden.includes(quilmesId)) {
    nuevoPalmares.push({
      temporada: save.temporadaActual,
      logro: `Ascenso a ${comp.ascenderA ?? 'categoría superior'} (${save.temporadaActual})`,
    });
  }

  // Incluir partidos del Reducido y de la Gran Final en el save para historial
  const partidos = { ...save.partidos };
  for (const p of resultado.asciendePorReducido?.partidos ?? []) {
    partidos[p.id] = p;
  }
  if (resultado.finalZonas) {
    partidos[resultado.finalZonas.partido.id] = resultado.finalZonas.partido;
  }

  // Final del Reducido perdida por Quilmes → suma a finalesPerdidas (GDD §9.2)
  let flags = save.flags;
  if (quilmesPerdioFinalReducido(resultado.asciendePorReducido, quilmesId)) {
    flags = { ...flags, finalesPerdidas: Number(flags.finalesPerdidas ?? 0) + 1 };
  }

  return {
    ascienden,
    descienden,
    finalZonas: resultado.finalZonas,
    save: { ...save, equipos: nuevosEquipos, palmares: nuevoPalmares, partidos, flags },
  };
}

// ── Cierre multi-competición ───────────────────────────────────────────────────

export interface ResultadoCierre {
  save: SaveGame;
  /** Resultado por competición (clave = comp.id al momento del cierre). */
  resultados: Record<string, ResultadoFinTemporada>;
}

/**
 * Resuelve TODAS las competiciones al cierre de temporada, de menor a mayor
 * nivel (bottom-up), de modo que los ascensos de la B se reflejen antes de
 * resolver la A.  Función pura.
 */
export function resolverCierreTemporada(save: SaveGame, rng: Rng): ResultadoCierre {
  const resultados: Record<string, ResultadoFinTemporada> = {};

  // Mayor nivel numérico = categoría inferior → procesar primero
  const comps = Object.values(save.competiciones).sort((a, b) => b.nivel - a.nivel);

  let saveActual = save;
  for (const comp of comps) {
    const resultado = resolverFinTemporada(saveActual, comp.id, rng);
    resultados[comp.id] = resultado;
    saveActual = resultado.save;
  }

  return { save: saveActual, resultados };
}

// ── Plantel procedural para equipos que ascienden desde el pool B/Federal ────

const PLANTILLA_B: { pos: Posicion; cantidad: number }[] = [
  { pos: 'ARQ', cantidad: 2 },
  { pos: 'DEF', cantidad: 6 },
  { pos: 'MED', cantidad: 6 },
  { pos: 'DEL', cantidad: 5 },
];

/**
 * Genera un plantel de 19 jugadores procedurales para un equipo B/Federal que
 * acaba de ascender al Nacional. Usa calibración 'nacional' con media objetivo
 * 58-65 (algo por debajo de los equipos nacionales consolidados).
 */
function generarPlantelBNacional(
  equipoId: string,
  temporada: number,
  rng: Rng,
): Jugador[] {
  const perfil = cargarCalibracion('nacional');
  const jugadores: Jugador[] = [];
  let dorsal = 1;

  for (const { pos, cantidad } of PLANTILLA_B) {
    for (let i = 0; i < cantidad; i++) {
      const ratingObjetivo = Math.round(57 + rng.next() * 9); // 57-65
      const atributos = generarAtributos({ posicion: pos, perfil, rng, ratingObjetivo });
      const media = calcularMedia(pos, atributos);
      const edad = 19 + Math.floor(rng.next() * 12); // 19-30

      jugadores.push({
        id: `${equipoId}-b${temporada}-${pos.toLowerCase()}-${i}`,
        nombre: nombreProcedural(rng),
        posicion: pos,
        edad,
        dorsal: dorsal++,
        nacionalidad: 'ARG',
        atributos,
        moral: 70,
        condicionFisica: 100,
        lesionado: { activa: false, semanasRestantes: 0 },
        contrato: {
          salarioSemanal: Math.max(200, Math.round(media * 7)),
          expiraTemporada: temporada + rng.int(1, 3),
        },
        valorMercado: Math.round(valorDesdeMedia(media) * 0.65),
        statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
        esStatGenerado: true,
      });
    }
  }

  return jugadores;
}

/**
 * Repara planteles domésticos vacíos o cortos: todo equipo que sea miembro de
 * una competición (comp.equipos) y tenga menos de 11 jugadores recibe un plantel
 * procedural. Es la red de seguridad contra los forfaits automáticos (0-3): un
 * equipo del pool B/Federal que llegó a una categoría sin plantel (bug de saves
 * viejos, o promociones por reestructuración que no generaban jugadores) hacía
 * que su rival —incluido Quilmes— "tirara el resultado directo" sin jugar.
 *
 * Solo toca equipos que EFECTIVAMENTE juegan una competición; los equipos del
 * pool (que no están en ninguna comp.equipos) siguen con plantel vacío hasta que
 * asciendan, como es esperado. El exterior se regenera aparte y se ignora acá.
 *
 * Muta `equipos` y `jugadores` en el lugar (copias ya clonadas por el caller).
 * Devuelve los ids de equipos reparados.
 */
export function repararPlantelesVacios(
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  competiciones: Record<string, Competicion>,
  temporada: number,
  rng: Rng,
): string[] {
  const reparados: string[] = [];
  const miembros = new Set<string>();
  for (const comp of Object.values(competiciones)) {
    for (const id of comp.equipos) miembros.add(id);
  }

  for (const id of miembros) {
    const eq = equipos[id];
    if (!eq || esEquipoExterior(eq.categoriaActual)) continue;
    const conJugadores = eq.jugadores.filter((jId) => jugadores[jId]).length;
    if (conJugadores >= 11) continue;

    const plantel = generarPlantelBNacional(id, temporada, rng);
    for (const j of plantel) jugadores[j.id] = j;
    equipos[id] = { ...eq, jugadores: [...eq.jugadores.filter((jId) => jugadores[jId]), ...plantel.map((j) => j.id)] };
    reparados.push(id);
  }

  return reparados;
}

// ── Mundo exterior: campeones y regeneración de planteles (Sesión 6) ─────────

/** Media "titular" (top-11) de un plantel, para ponderar campeones del exterior. */
function mediaTitular(equipo: Equipo, jugadores: Record<string, Jugador>): number {
  const medias = equipo.jugadores
    .map((id) => jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .map((j) => calcularMedia(j.posicion, j.atributos))
    .sort((a, b) => b - a);
  if (medias.length === 0) return 0;
  const top = medias.slice(0, 11);
  return top.reduce((s, m) => s + m, 0) / top.length;
}

/**
 * Temperatura del softmax que pondera al campeón por media de plantel. Las medias
 * "titular" del exterior están comprimidas (~74-84), así que un exponente sobre la
 * media cruda casi no favorece a los grandes (Everton campeón de Premier). Con un
 * softmax `exp((media - maxMedia)/TAU)` y TAU bajo el título va casi siempre a un
 * club top, dejando lugar a alguna sorpresa. Las medias titular del exterior están
 * MUY comprimidas (Premier real: 77.5-83.8 en 20 clubes), por eso TAU=1.5: así los
 * top-3 se llevan ~60% de los títulos y una sorpresa tipo Everton cae a <1%.
 */
const TAU_CAMPEON = 1.5;

/**
 * Corona un campeón por cada liga del exterior (color, sin partidos): elige con
 * probabilidad ponderada por la media de plantel (rng con seed del save).
 *
 * IMPORTANTE: no hay `Competicion` asociada. El `competicionId` resultante es
 * "exterior-<liga>", que NUNCA coincide con un `competicion.id` real. Por eso
 * las pantallas de historia leen solo `competicionNombre`/`equipoId` guardados
 * y jamás resuelven `save.competiciones[competicionId]` (verificado en Sesión 6:
 * CampeonesHistoricos.tsx usa el nombre guardado y busca el equipo en
 * save.equipos, donde los clubes del exterior SÍ existen).
 */
export function coronarCampeonesExterior(
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  temporada: number,
  rng: Rng,
  ligasExcluidas?: Set<string>,
): CampeonHistorico[] {
  const porLiga = new Map<string, Equipo[]>();
  for (const eq of Object.values(equipos)) {
    if (!esEquipoExterior(eq.categoriaActual) || !eq.liga) continue;
    // Ligas excluidas: ej. cuando Quilmes ganó la Libertadores/Sudamericana esta
    // temporada, el campeón real ya está en campeonesHistoricos (tipo 'copa') y
    // no debe coronarse otro "de color" para el mismo torneo y año.
    if (ligasExcluidas?.has(eq.liga)) continue;
    const arr = porLiga.get(eq.liga) ?? [];
    arr.push(eq);
    porLiga.set(eq.liga, arr);
  }

  const campeones: CampeonHistorico[] = [];
  // Orden estable de ligas y de clubes → el rng es reproducible con la seed.
  for (const liga of [...porLiga.keys()].sort()) {
    const clubes = [...porLiga.get(liga)!].sort((a, b) => a.id.localeCompare(b.id));
    const medias = clubes.map((c) => mediaTitular(c, jugadores));
    const maxMedia = Math.max(...medias);
    const pesos = medias.map((m) => Math.exp((m - maxMedia) / TAU_CAMPEON));
    const total = pesos.reduce((a, b) => a + b, 0);
    if (total <= 0) continue;

    let r = rng.next() * total;
    let ganador = clubes[0];
    for (let i = 0; i < clubes.length; i++) {
      r -= pesos[i];
      if (r <= 0) {
        ganador = clubes[i];
        break;
      }
    }

    campeones.push({
      temporada,
      competicionId: `exterior-${liga}`,
      competicionNombre: nombreLiga(liga),
      equipoId: ganador.id,
      tipo: 'exterior',
    });
  }
  return campeones;
}

/**
 * Construye el mensaje "Noticias del mundo" con los campeones de las ligas top
 * (tier 1) de una temporada, o null si no hay. Función pura: el caller decide
 * dónde appendearlo (en el rollover, la bandeja se resetea después de coronar).
 */
export function construirMensajeNoticiasMundo(
  save: SaveGame,
  temporada: number,
): MensajeInbox | null {
  const campeones = (save.campeonesHistoricos ?? []).filter(
    (c) =>
      c.tipo === 'exterior' &&
      c.temporada === temporada &&
      LIGAS_TOP.includes(c.competicionId.replace('exterior-', '')),
  );
  if (campeones.length === 0) return null;

  const lineas = campeones.map((c) => {
    const eq = save.equipos[c.equipoId];
    const nombreEq = eq?.nombreCorto ?? eq?.nombre ?? c.equipoId;
    return `🏆 ${c.competicionNombre}: ${nombreEq}`;
  });

  return {
    id: `noticias-mundo-${temporada}`,
    temporada,
    jornada: 0,
    remitente: 'Noticias del mundo',
    titulo: `Se coronaron los campeones del mundo (${temporada})`,
    cuerpo:
      `Mientras Quilmes hacía lo suyo, el fútbol siguió girando por el planeta. ` +
      `Campeones de la temporada ${temporada}:\n\n${lineas.join('\n')}`,
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/** Tamaño estable al que se rellenan los planteles del exterior tras los retiros. */
const OBJETIVO_PLANTEL_EXTERIOR = 16;

/** Plantilla mínima por posición para que el relleno mantenga planteles jugables. */
const TEMPLATE_POSICIONES: Record<Posicion, number> = { ARQ: 2, DEF: 5, MED: 6, DEL: 3 };

/** Nacionalidad más frecuente del plantel (para que los reemplazos no sean todos ARG). */
function nacionalidadModal(equipo: Equipo, jugadores: Record<string, Jugador>): string {
  const conteo = new Map<string, number>();
  for (const id of equipo.jugadores) {
    const j = jugadores[id];
    if (!j) continue;
    conteo.set(j.nacionalidad, (conteo.get(j.nacionalidad) ?? 0) + 1);
  }
  let best = '';
  let max = 0;
  for (const [nac, n] of conteo) {
    if (n > max) {
      max = n;
      best = nac;
    }
  }
  return best;
}

/**
 * Regenera los planteles del exterior tras los retiros de >35 (riesgo R4): todo
 * equipo del exterior con menos de 16 jugadores recibe reemplazos procedurales
 * hasta 16. Nombres según la región/liga del club, edad 19-24, media = media
 * actual del plantel −2 ±3, potencial alto, `esStatGenerado: true`. Así los
 * planteles del exterior quedan estables en tamaño para siempre.
 *
 * Muta `equipos` y `jugadores` en el lugar (copias ya clonadas por el caller).
 */
function regenerarPlantelesExterior(
  equipos: Record<string, Equipo>,
  jugadores: Record<string, Jugador>,
  temporada: number,
  rng: Rng,
): void {
  const perfil = cargarCalibracion('primera');

  for (const eqId of Object.keys(equipos)) {
    const eq = equipos[eqId];
    if (!esEquipoExterior(eq.categoriaActual)) continue;

    const faltan = OBJETIVO_PLANTEL_EXTERIOR - eq.jugadores.length;
    if (faltan <= 0) continue;

    const mediasActuales = eq.jugadores
      .map((id) => jugadores[id])
      .filter((j): j is Jugador => Boolean(j))
      .map((j) => calcularMedia(j.posicion, j.atributos));
    const mediaBase =
      mediasActuales.length > 0
        ? mediasActuales.reduce((a, b) => a + b, 0) / mediasActuales.length
        : 65;

    const nac = nacionalidadModal(eq, jugadores) || 'ARG';

    const conteoPos: Record<Posicion, number> = { ARQ: 0, DEF: 0, MED: 0, DEL: 0 };
    for (const id of eq.jugadores) {
      const j = jugadores[id];
      if (j) conteoPos[j.posicion]++;
    }
    let dorsal = Math.max(0, ...eq.jugadores.map((id) => jugadores[id]?.dorsal ?? 0));
    const nuevosIds: string[] = [];

    for (let i = 0; i < faltan; i++) {
      // Posición con mayor déficit respecto de la plantilla mínima.
      let pos: Posicion = 'MED';
      let peorDeficit = -Infinity;
      for (const p of Object.keys(TEMPLATE_POSICIONES) as Posicion[]) {
        const deficit = TEMPLATE_POSICIONES[p] - conteoPos[p];
        if (deficit > peorDeficit) {
          peorDeficit = deficit;
          pos = p;
        }
      }
      conteoPos[pos]++;

      const objetivo = Math.max(45, Math.min(90, Math.round(mediaBase - 2 + (rng.next() * 6 - 3))));
      const atributos = generarAtributos({ posicion: pos, perfil, rng, ratingObjetivo: objetivo });
      const media = calcularMedia(pos, atributos);
      const potencial = Math.min(94, Math.round(media + 8 + rng.next() * 8));
      const edad = 19 + Math.floor(rng.next() * 6); // 19-24
      const id = `${eqId}-regen-${temporada}-${i}`;

      jugadores[id] = {
        id,
        nombre: nombreProceduralRegion(rng, eq.region, eq.liga),
        posicion: pos,
        edad,
        dorsal: ++dorsal,
        nacionalidad: nac,
        atributos,
        moral: 70,
        condicionFisica: 100,
        lesionado: { activa: false, semanasRestantes: 0 },
        contrato: {
          salarioSemanal: Math.max(200, Math.round(media * 7)),
          expiraTemporada: temporada + rng.int(1, 3),
        },
        valorMercado: valorDesdeMedia(media),
        statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
        esStatGenerado: true,
        potencial,
      };
      nuevosIds.push(id);
    }

    equipos[eqId] = { ...eq, jugadores: [...eq.jugadores, ...nuevosIds] };
  }
}

/**
 * Repara competiciones que quedaron con menos equipos que su cupo (saves de
 * versiones con el bug del rollover que "perdía" un equipo por temporada).
 * Para cada competición corta, de mayor a menor nivel, promueve los mejores
 * equipos (por media titular) de la categoría inmediata inferior marcándoles
 * categoriaActual = id del año nuevo, de modo que el bloque de rotación los
 * incorpore como recién ascendidos. El hueco que dejan en la categoría inferior
 * lo rellena el pool de esa categoría (mecanismo existente).
 *
 * Muta `nuevosEquipos` en el lugar (copia ya clonada por el caller).
 */
function repararDeficitsCategorias(
  save: SaveGame,
  nuevaTemporada: number,
  nuevosEquipos: Record<string, Equipo>,
  nuevosJugadores: Record<string, Jugador>,
): void {
  // De arriba hacia abajo: si Primera roba equipos al Nacional, el déficit del
  // Nacional lo resuelve su propio pool, no otra promoción en cadena.
  const comps = Object.values(save.competiciones).sort((a, b) => a.nivel - b.nivel);

  for (const comp of comps) {
    const nuevoId = comp.id.replace(String(save.temporadaActual), String(nuevaTemporada));

    // Miembros que tendrá la comp el año próximo: los que se quedan más los que
    // ya fueron marcados como ascendidos por resolverFinTemporada.
    const futuros = new Set<string>(
      comp.equipos.filter((id) => nuevosEquipos[id]?.categoriaActual === comp.id),
    );
    for (const [id, eq] of Object.entries(nuevosEquipos)) {
      if (eq.categoriaActual === nuevoId) futuros.add(id);
    }

    const deficit = comp.cantidadEquipos - futuros.size;
    if (deficit <= 0) continue;

    // Donante: la competición cuya ascenderA apunta al año nuevo de esta comp.
    const donante = comps.find((c) => c.id !== comp.id && c.ascenderA === nuevoId);
    if (!donante) continue;

    // El club del jugador nunca sube por reestructuración: el ascenso se gana.
    const candidatos = donante.equipos
      .filter(
        (id) =>
          id !== save.clubJugador &&
          nuevosEquipos[id]?.categoriaActual === donante.id &&
          !futuros.has(id),
      )
      .sort(
        (a, b) =>
          mediaTitular(nuevosEquipos[b], nuevosJugadores) -
          mediaTitular(nuevosEquipos[a], nuevosJugadores),
      );

    for (const id of candidatos.slice(0, deficit)) {
      nuevosEquipos[id] = { ...nuevosEquipos[id], categoriaActual: nuevoId };
    }
  }
}

/**
 * Avanza la temporada: incrementa el año, envejece jugadores, vence contratos,
 * regenera el fixture de cada competición y resetea el estado transitorio.
 *
 * Función pura: no muta el save recibido.
 */
export function avanzarTemporada(
  save: SaveGame,
  rng: Rng,
  ligasExcluidasCampeones?: Set<string>,
): SaveGame {
  const nuevaTemporada = save.temporadaActual + 1;

  // ── 0. Campeones del exterior de la temporada que cierra (color, sin partidos)
  // Se calcula con los planteles vigentes (antes de envejecer/retirar) y se
  // acumula en campeonesHistoricos con competicionId "exterior-<liga>".
  const campeonesExterior = coronarCampeonesExterior(
    save.equipos, save.jugadores, save.temporadaActual, rng, ligasExcluidasCampeones,
  );

  // Ids de jugadores que hoy pertenecen a un club del exterior: se usan al final
  // para ELIMINAR del save a los que se retiren (evita que save.jugadores crezca
  // sin límite temporada a temporada). Solo se tocan los del exterior — ver nota
  // en la limpieza de abajo.
  const idsExteriorAntes = new Set<string>();
  for (const eq of Object.values(save.equipos)) {
    if (!esEquipoExterior(eq.categoriaActual)) continue;
    for (const jId of eq.jugadores) idsExteriorAntes.add(jId);
  }

  // ── 1. Progresar (por edad + desempeño), envejecer y resetear jugadores ────
  // La progresión usa la edad y las stats vigentes de la temporada que cierra,
  // así que va ANTES de envejecer y de resetear las stats.
  const nuevosJugadores = { ...save.jugadores };
  for (const id of Object.keys(nuevosJugadores)) {
    const progresado = progresarJugador(nuevosJugadores[id], rng);
    nuevosJugadores[id] = {
      ...progresado,
      edad: progresado.edad + 1,
      condicionFisica: 100,
      lesionado: { activa: false, semanasRestantes: 0 },
      statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    };
  }

  // ── 2. Vencer contratos y extender los válidos ────────────────────────────
  const nuevosEquipos = { ...save.equipos };
  for (const eqId of Object.keys(nuevosEquipos)) {
    const equipo = nuevosEquipos[eqId];
    const jugadoresActivos = equipo.jugadores.filter((jId) => {
      const j = nuevosJugadores[jId];
      return j && j.contrato.expiraTemporada >= nuevaTemporada;
    });
    // Extender contratos de los que se quedan (1-3 años).
    // Jugadores > 35 no se renuevan: terminan su contrato vigente y se retiran.
    // Las leyendas (Messi) estiran ese límite hasta los 45.
    const jugadoresParaSiguienteTemporada: string[] = [];
    for (const jId of jugadoresActivos) {
      const j = nuevosJugadores[jId];
      const limiteRetiro = j.leyenda ? 45 : 35;
      if (j.edad > limiteRetiro) {
        // Solo queda si su contrato aún no venció (no lo renovamos)
        if (j.contrato.expiraTemporada > nuevaTemporada) {
          jugadoresParaSiguienteTemporada.push(jId);
        }
        // Si expira justo este año (>= check lo incluyó pero no se renueva) → sale
      } else {
        nuevosJugadores[jId] = {
          ...j,
          contrato: { ...j.contrato, expiraTemporada: nuevaTemporada + rng.int(1, 3) },
        };
        jugadoresParaSiguienteTemporada.push(jId);
      }
    }
    nuevosEquipos[eqId] = { ...equipo, jugadores: jugadoresParaSiguienteTemporada };
  }

  // ── 2b. Regenerar planteles del exterior hasta 16 (riesgo R4) ──────────────
  // Tras retirar a los >35, los clubes del exterior que quedaron cortos reciben
  // reemplazos procedurales regionales. Así su tamaño queda estable para siempre.
  regenerarPlantelesExterior(nuevosEquipos, nuevosJugadores, nuevaTemporada, rng);

  // ── 2c. Eliminar del save a los retirados del EXTERIOR ─────────────────────
  // El juego NO limpia a los jugadores retirados en general: cuando un >35 sale
  // de su plantel, su objeto Jugador queda en save.jugadores para siempre (solo
  // se depuran los juveniles de cantera no promovidos). Para el exterior eso es
  // insostenible: 228 clubes que renuevan cada temporada harían crecer el save
  // sin techo. Por eso limpiamos SOLO los del exterior (los que estaban en un
  // club del exterior y ya no están en NINGÚN plantel), sin tocar el
  // comportamiento existente del fútbol argentino (evita romper otros tests).
  const referenciados = new Set<string>();
  for (const eq of Object.values(nuevosEquipos)) {
    for (const jId of eq.jugadores) referenciados.add(jId);
  }
  for (const jId of idsExteriorAntes) {
    if (!referenciados.has(jId)) delete nuevosJugadores[jId];
  }

  // ── 2d. Reparar categorías con déficit de equipos ──────────────────────────
  // Saves creados con versiones viejas del rollover pueden traer competiciones
  // con menos equipos que su cantidadEquipos (ej. Primera con 28 en vez de 30:
  // cada año descendían 2 pero subía 1). Antes de regenerar los fixtures se
  // promueven equipos extra desde la categoría de abajo ("plazas por
  // reestructuración") hasta completar el cupo; el faltante que eso deja en la
  // categoría inferior lo cubre su mecanismo normal de pool (bloque 3).
  repararDeficitsCategorias(save, nuevaTemporada, nuevosEquipos, nuevosJugadores);

  // ── 3. Regenerar fixture por competición ──────────────────────────────────
  // El id de la competición actualiza el año (ej: 2026 → 2027).
  // Los ascenderA/descenderA apuntan al año siguiente al nuevo (2027 → 2028).
  const nuevasCompeticiones: Record<string, Competicion> = {};
  const nuevosPartidos: Record<string, Partido> = {};

  for (const comp of Object.values(save.competiciones)) {
    const nuevoId = comp.id.replace(String(save.temporadaActual), String(nuevaTemporada));
    const nuevaComp: Competicion = {
      ...comp,
      id: nuevoId,
      temporada: nuevaTemporada,
      ascenderA: comp.ascenderA?.replace(String(nuevaTemporada), String(nuevaTemporada + 1)),
      descenderA: comp.descenderA?.replace(String(nuevaTemporada), String(nuevaTemporada + 1)),
    };

    // ── Rotación de equipos entre categorías ──────────────────────────────────
    // Los equipos cuyos categoriaActual ya no coincide con comp.id (ascendieron
    // a PD o descendieron al pool B) se reemplazan con equipos del pool inferior.
    //
    // NOTA: el mecanismo de "pool" solo aplica cuando descenderA es un id estático
    // (sin año), como 'primera-b'. Para competiciones con id año-indexado
    // (ej. 'primera-nacional-2027'), los ascensos al nivel superior los maneja
    // exclusivamente el bloque recienAscendidos de abajo; usar el pool aquí
    // causaría que equipos del Nacional se agreguen incorrectamente a Primera.
    if (comp.descenderA) {
      const equiposQuedan = comp.equipos.filter(
        (id) => nuevosEquipos[id]?.categoriaActual === comp.id,
      );
      const vacantes = comp.equipos.length - equiposQuedan.length;

      // Solo usar el pool si descenderA es una categoría "estática" (sin año).
      // Las vacantes de competiciones año-indexadas las cubre recienAscendidos.
      const descenderEsPool = !/\d{4}/.test(comp.descenderA);

      if (vacantes > 0 && descenderEsPool) {
        // Pool de equipos B/Federal disponibles (categoriaActual === descenderA,
        // y que no estaban ya en la competición)
        const compSet = new Set(comp.equipos);
        const poolDisponible = Object.keys(nuevosEquipos).filter(
          (id) =>
            nuevosEquipos[id]?.categoriaActual === comp.descenderA &&
            !compSet.has(id),
        );
        // Equipos que descenderán desde la categoría superior (ej: PD → Nacional).
        // Se reservan sus vacantes ANTES de llenar con el pool para garantizar
        // que pool + desdeArriba === vacantes y el total nunca supere comp.equipos.length.
        const desdeArriba = Object.keys(nuevosEquipos).filter(
          (id) => nuevosEquipos[id]?.categoriaActual === nuevoId && !compSet.has(id),
        );
        const vacantesPool = Math.max(0, vacantes - desdeArriba.length);
        const shuffled = [...poolDisponible].sort(() => rng.next() - 0.5);
        const entrantes = shuffled.slice(0, vacantesPool);

        for (const id of entrantes) {
          const eq = nuevosEquipos[id];
          if (!eq) continue;

          // Generar plantel procedural si el equipo no tiene jugadores propios
          if (eq.jugadores.length === 0) {
            const plantel = generarPlantelBNacional(id, nuevaTemporada, rng);
            for (const j of plantel) nuevosJugadores[j.id] = j;
            nuevosEquipos[id] = {
              ...eq,
              jugadores: plantel.map((j) => j.id),
              categoriaActual: nuevoId,
            };
          } else {
            nuevosEquipos[id] = { ...eq, categoriaActual: nuevoId };
          }
        }

        // Rebuild zonaEquipos distribuyendo pool Y desdeArriba juntos al min-zone.
        // Al incluir desdeArriba en nuevaComp.equipos aquí, compSetFinal (calculado
        // debajo) los excluye de recienAscendidos y evita que se agreguen dos veces.
        if (nuevaComp.zonaEquipos && nuevaComp.zonas) {
          const zonas = nuevaComp.zonaEquipos.map((zona) =>
            zona.filter((id) => equiposQuedan.includes(id)),
          );
          for (const id of [...entrantes, ...desdeArriba]) {
            const minIdx = zonas.reduce(
              (best, z, i) => (z.length < zonas[best].length ? i : best),
              0,
            );
            zonas[minIdx].push(id);
          }
          nuevaComp.zonaEquipos = zonas;
          nuevaComp.equipos = zonas.flat();
        } else {
          nuevaComp.equipos = [...equiposQuedan, ...entrantes, ...desdeArriba];
        }
      } else if (vacantes > 0) {
        // Sin pool inferior: quitar los que se fueron para que recienAscendidos
        // ocupe sus lugares sin superar el total de la competición.
        if (nuevaComp.zonaEquipos) {
          const quedanSet = new Set(equiposQuedan);
          nuevaComp.zonaEquipos = nuevaComp.zonaEquipos.map((zona) =>
            zona.filter((id) => quedanSet.has(id)),
          );
          nuevaComp.equipos = nuevaComp.zonaEquipos.flat();
        } else {
          nuevaComp.equipos = [...equiposQuedan];
        }
      }
    }

    // Incorporar equipos que ascendieron desde la categoría de abajo: su
    // categoriaActual ya fue seteada a nuevoId por resolverFinTemporada.
    const compSetFinal = new Set(nuevaComp.equipos);
    const recienAscendidos = Object.keys(nuevosEquipos).filter(
      (id) => nuevosEquipos[id]?.categoriaActual === nuevoId && !compSetFinal.has(id),
    );
    for (const id of recienAscendidos) {
      if (nuevaComp.zonaEquipos) {
        const minIdx = nuevaComp.zonaEquipos.reduce(
          (best, z, i) => (z.length < nuevaComp.zonaEquipos![best].length ? i : best),
          0,
        );
        nuevaComp.zonaEquipos[minIdx] = [...nuevaComp.zonaEquipos[minIdx], id];
        nuevaComp.equipos = nuevaComp.zonaEquipos.flat();
      } else {
        nuevaComp.equipos = [...nuevaComp.equipos, id];
      }
    }

    const rngFixture = crearRng(`${save.seed}:fixture:${nuevoId}`);
    const fixture = generarFixture(nuevaComp, rngFixture);
    for (const p of fixture) {
      nuevosPartidos[p.id] = p;
    }

    // Actualizar categoriaActual solo de los equipos que se mantuvieron en la comp
    for (const eqId of nuevaComp.equipos) {
      const eq = nuevosEquipos[eqId];
      if (eq && eq.categoriaActual === comp.id) {
        nuevosEquipos[eqId] = { ...eq, categoriaActual: nuevoId };
      }
    }

    nuevasCompeticiones[nuevoId] = nuevaComp;
  }

  // ── 3b. Reparar planteles domésticos vacíos/cortos ────────────────────────
  // Cualquier equipo que quede como miembro de una competición con menos de 11
  // jugadores recibe un plantel procedural, para que nunca se resuelva un
  // partido por forfait automático (0-3) contra un rival "fantasma".
  repararPlantelesVacios(nuevosEquipos, nuevosJugadores, nuevasCompeticiones, nuevaTemporada, rng);

  // ── 4. Cantera: nueva camada de juveniles por club ────────────────────────
  const nuevaCantera = generarCanteraTemporada(
    save, nuevaTemporada, nuevosEquipos, nuevosJugadores, rng,
  );

  return {
    ...save,
    temporadaActual: nuevaTemporada,
    jornadaActual: 0,
    equipos: nuevosEquipos,
    jugadores: nuevosJugadores,
    competiciones: nuevasCompeticiones,
    partidos: nuevosPartidos,
    cantera: nuevaCantera,
    campeonesHistoricos: [...(save.campeonesHistoricos ?? []), ...campeonesExterior],
    // Estado interactivo que no debe sobrevivir al cambio de año: el Reducido
    // y el playoff LPF siempre se limpian; la copa solo sigue si quedó
    // "pendiente" para jugarse en la temporada que arranca (clasificación
    // obtenida al cierre).
    reducidoInteractivo: undefined,
    playoffLpf: undefined,
    copaInternacional:
      save.copaInternacional?.fase === 'pendiente' &&
      save.copaInternacional.temporada === nuevaTemporada
        ? save.copaInternacional
        : undefined,
  };
}

/**
 * Produce la camada juvenil de cada club para la nueva temporada. Descarta los
 * juveniles de la cantera anterior que nunca fueron promovidos (no quedan en
 * ningún plantel), genera una nueva camada y deja que la IA (todos menos el club
 * del jugador) promueva automáticamente a sus promesas. Muta `nuevosEquipos` y
 * `nuevosJugadores`; devuelve el mapa de cantera disponible por club.
 */
function generarCanteraTemporada(
  save: SaveGame,
  temporada: number,
  nuevosEquipos: Record<string, Equipo>,
  nuevosJugadores: Record<string, Jugador>,
  rng: Rng,
): Record<string, string[]> {
  // Limpiar juveniles viejos no promovidos (estaban en cantera y en ningún plantel).
  const enAlgunPlantel = new Set<string>();
  for (const eq of Object.values(nuevosEquipos)) {
    for (const jId of eq.jugadores) enAlgunPlantel.add(jId);
  }
  for (const ids of Object.values(save.cantera ?? {})) {
    for (const jId of ids) {
      if (!enAlgunPlantel.has(jId)) delete nuevosJugadores[jId];
    }
  }

  const perfil = cargarCalibracion('nacional');
  const cantera: Record<string, string[]> = {};

  for (const eqId of Object.keys(nuevosEquipos)) {
    // El exterior no genera cantera: su pool de nombres/calibración es argentino
    // y ensuciaría planteles reales (ej. juveniles argentinos en el Real Madrid).
    // La regeneración procedural regional del exterior llega en Sesión 6 (R4).
    if (esEquipoExterior(nuevosEquipos[eqId]?.categoriaActual)) continue;
    const camada = generarCantera({ equipoId: eqId, temporada, perfil, rng });
    for (const juv of camada) nuevosJugadores[juv.id] = juv;

    if (eqId === save.clubJugador) {
      // El club del jugador decide a mano: la camada queda en la cantera.
      cantera[eqId] = camada.map((j) => j.id);
    } else {
      // La IA suma sus promesas al plantel y descarta el resto.
      const promovidos = camada.filter((j) => esPromesa(j));
      const equipo = nuevosEquipos[eqId];
      const dorsalBase = Math.max(0, ...equipo.jugadores.map((id) => nuevosJugadores[id]?.dorsal ?? 0));
      promovidos.forEach((j, i) => {
        nuevosJugadores[j.id] = { ...j, dorsal: dorsalBase + i + 1, esJuvenil: false };
      });
      nuevosEquipos[eqId] = {
        ...equipo,
        jugadores: [...equipo.jugadores, ...promovidos.map((j) => j.id)],
      };
      // Los no promovidos de la IA se descartan (se borran del mundo).
      for (const j of camada) {
        if (!promovidos.includes(j)) delete nuevosJugadores[j.id];
      }
      cantera[eqId] = [];
    }
  }

  return cantera;
}
