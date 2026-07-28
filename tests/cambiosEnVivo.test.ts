// Verifica que los cambios de jugadores APORTAN de verdad:
//  1. La fatiga de un suplente corre desde que pisa la cancha (entradas), no
//     desde el minuto 0 del partido — antes un cambio no sumaba frescura.
//  2. "Saltar al final" hace los cambios automáticos cuando hay piernas
//     frescas que mejoran al equipo, y NO cambia por cambiar cuando el banco
//     es peor que los titulares cansados.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import { calcularFuerzas, elegirOnce, staminaEnPartido } from '../src/engine/matchEngine';
import type { Jugador, SaveGame } from '../src/domain/types';

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin save');
  return save;
}

function plantelQuilmes(save: SaveGame): Jugador[] {
  return save.equipos[save.clubJugador].jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));
}

/** Resuelve decisiones de bandeja para poder jugar (mismo criterio que el harness). */
function resolverDecisionesPendientes(): void {
  for (let guard = 0; guard < 50; guard++) {
    const pendiente = getSave().bandejaEntrada.find(
      (m) => !m.resuelto && (m.opciones.length > 0 || m.oferta),
    );
    if (!pendiente) return;
    const store = useGameStore.getState();
    if (pendiente.oferta) store.resolverOfertaExterior(pendiente.id, false);
    else store.elegirOpcionMensaje(pendiente.id, 0);
  }
}

/**
 * Deja el plantel de Quilmes en un escenario controlado: los 11 titulares que
 * elegiría el motor quedan veteranos y sin nafta (llegan fundidos al 90') y el
 * banco queda con la media indicada, joven y fresco.
 */
function prepararPlantel(mediaBanco: number): void {
  const save = getSave();
  const jugadores = { ...save.jugadores };
  const plantel = plantelQuilmes(save);
  const once = new Set(
    elegirOnce(plantel, save.tacticaJugador.formacion).map((j) => j.id),
  );
  for (const j of plantel) {
    const esTitular = once.has(j.id);
    const base = esTitular ? 75 : mediaBanco;
    jugadores[j.id] = {
      ...j,
      edad: esTitular ? 34 : 20,
      condicionFisica: esTitular ? 70 : 100,
      lesionado: { ...j.lesionado, activa: false },
      atributos: {
        ataque: base,
        defensa: base,
        pase: base,
        // El físico entra en la media: el banco lo hereda de su base para que
        // un banco "malo" sea malo de verdad y uno bueno esté entero.
        fisico: esTitular ? 40 : base,
        arquero: j.posicion === 'ARQ' ? base : 1,
      },
    };
  }
  useGameStore.setState({ save: { ...save, jugadores } });
}

describe('fatiga y cambios en vivo', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  it('la stamina se mide en minutos jugados: un suplente recién entrado está fresco', () => {
    useGameStore.getState().nuevaPartida('test-fatiga');
    const veterano = plantelQuilmes(getSave()).find((j) => j.posicion !== 'ARQ')!;
    const cansado = { ...veterano, edad: 34, condicionFisica: 70, atributos: { ...veterano.atributos, fisico: 40 } };
    // Titular desde el 0': al minuto 83 está fundido. Si entró al 75', jugó 8' y está entero.
    expect(staminaEnPartido(cansado, 83)).toBeLessThan(0.75);
    expect(staminaEnPartido(cansado, 83 - 75)).toBeGreaterThan(0.97);
  });

  it('calcularFuerzas con entradas rinde más que el mismo once fatigado de arranque', () => {
    useGameStore.getState().nuevaPartida('test-fuerzas-entradas');
    prepararPlantel(70);
    const save = getSave();
    const once = elegirOnce(plantelQuilmes(save), save.tacticaJugador.formacion);
    const sinCambios = calcularFuerzas(once, 83);
    // Tres de los titulares "entraron" al 75': para el motor están frescos.
    const entradas = Object.fromEntries(once.slice(8).map((j) => [j.id, 75]));
    const conCambios = calcularFuerzas(once, 83, undefined, entradas);
    expect(conCambios.ataque).toBeGreaterThan(sinCambios.ataque);
    expect(conCambios.defensa).toBeGreaterThan(sinCambios.defensa);
  });

  it('saltar al final hace cambios automáticos cuando el banco fresco mejora al equipo', () => {
    useGameStore.getState().nuevaPartida('test-auto-cambios');
    prepararPlantel(70);
    resolverDecisionesPendientes();
    const abrio = useGameStore.getState().iniciarPartidoInteractivo();
    expect(abrio).toBe(true);
    useGameStore.getState().saltarAlFinal();
    const sesion = useGameStore.getState().sesion!;
    expect(sesion.tramo).toBeGreaterThanOrEqual(4);
    // Con titulares fundidos y banco fresco competitivo TIENE que haber cambios.
    expect(sesion.cambiosRestantes).toBeLessThan(5);
    const entradas = sesion.entradas ?? {};
    expect(Object.keys(entradas).length).toBeGreaterThan(0);
    // Cada entrada quedó registrada en una ventana real.
    for (const minuto of Object.values(entradas)) {
      expect([45, 60, 75]).toContain(minuto);
    }
    useGameStore.getState().cerrarSesionPartido();
  });

  it('no cambia por cambiar: con un banco muy inferior, los titulares se quedan', () => {
    useGameStore.getState().nuevaPartida('test-sin-cambios');
    prepararPlantel(35);
    resolverDecisionesPendientes();
    const abrio = useGameStore.getState().iniciarPartidoInteractivo();
    expect(abrio).toBe(true);
    useGameStore.getState().saltarAlFinal();
    const sesion = useGameStore.getState().sesion!;
    // Un suplente de media 35 no mejora a un titular de 75 aunque esté fundido
    // (75 × 0.66 ≈ 50 proyectado > 35 fresco): no debe haber cambios por cansancio.
    expect(sesion.cambiosRestantes).toBe(5);
    useGameStore.getState().cerrarSesionPartido();
  });
});
