// Motor de mercado del exterior — PLAN-EXTERIOR.md §4 (comprar).
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { Equipo, Jugador, MensajeInbox, Posicion, SaveGame } from '../domain/types';
import type { Rng } from './rng';
import { esEquipoExterior } from '../domain/categorias';
import { calcularMedia } from '../data/proceduralGen';
import { procesarTransferencia } from './transferEngine';
import { estaEnVentana, VENTANA_INICIO } from './aiTransferEngine';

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
