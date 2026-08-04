// Motor de eventos de vestuario — conflictos con jugadores CONCRETOS del plantel.
//
// Por qué vive fuera del eventEngine: los eventos declarativos de
// data/events/events.json disparan por flags/jornada y sus efectos son
// globales (presupuesto, moral del plantel entero, reglas de competición); no
// pueden elegir a un jugador. Estos eventos sí, así que siguen el patrón de
// OfertaExterior: se generan acá, viajan como payload tipado de un MensajeInbox
// (`vestuario`) y se resuelven con resolverEventoVestuario, que el gameStore
// enruta antes de caer al resolver del catálogo.
//
// Funciones puras: sin React, sin Zustand. Todo devuelve un SaveGame nuevo.

import type {
  EventoVestuario,
  Jugador,
  MensajeInbox,
  OpcionInbox,
  Personalidad,
  SaveGame,
  ValorFlag,
} from '../domain/types';
import { crearRng, type Rng } from './rng';

// ── Parámetros de balance ─────────────────────────────────────────────────────

/** Jornadas mínimas entre dos eventos de vestuario (el vestuario no arde siempre). */
export const COOLDOWN_VESTUARIO = 4;
/** Probabilidad de "Sacalo del plantel" en una jornada elegible. */
export const PROB_SACALO = 0.08;
/** Probabilidad de "El fiestero" en una jornada elegible. */
export const PROB_FIESTERO = 0.06;
/** Idem, cuando el fiestero ya zafó una vez (vista gorda o charla fallida). */
export const PROB_FIESTERO_REINCIDENTE = 0.12;
/** Jornadas que el fiestero se queda piola tras una multa o una charla exitosa. */
export const BLOQUEO_FIESTERO = 10;
/** Moral por debajo de la cual un jugador puede salir a pedir cabezas. */
export const UMBRAL_MORAL_QUEJA = 40;
/** Plantel mínimo para que un conflicto tenga sentido (hace falta un par plausible). */
const MIN_PLANTEL = 6;

// ── Parámetros del preparador dudoso ─────────────────────────────────────────

/** Probabilidad de que aparezca el preparador (por temporada, si el equipo viene mal). */
export const PROB_PREPARADOR_DUDOSO = 0.15;
/** Jornadas de vigencia del boost antes de expirar (sin escándalo). */
export const VIGENCIA_MEJORA = 8;
/** Probabilidad de escándalo antidóping por jornada activa. */
export const PROB_ESCANDALO = 0.10;
/** Suspendidos mínimos en el escándalo (los de más minutos). */
export const SUSPENDIDOS_MIN = 3;
/** Suspendidos máximos en el escándalo. */
export const SUSPENDIDOS_MAX = 5;
/** Duración mínima de la suspensión (jornadas). */
export const SUSPENSION_MIN = 8;
/** Duración máxima de la suspensión (jornadas). */
export const SUSPENSION_MAX = 12;
/** Porcentaje del presupuesto que se lleva la multa. */
export const PORCENTAJE_MULTA_DOPING = 0.15;
/** Multa mínima fija si el presupuesto es muy bajo. */
export const MULTA_MINIMA_DOPING = 50_000;

// ── Flags de estado (numéricas; los saves viejos simplemente no las traen) ────

/** Contador monótono de jornadas evaluadas: sobrevive al reset de jornadaActual. */
const F_CONTADOR = 'vestuario:contador';
/** Valor del contador en el último evento disparado (base del cooldown). */
const F_ULTIMO = 'vestuario:ultimoEvento';
/** Contador hasta el cual el fiestero no vuelve a mandarse una macana. */
const F_FIESTERO_BLOQUEO = 'vestuario:fiesteroBloqueadoHasta';
/** true si el fiestero ya zafó: reincide con el doble de probabilidad. */
const F_FIESTERO_REINCIDENTE = 'vestuario:fiesteroReincidente';
/** Temporada en la que se disparó el evento del preparador (evita repetición). */
const F_PREPARADOR_TEMPORADA = 'vestuario:preparadorTemporada';
/** Jornada en la que el DT aceptó las "vitaminas" (base del VIGENCIA_MEJORA check). */
const F_MEJORA_DESDE = 'vestuario:mejoraDudosaDesde';

const ETIQUETA_EVENTO = 'vestuario';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function numFlag(save: SaveGame, clave: string, porDefecto = 0): number {
  const v = save.flags?.[clave];
  return typeof v === 'number' ? v : porDefecto;
}

function conFlags(save: SaveGame, cambios: Record<string, ValorFlag>): SaveGame {
  return { ...save, flags: { ...save.flags, ...cambios } };
}

function plantelDe(save: SaveGame): Jugador[] {
  const club = save.equipos[save.clubJugador];
  return (club?.jugadores ?? [])
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));
}

/** Aplica un delta de moral a un jugador (clampeado 0-100). No muta el save. */
function modMoral(save: SaveGame, jugadorId: string, delta: number): SaveGame {
  const j = save.jugadores[jugadorId];
  if (!j) return save;
  return {
    ...save,
    jugadores: {
      ...save.jugadores,
      [jugadorId]: { ...j, moral: clamp(j.moral + delta, 0, 100) },
    },
  };
}

/** Delta de moral a todo el plantel del club del jugador (el grupo mira todo). */
function modMoralPlantel(save: SaveGame, delta: number): SaveGame {
  if (delta === 0) return save;
  const jugadores = { ...save.jugadores };
  for (const j of plantelDe(save)) {
    jugadores[j.id] = { ...j, moral: clamp(j.moral + delta, 0, 100) };
  }
  return { ...save, jugadores };
}

/** Aplica cambios sueltos sobre un jugador del plantel. */
function conJugador(save: SaveGame, jugadorId: string, cambios: Partial<Jugador>): SaveGame {
  const j = save.jugadores[jugadorId];
  if (!j) return save;
  return { ...save, jugadores: { ...save.jugadores, [jugadorId]: { ...j, ...cambios } } };
}

// ── Personalidad ──────────────────────────────────────────────────────────────

/**
 * Personalidad de un jugador. Si el save ya la trae, esa manda; si no, se deriva
 * de (seed del save + id del jugador): siempre el mismo resultado para la misma
 * partida, sin necesidad de migrar los saves viejos.
 *
 * Distribución: 60 % profesional, 15 % líder, 15 % fiestero, 10 % conflictivo.
 */
export function personalidadDe(seed: string, jugador: Jugador): Personalidad {
  if (jugador.personalidad) return jugador.personalidad;
  const r = crearRng(`${seed}:personalidad:${jugador.id}`).next();
  if (r < 0.6) return 'profesional';
  if (r < 0.75) return 'lider';
  if (r < 0.9) return 'fiestero';
  return 'conflictivo';
}

/**
 * Persiste la personalidad de todo el plantel del club del jugador (asignación
 * lazy: la primera jornada que se evalúa el vestuario). Idempotente.
 */
export function asegurarPersonalidades(save: SaveGame): SaveGame {
  const faltantes = plantelDe(save).filter((j) => !j.personalidad);
  if (faltantes.length === 0) return save;
  const jugadores = { ...save.jugadores };
  for (const j of faltantes) {
    jugadores[j.id] = { ...j, personalidad: personalidadDe(save.seed, j) };
  }
  return { ...save, jugadores };
}

// ── Generación de eventos ─────────────────────────────────────────────────────

/** true si en la bandeja hay un evento de vestuario esperando decisión. */
export function hayEventoVestuarioPendiente(save: SaveGame): boolean {
  return save.bandejaEntrada.some((m) => m.vestuario && !m.resuelto);
}

function opcionesDe(tipo: string, etiquetas: string[]): OpcionInbox[] {
  return etiquetas.map((etiqueta, i) => ({
    etiqueta,
    eventoId: `${ETIQUETA_EVENTO}:${tipo}`,
    indiceOpcion: i,
  }));
}

function crearMensaje(
  save: SaveGame,
  contador: number,
  remitente: string,
  titulo: string,
  cuerpo: string,
  opciones: OpcionInbox[],
  vestuario: EventoVestuario,
): MensajeInbox {
  return {
    id: `vest-${vestuario.tipo}-${save.temporadaActual}-${save.jornadaActual}-${contador}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente,
    titulo,
    cuerpo,
    leido: false,
    resuelto: false,
    opciones,
    vestuario,
  };
}

/**
 * Compañero plausible para la queja: mismo puesto y, entre ésos, el que más
 * jugó (el que le está sacando el lugar). Si no hay nadie de su puesto, el que
 * más minutos acumuló del plantel.
 */
function elegirAcusado(quejoso: Jugador, plantel: Jugador[]): Jugador | null {
  const otros = plantel.filter((j) => j.id !== quejoso.id);
  const mismoPuesto = otros.filter((j) => j.posicion === quejoso.posicion);
  const candidatos = mismoPuesto.length > 0 ? mismoPuesto : otros;
  if (candidatos.length === 0) return null;
  return [...candidatos].sort(
    (a, b) =>
      b.statsTemporada.partidos - a.statsTemporada.partidos || a.id.localeCompare(b.id),
  )[0];
}

function generarSacalo(save: SaveGame, rng: Rng, contador: number): MensajeInbox | null {
  const plantel = plantelDe(save);
  const quejosos = plantel.filter(
    (j) => j.moral < UMBRAL_MORAL_QUEJA || j.personalidad === 'conflictivo',
  );
  if (quejosos.length === 0) return null;
  if (!rng.chance(PROB_SACALO)) return null;

  const quejoso = rng.pick([...quejosos].sort((a, b) => a.id.localeCompare(b.id)));
  const acusado = elegirAcusado(quejoso, plantel);
  if (!acusado) return null;

  const cuerpo =
    `${quejoso.nombre} pidió hablar a solas y no se anduvo con vueltas: dice que no se banca ` +
    `más a ${acusado.nombre}, que "se cree el dueño de la pelota" y que mientras esté en el ` +
    `plantel él no se sube más al micro con la misma cara. El utilero, que escuchó todo desde ` +
    `el pasillo, ya avisó que la cosa viene picante. En el gimnasio se hicieron los ` +
    `distraídos, pero no se habla de otra cosa. ¿Cómo lo manejamos, DT?`;

  return crearMensaje(
    save,
    contador,
    'Vestuario',
    'Se pudrió el vestuario',
    cuerpo,
    opcionesDe('sacalo-del-plantel', [
      `Bancar a ${acusado.nombre} — acá el DT soy yo`,
      `Poner a ${acusado.nombre} en la lista de transferibles`,
      'Mediar: los tres a una mesa, con birra de por medio',
    ]),
    { tipo: 'sacalo-del-plantel', jugadorIds: [quejoso.id, acusado.id] },
  );
}

function generarFiestero(save: SaveGame, rng: Rng, contador: number): MensajeInbox | null {
  if (contador < numFlag(save, F_FIESTERO_BLOQUEO, 0)) return null;

  const plantel = plantelDe(save);
  const fiesteros = plantel.filter((j) => j.personalidad === 'fiestero');
  if (fiesteros.length === 0) return null;

  const prob = save.flags?.[F_FIESTERO_REINCIDENTE]
    ? PROB_FIESTERO_REINCIDENTE
    : PROB_FIESTERO;
  if (!rng.chance(prob)) return null;

  const fiestero = rng.pick([...fiesteros].sort((a, b) => a.id.localeCompare(b.id)));
  const lider = [...plantel]
    .filter((j) => j.personalidad === 'lider' && j.id !== fiestero.id)
    .sort((a, b) => b.edad - a.edad || a.id.localeCompare(b.id))[0];

  const cuerpo =
    `${fiestero.nombre} llegó al entrenamiento media hora tarde, con anteojos de sol y una cara ` +
    `que no era de haber dormido. El preparador físico le tomó las pulsaciones y dice que ` +
    `todavía está festejando algo de anoche; el utilero jura que lo vieron a la salida de un ` +
    `after en el centro de Quilmes. El grupo se hizo el distraído, pero todos lo vieron. ` +
    (lider
      ? `${lider.nombre}, que es el que ordena el vestuario, ya preguntó si va a haber alguna medida.`
      : `Y en este plantel no hay nadie con muñeca para bajarle un cambio.`);

  return crearMensaje(
    save,
    contador,
    'Cuerpo técnico',
    'Alguien llegó con olor a lúpulo',
    cuerpo,
    opcionesDe('el-fiestero', [
      'Multa de dos sueldos y a entrenar doble turno',
      lider ? `Charla en privado, con ${lider.nombre} de testigo` : 'Charla en privado',
      'Vista gorda — total en la cancha responde',
    ]),
    { tipo: 'el-fiestero', jugadorIds: [fiestero.id], liderId: lider?.id },
  );
}

/**
 * Corre tras cada jornada del club del jugador. Puede generar A LO SUMO UN
 * evento de vestuario, con un cooldown de COOLDOWN_VESTUARIO jornadas entre
 * eventos. Devuelve un SaveGame nuevo (con la personalidad del plantel ya
 * persistida, el contador avanzado y, si disparó, el mensaje en la bandeja).
 */
export function evaluarEventosVestuario(save: SaveGame, rng: Rng): SaveGame {
  const club = save.equipos[save.clubJugador];
  if (!club) return save;

  const contador = numFlag(save, F_CONTADOR, 0) + 1;
  let nuevo = conFlags(asegurarPersonalidades(save), { [F_CONTADOR]: contador });

  if (plantelDe(nuevo).length < MIN_PLANTEL) return nuevo;
  // Un solo conflicto abierto por vez: si el DT todavía no decidió, no se apila otro.
  if (hayEventoVestuarioPendiente(nuevo)) return nuevo;

  // Preparador dudoso: gating propio por temporada, no comparte cooldown con sacalo/fiestero.
  const msgPreparador = generarPreparadorDudoso(nuevo, rng, contador);
  if (msgPreparador) {
    nuevo = conFlags(nuevo, { [F_PREPARADOR_TEMPORADA]: nuevo.temporadaActual });
    return { ...nuevo, bandejaEntrada: [...nuevo.bandejaEntrada, msgPreparador] };
  }

  // Cooldown compartido entre sacalo y fiestero.
  const ultimo = nuevo.flags[F_ULTIMO];
  if (typeof ultimo === 'number' && contador - ultimo < COOLDOWN_VESTUARIO) return nuevo;

  const mensaje = generarSacalo(nuevo, rng, contador) ?? generarFiestero(nuevo, rng, contador);
  if (!mensaje) return nuevo;

  nuevo = conFlags(nuevo, { [F_ULTIMO]: contador });
  return { ...nuevo, bandejaEntrada: [...nuevo.bandejaEntrada, mensaje] };
}

// ── Resolución ────────────────────────────────────────────────────────────────

function agregarAviso(
  save: SaveGame,
  remitente: string,
  titulo: string,
  cuerpo: string,
): SaveGame {
  const mensaje: MensajeInbox = {
    id: `vest-aviso-${save.temporadaActual}-${save.jornadaActual}-${save.bandejaEntrada.length}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente,
    titulo,
    cuerpo,
    leido: false,
    resuelto: true,
    opciones: [],
  };
  return { ...save, bandejaEntrada: [...save.bandejaEntrada, mensaje] };
}

function marcarResuelto(save: SaveGame, mensajeId: string): SaveGame {
  return {
    ...save,
    bandejaEntrada: save.bandejaEntrada.map((m) =>
      m.id === mensajeId ? { ...m, resuelto: true, leido: true } : m,
    ),
  };
}

function resolverSacalo(
  save: SaveGame,
  evento: EventoVestuario,
  indiceOpcion: number,
  rng: Rng,
): SaveGame {
  const [quejosoId, acusadoId] = evento.jugadorIds;
  const quejoso = save.jugadores[quejosoId];
  const acusado = save.jugadores[acusadoId];
  // Si alguno ya no está (vendido, retirado), el conflicto se apagó solo.
  if (!quejoso || !acusado) return save;

  let s = save;

  if (indiceOpcion === 0) {
    // Bancar al acusado: el quejoso se come el sapo (y a veces pide el pase).
    s = modMoral(s, quejosoId, -15);
    s = conJugador(s, quejosoId, { enConflicto: true });
    const pidePase = quejoso.personalidad === 'conflictivo' && rng.chance(0.5);
    if (pidePase) {
      s = conJugador(s, quejosoId, { transferible: true });
    }
    return agregarAviso(
      s,
      'Vestuario',
      'Le bancaste el pilcha a uno y perdiste al otro',
      `Le dijiste a ${quejoso.nombre} que en este plantel el que pone los nombres sos vos y que ` +
        `${acusado.nombre} sigue siendo del club. Se levantó sin dar la mano y entrenó apartado ` +
        `toda la semana.` +
        (pidePase
          ? ` A la tarde el representante llamó a la sede: pide el pase y quiere irse en el próximo mercado.`
          : ` Se le va a pasar, pero por un tiempo va a andar con cara de perro.`),
    );
  }

  if (indiceOpcion === 1) {
    // Ponerlo transferible: el quejoso festeja, el acusado se entera por la radio.
    s = conJugador(s, acusadoId, { transferible: true });
    s = modMoral(s, acusadoId, -20);
    s = modMoral(s, quejosoId, 10);
    return agregarAviso(
      s,
      'Cuerpo técnico',
      `${acusado.nombre} quedó en la lista`,
      `${acusado.nombre} pasó a la lista de transferibles y se enteró antes por la radio de ` +
        `Quilmes que por vos. Entrenó de espaldas al grupo y no saludó a nadie. ` +
        `${quejoso.nombre}, en cambio, volvió a llegar temprano al predio y hasta se quedó ` +
        `pateando al arco. En el mercado ya van a empezar a preguntar por el que quedó afuera.`,
    );
  }

  // Mediar: 60 % se calma, 40 % escala y salpica a todo el vestuario.
  const seCalma = rng.chance(0.6);
  if (seCalma) {
    s = modMoral(s, quejosoId, 5);
    s = modMoral(s, acusadoId, 5);
    return agregarAviso(
      s,
      'Vestuario',
      'Se dieron la mano',
      `Los sentaste a los dos en el vestuario, con la puerta cerrada y sin celulares. ` +
        `${quejoso.nombre} largó todo lo que tenía guardado, ${acusado.nombre} escuchó y ` +
        `contestó sin levantar la voz, y a los veinte minutos se estaban cargando por quién ` +
        `corre menos en los trabajos de fuerza. Salieron abrazados. El grupo respiró.`,
    );
  }
  s = modMoralPlantel(s, -3);
  s = modMoral(s, quejosoId, -8);
  s = modMoral(s, acusadoId, -8);
  return agregarAviso(
    s,
    'Vestuario',
    'La reunión terminó peor de lo que empezó',
    `La charla duró cuatro minutos: ${quejoso.nombre} le sacó a relucir un par de cosas viejas, ` +
      `${acusado.nombre} pateó una silla y se fue antes de que termines la frase. Los dos ` +
      `dejaron de hablarse y el resto del plantel eligió bando. El vestuario quedó partido al ` +
      `medio, DT, y eso se nota el domingo.`,
  );
}

function resolverFiestero(
  save: SaveGame,
  evento: EventoVestuario,
  indiceOpcion: number,
  rng: Rng,
): SaveGame {
  const [fiesteroId] = evento.jugadorIds;
  const fiestero = save.jugadores[fiesteroId];
  if (!fiestero) return save;

  const contador = numFlag(save, F_CONTADOR, 0);
  let s = save;

  if (indiceOpcion === 0) {
    // Multa: dos sueldos semanales entran a la caja del club.
    const multa = Math.round(fiestero.contrato.salarioSemanal * 2);
    const club = s.equipos[s.clubJugador];
    if (club) {
      s = {
        ...s,
        equipos: {
          ...s.equipos,
          [s.clubJugador]: { ...club, presupuesto: club.presupuesto + multa },
        },
      };
    }
    s = modMoral(s, fiesteroId, -12);
    s = conFlags(s, {
      [F_FIESTERO_BLOQUEO]: contador + BLOQUEO_FIESTERO,
      [F_FIESTERO_REINCIDENTE]: false,
    });
    return agregarAviso(
      s,
      'Cuerpo técnico',
      'Multa firmada y doble turno',
      `Le descontaste dos sueldos ($${multa.toLocaleString('es-AR')} que entran a la caja del ` +
        `club) y lo mandaste a entrenar a la mañana y a la tarde. Firmó sin chistar, con cara ` +
        `de velorio. El tesorero, que hace años que no sonríe, agradeció el aporte. ` +
        `Por un buen rato no se manda ninguna.`,
    );
  }

  if (indiceOpcion === 1) {
    // Charla en privado: con un referente que respalde, casi seguro funciona.
    const lider = evento.liderId ? s.jugadores[evento.liderId] : undefined;
    const clubIds = s.equipos[s.clubJugador]?.jugadores ?? [];
    const nombreLider = lider && clubIds.includes(lider.id) ? lider.nombre : '';
    const liderPresente = nombreLider !== '';
    const exito = rng.chance(liderPresente ? 0.75 : 0.4);

    if (exito) {
      s = modMoral(s, fiesteroId, 5);
      s = conFlags(s, {
        [F_FIESTERO_BLOQUEO]: contador + BLOQUEO_FIESTERO,
        [F_FIESTERO_REINCIDENTE]: false,
      });
      return agregarAviso(
        s,
        'Vestuario',
        'Charla de esas que sirven',
        (liderPresente
          ? `Lo llamaste al despacho y le pediste a ${nombreLider} que se quede. Entre los dos ` +
            `le explicaron, sin levantar la voz, lo que significa la camiseta y de qué se trata ` +
            `un plantel. `
          : `Lo llamaste al despacho y se lo dijiste de frente, sin testigos ni papeles. `) +
          `${fiestero.nombre} escuchó todo mirando el piso y al final dijo la única frase que ` +
          `hacía falta: "Tenés razón, DT". Al otro día fue el primero en llegar al predio.`,
      );
    }
    s = conFlags(s, {
      [F_FIESTERO_BLOQUEO]: contador + 1,
      [F_FIESTERO_REINCIDENTE]: true,
    });
    return agregarAviso(
      s,
      'Vestuario',
      'Te dijo que sí y pensaba en otra cosa',
      `${fiestero.nombre} escuchó la charla completa asintiendo con la cabeza, te dio la mano y ` +
        (liderPresente
          ? `hasta le prometió al referente del grupo que no pasaba más. `
          : `te juró que no pasaba más. `) +
        `Media hora después el utilero lo vio arreglando salida para el finde. Esto vuelve a ` +
        `pasar, DT, y va a ser pronto.`,
    );
  }

  // Vista gorda: el grupo aprende que acá no pasa nada.
  s = modMoralPlantel(s, -4);
  s = conJugador(s, fiesteroId, {
    condicionFisica: clamp(fiestero.condicionFisica - 25, 25, 100),
  });
  s = conFlags(s, { [F_FIESTERO_REINCIDENTE]: true, [F_FIESTERO_BLOQUEO]: contador + 1 });
  return agregarAviso(
    s,
    'Vestuario',
    'Acá no pasó nada (y todos lo vieron)',
    `Hiciste como que no lo viste. ${fiestero.nombre} agradeció con una sonrisa, pero el resto ` +
      `del plantel entendió el mensaje: en este club se puede llegar como sea. Los que se ` +
      `cuidan preguntaron para qué se cuidan. Y encima el domingo lo tenés a media máquina: ` +
      `el preparador físico avisa que llega al partido en llantas.`,
  );
}

// ── Preparador dudoso: helpers ────────────────────────────────────────────────

/** Elimina las flags de mejora dudosa del save (sin mutar). */
function sinFlagsDoping(save: SaveGame): SaveGame {
  const flags = Object.fromEntries(
    Object.entries(save.flags).filter(([k]) => k !== 'mejoraDudosa' && k !== F_MEJORA_DESDE),
  ) as Record<string, ValorFlag>;
  return { ...save, flags };
}

/**
 * true si el equipo viene mal: los últimos 3 partidos de Quilmes son todos
 * no-victorias (derrotas o empates). Si hay menos de 3 partidos disputados,
 * devuelve false (demasiado temprano para hablar de racha).
 */
function estaViniendoMal(save: SaveGame): boolean {
  const clubId = save.clubJugador;
  const todos = Object.values(save.partidos)
    .filter((p) => p.jugado && (p.localId === clubId || p.visitanteId === clubId))
    .sort((a, b) => b.fecha - a.fecha);
  if (todos.length < 3) return false;
  return todos.slice(0, 3).every((p) => {
    const esLocal = p.localId === clubId;
    return esLocal
      ? p.golesLocal <= p.golesVisitante
      : p.golesVisitante <= p.golesLocal;
  });
}

/**
 * Si el plantel tiene menos de 11 jugadores habilitados (no lesionados, no
 * suspendidos), promueve juveniles de la cantera para completar el cupo mínimo.
 * No muta el save; devuelve una copia con los cambios aplicados si hace falta.
 */
function asegurarOnceHabilitados(save: SaveGame): SaveGame {
  const club = save.equipos[save.clubJugador];
  if (!club) return save;
  const habilitados = club.jugadores.filter((id) => {
    const j = save.jugadores[id];
    return j && !j.lesionado.activa && !j.suspendidoHasta;
  }).length;
  if (habilitados >= 11) return save;

  const idCantera = (save.cantera ?? {})[save.clubJugador] ?? [];
  const needed = 11 - habilitados;
  const aPromover = idCantera.slice(0, needed);
  if (aPromover.length === 0) return save;

  const nuevaCantera = idCantera.filter((id) => !aPromover.includes(id));
  const jugadores = { ...save.jugadores };
  for (const id of aPromover) {
    const j = jugadores[id];
    if (j) jugadores[id] = { ...j, esJuvenil: false };
  }
  return {
    ...save,
    jugadores,
    equipos: {
      ...save.equipos,
      [save.clubJugador]: { ...club, jugadores: [...club.jugadores, ...aPromover] },
    },
    cantera: { ...(save.cantera ?? {}), [save.clubJugador]: nuevaCantera },
  };
}

// ── Preparador dudoso: generación ─────────────────────────────────────────────

function generarPreparadorDudoso(save: SaveGame, rng: Rng, _contador: number): MensajeInbox | null {
  // Una vez por temporada
  if (numFlag(save, F_PREPARADOR_TEMPORADA, 0) === save.temporadaActual) return null;
  // Solo cuando el equipo viene mal
  if (!estaViniendoMal(save)) return null;
  // Probabilidad por temporada
  if (!rng.chance(PROB_PREPARADOR_DUDOSO)) return null;

  const cuerpo =
    `Antes de que terminara el entrenamiento, un tipo de maletín y campera de rompeviento te ` +
    `esperó cerca de los vestuarios. Se presentó como "preparador físico especializado", mostró ` +
    `tarjetas de visita con logos que nadie conoce y habló de "suplementos de alto rendimiento" ` +
    `que "el grupo va a notar enseguida". Te dejó un frasco sin etiqueta y una sonrisa ` +
    `demasiado ancha. "Es todo natural, DT. Los mejores clubes del mundo lo usan." ` +
    `El utilero lo vio y se fue directo al otro lado del predio, sin decir nada.`;

  return crearMensaje(
    save,
    numFlag(save, F_CONTADOR, 0),
    'Preparador físico',
    'Un visitante con maletín y promesas',
    cuerpo,
    opcionesDe('preparador-dudoso', [
      'Rechazarlo — acá no entra nadie sin aval médico',
      'Rechazarlo y denunciarlo a la AFA',
      'Darle el sí — si los chicos rinden, no hay preguntas',
    ]),
    { tipo: 'preparador-dudoso', jugadorIds: [] },
  );
}

// ── Preparador dudoso: resolución ─────────────────────────────────────────────

function resolverPreparadorDudoso(
  save: SaveGame,
  _evento: EventoVestuario,
  indiceOpcion: number,
  _rng: Rng,
): SaveGame {
  if (indiceOpcion === 0) {
    // Rechazar: se va, la prensa no se entera de nada importante.
    return agregarAviso(
      save,
      'Cuerpo técnico',
      'El visitante se fue con su maletín',
      `Le dijiste que no, con educación pero sin titubear. El tipo guardó el frasco, sacó una ` +
        `segunda tarjeta "por si cambias de opinión" y desapareció por la puerta del estacionamiento. ` +
        `El utilero, que miraba de lejos, asintió. La nota de prensa del día siguiente no menciona ` +
        `nada. El grupo ni se enteró.`,
    );
  }

  if (indiceOpcion === 1) {
    // Denunciar: +10 relacionAfa, AFA felicita, -3 moral (algunos querían probar).
    const nuevaRelacion = clamp(Number(save.flags.relacionAfa ?? 50) + 10, 0, 100);
    let s = conFlags(save, { relacionAfa: nuevaRelacion });
    s = modMoralPlantel(s, -3);
    return agregarAviso(
      s,
      'AFA — Secretaría de Integridad',
      'La AFA agradece la denuncia',
      `Llamaste a la secretaría de la AFA y reportaste al visitante con nombre, descripción y ` +
        `frasco de por medio. Te mandaron una nota oficial agradeciéndote "la conducta ejemplar ` +
        `ante una situación de riesgo para el fútbol argentino". La relación con los organismos ` +
        `del fútbol mejoró.\n\n` +
        `En el vestuario, la noticia no cayó del todo bien: tres o cuatro de los chicos ` +
        `preguntaron, entre dientes, "¿y si igual servía?". Algo de la mística se fue con el ` +
        `tipo del maletín.`,
    );
  }

  // Opción 2: Aceptar → boost activo.
  const s = conFlags(save, {
    mejoraDudosa: true,
    [F_MEJORA_DESDE]: save.jornadaActual,
  });
  return agregarAviso(
    s,
    'Cuerpo técnico',
    'Las "vitaminas" están en la heladera del predio',
    `Le dijiste que sí. El tipo se fue contento y el preparador repartió los frascos sin hacer ` +
      `preguntas. Al tercer día de la semana el fisio dijo que nunca había visto al grupo tan ` +
      `activo en los trabajos de fuerza. El capitán preguntó qué era exactamente. Nadie ` +
      `contestó. Los resultados, por ahora, hablan solos.`,
  );
}

// ── Preparador dudoso: chequeo de escándalo por jornada ──────────────────────

/**
 * Corre cada jornada cuando la flag `mejoraDudosa` está activa. Si pasaron 8
 * jornadas sin incidente, expira en silencio. Si cae la tirada de escándalo
 * (10%), aplica suspensiones, multa y todos los efectos del antidóping.
 *
 * Devuelve un SaveGame nuevo con los efectos aplicados (o el mismo si no hubo
 * nada). Puro: sin React, sin Zustand.
 */
export function evaluarEscandaloDoping(save: SaveGame, rng: Rng): SaveGame {
  if (!save.flags.mejoraDudosa) return save;

  const desde = numFlag(save, F_MEJORA_DESDE, 0);
  const jornada = save.jornadaActual;

  // ── Expiración silenciosa ──────────────────────────────────────────────────
  if (jornada - desde >= VIGENCIA_MEJORA) {
    const s = sinFlagsDoping(save);
    return agregarAviso(
      s,
      'Preparador físico',
      'Mejor lo dejamos acá',
      `El preparador apareció antes del entrenamiento con cara de pocos amigos y te dijo ` +
        `que "el ciclo terminó, menos rastros mejor". Agarró las cosas y se fue sin despedirse. ` +
        `Tres jugadores le preguntaron qué habían tomado exactamente. No respondió. ` +
        `El utilero cerró la heladera del predio con llave y tiro la llave. Nadie habla del tema.`,
    );
  }

  // ── Tirada de escándalo ────────────────────────────────────────────────────
  if (!rng.chance(PROB_ESCANDALO)) return save;

  const plantel = plantelDe(save);
  // Candidatos: los que más partidos jugaron (mayor exposición al análisis).
  const candidatos = [...plantel]
    .filter((j) => !j.suspendidoHasta)
    .sort((a, b) => b.statsTemporada.partidos - a.statsTemporada.partidos || a.id.localeCompare(b.id));

  const nSuspendidos = clamp(
    SUSPENDIDOS_MIN + Math.floor(rng.next() * (SUSPENDIDOS_MAX - SUSPENDIDOS_MIN + 1)),
    SUSPENDIDOS_MIN,
    Math.min(SUSPENDIDOS_MAX, candidatos.length),
  );
  const elegidos = candidatos.slice(0, nSuspendidos);
  const duracion = SUSPENSION_MIN + Math.floor(rng.next() * (SUSPENSION_MAX - SUSPENSION_MIN + 1));

  // Suspender y bajar forma de los implicados.
  let s = save;
  const jugs = { ...s.jugadores };
  for (const j of elegidos) {
    jugs[j.id] = { ...j, suspendidoHasta: jornada + duracion, forma: 20 };
  }
  s = { ...s, jugadores: jugs };

  // Multa: 15 % del presupuesto, mínimo MULTA_MINIMA_DOPING.
  const club = s.equipos[s.clubJugador];
  if (club) {
    const multa = Math.max(MULTA_MINIMA_DOPING, Math.round(club.presupuesto * PORCENTAJE_MULTA_DOPING));
    s = {
      ...s,
      equipos: {
        ...s.equipos,
        [s.clubJugador]: { ...club, presupuesto: club.presupuesto - multa },
      },
    };
  }

  // −30 relacionAfa, −10 moral plantel.
  const nuevaRelacion = clamp(Number(s.flags.relacionAfa ?? 50) - 30, 0, 100);
  s = conFlags(s, { relacionAfa: nuevaRelacion });
  s = modMoralPlantel(s, -10);

  // Marcar escándalo y limpiar flags de mejora.
  s = sinFlagsDoping(s);
  s = conFlags(s, { escandaloDoping: true });

  // Si el plantel quedó con menos de 11 disponibles, promover juveniles de cantera.
  s = asegurarOnceHabilitados(s);

  const nombresAfectados = elegidos.map((j) => j.nombre).join(', ');
  const multaTexto = club
    ? `$${Math.max(MULTA_MINIMA_DOPING, Math.round(club.presupuesto * PORCENTAJE_MULTA_DOPING)).toLocaleString('es-AR')}`
    : 'una suma importante';

  return agregarAviso(
    s,
    'AFA / Prensa',
    'Operativo antidóping: el escándalo llegó a los medios',
    `La AFA envió inspectores sin previo aviso. Los análisis de ${nombresAfectados} dieron ` +
      `positivo en sustancias no reglamentarias. La noticia la dio primero un portal deportivo ` +
      `antes de que la federación emitiera el comunicado oficial.\n\n` +
      `Consecuencias inmediatas: los jugadores implicados quedan suspendidos por ${duracion} ` +
      `fechas, el club recibe una multa de ${multaTexto} y la relación con la AFA se fue al piso. ` +
      `En el vestuario nadie habla, nadie pregunta, y todos se miran a los ojos con la misma ` +
      `cara de "¿y ahora?". La prensa va a estar en la puerta del predio mañana a las ocho.`,
  );
}

/**
 * Semilla del sorteo con el que se resuelve un evento de vestuario. Vive acá
 * (y no en el llamador) para que todos los que resuelven el mismo mensaje —el
 * gameStore y el simulador de temporada, que evalúa las opciones en seco antes
 * de elegir— obtengan exactamente el mismo resultado.
 */
export function seedResolucionVestuario(
  save: SaveGame,
  mensajeId: string,
  indiceOpcion: number,
): string {
  return `${save.seed}:${ETIQUETA_EVENTO}:resolucion:${mensajeId}:${indiceOpcion}`;
}

/**
 * Resuelve la decisión del DT sobre un evento de vestuario de la bandeja.
 * Idempotente: si el mensaje no existe, ya se resolvió o no es de vestuario,
 * devuelve el save sin cambios (el gameStore cae al resolver del catálogo).
 */
export function resolverEventoVestuario(
  save: SaveGame,
  mensajeId: string,
  indiceOpcion: number,
  rng: Rng,
): SaveGame {
  // La copia sin resolver: ids duplicados (saves viejos) no deben trabar la bandeja.
  const mensaje = save.bandejaEntrada.find((m) => m.id === mensajeId && !m.resuelto);
  if (!mensaje || !mensaje.vestuario) return save;
  if (indiceOpcion < 0 || indiceOpcion >= mensaje.opciones.length) return save;

  const evento = mensaje.vestuario;
  const resuelto =
    evento.tipo === 'sacalo-del-plantel'
      ? resolverSacalo(save, evento, indiceOpcion, rng)
      : evento.tipo === 'el-fiestero'
        ? resolverFiestero(save, evento, indiceOpcion, rng)
        : resolverPreparadorDudoso(save, evento, indiceOpcion, rng);

  return marcarResuelto(resuelto, mensajeId);
}
