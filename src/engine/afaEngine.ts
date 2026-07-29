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
// Nada de esto toca el motor de partido: solo escribe flags. El sesgo arbitral
// sale del mismo umbral de siempre — criticar al árbitro empeora la relación y
// la relación mala empeora los fallos. El círculo se cierra solo.

import type { MensajeInbox, Partido, SaveGame, ValorFlag } from '../domain/types';
import { aplicarEfecto, relacionAfa } from './eventEngine';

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

// ── 3. Sala de prensa: hablar de más tiene precio ────────────────────────────

export type ObjetivoDeclaracion =
  | 'apoyo'
  | 'calendario'
  | 'arbitraje'
  | 'club'
  | 'descensos'
  | 'reconciliacion';

export interface Declaracion {
  id: string;
  /** Texto del botón. */
  etiqueta: string;
  /** Lo que el DT va a decir textualmente ante los micrófonos. */
  detalle: string;
  objetivo: ObjetivoDeclaracion;
  /** Delta sobre la relación con la AFA (se aplica con clamp 0-100). */
  deltaAfa: number;
  /** Delta de moral a todo el plantel. */
  deltaMoral: number;
  /** Club apuntado, si la declaración va contra alguien. */
  clubObjetivoId?: string;
  /** Aviso al jugador — lo que se ve en la pantalla antes de decidir. */
  riesgo: string;
}

/** Clave de la última jornada en la que el DT habló (una declaración por fecha). */
const F_ULTIMA_DECLARACION = 'ultimaDeclaracionPrensa';

function claveJornada(save: SaveGame): string {
  return `${save.temporadaActual}-${save.jornadaActual}`;
}

/** true si el DT todavía no habló en esta jornada. */
export function puedeDeclarar(save: SaveGame): boolean {
  return String(save.flags[F_ULTIMA_DECLARACION] ?? '') !== claveJornada(save);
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

/** Delta de relación por apuntar contra un club, según qué tan de la casa sea. */
function castigoPorClub(equipoId: string): number {
  const circulo = circuloDe(equipoId);
  if (circulo === 'circulo') return -16;
  if (circulo === 'periferia') return -8;
  return -1; // Un club sin padrinos: a Viamonte le da lo mismo.
}

function declaracionContraClub(save: SaveGame, equipoId: string, cuando: string): Declaracion {
  const nombre = save.equipos[equipoId]?.nombreCorto ?? save.equipos[equipoId]?.nombre ?? equipoId;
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
    riesgo: `El plantel se envalentona (${cuando}). Si el club tiene padrinos, te van a llegar.`,
  };
}

/**
 * Declaraciones disponibles esta jornada. La lista es contextual: depende del
 * último partido, del próximo rival, de la tabla y de cómo esté hoy el vínculo
 * con Viamonte. Determinística: la misma partida en la misma jornada siempre
 * ofrece lo mismo (es una pantalla, no un sorteo).
 */
export function declaracionesDisponibles(save: SaveGame): Declaracion[] {
  const lista: Declaracion[] = [];
  const relacion = relacionAfa(save);

  // ── Siempre disponibles ────────────────────────────────────────────────────
  lista.push({
    id: 'elogiar-organizacion',
    etiqueta: 'Elogiar la organización del torneo',
    detalle:
      '«Hay que reconocer el laburo de la dirigencia del fútbol argentino. El torneo está mejor ' +
      'organizado que nunca y los clubes tenemos que estar agradecidos.»',
    objetivo: 'apoyo',
    deltaAfa: 7,
    deltaMoral: -3,
    riesgo: 'En Viamonte lo van a leer bien. En el vestuario y en la tribuna, como obsecuencia.',
  });

  lista.push({
    id: 'reclamar-calendario',
    etiqueta: 'Reclamar por el calendario',
    detalle:
      '«Jugamos cada tres días, viajamos como podemos y los horarios los deciden otros. Así es ' +
      'imposible. Que alguien se acuerde de que del otro lado hay futbolistas.»',
    objetivo: 'calendario',
    deltaAfa: -7,
    deltaMoral: 3,
    riesgo: 'Reclamo legítimo, pero en la Casa Madre nadie festeja que le marquen la cancha.',
  });

  lista.push({
    id: 'arbitraje-general',
    etiqueta: 'Poner en duda el arbitraje en general',
    detalle:
      '«No hablo de un partido puntual: hablo de que hay fallos que siempre caen para el mismo ' +
      'lado, y nunca es para el nuestro. Que alguien me explique por qué.»',
    objetivo: 'arbitraje',
    deltaAfa: -10,
    deltaMoral: 4,
    riesgo: 'El plantel se siente respaldado. Los árbitros leen los diarios.',
  });

  // ── Contexto: el último partido ────────────────────────────────────────────
  const ultimo = ultimoPartidoQuilmes(save);
  if (ultimo) {
    const esLocal = ultimo.localId === save.clubJugador;
    const gf = esLocal ? ultimo.golesLocal : ultimo.golesVisitante;
    const gc = esLocal ? ultimo.golesVisitante : ultimo.golesLocal;
    const rivalId = esLocal ? ultimo.visitanteId : ultimo.localId;
    const rivalNombre =
      save.equipos[rivalId]?.nombreCorto ?? save.equipos[rivalId]?.nombre ?? 'el rival';

    if (gf <= gc) {
      lista.push({
        id: 'arbitraje-ultimo',
        etiqueta: `Denunciar el arbitraje ante ${rivalNombre}`,
        detalle:
          `«Vean el video del partido con ${rivalNombre} y después me cuentan. No fue un error: ` +
          `fue una decisión. Y las decisiones se toman en algún lado, no en la cancha.»`,
        objetivo: 'arbitraje',
        deltaAfa: -14,
        deltaMoral: 6,
        riesgo: 'La bancada más fuerte que podés dar. También la que más caro se paga.',
      });
    }

    lista.push(declaracionContraClub(save, rivalId, 'ya lo enfrentaron'));
  }

  // ── Contexto: el próximo rival ─────────────────────────────────────────────
  const proximo = proximoRivalId(save);
  if (proximo && (!ultimo || proximo !== (ultimo.localId === save.clubJugador ? ultimo.visitanteId : ultimo.localId))) {
    lista.push(declaracionContraClub(save, proximo, 'lo enfrentan la próxima fecha'));
  }

  // ── Contexto: la tabla y el vínculo ────────────────────────────────────────
  const comp = save.competiciones[save.equipos[save.clubJugador]?.categoriaActual ?? ''];
  const hayDescensos = (comp?.reglas.descensos ?? []).some((r) => r.cantidad > 0);
  if (hayDescensos) {
    lista.push({
      id: 'pedir-sin-descensos',
      etiqueta: 'Pedir públicamente que no haya descensos',
      detalle:
        '«En un país así, con los clubes fundidos, ¿de verdad vamos a mandar gente a la B? ' +
        'Que la AFA se ponga los pantalones y suspenda los descensos de una vez.»',
      objetivo: 'descensos',
      deltaAfa: -9,
      deltaMoral: 2,
      riesgo: 'Suena a que ya te ves abajo. Y en Viamonte no les gusta que les digan qué hacer.',
    });
  }

  if (relacion <= 40) {
    lista.push({
      id: 'pedir-audiencia',
      etiqueta: 'Bajar el tono y pedir una reunión en Viamonte',
      detalle:
        '«Prefiero no polemizar más. Le pedí una reunión al presidente de la AFA porque los ' +
        'problemas se arreglan hablando, no por los medios. Quilmes quiere estar bien con todos.»',
      objetivo: 'reconciliacion',
      deltaAfa: 12,
      deltaMoral: -4,
      riesgo: 'La forma más rápida de recomponer. El vestuario lo va a sentir como retroceder.',
    });
  }

  if (relacion >= 60) {
    lista.push({
      id: 'respaldar-gestion',
      etiqueta: 'Respaldar públicamente a la Casa Madre',
      detalle:
        '«Quilmes acompaña la gestión, como acompañó siempre. Cuando al fútbol argentino le va ' +
        'bien, nos va bien a todos. Y a nosotros nos tratan como corresponde.»',
      objetivo: 'apoyo',
      deltaAfa: 10,
      deltaMoral: -5,
      riesgo: 'Te consolida como amigo de la casa. La hinchada te lo va a cantar en la tribuna.',
    });
  }

  return lista;
}

/** Eco de prensa de una declaración ya hecha. */
function ecoPrensa(d: Declaracion): { titulo: string; cuerpo: string } {
  switch (d.objetivo) {
    case 'apoyo':
      return {
        titulo: 'El DT de Quilmes respaldó a la dirigencia',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» Las declaraciones del DT cervecero se replicaron ` +
          'en todos los portales. En la sede de Viamonte cayeron muy bien; en el paravalanchas del ' +
          'Centenario, bastante menos: hubo silbidos cuando el micrófono lo agarró un hincha.',
      };
    case 'calendario':
      return {
        titulo: 'Quilmes se quejó por el calendario',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» El reclamo lo levantaron varios clubes del ` +
          'interior y un par de programas de radio. En la AFA, en cambio, no dijeron una palabra. ' +
          'Que es, exactamente, la forma que tienen de decir algo.',
      };
    case 'arbitraje':
      return {
        titulo: 'Fuerte cruce del DT con el arbitraje',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» La frase abrió todos los programas de la noche. ` +
          'El plantel salió a bancarlo en redes y la hinchada lo aplaudió en la práctica. ' +
          'En la Asociación tomaron nota. Literalmente: tomaron nota.',
      };
    case 'club':
      return {
        titulo: 'Palos del DT de Quilmes a un rival',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» El club aludido salió a responder con un ` +
          'comunicado de tres carillas hablando de "respeto institucional". En el vestuario ' +
          'cervecero, el discurso cayó bárbaro: al DT que banca a los suyos se lo sigue a cualquier lado.',
      };
    case 'descensos':
      return {
        titulo: 'Quilmes pidió que se suspendan los descensos',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» El pedido generó ruido. Los que pelean arriba ` +
          'salieron a cruzarlo; los que pelean abajo, a agradecerle en voz baja. En Viamonte ' +
          'dijeron que "no está en agenda", que es lo que se dice justo antes de que esté en agenda.',
      };
    case 'reconciliacion':
      return {
        titulo: 'El DT bajó el tono con la AFA',
        cuerpo:
          `«${d.detalle.replace(/^«|»$/g, '')}» El giro sorprendió a todos. En la sede lo tomaron ` +
          'como un gesto y ya hablan de una reunión. En el vestuario, algunos preguntaron por lo ' +
          'bajo si ahora hay que pedir permiso para todo.',
      };
  }
}

/** Respuesta de Tapia cuando una declaración le llega a Viamonte. */
function respuestaTapia(d: Declaracion, save: SaveGame): { titulo: string; cuerpo: string } | null {
  if (d.objetivo === 'club' && d.clubObjetivoId) {
    const circulo = circuloDe(d.clubObjetivoId);
    if (!circulo) return null;
    const nombre =
      save.equipos[d.clubObjetivoId]?.nombreCorto ??
      save.equipos[d.clubObjetivoId]?.nombre ??
      'ese club';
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
  if (d.deltaAfa <= -9) {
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
  if (d.deltaAfa >= 10) {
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
 * Aplica una declaración de la sala de prensa: mueve la relación con la AFA y la
 * moral del plantel, deja el eco en la prensa y, si el tema le pega a Viamonte,
 * la respuesta del Chiqui. Idempotente por jornada: si el DT ya habló esta
 * fecha, o el id no está disponible, devuelve el save sin cambios.
 */
export function aplicarDeclaracion(save: SaveGame, declaracionId: string): SaveGame {
  if (!puedeDeclarar(save)) return save;
  const d = declaracionesDisponibles(save).find((x) => x.id === declaracionId);
  if (!d) return save;

  let nuevo: SaveGame = {
    ...save,
    flags: { ...save.flags, [F_ULTIMA_DECLARACION]: claveJornada(save) },
  };

  if (d.deltaAfa !== 0) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modRelacionAfa', delta: d.deltaAfa });
  }
  if (d.deltaMoral !== 0) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: d.deltaMoral });
  }

  const eco = ecoPrensa(d);
  nuevo = aplicarEfecto(nuevo, {
    tipo: 'mostrarMensaje',
    remitente: 'Prensa',
    titulo: eco.titulo,
    cuerpo: eco.cuerpo,
  });

  const tapia = respuestaTapia(d, nuevo);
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
