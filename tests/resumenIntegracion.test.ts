// Integración de la placa de fin de temporada: al cerrar una temporada de
// verdad (partida completa simulada), el save queda con `resumenTemporada`
// listo para dibujar y compartir, y el ciclo "visto / reabrir" funciona.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import { simularTemporadaCompleta, type ConfigSimulacion } from '../src/state/simuladorTemporada';
import type { SaveGame } from '../src/domain/types';

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin save');
  return save;
}

const CONFIG: ConfigSimulacion = {
  formacion: '4-4-2',
  sistema: 'equilibrado',
  politicaOfertas: 'retener',
  politicaDilemas: 'prudente',
  prioridades: { afa: 0, hinchada: 0, vestuario: 0 },
  ventas: [],
  compras: [],
};

describe('placa de fin de temporada — integración con el cierre', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  it(
    'cerrar la temporada deja la placa lista en el save',
    async () => {
      useGameStore.getState().nuevaPartida('test-placa');
      const temporadaCerrada = getSave().temporadaActual;

      await simularTemporadaCompleta(CONFIG, () => {});

      const placa = getSave().resumenTemporada;
      expect(placa).toBeDefined();
      if (!placa) return;

      // Es la placa del año que CERRÓ, no del que arranca.
      expect(placa.temporada).toBe(temporadaCerrada);
      expect(placa.club).toContain('Quilmes');

      // Los partidos ya se borraron del save (rollover), pero la placa los
      // guardó: ésta es justamente la razón de armarla antes de avanzar.
      expect(placa.pj).toBeGreaterThan(20);
      expect(placa.pg + placa.pe + placa.pp).toBe(placa.pj);
      expect(placa.posicion).not.toBeNull();

      // Lo que le da la gracia a la imagen.
      expect(placa.veredicto.length).toBeGreaterThan(0);
      expect(placa.fraseVestuario.length).toBeGreaterThan(20);
      expect(placa.fraseAfa.length).toBeGreaterThan(20);
      expect(placa.remate.length).toBeGreaterThan(10);
      expect(placa.logros.length).toBeGreaterThan(0);
      expect(placa.logros.length).toBeLessThanOrEqual(4);

      // Se abre sola una sola vez: marcarla como vista la deja disponible para
      // reabrirla desde el escritorio, sin volver a interrumpir.
      expect(placa.visto).toBeFalsy();
      useGameStore.getState().marcarResumenVisto();
      expect(getSave().resumenTemporada?.visto).toBe(true);
      // Idempotente: marcarla de nuevo no rompe nada.
      useGameStore.getState().marcarResumenVisto();
      expect(getSave().resumenTemporada?.visto).toBe(true);
    },
    30000,
  );
});
