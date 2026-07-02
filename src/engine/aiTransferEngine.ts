// Motor de transferencias de la IA — ventanas de mercado (inicio y mitad de temporada).
// Los equipos AI compran y venden durante las ventanas; el jugador humano también
// queda restringido a esas ventanas para comprar/vender.

import type { Jugador, Posicion, SaveGame } from '../domain/types';
import type { Rng } from './rng';
import { calcularMedia } from '../data/proceduralGen';
import { procesarTransferencia, buscarJugadoresDisponibles } from './transferEngine';
import { esEquipoExterior } from '../domain/categorias';

// ── Ventanas de mercado ───────────────────────────────────────────────────────
// Jornada 0-5: ventana de inicio de temporada.
// Jornada 16-20: ventana de mitad de temporada (para un torneo de ~34 jornadas).

export const VENTANA_INICIO = { desde: 0, hasta: 5 };
export const VENTANA_MITAD = { desde: 16, hasta: 20 };

/** True si la jornada cae dentro de cualquier ventana de transferencias. */
export function estaEnVentana(jornadaActual: number): boolean {
  return (
    (jornadaActual >= VENTANA_INICIO.desde && jornadaActual <= VENTANA_INICIO.hasta) ||
    (jornadaActual >= VENTANA_MITAD.desde && jornadaActual <= VENTANA_MITAD.hasta)
  );
}

/** True si jornada es exactamente el primer día de una ventana (disparo único de IA). */
export function esAperturaDeVentana(jornada: number): boolean {
  return jornada === VENTANA_INICIO.desde || jornada === VENTANA_MITAD.desde;
}

/** Etiqueta legible de la ventana activa, o null si está cerrada. */
export function etiquetaVentana(jornadaActual: number): string | null {
  if (jornadaActual >= VENTANA_INICIO.desde && jornadaActual <= VENTANA_INICIO.hasta) {
    return `Ventana de inicio — cierra J${VENTANA_INICIO.hasta}`;
  }
  if (jornadaActual >= VENTANA_MITAD.desde && jornadaActual <= VENTANA_MITAD.hasta) {
    return `Ventana de mitad de temporada — cierra J${VENTANA_MITAD.hasta}`;
  }
  const proximaApertura =
    jornadaActual < VENTANA_MITAD.desde ? VENTANA_MITAD.desde : null;
  return proximaApertura !== null
    ? `Mercado cerrado — próxima ventana: J${proximaApertura}`
    : 'Mercado cerrado';
}

// ── Lógica de mercado IA ─────────────────────────────────────────────────────

const MINIMOS_PLANTEL: Record<Posicion, number> = {
  ARQ: 2,
  DEF: 5,
  MED: 5,
  DEL: 3,
};

/** Cuenta jugadores por posición en un plantel. */
function contarPorPosicion(
  jugadores: (Jugador | undefined)[],
): Record<Posicion, number> {
  const c: Record<Posicion, number> = { ARQ: 0, DEF: 0, MED: 0, DEL: 0 };
  for (const j of jugadores) if (j) c[j.posicion]++;
  return c;
}

/**
 * Procesa el mercado de la IA para todos los equipos del Nacional (excluyendo
 * Quilmes y los de Primera División). Cada equipo puede vender hasta 2 jugadores
 * del fondo de su plantel y comprar hasta 2 que le falten por posición.
 *
 * Función pura: devuelve un SaveGame nuevo.
 */
export function procesarMercadoIA(save: SaveGame, rng: Rng): SaveGame {
  let s = save;
  const quilmesId = s.clubJugador;

  // Equipos AI del Nacional y Primera B (excluye Quilmes, Primera División y el
  // exterior: sin la guarda, un club T1 "compraría" con lógica de club chico —
  // PLAN-EXTERIOR §3, R1).
  const equiposIA = Object.keys(s.equipos).filter((id) => {
    if (id === quilmesId) return false;
    const cat = s.equipos[id]?.categoriaActual ?? '';
    if (esEquipoExterior(cat)) return false;
    return !cat.startsWith('primera-division');
  });

  // ── Fase 1: Armar lista de jugadores "en venta" por equipo ──────────────────
  // jugadorId → equipoId vendedor
  const enVenta = new Map<string, string>();

  for (const eqId of equiposIA) {
    const equipo = s.equipos[eqId];
    if (!equipo) continue;
    const plantel = equipo.jugadores
      .map((id) => s.jugadores[id])
      .filter((j): j is Jugador => Boolean(j))
      .sort((a, b) => calcularMedia(a.posicion, a.atributos) - calcularMedia(b.posicion, b.atributos));

    // Los peores 20% del plantel son candidatos a venta (máx 2 por equipo)
    const candidatos = plantel.slice(0, Math.max(1, Math.floor(plantel.length * 0.2)));
    let vendidos = 0;
    for (const j of candidatos) {
      if (vendidos >= 2) break;
      if (rng.chance(0.35)) {
        enVenta.set(j.id, eqId);
        vendidos++;
      }
    }
  }

  // ── Fase 2: Compras de IA ───────────────────────────────────────────────────
  // Shuffle equipos para que el orden no favorezca siempre a los mismos
  const equiposShuffled = [...equiposIA].sort(() => rng.next() - 0.5);

  for (const eqId of equiposShuffled) {
    const esCatB = (s.equipos[eqId]?.categoriaActual ?? '').startsWith('primera-b');
    // Primera B: menos actividad (30 % de chance, umbral menor)
    if (!rng.chance(esCatB ? 0.30 : 0.55)) continue;

    const equipo = s.equipos[eqId];
    if (!equipo) continue;
    const presupuesto = equipo.presupuesto;
    if (presupuesto < (esCatB ? 30_000 : 80_000)) continue;

    const plantel = equipo.jugadores.map((id) => s.jugadores[id]);
    const conteo = contarPorPosicion(plantel);

    // Posiciones que el equipo necesita
    const necesita = (Object.keys(MINIMOS_PLANTEL) as Posicion[]).filter(
      (pos) => conteo[pos] < MINIMOS_PLANTEL[pos],
    );

    // Pool de compra: jugadores en venta de otros equipos AI dentro del presupuesto
    // más el mercado general filtrado por presupuesto (para dar variedad)
    const candidatosVenta = Array.from(enVenta.entries())
      .filter(([jId, vendedorId]) => {
        if (vendedorId === eqId) return false;
        const j = s.jugadores[jId];
        return j && j.valorMercado <= presupuesto * 0.45;
      })
      .map(([jId, vendedorId]) => ({ jugador: s.jugadores[jId]!, equipoActualId: vendedorId }));

    const mercadoGeneral = buscarJugadoresDisponibles(s, presupuesto * 0.45).filter(
      (d) => d.equipoActualId !== eqId,
    );

    const todosDisponibles = [...candidatosVenta, ...mercadoGeneral.slice(0, 15)];

    // Filtrar por posición necesaria (si hay necesidad) o cualquier posición
    const filtrados =
      necesita.length > 0
        ? todosDisponibles.filter((d) => necesita.includes(d.jugador.posicion))
        : todosDisponibles;

    if (filtrados.length === 0) continue;

    // Pick aleatorio entre los primeros 5 (no siempre compran el mejor)
    const elegido = rng.pick(filtrados.slice(0, 5));
    const precio = Math.round(elegido.jugador.valorMercado * (0.85 + rng.next() * 0.3));

    if (s.equipos[eqId].presupuesto >= precio) {
      s = procesarTransferencia(s, elegido.jugador.id, elegido.equipoActualId, eqId, precio);
      enVenta.delete(elegido.jugador.id); // ya vendido, sacarlo del pool
    }
  }

  return s;
}
