// La placa de fin de temporada — el recuerdo que se comparte por WhatsApp.
//
// Cuando el DT cierra una temporada, el juego arma una postal con lo que pasó:
// el veredicto en grande, el récord, los logros, quién metió los goles y —lo
// que le da la gracia— dos oraciones que resumen cómo quedó el DT con sus
// jugadores y con la Casa Madre. Esa placa se dibuja después en un canvas
// (ui/resumen/dibujarPlaca.ts) y se comparte como imagen.
//
// Este módulo solo LEE el save y devuelve datos ya redactados: no toca flags,
// no simula nada. El único azar es el que elige entre variantes de la misma
// frase, y va con seed del save + temporada, así que la placa es la misma cada
// vez que se reabre.

import type { ResumenTemporada, SaveGame, TonoResumen } from '../domain/types';
import { crearRng, type Rng } from './rng';
import { relacionAfa } from './eventEngine';
import { calcularTabla, calcularTablaAnualLPF } from './tournamentEngine';
import { etiquetaFaseCopa, nombreCopa } from './copaEngine';

/** Elige una variante de frase con el rng determinista de la placa. */
function elegir(rng: Rng, opciones: string[]): string {
  return opciones[Math.min(opciones.length - 1, Math.floor(rng.next() * opciones.length))];
}

/** Nombre legible de una categoría a partir de su id de competición. */
export function etiquetaCategoria(id: string): string {
  if (id.includes('primera-nacional')) return 'Primera Nacional';
  if (id.includes('primera-division')) return 'Primera División';
  if (id.includes('primera-b-metro')) return 'Primera B Metropolitana';
  if (id.includes('primera-b')) return 'Primera B';
  if (id.includes('federal')) return 'Torneo Federal A';
  return 'el ascenso argentino';
}

// ── Las dos oraciones que le dan gracia a la placa ───────────────────────────

/**
 * Cómo quedó el DT con el plantel. La moral promedio del vestuario es el
 * termómetro: el mismo número que el motor usa para rendir en cancha.
 */
export function fraseVestuario(moralPromedio: number, rng: Rng): string {
  if (moralPromedio >= 82) {
    return elegir(rng, [
      'El plantel te haría un asado el lunes: se rompieron por vos los 12 meses.',
      'En el vestuario te aplauden cuando entrás. Once tipos que se tiran de cabeza.',
      'Los jugadores te bancan a muerte: si te vas, se van con vos.',
    ]);
  }
  if (moralPromedio >= 66) {
    return elegir(rng, [
      'Buen clima en el vestuario: hay confianza y se nota en la cancha.',
      'El plantel te sigue. No te idolatran, pero corren cuando se los pedís.',
      'Vestuario sano: se cargan entre ellos y nadie habla con los periodistas.',
    ]);
  }
  if (moralPromedio >= 50) {
    return elegir(rng, [
      'Relación de oficina con el plantel: se saludan, cumplen, no se abrazan.',
      'Con los jugadores hay respeto y poco más. Nadie se juega el puesto por vos.',
      'El vestuario te tolera: hacen lo justo y se van al vestuario primero.',
    ]);
  }
  if (moralPromedio >= 34) {
    return elegir(rng, [
      'El vestuario está frío: hay caras largas y charlas que se cortan cuando entrás.',
      'Los jugadores te miran de reojo. Alguno ya llamó a su representante.',
      'Clima espeso en el plantel: la práctica del martes se hizo en silencio.',
    ]);
  }
  return elegir(rng, [
    'El plantel te hizo la cruz: si entrás al vestuario, dejan de hablar.',
    'Los jugadores no te dirigen la palabra. El utilero es tu único amigo.',
    'Vestuario roto: la mitad del plantel firmaría tu salida con sangre.',
  ]);
}

/**
 * Cómo quedó el DT con la AFA. Misma escala que usa el matchEngine para sesgar
 * los fallos parejos (>=75 a favor, <=25 en contra): la placa lo cuenta en
 * criollo, sin mostrar el número.
 */
export function fraseAfa(relacion: number, rng: Rng): string {
  if (relacion >= 90) {
    return elegir(rng, [
      'En Viamonte te atienden al primer tono y el Chiqui te manda audios de 4 minutos.',
      'Sos amigo de la casa: los fallos parejos caen para tu lado y encima te invitan a los palcos.',
      'La AFA te adora. Si pedís un penal, te preguntan de qué color lo querés.',
    ]);
  }
  if (relacion >= 75) {
    return elegir(rng, [
      'Sos de la casa: los fallos parejos empezaron a caer de tu lado.',
      'Con la AFA estás para el asado: no pedís favores, pero llegan igual.',
      'En Viamonte te tienen en la lista corta de los que entienden cómo funciona esto.',
    ]);
  }
  if (relacion >= 60) {
    return elegir(rng, [
      'Buena onda con la AFA, sin favores: te saludan pero el estacionamiento lo pagás vos.',
      'Con la Casa Madre están cordiales. Un paso más y se nota en la cancha.',
      'La AFA te ve con buenos ojos, que no es lo mismo que verte con buenos árbitros.',
    ]);
  }
  if (relacion > 25) {
    return elegir(rng, [
      'Con la AFA ni fu ni fa: no te quieren ni te odian, directamente no existís.',
      'La Casa Madre no sabe tu nombre y a vos te viene bárbaro.',
      'Relación neutral con Viamonte: los árbitros no miran para ningún lado.',
    ]);
  }
  if (relacion > 15) {
    return elegir(rng, [
      'La AFA te tiene marcado: los fallos parejos ahora vienen todos en contra.',
      'En Viamonte no te perdonan lo que dijiste. Y te lo cobran los domingos.',
      'Con la Casa Madre estás en capilla: cada jugada dudosa es un tiro libre en contra.',
    ]);
  }
  return elegir(rng, [
    'El Chiqui te bloqueó: en Viamonte no te atiende ni el conmutador.',
    'La AFA te declaró enemigo público. Los árbitros lo saben y lo ejercen.',
    'Con la Casa Madre no hay vuelta atrás: te cobran hasta los saques de arco.',
  ]);
}

/** El remate del pie de la placa: cambia según cómo terminó el año. */
function remateDe(
  tono: TonoResumen,
  descensos: number,
  temporada: number,
  rng: Rng,
): string {
  if (tono === 'gloria') {
    return elegir(rng, [
      'En Quilmes ya están imprimiendo las remeras.',
      'La avenida Calchaquí cortada hasta las 4 de la mañana.',
      'Andá bajando el cuadro del living: hay que hacer lugar.',
      `${temporada}: el año que en el barrio no se va a olvidar más.`,
    ]);
  }
  if (tono === 'buena') {
    return elegir(rng, [
      'Estuvimos cerca. En Quilmes "cerca" también se festeja un rato.',
      'Faltó poquito. El año que viene la rompemos, como siempre.',
      'Buen año, DT. Pero el hincha quiere más y tiene razón.',
    ]);
  }
  if (tono === 'neutral') {
    return elegir(rng, [
      'Una temporada que no le va a hacer mal a nadie, empezando por el rival.',
      'Ni frío ni calor: el año más tibio desde que existe el termómetro.',
      'Del montón. Pero seguimos en la categoría, que ya es un logro acá.',
    ]);
  }
  return elegir(rng, [
    `Descenso número ${descensos} en la historia del club. Un clásico.`,
    'La bruja de Quilmes tenía razón y encima cobró por adelantado.',
    'Año para el olvido. Guardá esta imagen igual: el hincha no elige cuándo sufrir.',
    'Tocamos fondo. La buena noticia es que desde acá solo se puede subir.',
  ]);
}

// ── Armado del resumen ───────────────────────────────────────────────────────

export interface OpcionesResumen {
  /** Competición donde Quilmes jugó la temporada (id ANTES del ascenso/descenso). */
  compId: string;
  ascendio: boolean;
  descendio: boolean;
}

/**
 * Construye la placa de la temporada que acaba de cerrar.
 *
 * IMPORTANTE: hay que llamarla con el save YA resuelto (campeones y palmarés
 * registrados) pero ANTES de `avanzarTemporada`, que borra los partidos y
 * resetea las estadísticas de los jugadores.
 */
export function construirResumenTemporada(
  save: SaveGame,
  { compId, ascendio, descendio }: OpcionesResumen,
): ResumenTemporada {
  const rng = crearRng(`${save.seed}:resumen:${save.temporadaActual}`);
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  const comp = save.competiciones[compId];
  const temporada = save.temporadaActual;

  // ── Récord: TODOS los partidos jugados en la temporada (liga, playoffs,
  // Reducido y copa internacional). El save trae solo los de este año: el
  // rollover regenera el fixture.
  let pj = 0, pg = 0, pe = 0, pp = 0, gf = 0, gc = 0;
  for (const p of Object.values(save.partidos)) {
    if (!p.jugado) continue;
    const esLocal = p.localId === quilmesId;
    const esVisitante = p.visitanteId === quilmesId;
    if (!esLocal && !esVisitante) continue;
    const propios = esLocal ? p.golesLocal : p.golesVisitante;
    const ajenos = esLocal ? p.golesVisitante : p.golesLocal;
    pj++;
    gf += propios;
    gc += ajenos;
    if (propios > ajenos) pg++;
    else if (propios === ajenos) pe++;
    else pp++;
  }

  // ── Posición final en el torneo local ──────────────────────────────────────
  let posicion: number | null = null;
  let contextoPosicion = '';
  if (comp) {
    const partidosComp = Object.values(save.partidos).filter(
      (p) => p.competicionId === comp.id && p.fecha < 999,
    );
    const rngTabla = crearRng(`${save.seed}:resumen-tabla:${temporada}`);
    const esLPF = comp.formato === 'apertura-clausura';
    const tabla = esLPF
      ? calcularTablaAnualLPF(comp, partidosComp, rngTabla)
      : calcularTabla(comp, partidosComp, rngTabla);
    const fila = tabla.find((f) => f.equipoId === quilmesId);
    if (fila) {
      posicion = fila.posicion;
      contextoPosicion = esLPF
        ? 'en la tabla anual'
        : (comp.zonaEquipos?.length ?? 0) > 1
        ? 'en su zona'
        : 'en la tabla';
    }
  }

  // ── Logros: lo que quedó escrito en la historia esta temporada ─────────────
  const logros: string[] = [];
  const copa = save.copaInternacional;
  const copaDeEsteAño = copa && copa.temporada === temporada ? copa : null;
  if (copaDeEsteAño?.campeonMundo) logros.push('CAMPEÓN DEL MUNDO — Copa Intercontinental');
  if (copaDeEsteAño?.campeonCopa) {
    logros.push(`CAMPEÓN DE LA ${nombreCopa(copaDeEsteAño.tipo).toUpperCase()}`);
  }
  const titulos = (save.campeonesHistoricos ?? []).filter(
    (c) => c.temporada === temporada && c.equipoId === quilmesId,
  );
  for (const t of titulos) {
    if (t.tipo === 'apertura') logros.push('Campeón del Torneo Apertura');
    else if (t.tipo === 'clausura') logros.push('Campeón del Torneo Clausura');
    else if (t.tipo === 'liga') logros.push('Campeón de la Liga');
    else if (t.tipo === 'copa') continue; // ya listado arriba
    else logros.push(`Campeón — ${t.competicionNombre}`);
  }
  if (ascendio) {
    logros.push(`ASCENSO a ${etiquetaCategoria(club?.categoriaActual ?? '')}`);
  }
  if (descendio) {
    logros.push(`Descenso a ${etiquetaCategoria(club?.categoriaActual ?? '')}`);
  }
  if (copaDeEsteAño && !copaDeEsteAño.campeonCopa && copaDeEsteAño.eliminadoEn) {
    logros.push(
      `${nombreCopa(copaDeEsteAño.tipo)}: hasta ${etiquetaFaseCopa(copaDeEsteAño.eliminadoEn).toLowerCase()}`,
    );
  }
  if (logros.length === 0 && posicion !== null) {
    logros.push(`${posicion}° ${contextoPosicion} — sin títulos, sin sustos`);
  }

  // ── Goleador del plantel ───────────────────────────────────────────────────
  const plantel = (club?.jugadores ?? [])
    .map((id) => save.jugadores[id])
    .filter((j) => Boolean(j));
  const artillero = plantel
    .slice()
    .sort((a, b) => (b.statsTemporada?.goles ?? 0) - (a.statsTemporada?.goles ?? 0))[0];
  const goleador =
    artillero && (artillero.statsTemporada?.goles ?? 0) > 0
      ? { nombre: artillero.nombre, goles: artillero.statsTemporada.goles }
      : null;

  // ── Veredicto y tono ───────────────────────────────────────────────────────
  let veredicto: string;
  let tono: TonoResumen;
  if (copaDeEsteAño?.campeonMundo) {
    veredicto = '¡CAMPEONES DEL MUNDO!';
    tono = 'gloria';
  } else if (copaDeEsteAño?.campeonCopa) {
    veredicto =
      copaDeEsteAño.tipo === 'libertadores' ? '¡LA GLORIA ETERNA!' : '¡COPA A LA VITRINA!';
    tono = 'gloria';
  } else if (ascendio) {
    veredicto = '¡ASCENSO!';
    tono = 'gloria';
  } else if (titulos.length > 0) {
    veredicto = '¡CAMPEONES!';
    tono = 'gloria';
  } else if (descendio) {
    veredicto = 'DESCENSO';
    tono = 'desastre';
  } else if (posicion !== null && posicion <= 3) {
    veredicto = 'CASI, CASI';
    tono = 'buena';
  } else if (posicion !== null && posicion <= 8) {
    veredicto = 'AÑO DIGNO';
    tono = 'neutral';
  } else {
    veredicto = 'AÑO PARA OLVIDAR';
    tono = 'desastre';
  }

  // ── Las dos oraciones ──────────────────────────────────────────────────────
  const moralPromedio =
    plantel.length > 0
      ? plantel.reduce((acc, j) => acc + (j.moral ?? 50), 0) / plantel.length
      : 50;
  const descensos = Number(save.flags.descensosHistoricos ?? 12);

  const titulosGanados = (save.campeonesHistoricos ?? []).filter((c) => c.equipoId === quilmesId);
  return {
    temporada,
    club: club?.nombre ?? 'Quilmes Atlético Club',
    categoria: comp?.nombre ?? etiquetaCategoria(compId),
    posicion,
    contextoPosicion,
    pj, pg, pe, pp, gf, gc,
    veredicto,
    tono,
    logros: logros.slice(0, 4),
    goleador,
    fraseVestuario: fraseVestuario(moralPromedio, rng),
    fraseAfa: fraseAfa(relacionAfa(save), rng),
    remate: remateDe(tono, descensos, temporada, rng),
    palmares: {
      locales: titulosGanados.filter((c) => c.tipo === 'apertura' || c.tipo === 'clausura').length,
      internacionales: titulosGanados.filter(
        (c) => c.tipo === 'copa' && c.competicionNombre !== 'Copa Intercontinental',
      ).length,
      mundiales: titulosGanados.filter((c) => c.competicionNombre === 'Copa Intercontinental').length,
    },
  };
}
