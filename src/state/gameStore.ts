// Store global del save — GDD sección 3.
// Fase 5: integra financeEngine, transferEngine, trainingEngine e injuryEngine
// tras cada avance de jornada.
// Cambios en vivo: el partido de Quilmes se simula por tramos (ventanas de
// cambios en 45', 60' y 75'); la sesión vive en el estado del store y solo se
// vuelca al save al finalizar el partido y la jornada.

import { create } from 'zustand';
import { VERSION } from '../version';
import type {
  CopaInternacionalState,
  Jugador,
  MensajeInbox,
  NombreFormacion,
  Partido,
  PlayoffLpfState,
  ReducidoInteractivoState,
  SaveGame,
  SesionPartido,
  SistemaJuego,
  StatsTemporada,
  TacticaJugador,
  ValorFlag,
} from '../domain/types';
import { cargarMundoInicial, cargarCalibracion } from '../data/loader';
import {
  generarFixture,
  calcularTabla,
  calcularTablaAnualLPF,
  obtenerParticipantesReducido,
  generarPartidosRondaReducido,
  nombreRondaPlayoff,
  simularPenales,
} from '../engine/tournamentEngine';
import {
  clasificacionCopas,
  iniciarFaseGrupos,
  procesarFaseCopa,
  nombreCopa,
  proximaFechaCopa,
  JORNADA_LOCAL_COPA,
} from '../engine/copaEngine';
import { generarCantera } from '../engine/youthEngine';
import {
  simularPartido,
  simularSegmento,
  elegirOnce,
  estaDisponible,
  staminaEnPartido,
  type AlineacionEquipo,
} from '../engine/matchEngine';
import { calcularMedia } from '../data/proceduralGen';
import { crearRng } from '../engine/rng';
import { aplicarBalanceJornada, calcularSalarioRenovacion } from '../engine/financeEngine';
import { procesarTransferencia as _procesarTransferencia } from '../engine/transferEngine';
import {
  intentarFichajeExterior as _intentarFichajeExterior,
  generarOfertasExterior,
  resolverOfertaExterior as _resolverOfertaExterior,
} from '../engine/exteriorEngine';
import { avanzarSemana } from '../engine/trainingEngine';
import { procesarFatiga, procesarLesiones, recuperarJugadores } from '../engine/injuryEngine';
import { actualizarFormaPartido, type LadoForma } from '../engine/formaEngine';
import {
  resolverCierreTemporada,
  avanzarTemporada,
  construirMensajeNoticiasMundo,
} from '../engine/seasonEngine';
import { construirResumenTemporada } from '../engine/resumenEngine';
import {
  evaluarEventos,
  aplicarEfecto,
  crearMensajeDesdeEvento,
  decisionesPendientes,
  resolverElegirOpcion,
  resolverOperativoPapelitos,
  resolverClasicoFantasma,
  descensosHistoricos,
  relacionAfa,
  relacionHinchada,
  puedeAscender,
  UMBRAL_HINCHADA_ALTA,
  UMBRAL_HINCHADA_BAJA,
} from '../engine/eventEngine';
import {
  evaluarEventosVestuario,
  evaluarEscandaloDoping,
  resolverEventoVestuario,
  seedResolucionVestuario,
} from '../engine/vestuarioEngine';
import {
  mensajeBienvenidaTapia,
  marcarPolemicaArbitral,
  aplicarDeclaracion,
} from '../engine/afaEngine';
import {
  generarMensajeResultado,
  mensajeCopaVisitante,
  mensajeRecordDescenso,
  mensajeVeteranoLibertadores,
} from '../engine/mensajesEngine';
import { procesarMercadoIA, VENTANA_MITAD, estaEnVentana, esAperturaDeVentana } from '../engine/aiTransferEngine';
import {
  TACTICA_DEFAULT,
  migrarSave,
  migrarClaveLegacy,
  guardarEnRanura,
  cargarDeRanura,
  borrarRanura as borrarRanuraStorage,
  listarRanuras,
  getRanuraActiva,
  setRanuraActiva,
  importarSaveDesdeJson,
  exportarSaveComoArchivo,
  type ResumenRanura,
} from './persistence';

/** Tramos del partido y ventanas de cambios (al final de cada uno menos el último). */
const TRAMOS: { desde: number; hasta: number }[] = [
  { desde: 1, hasta: 45 },
  { desde: 46, hasta: 60 },
  { desde: 61, hasta: 75 },
  { desde: 76, hasta: 90 },
];

/** Devuelve una copia de las flags sin las claves indicadas (las flags son un Record). */
function sinFlags(
  flags: Record<string, ValorFlag>,
  claves: string[],
): Record<string, ValorFlag> {
  const out: Record<string, ValorFlag> = {};
  for (const [k, v] of Object.entries(flags)) {
    if (!claves.includes(k)) out[k] = v;
  }
  return out;
}

function getPlantel(save: SaveGame, equipoId: string): Jugador[] {
  return (save.equipos[equipoId]?.jugadores ?? [])
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));
}

/**
 * Plantel del club del jugador en condiciones de jugar la próxima fecha: sin
 * lesionados y sin sancionados. Es la lista de la que salen tanto el XI como el
 * BANCO — un expulsado que se pierde la fecha no puede entrar como cambio.
 */
function plantelConvocable(save: SaveGame): Jugador[] {
  return getPlantel(save, save.clubJugador).filter((j) => estaDisponible(j, save.jornadaActual));
}

/**
 * Arma el XI de Quilmes para la próxima fecha respetando la alineación manual
 * de la pantalla Táctica, pero filtrando a los que no pueden jugar (una roja de
 * la fecha pasada deja al titular guardado fuera de la lista). Si la alineación
 * manual queda incompleta, se completa con los mejores disponibles en vez de
 * caerse a un forfait.
 */
function armarOnceQuilmes(save: SaveGame, idsManual?: string[]): Jugador[] {
  const convocables = plantelConvocable(save);
  const formacion = save.tacticaJugador.formacion;
  const porId = new Map(convocables.map((j) => [j.id, j]));
  const manual = (idsManual ?? [])
    .map((id) => porId.get(id))
    .filter((j): j is Jugador => Boolean(j));

  if (manual.length === 11) return manual;
  if (manual.length === 0) return elegirOnce(convocables, formacion);

  const elegidos = new Set(manual.map((j) => j.id));
  const relleno = elegirOnce(
    convocables.filter((j) => !elegidos.has(j.id)),
    formacion,
  );
  return [...manual, ...relleno].slice(0, 11);
}

export function crearSaveVacio(seed: string): SaveGame {
  return {
    version: VERSION,
    seed,
    fechaCreacion: new Date().toISOString(),
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: {},
    jugadores: {},
    competiciones: {},
    partidos: {},
    clubJugador: 'quilmes',
    tacticaJugador: { ...TACTICA_DEFAULT },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
    cantera: {},
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

export function crearSaveInicial(seed: string): SaveGame {
  const mundo = cargarMundoInicial();
  const base: SaveGame = {
    ...crearSaveVacio(seed),
    equipos: mundo.equipos,
    jugadores: { ...mundo.jugadores },
    competiciones: mundo.competiciones,
  };
  const partidos: Record<string, Partido> = {};
  for (const comp of Object.values(mundo.competiciones)) {
    const rngFixture = crearRng(`${seed}:fixture:${comp.id}`);
    for (const p of generarFixture(comp, rngFixture)) {
      partidos[p.id] = p;
    }
  }

  // Cantera inicial del club del jugador: una camada de juveniles para sumar o
  // descartar desde la primera temporada.
  const rngCantera = crearRng(`${seed}:cantera:${base.temporadaActual}`);
  const camada = generarCantera({
    equipoId: base.clubJugador,
    temporada: base.temporadaActual,
    perfil: cargarCalibracion('nacional'),
    rng: rngCantera,
  });
  for (const juv of camada) base.jugadores[juv.id] = juv;
  const cantera = { [base.clubJugador]: camada.map((j) => j.id) };

  // Primer mensaje de la partida: el saludo del presidente de la AFA al DT que
  // acaba de asumir. Sin opciones, así no frena la pre-temporada.
  return {
    ...base,
    partidos,
    cantera,
    bandejaEntrada: [mensajeBienvenidaTapia(base)],
  };
}

/**
 * Guarda el save en la ranura activa. Si falla (cuota llena / storage
 * deshabilitado) publica el motivo en `errorGuardado` para que la UI avise;
 * el setState va en microtask porque autosave corre dentro de callbacks de set().
 */
function autosave(save: SaveGame): void {
  const resultado = guardarEnRanura(getRanuraActiva(), save);
  const motivo = resultado.ok ? null : resultado.motivo;
  queueMicrotask(() => {
    if (useGameStore.getState().errorGuardado !== motivo) {
      useGameStore.setState({ errorGuardado: motivo });
    }
  });
}

/**
 * Estado inicial de persistencia: si existe el save único del sistema viejo lo
 * mueve a una ranura, y carga la partida de la ranura activa (si hay).
 */
function cargarSaveInicial(): { save: SaveGame | null; ranuraActiva: number } {
  migrarClaveLegacy();
  const ranuraActiva = getRanuraActiva();
  return { save: cargarDeRanura(ranuraActiva), ranuraActiva };
}

// ── Pipeline post-jornada (compartido por avance simple e interactivo) ─────────

/**
 * Aplica todos los engines de management tras una jornada ya simulada.
 * `save` debe traer jornadaActual y partidos ya actualizados. Devuelve el nuevo
 * save (sin autosave: lo hace el caller). No muta el save recibido.
 */
function aplicarPostJornada(
  save: SaveGame,
  jornada: number,
  partidoQuilmes: Partido | undefined,
  titularesQuilmesEnPartido: string[],
): SaveGame {
  let nuevoSave = save;
  const quilmesId = save.clubJugador;

  // ── 1. Stats de temporada del partido de Quilmes ──────────────────────────
  // Alimentan el motor de progresión: partidos jugados, goles, asistencias
  // (derivadas de cada gol con un rng aparte, sin tocar el motor de partido),
  // amarillas, rojas y vallas invictas (si Quilmes no recibió goles).
  if (partidoQuilmes) {
    const jugadoresActualizados = { ...nuevoSave.jugadores };
    const mut = (id: string, fn: (j: Jugador) => StatsTemporada) => {
      const j = jugadoresActualizados[id];
      if (j) jugadoresActualizados[id] = { ...j, statsTemporada: fn(j) };
    };

    // Partidos jugados: todos los que participaron (titulares + ingresados).
    for (const id of titularesQuilmesEnPartido) {
      mut(id, (j) => ({ ...j.statsTemporada, partidos: j.statsTemporada.partidos + 1 }));
    }

    for (const evento of partidoQuilmes.eventos) {
      if (!jugadoresActualizados[evento.jugadorId]) continue;
      if (evento.tipo === 'gol') {
        mut(evento.jugadorId, (j) => ({ ...j.statsTemporada, goles: j.statsTemporada.goles + 1 }));
        // La asistencia viene resuelta por el motor de partido (compañero en
        // cancha del equipo que anotó); ausente = jugada individual.
        if (evento.asistenteId) {
          mut(evento.asistenteId, (j) => ({
            ...j.statsTemporada,
            asistencias: j.statsTemporada.asistencias + 1,
          }));
        }
      } else if (evento.tipo === 'amarilla') {
        mut(evento.jugadorId, (j) => ({ ...j.statsTemporada, amarillas: j.statsTemporada.amarillas + 1 }));
      } else if (evento.tipo === 'roja') {
        mut(evento.jugadorId, (j) => ({ ...j.statsTemporada, rojas: j.statsTemporada.rojas + 1 }));
        // Sanción automática: el jugador se pierde la siguiente jornada.
        const jExpulsado = jugadoresActualizados[evento.jugadorId];
        if (jExpulsado) {
          jugadoresActualizados[evento.jugadorId] = { ...jExpulsado, suspendidoHasta: jornada + 1 };
        }
      }
    }

    // Valla invicta: Quilmes no recibió goles → suma para arqueros y defensores.
    const quilmesEsLocal = partidoQuilmes.localId === quilmesId;
    const golesEnContra = quilmesEsLocal ? partidoQuilmes.golesVisitante : partidoQuilmes.golesLocal;
    if (golesEnContra === 0) {
      for (const id of titularesQuilmesEnPartido) {
        const j = jugadoresActualizados[id];
        if (j && (j.posicion === 'ARQ' || j.posicion === 'DEF')) {
          mut(id, (jj) => ({
            ...jj.statsTemporada,
            vallasInvictas: (jj.statsTemporada.vallasInvictas ?? 0) + 1,
          }));
        }
      }
    }

    nuevoSave = { ...nuevoSave, jugadores: jugadoresActualizados };
  }

  // ── 1b. Humor de la tribuna según el resultado (GDD §9) ───────────────────
  // La hinchada mira la tabla, no las conferencias: ganar la levanta, perder la
  // calienta y las goleadas pesan doble. Sin partido, vuelve de a poco a la
  // neutralidad. Es la tercera punta del triángulo (vestuario / tribuna / AFA)
  // y se paga en la cancha: mueve la localía y la taquilla.
  if (partidoQuilmes) {
    const esLocal = partidoQuilmes.localId === quilmesId;
    const gf = esLocal ? partidoQuilmes.golesLocal : partidoQuilmes.golesVisitante;
    const gc = esLocal ? partidoQuilmes.golesVisitante : partidoQuilmes.golesLocal;
    // Simétrico a propósito: un equipo que gana tanto como pierde mantiene a su
    // gente donde estaba. Solo una campaña realmente mala hunde a la tribuna, y
    // se sale de ahí ganando (si no, el equipo flojo entraba en una espiral de
    // la que no podía salir: menos localía, menos plata y menos moral).
    const goleada = Math.abs(gf - gc) >= 3 ? 1 : 0;
    const delta = gf > gc ? 2 + goleada : gf === gc ? 0 : -(2 + goleada);
    if (delta !== 0) {
      nuevoSave = aplicarEfecto(nuevoSave, { tipo: 'modRelacionHinchada', delta });
    }
  } else {
    const humor = relacionHinchada(nuevoSave);
    if (humor !== 50) {
      nuevoSave = aplicarEfecto(nuevoSave, {
        tipo: 'modRelacionHinchada',
        delta: Math.sign(50 - humor),
      });
    }
  }

  // ── 1b-2. Moral del plantel según el resultado (GDD §8) ───────────────────
  // Ganar levanta, perder golpea; el empate apenas mueve. Los que jugaron lo
  // sienten más que los que miraron desde afuera. Sin partido, la moral del
  // plantel deriva 1 punto hacia su base (70). Encima juega la tribuna: una
  // hinchada enamorada empuja al vestuario y una hinchada caliente lo desgasta,
  // así que tener a la gente en contra tiene precio adentro del club.
  {
    const plantelQ = nuevoSave.equipos[quilmesId]?.jugadores ?? [];
    let deltaTitular = 0;
    let deltaResto = 0;
    if (partidoQuilmes) {
      const esLocal = partidoQuilmes.localId === quilmesId;
      const golesFavor = esLocal ? partidoQuilmes.golesLocal : partidoQuilmes.golesVisitante;
      const golesContra = esLocal ? partidoQuilmes.golesVisitante : partidoQuilmes.golesLocal;
      if (golesFavor > golesContra) { deltaTitular = 5; deltaResto = 2; }
      else if (golesFavor === golesContra) { deltaTitular = 1; deltaResto = 0; }
      else { deltaTitular = -5; deltaResto = -2; }
    }
    const humor = relacionHinchada(nuevoSave);
    const climaTribuna =
      humor >= UMBRAL_HINCHADA_ALTA ? 1 : humor <= UMBRAL_HINCHADA_BAJA ? -1 : 0;
    const participo = new Set(titularesQuilmesEnPartido);
    const jugadoresMoral = { ...nuevoSave.jugadores };
    for (const id of plantelQ) {
      const j = jugadoresMoral[id];
      if (!j) continue;
      const base = partidoQuilmes
        ? (participo.has(id) ? deltaTitular : deltaResto)
        : Math.sign(70 - j.moral);
      // Arriba de 85 la moral cuesta cada vez más: el plantel eufórico ya no se
      // entusiasma con una victoria más (mismo criterio que modMoralPlantel).
      const bruto = base + climaTribuna;
      const delta = bruto > 0 && j.moral >= 85 ? Math.round(bruto * 0.35) : bruto;
      if (delta === 0) continue;
      jugadoresMoral[id] = {
        ...j,
        moral: Math.min(100, Math.max(0, j.moral + delta)),
      };
    }
    nuevoSave = { ...nuevoSave, jugadores: jugadoresMoral };
  }

  // ── 1c. Forma de TODOS los equipos con partido jugado esta jornada ───────
  // A diferencia de moral (arriba, solo Quilmes), la forma es un dato del
  // mundo: cada equipo que jugó esta jornada actualiza la racha de quienes
  // participaron. Para Quilmes se usa el XI real (titularesQuilmesEnPartido,
  // con ingresados); para el resto se reconstruye el mismo 11 que armó
  // elegirOnce al simular (nada cambió en el plantel desde entonces, así que
  // da exactamente la misma alineación). Partidos sin eventos (forfait por
  // plantel incompleto) se saltean: no hay datos fiables de quién jugó.
  {
    const partidosJornada = Object.values(nuevoSave.partidos).filter(
      (p) => p.fecha === jornada && p.jugado && p.eventos.length > 0,
    );
    let jugadoresForma = nuevoSave.jugadores;
    for (const partido of partidosJornada) {
      const ladoDe = (equipoId: string): LadoForma => {
        const plantelIds = nuevoSave.equipos[equipoId]?.jugadores ?? [];
        const jugaronIds =
          equipoId === quilmesId
            ? titularesQuilmesEnPartido
            : elegirOnce(getPlantel(nuevoSave, equipoId)).map((j) => j.id);
        return { plantelIds, jugaronIds };
      };
      jugadoresForma = actualizarFormaPartido(
        jugadoresForma,
        partido,
        ladoDe(partido.localId),
        ladoDe(partido.visitanteId),
      );
    }
    nuevoSave = { ...nuevoSave, jugadores: jugadoresForma };
  }

  // ── 2. Fatiga del plantel de Quilmes (según resistencia) ──────────────────
  const club = nuevoSave.equipos[quilmesId];
  const plantelIds = club?.jugadores ?? [];
  nuevoSave = {
    ...nuevoSave,
    jugadores: procesarFatiga(nuevoSave.jugadores, titularesQuilmesEnPartido, plantelIds),
  };

  // Limpiar sanciones cuya jornada de suspensión ya transcurrió.
  const jugadoresConSancion = plantelIds.filter(
    (id) => (nuevoSave.jugadores[id]?.suspendidoHasta ?? Infinity) <= jornada,
  );
  if (jugadoresConSancion.length > 0) {
    const jLimpios = { ...nuevoSave.jugadores };
    for (const id of jugadoresConSancion) {
      const j = jLimpios[id];
      if (j) jLimpios[id] = { ...j, suspendidoHasta: undefined };
    }
    nuevoSave = { ...nuevoSave, jugadores: jLimpios };
  }

  // ── 3. Lesiones del partido de Quilmes ────────────────────────────────────
  if (partidoQuilmes) {
    nuevoSave = procesarLesiones(nuevoSave, partidoQuilmes.eventos);
  }

  // ── 4. Recuperación semanal de lesionados ─────────────────────────────────
  nuevoSave = { ...nuevoSave, jugadores: recuperarJugadores(nuevoSave.jugadores) };

  // ── 5. Balance financiero ─────────────────────────────────────────────────
  nuevoSave = aplicarBalanceJornada(nuevoSave, jornada);

  // ── 6. Entrenamiento (cada 2 jornadas = 1 semana de desarrollo) ───────────
  if (jornada % 2 === 0) {
    const rngTraining = crearRng(`${save.seed}:training:${jornada}`);
    nuevoSave = {
      ...nuevoSave,
      jugadores: avanzarSemana(nuevoSave.jugadores, plantelIds, rngTraining),
    };
  }

  // ── 7. Favor de la bruja: el buff dura unos pocos partidos (GDD §9.2) ──────
  if (partidoQuilmes && nuevoSave.flags.favorBruja) {
    const restantes = Number(nuevoSave.flags.favorBrujaPartidos ?? 0) - 1;
    let flags: Record<string, ValorFlag> = { ...nuevoSave.flags, favorBrujaPartidos: restantes };
    if (restantes <= 0) flags = sinFlags(flags, ['favorBruja', 'favorBrujaPartidos']);
    nuevoSave = { ...nuevoSave, flags };
  }

  // ── 7b. Operativo papelitos: se consume con el resultado del clásico ───────
  if (partidoQuilmes) {
    nuevoSave = resolverOperativoPapelitos(nuevoSave, partidoQuilmes);
  }

  // ── 7c. Clásico fantasma: el primer Quilmes–Argentino desde 1981 (GDD §9) ──
  if (partidoQuilmes) {
    nuevoSave = resolverClasicoFantasma(nuevoSave, partidoQuilmes);
  }

  // ── 7d. ¿Quedó el arbitraje en discusión? (GDD §9, relación con la AFA) ────
  // Deja la flag ANTES de evaluar el catálogo: la conferencia de prensa
  // (evento `conferencia-el-arbitro`) dispara en esta misma pasada.
  if (partidoQuilmes) {
    nuevoSave = marcarPolemicaArbitral(nuevoSave, partidoQuilmes);
  }

  // ── 8. Sistema de eventos (GDD §9) ────────────────────────────────────────
  const compJugador =
    nuevoSave.competiciones[club?.categoriaActual ?? ''] ??
    Object.values(nuevoSave.competiciones)[0];
  // Solo fechas de la fase regular (< 999): las especiales (Reducido 1001+,
  // playoffs LPF, copas 3001+) inflarían el total y los disparadores por
  // jornada (mitadDeTorneo, zonaDescenso) no volverían a acertar nunca.
  const jornadasTotales = compJugador
    ? Math.max(
        ...Object.values(nuevoSave.partidos)
          .filter((p) => p.competicionId === compJugador.id && p.fecha < 999)
          .map((p) => p.fecha),
        0,
      )
    : 0;
  const rngEventos = crearRng(`${save.seed}:eventos:${save.temporadaActual}:${jornada}`);
  const disparos = evaluarEventos(nuevoSave, { jornada, jornadasTotales, rng: rngEventos });
  for (const disparo of disparos) {
    const mensaje = crearMensajeDesdeEvento(disparo, nuevoSave);
    // Si la misma jornada se reprocesa (saves reparados, dobles pasadas), el
    // mensaje ya existe: no duplicar el id ni re-aplicar los efectos — un id
    // repetido en la bandeja dejaba la decisión imposible de resolver.
    if (nuevoSave.bandejaEntrada.some((m) => m.id === mensaje.id)) continue;
    for (const efecto of disparo.efectosInmediatos) {
      nuevoSave = aplicarEfecto(nuevoSave, efecto);
    }
    nuevoSave = { ...nuevoSave, bandejaEntrada: [...nuevoSave.bandejaEntrada, mensaje] };
  }

  // ── 8a-bis. Eventos de vestuario (jugadores concretos, decisión del DT) ───
  // Van aparte del catálogo declarativo: sus disparadores necesitan elegir
  // jugadores del plantel. A lo sumo uno por jornada, con cooldown propio.
  {
    const rngVestuario = crearRng(
      `${save.seed}:vestuario:${save.temporadaActual}:${jornada}`,
    );
    nuevoSave = evaluarEventosVestuario(nuevoSave, rngVestuario);
  }

  // ── 8a-ter. Antidóping: chequeo de escándalo si mejoraDudosa está activa ──
  // Corre cada jornada en la que el DT aceptó las "vitaminas". A los 8 jornadas
  // expira en silencio; antes puede saltar el control sorpresa (10 % por fecha).
  if (nuevoSave.flags.mejoraDudosa) {
    const rngDoping = crearRng(
      `${save.seed}:doping:${save.temporadaActual}:${jornada}`,
    );
    nuevoSave = evaluarEscandaloDoping(nuevoSave, rngDoping);
  }

  // ── 8b. Ofertas del exterior por las figuras de Quilmes (apertura de ventana) ─
  // Corre en la apertura de la ventana de mitad de temporada (la de inicio se
  // dispara en el rollover de temporada). generarOfertasExterior ya valida la
  // apertura internamente (PLAN-EXTERIOR §4, Sesión 5).
  if (esAperturaDeVentana(jornada)) {
    const rngOfertasExt = crearRng(
      `${save.seed}:ofertas-exterior:${save.temporadaActual}:${jornada}`,
    );
    const ofertasExt = generarOfertasExterior(nuevoSave, rngOfertasExt);
    if (ofertasExt.length > 0) {
      nuevoSave = {
        ...nuevoSave,
        bandejaEntrada: [...nuevoSave.bandejaEntrada, ...ofertasExt],
      };
    }
  }

  // ── 9. Mensajes de ambiente (comisión / hinchada) según el resultado ──────
  if (partidoQuilmes) {
    const rngMensajes = crearRng(`${save.seed}:mensajes:${save.temporadaActual}:${jornada}`);
    const mensajeAmbiente = generarMensajeResultado(nuevoSave, partidoQuilmes, rngMensajes);
    if (mensajeAmbiente) {
      nuevoSave = {
        ...nuevoSave,
        bandejaEntrada: [...nuevoSave.bandejaEntrada, mensajeAmbiente],
      };
    }
  }

  // ── 9b. Noches de copa: ganar de visitante en copa internacional (3001+) ──
  if (partidoQuilmes && jornada >= 3001) {
    const mensajeCopa = mensajeCopaVisitante(nuevoSave, partidoQuilmes);
    if (mensajeCopa) {
      nuevoSave = {
        ...nuevoSave,
        bandejaEntrada: [...nuevoSave.bandejaEntrada, mensajeCopa],
      };
    }
  }

  return nuevoSave;
}

/** Simula un tramo del partido en curso con el XI vigente de la sesión. */
function simularTramoDeSesion(save: SaveGame, sesion: SesionPartido, tramoIdx: number) {
  const tramo = TRAMOS[tramoIdx];
  const quilmesEquipo = save.equipos[save.clubJugador];
  const rivalEquipo = save.equipos[sesion.rivalId];
  const quilmesTitulares = sesion.titularesIds
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));
  // Bajas del rival en este partido: los lesionados los reemplaza la IA con su
  // banco (se excluyen y elegirOnce completa); los expulsados achican el XI.
  const bajasRival = new Set([
    ...(sesion.rivalExpulsados ?? []),
    ...(sesion.rivalLesionados ?? []),
  ]);
  const enCanchaRival = Math.max(7, 11 - (sesion.rivalExpulsados?.length ?? 0));
  const plantelRivalDisponible = getPlantel(save, sesion.rivalId).filter(
    (j) => !bajasRival.has(j.id),
  );
  const rivalTitularesBase = elegirOnce(plantelRivalDisponible).slice(0, enCanchaRival);
  // El DT rival también refresca piernas en las ventanas ya pasadas.
  const { titulares: rivalTitulares, entradas: entradasRival } = emularCambiosRival(
    rivalTitularesBase,
    plantelRivalDisponible,
    tramoIdx,
  );
  const entradasQuilmes = sesion.entradas ?? {};

  const quilmesAline: AlineacionEquipo = { equipo: quilmesEquipo, titulares: quilmesTitulares };
  const rivalAline: AlineacionEquipo = { equipo: rivalEquipo, titulares: rivalTitulares };
  const rng = crearRng(`${save.seed}:partido:${sesion.partidoId}:t${tramoIdx}`);
  const sistemaQuilmes = sesion.sistema ?? save.tacticaJugador.sistema;
  const formacionQuilmes = sesion.formacion ?? save.tacticaJugador.formacion;

  const res = sesion.quilmesEsLocal
    ? simularSegmento({
        local: quilmesAline, visitante: rivalAline, desde: tramo.desde, hasta: tramo.hasta,
        rng, flags: save.flags, sistemaLocal: sistemaQuilmes, sistemaVisitante: 'equilibrado',
        formacionLocal: formacionQuilmes,
        entradasLocal: entradasQuilmes, entradasVisitante: entradasRival,
      })
    : simularSegmento({
        local: rivalAline, visitante: quilmesAline, desde: tramo.desde, hasta: tramo.hasta,
        rng, flags: save.flags, sistemaLocal: 'equilibrado', sistemaVisitante: sistemaQuilmes,
        formacionVisitante: formacionQuilmes,
        entradasLocal: entradasRival, entradasVisitante: entradasQuilmes,
      });

  const golesQuilmes = sesion.quilmesEsLocal ? res.golesLocal : res.golesVisitante;
  const golesRival = sesion.quilmesEsLocal ? res.golesVisitante : res.golesLocal;
  return { golesQuilmes, golesRival, eventos: res.eventos };
}

/**
 * Aplica a la sesión las bajas (rojas y lesiones) ocurridas en los eventos de un
 * tramo recién jugado: los caídos de Quilmes dejan la cancha (el expulsado no se
 * puede reemplazar; el lesionado deja un hueco que un cambio puede cubrir) y las
 * bajas del rival se registran para el XI de los tramos siguientes.
 */
function aplicarBajasTramo(
  sesion: SesionPartido,
  eventosTramo: { tipo: string; equipoId: string; jugadorId: string }[],
  quilmesId: string,
): SesionPartido {
  let titularesIds = sesion.titularesIds;
  let bancaIds = sesion.bancaIds;
  let sustituidos = sesion.sustituidos ?? [];
  const expulsados = [...(sesion.expulsados ?? [])];
  const lesionadosPartido = [...(sesion.lesionadosPartido ?? [])];
  const rivalExpulsados = [...(sesion.rivalExpulsados ?? [])];
  const rivalLesionados = [...(sesion.rivalLesionados ?? [])];

  for (const ev of eventosTramo) {
    if (ev.tipo !== 'roja' && ev.tipo !== 'lesion') continue;
    if (ev.equipoId === quilmesId) {
      if (!titularesIds.includes(ev.jugadorId)) continue; // ya salió antes
      titularesIds = titularesIds.filter((id) => id !== ev.jugadorId);
      // Va al banco como "fuera del partido": la UI lo muestra y no puede volver.
      bancaIds = bancaIds.includes(ev.jugadorId) ? bancaIds : [...bancaIds, ev.jugadorId];
      sustituidos = sustituidos.includes(ev.jugadorId) ? sustituidos : [...sustituidos, ev.jugadorId];
      if (ev.tipo === 'roja') expulsados.push(ev.jugadorId);
      else lesionadosPartido.push(ev.jugadorId);
    } else {
      if (ev.tipo === 'roja' && !rivalExpulsados.includes(ev.jugadorId)) {
        rivalExpulsados.push(ev.jugadorId);
      } else if (ev.tipo === 'lesion' && !rivalLesionados.includes(ev.jugadorId)) {
        rivalLesionados.push(ev.jugadorId);
      }
    }
  }

  return {
    ...sesion,
    titularesIds,
    bancaIds,
    sustituidos,
    expulsados,
    lesionadosPartido,
    rivalExpulsados,
    rivalLesionados,
  };
}

/** Umbral de energía bajo el cual conviene sacar a un titular cansado (GDD §8). */
const UMBRAL_CANSANCIO = 0.8;
/** Cambios automáticos máximos en las ventanas tempranas (45'/60'): se guardan piernas para el final. */
const MAX_CAMBIOS_POR_VENTANA = 2;

/**
 * Rendimiento esperado de un jugador de acá al final del partido: media de
 * juego × energía que le va a quedar al 90'. `minutosAlNoventa` son los minutos
 * que le tocaría jugar (90 para un titular, 90 − ventana para un suplente).
 */
function valorProyectadoAl90(j: Jugador, minutosAlNoventa: number): number {
  return calcularMedia(j.posicion, j.atributos) * staminaEnPartido(j, minutosAlNoventa);
}

/**
 * Cambios automáticos por cansancio para "saltar al final": en cada ventana
 * (45'/60'/75') saca a los titulares que llegan fundidos al 90' (proyección,
 * no la energía del momento) y mete al suplente de su posición que más rinde,
 * pero SOLO si el fresco proyecta mejor que el cansado — nunca degrada el
 * equipo por cambiar por cambiar. Solo mueve jugadores, uno por uno — nunca
 * toca sistema ni formación.
 */
function autoSustituirPorCansancio(
  sesion: SesionPartido,
  save: SaveGame,
  minuto: number,
): SesionPartido {
  if (sesion.cambiosRestantes <= 0) return sesion;
  const jugadores = save.jugadores;
  const sustituidosSet = new Set(sesion.sustituidos ?? []);
  const entradasPrevias = sesion.entradas ?? {};

  // Titulares que llegan fundidos al final, los más vaciados primero. Los que
  // entraron desde el banco en este partido no se recambian.
  const cansados = sesion.titularesIds
    .map((id) => jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .filter((j) => entradasPrevias[j.id] === undefined)
    .map((j) => ({ jugador: j, stamina90: staminaEnPartido(j, 90) }))
    .filter((x) => x.stamina90 < UMBRAL_CANSANCIO)
    .sort((a, b) => a.stamina90 - b.stamina90);

  const maxVentana = Math.min(
    sesion.cambiosRestantes,
    minuto < 75 ? MAX_CAMBIOS_POR_VENTANA : sesion.cambiosRestantes,
  );
  const usados = new Set<string>();
  const salidaIds: string[] = [];
  const entradaIds: string[] = [];

  for (const { jugador } of cansados) {
    if (entradaIds.length >= maxVentana) break;
    const suplente = sesion.bancaIds
      .filter((id) => !sustituidosSet.has(id) && !usados.has(id))
      .map((id) => jugadores[id])
      .filter((j): j is Jugador => Boolean(j) && j.posicion === jugador.posicion)
      .sort((a, b) => valorProyectadoAl90(b, 90 - minuto) - valorProyectadoAl90(a, 90 - minuto))[0];
    if (!suplente) continue;
    // El cambio tiene que mejorar al equipo: fresco proyectado > cansado proyectado.
    if (valorProyectadoAl90(suplente, 90 - minuto) <= valorProyectadoAl90(jugador, 90)) continue;
    salidaIds.push(jugador.id);
    entradaIds.push(suplente.id);
    usados.add(suplente.id);
  }

  if (salidaIds.length === 0) return sesion;

  const reemplazo = new Map<string, string>();
  salidaIds.forEach((id, i) => reemplazo.set(id, entradaIds[i]));
  const titularesIds = sesion.titularesIds.map((id) => reemplazo.get(id) ?? id);
  const entradaSet = new Set(entradaIds);
  const bancaIds = [...sesion.bancaIds.filter((id) => !entradaSet.has(id)), ...salidaIds];
  const entradas = { ...entradasPrevias };
  for (const id of entradaIds) entradas[id] = minuto;

  return {
    ...sesion,
    titularesIds,
    bancaIds,
    sustituidos: [...(sesion.sustituidos ?? []), ...salidaIds],
    entradas,
    participaronIds: [...new Set([...sesion.participaronIds, ...entradaIds])],
    cambiosRestantes: sesion.cambiosRestantes - entradaIds.length,
  };
}

/**
 * Emula los cambios del DT rival (la IA no tiene sesión propia): para cada
 * ventana ya pasada (45'/60'/75' según el tramo a jugar) reemplaza a los
 * titulares que llegan fundidos al 90' por el mejor suplente de su posición,
 * con la misma regla que Quilmes (solo si el fresco proyecta mejor, máx. 2 por
 * ventana temprana, 5 en total). Es determinista y se recomputa por tramo con
 * los mismos insumos, así que las "decisiones" son consistentes entre tramos.
 */
function emularCambiosRival(
  titulares: Jugador[],
  plantelDisponible: Jugador[],
  tramoIdx: number,
): { titulares: Jugador[]; entradas: Record<string, number> } {
  const entradas: Record<string, number> = {};
  if (tramoIdx === 0) return { titulares, entradas };

  let xi = [...titulares];
  const enCancha = new Set(xi.map((j) => j.id));
  const salieron = new Set<string>();
  let cambios = 5;

  for (const ventana of [45, 60, 75]) {
    if (ventana >= TRAMOS[tramoIdx].desde) break;
    const maxVentana = Math.min(cambios, ventana < 75 ? MAX_CAMBIOS_POR_VENTANA : cambios);
    let hechos = 0;
    const cansados = xi
      .filter((j) => entradas[j.id] === undefined)
      .map((j) => ({ jugador: j, stamina90: staminaEnPartido(j, 90) }))
      .filter((x) => x.stamina90 < UMBRAL_CANSANCIO)
      .sort((a, b) => a.stamina90 - b.stamina90);
    for (const { jugador } of cansados) {
      if (hechos >= maxVentana) break;
      const suplente = plantelDisponible
        .filter((c) => !enCancha.has(c.id) && !salieron.has(c.id) && c.posicion === jugador.posicion)
        .sort((a, b) => valorProyectadoAl90(b, 90 - ventana) - valorProyectadoAl90(a, 90 - ventana))[0];
      if (!suplente) continue;
      if (valorProyectadoAl90(suplente, 90 - ventana) <= valorProyectadoAl90(jugador, 90)) continue;
      xi = xi.map((t) => (t.id === jugador.id ? suplente : t));
      enCancha.delete(jugador.id);
      enCancha.add(suplente.id);
      salieron.add(jugador.id);
      entradas[suplente.id] = ventana;
      cambios--;
      hechos++;
    }
  }
  return { titulares: xi, entradas };
}

/** Construye el Partido final de Quilmes a partir de la sesión completada. */
function partidoDesdeSesion(sesion: SesionPartido, save: SaveGame): Partido {
  const quilmesId = save.clubJugador;
  const localId = sesion.quilmesEsLocal ? quilmesId : sesion.rivalId;
  const visitanteId = sesion.quilmesEsLocal ? sesion.rivalId : quilmesId;
  const golesLocal = sesion.quilmesEsLocal ? sesion.golesQuilmes : sesion.golesRival;
  const golesVisitante = sesion.quilmesEsLocal ? sesion.golesRival : sesion.golesQuilmes;

  // Arquero real de cada lado, para que las vallas invictas se acrediten bien.
  // Quilmes: el ARQ del XI final (si el arquero salió, el que participó).
  const esArq = (id: string) => save.jugadores[id]?.posicion === 'ARQ';
  const arqueroQuilmes =
    sesion.titularesIds.find(esArq) ?? sesion.participaronIds.find(esArq);
  // Rival: el mismo XI que usó el último tramo (elegirOnce sin las bajas del partido).
  const bajasRival = new Set([
    ...(sesion.rivalExpulsados ?? []),
    ...(sesion.rivalLesionados ?? []),
  ]);
  const arqueroRival = elegirOnce(
    getPlantel(save, sesion.rivalId).filter((j) => !bajasRival.has(j.id)),
  ).find((j) => j.posicion === 'ARQ')?.id;

  return {
    id: sesion.partidoId,
    competicionId: sesion.competicionId,
    fecha: sesion.jornada,
    localId,
    visitanteId,
    jugado: true,
    golesLocal,
    golesVisitante,
    eventos: [...sesion.eventos].sort((a, b) => a.minuto - b.minuto),
    arqueroLocalId: sesion.quilmesEsLocal ? arqueroQuilmes : arqueroRival,
    arqueroVisitanteId: sesion.quilmesEsLocal ? arqueroRival : arqueroQuilmes,
  };
}

/**
 * Avanza la máquina de estados de la copa internacional si la jornada recién
 * jugada fue una fecha de copa (3001+). No-op en jornadas de liga.
 * Si la fecha era un desvío intercalado (jornadaReanudar presente), restaura
 * la jornada local para que el torneo doméstico continúe donde estaba.
 */
function procesarCopaTrasJornada(save: SaveGame, jornada: number): SaveGame {
  if (jornada < 3001 || !save.copaInternacional) return save;
  const rng = crearRng(`${save.seed}:copa-fase:${save.temporadaActual}:${jornada}`);
  let s = procesarFaseCopa(save, rng);
  const copa = s.copaInternacional;
  if (copa?.jornadaReanudar !== undefined) {
    s = {
      ...s,
      jornadaActual: copa.jornadaReanudar,
      copaInternacional: { ...copa, jornadaReanudar: undefined },
    };
  }
  return s;
}

// ── Reducido interactivo ──────────────────────────────────────────────────────

/**
 * Simula automáticamente una ronda completa de bracket (IA vs IA): Reducido
 * por defecto, o playoff LPF pasando el subTorneo correspondiente.
 * Añade los partidos a save.partidos con el subTorneo indicado.
 * Devuelve la lista de ganadores en orden de semilla para la siguiente ronda.
 */
function autoSimularRondaReducido(
  participantes: string[],
  competicionId: string,
  rondaNum: number,
  save: SaveGame,
  rng: ReturnType<typeof crearRng>,
  subTorneo = 'reducido',
): { save: SaveGame; ganadores: string[] } {
  const { partidos: nuevosPartidosBase } = generarPartidosRondaReducido(
    participantes, competicionId, rondaNum, subTorneo,
  );
  const n = participantes.length;
  const ganadores: string[] = new Array(n / 2);

  // Procesar byes primero
  for (let i = 0; i < n / 2; i++) {
    const alta = participantes[i];
    const baja = participantes[n - 1 - i];
    if (alta === '__bye__') ganadores[i] = baja;
    else if (baja === '__bye__') ganadores[i] = alta;
  }

  // Simular partidos reales
  const simulados: Partido[] = [];
  for (const p of nuevosPartidosBase) {
    const titularesLocal = elegirOnce(getPlantel(save, p.localId));
    const titularesVisitante = elegirOnce(getPlantel(save, p.visitanteId));

    let simulado: Partido;
    if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
      simulado = {
        ...p, jugado: true,
        golesLocal: titularesLocal.length < 11 ? 0 : 3,
        golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
        eventos: [],
      };
    } else {
      const res = simularPartido({
        id: p.id, competicionId, fecha: rondaNum,
        local: { equipo: save.equipos[p.localId], titulares: titularesLocal },
        visitante: { equipo: save.equipos[p.visitanteId], titulares: titularesVisitante },
        rng,
      });
      simulado = { ...res, subTorneo };
    }
    // Resolver empate con penales
    if (simulado.golesLocal === simulado.golesVisitante) {
      const [penL, penV] = simularPenales(rng);
      simulado = { ...simulado, penalesLocal: penL, penalesVisitante: penV };
    }
    simulados.push(simulado);
  }

  // Determinar ganadores en orden de semilla
  for (let i = 0; i < n / 2; i++) {
    const alta = participantes[i];
    const baja = participantes[n - 1 - i];
    if (alta === '__bye__' || baja === '__bye__') continue;
    const match = simulados.find((p) => p.localId === alta && p.visitanteId === baja);
    if (!match) { ganadores[i] = alta; continue; }
    if (match.penalesLocal !== undefined && match.penalesVisitante !== undefined) {
      ganadores[i] = match.penalesLocal > match.penalesVisitante ? match.localId : match.visitanteId;
    } else {
      ganadores[i] = match.golesLocal >= match.golesVisitante ? match.localId : match.visitanteId;
    }
  }

  const partidos = { ...save.partidos };
  for (const p of simulados) partidos[p.id] = p;
  return { save: { ...save, partidos }, ganadores };
}

/** Estado mínimo compartido entre los brackets interactivos (Reducido / playoff LPF). */
interface EstadoBracket {
  competicionId: string;
  participantes: string[];
  rondaNum: number;
}

/**
 * Determina los ganadores de la ronda actual de un bracket en orden de semilla.
 * Los empates IA vs IA sin definición se resuelven por penales (persistidos).
 */
function determinarGanadoresRonda(
  save: SaveGame,
  ri: EstadoBracket,
  rng: ReturnType<typeof crearRng>,
): { save: SaveGame; ganadores: string[] } {
  const { participantes, rondaNum, competicionId } = ri;
  const n = participantes.length;
  let saveActual = save;

  const matchesRonda = Object.values(saveActual.partidos).filter(
    (p) => p.competicionId === competicionId && p.fecha === rondaNum,
  );
  const ganadores: string[] = [];

  for (let i = 0; i < n / 2; i++) {
    const alta = participantes[i];
    const baja = participantes[n - 1 - i];
    if (baja === '__bye__') { ganadores.push(alta); continue; }
    if (alta === '__bye__') { ganadores.push(baja); continue; }

    const match = matchesRonda.find(
      (p) => (p.localId === alta && p.visitanteId === baja) ||
              (p.localId === baja && p.visitanteId === alta),
    );
    if (!match || !match.jugado) { ganadores.push(alta); continue; }

    let ganador: string;
    if (match.penalesLocal !== undefined && match.penalesVisitante !== undefined) {
      ganador = match.penalesLocal > match.penalesVisitante ? match.localId : match.visitanteId;
    } else if (match.golesLocal > match.golesVisitante) {
      ganador = match.localId;
    } else if (match.golesVisitante > match.golesLocal) {
      ganador = match.visitanteId;
    } else {
      // Empate en partido IA vs IA sin penales → resolver con penales
      const [penL, penV] = simularPenales(rng);
      saveActual = {
        ...saveActual,
        partidos: {
          ...saveActual.partidos,
          [match.id]: { ...match, penalesLocal: penL, penalesVisitante: penV },
        },
      };
      ganador = penL > penV ? match.localId : match.visitanteId;
    }
    ganadores.push(ganador);
  }

  return { save: saveActual, ganadores };
}

/** Inserta al perdedor de la Gran Final como semilla 1 (repechaje → semis). */
function insertarPerdedorGF(lista: string[], perdedor: string): string[] {
  const conPerdedor = [perdedor, ...lista.filter((p) => p !== '__bye__')];
  const pot = Math.pow(2, Math.ceil(Math.log2(Math.max(conPerdedor.length, 2))));
  while (conPerdedor.length < pot) conPerdedor.push('__bye__');
  return conPerdedor;
}

/**
 * Avanza el bracket del Reducido a partir de los ganadores de la ronda actual:
 * - Inserta al perdedor de la Gran Final cuando quedan 4 sobrevivientes.
 * - Si Quilmes fue eliminado: auto-simula las rondas restantes y limpia el estado.
 * - Si Quilmes ganó el final: limpia el estado (cerrarTemporada resuelve).
 * - Si quedan rondas: genera los partidos de la siguiente.
 */
function avanzarBracketReducido(
  save: SaveGame,
  ri: ReducidoInteractivoState,
  ganadores: string[],
  rng: ReturnType<typeof crearRng>,
): SaveGame {
  const { rondaNum, competicionId } = ri;
  const quilmesId = save.clubJugador;
  const quilmesSigue = ganadores.includes(quilmesId);

  // ── Quilmes eliminado: auto-simular rondas restantes ────────────────────
  if (!quilmesSigue) {
    let actuales = ganadores;
    let ronda = rondaNum + 1;
    let sActual = save;
    let porInsertar = ri.entraEnSemis;
    while (actuales.length > 1 || porInsertar) {
      if (porInsertar && actuales.filter((p) => p !== '__bye__').length <= 4) {
        actuales = insertarPerdedorGF(actuales, porInsertar);
        porInsertar = undefined;
      }
      const res = autoSimularRondaReducido(actuales, competicionId, ronda, sActual, rng);
      sActual = res.save;
      actuales = res.ganadores;
      ronda++;
    }
    return { ...sActual, reducidoInteractivo: undefined };
  }

  // ── Quilmes sigue: si toca, entra el perdedor de la Gran Final ──────────
  let siguientes = ganadores;
  let entraEnSemis = ri.entraEnSemis;
  if (entraEnSemis && siguientes.filter((p) => p !== '__bye__').length <= 4) {
    siguientes = insertarPerdedorGF(siguientes, entraEnSemis);
    entraEnSemis = undefined;
  }

  // ── Quilmes ganó el final (solo queda 1 equipo) ────────────────────────
  if (siguientes.length === 1) {
    return { ...save, reducidoInteractivo: undefined };
  }

  // ── Más rondas por jugar: generar la siguiente ─────────────────────────
  const siguienteRonda = rondaNum + 1;
  const { partidos: nextPartidos } = generarPartidosRondaReducido(
    siguientes, competicionId, siguienteRonda,
  );
  return {
    ...save,
    partidos: {
      ...save.partidos,
      ...Object.fromEntries(nextPartidos.map((p) => [p.id, p])),
    },
    reducidoInteractivo: {
      competicionId,
      participantes: siguientes,
      rondaNum: siguienteRonda,
      ...(entraEnSemis ? { entraEnSemis } : {}),
    },
  };
}

/**
 * Avanza una ronda del Reducido en la que Quilmes NO tiene partido (bye, p.ej.
 * el repechaje tras perder la Gran Final): simula los cruces IA pendientes de
 * la ronda actual y genera la siguiente. Sin esto, el flujo genérico de
 * jornada simulaba el partido IA pero dejaba el bracket colgado, y al cerrar
 * la temporada se coronaba campeón al ganador del último partido jugado
 * — Quilmes quedaba eliminado sin jugar.
 */
function avanzarRondaReducidoConBye(save: SaveGame, ri: ReducidoInteractivoState): SaveGame {
  const rng = crearRng(`${save.seed}:reducido-bye:${save.temporadaActual}:${ri.rondaNum}`);
  let sActual: SaveGame = { ...save, jornadaActual: ri.rondaNum };

  // Simular los partidos pendientes de la ronda (IA vs IA, penales si empatan)
  const pendientes = Object.values(sActual.partidos).filter(
    (p) => p.competicionId === ri.competicionId && p.fecha === ri.rondaNum && !p.jugado,
  );
  const simulados: Record<string, Partido> = {};
  for (const p of pendientes) {
    const titLocal = elegirOnce(getPlantel(sActual, p.localId));
    const titVisitante = elegirOnce(getPlantel(sActual, p.visitanteId));
    let sim: Partido;
    if (titLocal.length < 11 || titVisitante.length < 11) {
      sim = {
        ...p, jugado: true,
        golesLocal: titLocal.length < 11 ? 0 : 3,
        golesVisitante: titVisitante.length < 11 ? 0 : 3,
        eventos: [],
      };
    } else {
      const res = simularPartido({
        id: p.id, competicionId: p.competicionId, fecha: p.fecha,
        local: { equipo: sActual.equipos[p.localId], titulares: titLocal },
        visitante: { equipo: sActual.equipos[p.visitanteId], titulares: titVisitante },
        rng,
      });
      sim = { ...res, subTorneo: 'reducido' };
    }
    if (sim.golesLocal === sim.golesVisitante) {
      const [penL, penV] = simularPenales(rng);
      sim = { ...sim, penalesLocal: penL, penalesVisitante: penV };
    }
    simulados[p.id] = sim;
  }
  sActual = { ...sActual, partidos: { ...sActual.partidos, ...simulados } };

  const { save: sGanadores, ganadores } = determinarGanadoresRonda(sActual, ri, rng);
  return avanzarBracketReducido(sGanadores, ri, ganadores, rng);
}

/**
 * Después de que Quilmes termina un partido de Reducido:
 * - Si fue empate: asigna penales al partido y determina el ganador.
 * - Determina ganadores de todos los partidos de la ronda.
 * - Si Quilmes ganó y hay más rondas: genera la siguiente.
 * - Si Quilmes ganó el final / fue eliminado: limpia reducidoInteractivo
 *   (los resultados quedan en save.partidos; cerrarTemporada los usará).
 */
function procesarFinRondaReducido(
  save: SaveGame,
  sesion: SesionPartido,
  rng: ReturnType<typeof crearRng>,
): SaveGame {
  const ri: ReducidoInteractivoState | undefined = save.reducidoInteractivo;
  if (!ri || sesion.jornada < 1001) return save;

  let saveActual = save;

  // ── Aplicar penales al partido de Quilmes si fue empate ──────────────────
  const partidoQuilmes = saveActual.partidos[sesion.partidoId];
  if (partidoQuilmes && partidoQuilmes.golesLocal === partidoQuilmes.golesVisitante) {
    const [penL, penV] = simularPenales(rng);
    saveActual = {
      ...saveActual,
      partidos: {
        ...saveActual.partidos,
        [sesion.partidoId]: { ...partidoQuilmes, penalesLocal: penL, penalesVisitante: penV },
      },
    };
  }

  const { save: sGanadores, ganadores } = determinarGanadoresRonda(saveActual, ri, rng);
  return avanzarBracketReducido(sGanadores, ri, ganadores, rng);
}

// ── Playoff LPF interactivo (Apertura / Clausura) ─────────────────────────────
// Mismo patrón que el Reducido: al cerrar la fase de zonas de cada torneo se
// arma el bracket (top playoffPorZona de cada zona, cruce cruzado); si Quilmes
// clasificó lo juega ronda a ronda, si no se auto-simula. Los partidos quedan
// en save.partidos con subTorneo 'playoff-apertura'/'playoff-clausura' y el
// cierre de temporada (resolverFinTemporadaLPF) los LEE en vez de re-simular.

function subTorneoZonas(subTorneo: 'playoff-apertura' | 'playoff-clausura'): 'apertura' | 'clausura' {
  return subTorneo === 'playoff-apertura' ? 'apertura' : 'clausura';
}

function nombreTorneoLpf(subTorneo: 'playoff-apertura' | 'playoff-clausura'): string {
  return subTorneo === 'playoff-apertura' ? 'Torneo Apertura' : 'Torneo Clausura';
}

/**
 * Corona al campeón del torneo: mensaje a la bandeja, limpia el estado del
 * playoff y restaura la jornada local para que el calendario siga (Clausura
 * tras el Apertura; cierre de temporada tras el Clausura).
 */
function coronarPlayoffLpf(save: SaveGame, st: PlayoffLpfState, campeon: string): SaveGame {
  const quilmesId = save.clubJugador;
  const torneo = nombreTorneoLpf(st.subTorneo);
  const nombre = (id: string) => save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;
  const esQuilmes = campeon === quilmesId;
  const msg: MensajeInbox = {
    id: `playoff-campeon-${st.subTorneo}-${save.temporadaActual}`,
    temporada: save.temporadaActual,
    jornada: st.jornadaReanudar,
    remitente: 'AFA',
    titulo: esQuilmes
      ? `¡QUILMES CAMPEÓN DEL ${torneo.toUpperCase()}!`
      : `${nombre(campeon)} es el campeón del ${torneo}`,
    cuerpo: esQuilmes
      ? `El Cervecero ganó la final del playoff y es el flamante campeón del ` +
        `${torneo} ${save.temporadaActual}. El título queda en la vitrina y los ` +
        `premios se liquidan al cierre de la temporada.` +
        (st.subTorneo === 'playoff-apertura' ? ' Ahora arranca el Clausura.' : '')
      : `${nombre(campeon)} se quedó con el playoff y se consagró campeón del ` +
        `${torneo} ${save.temporadaActual}.` +
        (st.subTorneo === 'playoff-apertura' ? ' Ahora arranca el Clausura.' : ''),
    leido: false,
    resuelto: true,
    opciones: [],
  };
  return {
    ...save,
    jornadaActual: st.jornadaReanudar,
    playoffLpf: undefined,
    bandejaEntrada: [...save.bandejaEntrada, msg],
  };
}

/**
 * Avanza el bracket del playoff a partir de los ganadores de la ronda:
 * - Si quedó 1: corona campeón.
 * - Si Quilmes fue eliminado: auto-simula las rondas restantes y corona.
 * - Si quedan rondas con Quilmes vivo: genera la siguiente.
 */
function avanzarBracketPlayoffLpf(
  save: SaveGame,
  st: PlayoffLpfState,
  ganadores: string[],
  rng: ReturnType<typeof crearRng>,
): SaveGame {
  const quilmesId = save.clubJugador;
  const vivos = ganadores.filter((g) => g !== '__bye__');

  if (vivos.length === 1) {
    return coronarPlayoffLpf(save, st, vivos[0]);
  }

  if (!ganadores.includes(quilmesId)) {
    // Quilmes eliminado: el resto del playoff se resuelve solo.
    let actuales = ganadores;
    let ronda = st.rondaNum + 1;
    let sActual = save;
    while (actuales.filter((g) => g !== '__bye__').length > 1) {
      const res = autoSimularRondaReducido(
        actuales, st.competicionId, ronda, sActual, rng, st.subTorneo,
      );
      sActual = res.save;
      actuales = res.ganadores;
      ronda++;
    }
    const campeon = actuales.filter((g) => g !== '__bye__')[0];
    const rondaQ = nombreRondaPlayoff(vivos.length * 2);
    const msgOut: MensajeInbox = {
      id: `playoff-out-${st.subTorneo}-${save.temporadaActual}`,
      temporada: save.temporadaActual,
      jornada: st.jornadaReanudar,
      remitente: 'AFA',
      titulo: `Quilmes eliminado del playoff del ${nombreTorneoLpf(st.subTorneo)}`,
      cuerpo:
        `El Cervecero quedó afuera en ${rondaQ.toLowerCase()} del playoff. ` +
        `El torneo siguió sin él.`,
      leido: false,
      resuelto: true,
      opciones: [],
    };
    sActual = { ...sActual, bandejaEntrada: [...sActual.bandejaEntrada, msgOut] };
    return coronarPlayoffLpf(sActual, st, campeon);
  }

  // Quilmes sigue: generar la próxima ronda (sin byes: 2^k participantes).
  const siguienteRonda = st.rondaNum + 1;
  const { partidos: nextPartidos } = generarPartidosRondaReducido(
    ganadores, st.competicionId, siguienteRonda, st.subTorneo,
  );
  return {
    ...save,
    jornadaActual: st.rondaNum,
    partidos: {
      ...save.partidos,
      ...Object.fromEntries(nextPartidos.map((p) => [p.id, p])),
    },
    playoffLpf: { ...st, participantes: ganadores, rondaNum: siguienteRonda },
  };
}

/**
 * Arma y dispara el playoff de un torneo LPF al cerrar su fase de zonas.
 * Si Quilmes clasificó: genera la primera ronda y deja el estado interactivo.
 * Si no: simula el playoff completo y corona (la temporada sigue de inmediato).
 */
function iniciarPlayoffLpf(
  save: SaveGame,
  subTorneo: 'playoff-apertura' | 'playoff-clausura',
): SaveGame {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  const comp = club ? save.competiciones[club.categoriaActual] : undefined;
  if (!comp || comp.formato !== 'apertura-clausura') return save;

  const rng = crearRng(`${save.seed}:playoff-lpf:${save.temporadaActual}:${subTorneo}`);
  const partidosZonas = Object.values(save.partidos).filter(
    (p) => p.competicionId === comp.id && p.subTorneo === subTorneoZonas(subTorneo),
  );
  const tabla = calcularTabla(comp, partidosZonas, rng);
  const N = comp.configAperturaClausura?.playoffPorZona ?? 8;
  const participantes = obtenerParticipantesReducido(
    comp,
    tabla,
    { tipo: 'reducido', cantidad: 1, participantes: N * 2, descripcion: 'Playoff LPF' },
    new Set(),
  );
  const rondaBase = subTorneo === 'playoff-apertura' ? 1001 : 2001;
  const st: PlayoffLpfState = {
    competicionId: comp.id,
    subTorneo,
    participantes,
    rondaNum: rondaBase,
    jornadaReanudar: save.jornadaActual,
  };

  if (!participantes.includes(quilmesId)) {
    // Quilmes no clasificó al playoff: se resuelve solo y se informa.
    let actuales = [...participantes];
    let ronda = rondaBase;
    let sActual = save;
    while (actuales.filter((g) => g !== '__bye__').length > 1) {
      const res = autoSimularRondaReducido(actuales, comp.id, ronda, sActual, rng, subTorneo);
      sActual = res.save;
      actuales = res.ganadores;
      ronda++;
    }
    const campeon = actuales.filter((g) => g !== '__bye__')[0];
    return coronarPlayoffLpf(sActual, st, campeon);
  }

  const { partidos: partidosRonda } = generarPartidosRondaReducido(
    participantes, comp.id, rondaBase, subTorneo,
  );
  const nombre = (id: string) => save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;
  const partidoQ = partidosRonda.find(
    (p) => p.localId === quilmesId || p.visitanteId === quilmesId,
  );
  const rivalId = partidoQ
    ? (partidoQ.localId === quilmesId ? partidoQ.visitanteId : partidoQ.localId)
    : '';
  const nVivos = participantes.filter((p) => p !== '__bye__').length;
  const msg: MensajeInbox = {
    id: `playoff-clasificado-${subTorneo}-${save.temporadaActual}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente: 'AFA',
    titulo: `¡Quilmes al playoff del ${nombreTorneoLpf(subTorneo)}!`,
    cuerpo:
      `Terminó la fase de zonas y el Cervecero está entre los ${nVivos} clasificados ` +
      `al playoff que define al campeón. ${nombreRondaPlayoff(nVivos)}: ` +
      `${rivalId ? `vs ${nombre(rivalId)} (partido único).` : 'partido único.'}`,
    leido: false,
    resuelto: true,
    opciones: [],
  };

  return {
    ...save,
    jornadaActual: rondaBase - 1,
    partidos: {
      ...save.partidos,
      ...Object.fromEntries(partidosRonda.map((p) => [p.id, p])),
    },
    playoffLpf: st,
    bandejaEntrada: [...save.bandejaEntrada, msg],
  };
}

/**
 * Dispara el playoff que corresponda si la fase de zonas de un torneo LPF
 * quedó completa y su playoff todavía no existe. Devuelve null si no hay nada
 * que disparar. Solo aplica cuando el club del jugador está en la LPF (para
 * las demás ligas los playoffs se resuelven invisibles al cierre, como antes).
 */
function triggerPlayoffLpf(save: SaveGame): SaveGame | null {
  if (save.playoffLpf || save.reducidoInteractivo) return null;
  if (save.jornadaActual >= 999) return null;
  const club = save.equipos[save.clubJugador];
  const comp = club ? save.competiciones[club.categoriaActual] : undefined;
  if (!comp || comp.formato !== 'apertura-clausura') return null;

  const partidos = Object.values(save.partidos).filter((p) => p.competicionId === comp.id);
  for (const subTorneo of ['playoff-apertura', 'playoff-clausura'] as const) {
    const zonas = partidos.filter((p) => p.subTorneo === subTorneoZonas(subTorneo));
    // Fase de zonas incompleta: nada que disparar (y el Clausura nunca se
    // adelanta al Apertura porque sus fechas van después).
    if (zonas.length === 0 || !zonas.every((p) => p.jugado)) return null;
    const yaExiste = partidos.some((p) => p.subTorneo === subTorneo);
    if (!yaExiste) return iniciarPlayoffLpf(save, subTorneo);
  }
  return null;
}

/**
 * Avanza una ronda del playoff vía "simular jornada": juega los cruces
 * pendientes (incluido el de Quilmes si el usuario no lo jugó en vivo) y
 * avanza el bracket. Espejo de avanzarRondaReducidoConBye.
 */
function avanzarRondaPlayoffLpfConIA(save: SaveGame, st: PlayoffLpfState): SaveGame {
  const rng = crearRng(
    `${save.seed}:playoff-ia:${save.temporadaActual}:${st.subTorneo}:${st.rondaNum}`,
  );
  let sActual: SaveGame = { ...save, jornadaActual: st.rondaNum };

  const pendientes = Object.values(sActual.partidos).filter(
    (p) => p.competicionId === st.competicionId && p.fecha === st.rondaNum && !p.jugado,
  );
  const simulados: Record<string, Partido> = {};
  for (const p of pendientes) {
    const titLocal = elegirOnce(getPlantel(sActual, p.localId));
    const titVisitante = elegirOnce(getPlantel(sActual, p.visitanteId));
    let sim: Partido;
    if (titLocal.length < 11 || titVisitante.length < 11) {
      sim = {
        ...p, jugado: true,
        golesLocal: titLocal.length < 11 ? 0 : 3,
        golesVisitante: titVisitante.length < 11 ? 0 : 3,
        eventos: [],
      };
    } else {
      const res = simularPartido({
        id: p.id, competicionId: p.competicionId, fecha: p.fecha,
        local: { equipo: sActual.equipos[p.localId], titulares: titLocal },
        visitante: { equipo: sActual.equipos[p.visitanteId], titulares: titVisitante },
        rng,
      });
      sim = { ...res, subTorneo: st.subTorneo };
    }
    if (sim.golesLocal === sim.golesVisitante) {
      const [penL, penV] = simularPenales(rng);
      sim = { ...sim, penalesLocal: penL, penalesVisitante: penV };
    }
    simulados[p.id] = sim;
  }
  sActual = { ...sActual, partidos: { ...sActual.partidos, ...simulados } };

  const { save: sGanadores, ganadores } = determinarGanadoresRonda(sActual, st, rng);
  return avanzarBracketPlayoffLpf(sGanadores, st, ganadores, rng);
}

/**
 * Tras la sesión interactiva de un partido de playoff LPF: penales si empató,
 * ganadores de la ronda y avance del bracket. No-op fuera del playoff.
 */
function procesarFinRondaPlayoffLpf(
  save: SaveGame,
  sesion: SesionPartido,
  rng: ReturnType<typeof crearRng>,
): SaveGame {
  const st = save.playoffLpf;
  if (!st || sesion.jornada !== st.rondaNum) return save;

  let saveActual = save;
  const partidoQuilmes = saveActual.partidos[sesion.partidoId];
  if (
    partidoQuilmes &&
    partidoQuilmes.golesLocal === partidoQuilmes.golesVisitante &&
    partidoQuilmes.penalesLocal === undefined
  ) {
    const [penL, penV] = simularPenales(rng);
    saveActual = {
      ...saveActual,
      partidos: {
        ...saveActual.partidos,
        [sesion.partidoId]: { ...partidoQuilmes, penalesLocal: penL, penalesVisitante: penV },
      },
    };
  }

  const { save: sGanadores, ganadores } = determinarGanadoresRonda(saveActual, st, rng);
  return avanzarBracketPlayoffLpf(sGanadores, st, ganadores, rng);
}

// ── Próximo compromiso: playoffs LPF y copa intercalada ───────────────────────

/**
 * Resuelve el "próximo compromiso" del calendario tras cada jornada:
 *  1. Si cerró la fase de zonas de un torneo LPF → dispara su playoff.
 *  2. Si hay una fecha de copa internacional vencida según el calendario
 *     intercalado (JORNADA_LOCAL_COPA) → desvía la jornada a la copa,
 *     recordando dónde reanudar el torneo local.
 * Devuelve el mismo save (misma referencia) si no hay nada pendiente.
 */
function aplicarProximoCompromiso(save: SaveGame): SaveGame {
  // 1) Playoffs LPF al cierre de cada fase de zonas
  const conPlayoff = triggerPlayoffLpf(save);
  let s = conPlayoff ?? save;

  // 2) Copa internacional intercalada (solo en calendario local y sin brackets activos)
  if (s.playoffLpf || s.reducidoInteractivo || s.jornadaActual >= 999) return s;
  const fechaCopa = proximaFechaCopa(s);
  if (fechaCopa === null) return s;
  const due = JORNADA_LOCAL_COPA[fechaCopa] ?? 0;
  if (s.jornadaActual < due) return s;

  const jornadaLocal = s.jornadaActual;
  if (s.copaInternacional!.fase === 'pendiente') {
    // Sorteo + fixture de grupos (deja jornadaActual en 3000) y marcar reanudación.
    const rngCopa = crearRng(`${s.seed}:copa-sorteo:${s.temporadaActual}`);
    s = iniciarFaseGrupos(s, rngCopa);
    if (s.copaInternacional) {
      s = { ...s, copaInternacional: { ...s.copaInternacional, jornadaReanudar: jornadaLocal } };
    }
    return s;
  }
  return {
    ...s,
    jornadaActual: fechaCopa - 1,
    copaInternacional: { ...s.copaInternacional!, jornadaReanudar: jornadaLocal },
  };
}

/**
 * Cierra el partido interactivo: arma el Partido de Quilmes desde la sesión,
 * simula el resto de la jornada (IA) y aplica el pipeline post-jornada.
 */
function finalizarSesionPartido(save: SaveGame, sesion: SesionPartido): SaveGame {
  const jornada = sesion.jornada;
  const partidoQuilmes = partidoDesdeSesion(sesion, save);

  const rng = crearRng(`${save.seed}:${save.temporadaActual}:${jornada}`);
  const actualizados: Record<string, Partido> = { [partidoQuilmes.id]: partidoQuilmes };

  // Resto de partidos de la jornada (IA): simulación completa estándar.
  const otros = Object.values(save.partidos).filter(
    (p) => p.fecha === jornada && !p.jugado && p.id !== partidoQuilmes.id,
  );
  for (const partido of otros) {
    const titularesLocal = elegirOnce(getPlantel(save, partido.localId));
    const titularesVisitante = elegirOnce(getPlantel(save, partido.visitanteId));
    if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
      actualizados[partido.id] = {
        ...partido,
        jugado: true,
        golesLocal: titularesLocal.length < 11 ? 0 : 3,
        golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
        eventos: [],
      };
      continue;
    }
    const simResult = simularPartido({
      id: partido.id,
      competicionId: partido.competicionId,
      fecha: partido.fecha,
      local: { equipo: save.equipos[partido.localId], titulares: titularesLocal },
      visitante: { equipo: save.equipos[partido.visitanteId], titulares: titularesVisitante },
      rng,
      flags: save.flags,
    });
    actualizados[partido.id] = partido.subTorneo ? { ...simResult, subTorneo: partido.subTorneo } : simResult;
  }

  // Preservar subTorneo del partido original si existe (ej: 'reducido')
  const originalPartido = save.partidos[partidoQuilmes.id];
  if (originalPartido?.subTorneo) {
    actualizados[partidoQuilmes.id] = { ...actualizados[partidoQuilmes.id], subTorneo: originalPartido.subTorneo };
  }

  const conPartidos: SaveGame = {
    ...save,
    jornadaActual: jornada,
    partidos: { ...save.partidos, ...actualizados },
  };
  return aplicarPostJornada(conPartidos, jornada, partidoQuilmes, sesion.participaronIds);
}

interface GameState {
  save: SaveGame | null;
  /** Partido de Quilmes en curso (simulación por tramos). null si no hay ninguno. */
  sesion: SesionPartido | null;
  /** Ranura (1..3) donde autosavea la partida en curso. */
  ranuraActiva: number;
  /**
   * Motivo del último guardado fallido (cuota llena / storage deshabilitado),
   * o null si el último autosave anduvo. La UI debe avisar cuando no es null.
   */
  errorGuardado: string | null;
  /** Crea una partida nueva en la ranura activa. */
  nuevaPartida: (seed: string) => void;
  /** Crea una partida nueva en la ranura indicada y la vuelve activa (pisa lo que hubiera). */
  nuevaPartidaEnRanura: (ranura: number, seed: string) => void;
  cargarSave: (save: SaveGame) => void;
  /** Recarga la partida de la ranura activa desde localStorage. */
  cargarDesdeLocalStorage: () => void;
  /** Resumen de las 3 ranuras para el menú de carga (null = vacía). */
  listarRanuras: () => (ResumenRanura | null)[];
  /** Carga la partida de la ranura y la vuelve activa. Devuelve false si está vacía. */
  cargarRanura: (ranura: number) => boolean;
  /** Borra la partida guardada en la ranura (la confirmación es de la UI). */
  borrarRanura: (ranura: number) => void;
  /** Descarga la partida en curso como archivo .json. */
  exportarPartida: () => void;
  /**
   * Importa una partida desde el contenido de un .json exportado, la guarda en
   * la ranura indicada (o la activa) y la deja en juego. Devuelve el motivo si
   * el archivo no sirve.
   */
  importarPartida: (json: string, ranura?: number) => { exito: boolean; motivo?: string };
  /** Apaga el aviso de errorGuardado una vez mostrado. */
  limpiarErrorGuardado: () => void;
  /** Guarda la formación + sistema de juego del club del jugador. */
  setTactica: (tactica: TacticaJugador) => void;
  /**
   * Simula la jornada completa de una (sin interacción). Se usa cuando Quilmes
   * tiene fecha libre o para simular rápido. Si se pasan 11 titulares, se usan
   * para el partido de Quilmes; si no, se elige el mejor 11 por formación.
   */
  avanzarJornada: (titularesQuilmesIds?: string[]) => void;
  /**
   * Arranca el partido interactivo de Quilmes de la próxima jornada: simula el
   * 1er tramo (hasta 45') y abre la sesión. Si Quilmes no juega o falta plantel,
   * cae al avance simple. Devuelve true si abrió sesión interactiva.
   */
  iniciarPartidoInteractivo: (titularesQuilmesIds?: string[]) => boolean;
  /**
   * Aplica sustituciones en la ventana actual. Cada entrada consume un cambio;
   * puede haber más entradas que salidas para cubrir huecos de lesión.
   */
  hacerCambios: (salidaIds: string[], entradaIds: string[]) => void;
  /** Cambia la mentalidad (ofensivo/equilibrado/defensivo) para los tramos restantes. */
  setSistemaPartido: (sistema: SistemaJuego) => void;
  /** Cambia la formación para los tramos restantes del partido en vivo. */
  setFormacionPartido: (formacion: NombreFormacion) => void;
  /** Juega el siguiente tramo; al completar el último, finaliza el partido y la jornada. */
  continuarPartido: () => void;
  /** Simula todos los tramos restantes con el XI actual y finaliza. */
  saltarAlFinal: () => void;
  /** Cierra la sesión (vuelve al escritorio). Solo válido con el partido terminado. */
  cerrarSesionPartido: () => void;
  /**
   * Mueve un jugador entre equipos y ajusta presupuestos.
   * La UI debe validar el presupuesto antes de llamar.
   */
  realizarTransferencia: (
    jugadorId: string,
    equipoOrigenId: string,
    equipoDestinoId: string,
    monto: number,
  ) => void;
  /**
   * Intenta fichar un jugador del exterior: valida ventana/presupuesto, tira la
   * probabilidad de aceptación (PLAN-EXTERIOR §4) y aplica la transferencia si
   * el jugador acepta. Devuelve el resultado para que la UI muestre el motivo.
   */
  intentarFichajeExterior: (jugadorId: string) => { exito: boolean; motivo: string };
  /**
   * Cierra la temporada actual: resuelve ascensos/descensos y avanza al siguiente año.
   * Solo invocable cuando la temporada está terminada (jornadaActual >= jornadasTotales).
   */
  cerrarTemporada: () => void;
  /**
   * Marca la placa de fin de temporada como vista: deja de abrirse sola, pero
   * queda en el save para reabrirla desde el escritorio.
   */
  marcarResumenVisto: () => void;
  /** Aplica la opción elegida de un mensaje-evento de la bandeja y autosalva. */
  elegirOpcionMensaje: (mensajeId: string, indiceOpcion: number) => void;
  /**
   * Resuelve una oferta del exterior de la bandeja (Sesión 5): aceptar mueve
   * jugador y plata; rechazar puede bajar la moral si era T1/T2. Autosalva.
   */
  resolverOfertaExterior: (mensajeId: string, aceptar: boolean) => void;
  /** Marca todos los mensajes de la bandeja como leídos (apaga el indicador). */
  marcarMensajesLeidos: () => void;
  /**
   * Declaración pública del DT en la sala de prensa (GDD §9): mueve la relación
   * con la AFA y la moral del plantel, y deja el eco en la bandeja. Una por
   * jornada — si ya habló, no hace nada. Autosalva.
   */
  declararEnPrensa: (declaracionId: string) => void;
  /** Sube un juvenil de la cantera al plantel del club del jugador (en cualquier momento). */
  promoverJuvenil: (jugadorId: string) => void;
  /** Descarta un juvenil de la cantera (se borra del mundo). */
  descartarJuvenil: (jugadorId: string) => void;
  /**
   * Renueva el contrato de un jugador del plantel del club del jugador.
   * El nuevo salario es el actual + 12 %; la duración es 1, 2 o 3 años.
   */
  renovarContrato: (jugadorId: string, años: number) => void;
}

const estadoInicial = cargarSaveInicial();

export const useGameStore = create<GameState>((set, get) => ({
  save: estadoInicial.save,
  sesion: null,
  ranuraActiva: estadoInicial.ranuraActiva,
  errorGuardado: null,

  nuevaPartida: (seed) => {
    const save = crearSaveInicial(seed);
    autosave(save);
    set({ save, sesion: null });
  },

  nuevaPartidaEnRanura: (ranura, seed) => {
    setRanuraActiva(ranura);
    const save = crearSaveInicial(seed);
    autosave(save);
    set({ save, sesion: null, ranuraActiva: getRanuraActiva() });
  },

  cargarSave: (save) => {
    const migrado = migrarSave(save);
    autosave(migrado);
    set({ save: migrado, sesion: null });
  },

  cargarDesdeLocalStorage: () => {
    const save = cargarDeRanura(getRanuraActiva());
    if (save) set({ save });
  },

  listarRanuras: () => listarRanuras(),

  cargarRanura: (ranura) => {
    const save = cargarDeRanura(ranura);
    if (!save) return false;
    setRanuraActiva(ranura);
    set({ save, sesion: null, ranuraActiva: getRanuraActiva() });
    return true;
  },

  borrarRanura: (ranura) => {
    borrarRanuraStorage(ranura);
  },

  exportarPartida: () => {
    const { save } = get();
    if (save) exportarSaveComoArchivo(save);
  },

  importarPartida: (json, ranura) => {
    try {
      const save = importarSaveDesdeJson(json);
      const destino = ranura ?? get().ranuraActiva;
      setRanuraActiva(destino);
      autosave(save);
      set({ save, sesion: null, ranuraActiva: getRanuraActiva() });
      return { exito: true };
    } catch (e) {
      return { exito: false, motivo: e instanceof Error ? e.message : 'Archivo inválido.' };
    }
  },

  limpiarErrorGuardado: () => set({ errorGuardado: null }),

  setTactica: (tactica) =>
    set((state) => {
      if (!state.save) return state;
      const newSave = { ...state.save, tacticaJugador: tactica };
      autosave(newSave);
      return { save: newSave };
    }),

  avanzarJornada: (titularesQuilmesIds?: string[]) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;

      // Decisiones pendientes en la bandeja (evento, oferta, vestuario): el
      // torneo no sigue hasta que el DT decida. La UI muestra el aviso.
      if (decisionesPendientes(save).length > 0) return state;

      // Compromisos pendientes (playoff LPF por disparar, fecha de copa
      // intercalada vencida): si algo cambió se aplica y se devuelve sin
      // avanzar jornada, para que la UI muestre el próximo compromiso real.
      // También repara saves viejos que quedaron en un estado colgado.
      const conCompromiso = aplicarProximoCompromiso(save);
      if (conCompromiso !== save) {
        autosave(conCompromiso);
        return { save: conCompromiso };
      }

      const jornada = save.jornadaActual + 1;

      // Ronda del Reducido en la que Quilmes tiene bye (p.ej. el repechaje
      // tras la Gran Final): avanzar el bracket, no la jornada genérica.
      const riBye = save.reducidoInteractivo;
      if (riBye && jornada >= riBye.rondaNum) {
        const saveBracket = avanzarRondaReducidoConBye(save, riBye);
        autosave(saveBracket);
        return { save: saveBracket };
      }

      // Ronda del playoff LPF: simular los cruces (incluido el de Quilmes si
      // el usuario eligió no jugarlo en vivo) y avanzar el bracket.
      const plActivo = save.playoffLpf;
      if (plActivo && jornada >= plActivo.rondaNum) {
        let savePlayoff = avanzarRondaPlayoffLpfConIA(save, plActivo);
        savePlayoff = aplicarProximoCompromiso(savePlayoff);
        autosave(savePlayoff);
        return { save: savePlayoff };
      }

      const rng = crearRng(`${save.seed}:${save.temporadaActual}:${jornada}`);
      const quilmesId = save.clubJugador;
      const formacion = save.tacticaJugador.formacion;

      const partidosDeJornada = Object.values(save.partidos).filter(
        (p) => p.fecha === jornada && !p.jugado,
      );

      const actualizados: Record<string, Partido> = {};
      let titularesQuilmesEnPartido: string[] = [];

      for (const partido of partidosDeJornada) {
        const esQuilmes = partido.localId === quilmesId || partido.visitanteId === quilmesId;

        let titularesLocal: Jugador[];
        let titularesVisitante: Jugador[];

        if (esQuilmes) {
          // El XI de Quilmes sale siempre del mismo armador: respeta la
          // alineación manual pero deja afuera lesionados y sancionados (una
          // roja de la fecha pasada invalida al titular guardado en Táctica).
          const quilmes = armarOnceQuilmes(save, titularesQuilmesIds);
          const rivalId = partido.localId === quilmesId ? partido.visitanteId : partido.localId;
          const rival = elegirOnce(getPlantel(save, rivalId));
          if (partido.localId === quilmesId) {
            titularesLocal = quilmes;
            titularesVisitante = rival;
          } else {
            titularesLocal = rival;
            titularesVisitante = quilmes;
          }
          titularesQuilmesEnPartido = quilmes.map((j) => j.id);
        } else {
          titularesLocal = elegirOnce(getPlantel(save, partido.localId), '4-4-2');
          titularesVisitante = elegirOnce(getPlantel(save, partido.visitanteId), '4-4-2');
        }

        if (titularesLocal.length < 11 || titularesVisitante.length < 11) {
          actualizados[partido.id] = {
            ...partido,
            jugado: true,
            golesLocal: titularesLocal.length < 11 ? 0 : 3,
            golesVisitante: titularesVisitante.length < 11 ? 0 : 3,
            eventos: [],
          };
          continue;
        }

        const sistemaLocal = partido.localId === quilmesId ? save.tacticaJugador.sistema : undefined;
        const sistemaVisitante =
          partido.visitanteId === quilmesId ? save.tacticaJugador.sistema : undefined;

        const simResult = simularPartido({
          id: partido.id,
          competicionId: partido.competicionId,
          fecha: partido.fecha,
          local: { equipo: save.equipos[partido.localId], titulares: titularesLocal },
          visitante: { equipo: save.equipos[partido.visitanteId], titulares: titularesVisitante },
          rng,
          flags: save.flags,
          sistemaLocal,
          sistemaVisitante,
          formacionLocal: partido.localId === quilmesId ? formacion : undefined,
          formacionVisitante: partido.visitanteId === quilmesId ? formacion : undefined,
        });
        // simularPartido arma el Partido desde cero: preservar el subTorneo del
        // fixture (apertura/clausura/etc.) o las tablas por torneo quedan vacías.
        actualizados[partido.id] = partido.subTorneo
          ? { ...simResult, subTorneo: partido.subTorneo }
          : simResult;
      }

      let conPartidos: SaveGame = {
        ...save,
        jornadaActual: jornada,
        partidos: { ...save.partidos, ...actualizados },
      };

      // Al abrir la ventana de mitad de temporada, ejecutar mercado IA
      if (jornada === VENTANA_MITAD.desde) {
        const rngMercado = crearRng(`${save.seed}:mercado-ia:${save.temporadaActual}:mitad`);
        conPartidos = procesarMercadoIA(conPartidos, rngMercado);
      }

      const partidoQuilmes = Object.values(actualizados).find(
        (p) => p.localId === quilmesId || p.visitanteId === quilmesId,
      );
      let nuevoSave = aplicarPostJornada(
        conPartidos, jornada, partidoQuilmes, titularesQuilmesEnPartido,
      );
      nuevoSave = procesarCopaTrasJornada(nuevoSave, jornada);
      // Próximo compromiso: playoff LPF al cerrar zonas / fecha de copa vencida.
      nuevoSave = aplicarProximoCompromiso(nuevoSave);

      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  iniciarPartidoInteractivo: (titularesQuilmesIds?: string[]) => {
    const state = get();
    if (!state.save) return false;
    const save = state.save;
    // Mismo freno que avanzarJornada: con decisiones pendientes no se juega.
    if (decisionesPendientes(save).length > 0) return false;
    const jornada = save.jornadaActual + 1;
    const quilmesId = save.clubJugador;

    const partido = Object.values(save.partidos).find(
      (p) =>
        p.fecha === jornada &&
        !p.jugado &&
        (p.localId === quilmesId || p.visitanteId === quilmesId),
    );
    if (!partido) return false;

    const quilmesEsLocal = partido.localId === quilmesId;
    const rivalId = quilmesEsLocal ? partido.visitanteId : partido.localId;

    // XI inicial: manual si vino completo, si no el mejor 11 por formación.
    // Lesionados y SANCIONADOS quedan afuera de las dos listas (XI y banco).
    const titulares = armarOnceQuilmes(save, titularesQuilmesIds);

    const rivalTitulares = elegirOnce(getPlantel(save, rivalId));
    // Sin plantel suficiente de algún lado: avance simple (forfait incluido).
    if (titulares.length < 11 || rivalTitulares.length < 11) {
      get().avanzarJornada(titulares.length === 11 ? titulares.map((j) => j.id) : undefined);
      return false;
    }

    const titularesIds = titulares.map((j) => j.id);
    const titularesSet = new Set(titularesIds);
    const bancaIds = plantelConvocable(save)
      .filter((j) => !titularesSet.has(j.id))
      .map((j) => j.id);

    const sesionBase: SesionPartido = {
      partidoId: partido.id,
      competicionId: partido.competicionId,
      jornada,
      quilmesEsLocal,
      rivalId,
      titularesIds,
      bancaIds,
      participaronIds: [...titularesIds],
      sustituidos: [],
      entradas: {},
      // Reglamento AFA / IFAB vigente: 5 sustituciones por partido (en hasta 3
      // ventanas más el entretiempo). Las ventanas del juego son 45/60/75.
      cambiosRestantes: 5,
      golesQuilmes: 0,
      golesRival: 0,
      eventos: [],
      tramo: 0,
      expulsados: [],
      lesionadosPartido: [],
      rivalExpulsados: [],
      rivalLesionados: [],
      sistema: save.tacticaJugador.sistema,
      formacion: save.tacticaJugador.formacion,
    };

    // Primer tramo (1-45').
    const res = simularTramoDeSesion(save, sesionBase, 0);
    const sesion: SesionPartido = aplicarBajasTramo(
      {
        ...sesionBase,
        golesQuilmes: res.golesQuilmes,
        golesRival: res.golesRival,
        eventos: res.eventos,
        tramo: 1,
      },
      res.eventos,
      quilmesId,
    );
    set({ sesion });
    return true;
  },

  hacerCambios: (salidaIds, entradaIds) =>
    set((state) => {
      const { sesion } = state;
      if (!sesion) return state;
      // Cada jugador que ENTRA consume un cambio. Pueden entrar más de los que
      // salen solo para cubrir huecos de lesión (nunca el hueco de un expulsado):
      // la capacidad en cancha es 11 menos los expulsados propios.
      const nEntradas = entradaIds.length;
      const capacidad = 11 - (sesion.expulsados?.length ?? 0);
      const resultante = sesion.titularesIds.length - salidaIds.length + nEntradas;
      if (
        nEntradas === 0 ||
        nEntradas < salidaIds.length ||
        nEntradas > sesion.cambiosRestantes ||
        resultante > capacidad
      ) {
        return state;
      }
      const titularesSet = new Set(sesion.titularesIds);
      const bancaSet = new Set(sesion.bancaIds);
      const sustituidos = sesion.sustituidos ?? [];
      const sustituIdosSet = new Set(sustituidos);
      if (!salidaIds.every((id) => titularesSet.has(id))) return state;
      if (!entradaIds.every((id) => bancaSet.has(id))) return state;
      // Cinturón y tirantes: el sancionado ni siquiera está en el banco, pero si
      // un save viejo lo trae ahí, tampoco puede entrar por la ventana.
      const saveActual = state.save;
      if (
        saveActual &&
        entradaIds.some((id) => {
          const j = saveActual.jugadores[id];
          return j ? !estaDisponible(j, sesion.jornada - 1) : false;
        })
      ) {
        return state;
      }
      // Un jugador que ya fue sustituido (o quedó fuera por roja/lesión) no vuelve.
      if (entradaIds.some((id) => sustituIdosSet.has(id))) return state;

      // El que entra ocupa el LUGAR del que sale (misma posición en la lista);
      // las entradas extra (cubrir hueco de lesión) van al final.
      const reemplazo = new Map<string, string>();
      salidaIds.forEach((id, i) => reemplazo.set(id, entradaIds[i]));
      const extras = entradaIds.slice(salidaIds.length);
      const titularesIds = [
        ...sesion.titularesIds.map((id) => reemplazo.get(id) ?? id),
        ...extras,
      ];
      const entradaSet = new Set(entradaIds);
      const bancaIds = [
        ...sesion.bancaIds.filter((id) => !entradaSet.has(id)),
        ...salidaIds,
      ];
      // Minuto de la ventana en curso (45'/60'/75'): desde acá corre la fatiga
      // de los que entran.
      const minutoVentana = TRAMOS[sesion.tramo - 1]?.hasta ?? 45;
      const entradasSesion = { ...(sesion.entradas ?? {}) };
      for (const id of entradaIds) entradasSesion[id] = minutoVentana;
      return {
        sesion: {
          ...sesion,
          titularesIds,
          bancaIds,
          sustituidos: [...sustituidos, ...salidaIds],
          entradas: entradasSesion,
          participaronIds: [...new Set([...sesion.participaronIds, ...entradaIds])],
          cambiosRestantes: sesion.cambiosRestantes - nEntradas,
        },
      };
    }),

  setSistemaPartido: (sistema) =>
    set((state) => {
      if (!state.sesion) return state;
      return { sesion: { ...state.sesion, sistema } };
    }),

  setFormacionPartido: (formacion) =>
    set((state) => {
      if (!state.sesion) return state;
      return { sesion: { ...state.sesion, formacion } };
    }),

  continuarPartido: () =>
    set((state) => {
      const { save, sesion } = state;
      if (!save || !sesion || sesion.tramo >= TRAMOS.length) return state;
      const res = simularTramoDeSesion(save, sesion, sesion.tramo);
      const avanzada: SesionPartido = aplicarBajasTramo(
        {
          ...sesion,
          golesQuilmes: sesion.golesQuilmes + res.golesQuilmes,
          golesRival: sesion.golesRival + res.golesRival,
          eventos: [...sesion.eventos, ...res.eventos],
          tramo: sesion.tramo + 1,
        },
        res.eventos,
        save.clubJugador,
      );
      if (avanzada.tramo >= TRAMOS.length) {
        const rng = crearRng(`${save.seed}:${save.temporadaActual}:reducido:${avanzada.jornada}`);
        const saveFin = finalizarSesionPartido(save, avanzada);
        let nuevoSave = procesarFinRondaReducido(saveFin, avanzada, rng);
        nuevoSave = procesarFinRondaPlayoffLpf(nuevoSave, avanzada, rng);
        nuevoSave = procesarCopaTrasJornada(nuevoSave, avanzada.jornada);
        nuevoSave = aplicarProximoCompromiso(nuevoSave);
        autosave(nuevoSave);
        return { save: nuevoSave, sesion: avanzada };
      }
      return { sesion: avanzada };
    }),

  saltarAlFinal: () =>
    set((state) => {
      const { save, sesion } = state;
      if (!save || !sesion || sesion.tramo >= TRAMOS.length) return state;
      let actual = sesion;
      while (actual.tramo < TRAMOS.length) {
        const res = simularTramoDeSesion(save, actual, actual.tramo);
        actual = aplicarBajasTramo(
          {
            ...actual,
            golesQuilmes: actual.golesQuilmes + res.golesQuilmes,
            golesRival: actual.golesRival + res.golesRival,
            eventos: [...actual.eventos, ...res.eventos],
            tramo: actual.tramo + 1,
          },
          res.eventos,
          save.clubJugador,
        );
        // Ventana de cambios (45'/60'/75'): al saltar al final nadie decide los
        // cambios a mano, así que se resuelven solos por cansancio. No hay
        // ventana al final del último tramo (el partido ya terminó).
        if (actual.tramo < TRAMOS.length) {
          actual = autoSustituirPorCansancio(actual, save, TRAMOS[actual.tramo - 1].hasta);
        }
      }
      const rng = crearRng(`${save.seed}:${save.temporadaActual}:reducido:${actual.jornada}`);
      const saveFin = finalizarSesionPartido(save, actual);
      let nuevoSave = procesarFinRondaReducido(saveFin, actual, rng);
      nuevoSave = procesarFinRondaPlayoffLpf(nuevoSave, actual, rng);
      nuevoSave = procesarCopaTrasJornada(nuevoSave, actual.jornada);
      nuevoSave = aplicarProximoCompromiso(nuevoSave);
      autosave(nuevoSave);
      return { save: nuevoSave, sesion: actual };
    }),

  cerrarSesionPartido: () => set({ sesion: null }),

  realizarTransferencia: (jugadorId, equipoOrigenId, equipoDestinoId, monto) =>
    set((state) => {
      if (!state.save) return state;
      // Solo permitir transferencias durante ventanas de mercado
      if (!estaEnVentana(state.save.jornadaActual)) return state;
      const newSave = _procesarTransferencia(
        state.save,
        jugadorId,
        equipoOrigenId,
        equipoDestinoId,
        monto,
      );
      autosave(newSave);
      return { save: newSave };
    }),

  intentarFichajeExterior: (jugadorId) => {
    const { save } = get();
    if (!save) return { exito: false, motivo: 'Sin partida en curso.' };
    const rng = crearRng(
      `${save.seed}:fichajeExterior:${save.temporadaActual}:${save.jornadaActual}:${jugadorId}`,
    );
    const resultado = _intentarFichajeExterior(save, jugadorId, rng);
    autosave(resultado.save);
    set({ save: resultado.save });
    return { exito: resultado.exito, motivo: resultado.motivo };
  },

  cerrarTemporada: () =>
    set((state) => {
      if (!state.save) return state;
      let save = state.save;
      if (Object.keys(save.competiciones).length === 0) return state;

      // El cierre de temporada resetea la bandeja: sin este freno, una
      // decisión sin tomar (oferta del exterior, evento) se perdería en
      // silencio. La UI redirige a la bandeja.
      if (decisionesPendientes(save).length > 0) return state;

      // Reducido interactivo pendiente: la temporada NO puede resolverse con el
      // bracket incompleto (coronaría al ganador del último partido jugado).
      // Si Quilmes tiene partido pendiente, se bloquea el cierre; si la ronda
      // es de byes/IA, se avanza el bracket — esto además repara saves que
      // quedaron colgados en una ronda con bye de Quilmes (bug de v0.1.1).
      if (save.reducidoInteractivo) {
        const riPend = save.reducidoInteractivo;
        const quilmesPendiente = Object.values(save.partidos).some(
          (p) =>
            p.competicionId === riPend.competicionId &&
            p.fecha === riPend.rondaNum &&
            !p.jugado &&
            (p.localId === save.clubJugador || p.visitanteId === save.clubJugador),
        );
        if (quilmesPendiente) return state;
        const saveBracket = avanzarRondaReducidoConBye(save, riPend);
        autosave(saveBracket);
        return { save: saveBracket };
      }

      // Playoff LPF interactivo pendiente: bloquear si Quilmes tiene partido
      // por jugar; si la ronda quedó lista, avanzar el bracket.
      if (save.playoffLpf) {
        const stPend = save.playoffLpf;
        const quilmesPendientePl = Object.values(save.partidos).some(
          (p) =>
            p.competicionId === stPend.competicionId &&
            p.fecha === stPend.rondaNum &&
            !p.jugado &&
            (p.localId === save.clubJugador || p.visitanteId === save.clubJugador),
        );
        if (quilmesPendientePl) return state;
        const savePlayoff = avanzarRondaPlayoffLpfConIA(save, stPend);
        autosave(savePlayoff);
        return { save: savePlayoff };
      }

      // Comp LPF con playoffs sin disputar (save viejo o cierre directo):
      // dispararlos antes de resolver la temporada, para que el campeón salga
      // de partidos jugados y no de una simulación invisible.
      {
        const trigPlayoff = triggerPlayoffLpf(save);
        if (trigPlayoff) {
          autosave(trigPlayoff);
          return { save: trigPlayoff };
        }
      }

      // ── Pre-checks: Gran Final interactiva y Reducido ────────────────────────
      const quilmesIdCheck = save.clubJugador;
      const quilmesCompIdCheck = save.equipos[quilmesIdCheck]?.categoriaActual ?? '';
      const compCheck = quilmesCompIdCheck ? save.competiciones[quilmesCompIdCheck] : null;
      const yaHayReducidoJugado = Object.values(save.partidos).some(
        (p) => p.subTorneo === 'reducido' && p.fecha >= 1001 && p.jugado,
      );
      const granFinalJugada = Object.values(save.partidos).find(
        (p) => p.subTorneo === 'gran-final' && p.jugado,
      );

      if (compCheck && !yaHayReducidoJugado) {
        const reglaFinalZonas = compCheck.reglas.ascensos.find((r) => r.tipo === 'final-zonas');

        // ── 0a: Gran Final NO jugada todavía ─────────────────────────────────
        if (reglaFinalZonas && !granFinalJugada) {
          const rngGFTabla = crearRng(`${save.seed}:tabla-gran-final:${save.temporadaActual}`);
          const partidosParaTabla = Object.values(save.partidos).filter(
            (p) => p.competicionId === compCheck.id && p.fecha < 999,
          );
          const tablaGF = calcularTabla(compCheck, partidosParaTabla, rngGFTabla);
          const primerosPorZona: string[] = [];
          for (let z = 0; z < (compCheck.zonaEquipos?.length ?? 0); z++) {
            const primer = tablaGF.filter((f) => f.zona === z).sort((a, b) => a.posicion - b.posicion)[0];
            if (primer) primerosPorZona.push(primer.equipoId);
          }
          if (primerosPorZona.includes(quilmesIdCheck) && primerosPorZona.length >= 2) {
            // Quilmes clasificó a la Gran Final → generar partido interactivo
            const [localId, visitanteId] = primerosPorZona;
            const granFinalPartido: Partido = {
              id: `gran-final-${save.temporadaActual}`,
              competicionId: compCheck.id,
              fecha: 999,
              localId,
              visitanteId,
              jugado: false,
              golesLocal: 0,
              golesVisitante: 0,
              eventos: [],
              subTorneo: 'gran-final',
            };
            const saveGF: SaveGame = {
              ...save,
              jornadaActual: 998,
              partidos: { ...save.partidos, [granFinalPartido.id]: granFinalPartido },
            };
            autosave(saveGF);
            return { save: saveGF };
          }
        }

        // ── 0b: Gran Final YA jugada — ¿Quilmes perdió? → Reducido desde semi ─
        if (reglaFinalZonas && granFinalJugada) {
          let gf = granFinalJugada;
          // Empate sin definición: se resuelve por penales y se persiste en el
          // save, para que la resolución de fin de temporada lea el mismo ganador.
          if (gf.golesLocal === gf.golesVisitante && gf.penalesLocal === undefined) {
            const rngGFTie = crearRng(`${save.seed}:gf-tiebreak:${save.temporadaActual}`);
            const [penL, penV] = simularPenales(rngGFTie);
            gf = { ...gf, penalesLocal: penL, penalesVisitante: penV };
            save = { ...save, partidos: { ...save.partidos, [gf.id]: gf } };
          }
          const quilmesEnGF = gf.localId === quilmesIdCheck || gf.visitanteId === quilmesIdCheck;
          if (quilmesEnGF) {
            let ganadorGF: string;
            if (gf.golesLocal > gf.golesVisitante) ganadorGF = gf.localId;
            else if (gf.golesVisitante > gf.golesLocal) ganadorGF = gf.visitanteId;
            else if (gf.penalesLocal !== undefined && gf.penalesVisitante !== undefined) {
              ganadorGF = gf.penalesLocal > gf.penalesVisitante ? gf.localId : gf.visitanteId;
            } else {
              const rngGFTie = crearRng(`${save.seed}:gf-tiebreak:${save.temporadaActual}`);
              ganadorGF = rngGFTie.next() < 0.5 ? gf.localId : gf.visitanteId;
            }

            if (ganadorGF !== quilmesIdCheck) {
              // Quilmes perdió la Gran Final → entra al Reducido desde la semi-final
              const reglaReducidoSemi = compCheck.reglas.ascensos.find((r) => r.tipo === 'reducido');
              if (reglaReducidoSemi) {
                const rngSemi = crearRng(`${save.seed}:reducido-semi:${save.temporadaActual}`);
                const partidosParaTablaRS = Object.values(save.partidos).filter(
                  (p) => p.competicionId === compCheck.id && p.fecha < 999,
                );
                const tablaRS = calcularTabla(compCheck, partidosParaTablaRS, rngSemi);
                // Excluir AMBOS finalistas (ya jugaron la Gran Final)
                const excluidosRS = new Set<string>([gf.localId, gf.visitanteId]);
                const participantesBase = obtenerParticipantesReducido(
                  compCheck, tablaRS, reglaReducidoSemi, excluidosRS,
                );

                // Auto-simular 2 rondas del Reducido sin Quilmes
                let sobrevivientes = [...participantesBase];
                let rondaNum = 1001;
                let sReducido: SaveGame = { ...save, jornadaActual: 1000 };
                for (let r = 0; r < 2; r++) {
                  const res = autoSimularRondaReducido(sobrevivientes, compCheck.id, rondaNum, sReducido, rngSemi);
                  sReducido = res.save;
                  sobrevivientes = res.ganadores;
                  rondaNum++;
                }

                // Quilmes entra como semilla 1 en las semi-finales
                const semiParts: string[] = [
                  quilmesIdCheck,
                  ...sobrevivientes.filter((p) => p !== '__bye__'),
                ];
                const pot2 = Math.pow(2, Math.ceil(Math.log2(Math.max(semiParts.length, 2))));
                while (semiParts.length < pot2) semiParts.push('__bye__');

                const { partidos: semiPartidos } = generarPartidosRondaReducido(semiParts, compCheck.id, rondaNum);

                const msgDerrota: MensajeInbox = {
                  id: `gran-final-perdida-${save.temporadaActual}`,
                  temporada: save.temporadaActual,
                  jornada: 999,
                  remitente: 'AFA',
                  titulo: 'QUILMES AL REDUCIDO — DESDE LAS SEMI-FINALES',
                  cuerpo: `Quilmes cayó en la Gran Final pero sigue con chances de ascender. Ingresa directamente a las semi-finales del Reducido. Necesitás ganar 2 partidos para subir a Primera División.`,
                  leido: false,
                  resuelto: true,
                  opciones: [],
                };

                const saveSemi: SaveGame = {
                  ...sReducido,
                  jornadaActual: rondaNum - 1,
                  partidos: {
                    ...sReducido.partidos,
                    ...Object.fromEntries(semiPartidos.map((p) => [p.id, p])),
                  },
                  reducidoInteractivo: { competicionId: compCheck.id, participantes: semiParts, rondaNum },
                  bandejaEntrada: [...save.bandejaEntrada, msgDerrota],
                };
                autosave(saveSemi);
                return { save: saveSemi };
              }
            }
            // Si Quilmes GANÓ la Gran Final → cae al flujo normal (resolverCierreTemporada)
          }
        }

        // ── 1: Reducido interactivo normal (Quilmes NO estuvo en Gran Final) ──
        const reglaReducido = compCheck.reglas.ascensos.find((r) => r.tipo === 'reducido');
        if (reglaReducido) {
          const rngCheck = crearRng(`${save.seed}:check-reducido:${save.temporadaActual}`);
          const partidosComp = Object.values(save.partidos).filter(
            (p) => p.competicionId === compCheck.id && p.fecha < 999,
          );
          const tablaCheck = calcularTabla(compCheck, partidosComp, rngCheck);
          const excluidos = new Set<string>();
          const primerosZona: string[] = [];
          for (let z = 0; z < (compCheck.zonaEquipos?.length ?? 0); z++) {
            const primerZona = tablaCheck.filter((f) => f.zona === z).sort((a, b) => a.posicion - b.posicion)[0];
            if (primerZona) {
              excluidos.add(primerZona.equipoId);
              primerosZona.push(primerZona.equipoId);
            }
          }
          const participantes = obtenerParticipantesReducido(compCheck, tablaCheck, reglaReducido, excluidos);
          if (participantes.includes(quilmesIdCheck)) {
            // La Gran Final (sin Quilmes) se juega ahora, CPU vs CPU: el ganador
            // asciende directo y el perdedor entra al bracket del Reducido
            // cuando queden 4 sobrevivientes (repechaje → semis).
            let gfPartido: Partido | null = granFinalJugada ?? null;
            if (!gfPartido && reglaFinalZonas && primerosZona.length >= 2) {
              const rngGF = crearRng(`${save.seed}:gran-final-cpu:${save.temporadaActual}`);
              const [gfLocalId, gfVisitanteId] = primerosZona;
              const titLocal = elegirOnce(getPlantel(save, gfLocalId));
              const titVisitante = elegirOnce(getPlantel(save, gfVisitanteId));
              if (titLocal.length < 11 || titVisitante.length < 11) {
                gfPartido = {
                  id: `gran-final-${save.temporadaActual}`,
                  competicionId: compCheck.id,
                  fecha: 999,
                  localId: gfLocalId,
                  visitanteId: gfVisitanteId,
                  jugado: true,
                  golesLocal: titLocal.length < 11 ? 0 : 3,
                  golesVisitante: titVisitante.length < 11 ? 0 : 3,
                  eventos: [],
                  subTorneo: 'gran-final',
                };
              } else {
                const resGF = simularPartido({
                  id: `gran-final-${save.temporadaActual}`,
                  competicionId: compCheck.id,
                  fecha: 999,
                  local: { equipo: save.equipos[gfLocalId], titulares: titLocal },
                  visitante: { equipo: save.equipos[gfVisitanteId], titulares: titVisitante },
                  rng: rngGF,
                });
                gfPartido = { ...resGF, subTorneo: 'gran-final' };
              }
              if (gfPartido.golesLocal === gfPartido.golesVisitante) {
                const [penL, penV] = simularPenales(rngGF);
                gfPartido = { ...gfPartido, penalesLocal: penL, penalesVisitante: penV };
              }
              save = { ...save, partidos: { ...save.partidos, [gfPartido.id]: gfPartido } };
            }
            let entraEnSemis: string | undefined;
            if (gfPartido) {
              const gp = gfPartido;
              const ganadorGF =
                gp.golesLocal === gp.golesVisitante &&
                gp.penalesLocal !== undefined && gp.penalesVisitante !== undefined
                  ? (gp.penalesLocal > gp.penalesVisitante ? gp.localId : gp.visitanteId)
                  : gp.golesLocal >= gp.golesVisitante ? gp.localId : gp.visitanteId;
              entraEnSemis = ganadorGF === gp.localId ? gp.visitanteId : gp.localId;
            }
            const { partidos: rondaPartidos } = generarPartidosRondaReducido(participantes, compCheck.id, 1001);
            const saveReducido: SaveGame = {
              ...save,
              jornadaActual: 1000,
              partidos: {
                ...save.partidos,
                ...Object.fromEntries(rondaPartidos.map((p) => [p.id, p])),
              },
              reducidoInteractivo: {
                competicionId: compCheck.id,
                participantes,
                rondaNum: 1001,
                ...(entraEnSemis ? { entraEnSemis } : {}),
              },
            };
            autosave(saveReducido);
            return { save: saveReducido };
          }
        }
      }

      // ── Pre-check 2: copa internacional (Libertadores / Sudamericana) ──────
      // Si Quilmes clasificó el año pasado, la copa se juega al cierre de esta
      // temporada (después de resolver Gran Final / Reducido si los hubo).
      const copaPend = save.copaInternacional;
      if (copaPend && copaPend.temporada === save.temporadaActual && !save.reducidoInteractivo) {
        if (copaPend.fase === 'pendiente') {
          const rngCopa = crearRng(`${save.seed}:copa-sorteo:${save.temporadaActual}`);
          const saveCopa = iniciarFaseGrupos(save, rngCopa);
          autosave(saveCopa);
          return { save: saveCopa };
        }
        // Copa en curso: la temporada no puede cerrarse hasta que termine.
        // Si quedó una fecha vencida sin desvío aplicado (save colgado), el
        // compromiso la destraba antes de bloquear.
        if (copaPend.fase !== 'terminada') {
          const conDetour = aplicarProximoCompromiso(save);
          if (conDetour !== save) {
            autosave(conDetour);
            return { save: conDetour };
          }
          return state;
        }
      }

      const rngCerrar = crearRng(`${save.seed}:cerrar:${save.temporadaActual}`);
      const { save: saveResuelto, resultados } = resolverCierreTemporada(save, rngCerrar);

      // Extraer resultado de la competición del jugador (para flags y mensajes)
      const quilmesCompId = save.equipos[save.clubJugador]?.categoriaActual ?? '';
      const resultadoQuilmes = resultados[quilmesCompId];
      const ascienden = resultadoQuilmes?.ascienden ?? [];
      const finalZonas = resultadoQuilmes?.finalZonas ?? null;

      // ── Flags de eventos al cierre de temporada (GDD §9.2) ─────────────────
      const quilmesId = save.clubJugador;
      const ascendio = ascienden.includes(quilmesId);
      const desciendio = (resultadoQuilmes?.descienden ?? []).includes(quilmesId);
      const enGranFinal =
        finalZonas != null &&
        (finalZonas.ganador === quilmesId || finalZonas.perdedor === quilmesId);
      const zonaResultado = desciendio ? 'descenso' : enGranFinal ? 'gran-final' : null;
      const posicionQuilmes: number | null = null;
      let saveEventos = saveResuelto;
      let flags: Record<string, ValorFlag> = { ...saveEventos.flags };

      // ── El récord de los descensos (GDD §9, folklore real: 12 históricos) ──
      // Si el jugador desciende, el contador suma y la prensa lo cuenta con
      // humor negro autoconsciente. El mensaje va a la bandeja nueva (la vieja
      // se resetea más abajo).
      let msgRecordDescenso: MensajeInbox | null = null;
      if (desciendio) {
        const numeroDescenso = descensosHistoricos(saveEventos) + 1;
        flags.descensosHistoricos = numeroDescenso;
        msgRecordDescenso = mensajeRecordDescenso(save, numeroDescenso);
      }

      // ── Mensaje de Gran Final entre primeros de zona ────────────────────────
      if (finalZonas) {
        const eq = (id: string) =>
          saveEventos.equipos[id]?.nombreCorto ?? saveEventos.equipos[id]?.nombre ?? id;
        const p = finalZonas.partido;
        const localNombre = eq(p.localId);
        const visitanteNombre = eq(p.visitanteId);
        const marcador = `${p.golesLocal} - ${p.golesVisitante}`;
        if (finalZonas.ganador === quilmesId) {
          saveEventos = aplicarEfecto(saveEventos, {
            tipo: 'mostrarMensaje',
            remitente: 'AFA',
            titulo: '¡QUILMES GANÓ LA GRAN FINAL!',
            cuerpo: `${localNombre} ${marcador} ${visitanteNombre}. El Cervecero superó al campeón de la otra zona y asciende DIRECTAMENTE a la Primera División. ¡Histórico!`,
          });
        } else if (finalZonas.perdedor === quilmesId) {
          saveEventos = aplicarEfecto(saveEventos, {
            tipo: 'mostrarMensaje',
            remitente: 'AFA',
            titulo: 'QUILMES PERDIÓ LA GRAN FINAL — VA AL REDUCIDO',
            cuerpo: `${localNombre} ${marcador} ${visitanteNombre}. Quilmes cayó en la Gran Final y deberá ganar el Reducido para ascender a Primera.`,
          });
        }
      }

      if (ascendio) {
        // Premio económico significativo por ascenso: cubre al menos una primera
        // ventana de fichajes en la nueva categoría.
        const PREMIO_ASCENSO = 2_000_000;
        const clubQ = saveEventos.equipos[quilmesId];
        if (clubQ) {
          saveEventos = {
            ...saveEventos,
            equipos: {
              ...saveEventos.equipos,
              [quilmesId]: {
                ...clubQ,
                presupuesto: clubQ.presupuesto + PREMIO_ASCENSO,
              },
            },
          };
        }
        saveEventos = aplicarEfecto(saveEventos, {
          tipo: 'mostrarMensaje',
          remitente: 'Presidencia',
          titulo: '¡BONO DE ASCENSO — $2.000.000!',
          cuerpo:
            'El ascenso trajo financiamiento. La presidencia desembolsa $2.000.000 para reforzar el plantel y afrontar la nueva categoría. ¡A trabajar en el mercado!',
        });

        flags.temporadasSinAscender = 0;
        if (flags.maldicionBruja) {
          // Romper el maleficio: ascendió pese al conjuro.
          flags = sinFlags(flags, ['maldicionBruja', 'temporadasMaldito']);
          saveEventos = { ...saveEventos, flags };
          saveEventos = aplicarEfecto(saveEventos, {
            tipo: 'mostrarMensaje',
            remitente: 'El barrio',
            titulo: '¡QUILMES ROMPIÓ LA MALDICIÓN!',
            cuerpo:
              'El ascenso llegó pese al conjuro. En el barrio dicen que la bruja se mudó a ' +
              'La Plata, ofendida. El Cervecero subió de categoría y de paso le ganó al más allá.',
          });
        } else {
          saveEventos = { ...saveEventos, flags };
        }
      } else {
        // Estando en la máxima categoría no se "deja de ascender": no hay a
        // dónde. El contador queda en cero (también limpia saves que lo venían
        // inflando en Primera) y solo vuelve a correr si el club baja.
        flags.temporadasSinAscender = puedeAscender(saveEventos)
          ? Number(flags.temporadasSinAscender ?? 0) + 1
          : 0;
        if (flags.maldicionBruja) {
          const restantes = Number(flags.temporadasMaldito ?? 0) - 1;
          if (restantes <= 0) {
            flags = sinFlags(flags, ['maldicionBruja', 'temporadasMaldito']);
          } else {
            flags.temporadasMaldito = restantes;
          }
        }
        saveEventos = { ...saveEventos, flags };
      }

      // ── Deriva natural de la relación con la AFA (GDD §9): sin eventos que la
      // muevan, +1 por temporada hacia la neutralidad (50). Sin RNG: es un ajuste
      // determinístico de flags, igual que el resto del cierre de temporada.
      const relAfaActual = relacionAfa(saveEventos);
      if (relAfaActual !== 50) {
        saveEventos = aplicarEfecto(saveEventos, {
          tipo: 'modRelacionAfa',
          delta: relAfaActual > 50 ? -1 : 1,
        });
      }

      // ── El año que pasó, visto desde la tribuna (GDD §9) ──────────────────
      // La gente cierra la temporada con lo único que le importa de verdad: si
      // el club subió, si se salvó o si se fue al descenso. Pesa mucho más que
      // cualquier declaración: ninguna conferencia compra un ascenso.
      const deltaHinchadaTemporada = ascendio ? 15 : desciendio ? -20 : 0;
      if (deltaHinchadaTemporada !== 0) {
        saveEventos = aplicarEfecto(saveEventos, {
          tipo: 'modRelacionHinchada',
          delta: deltaHinchadaTemporada,
        });
      }

      // ── Placa compartible de la temporada que cierra ───────────────────────
      // Se arma ACÁ y no más abajo porque `saveEventos` todavía tiene todo lo
      // que la placa necesita: los partidos del año, las estadísticas de los
      // jugadores y la copa de ESTA temporada. Unas líneas más adelante
      // `copaInternacional` pasa a ser la clasificación del año que viene, y
      // `avanzarTemporada` borra el fixture y resetea las stats.
      const resumenPlaca = construirResumenTemporada(saveEventos, {
        compId: quilmesCompId,
        ascendio,
        descendio: desciendio,
      });

      // ── Clasificación a copas internacionales (regla argentina, solo LPF) ──
      // Libertadores: campeón Apertura + campeón Clausura + mejores de la tabla
      // anual hasta 6 plazas. Sudamericana: los siguientes 6 de la tabla anual.
      // La copa clasificada se juega al cierre de la temporada siguiente.
      const lpfQuilmes = resultadoQuilmes?.lpf;
      const compLPF = save.competiciones[quilmesCompId];
      let copaNueva: CopaInternacionalState | undefined;
      let msgCopaClasif: MensajeInbox | null = null;
      if (lpfQuilmes && compLPF) {
        const rngTablaCopa = crearRng(`${save.seed}:tabla-copas:${save.temporadaActual}`);
        const partidosLPF = Object.values(saveResuelto.partidos).filter(
          (p) => p.competicionId === quilmesCompId,
        );
        const tablaAnualCopa = calcularTablaAnualLPF(compLPF, partidosLPF, rngTablaCopa);
        const clasif = clasificacionCopas(
          lpfQuilmes.campeonApertura,
          lpfQuilmes.campeonClausura,
          tablaAnualCopa.map((f) => f.equipoId),
        );
        const tipoCopa = clasif.libertadores.includes(quilmesId)
          ? ('libertadores' as const)
          : clasif.sudamericana.includes(quilmesId)
          ? ('sudamericana' as const)
          : null;
        if (tipoCopa) {
          const temporadaCopa = save.temporadaActual + 1;
          copaNueva = {
            tipo: tipoCopa,
            temporada: temporadaCopa,
            competicionId: `copa-${tipoCopa}-${temporadaCopa}`,
            fase: 'pendiente',
            grupo: [],
            rivalesUsados: [],
          };
          const eqNombre = (id: string) =>
            saveResuelto.equipos[id]?.nombreCorto ?? saveResuelto.equipos[id]?.nombre ?? id;
          msgCopaClasif = {
            id: `copa-clasificacion-${temporadaCopa}`,
            temporada: temporadaCopa,
            jornada: 0,
            remitente: 'CONMEBOL',
            titulo: `¡QUILMES CLASIFICADO A LA ${nombreCopa(tipoCopa).toUpperCase()} ${temporadaCopa}!`,
            cuerpo:
              `Por su campaña ${save.temporadaActual}, Quilmes jugará la ${nombreCopa(tipoCopa)} ` +
              `${temporadaCopa}. La copa se disputa al final de la temporada (fase de grupos ida y ` +
              `vuelta + eliminatorias a partido único).\n\n` +
              `Clasificados a la Libertadores: ${clasif.libertadores.map(eqNombre).join(', ')}.\n` +
              `Clasificados a la Sudamericana: ${clasif.sudamericana.map(eqNombre).join(', ')}.`,
            leido: false,
            resuelto: true,
            opciones: [],
          };
        }
      }
      saveEventos = { ...saveEventos, copaInternacional: copaNueva };

      // Si Quilmes ganó la copa esta temporada, su liga "de color" del exterior
      // no corona campeón propio (el título real ya quedó registrado).
      const copaJugada = save.copaInternacional;
      const ligasExcluidas =
        copaJugada?.campeonCopa && copaJugada.temporada === save.temporadaActual
          ? new Set([copaJugada.tipo === 'libertadores' ? 'libertadores' : 'sudamericana'])
          : undefined;

      const rngAvanzar = crearRng(`${save.seed}:avanzar:${save.temporadaActual}`);
      const saveAvanzado = avanzarTemporada(saveEventos, rngAvanzar, ligasExcluidas);

      // Ventana de inicio: mercado IA corre al arrancar la nueva temporada
      const rngMercadoInicio = crearRng(`${save.seed}:mercado-ia:${saveAvanzado.temporadaActual}:inicio`);
      const nuevoSave = procesarMercadoIA(saveAvanzado, rngMercadoInicio);

      // ── Limpiar inbox y agregar mensajes de comisión (fin + inicio de temporada) ─
      const temporadaVieja = save.temporadaActual;
      const temporadaNueva = saveAvanzado.temporadaActual;
      const clubNuevoQ = nuevoSave.equipos[quilmesId];
      const presupTexto = clubNuevoQ?.presupuesto?.toLocaleString('es-AR') ?? '—';
      const catNueva = clubNuevoQ?.categoriaActual ?? '';
      const catLabel = catNueva.includes('primera-division')
        ? 'Primera División'
        : catNueva.includes('primera-nacional')
        ? 'Primera Nacional'
        : catNueva.includes('primera-b')
        ? 'Primera B Metropolitana'
        : 'la categoría';

      let tituloFin: string;
      let cuerpoFin: string;
      if (ascendio) {
        tituloFin = `ANÁLISIS TEMPORADA ${temporadaVieja} — ¡ASCENSO CONFIRMADO!`;
        cuerpoFin = `DT, la temporada ${temporadaVieja} fue histórica para Quilmes. El Cervecero regresa a donde merece estar. La comisión valora enormemente tu trabajo: supiste armar un equipo competitivo y mantenerlo unido. El barrio entero salió a la calle. Ahora a prepararse para el desafío más grande.`;
      } else if (zonaResultado === 'descenso') {
        tituloFin = `ANÁLISIS TEMPORADA ${temporadaVieja} — DEBEMOS MEJORAR`;
        cuerpoFin = `DT, cerramos la temporada ${temporadaVieja} en zona comprometida. Los resultados no acompañaron y hay que hacer autocrítica. La comisión sigue confiando en el proyecto pero el margen se achica. Para ${temporadaNueva} necesitamos una respuesta contundente desde la primera jornada.`;
      } else if (zonaResultado === 'gran-final') {
        tituloFin = `ANÁLISIS TEMPORADA ${temporadaVieja} — GRAN FINAL DISPUTADA`;
        cuerpoFin = `DT, llegamos a la Gran Final en la temporada ${temporadaVieja}. Es un logro enorme para el club. Quilmes estuvo cerca del ascenso directo y eso habla muy bien del trabajo del plantel. La vara está alta para ${temporadaNueva}.`;
      } else {
        const posTexto = posicionQuilmes ? `${posicionQuilmes}° en su zona` : 'en tabla';
        tituloFin = `ANÁLISIS TEMPORADA ${temporadaVieja}`;
        cuerpoFin = `DT, cerramos la temporada ${temporadaVieja} en el puesto ${posTexto}. El equipo mostró destellos pero nos faltó consistencia en los momentos clave. La comisión pide que en ${temporadaNueva} el objetivo sea pelear el ascenso desde el primer partido. Sin excusas.`;
      }

      let tituloInicio: string;
      let cuerpoInicio: string;
      if (ascendio) {
        tituloInicio = `BIENVENIDOS A LA TEMPORADA ${temporadaNueva} — ¡PRIMERA DIVISIÓN!`;
        cuerpoInicio = `Arrancamos una nueva era. Quilmes compite en Primera División con un presupuesto de $${presupTexto}. Los rivales son de otro nivel, la preparación tiene que ser exigente. La comisión espera que compitamos de igual a igual y que el Cervecero se instale en la elite. ¡Vamos Quilmes!`;
      } else {
        tituloInicio = `BIENVENIDOS A LA TEMPORADA ${temporadaNueva}`;
        cuerpoInicio = `Empieza la temporada ${temporadaNueva} en ${catLabel}. Presupuesto disponible: $${presupTexto}. La comisión tiene un objetivo claro: ascender. Queremos ver intensidad desde la jornada 1, un plantel comprometido y un técnico que tome decisiones valientes. ¡Vamos Quilmes!`;
      }

      const msgFinTemporada: MensajeInbox = {
        id: `comision-fin-${temporadaVieja}`,
        temporada: temporadaVieja,
        jornada: 9999,
        remitente: 'Comisión Directiva',
        titulo: tituloFin,
        cuerpo: cuerpoFin,
        leido: false,
        resuelto: true,
        opciones: [],
      };
      const msgInicioTemporada: MensajeInbox = {
        id: `comision-inicio-${temporadaNueva}`,
        temporada: temporadaNueva,
        jornada: 0,
        remitente: 'Comisión Directiva',
        titulo: tituloInicio,
        cuerpo: cuerpoInicio,
        leido: false,
        resuelto: true,
        opciones: [],
      };

      // Noticias del mundo: campeones de las ligas top del exterior de la
      // temporada que cerró (avanzarTemporada ya los registró en
      // campeonesHistoricos; la bandeja recién se resetea, así que se agrega acá).
      const msgMundo = construirMensajeNoticiasMundo(saveAvanzado, temporadaVieja);

      const bandejaNueva: MensajeInbox[] = [msgFinTemporada, msgInicioTemporada];
      if (msgMundo) bandejaNueva.push(msgMundo);
      if (msgRecordDescenso) bandejaNueva.push(msgRecordDescenso);
      if (msgCopaClasif) bandejaNueva.push(msgCopaClasif);
      // Noches de copa: si la clasificación es a la Libertadores, el hincha
      // veterano recuerda las campañas reales del 79 y 2005.
      if (msgCopaClasif && copaNueva?.tipo === 'libertadores') {
        bandejaNueva.push(mensajeVeteranoLibertadores(save, copaNueva.temporada));
      }
      const nuevoSaveConMensajes: SaveGame = {
        ...nuevoSave,
        bandejaEntrada: bandejaNueva,
      };

      // Ventana de inicio: los clubes del exterior ofertan por las figuras de
      // Quilmes (PLAN-EXTERIOR §4, Sesión 5). Se appendea a la bandeja recién
      // reseteada (jornadaActual ya es 0 → apertura de ventana).
      const rngOfertasExt = crearRng(
        `${save.seed}:ofertas-exterior:${temporadaNueva}:inicio`,
      );
      const ofertasExt = generarOfertasExterior(nuevoSaveConMensajes, rngOfertasExt);
      const saveConOfertas: SaveGame =
        ofertasExt.length > 0
          ? {
              ...nuevoSaveConMensajes,
              bandejaEntrada: [...nuevoSaveConMensajes.bandejaEntrada, ...ofertasExt],
            }
          : nuevoSaveConMensajes;

      // La placa viaja en el save: se abre sola una vez y después queda
      // disponible en el escritorio para volver a compartirla.
      const saveFinal: SaveGame = { ...saveConOfertas, resumenTemporada: resumenPlaca };

      autosave(saveFinal);
      return { save: saveFinal, sesion: null };
    }),

  marcarResumenVisto: () =>
    set((state) => {
      const resumen = state.save?.resumenTemporada;
      if (!state.save || !resumen || resumen.visto) return state;
      const nuevoSave: SaveGame = {
        ...state.save,
        resumenTemporada: { ...resumen, visto: true },
      };
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  elegirOpcionMensaje: (mensajeId, indiceOpcion) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      // Los eventos de vestuario llevan payload propio y no existen en el
      // catálogo de events.json: se resuelven con su resolver dedicado. El
      // resto cae al resolver declarativo del eventEngine.
      const esVestuario = save.bandejaEntrada.some(
        (m) => m.id === mensajeId && Boolean(m.vestuario),
      );
      const nuevoSave = esVestuario
        ? resolverEventoVestuario(
            save,
            mensajeId,
            indiceOpcion,
            crearRng(seedResolucionVestuario(save, mensajeId, indiceOpcion)),
          )
        : resolverElegirOpcion(save, mensajeId, indiceOpcion);
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  resolverOfertaExterior: (mensajeId, aceptar) =>
    set((state) => {
      if (!state.save) return state;
      const nuevoSave = _resolverOfertaExterior(state.save, mensajeId, aceptar);
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  declararEnPrensa: (declaracionId) =>
    set((state) => {
      if (!state.save) return state;
      const nuevoSave = aplicarDeclaracion(state.save, declaracionId);
      if (nuevoSave === state.save) return state;
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  marcarMensajesLeidos: () =>
    set((state) => {
      if (!state.save) return state;
      if (state.save.bandejaEntrada.every((m) => m.leido)) return state;
      const nuevoSave: SaveGame = {
        ...state.save,
        bandejaEntrada: state.save.bandejaEntrada.map((m) =>
          m.leido ? m : { ...m, leido: true },
        ),
      };
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  promoverJuvenil: (jugadorId) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      const clubId = save.clubJugador;
      const disponibles = save.cantera[clubId] ?? [];
      if (!disponibles.includes(jugadorId)) return state;
      const juvenil = save.jugadores[jugadorId];
      const club = save.equipos[clubId];
      if (!juvenil || !club) return state;

      const dorsalBase = Math.max(
        0, ...club.jugadores.map((id) => save.jugadores[id]?.dorsal ?? 0),
      );
      const nuevoSave: SaveGame = {
        ...save,
        jugadores: {
          ...save.jugadores,
          [jugadorId]: { ...juvenil, esJuvenil: false, dorsal: dorsalBase + 1 },
        },
        equipos: {
          ...save.equipos,
          [clubId]: { ...club, jugadores: [...club.jugadores, jugadorId] },
        },
        cantera: { ...save.cantera, [clubId]: disponibles.filter((id) => id !== jugadorId) },
      };
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  descartarJuvenil: (jugadorId) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      const clubId = save.clubJugador;
      const disponibles = save.cantera[clubId] ?? [];
      if (!disponibles.includes(jugadorId)) return state;

      const jugadores = { ...save.jugadores };
      delete jugadores[jugadorId];
      const nuevoSave: SaveGame = {
        ...save,
        jugadores,
        cantera: { ...save.cantera, [clubId]: disponibles.filter((id) => id !== jugadorId) },
      };
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),

  renovarContrato: (jugadorId, años) =>
    set((state) => {
      if (!state.save) return state;
      const save = state.save;
      const clubId = save.clubJugador;
      const club = save.equipos[clubId];
      const j = save.jugadores[jugadorId];
      if (!j || !club || !club.jugadores.includes(jugadorId)) return state;
      if (años < 1 || años > 3) return state;

      const nuevoSalario = calcularSalarioRenovacion(j.contrato.salarioSemanal);
      const nuevoVencimiento = save.temporadaActual + años;

      const nuevoSave: SaveGame = {
        ...save,
        jugadores: {
          ...save.jugadores,
          [jugadorId]: {
            ...j,
            contrato: { salarioSemanal: nuevoSalario, expiraTemporada: nuevoVencimiento },
            moral: Math.min(100, j.moral + 8),
          },
        },
      };
      autosave(nuevoSave);
      return { save: nuevoSave };
    }),
}));