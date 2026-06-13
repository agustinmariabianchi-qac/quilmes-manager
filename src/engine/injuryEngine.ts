// Motor de lesiones y fatiga — GDD §8.
// Funciones puras: sin React, sin Zustand, sin efectos secundarios.

import type { EventoPartido, Jugador, SaveGame } from '../domain/types';

// La condición física es la "frescura semanal" y casi no se mueve de semana a
// semana: el verdadero gasto de energía ocurre DURANTE el partido (matchEngine,
// staminaEnPartido) y se reinicia en cada encuentro. Entre fechas el plantel se
// recupera casi por completo; un titular regular se estabiliza alto (~90).
const DESGASTE_TITULAR_BASE = 9; // desgaste semanal de un titular antes de ajustar por físico/edad
const RECUPERA_TITULAR = 0.7; // un titular recupera el 70% de lo que le falta para 100 (descansó la semana)
const RECUPERA_DESCANSO = 0.85; // quien no jugó recupera el 85% de lo que le falta para 100
const SEMANAS_LESION_MIN = 2;
const SEMANAS_LESION_MAX = 6;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Desgaste semanal de un titular según su resistencia (atributo `fisico`, GDD
 * §4): a más físico, menos se cansa. fisico 40 ≈ 7, fisico 65 ≈ 6, fisico 90 ≈ 5.
 * Es un número chico a propósito: la fatiga fuerte vive dentro del partido.
 */
export function fatigaPorPartido(fisico: number): number {
  return Math.round(DESGASTE_TITULAR_BASE * (1 - (fisico / 100) * 0.5));
}

/** Desgaste semanal de un titular ajustado por edad: los veteranos se recuperan algo peor. */
function desgasteTitular(j: Jugador): number {
  const factorEdad = 1 + Math.max(0, j.edad - 30) * 0.05; // 30→×1.0, 35→×1.25
  return fatigaPorPartido(j.atributos.fisico) * factorEdad;
}

/**
 * Aplica el balance de frescura del plantel de Quilmes tras una jornada. La
 * energía real se gasta en el partido, así que de fecha a fecha el cambio es
 * casi insignificante: todos descansan la semana y recuperan la mayor parte de
 * lo perdido.
 * - Titulares: recuperan hacia 100 y luego se les resta un desgaste chico
 *   (mayor en veteranos). Un titular fijo se estabiliza alto, no se desploma.
 * - No convocados / suplentes: recuperan casi por completo hacia 100.
 * - Jugadores lesionados no cambian (ya están fuera).
 * No baja de 0 ni sube de 100.
 */
export function procesarFatiga(
  jugadores: Record<string, Jugador>,
  titularesIds: string[],
  plantelIds: string[],
): Record<string, Jugador> {
  const resultado = { ...jugadores };
  const titularesSet = new Set(titularesIds);

  for (const id of plantelIds) {
    const j = jugadores[id];
    if (!j || j.lesionado.activa) continue;

    if (titularesSet.has(id)) {
      const recuperado = j.condicionFisica + (100 - j.condicionFisica) * RECUPERA_TITULAR;
      resultado[id] = {
        ...j,
        condicionFisica: clamp(recuperado - desgasteTitular(j), 0, 100),
      };
    } else {
      const recuperado = j.condicionFisica + (100 - j.condicionFisica) * RECUPERA_DESCANSO;
      resultado[id] = {
        ...j,
        condicionFisica: clamp(recuperado, 0, 100),
      };
    }
  }

  return resultado;
}

/**
 * Activa lesión en los jugadores que tuvieron evento 'lesion' en el partido.
 * La duración (2-6 semanas) es determinista: se deriva del jugadorId
 * para no necesitar un Rng adicional en este paso.
 */
export function procesarLesiones(
  save: SaveGame,
  partidoEventos: EventoPartido[],
): SaveGame {
  const eventosLesion = partidoEventos.filter((e) => e.tipo === 'lesion');
  if (eventosLesion.length === 0) return save;

  const jugadoresActualizados = { ...save.jugadores };
  for (const evento of eventosLesion) {
    const j = jugadoresActualizados[evento.jugadorId];
    if (!j || j.lesionado.activa) continue;
    // Hash del id → duración reproducible sin seed extra
    const hash = evento.jugadorId
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const rango = SEMANAS_LESION_MAX - SEMANAS_LESION_MIN + 1;
    const duracion = SEMANAS_LESION_MIN + (hash % rango);
    jugadoresActualizados[evento.jugadorId] = {
      ...j,
      lesionado: { activa: true, semanasRestantes: duracion },
      condicionFisica: 0,
    };
  }

  return { ...save, jugadores: jugadoresActualizados };
}

/**
 * Reduce semanasRestantes en 1 para cada jugador lesionado del plantel.
 * Cuando llega a 0 desactiva la lesión y restaura condicionFisica a 30.
 */
export function recuperarJugadores(
  jugadores: Record<string, Jugador>,
): Record<string, Jugador> {
  const resultado = { ...jugadores };
  for (const [id, j] of Object.entries(jugadores)) {
    if (!j.lesionado.activa) continue;
    const restantes = j.lesionado.semanasRestantes - 1;
    if (restantes <= 0) {
      resultado[id] = {
        ...j,
        lesionado: { activa: false, semanasRestantes: 0 },
        condicionFisica: 30, // vuelve con baja condición — necesita recuperar
      };
    } else {
      resultado[id] = { ...j, lesionado: { activa: true, semanasRestantes: restantes } };
    }
  }
  return resultado;
}
