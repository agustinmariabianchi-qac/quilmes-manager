// Mensajes de ambiente — comisión directiva e hinchada (GDD §9 / §10 Bandeja).
// Función pura: tras una jornada de Quilmes, según el resultado y la racha,
// genera (a veces) un mensaje de aliento o amenaza para la bandeja. No spamea:
// solo dispara en situaciones notables (rachas o goleadas).

import type { MensajeInbox, Partido, SaveGame } from '../domain/types';
import type { Rng } from './rng';

type ResultadoQuilmes = 'V' | 'E' | 'D';

function resultadoDe(p: Partido, quilmesId: string): ResultadoQuilmes {
  const gf = p.localId === quilmesId ? p.golesLocal : p.golesVisitante;
  const gc = p.localId === quilmesId ? p.golesVisitante : p.golesLocal;
  return gf > gc ? 'V' : gf < gc ? 'D' : 'E';
}

function diferenciaDe(p: Partido, quilmesId: string): number {
  const gf = p.localId === quilmesId ? p.golesLocal : p.golesVisitante;
  const gc = p.localId === quilmesId ? p.golesVisitante : p.golesLocal;
  return gf - gc;
}

/** Longitud de la racha actual (de victorias o derrotas) terminada en el último partido. */
function calcularRacha(resultados: ResultadoQuilmes[]): { tipo: ResultadoQuilmes; largo: number } {
  if (resultados.length === 0) return { tipo: 'E', largo: 0 };
  const ultimo = resultados[resultados.length - 1];
  let largo = 0;
  for (let i = resultados.length - 1; i >= 0; i--) {
    if (resultados[i] === ultimo) largo++;
    else break;
  }
  return { tipo: ultimo, largo };
}

// ── Voces del barrio — remitentes con personalidad fija (GDD §9) ─────────────
// La radio es alarmista, el utilero es sabio, el canillita es chicanero. Se
// mezclan con los remitentes institucionales en los mensajes de ambiente.

export const RADIO_BARRIO = 'Radio Kilme AM 890';
export const UTILERO = 'Don Cholo (utilero)';
export const CANILLITA = 'El canillita del Centenario';

const ALARMA_RADIO = [
  'ÚLTIMO MOMENTO EN EL AIRE DE LA MAÑANA: {largo} derrotas seguidas y en los teléfonos de la radio no entra un oyente más. "¿Está en riesgo el proyecto?", preguntó el conductor tres veces en diez minutos. Nadie atendió del club. MAL. Muy mal, señores. Ampliaremos.',
  'FLASH INFORMATIVO: crisis TOTAL en el Cervecero. {largo} caídas al hilo y este móvil puede confirmar que en la sede hubo reunión hasta pasada la medianoche. ¿Se rompió el vestuario? No lo sabemos, pero lo vamos a preguntar al aire cada quince minutos hasta que alguien conteste.',
];

const ALARMA_RADIO_GOLEADA = [
  'ATENCIÓN ATENCIÓN: paliza histórica y la radio en llamas. "El equipo no compitió", "no se puede jugar a nada", "que hablen los dirigentes". Abrimos los teléfonos toda la tarde y también mañana. Y pasado, si hace falta. Esto ES UNA CRISIS hasta que se demuestre lo contrario.',
  'MÓVIL DE URGENCIA DESDE EL CENTENARIO: goleada en contra y silencio de radio en el vestuario. Un allegado nos dijo "tranquilos, se corrige". ¿TRANQUILOS? ¿Con este resultado? La edición especial del programa arranca en una hora. No se la pierdan porque va a arder.',
];

const SABIDURIA_UTILERO = [
  'DT, disculpe que me meta, yo acá lavo camisetas hace treinta años. {largo} partidos ganando seguido vi pocos, y siempre igual: la racha no la corta el rival, la corta creerse más de lo que uno es. Dígales que la ropa la sigo lavando yo, que ellos sigan corriendo como hasta ahora. Lo demás viene solo.',
  'Una cosita nomás, DT: hoy doblé las camisetas y estaban más livianas. Cuando se gana pesan menos, es así desde que yo era pibe. {largo} victorias al hilo es lindo, pero acá adentro vi subir y bajar de todo. Que disfruten hoy y mañana se entrene como si fuéramos últimos. Se lo dice el que más finales vio perder en este club.',
];

const CHICANA_CANILLITA_GOLEADA = [
  'DT, le cuento del kiosco: hoy los diarios vuelan y no doy abasto. Goleada del Cervecero y justo pasó a comprar uno de Argentino con la cara larga... le regalé el diario, para que sufra dos veces. Mañana traigo el doble de ejemplares. Siga así que usted me hace vender, jefe.',
  'Jefe, en la esquina del Centenario se habla de una sola cosa: la goleada. Vino uno de Banfield a comprar puchos y le pregunté si quería el diario de hoy o le dolía mucho. Se fue sin contestar. Días así el kiosco es el lugar más lindo del mundo.',
];

const CHICANA_CANILLITA_DERROTA = [
  'DT, mire que yo lo banco, pero hoy en el kiosco fue larguísimo: TODOS los que pasaron me dejaron un mensajito para usted. "Que meta un nueve", "que cambie el arquero", "que vuelva el 4-3-3". Yo les digo que de fútbol no opino, que yo vendo diarios... pero el de Temperley se rió en mi cara y eso, jefe, eso no se lo perdono. Gane el sábado aunque sea por mí.',
  'Jefe, hoy vendí menos diarios que un lunes de lluvia: cuando el Cervecero pierde, el barrio no quiere leer. Y encima el colectivero de la 85, que es de Los Andes, me tocó bocina y me gritó "¡ahí va el diario del descenso!". Le tiré un alfajor por la ventanilla. Por usted, DT. Gane, que tengo la puntería cara.',
];

const AMENAZA_COMISION = [
  'DT, la Comisión está MUY preocupada. {largo} derrotas al hilo es inaceptable para un club como Quilmes. O esto cambia ya, o vamos a tener que tomar decisiones. Usted sabe a qué nos referimos.',
  'Reunión de urgencia en la sede: {largo} caídas consecutivas tienen a los dirigentes con la soga al cuello. La paciencia se terminó, DT. El próximo partido es una final para usted.',
  'Comunicado interno de la Comisión: la racha de {largo} derrotas erosionó la confianza. Le pedimos resultados inmediatos. El hincha cervecero no perdona.',
];

const BRONCA_HINCHADA = [
  'La hinchada está caliente: bandera en el paredón del Centenario pidiendo huevo y actitud. "Así no, muchachos". El barrio mira de reojo.',
  'Silbatina en la salida del estadio tras la derrota. Los Indios Kilmes dejaron claro que bancan al club, pero no la falta de actitud.',
];

const EUFORIA_HINCHADA = [
  '¡EL BARRIO ESTÁ DE FIESTA! {largo} triunfos seguidos y el Centenario es una caldera. Los cánticos se escuchan hasta Quilmes centro. "¡Dale Cervecero!"',
  '¡QUÉ MOMENTO! La hinchada copó las redes festejando la {largo}ª victoria al hilo. Hay ilusión grande con este equipo, DT.',
];

const ALIENTO_HINCHADA = [
  '¡GOLEADA cervecera! La hinchada se va feliz del Centenario. Noche redonda, DT. Que no se corte.',
  'Festejo grande en las tribunas tras la goleada. El barrio canta y sueña. Bien ahí, DT.',
];

const BRONCA_GOLEADA = [
  'Mazazo: la goleada en contra dolió fuerte. La Comisión pide explicaciones y la hinchada, reacción urgente. Hay que levantar cabeza.',
  'Resultado durísimo. En la sede no lo pueden creer y el hincha está dolido. Toca dar la cara, DT.',
];

function nuevoMensaje(
  save: SaveGame,
  remitente: string,
  titulo: string,
  cuerpo: string,
): MensajeInbox {
  return {
    id: `ambiente-${save.temporadaActual}-${save.jornadaActual}-${save.bandejaEntrada.length}`,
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

/**
 * Genera (a veces) un mensaje de la comisión o la hinchada según el resultado de
 * Quilmes en la jornada y su racha. Devuelve null si no hay nada notable que decir.
 * `save` debe incluir ya el partido recién jugado en save.partidos.
 */
export function generarMensajeResultado(
  save: SaveGame,
  partidoQuilmes: Partido,
  rng: Rng,
): MensajeInbox | null {
  const quilmesId = save.clubJugador;

  const jugados = Object.values(save.partidos)
    .filter((p) => p.jugado && (p.localId === quilmesId || p.visitanteId === quilmesId))
    .sort((a, b) => a.fecha - b.fecha);
  const resultados = jugados.map((p) => resultadoDe(p, quilmesId));
  const racha = calcularRacha(resultados);
  const resultadoActual = resultadoDe(partidoQuilmes, quilmesId);
  const dif = diferenciaDe(partidoQuilmes, quilmesId);

  // Rachas (prioridad): 3+ derrotas → amenaza; 3+ victorias → euforia.
  // Las voces del barrio se alternan con las institucionales: a veces habla la
  // radio alarmista, el utilero sabio o el canillita chicanero.
  if (resultadoActual === 'D' && racha.tipo === 'D' && racha.largo >= 3) {
    if (rng.chance(0.4)) {
      return nuevoMensaje(
        save,
        RADIO_BARRIO,
        '¡CRISIS EN EL CERVECERO!',
        rng.pick(ALARMA_RADIO).replaceAll('{largo}', String(racha.largo)),
      );
    }
    return nuevoMensaje(
      save,
      'Comisión Directiva',
      'La Comisión perdió la paciencia',
      rng.pick(AMENAZA_COMISION).replace('{largo}', String(racha.largo)),
    );
  }
  if (resultadoActual === 'V' && racha.tipo === 'V' && racha.largo >= 3) {
    if (rng.chance(0.35)) {
      return nuevoMensaje(
        save,
        UTILERO,
        'Palabra de utilería',
        rng.pick(SABIDURIA_UTILERO).replaceAll('{largo}', String(racha.largo)),
      );
    }
    return nuevoMensaje(
      save,
      'La Hinchada',
      '¡El barrio está que arde!',
      rng.pick(EUFORIA_HINCHADA).replaceAll('{largo}', String(racha.largo)),
    );
  }

  // Goleadas puntuales (dif >= 3).
  if (resultadoActual === 'V' && dif >= 3) {
    if (rng.chance(0.4)) {
      return nuevoMensaje(
        save, CANILLITA, 'Se venden solos, jefe', rng.pick(CHICANA_CANILLITA_GOLEADA),
      );
    }
    return nuevoMensaje(save, 'La Hinchada', 'Noche de fiesta', rng.pick(ALIENTO_HINCHADA));
  }
  if (resultadoActual === 'D' && dif <= -3) {
    if (rng.chance(0.4)) {
      return nuevoMensaje(
        save, RADIO_BARRIO, 'EDICIÓN ESPECIAL: ¿y ahora qué?', rng.pick(ALARMA_RADIO_GOLEADA),
      );
    }
    return nuevoMensaje(save, 'Comisión Directiva', 'Golpe duro', rng.pick(BRONCA_GOLEADA));
  }

  // Derrota simple: a veces el barrio se hace escuchar (no siempre, para no spamear).
  if (resultadoActual === 'D' && rng.chance(0.35)) {
    if (rng.chance(0.5)) {
      return nuevoMensaje(save, 'La Hinchada', 'Malestar en la tribuna', rng.pick(BRONCA_HINCHADA));
    }
    return nuevoMensaje(
      save, CANILLITA, 'Novedades de la esquina', rng.pick(CHICANA_CANILLITA_DERROTA),
    );
  }

  return null;
}

// ── Mensajes de etapas playoff / fin de temporada LPF ────────────────────────

/** Etapa alcanzada en el playoff LPF o evento de temporada notable. */
export type EtapaPlayoff =
  | 'clasificado'
  | 'octavos'
  | 'cuartos'
  | 'semifinal'
  | 'campeon'
  | 'permanencia'
  | 'descenso'
  | 'campeon-liga';

function nuevoMensajeEtapa(
  save: SaveGame,
  remitente: string,
  titulo: string,
  cuerpo: string,
  idSufijo: string,
): MensajeInbox {
  return {
    id: `playoff-${save.temporadaActual}-${idSufijo}`,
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

/**
 * Genera un mensaje de bandeja para una etapa del playoff LPF.
 * Devuelve null si esQuilmes es false (equipos rivales no generan mensaje).
 */
export function mensajePlayoffEtapa(
  save: SaveGame,
  etapa: EtapaPlayoff,
  esQuilmes: boolean,
  torneo?: 'apertura' | 'clausura',
): MensajeInbox | null {
  if (!esQuilmes) return null;

  const suf = torneo ? `${etapa}-${torneo}` : etapa;

  switch (etapa) {
    case 'clasificado':
      return nuevoMensajeEtapa(
        save, 'Prensa',
        `¡Al posteo — Torneo ${torneo === 'clausura' ? 'Clausura' : 'Apertura'}!`,
        '¡Quilmes en el posteo! La ciudad no lo puede creer.',
        suf,
      );
    case 'octavos':
      return nuevoMensajeEtapa(
        save, 'Prensa',
        'Pasamos a cuartos',
        'Pasamos a cuartos. Esto ya es historia para el Cervecero.',
        suf,
      );
    case 'cuartos':
      return nuevoMensajeEtapa(
        save, 'La Hinchada',
        '¡Semifinalistas!',
        '¡Semifinalistas! La marea celeste y blanca no para.',
        suf,
      );
    case 'semifinal':
      return nuevoMensajeEtapa(
        save, 'La Hinchada',
        '¡LA FINAL!',
        '¡LA FINAL! Un Quilmes humilde en la final de la Liga.',
        suf,
      );
    case 'campeon':
      if (torneo === 'apertura') {
        return nuevoMensajeEtapa(
          save, 'Historia',
          '¡CAMPEONES DEL APERTURA!',
          '¡CAMPEONES! Quilmes se consagró campeón del Torneo Apertura. El barrio explotó de alegría. ' +
          'La cerveza corre por las calles del centro. El Cervecero escribió una página de oro que el pueblo no olvidará.',
          'campeon-apertura',
        );
      }
      return nuevoMensajeEtapa(
        save, 'Historia',
        '¡CAMPEONES DEL CLAUSURA!',
        '¡CAMPEONES! Quilmes levantó el trofeo del Torneo Clausura. Lágrimas en el Centenario. ' +
        'Una hinchada que esperó décadas por este momento. Noche que queda grabada para siempre en la historia del club. HISTÓRICO.',
        'campeon-clausura',
      );
    case 'permanencia':
      return nuevoMensajeEtapa(
        save, 'Directivos',
        'Permanencia asegurada',
        'Respiramos todos. Quilmes aseguró la permanencia en Primera División. No es poco — ' +
        'para un club como el nuestro, seguir acá es un logro en sí mismo. Lo conseguimos, DT. Gracias.',
        'permanencia',
      );
    case 'descenso':
      return nuevoMensajeEtapa(
        save, 'Directivos',
        'El peor día',
        'El peor día... Quilmes vuelve al Nacional. La hinchada está destrozada y la ciudad, en silencio. ' +
        'Ahora toca levantar cabeza y armar el plantel para volver.',
        'descenso',
      );
    case 'campeon-liga':
      return nuevoMensajeEtapa(
        save, 'Historia',
        '¡¡¡CAMPEONES DE LIGA!!!',
        '¡¡¡CAMPEONES DE LIGA!!! Esto no tiene palabras. Quilmes, el humilde Cervecero de la ciudad, ' +
        'se consagró campeón anual de la Primera División Argentina. Un hito que nadie en este barrio olvidará jamás. ' +
        'Gracias a este equipo, este cuerpo técnico, esta hinchada. LEYENDA.',
        'campeon-liga',
      );
    default:
      return null;
  }
}

// ── El récord de los descensos y las noches de copa (GDD §9, folklore real) ──

/** Remitente del hincha veterano que vivió las Libertadores del 79 y 2005. */
export const HINCHA_VETERANO = 'Don Osvaldo (socio vitalicio)';

/**
 * Mensaje de prensa cuando el club del jugador consuma un nuevo descenso.
 * Quilmes es el club con más descensos de la historia argentina (12 reales):
 * el tono es de humor negro autoconsciente, nunca cruel. `numeroDescenso` es
 * el contador ya incrementado (13 en el primer descenso del jugador).
 */
export function mensajeRecordDescenso(save: SaveGame, numeroDescenso: number): MensajeInbox {
  return {
    id: `record-descensos-${save.temporadaActual}`,
    temporada: save.temporadaActual,
    jornada: 9999,
    remitente: 'Prensa',
    titulo: `El Decano agranda su otro récord: descenso N° ${numeroDescenso}`,
    cuerpo:
      `Nadie descendió más veces que Quilmes en el fútbol argentino, y desde hoy el récord tiene un ` +
      `capítulo más: el N° ${numeroDescenso}. Duele, claro que duele. Pero conviene recordar la otra ` +
      `mitad de la estadística, la que no vende diarios: ningún club se levantó tantas veces como este. ` +
      `Bajar es un arte que dominamos hace más de un siglo; volver a subir, también. El Decano no se ` +
      `muere: toma carrera. Nos vemos en la próxima categoría, DT. Y después, de vuelta acá arriba.`,
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/**
 * Mensaje del hincha veterano cuando Quilmes clasifica a la Libertadores del
 * juego: recuerda las campañas reales de 1979 y 2005. Null para otras copas.
 */
export function mensajeVeteranoLibertadores(save: SaveGame, temporadaCopa: number): MensajeInbox {
  return {
    id: `veterano-libertadores-${temporadaCopa}`,
    temporada: save.temporadaActual,
    jornada: 9999,
    remitente: HINCHA_VETERANO,
    titulo: 'Yo estuve las otras dos veces',
    cuerpo:
      'DT, le escribe un socio que pagó la cuota hasta en los años malos, que son casi todos. ' +
      'Libertadores. Dígalo despacio, que se disfruta más. Yo estuve en el 79, cuando después de ' +
      'aquel campeonato del 78 nos tocó un grupo con Independiente, el Deportivo Cali y Millonarios: ' +
      'fuimos con más ilusión que plantel, pero fuimos. Y estuve en 2005, con el São Paulo en el ' +
      'grupo, la noche que le ganamos a Colo-Colo y el Centenario se movía como un barco. ' +
      'Veintiún años esperé la tercera. Ya avisé en casa: los días de copa no me esperen a cenar.',
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/**
 * Mensaje si Quilmes gana un partido de copa internacional de visitante
 * (fechas 3001+). Null si fue local, empató o perdió.
 */
export function mensajeCopaVisitante(save: SaveGame, partido: Partido): MensajeInbox | null {
  const quilmesId = save.clubJugador;
  if (partido.localId === quilmesId) return null;
  if (partido.golesVisitante <= partido.golesLocal) return null;

  return {
    id: `copa-visitante-${partido.id}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente: HINCHA_VETERANO,
    titulo: 'Ganar afuera es de equipo grande',
    cuerpo:
      `Le ganamos a ${save.equipos[partido.localId]?.nombreCorto ?? 'un grande'} en su cancha, DT. ` +
      'En copa, de visitante, con la gente en contra y el viaje en el cuerpo. Eso no lo hace ' +
      'cualquiera: eso lo hacen los equipos que se creen la copa. En el 79 y en 2005 aprendimos que ' +
      'estas noches son las que se cuentan después durante décadas. Siga así, que yo ya estoy ' +
      'ensayando cómo contar esta.',
    leido: false,
    resuelto: true,
    opciones: [],
  };
}
