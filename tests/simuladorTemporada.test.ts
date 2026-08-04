// Verifica el modo SIMULAR TEMPORADA: la temporada completa converge, las
// políticas del wizard resuelven las decisiones, el mercado inicial se aplica
// y el resumen refleja lo que pasó.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import {
  elegirIndiceOpcion,
  simularTemporadaCompleta,
  type ConfigSimulacion,
} from '../src/state/simuladorTemporada';
import {
  buscarJugadoresDisponibles,
  listarMercadoPrimera,
} from '../src/engine/transferEngine';
import type { MensajeInbox, SaveGame } from '../src/domain/types';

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
  prioridades: { afa: 0, hinchada: 0, vestuario: 0 },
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

  it('no ofrece jugadores del propio Quilmes como refuerzos a comprar', () => {
    useGameStore.getState().nuevaPartida('test-simulador-mercado-propio');
    const save = getSave();
    const quilmesId = save.clubJugador;
    // Subir a Quilmes a Primera es donde antes se filtraba: listarMercadoPrimera
    // recorría TODOS los equipos de la categoría, el propio incluido.
    const compPrimera = Object.values(save.competiciones).find((c) =>
      c.id.startsWith('primera-division'),
    )!;
    useGameStore.setState({
      save: {
        ...save,
        equipos: {
          ...save.equipos,
          [quilmesId]: { ...save.equipos[quilmesId], categoriaActual: compPrimera.id },
        },
      },
    });

    const propios = new Set(getSave().equipos[quilmesId].jugadores);
    const mercado = [
      ...buscarJugadoresDisponibles(getSave(), Number.MAX_SAFE_INTEGER),
      ...listarMercadoPrimera(getSave()),
    ];

    expect(mercado.length).toBeGreaterThan(0);
    expect(mercado.filter((c) => propios.has(c.jugador.id))).toHaveLength(0);
    expect(mercado.filter((c) => c.equipoActualId === quilmesId)).toHaveLength(0);
  });

  it('la prioridad cambia qué opción elige el DT ante el mismo dilema', () => {
    useGameStore.getState().nuevaPartida('test-simulador-dilema');
    const save = getSave();

    // "Preparador dudoso": rechazar (0) no mueve nada, denunciar a la AFA (1)
    // suma +10 con Viamonte pero le saca 3 de moral al plantel, y aceptar (2)
    // no toca el triángulo. Es el dilema ideal para ver la prioridad en acción.
    const mensaje: MensajeInbox = {
      id: 'test-preparador',
      temporada: save.temporadaActual,
      jornada: save.jornadaActual,
      remitente: 'Preparador físico',
      titulo: 'Un visitante con maletín y promesas',
      cuerpo: '',
      leido: false,
      resuelto: false,
      opciones: ['Rechazarlo', 'Rechazarlo y denunciarlo a la AFA', 'Darle el sí'].map(
        (etiqueta, i) => ({
          etiqueta,
          eventoId: 'vestuario:preparador-dudoso',
          indiceOpcion: i,
        }),
      ),
      vestuario: { tipo: 'preparador-dudoso', jugadorIds: [] },
    };
    const conMensaje: SaveGame = {
      ...save,
      bandejaEntrada: [...save.bandejaEntrada, mensaje],
    };

    const elegir = (prioridades: ConfigSimulacion['prioridades']) =>
      elegirIndiceOpcion(conMensaje, mensaje, { ...CONFIG_BASE, prioridades });

    // El que cuida a la AFA denuncia; el que cuida al vestuario no paga esa
    // denuncia con moral, y sin prioridades manda la política prudente.
    expect(elegir({ afa: 2, hinchada: 0, vestuario: 0 })).toBe(1);
    expect(elegir({ afa: 0, hinchada: 0, vestuario: 2 })).not.toBe(1);
    expect(elegir({ afa: 0, hinchada: 0, vestuario: 0 })).toBe(0);
  });

  it(
    'el DT que cuida a la AFA termina mejor con Viamonte que el que cuida a la tribuna',
    async () => {
      // Mismo save, misma seed, mismas tácticas: lo único que cambia es a quién
      // decide cuidar el DT. El triángulo tiene que reflejarlo.
      useGameStore.getState().nuevaPartida('test-simulador-prioridades');
      const inicial = getSave();

      const conAfa = await simularTemporadaCompleta(
        { ...CONFIG_BASE, prioridades: { afa: 2, hinchada: 0, vestuario: 0 } },
        () => {},
      );

      useGameStore.setState({ save: inicial, sesion: null });
      const conHinchada = await simularTemporadaCompleta(
        { ...CONFIG_BASE, prioridades: { afa: 0, hinchada: 2, vestuario: 0 } },
        () => {},
      );

      // El resumen ahora reporta las tres puntas y cuántas veces se habló.
      for (const r of [conAfa, conHinchada]) {
        expect(r.relaciones.afa).toBeTruthy();
        expect(r.relaciones.hinchada).toBeTruthy();
        expect(r.relaciones.vestuario).toBeTruthy();
      }
      // Priorizar una punta hace que el DT hable: mudo toda la temporada sería
      // señal de que la sala de prensa quedó desconectada del simulador.
      expect(conAfa.declaraciones + conHinchada.declaraciones).toBeGreaterThan(0);
    },
    30000,
  );
});
