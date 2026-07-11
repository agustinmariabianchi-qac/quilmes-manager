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
} from '../domain/types';
import type { Rng } from './rng';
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
    case 'mitadDeTorneo': {
      const mitad = Math.floor(contexto.jornadasTotales / 2);
      if (contexto.jornada !== mitad) return false;
      // La tirada solo se consume cuando estamos en la mitad → determinismo estable.
      return c.probabilidad === undefined ? true : contexto.rng.chance(c.probabilidad);
    }
    case 'probabilidadPorTemporada':
      return contexto.rng.chance(c.probabilidad ?? c.valor ?? 0);
    default:
      return false;
  }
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

    const dispara = evento.disparadores.some((c) => condicionSeCumple(c, save, contexto));
    if (!dispara) continue;

    const efectosInmediatos: EfectoEvento[] = [];
    let cuerpoMensaje = evento.cuerpoMensaje;

    // Evento-impuesto (sin opciones): se elige una variante al azar y se aplica ya.
    if (evento.variantesImpuesto && evento.variantesImpuesto.length > 0) {
      const variante = contexto.rng.pick(evento.variantesImpuesto);
      cuerpoMensaje = variante.cuerpoMensaje;
      efectosInmediatos.push(...variante.efectos);
    }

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
        jugadores[id] = { ...j, moral: clamp(j.moral + delta, 0, 100) };
      }
      return { ...save, jugadores };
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
  const mensaje = save.bandejaEntrada.find((m) => m.id === mensajeId);
  if (!mensaje || mensaje.resuelto) return save;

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
