// Motor de mercado del exterior — PLAN-EXTERIOR.md §4 (comprar).
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Equipo, Jugador, MensajeInbox, Posicion, SaveGame } from '../domain/types';
import type { Rng } from './rng';
import { esEquipoExterior } from '../domain/categorias';
import { calcularMedia } from '../data/proceduralGen';
import { procesarTransferencia } from './transferEngine';
import { estaEnVentana, esAperturaDeVentana, VENTANA_INICIO } from './aiTransferEngine';

type Tier = 1 | 2 | 3 | 4;

const PREFIJO_PRIMERA = 'primera-division';
const PREFIJO_NACIONAL = 'primera-nacional';

function esEquipoPrimera(categoriaActual: string | undefined): boolean {
  return (categoriaActual ?? '').startsWith(PREFIJO_PRIMERA);
}

function esEquipoNacional(categoriaActual: string | undefined): boolean {
  return (categoriaActual ?? '').startsWith(PREFIJO_NACIONAL);
}

export interface FiltrosExterior {
  region?: string;
  liga?: string;
  posicion?: Posicion;
}

/**
 * Lista jugadores del exterior con filtros de región/liga/posición, ordenados
 * por valor ascendente (los alcanzables quedan arriba, igual que
 * listarMercadoPrimera).
 */
export function listarMercadoExterior(
  save: SaveGame,
  filtros: FiltrosExterior = {},
): { jugador: Jugador; equipoActualId: string }[] {
  const resultado: { jugador: Jugador; equipoActualId: string }[] = [];
  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (!esEquipoExterior(equipo.categoriaActual)) continue;
    if (filtros.region && equipo.region !== filtros.region) continue;
    if (filtros.liga && equipo.liga !== filtros.liga) continue;
    for (const jugadorId of equipo.jugadores) {
      const j = save.jugadores[jugadorId];
      if (!j) continue;
      if (filtros.posicion && j.posicion !== filtros.posicion) continue;
      resultado.push({ jugador: j, equipoActualId: equipoId });
    }
  }
  return resultado.sort((a, b) => a.jugador.valorMercado - b.jugador.valorMercado);
}

/**
 * Clubes de una liga del exterior ordenados por media de plantel (top-11), con
 * su figura y el valor total del plantel. Para la pantalla Otras Ligas → Exterior
 * (mismo patrón que listarEquiposPrimera de transferEngine).
 */
export function listarEquiposExterior(
  save: SaveGame,
  liga: string,
  mediaDe: (j: Jugador) => number,
): { equipoId: string; media: number; figura: Jugador | null; valorTotal: number }[] {
  const filas: { equipoId: string; media: number; figura: Jugador | null; valorTotal: number }[] = [];
  for (const [equipoId, equipo] of Object.entries(save.equipos)) {
    if (!esEquipoExterior(equipo.categoriaActual) || equipo.liga !== liga) continue;
    const plantel = equipo.jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j));
    if (plantel.length === 0) continue;
    const ordenados = [...plantel].sort((a, b) => mediaDe(b) - mediaDe(a));
    const top = ordenados.slice(0, 11);
    const media = top.reduce((s, j) => s + mediaDe(j), 0) / top.length;
    const valorTotal = plantel.reduce((s, j) => s + j.valorMercado, 0);
    filas.push({ equipoId, media: Math.round(media), figura: ordenados[0] ?? null, valorTotal });
  }
  return filas.sort((a, b) => b.media - a.media);
}

/** Techo de media que Quilmes puede "atraer" cómodamente, según categoría y reputación. */
function techoMedia(quilmes: Equipo): number {
  if (esEquipoPrimera(quilmes.categoriaActual)) return 55 + quilmes.reputacion * 0.4;
  if (esEquipoNacional(quilmes.categoriaActual)) return 35 + quilmes.reputacion * 0.25;
  return 30 + quilmes.reputacion * 0.2;
}

/**
 * Probabilidad [0-1] de que un jugador del exterior acepte venir a Quilmes.
 * Factores: reputación + categoría actual de Quilmes (definen un "techo" de
 * media alcanzable), brecha entre la media del jugador y ese techo, edad
 * (33+ acepta más) y tier del club vendedor (un T1 solo suelta figuras si
 * Quilmes es Primera con reputación 85+ — proxy de "campeón de Primera",
 * ya que la reputación solo llega a ese piso ganando títulos).
 */
export function probabilidadAceptacion(
  jugador: Jugador,
  quilmes: Equipo,
  save: SaveGame,
): number {
  const equipoVendedor = Object.values(save.equipos).find((e) =>
    e.jugadores.includes(jugador.id),
  );
  const tierVendedor = equipoVendedor?.tierExterior ?? 4;

  const media = calcularMedia(jugador.posicion, jugador.atributos);
  const brecha = media - techoMedia(quilmes);
  let prob = 0.9 - brecha * 0.035;

  if (jugador.edad >= 33) prob += 0.15;
  else if (jugador.edad >= 30) prob += 0.07;

  const esPrimera = esEquipoPrimera(quilmes.categoriaActual);
  if (tierVendedor === 1) {
    if (!(esPrimera && quilmes.reputacion >= 85)) return 0;
  } else if (tierVendedor === 2 && !esPrimera) {
    prob *= 0.4;
  }

  return Math.min(1, Math.max(0, prob));
}

/** Etiqueta cualitativa de disposición para la UI (no expone el número crudo). */
export function disposicionCualitativa(probabilidad: number): string {
  if (probabilidad <= 0.02) return 'Ni te atiende';
  if (probabilidad <= 0.15) return 'Difícil';
  if (probabilidad <= 0.4) return 'Escucha ofertas';
  return 'Interesado';
}

function claveVentana(jornada: number): string {
  return jornada <= VENTANA_INICIO.hasta ? 'inicio' : 'mitad';
}

function claveRechazo(jugadorId: string, temporada: number, jornada: number): string {
  return `rechazoFichaje:${jugadorId}:${temporada}:${claveVentana(jornada)}`;
}

export interface ResultadoFichajeExterior {
  exito: boolean;
  motivo: string;
  save: SaveGame;
}

const APODOS_EPOCA = [
  '¡Bombazo cervecero! {nombre} llega desde {club} ({liga}) para vestir la camiseta de Quilmes. El barrio no lo puede creer.',
  '¡Fichaje histórico! {nombre} deja {club} y firma con el Cervecero. La noticia da vuelta al mundo del fútbol.',
  'Directo desde {liga}: {nombre} es nuevo jugador de Quilmes. {club} lo dejó ir y el hincha ya sueña.',
];

function mensajeFichajeExterior(
  save: SaveGame,
  jugador: Jugador,
  equipoVendedor: Equipo,
): MensajeInbox {
  const texto = APODOS_EPOCA[
    (jugador.id.length + save.jornadaActual) % APODOS_EPOCA.length
  ]
    .replace('{nombre}', jugador.nombre)
    .replace('{club}', equipoVendedor.nombreCorto ?? equipoVendedor.nombre)
    .replace('{liga}', equipoVendedor.liga ?? 'el exterior');

  return {
    id: `fichaje-exterior-${save.temporadaActual}-${save.bandejaEntrada.length}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente: 'Prensa',
    titulo: '¡Refuerzo desde el exterior!',
    cuerpo: texto,
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/**
 * Intenta fichar un jugador del exterior para Quilmes: valida ventana de
 * mercado y presupuesto, tira la probabilidad de aceptación y aplica la
 * transferencia si el jugador acepta. Si rechaza, consume el intento de esa
 * ventana (flag en save.flags) para que no se pueda spamear.
 */
export function intentarFichajeExterior(
  save: SaveGame,
  jugadorId: string,
  rng: Rng,
): ResultadoFichajeExterior {
  const quilmesId = save.clubJugador;
  const quilmes = save.equipos[quilmesId];
  const jugador = save.jugadores[jugadorId];
  const equipoVendedor = Object.values(save.equipos).find((e) =>
    e.jugadores.includes(jugadorId),
  );

  if (!quilmes || !jugador || !equipoVendedor || !esEquipoExterior(equipoVendedor.categoriaActual)) {
    return { exito: false, motivo: 'Jugador no disponible.', save };
  }

  if (!estaEnVentana(save.jornadaActual)) {
    return { exito: false, motivo: 'El mercado está cerrado.', save };
  }

  const flagKey = claveRechazo(jugadorId, save.temporadaActual, save.jornadaActual);
  if (save.flags[flagKey]) {
    return { exito: false, motivo: 'Ya rechazó tu oferta en esta ventana.', save };
  }

  if (quilmes.presupuesto < jugador.valorMercado) {
    return { exito: false, motivo: 'Presupuesto insuficiente.', save };
  }

  const probabilidad = probabilidadAceptacion(jugador, quilmes, save);

  if (rng.chance(probabilidad)) {
    const saveTransferido = procesarTransferencia(
      save,
      jugadorId,
      equipoVendedor.id,
      quilmesId,
      jugador.valorMercado,
    );
    const mensaje = mensajeFichajeExterior(save, jugador, equipoVendedor);
    return {
      exito: true,
      motivo: `${jugador.nombre} aceptó venir a Quilmes.`,
      save: { ...saveTransferido, bandejaEntrada: [...saveTransferido.bandejaEntrada, mensaje] },
    };
  }

  return {
    exito: false,
    motivo: `${jugador.nombre} rechazó la oferta de Quilmes.`,
    save: { ...save, flags: { ...save.flags, [flagKey]: true } },
  };
}

// ── Ofertas del exterior POR figuras de Quilmes (vender) — Sesión 5 ───────────
// La vía realista de ingresos grandes: en cada apertura de ventana, algunos
// clubes del exterior ofertan por las figuras del plantel. La oferta llega a la
// bandeja con opciones Aceptar/Rechazar (PLAN-EXTERIOR §4).

/** Máximo de ofertas simultáneas del exterior por ventana. */
const MAX_OFERTAS_EXTERIOR = 2;

/** Multiplicador de compra sobre valorMercado por tier del club comprador. */
const MULTIPLICADOR_TIER: Record<Tier, [number, number]> = {
  1: [3, 5],
  2: [2, 3],
  3: [1.5, 2],
  4: [1.2, 1.5],
};

/**
 * Tiers que ofertan según la media (efectiva) del jugador de Quilmes:
 * 70-77 → T4/T3, 78-83 → T3/T2, 84+ → T2/T1. Por debajo de 70 nadie oferta.
 */
function tiersOfertantes(mediaEfectiva: number): Tier[] {
  if (mediaEfectiva >= 84) return [2, 1];
  if (mediaEfectiva >= 78) return [3, 2];
  if (mediaEfectiva >= 70) return [4, 3];
  return [];
}

/** Media de plantel de un club (promedio simple), para elegir ofertante por cercanía. */
function mediaPlantel(equipo: Equipo, save: SaveGame): number | null {
  const medias = equipo.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .map((j) => calcularMedia(j.posicion, j.atributos));
  if (medias.length === 0) return null;
  return medias.reduce((a, b) => a + b, 0) / medias.length;
}

function mensajeOfertaExterior(
  save: SaveGame,
  jugador: Jugador,
  comprador: Equipo,
  monto: number,
  tier: Tier,
): MensajeInbox {
  const nombreClub = comprador.nombreCorto ?? comprador.nombre;
  return {
    id: `oferta-exterior-${save.temporadaActual}-${save.jornadaActual}-${jugador.id}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente: nombreClub,
    titulo: `Oferta de ${nombreClub} por ${jugador.nombre}`,
    cuerpo:
      `${comprador.nombre} (${comprador.liga ?? 'el exterior'}) pone $${monto.toLocaleString('es-AR')} ` +
      `sobre la mesa por ${jugador.nombre}. Es mucho más de lo que pagaría cualquier club argentino. ` +
      `¿Lo dejás ir o te lo quedás?`,
    leido: false,
    resuelto: false,
    opciones: [],
    oferta: {
      jugadorId: jugador.id,
      clubOfertanteId: comprador.id,
      monto,
      tierComprador: tier,
    },
  };
}

/**
 * Genera ofertas del exterior por las figuras de Quilmes. Solo corre en apertura
 * de ventana (esAperturaDeVentana). Devuelve los MensajeInbox a agregar a la
 * bandeja (máx MAX_OFERTAS_EXTERIOR). Función pura: el caller decide dónde
 * appendearlos.
 */
export function generarOfertasExterior(save: SaveGame, rng: Rng): MensajeInbox[] {
  if (!esAperturaDeVentana(save.jornadaActual)) return [];
  const quilmes = save.equipos[save.clubJugador];
  if (!quilmes) return [];

  // Clubes del exterior agrupados por tier, con su media de plantel (cercanía).
  const clubesPorTier = new Map<Tier, { equipo: Equipo; media: number }[]>();
  for (const equipo of Object.values(save.equipos)) {
    if (!esEquipoExterior(equipo.categoriaActual)) continue;
    const tier = equipo.tierExterior;
    if (!tier) continue;
    const media = mediaPlantel(equipo, save);
    if (media === null) continue;
    const arr = clubesPorTier.get(tier) ?? [];
    arr.push({ equipo, media });
    clubesPorTier.set(tier, arr);
  }

  const ofertas: MensajeInbox[] = [];
  for (const jugadorId of quilmes.jugadores) {
    if (ofertas.length >= MAX_OFERTAS_EXTERIOR) break;
    const jugador = save.jugadores[jugadorId];
    if (!jugador) continue;

    const media = calcularMedia(jugador.posicion, jugador.atributos);
    // Los de afuera compran promesas: joven (<23) con potencial alto baja el umbral 2 puntos.
    const esPromesa = jugador.edad < 23 && (jugador.potencial ?? 0) >= 78;
    const mediaEfectiva = media + (esPromesa ? 2 : 0);

    const tiers = tiersOfertantes(mediaEfectiva);
    if (tiers.length === 0) continue;

    // ~8-12 % de probabilidad por jugador elegible por ventana.
    const prob = 0.08 + rng.next() * 0.04;
    if (!rng.chance(prob)) continue;

    const tier = rng.pick(tiers);
    const candidatos = clubesPorTier.get(tier) ?? [];
    if (candidatos.length === 0) continue;

    const [minMult, maxMult] = MULTIPLICADOR_TIER[tier];
    const mult = minMult + rng.next() * (maxMult - minMult);
    const monto = Math.max(1000, Math.round((jugador.valorMercado * mult) / 1000) * 1000);

    // Ofertante concreto por cercanía de nivel: entre los 3 clubes del tier con
    // media más cercana a la del jugador, priorizando los que pueden pagar.
    const cercanos = [...candidatos]
      .sort((a, b) => Math.abs(a.media - media) - Math.abs(b.media - media))
      .slice(0, 3);
    const asequibles = cercanos.filter((c) => c.equipo.presupuesto >= monto);
    const pool = asequibles.length > 0 ? asequibles : cercanos;
    const comprador = rng.pick(pool).equipo;
    if (comprador.presupuesto < monto) continue; // ningún club del tier puede pagar

    ofertas.push(mensajeOfertaExterior(save, jugador, comprador, monto, tier));
  }

  return ofertas;
}

/**
 * Resuelve una oferta del exterior desde la bandeja. Aceptar mueve jugador y
 * plata (procesarTransferencia Quilmes → club exterior); rechazar baja 5 puntos
 * la moral si la oferta era T1/T2 (se le escapó Europa). Idempotente: si el
 * mensaje no existe, ya está resuelto o el jugador ya no está, marca resuelto.
 */
export function resolverOfertaExterior(
  save: SaveGame,
  mensajeId: string,
  aceptar: boolean,
): SaveGame {
  // La copia sin resolver: ids duplicados (saves viejos) no deben trabar la bandeja.
  const mensaje = save.bandejaEntrada.find((m) => m.id === mensajeId && !m.resuelto);
  if (!mensaje || !mensaje.oferta) return save;

  const marcarResuelto = (s: SaveGame): SaveGame => ({
    ...s,
    bandejaEntrada: s.bandejaEntrada.map((m) =>
      m.id === mensajeId ? { ...m, resuelto: true, leido: true } : m,
    ),
  });

  const { jugadorId, clubOfertanteId, monto, tierComprador } = mensaje.oferta;
  const quilmesId = save.clubJugador;
  const quilmes = save.equipos[quilmesId];
  const club = save.equipos[clubOfertanteId];
  const jugador = save.jugadores[jugadorId];

  // La oferta caducó (el jugador ya se fue, el club no existe): solo cerrarla.
  if (!quilmes || !club || !jugador || !quilmes.jugadores.includes(jugadorId)) {
    return marcarResuelto(save);
  }

  if (aceptar) {
    const transferido = procesarTransferencia(save, jugadorId, quilmesId, clubOfertanteId, monto);
    return marcarResuelto(transferido);
  }

  // Rechazo: si la oferta era T1/T2, al jugador se le escapó Europa (−5 moral).
  let s = save;
  if (tierComprador <= 2) {
    s = {
      ...s,
      jugadores: {
        ...s.jugadores,
        [jugadorId]: { ...jugador, moral: Math.max(0, jugador.moral - 5) },
      },
    };
  }
  return marcarResuelto(s);
}
