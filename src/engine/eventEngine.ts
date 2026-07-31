// Motor de eventos — GDD §9.
// Función pura: sin React, sin Zustand. Evalúa los eventos declarativos de
// data/events/events.json y aplica sus efectos sobre el save. Los efectos solo
// tocan flags, finanzas y Competicion.reglas: el resto del juego (en especial el
// matchEngine) lee esas flags como modificadores. Cero acoplamiento.

import type {
  CondicionDisparador,
  DefinicionEvento,
  DispararEvento,
  EfectoEvento,
  MensajeInbox,
  OpcionInbox,
  Partido,
  ReglasCompeticion,
  SaveGame,
  VarianteImpuesto,
} from '../domain/types';
import type { Rng } from './rng';
import { calcularTabla } from './tournamentEngine';
import eventosJson from '../../data/events/events.json';

/** Catálogo de eventos cargado del JSON (viaja en el bundle, igual que los datos). */
export const EVENTOS = eventosJson as unknown as DefinicionEvento[];

export interface ContextoEvento {
  /** Jornada recién jugada. */
  jornada: number;
  /** Total de jornadas de la competición del jugador. */
  jornadasTotales: number;
  /** RNG seedeado para los disparadores probabilísticos y la elección de variante. */
  rng: Rng;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Clave de flag que marca un evento `unaVezPorPartida` como ya consumido. */
function claveConsumido(eventoId: string): string {
  return `evento:${eventoId}:consumido`;
}

/** Peso de una variante-impuesto según la relación con la AFA (GDD §9). */
function pesoVariante(variante: VarianteImpuesto, relacion: number): number {
  if (relacion >= UMBRAL_AFA_ALTA) return variante.tono === 'favorable' ? 2 : 1;
  if (relacion <= UMBRAL_AFA_BAJA) return variante.tono === 'desfavorable' ? 2 : 1;
  return 1;
}

/**
 * Elige una variante-impuesto ponderada por la relación con la AFA. En la
 * zona neutral (o sin ninguna variante con `tono`) los pesos son todos 1: se
 * usa `rng.pick` directo, sin consumir ninguna tirada extra ni cambiar el
 * resultado de saves existentes (determinismo, GDD §9).
 */
function elegirVarianteImpuesto(
  variantes: VarianteImpuesto[],
  relacion: number,
  rng: Rng,
): VarianteImpuesto {
  const pesos = variantes.map((v) => pesoVariante(v, relacion));
  if (pesos.every((p) => p === 1)) return rng.pick(variantes);
  const pool: VarianteImpuesto[] = [];
  variantes.forEach((v, i) => {
    for (let n = 0; n < pesos[i]; n++) pool.push(v);
  });
  return rng.pick(pool);
}

/**
 * Descensos históricos del club: Quilmes arranca toda partida con 12 (récord
 * real del fútbol argentino). La flag solo existe si el jugador sumó el 13°.
 */
export function descensosHistoricos(save: SaveGame): number {
  return Number(save.flags.descensosHistoricos ?? 12);
}

/** Corte de relación con la AFA a partir del cual el matchEngine y el sorteo
 * de variantes AFA empiezan a sesgar a favor (>=) o en contra (<=). Zona
 * neutral amplia entre ambos: la mayoría de las partidas nunca la sienten. */
export const UMBRAL_AFA_ALTA = 75;
export const UMBRAL_AFA_BAJA = 25;

/**
 * Relación con la AFA (GDD §9): 0-100, arranca neutral (50) y se mueve con
 * decisiones del DT ante eventos de la AFA. Opaca para la UI (texto
 * cualitativo, nunca el número).
 */
export function relacionAfa(save: SaveGame): number {
  return Number(save.flags.relacionAfa ?? 50);
}

/**
 * Relación con la HINCHADA (GDD §9): la tercera pata del triángulo del DT,
 * junto con el vestuario (moral) y Viamonte (relacionAfa). 0-100, arranca
 * neutral (50). Sube cuando el DT se planta contra la AFA, gana partidos o
 * habla para la tribuna; baja cuando acompaña a la Casa Madre, pierde o le
 * echa la culpa a la gente. Igual que la AFA: opaca, nunca se muestra el
 * número.
 *
 * Llevarse bien con los tres a la vez es imposible por diseño: casi toda
 * decisión que suma en un lado resta en otro.
 */
export function relacionHinchada(save: SaveGame): number {
  return Number(save.flags.relacionHinchada ?? 50);
}

/** Cortes de humor de la tribuna donde el efecto se empieza a sentir en la cancha. */
export const UMBRAL_HINCHADA_ALTA = 70;
export const UMBRAL_HINCHADA_BAJA = 30;

/**
 * Rendimientos decrecientes de la moral: cuanto más arriba está el plantel, más
 * caro es seguir subiéndolo (un vestuario eufórico ya no se emociona con otra
 * frase linda en conferencia). Las bajadas pegan siempre completas.
 */
function deltaMoralEfectivo(moralActual: number, delta: number): number {
  if (delta <= 0) return delta;
  if (moralActual >= 85) return delta * 0.35;
  if (moralActual >= 75) return delta * 0.65;
  return delta;
}

/**
 * true si la categoría donde juega el club TIENE a dónde ascender. En Primera
 * División no hay categoría superior (ni reglas de ascenso), así que todo lo que
 * cuelga de "temporadas sin ascender" —empezando por la bruja, que cobra por un
 * ascenso— no tiene sentido ahí: el DT campeón no necesita un trabajito para
 * subir a ningún lado.
 */
export function puedeAscender(save: SaveGame): boolean {
  const comp = save.competiciones[save.equipos[save.clubJugador]?.categoriaActual ?? ''];
  if (!comp) return false;
  return Boolean(comp.ascenderA) || comp.reglas.ascensos.length > 0;
}

/** Evalúa una condición de disparo contra el estado del save y el contexto. */
function condicionSeCumple(
  c: CondicionDisparador,
  save: SaveGame,
  contexto: ContextoEvento,
): boolean {
  // flagRequerida es compuerta AND sobre cualquier tipo (para 'flag' es la condición misma).
  if (c.flagRequerida && !save.flags[c.flagRequerida]) return false;

  switch (c.tipo) {
    case 'temporadasSinAscender':
      // Sin categoría superior no hay "sequía de ascensos" que valga: en Primera
      // este disparador queda mudo (si no, la bruja aparece a pedir plata para
      // ascender justo después de salir campeón).
      if (!puedeAscender(save)) return false;
      return Number(save.flags.temporadasSinAscender ?? 0) >= (c.valor ?? 0);
    case 'finalesPerdidas':
      return Number(save.flags.finalesPerdidas ?? 0) >= (c.valor ?? 0);
    case 'flag':
      return !!c.flagRequerida;
    case 'jornadaExacta':
      return contexto.jornada === c.valor;
    case 'proximoRivalClasico': {
      const clubId = save.clubJugador;
      const compId = save.equipos[clubId]?.categoriaActual;
      const proxima = contexto.jornada + 1;
      const partido = Object.values(save.partidos).find(
        (p) =>
          p.competicionId === compId &&
          p.fecha === proxima &&
          !p.jugado &&
          (p.localId === clubId || p.visitanteId === clubId),
      );
      if (!partido) return false;
      const rivalId = partido.localId === clubId ? partido.visitanteId : partido.localId;
      if (!(c.rivales ?? []).includes(rivalId)) return false;
      return c.probabilidad === undefined ? true : contexto.rng.chance(c.probabilidad);
    }
    case 'zonaDescenso': {
      // Recta final del torneo (últimas `valor` jornadas, fuera de fechas
      // especiales 999+) con el club del jugador metido en la zona roja de su
      // tabla. Aproximación honesta para promedios/zonas: bottom-N de la tabla
      // del grupo del jugador, con N = total de descensos de las reglas.
      const margen = c.valor ?? 4;
      if (
        contexto.jornadasTotales <= 0 ||
        contexto.jornada > contexto.jornadasTotales ||
        contexto.jornada < contexto.jornadasTotales - margen
      ) {
        return false;
      }
      const clubId = save.clubJugador;
      const comp = save.competiciones[save.equipos[clubId]?.categoriaActual ?? ''];
      if (!comp) return false;
      const nDescienden = comp.reglas.descensos.reduce((s, r) => s + r.cantidad, 0);
      if (nDescienden <= 0) return false;
      const partidosLiga = Object.values(save.partidos).filter(
        (p) => p.competicionId === comp.id && p.jugado && p.fecha < 999,
      );
      const tabla = calcularTabla(comp, partidosLiga, contexto.rng);
      const filaJugador = tabla.find((f) => f.equipoId === clubId);
      if (!filaJugador) return false;
      const grupo = tabla.filter((f) => f.zona === filaJugador.zona);
      const pos = grupo.findIndex((f) => f.equipoId === clubId);
      if (pos < grupo.length - nDescienden) return false;
      return c.probabilidad === undefined ? true : contexto.rng.chance(c.probabilidad);
    }
    case 'mitadDeTorneo': {
      const mitad = Math.floor(contexto.jornadasTotales / 2);
      if (contexto.jornada !== mitad) return false;
      // La tirada solo se consume cuando estamos en la mitad → determinismo estable.
      return c.probabilidad === undefined ? true : contexto.rng.chance(c.probabilidad);
    }
    case 'probabilidadPorTemporada':
      return contexto.rng.chance(c.probabilidad ?? c.valor ?? 0);
    case 'relacionAfaBaja':
      return relacionAfa(save) <= (c.valor ?? 15);
    case 'relacionAfaAlta':
      return relacionAfa(save) >= (c.valor ?? 90);
    case 'rachaVictorias': {
      // Racha de victorias en curso del club del jugador (todas las competencias,
      // igual que la que miran la hinchada y la radio en mensajesEngine).
      const clubId = save.clubJugador;
      const jugados = Object.values(save.partidos)
        .filter((p) => p.jugado && (p.localId === clubId || p.visitanteId === clubId))
        .sort((a, b) => a.fecha - b.fecha);
      let racha = 0;
      for (let i = jugados.length - 1; i >= 0; i--) {
        const p = jugados[i];
        const esLocal = p.localId === clubId;
        const gf = esLocal ? p.golesLocal : p.golesVisitante;
        const gc = esLocal ? p.golesVisitante : p.golesLocal;
        if (gf > gc) racha++;
        else break;
      }
      if (racha < (c.valor ?? 3)) return false;
      // La tirada solo se consume con la racha ya cumplida → determinismo estable.
      return c.probabilidad === undefined ? true : contexto.rng.chance(c.probabilidad);
    }
    default:
      return false;
  }
}

/**
 * Mensajes de la bandeja que esperan una decisión del DT: no resueltos y con
 * opciones (evento del catálogo o de vestuario) o con una oferta del exterior.
 * Es la fuente única que usan el escritorio y el gameStore para frenar el
 * avance de jornada hasta que el jugador decida.
 */
export function decisionesPendientes(save: SaveGame): MensajeInbox[] {
  return save.bandejaEntrada.filter(
    (m) => !m.resuelto && (m.opciones.length > 0 || Boolean(m.oferta)),
  );
}

/** true si el evento ya tiene un mensaje sin resolver esperando en la bandeja. */
function tieneDecisionAbierta(save: SaveGame, eventoId: string): boolean {
  return save.bandejaEntrada.some(
    (m) => !m.resuelto && m.opciones.some((o) => o.eventoId === eventoId),
  );
}

/**
 * Recorre el catálogo y devuelve los eventos que disparan en este contexto.
 * Puede devolver 0, 1 o más. No muta el save: solo describe qué disparó, con
 * los efectos inmediatos (variante de impuesto + marca de consumido) ya resueltos.
 */
export function evaluarEventos(save: SaveGame, contexto: ContextoEvento): DispararEvento[] {
  const disparos: DispararEvento[] = [];

  for (const evento of EVENTOS) {
    if (evento.unaVezPorPartida && save.flags[claveConsumido(evento.id)]) continue;
    // Un evento repetible (papelitos, aniversario) no se apila: mientras su
    // mensaje anterior siga sin decidirse, no vuelve a disparar.
    if (evento.opciones.length > 0 && tieneDecisionAbierta(save, evento.id)) continue;

    const dispara = evento.disparadores.some((c) => condicionSeCumple(c, save, contexto));
    if (!dispara) continue;

    const efectosInmediatos: EfectoEvento[] = [...(evento.efectosAlDisparar ?? [])];
    let cuerpoMensaje = evento.cuerpoMensaje;

    // Evento-impuesto (sin opciones): se elige una variante al azar y se aplica ya.
    // Ponderada por la relación con la AFA (GDD §9): relación alta favorece las
    // variantes 'favorable', relación baja las 'desfavorable'.
    if (evento.variantesImpuesto && evento.variantesImpuesto.length > 0) {
      const variante = elegirVarianteImpuesto(
        evento.variantesImpuesto,
        relacionAfa(save),
        contexto.rng,
      );
      cuerpoMensaje = variante.cuerpoMensaje;
      efectosInmediatos.push(...variante.efectos);
    }

    // Tokens dinámicos del catálogo: el contador de descensos históricos y el
    // rival del partido que dejó el arbitraje en discusión (lo escribe el
    // afaEngine en la flag antes de esta pasada).
    cuerpoMensaje = cuerpoMensaje
      .replaceAll('{descensosHistoricos}', String(descensosHistoricos(save)))
      .replaceAll(
        '{rivalPolemica}',
        String(save.flags.polemicaArbitralRival ?? 'el rival'),
      );

    if (evento.unaVezPorPartida) {
      efectosInmediatos.push({ tipo: 'setFlag', flag: claveConsumido(evento.id), valor: true });
    }

    const opciones: OpcionInbox[] = evento.opciones.map((o, i) => ({
      etiqueta: o.etiqueta,
      eventoId: evento.id,
      indiceOpcion: i,
    }));

    disparos.push({
      eventoId: evento.id,
      titulo: evento.titulo,
      remitente: evento.remitente,
      cuerpoMensaje,
      opciones,
      efectosInmediatos,
    });
  }

  return disparos;
}

/**
 * Aplica un único efecto sobre el save y devuelve uno nuevo (no muta el original).
 * Los efectos solo tocan flags, finanzas, moral del plantel propio, la config de
 * la competición vigente o la bandeja de entrada.
 */
export function aplicarEfecto(save: SaveGame, efecto: EfectoEvento): SaveGame {
  switch (efecto.tipo) {
    case 'setFlag': {
      if (!efecto.flag) return save;
      return { ...save, flags: { ...save.flags, [efecto.flag]: efecto.valor ?? true } };
    }

    case 'modPresupuesto': {
      const club = save.equipos[save.clubJugador];
      if (!club || !efecto.delta) return save;
      return {
        ...save,
        equipos: {
          ...save.equipos,
          [save.clubJugador]: { ...club, presupuesto: club.presupuesto + efecto.delta },
        },
      };
    }

    case 'modMoralPlantel': {
      const club = save.equipos[save.clubJugador];
      const delta = efecto.delta ?? 0;
      if (!club || delta === 0) return save;
      const jugadores = { ...save.jugadores };
      for (const id of club.jugadores) {
        const j = jugadores[id];
        if (!j) continue;
        const efectivo = deltaMoralEfectivo(j.moral, delta);
        jugadores[id] = { ...j, moral: clamp(Math.round(j.moral + efectivo), 0, 100) };
      }
      return { ...save, jugadores };
    }

    case 'modRelacionAfa': {
      const delta = efecto.delta ?? 0;
      if (delta === 0) return save;
      const nueva = clamp(relacionAfa(save) + delta, 0, 100);
      return { ...save, flags: { ...save.flags, relacionAfa: nueva } };
    }

    case 'modRelacionHinchada': {
      const delta = efecto.delta ?? 0;
      if (delta === 0) return save;
      const nueva = clamp(relacionHinchada(save) + delta, 0, 100);
      return { ...save, flags: { ...save.flags, relacionHinchada: nueva } };
    }

    case 'modConfigCompeticion': {
      const cambio = efecto.cambioConfig;
      if (!cambio) return save;
      const compId =
        save.equipos[save.clubJugador]?.categoriaActual ?? Object.keys(save.competiciones)[0];
      const comp = save.competiciones[compId];
      if (!comp) return save;

      let reglas: ReglasCompeticion = { ...comp.reglas };
      let cantidadEquipos = comp.cantidadEquipos;
      let compFlags = { ...(comp.flags ?? {}) };

      if (cambio.suspenderDescensos) {
        reglas = { ...reglas, descensos: [] };
      }
      if (cambio.soloUnAscenso) {
        reglas = {
          ...reglas,
          ascensos: [
            { tipo: 'directo', cantidad: 1, descripcion: 'Asciende solo el campeón (resolución AFA)' },
          ],
        };
      }
      if (cambio.nuevoCriterioDesempate) {
        reglas = { ...reglas, criteriosDesempate: cambio.nuevoCriterioDesempate };
      }
      if (cambio.ampliarCategoria) {
        cantidadEquipos += cambio.ampliarCategoria;
      }
      if (cambio.ascensoDirectoPorZona !== undefined) {
        const nZonas = comp.zonaEquipos?.length ?? 1;
        reglas = {
          ...reglas,
          ascensos: [
            {
              tipo: 'directo',
              cantidad: cambio.ascensoDirectoPorZona * nZonas,
              descripcion: `${cambio.ascensoDirectoPorZona} ascenso(s) directo(s) por zona (AFA)`,
            },
          ],
        };
      }
      if (cambio.nuevoSistemaDescenso) {
        reglas = { ...reglas, descensos: cambio.nuevoSistemaDescenso };
      }
      if (cambio.golVisitanteDobleReducido) {
        compFlags = { ...compFlags, golVisitanteDobleReducido: true };
      }

      return {
        ...save,
        competiciones: {
          ...save.competiciones,
          [compId]: { ...comp, reglas, cantidadEquipos, flags: compFlags },
        },
      };
    }

    case 'mostrarMensaje': {
      const mensaje: MensajeInbox = {
        id: `msg-${save.temporadaActual}-${save.jornadaActual}-${save.bandejaEntrada.length}`,
        temporada: save.temporadaActual,
        jornada: save.jornadaActual,
        remitente: efecto.remitente ?? 'Directivos',
        titulo: efecto.titulo ?? 'Mensaje',
        cuerpo: efecto.cuerpo ?? '',
        leido: false,
        resuelto: true,
        opciones: [],
      };
      return { ...save, bandejaEntrada: [...save.bandejaEntrada, mensaje] };
    }

    default:
      return save;
  }
}

/** Construye el MensajeInbox de un evento que disparó (con sus opciones, si tiene). */
export function crearMensajeDesdeEvento(disparo: DispararEvento, save: SaveGame): MensajeInbox {
  return {
    id: `evt-${disparo.eventoId}-${save.temporadaActual}-${save.jornadaActual}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente: disparo.remitente,
    titulo: disparo.titulo,
    cuerpo: disparo.cuerpoMensaje,
    leido: false,
    // Un evento-impuesto (sin opciones) ya queda resuelto: no espera decisión.
    resuelto: disparo.opciones.length === 0,
    opciones: disparo.opciones,
  };
}

/**
 * Resuelve la elección del jugador sobre un mensaje: aplica todos los efectos de
 * la opción elegida y marca el mensaje como resuelto/leído. Idempotente: si el
 * mensaje no existe o ya está resuelto, devuelve el save sin cambios.
 */
export function resolverElegirOpcion(
  save: SaveGame,
  mensajeId: string,
  indiceOpcion: number,
): SaveGame {
  // Buscar la copia SIN resolver: saves viejos pueden tener el mismo id
  // duplicado (evento re-disparado en la misma jornada) y quedarse trabados si
  // solo se mira la primera. El map de abajo resuelve todas las copias del id.
  const mensaje = save.bandejaEntrada.find((m) => m.id === mensajeId && !m.resuelto);
  if (!mensaje) return save;

  const opcionInbox = mensaje.opciones[indiceOpcion];
  if (!opcionInbox) return save;

  const definicion = EVENTOS.find((e) => e.id === opcionInbox.eventoId);
  const opcionDef = definicion?.opciones[opcionInbox.indiceOpcion];

  let nuevo = save;
  for (const efecto of opcionDef?.efectos ?? []) {
    nuevo = aplicarEfecto(nuevo, efecto);
  }

  return {
    ...nuevo,
    bandejaEntrada: nuevo.bandejaEntrada.map((m) =>
      m.id === mensajeId ? { ...m, resuelto: true, leido: true } : m,
    ),
  };
}

/**
 * Resuelve el "operativo papelitos" (evento operativo-papelitos) con el resultado
 * del partido recién jugado por el club del jugador: la flag se setea la jornada
 * previa al clásico y acá se consume. Ganar con recibimiento levanta al plantel;
 * perder después de semejante gasto lo paga la moral (y la prensa no perdona).
 * Sin la flag, devuelve el save sin cambios.
 */
/** Id del clásico rival de la ciudad (Argentino de Quilmes, el "Mate"). */
const ARGENTINO_DE_QUILMES = 'argentino-quilmes';

/**
 * Resuelve el "clásico fantasma" (evento el-clasico-fantasma): la flag se setea
 * en la previa del primer Quilmes–Argentino de Quilmes desde 1981 y acá se
 * consume con el resultado. La apuesta emocional es más fuerte que la de un
 * clásico normal: moral ±12. Solo se consume si el partido jugado es realmente
 * contra Argentino (si se cruzó otra fecha en el medio, la flag espera).
 */
export function resolverClasicoFantasma(save: SaveGame, partido: Partido): SaveGame {
  if (!save.flags.clasicoFantasma) return save;

  const clubId = save.clubJugador;
  const rivalId = partido.localId === clubId ? partido.visitanteId : partido.localId;
  if (rivalId !== ARGENTINO_DE_QUILMES) return save;

  const esLocal = partido.localId === clubId;
  const golesFavor = esLocal ? partido.golesLocal : partido.golesVisitante;
  const golesContra = esLocal ? partido.golesVisitante : partido.golesLocal;

  const flags = { ...save.flags };
  delete flags.clasicoFantasma;
  let nuevo: SaveGame = { ...save, flags };

  if (golesFavor > golesContra) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: 12 });
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'La Hinchada',
      titulo: 'La ciudad volvió a ser nuestra',
      cuerpo:
        '45 años esperamos este partido y lo ganamos. El club que fundaron los ingleses en 1887 ' +
        'le volvió a ganar al primer club criollo, como en los tiempos en que la ciudad entera se ' +
        'paraba para verlo. Los que estuvieron en el 81 lloraban; los que nacieron después, también. ' +
        'Hay clásicos que valen una temporada, DT. Este valía una vida.',
    });
  } else if (golesFavor === golesContra) {
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'Prensa',
      titulo: 'El clásico volvió y quedó sin dueño',
      cuerpo:
        'Después de 45 años, el clásico de la ciudad terminó en tablas. El decano de los ingleses y ' +
        'el decano de los criollos se repartieron los puntos y la vereda: nadie quiso perder lo que ' +
        'esperó toda una vida. La ciudad ya cuenta los días para la revancha.',
    });
  } else {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: -12 });
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'Prensa',
      titulo: 'El Mate se quedó con la ciudad',
      cuerpo:
        'Dolor histórico: el primer clásico de la ciudad en 45 años quedó para Argentino de Quilmes, ' +
        'el club criollo que nació en 1899 para jugarle de igual a igual a los ingleses. En la mitad ' +
        'celeste del partido no se habla. Esta herida no la cura la próxima fecha, DT: la cura la revancha.',
    });
  }

  return nuevo;
}

export function resolverOperativoPapelitos(save: SaveGame, partido: Partido): SaveGame {
  if (!save.flags.operativoPapelitos) return save;

  const clubId = save.clubJugador;
  const esLocal = partido.localId === clubId;
  const golesFavor = esLocal ? partido.golesLocal : partido.golesVisitante;
  const golesContra = esLocal ? partido.golesVisitante : partido.golesLocal;

  const flags = { ...save.flags };
  delete flags.operativoPapelitos;
  let nuevo: SaveGame = { ...save, flags };

  if (golesFavor > golesContra) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: 8 });
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'Peña Cervecera',
      titulo: 'Una nube blanca sobre la cancha',
      cuerpo:
        'La salida del equipo fue una nube de papelitos que tapó el cielo, como aquella tarde del 61. ' +
        'Y encima ganamos el clásico. Los más veteranos de la peña juran que se les piantó un lagrimón. ' +
        'Valió cada peso, DT.',
    });
  } else if (golesFavor === golesContra) {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: 2 });
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'Peña Cervecera',
      titulo: 'Papelitos y sabor a poco',
      cuerpo:
        'El recibimiento fue de Primera, el resultado apenas de mitad de tabla. ' +
        'La fiesta en la tribuna la hicimos igual: eso no nos lo saca nadie.',
    });
  } else {
    nuevo = aplicarEfecto(nuevo, { tipo: 'modMoralPlantel', delta: -5 });
    nuevo = aplicarEfecto(nuevo, {
      tipo: 'mostrarMensaje',
      remitente: 'Prensa',
      titulo: '¿Cuánto salió el papelito?',
      cuerpo:
        'En la radio se preguntan si el club está para financiar recibimientos históricos ' +
        'cuando el equipo no puede ganar un clásico. "Mucho papel, poco fútbol", tituló un diario ' +
        'de la zona sur. En el vestuario dolió.',
    });
  }

  return nuevo;
}
