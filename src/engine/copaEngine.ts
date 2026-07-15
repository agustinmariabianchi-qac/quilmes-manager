// Motor de copas internacionales — Libertadores, Sudamericana e Intercontinental.
//
// Regla de oro (PLAN-EXTERIOR §2): los equipos del exterior NO pertenecen a
// ninguna Competicion. Las copas se juegan FUERA del sistema de competiciones,
// como el Reducido interactivo: partidos en save.partidos con competicionId
// "copa-…" (que jamás coincide con un competicion.id) y fechas 3001+. Solo se
// materializa el camino de Quilmes; el resto del torneo es color.
//
// Reglas reales, simplificadas:
//  - Clasificación argentina: campeón del Apertura, campeón del Clausura y los
//    mejores de la tabla anual completan 6 plazas de Libertadores; las
//    siguientes 6 van a la Sudamericana (sin Copa Argentina, que no existe acá).
//  - Libertadores/Sudamericana: fase de grupos (grupo de 4, ida y vuelta, seis
//    fechas; avanzan los 2 primeros) + eliminatorias a partido único hasta la
//    final única (desde 2019 la final real es a partido único).
//  - Intercontinental (formato FIFA 2024+, adaptado al mundo del juego): el
//    campeón de la Libertadores juega una semifinal contra el campeón de Asia
//    (Copa Challenger) y la final contra el campeón de Europa.

import type {
  CampeonHistorico,
  CopaInternacionalState,
  Equipo,
  FaseCopa,
  Jugador,
  MensajeInbox,
  Partido,
  SaveGame,
  TipoCopa,
} from '../domain/types';
import { esEquipoExterior } from '../domain/categorias';
import { calcularMedia } from '../data/proceduralGen';
import type { Rng } from './rng';
import { simularPenales } from './tournamentEngine';

// ── Calendario de la copa (fechas de partido dentro de la temporada) ─────────

export const FECHA_GRUPO_INICIO = 3001;
export const FECHA_GRUPO_FIN = 3006;
export const FECHA_POR_FASE: Partial<Record<FaseCopa, number>> = {
  octavos: 3007,
  cuartos: 3008,
  semifinal: 3009,
  final: 3010,
  'inter-semifinal': 3011,
  'inter-final': 3012,
};

/** Orden de fases eliminatorias de la copa (sin intercontinental). */
const FASES_ELIMINATORIA: FaseCopa[] = ['octavos', 'cuartos', 'semifinal', 'final'];

/**
 * Calendario intercalado de la copa: jornada LOCAL a partir de la cual se juega
 * cada fecha de copa, como en la realidad (los dos torneos conviven y las
 * fechas de copa se meten entre las del campeonato). La fase de grupos corre
 * durante el Apertura; las eliminatorias, durante el Clausura; el tramo
 * intercontinental, sobre el final del año.
 */
export const JORNADA_LOCAL_COPA: Record<number, number> = {
  3001: 3,
  3002: 5,
  3003: 7,
  3004: 9,
  3005: 11,
  3006: 13,
  3007: 20, // octavos
  3008: 24, // cuartos
  3009: 28, // semifinal
  3010: 31, // final
  3011: 33, // intercontinental — semifinal
  3012: 34, // intercontinental — final
};

/**
 * Próxima fecha de copa por jugar (3001+), o null si no hay copa activa esta
 * temporada. Con fase 'pendiente' devuelve la primera fecha de grupos (el
 * fixture se sortea recién al dispararse el desvío).
 */
export function proximaFechaCopa(save: SaveGame): number | null {
  const copa = save.copaInternacional;
  if (!copa || copa.temporada !== save.temporadaActual || copa.fase === 'terminada') return null;
  if (copa.fase === 'pendiente') return FECHA_GRUPO_INICIO;
  const pendientes = Object.values(save.partidos)
    .filter((p) => p.competicionId === copa.competicionId && !p.jugado && p.fecha >= FECHA_GRUPO_INICIO)
    .map((p) => p.fecha);
  return pendientes.length > 0 ? Math.min(...pendientes) : null;
}

// ── Nombres y premios ─────────────────────────────────────────────────────────

export function nombreCopa(tipo: TipoCopa): string {
  return tipo === 'libertadores' ? 'Copa Libertadores' : 'Copa Sudamericana';
}

export function etiquetaFaseCopa(fase: FaseCopa): string {
  switch (fase) {
    case 'pendiente': return 'Clasificado';
    case 'grupos': return 'Fase de grupos';
    case 'octavos': return 'Octavos de final';
    case 'cuartos': return 'Cuartos de final';
    case 'semifinal': return 'Semifinales';
    case 'final': return 'FINAL';
    case 'inter-semifinal': return 'Intercontinental — Semifinal';
    case 'inter-final': return 'FINAL INTERCONTINENTAL';
    case 'terminada': return 'Terminada';
  }
}

/** Premio por disputar la fase de grupos (derechos de participación). */
const PREMIO_PARTICIPACION: Record<TipoCopa, number> = {
  libertadores: 1_000_000,
  sudamericana: 500_000,
};

/** Premio acumulativo por superar cada instancia. */
const PREMIO_AVANCE: Record<TipoCopa, Partial<Record<FaseCopa, number>>> = {
  libertadores: { grupos: 700_000, octavos: 800_000, cuartos: 900_000, semifinal: 1_000_000, final: 4_000_000 },
  sudamericana: { grupos: 350_000, octavos: 400_000, cuartos: 450_000, semifinal: 500_000, final: 2_000_000 },
};

/** Premios del tramo intercontinental (solo campeón de Libertadores). */
const PREMIO_INTER: Partial<Record<FaseCopa, number>> = {
  'inter-semifinal': 600_000,
  'inter-final': 2_500_000,
};

// ── Clasificación (cierre de temporada en Primera) ────────────────────────────

export interface ClasificacionCopas {
  libertadores: string[];
  sudamericana: string[];
}

/** Plazas argentinas: 6 a Libertadores y 6 a Sudamericana. */
export const PLAZAS_LIBERTADORES = 6;
export const PLAZAS_SUDAMERICANA = 6;

/**
 * Reparte las plazas internacionales según la regla argentina (simplificada):
 * Libertadores = campeón Apertura + campeón Clausura + mejores de la tabla
 * anual hasta completar 6; Sudamericana = los siguientes 6 de la tabla anual.
 */
export function clasificacionCopas(
  campeonApertura: string,
  campeonClausura: string,
  tablaAnualIds: string[],
): ClasificacionCopas {
  const libertadores: string[] = [];
  const push = (id: string) => {
    if (id && !libertadores.includes(id) && libertadores.length < PLAZAS_LIBERTADORES) {
      libertadores.push(id);
    }
  };
  push(campeonApertura);
  push(campeonClausura);
  for (const id of tablaAnualIds) push(id);

  const sudamericana = tablaAnualIds
    .filter((id) => !libertadores.includes(id))
    .slice(0, PLAZAS_SUDAMERICANA);

  return { libertadores, sudamericana };
}

// ── Utilidades sobre el pool del exterior ─────────────────────────────────────

/** Media "titular" (top-11) de un plantel. */
function mediaTitular(equipo: Equipo, jugadores: Record<string, Jugador>): number {
  const medias = equipo.jugadores
    .map((id) => jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .map((j) => calcularMedia(j.posicion, j.atributos))
    .sort((a, b) => b - a)
    .slice(0, 11);
  if (medias.length === 0) return 0;
  return medias.reduce((s, m) => s + m, 0) / medias.length;
}

/** Ligas del exterior que alimentan cada copa. */
const LIGAS_POOL: Record<TipoCopa, string[]> = {
  libertadores: ['libertadores', 'libertadores-brasil'],
  sudamericana: ['sudamericana'],
};

/** Clubes del exterior elegibles como rivales de la copa, orden estable por id. */
export function poolRivales(save: SaveGame, tipo: TipoCopa): Equipo[] {
  const ligas = new Set(LIGAS_POOL[tipo]);
  return Object.values(save.equipos)
    .filter((eq) => esEquipoExterior(eq.categoriaActual) && eq.liga && ligas.has(eq.liga))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Softmax por media titular (misma TAU que los campeones del exterior). */
function elegirPonderado(clubes: Equipo[], jugadores: Record<string, Jugador>, rng: Rng): Equipo {
  const medias = clubes.map((c) => mediaTitular(c, jugadores));
  const maxMedia = Math.max(...medias);
  const pesos = medias.map((m) => Math.exp((m - maxMedia) / 1.5));
  const total = pesos.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < clubes.length; i++) {
    r -= pesos[i];
    if (r <= 0) return clubes[i];
  }
  return clubes[clubes.length - 1];
}

/**
 * Campeón continental de una región del exterior (para el tramo
 * intercontinental): elegido por softmax de media titular entre sus clubes.
 */
export function elegirCampeonRegion(save: SaveGame, region: string, rng: Rng): Equipo | null {
  const clubes = Object.values(save.equipos)
    .filter((eq) => esEquipoExterior(eq.categoriaActual) && eq.region === region)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (clubes.length === 0) return null;
  return elegirPonderado(clubes, save.jugadores, rng);
}

// ── Sorteo y fixture de la fase de grupos ─────────────────────────────────────

/**
 * Sortea los 3 rivales de grupo por bombos (tercios del pool por media
 * titular): uno fuerte, uno medio y uno accesible, como los bombos reales.
 */
export function sortearRivalesGrupo(save: SaveGame, tipo: TipoCopa, rng: Rng): string[] {
  const pool = poolRivales(save, tipo);
  const ordenado = [...pool].sort(
    (a, b) => mediaTitular(b, save.jugadores) - mediaTitular(a, save.jugadores),
  );
  const tercio = Math.max(1, Math.floor(ordenado.length / 3));
  const bombos = [
    ordenado.slice(0, tercio),
    ordenado.slice(tercio, tercio * 2),
    ordenado.slice(tercio * 2),
  ].filter((b) => b.length > 0);

  const rivales: string[] = [];
  for (const bombo of bombos) {
    if (rivales.length >= 3) break;
    const elegido = bombo[Math.floor(rng.next() * bombo.length)];
    rivales.push(elegido.id);
  }
  // Pool chico: completar con lo que quede
  for (const eq of ordenado) {
    if (rivales.length >= 3) break;
    if (!rivales.includes(eq.id)) rivales.push(eq.id);
  }
  return rivales;
}

/**
 * Fixture del grupo de 4 (ida y vuelta): 3 rondas de ida (fechas 3001-3003) y
 * 3 de vuelta invertidas (3004-3006). Dos partidos por fecha; Quilmes juega
 * todas las fechas.
 */
export function generarFixtureGrupo(grupo: string[], competicionId: string): Partido[] {
  // Round-robin de 4 con el método del círculo
  const arr = [...grupo];
  const rondas: [string, string][][] = [];
  for (let r = 0; r < 3; r++) {
    rondas.push([
      [arr[0], arr[3]],
      [arr[1], arr[2]],
    ]);
    const ultimo = arr.pop()!;
    arr.splice(1, 0, ultimo);
  }
  const vuelta = rondas.map((ronda) => ronda.map(([l, v]) => [v, l] as [string, string]));
  const todas = [...rondas, ...vuelta];

  const partidos: Partido[] = [];
  todas.forEach((ronda, idx) => {
    for (let i = 0; i < ronda.length; i++) {
      const [localId, visitanteId] = ronda[i];
      partidos.push({
        id: `${competicionId}-g${idx + 1}-${i}`,
        competicionId,
        fecha: FECHA_GRUPO_INICIO + idx,
        localId,
        visitanteId,
        jugado: false,
        golesLocal: 0,
        golesVisitante: 0,
        eventos: [],
        subTorneo: 'copa-grupo',
      });
    }
  });
  return partidos;
}

export interface FilaGrupoCopa {
  equipoId: string;
  puntos: number;
  pj: number;
  gf: number;
  gc: number;
  dg: number;
}

/** Tabla del grupo a partir de los partidos jugados (pts, dg, gf). */
export function calcularTablaGrupo(grupo: string[], partidos: Partido[]): FilaGrupoCopa[] {
  const filas = new Map<string, FilaGrupoCopa>();
  for (const id of grupo) filas.set(id, { equipoId: id, puntos: 0, pj: 0, gf: 0, gc: 0, dg: 0 });

  for (const p of partidos) {
    if (!p.jugado || p.subTorneo !== 'copa-grupo') continue;
    const local = filas.get(p.localId);
    const visit = filas.get(p.visitanteId);
    if (!local || !visit) continue;
    local.pj++; visit.pj++;
    local.gf += p.golesLocal; local.gc += p.golesVisitante;
    visit.gf += p.golesVisitante; visit.gc += p.golesLocal;
    local.dg = local.gf - local.gc;
    visit.dg = visit.gf - visit.gc;
    if (p.golesLocal > p.golesVisitante) local.puntos += 3;
    else if (p.golesLocal < p.golesVisitante) visit.puntos += 3;
    else { local.puntos += 1; visit.puntos += 1; }
  }

  return [...filas.values()].sort(
    (a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf || a.equipoId.localeCompare(b.equipoId),
  );
}

// ── Progresión de la copa (tras cada fecha jugada) ────────────────────────────

function crearPartidoCopa(
  competicionId: string,
  fecha: number,
  localId: string,
  visitanteId: string,
  subTorneo: string,
): Partido {
  return {
    id: `${competicionId}-f${fecha}`,
    competicionId,
    fecha,
    localId,
    visitanteId,
    jugado: false,
    golesLocal: 0,
    golesVisitante: 0,
    eventos: [],
    subTorneo,
  };
}

function mensajeCopa(
  save: SaveGame,
  id: string,
  titulo: string,
  cuerpo: string,
  remitente = 'CONMEBOL',
): MensajeInbox {
  return {
    id,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente,
    titulo,
    cuerpo,
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/** Suma plata/reputación al club del jugador y moral al plantel (con topes). */
function aplicarBonos(
  save: SaveGame,
  premio: number,
  repDelta: number,
  moralDelta: number,
): SaveGame {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  if (!club) return save;
  const equipos = {
    ...save.equipos,
    [quilmesId]: {
      ...club,
      presupuesto: club.presupuesto + premio,
      reputacion: Math.min(100, Math.max(0, club.reputacion + repDelta)),
    },
  };
  let jugadores = save.jugadores;
  if (moralDelta !== 0) {
    jugadores = { ...save.jugadores };
    for (const jId of club.jugadores) {
      const j = jugadores[jId];
      if (j) jugadores[jId] = { ...j, moral: Math.min(100, Math.max(0, j.moral + moralDelta)) };
    }
  }
  return { ...save, equipos, jugadores };
}

/**
 * Arranca la fase de grupos de la copa pendiente: sorteo, fixture (fechas
 * 3001-3006), premio de participación y mensaje con el grupo. Deja
 * jornadaActual en 3000 para que la UI juegue la fecha 3001 como próxima.
 * Función pura.
 */
export function iniciarFaseGrupos(save: SaveGame, rng: Rng): SaveGame {
  const copa = save.copaInternacional;
  if (!copa || copa.fase !== 'pendiente' || copa.temporada !== save.temporadaActual) return save;

  const quilmesId = save.clubJugador;
  const rivales = sortearRivalesGrupo(save, copa.tipo, rng);
  const grupo = [quilmesId, ...rivales];
  const fixture = generarFixtureGrupo(grupo, copa.competicionId);

  const nombre = (id: string) => save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;
  const premio = PREMIO_PARTICIPACION[copa.tipo];
  const copaNombre = nombreCopa(copa.tipo);

  let nuevoSave: SaveGame = {
    ...save,
    jornadaActual: FECHA_GRUPO_INICIO - 1,
    partidos: {
      ...save.partidos,
      ...Object.fromEntries(fixture.map((p) => [p.id, p])),
    },
    copaInternacional: { ...copa, fase: 'grupos', grupo },
  };
  nuevoSave = aplicarBonos(nuevoSave, premio, 2, 5);
  const msg = mensajeCopa(
    nuevoSave,
    `copa-sorteo-${copa.competicionId}`,
    `¡SORTEO DE LA ${copaNombre.toUpperCase()} ${copa.temporada}!`,
    `Quilmes debuta en la ${copaNombre}. El sorteo lo puso en un grupo con ` +
      `${rivales.map(nombre).join(', ')}. Fase de grupos ida y vuelta (6 fechas); ` +
      `avanzan los 2 primeros a octavos de final. Por participar, la CONMEBOL ` +
      `deposita $${premio.toLocaleString('es-AR')}.`,
  );
  return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
}

/** Ganador de un partido de eliminación (penales incluidos). */
function ganadorPartido(p: Partido): string {
  if (p.penalesLocal !== undefined && p.penalesVisitante !== undefined) {
    return p.penalesLocal > p.penalesVisitante ? p.localId : p.visitanteId;
  }
  return p.golesLocal >= p.golesVisitante ? p.localId : p.visitanteId;
}

/** Rival de la siguiente eliminatoria: softmax del pool, sin repetidos. */
function elegirRivalEliminatoria(
  save: SaveGame,
  copa: CopaInternacionalState,
  rng: Rng,
): string {
  const usados = new Set([...copa.grupo, ...copa.rivalesUsados]);
  const candidatos = poolRivales(save, copa.tipo).filter((eq) => !usados.has(eq.id));
  if (candidatos.length === 0) {
    // Pool agotado (no debería con 19-31 clubes): repetir del grupo
    const fallback = poolRivales(save, copa.tipo);
    return fallback[Math.floor(rng.next() * fallback.length)].id;
  }
  return elegirPonderado(candidatos, save.jugadores, rng).id;
}

/**
 * Procesa el estado de la copa tras jugarse una fecha 3001+ (el partido de
 * Quilmes ya está en save.partidos, jugado). Según la fase:
 *  - Cierra la fase de grupos (fecha 3006): tabla, avanzan los 2 primeros.
 *  - Resuelve eliminatorias (penales si hubo empate) y arma la siguiente.
 *  - Corona campeón (palmares, historia, premios) y encadena el tramo
 *    intercontinental si corresponde.
 * Función pura: devuelve el save actualizado (o el mismo si no aplica).
 */
export function procesarFaseCopa(save: SaveGame, rng: Rng): SaveGame {
  const copa = save.copaInternacional;
  if (!copa || copa.temporada !== save.temporadaActual) return save;
  const f = save.jornadaActual;
  if (f < FECHA_GRUPO_INICIO) return save;

  const quilmesId = save.clubJugador;
  const copaNombre = nombreCopa(copa.tipo);
  const nombre = (id: string) => save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  // ── Fase de grupos ──────────────────────────────────────────────────────────
  if (copa.fase === 'grupos') {
    if (f < FECHA_GRUPO_FIN) return save; // quedan fechas por jugar
    const partidosGrupo = Object.values(save.partidos).filter(
      (p) => p.competicionId === copa.competicionId && p.subTorneo === 'copa-grupo',
    );
    const tabla = calcularTablaGrupo(copa.grupo, partidosGrupo);
    const posicion = tabla.findIndex((fila) => fila.equipoId === quilmesId) + 1;

    if (posicion <= 2) {
      const rival = elegirRivalEliminatoria(save, copa, rng);
      const fecha = FECHA_POR_FASE.octavos!;
      const partido = crearPartidoCopa(copa.competicionId, fecha, quilmesId, rival, 'copa-octavos');
      const premio = PREMIO_AVANCE[copa.tipo].grupos ?? 0;
      let nuevoSave: SaveGame = {
        ...save,
        partidos: { ...save.partidos, [partido.id]: partido },
        copaInternacional: {
          ...copa,
          fase: 'octavos',
          rivalesUsados: [...copa.rivalesUsados, rival],
        },
      };
      nuevoSave = aplicarBonos(nuevoSave, premio, 2, 6);
      const msg = mensajeCopa(
        nuevoSave,
        `copa-grupos-ok-${copa.competicionId}`,
        `¡QUILMES A OCTAVOS DE LA ${copaNombre.toUpperCase()}!`,
        `El Cervecero terminó ${posicion}° del grupo y avanza a octavos de final. ` +
          `Rival: ${nombre(rival)} (partido único, de local). ` +
          `Premio por superar la fase de grupos: $${premio.toLocaleString('es-AR')}.`,
      );
      return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
    }

    const nuevoSave: SaveGame = {
      ...save,
      copaInternacional: { ...copa, fase: 'terminada', eliminadoEn: 'grupos' },
    };
    const msg = mensajeCopa(
      nuevoSave,
      `copa-grupos-out-${copa.competicionId}`,
      `Quilmes quedó eliminado de la ${copaNombre}`,
      `El grupo quedó cuesta arriba: Quilmes terminó ${posicion}° y no avanza a ` +
        `octavos. La experiencia internacional queda para el futuro.`,
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  // ── Eliminatorias y tramo intercontinental ─────────────────────────────────
  const fechaFase = FECHA_POR_FASE[copa.fase];
  if (!fechaFase || f !== fechaFase) return save;

  let partido = Object.values(save.partidos).find(
    (p) => p.competicionId === copa.competicionId && p.fecha === fechaFase && p.jugado,
  );
  if (!partido) return save;

  // Empate en eliminación directa → penales
  let saveActual = save;
  if (partido.golesLocal === partido.golesVisitante && partido.penalesLocal === undefined) {
    const [penL, penV] = simularPenales(rng);
    partido = { ...partido, penalesLocal: penL, penalesVisitante: penV };
    saveActual = { ...save, partidos: { ...save.partidos, [partido.id]: partido } };
  }

  const gano = ganadorPartido(partido) === quilmesId;
  const rivalId = partido.localId === quilmesId ? partido.visitanteId : partido.localId;
  const marcador =
    `${nombre(partido.localId)} ${partido.golesLocal} - ${partido.golesVisitante} ${nombre(partido.visitanteId)}` +
    (partido.penalesLocal !== undefined ? ` (pen. ${partido.penalesLocal}-${partido.penalesVisitante})` : '');

  // ── Derrota: copa terminada ────────────────────────────────────────────────
  if (!gano) {
    const esInter = copa.fase === 'inter-semifinal' || copa.fase === 'inter-final';
    const nuevoSave: SaveGame = {
      ...saveActual,
      copaInternacional: { ...copa, fase: 'terminada', eliminadoEn: copa.fase },
    };
    const msg = mensajeCopa(
      nuevoSave,
      `copa-out-${copa.competicionId}-${copa.fase}`,
      esInter
        ? `Quilmes cayó en la ${etiquetaFaseCopa(copa.fase)}`
        : `Quilmes eliminado en ${etiquetaFaseCopa(copa.fase).toLowerCase()} de la ${copaNombre}`,
      `${marcador}. ${nombre(rivalId)} fue más en la definición. ` +
        (esInter
          ? 'Igual, el Cervecero ya hizo historia: campeón de América.'
          : 'Hasta acá llegó el sueño internacional de esta temporada.'),
      esInter ? 'FIFA' : 'CONMEBOL',
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  // ── Victoria ───────────────────────────────────────────────────────────────
  // a) Rondas intermedias de la copa (octavos → cuartos → semifinal)
  const idxFase = FASES_ELIMINATORIA.indexOf(copa.fase);
  if (idxFase >= 0 && copa.fase !== 'final') {
    const siguiente = FASES_ELIMINATORIA[idxFase + 1];
    const rival = elegirRivalEliminatoria(saveActual, copa, rng);
    const fecha = FECHA_POR_FASE[siguiente]!;
    // Localía: cuartos de visitante, semi de local, final en sede neutral (sorteo).
    const quilmesLocal = siguiente === 'cuartos' ? false : siguiente === 'final' ? rng.next() < 0.5 : true;
    const nuevoPartido = crearPartidoCopa(
      copa.competicionId,
      fecha,
      quilmesLocal ? quilmesId : rival,
      quilmesLocal ? rival : quilmesId,
      `copa-${siguiente}`,
    );
    const premio = PREMIO_AVANCE[copa.tipo][copa.fase] ?? 0;
    let nuevoSave: SaveGame = {
      ...saveActual,
      partidos: { ...saveActual.partidos, [nuevoPartido.id]: nuevoPartido },
      copaInternacional: {
        ...copa,
        fase: siguiente,
        rivalesUsados: [...copa.rivalesUsados, rival],
      },
    };
    nuevoSave = aplicarBonos(nuevoSave, premio, 1, 5);
    const msg = mensajeCopa(
      nuevoSave,
      `copa-avanza-${copa.competicionId}-${siguiente}`,
      `¡QUILMES A ${etiquetaFaseCopa(siguiente).toUpperCase()} DE LA ${copaNombre.toUpperCase()}!`,
      `${marcador}. El Cervecero sigue en carrera. Próximo rival: ${nombre(rival)} ` +
        `(${etiquetaFaseCopa(siguiente)}${siguiente === 'final' ? ', final única en sede neutral' : ', partido único'}). ` +
        `Premio: $${premio.toLocaleString('es-AR')}.`,
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  // b) Final de la copa ganada → campeón (+ intercontinental si Libertadores)
  if (copa.fase === 'final') {
    const premio = PREMIO_AVANCE[copa.tipo].final ?? 0;
    const repDelta = copa.tipo === 'libertadores' ? 10 : 6;
    const campeonHist: CampeonHistorico = {
      temporada: save.temporadaActual,
      competicionId: copa.competicionId,
      competicionNombre: copaNombre,
      equipoId: quilmesId,
      tipo: 'copa',
    };
    let nuevoSave: SaveGame = {
      ...saveActual,
      palmares: [
        ...saveActual.palmares,
        { temporada: save.temporadaActual, logro: `Campeón de la ${copaNombre} (${save.temporadaActual})` },
      ],
      campeonesHistoricos: [...(saveActual.campeonesHistoricos ?? []), campeonHist],
    };
    nuevoSave = aplicarBonos(nuevoSave, premio, repDelta, 15);

    if (copa.tipo === 'sudamericana') {
      nuevoSave = {
        ...nuevoSave,
        copaInternacional: { ...copa, fase: 'terminada', campeonCopa: true },
      };
      const msg = mensajeCopa(
        nuevoSave,
        `copa-campeon-${copa.competicionId}`,
        '¡¡QUILMES CAMPEÓN DE LA COPA SUDAMERICANA!!',
        `${marcador}. ¡El Cervecero conquista América! Primera estrella internacional ` +
          `del club. Premio: $${premio.toLocaleString('es-AR')}. El barrio no duerme esta noche.`,
      );
      return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
    }

    // Libertadores → semifinal intercontinental vs campeón de Asia
    const campeonAsia = elegirCampeonRegion(nuevoSave, 'asia', rng);
    if (!campeonAsia) {
      nuevoSave = {
        ...nuevoSave,
        copaInternacional: { ...copa, fase: 'terminada', campeonCopa: true },
      };
      const msg = mensajeCopa(
        nuevoSave,
        `copa-campeon-${copa.competicionId}`,
        '¡¡QUILMES CAMPEÓN DE LA COPA LIBERTADORES!!',
        `${marcador}. ¡El Cervecero es el rey de América! Premio: $${premio.toLocaleString('es-AR')}.`,
      );
      return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
    }

    const fechaSemi = FECHA_POR_FASE['inter-semifinal']!;
    const quilmesLocalSemi = rng.next() < 0.5;
    const partidoSemi = crearPartidoCopa(
      copa.competicionId,
      fechaSemi,
      quilmesLocalSemi ? quilmesId : campeonAsia.id,
      quilmesLocalSemi ? campeonAsia.id : quilmesId,
      'copa-inter-semifinal',
    );
    nuevoSave = {
      ...nuevoSave,
      partidos: { ...nuevoSave.partidos, [partidoSemi.id]: partidoSemi },
      copaInternacional: {
        ...copa,
        fase: 'inter-semifinal',
        campeonCopa: true,
        rivalesUsados: [...copa.rivalesUsados, campeonAsia.id],
      },
    };
    const msg = mensajeCopa(
      nuevoSave,
      `copa-campeon-${copa.competicionId}`,
      '¡¡QUILMES CAMPEÓN DE LA COPA LIBERTADORES!!',
      `${marcador}. ¡El Cervecero es el rey de América! Premio: $${premio.toLocaleString('es-AR')}. ` +
        `Y esto sigue: como campeón de América, Quilmes jugará la Copa Intercontinental. ` +
        `Semifinal contra el campeón de Asia: ${campeonAsia.nombreCorto}. Si gana, la final ` +
        `será contra el campeón de Europa.`,
      'FIFA',
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  // c) Semifinal intercontinental ganada → final vs campeón de Europa
  if (copa.fase === 'inter-semifinal') {
    const campeonEuropa = elegirCampeonRegion(saveActual, 'europa', rng);
    const premio = PREMIO_INTER['inter-semifinal'] ?? 0;
    if (!campeonEuropa) {
      let nuevoSave: SaveGame = {
        ...saveActual,
        copaInternacional: { ...copa, fase: 'terminada' },
      };
      nuevoSave = aplicarBonos(nuevoSave, premio, 2, 5);
      return nuevoSave;
    }
    const fechaFinal = FECHA_POR_FASE['inter-final']!;
    const quilmesLocalFinal = rng.next() < 0.5;
    const partidoFinal = crearPartidoCopa(
      copa.competicionId,
      fechaFinal,
      quilmesLocalFinal ? quilmesId : campeonEuropa.id,
      quilmesLocalFinal ? campeonEuropa.id : quilmesId,
      'copa-inter-final',
    );
    let nuevoSave: SaveGame = {
      ...saveActual,
      partidos: { ...saveActual.partidos, [partidoFinal.id]: partidoFinal },
      copaInternacional: {
        ...copa,
        fase: 'inter-final',
        rivalesUsados: [...copa.rivalesUsados, campeonEuropa.id],
      },
    };
    nuevoSave = aplicarBonos(nuevoSave, premio, 2, 8);
    const msg = mensajeCopa(
      nuevoSave,
      `copa-inter-final-${copa.competicionId}`,
      '¡QUILMES A LA FINAL INTERCONTINENTAL!',
      `${marcador}. El Cervecero venció al campeón de Asia y jugará la FINAL ` +
        `INTERCONTINENTAL contra el campeón de Europa: ${campeonEuropa.nombreCorto}. ` +
        `Un solo partido por ser el mejor equipo del mundo. Premio por la semifinal: ` +
        `$${premio.toLocaleString('es-AR')}.`,
      'FIFA',
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  // d) Final intercontinental ganada → campeón del mundo
  if (copa.fase === 'inter-final') {
    const premio = PREMIO_INTER['inter-final'] ?? 0;
    const campeonHist: CampeonHistorico = {
      temporada: save.temporadaActual,
      competicionId: copa.competicionId,
      competicionNombre: 'Copa Intercontinental',
      equipoId: quilmesId,
      tipo: 'copa',
    };
    let nuevoSave: SaveGame = {
      ...saveActual,
      palmares: [
        ...saveActual.palmares,
        { temporada: save.temporadaActual, logro: `Campeón del Mundo — Copa Intercontinental (${save.temporadaActual})` },
      ],
      campeonesHistoricos: [...(saveActual.campeonesHistoricos ?? []), campeonHist],
      copaInternacional: { ...copa, fase: 'terminada', campeonMundo: true },
    };
    nuevoSave = aplicarBonos(nuevoSave, premio, 15, 20);
    const msg = mensajeCopa(
      nuevoSave,
      `copa-mundo-${copa.competicionId}`,
      '¡¡¡QUILMES CAMPEÓN DEL MUNDO!!!',
      `${marcador}. No es un sueño: QUILMES ES EL MEJOR EQUIPO DEL PLANETA. ` +
        `De la Primera Nacional a la cima del fútbol mundial. Premio: ` +
        `$${premio.toLocaleString('es-AR')}. Esto queda en la historia grande del club y del barrio.`,
      'FIFA',
    );
    return { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, msg] };
  }

  return saveActual;
}
