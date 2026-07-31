// Un expulsado se pierde la fecha siguiente ENTERA: no puede ser titular (eso
// ya lo bloqueaba la pantalla de Táctica) y tampoco puede entrar como cambio a
// mitad del partido, que era el agujero por el que se colaba.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import { elegirOnce, estaDisponible, estaSuspendido } from '../src/engine/matchEngine';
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

/** Sanciona a un titular del once que elegiría el motor y devuelve su id. */
function sancionarTitular(): string {
  const save = getSave();
  const once = elegirOnce(plantelQuilmes(save), save.tacticaJugador.formacion);
  const sancionado = once.find((j) => j.posicion !== 'ARQ')!;
  useGameStore.setState({
    save: {
      ...save,
      jugadores: {
        ...save.jugadores,
        [sancionado.id]: { ...sancionado, suspendidoHasta: save.jornadaActual + 1 },
      },
    },
  });
  return sancionado.id;
}

describe('estaSuspendido / estaDisponible', () => {
  const base: Jugador = {
    id: 'j',
    nombre: 'Tester',
    posicion: 'DEL',
    edad: 25,
    dorsal: 9,
    nacionalidad: 'ARG',
    atributos: { ataque: 70, defensa: 40, pase: 60, fisico: 65, arquero: 1 },
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };

  it('la sanción tapa exactamente la fecha siguiente y después se levanta', () => {
    const sancionado = { ...base, suspendidoHasta: 11 };
    expect(estaSuspendido(sancionado, 10)).toBe(true); // la fecha 11 no la juega
    expect(estaSuspendido(sancionado, 11)).toBe(false); // ya la cumplió
    expect(estaSuspendido(base, 10)).toBe(false);
  });

  it('estaDisponible junta lesión y sanción', () => {
    expect(estaDisponible(base, 5)).toBe(true);
    expect(estaDisponible({ ...base, suspendidoHasta: 6 }, 5)).toBe(false);
    expect(
      estaDisponible({ ...base, lesionado: { activa: true, semanasRestantes: 2 } }, 5),
    ).toBe(false);
  });
});

describe('un jugador suspendido no juega la fecha', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  it('no aparece ni en el XI ni en el banco del partido interactivo', () => {
    useGameStore.getState().nuevaPartida('test-suspendido-banco');
    resolverDecisionesPendientes();
    const sancionadoId = sancionarTitular();

    expect(useGameStore.getState().iniciarPartidoInteractivo()).toBe(true);
    const sesion = useGameStore.getState().sesion!;
    expect(sesion.titularesIds).not.toContain(sancionadoId);
    expect(sesion.bancaIds).not.toContain(sancionadoId);
    // Y el equipo sale igual completo: el hueco lo cubre el mejor disponible.
    expect(sesion.titularesIds).toHaveLength(11);
    useGameStore.getState().cerrarSesionPartido();
  });

  it('la ventana de cambios lo rechaza aunque venga forzado en la banca (save viejo)', () => {
    useGameStore.getState().nuevaPartida('test-suspendido-cambio');
    resolverDecisionesPendientes();
    const sancionadoId = sancionarTitular();
    expect(useGameStore.getState().iniciarPartidoInteractivo()).toBe(true);

    // Simula el estado roto: el sancionado metido a mano en el banco.
    const sesionRota = useGameStore.getState().sesion!;
    useGameStore.setState({
      sesion: { ...sesionRota, bancaIds: [...sesionRota.bancaIds, sancionadoId] },
    });

    const sale = useGameStore.getState().sesion!.titularesIds[5];
    useGameStore.getState().hacerCambios([sale], [sancionadoId]);

    const sesion = useGameStore.getState().sesion!;
    expect(sesion.titularesIds).not.toContain(sancionadoId);
    expect(sesion.cambiosRestantes).toBe(5); // el cambio no se consumió
    useGameStore.getState().cerrarSesionPartido();
  });

  it('una alineación manual con el sancionado adentro se completa sin él (y sin forfait)', () => {
    useGameStore.getState().nuevaPartida('test-suspendido-manual');
    resolverDecisionesPendientes();
    const save = getSave();
    const onceManual = elegirOnce(plantelQuilmes(save), save.tacticaJugador.formacion).map(
      (j) => j.id,
    );
    const sancionadoId = sancionarTitular();
    expect(onceManual).toContain(sancionadoId);

    expect(useGameStore.getState().iniciarPartidoInteractivo(onceManual)).toBe(true);
    const sesion = useGameStore.getState().sesion!;
    expect(sesion.titularesIds).toHaveLength(11);
    expect(sesion.titularesIds).not.toContain(sancionadoId);
    useGameStore.getState().cerrarSesionPartido();
  });

  it('avanzarJornada tampoco lo hace jugar y la sanción se levanta después', () => {
    useGameStore.getState().nuevaPartida('test-suspendido-avanzar');
    resolverDecisionesPendientes();
    const sancionadoId = sancionarTitular();
    const partidosAntes = getSave().jugadores[sancionadoId].statsTemporada.partidos;

    useGameStore.getState().avanzarJornada();

    // El resto del plantel sí jugó (si no, el test no probaría nada).
    const jugaron = plantelQuilmes(getSave()).filter((j) => j.statsTemporada.partidos > 0);
    expect(jugaron).toHaveLength(11);

    const despues = getSave().jugadores[sancionadoId];
    expect(despues.statsTemporada.partidos).toBe(partidosAntes);
    expect(despues.suspendidoHasta).toBeUndefined();
  });
});
