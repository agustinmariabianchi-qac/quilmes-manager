// Verifica el modo SIMULAR TEMPORADA: la temporada completa converge, las
// políticas del wizard resuelven las decisiones, el mercado inicial se aplica
// y el resumen refleja lo que pasó.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import {
  simularTemporadaCompleta,
  type ConfigSimulacion,
} from '../src/state/simuladorTemporada';
import type { SaveGame } from '../src/domain/types';

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin save');
  return save;
}

const CONFIG_BASE: ConfigSimulacion = {
  formacion: '4-3-3',
  sistema: 'ofensivo',
  politicaOfertas: 'retener',
  politicaDilemas: 'prudente',
  ventas: [],
  compras: [],
};

describe('simulador de temporada', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  it(
    'simula la temporada entera y devuelve un resumen coherente',
    async () => {
      useGameStore.getState().nuevaPartida('test-simulador');
      const temporadaInicial = getSave().temporadaActual;

      let progresos = 0;
      const resumen = await simularTemporadaCompleta(CONFIG_BASE, () => progresos++);

      // La partida quedó en la temporada siguiente, lista para seguir jugando.
      expect(getSave().temporadaActual).toBe(temporadaInicial + 1);
      expect(progresos).toBeGreaterThan(10);

      expect(resumen.temporada).toBe(temporadaInicial);
      expect(resumen.record.pj).toBeGreaterThan(20);
      expect(resumen.record.pg + resumen.record.pe + resumen.record.pp).toBe(resumen.record.pj);
      expect(resumen.posicionFinal).not.toBeNull();
      // La táctica del wizard quedó aplicada en el save.
      expect(getSave().tacticaJugador.formacion).toBe('4-3-3');
      expect(getSave().tacticaJugador.sistema).toBe('ofensivo');
      // Las decisiones de la temporada simulada quedaron todas resueltas; las
      // pendientes que haya son de la temporada NUEVA (le pertenecen al jugador).
      const pendientesViejas = getSave().bandejaEntrada.filter(
        (m) =>
          !m.resuelto &&
          (m.opciones.length > 0 || m.oferta) &&
          m.temporada <= temporadaInicial,
      );
      expect(pendientesViejas).toHaveLength(0);
    },
    20000,
  );

  it('aplica ventas y compras del wizard antes de simular', async () => {
    useGameStore.getState().nuevaPartida('test-simulador-mercado');
    const save = getSave();
    const quilmesId = save.clubJugador;
    // Vender el jugador más valioso del plantel.
    const masValioso = save.equipos[quilmesId].jugadores
      .map((id) => save.jugadores[id]!)
      .sort((a, b) => b.valorMercado - a.valorMercado)[0];

    const resumen = await simularTemporadaCompleta(
      { ...CONFIG_BASE, ventas: [masValioso.id] },
      () => {},
    );

    expect(resumen.ventas).toHaveLength(1);
    expect(resumen.ventas[0].nombre).toBe(masValioso.nombre);
    expect(resumen.ventas[0].monto).toBe(masValioso.valorMercado);
    // El vendido ya no está en el plantel de la temporada nueva.
    expect(getSave().equipos[quilmesId].jugadores).not.toContain(masValioso.id);
  });
});
