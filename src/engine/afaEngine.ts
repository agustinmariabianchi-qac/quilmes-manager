// La Casa Madre — relación con la AFA, el Chiqui y la sala de prensa (GDD §9).
//
// La relación con la AFA (flags.relacionAfa, 0-100, arranca en 50) ya existía:
// el matchEngine la lee para sesgar los fallos parejos (>=75 a favor, <=25 en
// contra) y el eventEngine pondera con ella las variantes del comunicado de
// mitad de torneo. Lo que faltaba eran las DOS puntas del vínculo:
//
//   1. Alguien que escriba. Tapia saluda al DT apenas asume y después aparece
//      cada tanto, con temas que dependen de cómo viene el torneo. Lo que el DT
//      contesta mueve la relación (los mensajes son eventos declarativos del
//      catálogo, data/events/events.json — acá viven solo la bienvenida y los
//      disparadores contextuales que el catálogo no puede expresar).
//   2. Una forma de hablar de más. La relación no se mueve solo por lo que el
//      DT le contesta a Viamonte: también por lo que dice en público sobre la
//      organización, el arbitraje o los clubes que la AFA cuida. Eso es la
//      SALA DE PRENSA: una declaración por jornada, gratis en plata y cara en
//      vínculos.
//
// EL TRIÁNGULO (GDD §9): toda declaración toca tres vínculos a la vez —el
// vestuario (moral), la tribuna (flags.relacionHinchada) y Viamonte
// (flags.relacionAfa)— y ninguna suma en los tres. Quedar bien con todos es
// imposible por diseño: se puede estar más o menos bien con dos, o ser ídolo de
// uno y enemigo de los otros dos. Encima, entre lo que el DT dice y lo que se
// publica hay un editor: `repercusionDe` mete ruido y a veces tuerce el titular,
// así que ni la declaración "segura" es segura.
//
// Nada de esto toca el motor de partido de forma directa: solo escribe flags. El
// sesgo arbitral sale del mismo umbral de siempre —criticar al árbitro empeora
// la relación y la relación mala empeora los fallos— y el humor de la tribuna
// mueve la localía del Centenario y la taquilla. Los círculos se cierran solos.

import type { MensajeInbox, Partido, SaveGame, ValorFlag } from '../domain/types';
import { aplicarEfecto, relacionAfa, relacionHinchada } from './eventEngine';
import { calcularTabla } from './tournamentEngine';
import { crearRng } from './rng';

/** Remitente de todo lo que baja firmado desde Viamonte. */
export const CHIQUI = "Claudio 'Chiqui' Tapia";

/**
 * Clubes que la Casa Madre cuida. `circulo` son los del círculo íntimo (hablar
 * de ellos en público es hablar de la AFA); `periferia`, los que están cerca
 * sin ser lo mismo. El resto del fixture es terreno libre: se los puede criticar
 * sin consecuencias institucionales.
 *
 * El jugador no tiene esta lista a la vista: la descubre porque, cuando apunta
 * contra uno de estos, Tapia le contesta.
 */
export const CLUBES_CASA_MADRE: Record<string, 'circulo' | 'periferia'> = {
  // Primera División
  'barracas-central': 'circulo',
  'central-cordoba': 'circulo',
  'dep-riestra': 'circulo',
  'rosario-central': 'periferia',
  // Primera Nacional
  midland: 'circulo',
  'mitre-santiago': 'periferia',
  guemes: 'periferia',
};

export function circuloDe(equipoId: string): 'circulo' | 'periferia' | null {
  return CLUBES_CASA_MADRE[equipoId] ?? null;
}

/** Texto cualitativo de la relación — el número nunca se muestra (opaco, como la bruja). */
export function etiquetaRelacionAfa(v: number): string {
  if (v <= 15) return 'Pésima';
  if (v <= 25) return 'Tensa';
  if (v < 60) return 'Neutral';
  if (v < 75) return 'Cordial';
  if (v < 90) return 'Buena';
  return 'Excelente';
}

/** Una línea sobre qué implica hoy esa relación, para la sala de prensa. */
export function consecuenciaRelacionAfa(v: number): string {
  if (v <= 15) return 'En Viamonte no atienden el teléfono. Los fallos parejos caen en contra.';
  if (v <= 25) return 'El vínculo está roto: los fallos parejos empezaron a caer en contra.';
  if (v < 60) return 'Ni amigos ni enemigos. Los árbitros no miran para ningún lado.';
  if (v < 75) return 'Buena onda institucional, sin favores. Un paso más y se nota en la cancha.';
  if (v < 90) return 'Sos de la casa: los fallos parejos empezaron a caer para tu lado.';
  return 'Amigo de la casa. Los fallos parejos caen para tu lado y hasta llegan invitaciones.';
}

/**
 * Texto del humor del vestuario — la tercera etiqueta del triángulo, en la
 * misma escala cualitativa que la AFA y la tribuna (el número no se muestra).
 * Toma la moral PROMEDIO del plantel.
 */
export function etiquetaMoralPlantel(v: number): string {
  if (v <= 30) return 'Roto';
  if (v <= 45) return 'Incómodo';
  if (v < 65) return 'Normal';
  if (v < 80) return 'Enchufado';
  return 'Eufórico';
}

/** Texto cualitativo del humor de la tribuna — el número tampoco se muestra. */
export function etiquetaRelacionHinchada(v: number): string {
  if (v <= 15) return 'Insoportable';
  if (v <= 30) return 'Caliente';
  if (v < 60) return 'Expectante';
  if (v < 70) return 'Contenta';
  if (v < 90) return 'Enamorada';
  return 'Idolatría';
}

/** Qué implica hoy el humor de la tribuna, para la sala de prensa y finanzas. */
export function consecuenciaRelacionHinchada(v: number): string {
  if (v <= 15)
    return 'El Centenario silba desde que sale el equipo: la localía juega en contra, la tribuna se vacía y el vestuario lo escucha.';
  if (v <= 30)
    return 'La gente está caliente: hay menos público, la localía pesa poco y el plantel siente la presión.';
  if (v < 60) return 'La tribuna acompaña sin fanatismo. Localía y recaudación, normales.';
  if (v < 70) return 'La gente está contenta: el Centenario empuja y la taquilla mejora.';
  if (v < 90)
    return 'La hinchada está enamorada: el Centenario es una caldera, se llena y el plantel juega dos metros más adelante.';
  return 'Idolatría: cancha llena siempre, localía máxima y un vestuario que se siente invencible.';
}

// ── 1. La bienvenida ─────────────────────────────────────────────────────────

/**
 * Primer mensaje de toda partida: el saludo del presidente de la AFA al DT que
 * acaba de asumir. No pide nada y no tiene opciones (no frena la pre-temporada):
 * solo deja sentado el tono del vínculo para las próximas 40 jornadas.
 */
export function mensajeBienvenidaTapia(save: SaveGame): MensajeInbox {
  return {
    id: 'bienvenida-tapia',
    temporada: save.temporadaActual,
    jornada: 0,
    remitente: CHIQUI,
    titulo: 'Bienvenido al fútbol argentino',
    cuerpo:
      'DT: me avisaron que se hizo cargo de Quilmes y quise ser el primero en saludarlo. Un club ' +
      'de los grandes de verdad, de los que tienen historia. De esos que a uno le gusta ver siempre ' +
      'bien y siempre acompañados.\n\n' +
      'Le cuento cómo trabajamos acá: la Casa Madre está para todos los clubes, y funciona ' +
      'justamente porque todos los clubes están para la Casa Madre. Es un ida y vuelta. Los que lo ' +
      'entienden nunca tienen problemas. Los que no… bueno, después vienen a la sede a explicar ' +
      'cosas que se podrían haber evitado con una llamada.\n\n' +
      'No le robo más tiempo. Cualquier cosa que necesite, ya sabe dónde encontrarnos. Y quédese ' +
      'tranquilo que nosotros siempre sabemos dónde encontrarlo a usted.\n\n' +
      'Un abrazo grande y que sea un gran año.\nClaudio.',
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

// ── 2. Polémica arbitral: el gatillo de la conferencia de prensa ─────────────

/** Flags del ciclo de la conferencia post-partido (el evento vive en events.json). */
export const F_POLEMICA = 'polemicaArbitral';
const F_POLEMICA_RIVAL = 'polemicaArbitralRival';
const F_POLEMICA_TEMP = 'polemicaArbitralTemporada';
const F_POLEMICA_JOR = 'polemicaArbitralJornada';

/** Fechas mínimas entre dos conferencias por arbitraje (no se acumulan decisiones). */
const COOLDOWN_POLEMICA = 5;

function num(save: SaveGame, clave: string, def = 0): number {
  return Number(save.flags[clave] ?? def);
}

/**
 * Tras un partido de Quilmes, decide si el arbitraje quedó en discusión. Si sí,
 * deja la flag que dispara el evento `conferencia-el-arbitro` en la misma
 * pasada del eventEngine (por eso se llama ANTES de evaluarEventos).
 *
 * Hay polémica cuando Quilmes no ganó y encima le expulsaron a alguien, o
 * cuando perdió contra un club de la Casa Madre (ahí la pregunta del periodista
 * llega sola). Con cooldown: una conferencia caliente cada 5 fechas como mucho.
 */
export function marcarPolemicaArbitral(save: SaveGame, partido: Partido): SaveGame {
  if (save.flags[F_POLEMICA]) return save;

  const clubId = save.clubJugador;
  const esLocal = partido.localId === clubId;
  if (!esLocal && partido.visitanteId !== clubId) return save;

  const golesFavor = esLocal ? partido.golesLocal : partido.golesVisitante;
  const golesContra = esLocal ? partido.golesVisitante : partido.golesLocal;
  if (golesFavor > golesContra) return save;

  const plantel = new Set(save.equipos[clubId]?.jugadores ?? []);
  const expulsado = partido.eventos.some(
    (e) => e.tipo === 'roja' && plantel.has(e.jugadorId),
  );
  const rivalId = esLocal ? partido.visitanteId : partido.localId;
  const perdioConAmigo = golesFavor < golesContra && circuloDe(rivalId) !== null;
  if (!expulsado && !perdioConAmigo) return save;

  // Cooldown: solo dentro de la misma temporada (el rollover limpia la cuenta).
  if (
    num(save, F_POLEMICA_TEMP, -1) === save.temporadaActual &&
    save.jornadaActual - num(save, F_POLEMICA_JOR, -99) < COOLDOWN_POLEMICA
  ) {
    return save;
  }

  const rivalNombre =
    save.equipos[rivalId]?.nombreCorto ?? save.equipos[rivalId]?.nombre ?? 'el rival';

  const flags: Record<string, ValorFlag> = {
    ...save.flags,
    [F_POLEMICA]: true,
    [F_POLEMICA_RIVAL]: rivalNombre,
    [F_POLEMICA_TEMP]: save.temporadaActual,
    [F_POLEMICA_JOR]: save.jornadaActual,
  };
  return { ...save, flags };
}

// ── 3. Sala de prensa: los micrófonos se prenden cuando pasó algo ────────────
//
// La sala NO está siempre abierta. Un DT no convoca a conferencia en la
// pre-temporada para pedir que no haya descensos: habla cuando el partido, la
// racha o la tabla le ponen el tema delante. Cada MOTIVO activo (una derrota
// dura, una racha, la zona roja, la previa de un partido caliente, el vínculo
// con Viamonte roto) abre la sala y trae SUS declaraciones. Sin motivos no hay
// conferencia, y el jugador ve por qué.
//
// La polémica arbitral de un partido puntual no vive acá: tiene su propia
// conferencia obligatoria en la bandeja (evento `conferencia-el-arbitro`). Lo
// que la sala ofrece sobre arbitraje es el reclamo general, y solo cuando el
// contexto lo justifica.

export type ObjetivoDeclaracion =
  | 'apoyo'
  | 'calendario'
  | 'arbitraje'
  | 'club'
  | 'descensos'
  | 'reconciliacion'
  | 'plantel'
  | 'tribuna';

export interface Declaracion {
  id: string;
  /** Texto del botón. */
  etiqueta: string;
  /** Lo que el DT va a decir textualmente ante los micrófonos. */
  detalle: string;
  objetivo: ObjetivoDeclaracion;
  /**
   * Deltas NOMINALES de las tres puntas del triángulo del DT: Viamonte, el
   * vestuario y la tribuna. Ninguna declaración suma en las tres — llevarse
   * bien con todos es imposible por diseño. Además son intenciones, no
   * resultados: `aplicarDeclaracion` los pasa por la repercusión de los medios.
   */
  deltaAfa: number;
  deltaMoral: number;
  deltaHinchada: number;
  /** Club apuntado, si la declaración va contra alguien. */
  clubObjetivoId?: string;
  /** Aviso al jugador — lo que se ve en la pantalla antes de decidir. */
  riesgo: string;
}

/** Por qué hay conferencia hoy. Cada motivo habilita sus propias declaraciones. */
export type MotivoPrensa =
  | 'inicio-temporada'
  | 'cayo-con-protegido'
  | 'goleada-en-contra'
  | 'crisis'
  | 'zona-roja'
  | 'racha-ganadora'
  | 'previa-caliente'
  | 'vinculo-roto'
  | 'vinculo-fuerte'
  | 'tribuna-caliente'
  | 'gente-de-fiesta';

export interface MotivoActivo {
  id: MotivoPrensa;
  /** Frase que le explica al jugador por qué lo esperan los micrófonos. */
  titular: string;
}

export interface EstadoPrensa {
  /** true si hoy hay conferencia (al menos un motivo activo). */
  abierta: boolean;
  /** Motivos que abrieron la sala, para mostrar en pantalla. */
  motivos: MotivoActivo[];
  /** Las que efectivamente llegan hoy a la sala (subconjunto sorteado de `candidatas`). */
  declaraciones: Declaracion[];
  /**
   * Todo lo que los motivos de hoy habilitarían. El temario real es un recorte
   * de esto: el DT no tiene siempre a mano la declaración que le conviene.
   */
  candidatas: Declaracion[];
  /** true si el DT ya habló en esta jornada. */
  yaDeclaro: boolean;
  /** Explicación de por qué no hay conferencia (solo si `abierta` es false). */
  motivoCierre: string;
}

/** Clave de la última jornada en la que el DT habló (una declaración por fecha). */
const F_ULTIMA_DECLARACION = 'ultimaDeclaracionPrensa';

/** Últimas N fechas del torneo en las que la zona de descenso ya es tema. */
const RECTA_FINAL = 8;
/** Derrotas al hilo que convierten el mal momento en crisis pública. */
const DERROTAS_CRISIS = 3;
/** Victorias al hilo que ponen al DT en todos los programas. */
const VICTORIAS_RACHA = 3;

function claveJornada(save: SaveGame): string {
  return `${save.temporadaActual}-${save.jornadaActual}`;
}

/** true si el DT todavía no habló en esta jornada. */
export function puedeDeclarar(save: SaveGame): boolean {
  return String(save.flags[F_ULTIMA_DECLARACION] ?? '') !== claveJornada(save);
}

/** Nombre corto de un equipo, con fallbacks. */
function nombreDe(save: SaveGame, equipoId: string): string {
  return save.equipos[equipoId]?.nombreCorto ?? save.equipos[equipoId]?.nombre ?? equipoId;
}

/** Último partido jugado por el club del jugador (el de mayor fecha). */
export function ultimoPartidoQuilmes(save: SaveGame): Partido | null {
  const clubId = save.clubJugador;
  return (
    Object.values(save.partidos)
      .filter((p) => p.jugado && (p.localId === clubId || p.visitanteId === clubId))
      .sort((a, b) => b.fecha - a.fecha)[0] ?? null
  );
}

/** Próximo rival del club del jugador (el partido sin jugar más cercano). */
export function proximoRivalId(save: SaveGame): string | null {
  const clubId = save.clubJugador;
  const p = Object.values(save.partidos)
    .filter(
      (m) => !m.jugado && m.fecha > save.jornadaActual &&
        (m.localId === clubId || m.visitanteId === clubId),
    )
    .sort((a, b) => a.fecha - b.fecha)[0];
  if (!p) return null;
  return p.localId === clubId ? p.visitanteId : p.localId;
}

/** Rival, goles a favor y en contra de un partido, desde la vista de Quilmes. */
function ladoQuilmes(save: SaveGame, p: Partido) {
  const esLocal = p.localId === save.clubJugador;
  return {
    rivalId: esLocal ? p.visitanteId : p.localId,
    gf: esLocal ? p.golesLocal : p.golesVisitante,
    gc: esLocal ? p.golesVisitante : p.golesLocal,
  };
}

/** Racha en curso del club del jugador (victorias o derrotas al hilo). */
function rachaActual(save: SaveGame): { tipo: 'V' | 'E' | 'D'; largo: number } {
  const clubId = save.clubJugador;
  const jugados = Object.values(save.partidos)
    .filter((p) => p.jugado && (p.localId === clubId || p.visitanteId === clubId))
    .sort((a, b) => a.fecha - b.fecha);
  if (jugados.length === 0) return { tipo: 'E', largo: 0 };

  const resultado = (p: Partido): 'V' | 'E' | 'D' => {
    const { gf, gc } = ladoQuilmes(save, p);
    return gf > gc ? 'V' : gf < gc ? 'D' : 'E';
  };
  const ultimo = resultado(jugados[jugados.length - 1]);
  let largo = 0;
  for (let i = jugados.length - 1; i >= 0; i--) {
    if (resultado(jugados[i]) === ultimo) largo++;
    else break;
  }
  return { tipo: ultimo, largo };
}

/**
 * Posición del club del jugador en su zona y si está en puestos de descenso.
 * Devuelve null si todavía no hay tabla (pre-temporada) o el club no compite.
 * Usa un rng de seed fija: la tabla es una consulta, no puede consumir azar
 * de la partida ni cambiar entre dos renders de la misma pantalla.
 */
function situacionEnTabla(
  save: SaveGame,
): { enDescenso: boolean; jornadasTotales: number; punteroId: string | null } | null {
  const comp = save.competiciones[save.equipos[save.clubJugador]?.categoriaActual ?? ''];
  if (!comp) return null;
  const partidosLiga = Object.values(save.partidos).filter(
    (p) => p.competicionId === comp.id && p.fecha < 999,
  );
  if (!partidosLiga.some((p) => p.jugado)) return null;

  const tabla = calcularTabla(comp, partidosLiga.filter((p) => p.jugado), crearRng('prensa:tabla'));
  const fila = tabla.find((f) => f.equipoId === save.clubJugador);
  if (!fila) return null;

  const grupo = tabla.filter((f) => f.zona === fila.zona);
  const nDescienden = comp.reglas.descensos.reduce((s, r) => s + r.cantidad, 0);
  const pos = grupo.findIndex((f) => f.equipoId === save.clubJugador);

  return {
    enDescenso: nDescienden > 0 && pos >= grupo.length - nDescienden,
    jornadasTotales: Math.max(...partidosLiga.map((p) => p.fecha), 0),
    punteroId: grupo[0]?.equipoId ?? null,
  };
}

// ── Catálogo de declaraciones ────────────────────────────────────────────────
// Cada una se construye solo cuando su motivo está activo: no hay declaraciones
// "de base" disponibles siempre.

function declElogiarOrganizacion(): Declaracion {
  return {
    id: 'elogiar-organizacion',
    etiqueta: 'Elogiar la organización del torneo',
    detalle:
      '«Hay que reconocer el laburo de la dirigencia del fútbol argentino. El torneo está mejor ' +
      'organizado que nunca y los clubes tenemos que estar agradecidos.»',
    objetivo: 'apoyo',
    deltaAfa: 7,
    deltaMoral: -3,
    deltaHinchada: -8,
    riesgo: 'En Viamonte lo van a leer bien. En el vestuario y en la tribuna, como obsecuencia.',
  };
}

function declReclamarCalendario(): Declaracion {
  return {
    id: 'reclamar-calendario',
    etiqueta: 'Reclamar por el calendario',
    detalle:
      '«Jugamos cada tres días, viajamos como podemos y los horarios los deciden otros. Así es ' +
      'imposible. Que alguien se acuerde de que del otro lado hay futbolistas.»',
    objetivo: 'calendario',
    deltaAfa: -7,
    deltaMoral: 4,
    deltaHinchada: 3,
    riesgo: 'Reclamo legítimo, pero en la Casa Madre nadie festeja que le marquen la cancha.',
  };
}

function declArbitrajeGeneral(): Declaracion {
  return {
    id: 'arbitraje-general',
    etiqueta: 'Poner en duda el arbitraje en general',
    detalle:
      '«No hablo de un partido puntual: hablo de que hay fallos que siempre caen para el mismo ' +
      'lado, y nunca es para el nuestro. Que alguien me explique por qué.»',
    objetivo: 'arbitraje',
    deltaAfa: -10,
    deltaMoral: 4,
    deltaHinchada: 9,
    riesgo: 'El plantel y la tribuna se sienten respaldados. Los árbitros leen los diarios.',
  };
}

function declBancarPlantel(): Declaracion {
  return {
    id: 'bancar-plantel',
    etiqueta: 'Bancar al plantel en público',
    detalle:
      '«De acá no se salva nadie solo y estos jugadores dejan todo. El que quiera criticar, que ' +
      'me critique a mí, que para eso estoy sentado en esta silla.»',
    objetivo: 'plantel',
    deltaAfa: 0,
    deltaMoral: 7,
    deltaHinchada: -6,
    riesgo:
      'El vestuario te lo devuelve entero. En la tribuna, en cambio, no quieren escuchar que ' +
      'estos jugadores dejan todo.',
  };
}

function declElogiarPlantel(): Declaracion {
  return {
    id: 'elogiar-plantel',
    etiqueta: 'Poner el foco en los jugadores',
    detalle:
      '«El mérito es de ellos. Yo escribo once nombres en una pizarra; después corren, meten y ' +
      'ganan ellos. A mí no me toca ni un pedacito de esto.»',
    objetivo: 'plantel',
    deltaAfa: -3,
    deltaMoral: 5,
    deltaHinchada: 2,
    riesgo:
      'Barato y efectivo cuando las cosas salen bien. En Viamonte lo leen como que este DT no ' +
      'le agradece a nadie de arriba.',
  };
}

function declAutocriticaDura(): Declaracion {
  return {
    id: 'autocritica-dura',
    etiqueta: 'Hacer autocrítica y marcar que faltó actitud',
    detalle:
      '«No voy a salir a decir que fue mala suerte. Faltó actitud, faltó huevo y eso no se ' +
      'entrena: se trae de casa. La gente paga la entrada y merece otra cosa.»',
    objetivo: 'tribuna',
    deltaAfa: 3,
    deltaMoral: -9,
    deltaHinchada: 9,
    riesgo:
      'La tribuna te va a aplaudir por decir lo que piensa. Adentro del vestuario esa frase ' +
      'no se olvida.',
  };
}

function declPedirRefuerzos(): Declaracion {
  return {
    id: 'pedir-refuerzos',
    etiqueta: 'Pedir refuerzos por los medios',
    detalle:
      '«Yo con este plantel voy a la guerra, pero si me preguntan si alcanza, contesto la ' +
      'verdad: hacen falta dos o tres jugadores más para pelear en serio.»',
    objetivo: 'tribuna',
    deltaAfa: 0,
    deltaMoral: -5,
    deltaHinchada: 6,
    riesgo:
      'La gente quiere escuchar exactamente eso. Los que ya están en el plantel también lo ' +
      'escuchan, y entienden lo que significa.',
  };
}

function declResponderALaTribuna(): Declaracion {
  return {
    id: 'responder-a-la-tribuna',
    etiqueta: 'Pedirle a la tribuna que acompañe en vez de silbar',
    detalle:
      '«Los silbidos no meten un gol. A estos pibes hay que empujarlos, no marcarlos. Si vamos ' +
      'a jugar de local con la cancha en contra, mejor jugamos todos de visitante.»',
    objetivo: 'tribuna',
    deltaAfa: 2,
    deltaMoral: 7,
    deltaHinchada: -11,
    riesgo:
      'El plantel te va a amar por ponerte adelante. La tribuna no perdona que le pasen ' +
      'factura desde un micrófono.',
  };
}

function declPedirSinDescensos(): Declaracion {
  return {
    id: 'pedir-sin-descensos',
    etiqueta: 'Pedir públicamente que no haya descensos',
    detalle:
      '«En un país así, con los clubes fundidos, ¿de verdad vamos a mandar gente a la B? ' +
      'Que la AFA se ponga los pantalones y suspenda los descensos de una vez.»',
    objetivo: 'descensos',
    deltaAfa: -9,
    deltaMoral: 2,
    deltaHinchada: -6,
    riesgo:
      'Suena a que ya te ves abajo: la tribuna lo escucha como una rendición y en Viamonte no ' +
      'les gusta que les digan qué hacer.',
  };
}

function declPedirAudiencia(): Declaracion {
  return {
    id: 'pedir-audiencia',
    etiqueta: 'Bajar el tono y pedir una reunión en Viamonte',
    detalle:
      '«Prefiero no polemizar más. Le pedí una reunión al presidente de la AFA porque los ' +
      'problemas se arreglan hablando, no por los medios. Quilmes quiere estar bien con todos.»',
    objetivo: 'reconciliacion',
    deltaAfa: 12,
    deltaMoral: -4,
    deltaHinchada: -9,
    riesgo:
      'La forma más rápida de recomponer con la AFA. El vestuario y la tribuna lo van a leer ' +
      'como un paso atrás.',
  };
}

function declRespaldarGestion(): Declaracion {
  return {
    id: 'respaldar-gestion',
    etiqueta: 'Respaldar públicamente a la Casa Madre',
    detalle:
      '«Quilmes acompaña la gestión, como acompañó siempre. Cuando al fútbol argentino le va ' +
      'bien, nos va bien a todos. Y a nosotros nos tratan como corresponde.»',
    objetivo: 'apoyo',
    deltaAfa: 10,
    deltaMoral: -5,
    deltaHinchada: -12,
    riesgo: 'Te consolida como amigo de la casa. La hinchada te lo va a cantar en la tribuna.',
  };
}

function declPromesaHinchada(): Declaracion {
  return {
    id: 'promesa-hinchada',
    etiqueta: 'Prometerle a la gente un equipo que compita',
    detalle:
      '«No prometo campeonatos porque los campeonatos no se prometen. Prometo un equipo que ' +
      'corra los noventa minutos y que la gente se vaya del Centenario con la cara en alto.»',
    objetivo: 'tribuna',
    deltaAfa: 0,
    deltaMoral: -2,
    deltaHinchada: 7,
    riesgo:
      'La tribuna toma nota y te lo va a cobrar. El plantel también toma nota: prometiste ' +
      'con el cuero de ellos.',
  };
}

/** Delta de relación por apuntar contra un club, según qué tan de la casa sea. */
function castigoPorClub(equipoId: string): number {
  const circulo = circuloDe(equipoId);
  if (circulo === 'circulo') return -16;
  if (circulo === 'periferia') return -8;
  return -1; // Un club sin padrinos: a Viamonte le da lo mismo.
}

function declContraClub(save: SaveGame, equipoId: string, cuando: string): Declaracion {
  const nombre = nombreDe(save, equipoId);
  return {
    id: `club:${equipoId}`,
    etiqueta: `Apuntar contra ${nombre}`,
    detalle:
      `«Todos sabemos cómo se arman algunas campañas en este fútbol. No quiero dar nombres, ` +
      `pero fíjense los partidos de ${nombre} y saquen sus conclusiones. A nosotros nadie nos ` +
      `regaló nunca nada.»`,
    objetivo: 'club',
    clubObjetivoId: equipoId,
    deltaAfa: castigoPorClub(equipoId),
    deltaMoral: 5,
    deltaHinchada: 7,
    riesgo:
      `El plantel se envalentona (${cuando}) y en la tribuna te aplauden de pie. ` +
      `Si el club tiene padrinos, te van a llegar.`,
  };
}

// ── Estado de la sala ────────────────────────────────────────────────────────

/**
 * Cuántas preguntas entran en una conferencia: el periodismo no te ofrece el
 * menú completo. De todas las declaraciones que los motivos de hoy habilitan,
 * solo llegan a la sala unas pocas.
 */
const MAX_DECLARACIONES = 3;

/**
 * Recorta el temario del día por sorteo. La tirada está seedeada con la partida
 * y la fecha: la pantalla es determinística (dos renders de la misma jornada
 * muestran lo mismo) pero el DT no puede contar con tener siempre a mano la
 * declaración cómoda. Se conserva el orden del catálogo para que la lista no
 * salte de lugar.
 */
function recortarTemario(declaraciones: Declaracion[], save: SaveGame): Declaracion[] {
  if (declaraciones.length <= 2) return declaraciones;
  const rng = crearRng(`${save.seed}:prensa:${save.temporadaActual}:${save.jornadaActual}`);
  const pool = declaraciones.map((d, i) => ({ d, i }));
  const elegidas: { d: Declaracion; i: number }[] = [];
  while (elegidas.length < MAX_DECLARACIONES && pool.length > 0) {
    elegidas.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  }
  return elegidas.sort((a, b) => a.i - b.i).map((x) => x.d);
}

/**
 * Qué pasa hoy en la sala de prensa: si hay conferencia, por qué, y qué puede
 * decir el DT. Determinística — la misma partida en la misma jornada siempre
 * devuelve lo mismo (es una pantalla, no un sorteo en vivo), aunque el temario
 * salga de una tirada seedeada por fecha.
 *
 * La sala se abre en dos situaciones: el arranque de temporada (conferencia de
 * presentación) o una fecha en la que Quilmes jugó Y pasó algo que justifique
 * los micrófonos. En una fecha libre, o después de un empate anodino a mitad de
 * tabla, no hay conferencia.
 */
export function estadoPrensa(save: SaveGame): EstadoPrensa {
  const yaDeclaro = !puedeDeclarar(save);
  const motivos: MotivoActivo[] = [];
  const declaraciones: Declaracion[] = [];
  const agregar = (d: Declaracion) => {
    if (!declaraciones.some((x) => x.id === d.id)) declaraciones.push(d);
  };

  // ── Arranque de temporada: la conferencia de presentación ──────────────────
  if (save.jornadaActual === 0) {
    motivos.push({
      id: 'inicio-temporada',
      titular:
        `Arranca la temporada ${save.temporadaActual} y el periodismo te espera en la ` +
        `presentación del plantel.`,
    });
    agregar(declPromesaHinchada());
    agregar(declElogiarOrganizacion());
    agregar(declPedirRefuerzos());
    return {
      abierta: true,
      motivos,
      declaraciones: recortarTemario(declaraciones, save),
      candidatas: declaraciones,
      yaDeclaro,
      motivoCierre: '',
    };
  }

  // ── El resto del año: solo se habla después de jugar ───────────────────────
  const ultimo = ultimoPartidoQuilmes(save);
  const jugoEstaFecha = ultimo !== null && ultimo.fecha === save.jornadaActual;
  if (!jugoEstaFecha) {
    return {
      abierta: false,
      motivos: [],
      declaraciones: [],
      candidatas: [],
      yaDeclaro,
      motivoCierre:
        'Fecha libre para Quilmes: no hubo partido y no hay conferencia. Los micrófonos ' +
        'vuelven cuando el equipo juegue.',
    };
  }

  const { rivalId, gf, gc } = ladoQuilmes(save, ultimo);
  const rivalNombre = nombreDe(save, rivalId);
  const perdio = gf < gc;

  // Cayó con un club que la Casa Madre cuida: el tema se instala solo.
  if (perdio && circuloDe(rivalId) !== null) {
    motivos.push({
      id: 'cayo-con-protegido',
      titular:
        `Quilmes perdió con ${rivalNombre} y en el barrio no se habla de otra cosa que de ` +
        `cómo se le arman las campañas a ese club.`,
    });
    agregar(declContraClub(save, rivalId, 'lo acaban de sufrir'));
    agregar(declArbitrajeGeneral());
  }

  // Goleada en contra: hay que dar la cara. Por el plantel o contra el plantel.
  if (gc - gf >= 3) {
    motivos.push({
      id: 'goleada-en-contra',
      titular: `La goleada ante ${rivalNombre} dejó al vestuario golpeado y a la prensa afilada.`,
    });
    agregar(declBancarPlantel());
    agregar(declAutocriticaDura());
    agregar(declReclamarCalendario());
  }

  const racha = rachaActual(save);

  // Crisis de resultados: la conferencia va a estar caliente.
  if (racha.tipo === 'D' && racha.largo >= DERROTAS_CRISIS) {
    motivos.push({
      id: 'crisis',
      titular:
        `${racha.largo} derrotas al hilo. La sala está llena y la primera pregunta va a doler.`,
    });
    agregar(declArbitrajeGeneral());
    agregar(declReclamarCalendario());
    agregar(declBancarPlantel());
    agregar(declAutocriticaDura());
    agregar(declPedirRefuerzos());
  }

  // Racha ganadora: todos quieren escucharte.
  if (racha.tipo === 'V' && racha.largo >= VICTORIAS_RACHA) {
    motivos.push({
      id: 'racha-ganadora',
      titular: `${racha.largo} victorias seguidas: no hay programa que no te quiera al aire.`,
    });
    agregar(declElogiarPlantel());
    agregar(declElogiarOrganizacion());
    agregar(declPromesaHinchada());
  }

  // Zona de descenso en la recta final: el tema es uno solo.
  const tabla = situacionEnTabla(save);
  if (
    tabla &&
    tabla.enDescenso &&
    tabla.jornadasTotales > 0 &&
    save.jornadaActual >= tabla.jornadasTotales - RECTA_FINAL
  ) {
    motivos.push({
      id: 'zona-roja',
      titular:
        `Quilmes está en zona de descenso a ${Math.max(0, tabla.jornadasTotales - save.jornadaActual)} ` +
        `fechas del final. Te lo van a preguntar de todas las formas posibles.`,
    });
    agregar(declPedirSinDescensos());
    agregar(declArbitrajeGeneral());
    agregar(declAutocriticaDura());
  }

  // Previa caliente: el próximo rival es un club protegido o el puntero.
  const proximo = proximoRivalId(save);
  if (proximo) {
    const esProtegido = circuloDe(proximo) !== null;
    const esPuntero = tabla?.punteroId === proximo;
    if (esProtegido || esPuntero) {
      motivos.push({
        id: 'previa-caliente',
        titular: esProtegido
          ? `La próxima fecha es contra ${nombreDe(save, proximo)}, uno de los clubes de la casa.`
          : `La próxima fecha es contra ${nombreDe(save, proximo)}, que hoy lidera la zona.`,
      });
      agregar(declContraClub(save, proximo, 'lo enfrentan la próxima fecha'));
    }
  }

  // Nada de lo que pasó da para convocar a los micrófonos.
  if (motivos.length === 0) {
    return {
      abierta: false,
      motivos: [],
      declaraciones: [],
      candidatas: [],
      yaDeclaro,
      motivoCierre:
        'Semana tranquila: nada de lo que pasó da para una conferencia. Los micrófonos se ' +
        'prenden cuando el partido, la racha o la tabla ponen el tema sobre la mesa.',
    };
  }

  // El estado del vínculo con Viamonte NO convoca a conferencia por sí solo
  // (nadie llama a la prensa porque se lleva bien con la AFA): solo agrega su
  // tema cuando la sala ya está abierta por otra cosa. Sin esto, un vínculo
  // extremo dejaba la sala abierta las 34 fechas y el sistema perdía sentido.
  const relacion = relacionAfa(save);
  if (relacion <= 30) {
    motivos.push({
      id: 'vinculo-roto',
      titular:
        'Y de paso: en Viamonte no te devuelven los llamados, y el periodismo ya lo sabe.',
    });
    agregar(declPedirAudiencia());
  } else if (relacion >= 70) {
    motivos.push({
      id: 'vinculo-fuerte',
      titular:
        'Y de paso: se comenta que a Quilmes lo tratan como amigo de la casa. Alguno te lo va a preguntar.',
    });
    agregar(declRespaldarGestion());
  }

  // El humor de la tribuna, igual que el vínculo con la AFA: no convoca solo,
  // pero cuando la sala ya está abierta siempre hay alguien que pregunta por la
  // gente. Es la tercera punta del triángulo y tiene sus propias respuestas.
  const tribuna = relacionHinchada(save);
  if (tribuna <= 30) {
    motivos.push({
      id: 'tribuna-caliente',
      titular:
        'Y hay más: la gente está caliente con el equipo y te van a preguntar por los silbidos ' +
        'del domingo.',
    });
    agregar(declResponderALaTribuna());
    agregar(declPromesaHinchada());
  } else if (tribuna >= 70) {
    motivos.push({
      id: 'gente-de-fiesta',
      titular: 'Y hay más: la gente está de fiesta con este equipo y quieren escucharte hablar de ellos.',
    });
    agregar(declPromesaHinchada());
    agregar(declElogiarPlantel());
  }

  return {
    abierta: true,
    motivos,
    declaraciones: recortarTemario(declaraciones, save),
    candidatas: declaraciones,
    yaDeclaro,
    motivoCierre: '',
  };
}

/**
 * Declaraciones habilitadas hoy. Atajo sobre `estadoPrensa` para el resolver y
 * los tests: si la sala está cerrada, devuelve lista vacía.
 */
export function declaracionesDisponibles(save: SaveGame): Declaracion[] {
  return estadoPrensa(save).declaraciones;
}

/** Eco de prensa de una declaración ya hecha. */
function ecoPrensa(d: Declaracion): { titulo: string; cuerpo: string } {
  const frase = d.detalle.replace(/^«|»$/g, '');
  switch (d.objetivo) {
    case 'apoyo':
      return {
        titulo: 'El DT de Quilmes respaldó a la dirigencia',
        cuerpo:
          `«${frase}» Las declaraciones del DT cervecero se replicaron en todos los portales. ` +
          'En la sede de Viamonte cayeron muy bien; en el paravalanchas del Centenario, bastante ' +
          'menos: hubo silbidos cuando el micrófono lo agarró un hincha.',
      };
    case 'calendario':
      return {
        titulo: 'Quilmes se quejó por el calendario',
        cuerpo:
          `«${frase}» El reclamo lo levantaron varios clubes del interior y un par de programas ` +
          'de radio. En la AFA, en cambio, no dijeron una palabra. Que es, exactamente, la forma ' +
          'que tienen de decir algo.',
      };
    case 'arbitraje':
      return {
        titulo: 'Fuerte cruce del DT con el arbitraje',
        cuerpo:
          `«${frase}» La frase abrió todos los programas de la noche. El plantel salió a bancarlo ` +
          'en redes y la hinchada lo aplaudió en la práctica. En la Asociación tomaron nota. ' +
          'Literalmente: tomaron nota.',
      };
    case 'club':
      return {
        titulo: 'Palos del DT de Quilmes a un rival',
        cuerpo:
          `«${frase}» El club aludido salió a responder con un comunicado de tres carillas ` +
          'hablando de "respeto institucional". En el vestuario cervecero, el discurso cayó ' +
          'bárbaro: al DT que banca a los suyos se lo sigue a cualquier lado.',
      };
    case 'descensos':
      return {
        titulo: 'Quilmes pidió que se suspendan los descensos',
        cuerpo:
          `«${frase}» El pedido generó ruido. Los que pelean arriba salieron a cruzarlo; los que ` +
          'pelean abajo, a agradecerle en voz baja. En Viamonte dijeron que "no está en agenda", ' +
          'que es lo que se dice justo antes de que esté en agenda.',
      };
    case 'reconciliacion':
      return {
        titulo: 'El DT bajó el tono con la AFA',
        cuerpo:
          `«${frase}» El giro sorprendió a todos. En la sede lo tomaron como un gesto y ya hablan ` +
          'de una reunión. En el vestuario, algunos preguntaron por lo bajo si ahora hay que ' +
          'pedir permiso para todo.',
      };
    case 'plantel':
      return {
        titulo: 'El DT se paró delante de sus jugadores',
        cuerpo:
          `«${frase}» No hubo titular escandaloso ni cruce con nadie de arriba, así que los ` +
          'portales lo pasaron rápido. Adentro del vestuario, en cambio, la frase circuló todo ' +
          'el día por los teléfonos. Esas cosas se pagan en la cancha.',
      };
    case 'tribuna':
      return {
        titulo: 'El DT le habló a la gente',
        cuerpo:
          `«${frase}» La frase se escuchó fuerte en el barrio: la levantaron las peñas, las ` +
          'radios de la zona y hasta el bombo de la platea. En el vestuario la escucharon ' +
          'igual de fuerte, que es justamente el problema.',
      };
  }
}

// ── Repercusión: entre lo que el DT dice y lo que se publica hay un editor ────

/** Probabilidad de que los medios recorten la frase y le den vuelta el sentido. */
const PROB_TITULAR_TORCIDO = 0.28;

/** Piso y techo del ruido con que se publica una declaración (60 % a 140 %). */
const REPERCUSION_MIN = 0.6;
const REPERCUSION_RANGO = 0.8;

/** Lo que una declaración termina moviendo de verdad, ya pasada por los medios. */
export interface Repercusion {
  deltaAfa: number;
  deltaMoral: number;
  deltaHinchada: number;
  /** true si el titular salió torcido: lo que iba a sumar casi no suma y lo que restaba, resta más. */
  torcida: boolean;
}

/**
 * Cómo se publica realmente lo que el DT dijo. Los deltas del catálogo son la
 * INTENCIÓN; entre el micrófono y el portal hay un cronista con un título ya
 * escrito. Cada eje se multiplica por un ruido de 0,6 a 1,4 y, de vez en cuando,
 * la frase sale editada: lo que sumaba se diluye y lo que restaba pega el doble.
 *
 * Seedeada por partida + fecha + declaración: el resultado es reproducible (no
 * se puede volver a apretar el botón para sacar otra tirada), pero el DT nunca
 * sabe de antemano cuánto va a mover.
 */
export function repercusionDe(save: SaveGame, d: Declaracion): Repercusion {
  const rng = crearRng(
    `${save.seed}:prensa-eco:${save.temporadaActual}:${save.jornadaActual}:${d.id}`,
  );
  const torcida = rng.chance(PROB_TITULAR_TORCIDO);
  const conRuido = (base: number): number => {
    if (base === 0) return 0;
    const ruido = base * (REPERCUSION_MIN + rng.next() * REPERCUSION_RANGO);
    const publicado = torcida ? (ruido > 0 ? ruido * 0.2 : ruido * 1.5) : ruido;
    // Nunca se pierde del todo el signo: una intención de ±1 sigue moviendo ±1.
    const redondeado = Math.round(publicado);
    return redondeado === 0 ? Math.sign(publicado) : redondeado;
  };

  const deltaAfa = conRuido(d.deltaAfa);
  const deltaMoral = conRuido(d.deltaMoral);
  const deltaHinchada = conRuido(d.deltaHinchada);

  // Con el titular torcido, hasta los que no estaban en la frase se dan por
  // aludidos: el eje que iba a quedar neutral se lleva su coletazo.
  return {
    deltaAfa: torcida && deltaAfa === 0 ? -rng.int(2, 5) : deltaAfa,
    deltaMoral,
    deltaHinchada: torcida && deltaHinchada === 0 ? -rng.int(2, 5) : deltaHinchada,
    torcida,
  };
}

/** Nota de la prensa cuando el titular salió editado. */
function ecoTitularTorcido(d: Declaracion): { titulo: string; cuerpo: string } {
  return {
    titulo: 'La frase salió recortada en todos lados',
    cuerpo:
      `De todo lo que el DT dijo en la sala, los portales levantaron seis palabras y las ` +
      `pusieron en un título que no dice lo mismo. «${d.etiqueta}» se leyó como cualquier otra ` +
      `cosa: en las redes ya está el recorte, en el vestuario ya lo vieron y en Viamonte también. ` +
      `Aclarar sería peor.`,
  };
}

/**
 * Respuesta de Tapia cuando una declaración le llega a Viamonte. Mira el delta
 * PUBLICADO (no el de intención): si la frase pasó sin ruido, el teléfono de
 * Viamonte no suena.
 */
function respuestaTapia(
  d: Declaracion,
  save: SaveGame,
  deltaAfaReal: number,
): { titulo: string; cuerpo: string } | null {
  if (d.objetivo === 'club' && d.clubObjetivoId) {
    const circulo = circuloDe(d.clubObjetivoId);
    if (!circulo) return null;
    const nombre = nombreDe(save, d.clubObjetivoId);
    return {
      titulo: 'Un llamado que no esperaba',
      cuerpo:
        `DT, ¿cómo anda? Le escribo por una pavada, no se preocupe. Me pasaron un recorte de lo ` +
        `que dijo de ${nombre}.\n\n` +
        `Mire, yo entiendo la calentura del momento, de verdad. Pero ${nombre} es un club que hace ` +
        `las cosas bien, que acompaña, que nunca le trajo un problema a nadie. Y a los que ` +
        `acompañan, uno los cuida. Es lo mínimo.\n\n` +
        `Le pido una sola cosa: la próxima vez, antes de hablar de un colega, levante el teléfono ` +
        `y llámeme. Nos ahorramos los dos un montón de tiempo. Y usted se ahorra otras cosas.\n\n` +
        `Un abrazo, y suerte el domingo. La va a necesitar.`,
    };
  }
  if (deltaAfaReal <= -9) {
    return {
      titulo: 'Vi lo que dijo',
      cuerpo:
        'DT: vi lo que dijo. No le voy a contestar por los medios porque yo no trabajo así.\n\n' +
        'Solo le dejo una reflexión de alguien que hace años está en esto: en el fútbol argentino ' +
        'los micrófonos son gratis, pero después todo se paga. Y no lo digo por mí, que soy un ' +
        'tipo tranquilo. Lo digo porque hay mucha gente que escucha.\n\n' +
        'Cuando quiera charlar, la puerta de Viamonte está abierta. Por ahora.',
    };
  }
  if (deltaAfaReal >= 10) {
    return {
      titulo: 'Gracias, DT',
      cuerpo:
        'DT: leí sus declaraciones y se las agradezco de corazón. Eso es entender de qué se trata ' +
        'esto.\n\nQuilmes es un club serio y usted lo está manejando como se debe. Quédese ' +
        'tranquilo que en esta casa no nos olvidamos de los que están. Nunca.\n\nUn abrazo grande.',
    };
  }
  return null;
}

/**
 * Aplica una declaración de la sala de prensa: mueve las tres puntas del
 * triángulo (Viamonte, vestuario y tribuna) según la REPERCUSIÓN publicada —no
 * según la intención—, deja el eco en la prensa y, si el tema le pega a
 * Viamonte, la respuesta del Chiqui. Idempotente por jornada: si el DT ya habló
 * esta fecha, si la sala está cerrada o si el id no está en el temario de hoy,
 * devuelve el save sin cambios.
 */
export function aplicarDeclaracion(save: SaveGame, declaracionId: string): SaveGame {
  if (!puedeDeclarar(save)) return save;
  const estado = estadoPrensa(save);
  if (!estado.abierta) return save;
  const d = estado.declaraciones.find((x) => x.id === declaracionId);
  if (!d) return save;

  const publicado = repercusionDe(save, d);

  let nuevo: SaveGame = {
    ...save,
    flags: { ...save.flags, [F_ULTIMA_DECLARACION]: claveJornada(save) },
  };

  if (publicado.deltaAfa !== 0) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modRelacionAfa', delta: publicado.deltaAfa });
  }
  if (publicado.deltaMoral !== 0) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: publicado.deltaMoral });
  }
  if (publicado.deltaHinchada !== 0) {
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'modRelacionHinchada',
      delta: publicado.deltaHinchada,
    });
  }

  const eco = publicado.torcida ? ecoTitularTorcido(d) : ecoPrensa(d);
  nuevo = aplicarEfecto(nuevo, {
    tipo: 'mostrarMensaje',
    remitente: 'Prensa',
    titulo: eco.titulo,
    cuerpo: eco.cuerpo,
  });

  const tapia = respuestaTapia(d, nuevo, publicado.deltaAfa);
  if (tapia) {
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: CHIQUI,
      titulo: tapia.titulo,
      cuerpo: tapia.cuerpo,
    });
  }

  return nuevo;
}
