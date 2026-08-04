// Motor de transferencias — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Jugador, SaveGame } from '../domain/types';
import type { Rng } from './rng';
import { esEquipoExterior } from '../domain/categorias';

/** Prefijo de categoría de los equipos de Primera (cargados solo para consulta/mercado). */
const PREFIJO_PRIMERA = 'primera-division';

function esEquipoPrimera(categoriaActual: string | undefined): boolean {
  return (categoriaActual ?? '').startsWith(PREFIJO_PRIMERA);
}

export interface OfertaIA {
  jugadorId: string;
  equipoOfertanteId: string;
  monto: number;
}

/**
 * La IA genera ofertas DOMÉSTICAS (argentinas) por jugadores de Quilmes.
 * ~15 % de probabilidad por jugador por llamada.
 * Monto: 80-120 % del valorMercado, redondeado a miles.
 *
 * Las ofertas grandes del exterior (por tier, con Aceptar/Rechazar en la
 * bandeja) viven aparte en exteriorEngine.generarOfertasExterior (Sesión 5):
 * son otro flujo de UX (llegan como noticia, no se "escuchan" en el mercado) y
 * otra escala de montos, así que no se unifican con este motor doméstico.
 */
export function generarOfertasIA(save: SaveGame, rng: Rng): OfertaIA[] {
  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  if (!club) return [];

  // Ofertantes plausibles: rivales de la MISMA categoría que Quilmes o de Primera
  // (que mira hacia abajo para reforzarse). Se excluye el exterior — su compra
  // realista por tier llega en generarOfertasExterior — y también clubes de otras
  // categorías argentinas (un Primera B no puja por una figura del Nacional).
  // Sin esta acotación las ofertas eran de cualquiera al azar (PLAN-EXTERIOR §3, R3).
  const catQuilmes = club.categoriaActual;
  const equiposRivales = Object.keys(save.equipos).filter((id) => {
    if (id === quilmesId) return false;
    const cat = save.equipos[id]?.categoriaActual ?? '';
    if (esEquipoExterior(cat)) return false;
    return cat === catQuilmes || esEquipoPrimera(cat);
  });
  if (equiposRivales.length === 0) return [];

  const ofertas: OfertaIA[] = [];
  for (const jugadorId of club.jugadores) {
    const j = save.jugadores[jugadorId];
    if (!j) continue;
    // Transferible (evento de vestuario): el mercado sabe que lo querés sacar,
    // así que preguntan mucho más… y ofrecen un poco menos.
    if (!rng.chance(j.transferible ? 0.5 : 0.15)) continue;
    const factor = j.transferible
      ? 0.7 + rng.next() * 0.25 // 70-95 %: descuento leve por listado
      : 0.8 + rng.next() * 0.4; // 80-120 %
    const monto = Math.round((j.valorMercado * factor) / 1000) * 1000;
    const ofertanteId = rng.pick(equiposRivales);
    ofertas.push({ jugadorId, equipoOfertanteId: ofertanteId, monto });
  }
  return ofertas;
}

/**
 * Mueve un jugador de equipoOrigen a equipoDestino y transfiere el monto
 * al equipo que vende (origen).
 * No valida presupuesto — la UI debe hacerlo antes de llamar.
 */
export function procesarTransferencia(
  save: SaveGame,
  jugadorId: string,
  equipoOrigenId: string,
  equipoDestinoId: string,
  monto: number,
): SaveGame {
  const origen = save.equipos[equipoOrigenId];
  const destino = save.equipos[equipoDestinoId];
  const jugador = save.jugadores[jugadorId];
  if (!origen || !destino || !jugador) return save;

  // Cambiar de club apaga las marcas del vestuario anterior: en el club nuevo
  // nadie lo puso en ninguna lista ni se peleó con el DT.
  const jugadores =
    jugador.transferible || jugador.enConflicto
      ? {
          ...save.jugadores,
          [jugadorId]: { ...jugador, transferible: false, enConflicto: false },
        }
      : save.jugadores;

  return {
    ...save,
    jugadores,
    equipos: {
      ...save.equipos,
      [equipoOrigenId]: {
        ...origen,
        jugadores: origen.jugadores.filter((id) => id !== jugadorId),
        presupuesto: origen.presupuesto + monto,
      },
      [equipoDestinoId]: {
        ...destino,
        jugadores: [...destino.jugadores, jugadorId],
        presupuesto: destino.presupuesto - monto,
      },
    },
  };
}

/**
 * Lista jugadores del Nacional (otros equipos, excluida Primera) cuyo valorMercado
 * <= presupuesto de Quilmes, ordenados de mayor a menor valor.
 */
export function buscarJugadoresDisponibles(
  save: SaveGame,
  presupuesto: number,
): { jugador: Jugador; equipoActualId: string }[] {
  const quilmesId = save.clubJugador;
  const resultado: { jugador: Jugador; equipoActualId: string }[] = [];

  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (equipoId === quilmesId) continue;
    if (esEquipoPrimera(equipo.categoriaActual)) continue;
    // El exterior tiene su propio mercado (Sesiones 4-5): no se mezcla con el
    // mercado del Nacional (PLAN-EXTERIOR §3, R2).
    if (esEquipoExterior(equipo.categoriaActual)) continue;
    for (const jugadorId of equipo.jugadores) {
      const j = save.jugadores[jugadorId];
      if (!j) continue;
      if (j.valorMercado <= presupuesto) {
        resultado.push({ jugador: j, equipoActualId: equipoId });
      }
    }
  }

  return resultado.sort((a, b) => b.jugador.valorMercado - a.jugador.valorMercado);
}

/**
 * Lista TODOS los jugadores de Primera (identidad real), ordenados por valor
 * ascendente para que los pocos alcanzables queden arriba. No filtra por
 * presupuesto: la UI deshabilita FICHAR cuando el club no puede pagarlo (la
 * idea es que se vea que son caros y que solo se compren en casos puntuales).
 *
 * Excluye al club del jugador: cuando Quilmes está en Primera, sus propios
 * jugadores caían en el listado y aparecían como refuerzos a fichar (no tiene
 * sentido comprar lo que ya es tuyo).
 */
export function listarMercadoPrimera(
  save: SaveGame,
): { jugador: Jugador; equipoActualId: string }[] {
  const resultado: { jugador: Jugador; equipoActualId: string }[] = [];
  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (equipoId === save.clubJugador) continue;
    if (!esEquipoPrimera(equipo.categoriaActual)) continue;
    for (const jugadorId of equipo.jugadores) {
      const j = save.jugadores[jugadorId];
      if (j) resultado.push({ jugador: j, equipoActualId: equipoId });
    }
  }
  return resultado.sort((a, b) => a.jugador.valorMercado - b.jugador.valorMercado);
}

/** Equipos de Primera (identidad real) ordenados por media de plantel, para consulta. */
export function listarEquiposPrimera(
  save: SaveGame,
  mediaDe: (j: Jugador) => number,
): { equipoId: string; media: number; figura: Jugador | null }[] {
  const filas: { equipoId: string; media: number; figura: Jugador | null }[] = [];
  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (!esEquipoPrimera(equipo.categoriaActual)) continue;
    const plantel = equipo.jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j));
    if (plantel.length === 0) continue;
    const ordenados = [...plantel].sort((a, b) => mediaDe(b) - mediaDe(a));
    const top = ordenados.slice(0, 11); // las 11 mejores medias ≈ titular
    const media = top.reduce((s, j) => s + mediaDe(j), 0) / top.length;
    filas.push({ equipoId, media: Math.round(media), figura: ordenados[0] ?? null });
  }
  return filas.sort((a, b) => b.media - a.media);
}
