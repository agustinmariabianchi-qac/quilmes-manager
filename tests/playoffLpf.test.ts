// Playoffs LPF intercalados (Apertura/Clausura) + copa internacional
// intercalada con el calendario local. Mundo sintético chico (2 zonas × 4,
// playoffPorZona=2) manejado a través del store, como lo haría la UI.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import { generarFixtureAperturaClausura, generarFixture } from '../src/engine/tournamentEngine';
import { JORNADA_LOCAL_COPA } from '../src/engine/copaEngine';
import type {
  Competicion,
  Equipo,
  Jugador,
  Partido,
  Posicion,
  SaveGame,
} from '../src/domain/types';

// ── Fábrica sintética ─────────────────────────────────────────────────────────

const FORMACION_16: Posicion[] = [
  'ARQ', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL',
  'ARQ', 'DEF', 'MED', 'DEL', 'DEL',
];

function jugadorSintetico(id: string, posicion: Posicion, media: number, dorsal: number): Jugador {
  const atributos =
    posicion === 'ARQ'
      ? { ataque: 1, defensa: media, pase: media, fisico: media, arquero: media }
      : { ataque: media, defensa: media, pase: media, fisico: media, arquero: 1 };
  return {
    id,
    nombre: id,
    posicion,
    edad: 25,
    dorsal,
    nacionalidad: 'ARG',
    atributos,
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2030 },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

function crearEquipo(
  id: string,
  media: number,
  categoria: string,
): { equipo: Equipo; jugadores: Jugador[] } {
  const jugadores = FORMACION_16.map((pos, i) =>
    jugadorSintetico(`${id}-j${i}`, pos, media, i + 1),
  );
  const equipo: Equipo = {
    id,
    nombre: id,
    nombreCorto: id,
    estadio: 'Sintético',
    colores: { primario: '#000000', secundario: '#ffffff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: 1_000_000,
    reputacion: 50,
    hinchada: 50,
    categoriaActual: categoria,
    esControladoPorJugador: id === 'quilmes',
  };
  return { equipo, jugadores };
}

/** Save mínimo válido para manejar por el store. */
function crearSaveBase(
  comp: Competicion,
  clubes: { equipo: Equipo; jugadores: Jugador[] }[],
  fixture: Partido[],
): SaveGame {
  const equipos: Record<string, Equipo> = {};
  const jugadores: Record<string, Jugador> = {};
  for (const { equipo, jugadores: jjs } of clubes) {
    equipos[equipo.id] = equipo;
    for (const j of jjs) jugadores[j.id] = j;
  }
  return {
    version: 'test',
    seed: 'playoff-lpf-test',
    fechaCreacion: new Date().toISOString(),
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos,
    jugadores,
    competiciones: { [comp.id]: comp },
    partidos: Object.fromEntries(fixture.map((p) => [p.id, p])),
    clubJugador: 'quilmes',
    tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
    flags: {},
    bandejaEntrada: [],
    cantera: {},
    palmares: [],
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin save');
  return save;
}

/** Ganador de un partido único (mismo criterio que el motor). */
function ganadorDe(p: Partido): string {
  if (p.penalesLocal !== undefined && p.penalesVisitante !== undefined) {
    return p.penalesLocal > p.penalesVisitante ? p.localId : p.visitanteId;
  }
  return p.golesVisitante > p.golesLocal ? p.visitanteId : p.localId;
}

// ── Mundo LPF: 2 zonas × 4, playoffPorZona = 2 ───────────────────────────────

const ZONA_A = ['quilmes', 'a2', 'a3', 'a4'];
const ZONA_B = ['b1', 'b2', 'b3', 'b4'];

function crearCompLpf(): Competicion {
  return {
    id: 'lpf-test',
    nombre: 'Liga Test LPF',
    temporada: 2026,
    nivel: 1,
    formato: 'apertura-clausura',
    cantidadEquipos: 8,
    zonas: 2,
    zonaEquipos: [ZONA_A, ZONA_B],
    equipos: [...ZONA_A, ...ZONA_B],
    configAperturaClausura: { playoffPorZona: 2 },
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [],
      descensos: [],
      criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor', 'sorteo'],
    },
  };
}

function armarSaveLpf(): SaveGame {
  const comp = crearCompLpf();
  // Quilmes muy superior (media 85 vs 60): clasifica al playoff sí o sí.
  const clubes = comp.equipos.map((id) => crearEquipo(id, id === 'quilmes' ? 85 : 60, comp.id));
  const fixture = generarFixtureAperturaClausura(comp);
  return crearSaveBase(comp, clubes, fixture);
}

/**
 * Resuelve las decisiones pendientes de la bandeja (el avance está frenado
 * hasta que el DT decida): primera opción para eventos, rechazo para ofertas
 * del exterior.
 */
function resolverDecisiones(): void {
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

/** Avanza una jornada como lo haría el usuario: decide y después juega. */
function avanzar(): void {
  resolverDecisiones();
  useGameStore.getState().avanzarJornada();
}

/** Última fecha de la fase de zonas de un subtorneo. */
function ultimaFecha(save: SaveGame, subTorneo: string): number {
  return Math.max(
    ...Object.values(save.partidos)
      .filter((p) => p.subTorneo === subTorneo)
      .map((p) => p.fecha),
    0,
  );
}

describe('playoff LPF intercalado (Apertura y Clausura)', () => {
  beforeEach(() => {
    useGameStore.setState({ save: armarSaveLpf(), sesion: null });
  });

  it('al cerrar las zonas del Apertura arranca su playoff con Quilmes clasificado', () => {
    const finApertura = ultimaFecha(getSave(), 'apertura');
    while (getSave().jornadaActual < finApertura && !getSave().playoffLpf) {
      avanzar();
    }

    const save = getSave();
    expect(save.playoffLpf).toBeDefined();
    expect(save.playoffLpf!.subTorneo).toBe('playoff-apertura');
    expect(save.playoffLpf!.rondaNum).toBe(1001);
    expect(save.playoffLpf!.jornadaReanudar).toBe(finApertura);
    expect(save.jornadaActual).toBe(1000);
    // Quilmes está entre los participantes y tiene su cruce generado
    expect(save.playoffLpf!.participantes).toContain('quilmes');
    const cruceQuilmes = Object.values(save.partidos).find(
      (p) => p.fecha === 1001 && !p.jugado &&
        (p.localId === 'quilmes' || p.visitanteId === 'quilmes'),
    );
    expect(cruceQuilmes).toBeDefined();
    expect(cruceQuilmes!.subTorneo).toBe('playoff-apertura');
  });

  it('el playoff se juega ronda a ronda, corona campeón y reanuda el Clausura', () => {
    const finApertura = ultimaFecha(getSave(), 'apertura');
    let guard = 0;
    // Jugar Apertura completo + playoff (avanzarJornada simula el cruce de Quilmes)
    while (!getSave().playoffLpf) {
      if (++guard > 30) throw new Error('el playoff del Apertura nunca arrancó');
      avanzar();
    }
    while (getSave().playoffLpf) {
      if (++guard > 40) throw new Error('el playoff del Apertura no converge');
      avanzar();
    }

    const save = getSave();
    // El calendario local se reanuda donde estaba
    expect(save.jornadaActual).toBe(finApertura);
    // El bracket quedó completo: 2 semis + 1 final, todos jugados
    const partidosPlayoff = Object.values(save.partidos).filter(
      (p) => p.subTorneo === 'playoff-apertura',
    );
    expect(partidosPlayoff).toHaveLength(3);
    expect(partidosPlayoff.every((p) => p.jugado)).toBe(true);
    // Mensaje de campeón en la bandeja
    const msgCampeon = save.bandejaEntrada.find(
      (m) => m.id === 'playoff-campeon-playoff-apertura-2026',
    );
    expect(msgCampeon).toBeDefined();
    // El Clausura sigue jugable: la próxima jornada tiene partidos de zonas
    const proxima = Object.values(save.partidos).filter(
      (p) => p.fecha === save.jornadaActual + 1 && !p.jugado,
    );
    expect(proxima.length).toBeGreaterThan(0);
    expect(proxima.every((p) => p.subTorneo === 'clausura')).toBe(true);
  });

  it('temporada completa: ambos playoffs jugados y el cierre corona a los campeones reales', () => {
    let guard = 0;
    // Jugar todo el año: zonas + ambos playoffs
    const finClausura = ultimaFecha(getSave(), 'clausura');
    while (getSave().jornadaActual < finClausura || getSave().playoffLpf) {
      if (++guard > 80) throw new Error('la temporada no converge');
      avanzar();
    }

    let save = getSave();
    const playoffApertura = Object.values(save.partidos).filter(
      (p) => p.subTorneo === 'playoff-apertura' && p.jugado,
    );
    const playoffClausura = Object.values(save.partidos).filter(
      (p) => p.subTorneo === 'playoff-clausura' && p.jugado,
    );
    expect(playoffApertura).toHaveLength(3);
    expect(playoffClausura).toHaveLength(3);

    // Campeones esperados: ganador de la final (fecha más alta) de cada playoff
    const finalApertura = playoffApertura.sort((a, b) => b.fecha - a.fecha)[0];
    const finalClausura = playoffClausura.sort((a, b) => b.fecha - a.fecha)[0];
    const esperadoApertura = ganadorDe(finalApertura);
    const esperadoClausura = ganadorDe(finalClausura);

    // Cerrar la temporada: el resolutor debe LEER los playoffs jugados
    resolverDecisiones();
    useGameStore.getState().cerrarTemporada();
    save = getSave();
    expect(save.temporadaActual).toBe(2027);
    const campeones = save.campeonesHistoricos.filter((c) => c.temporada === 2026);
    expect(campeones.find((c) => c.tipo === 'apertura')?.equipoId).toBe(esperadoApertura);
    expect(campeones.find((c) => c.tipo === 'clausura')?.equipoId).toBe(esperadoClausura);
  });
});

// ── Copa internacional intercalada ────────────────────────────────────────────

function armarSaveConCopa(): SaveGame {
  // Liga única simple de 4 (6 fechas) para aislar el intercalado de la copa.
  const comp: Competicion = {
    id: 'liga-test',
    nombre: 'Liga Test',
    temporada: 2026,
    nivel: 1,
    formato: 'liga-unica',
    cantidadEquipos: 4,
    equipos: ['quilmes', 'r1', 'r2', 'r3'],
    reglas: {
      puntosVictoria: 3,
      puntosEmpate: 1,
      ascensos: [],
      descensos: [],
      criteriosDesempate: ['puntos', 'dif-gol', 'sorteo'],
    },
  };
  const clubes = comp.equipos.map((id) => crearEquipo(id, 70, comp.id));
  // Pool de rivales del exterior para el sorteo de la copa
  const exterior = ['ext1', 'ext2', 'ext3', 'ext4', 'ext5', 'ext6'].map((id) => {
    const club = crearEquipo(id, 75, 'exterior-libertadores');
    club.equipo.liga = 'libertadores';
    club.equipo.region = 'sudamerica';
    return club;
  });
  const fixture = generarFixture(comp);
  const save = crearSaveBase(comp, [...clubes, ...exterior], fixture);
  save.copaInternacional = {
    tipo: 'libertadores',
    temporada: 2026,
    competicionId: 'copa-libertadores-2026',
    fase: 'pendiente',
    grupo: [],
    rivalesUsados: [],
  };
  return save;
}

describe('copa internacional intercalada con el torneo local', () => {
  beforeEach(() => {
    useGameStore.setState({ save: armarSaveConCopa(), sesion: null });
  });

  it('la fase de grupos arranca al alcanzar la jornada local del calendario', () => {
    const dueGrupos = JORNADA_LOCAL_COPA[3001];
    // Antes de la jornada due: sin desvío, la copa sigue pendiente
    while (getSave().jornadaActual < dueGrupos - 1) {
      avanzar();
      expect(getSave().copaInternacional!.fase).toBe('pendiente');
    }
    // Jugar la jornada due: al completarla se sortea el grupo y se desvía
    avanzar();
    const save = getSave();
    expect(save.copaInternacional!.fase).toBe('grupos');
    expect(save.copaInternacional!.jornadaReanudar).toBe(dueGrupos);
    expect(save.jornadaActual).toBe(3000);
    const fechasGrupo = Object.values(save.partidos).filter(
      (p) => p.competicionId === 'copa-libertadores-2026' && !p.jugado,
    );
    expect(fechasGrupo.length).toBe(12); // grupo de 4, ida y vuelta: 6 fechas × 2 partidos
  });

  it('tras jugar la fecha de copa se reanuda el calendario local', () => {
    const dueGrupos = JORNADA_LOCAL_COPA[3001];
    while (getSave().jornadaActual !== 3000) {
      avanzar();
    }
    // Jugar la fecha 3001 de la copa
    avanzar();
    const save = getSave();
    const fecha3001 = Object.values(save.partidos).filter(
      (p) => p.competicionId === 'copa-libertadores-2026' && p.fecha === 3001,
    );
    expect(fecha3001.every((p) => p.jugado)).toBe(true);
    // El calendario local se reanudó y el desvío quedó limpio
    expect(save.jornadaActual).toBe(dueGrupos);
    expect(save.copaInternacional!.jornadaReanudar).toBeUndefined();
    // La próxima fecha de copa (3002) espera a su jornada local (no está vencida)
    expect(JORNADA_LOCAL_COPA[3002]).toBeGreaterThan(dueGrupos);
  });

  it('las 6 fechas del grupo se intercalan y la liga termina igual', () => {
    // Jugar hasta completar la liga local (6 fechas) siguiendo los desvíos de copa
    const ligaIncompleta = () =>
      Object.values(getSave().partidos).some(
        (p) => p.competicionId === 'liga-test' && !p.jugado,
      );
    let guard = 0;
    while (ligaIncompleta()) {
      if (++guard > 40) throw new Error('el calendario intercalado no converge');
      avanzar();
    }
    const save = getSave();
    // El calendario local terminó donde debía (sin desvío colgado)
    expect(save.jornadaActual).toBe(6);
    // Las fechas de copa con due <= 6 también se jugaron (3001 y 3002: due 3 y 5)
    const copaJugadas = Object.values(save.partidos).filter(
      (p) => p.competicionId === 'copa-libertadores-2026' && p.jugado,
    );
    expect(copaJugadas.map((p) => p.fecha).sort()).toEqual([3001, 3001, 3002, 3002]);
  });
});

// ── Freno por decisiones pendientes en la bandeja ─────────────────────────────

describe('decisiones pendientes frenan el avance', () => {
  beforeEach(() => {
    useGameStore.setState({ save: armarSaveLpf(), sesion: null });
  });

  /** Inyecta en la bandeja un mensaje que espera decisión del DT. */
  function inyectarDecision(): void {
    const save = getSave();
    useGameStore.setState({
      save: {
        ...save,
        bandejaEntrada: [
          ...save.bandejaEntrada,
          {
            id: 'decision-test',
            temporada: save.temporadaActual,
            jornada: save.jornadaActual,
            remitente: 'Comisión Directiva',
            titulo: 'Decisión de test',
            cuerpo: '...',
            leido: false,
            resuelto: false,
            opciones: [
              { etiqueta: 'Sí', eventoId: 'evento-inexistente', indiceOpcion: 0 },
              { etiqueta: 'No', eventoId: 'evento-inexistente', indiceOpcion: 1 },
            ],
          },
        ],
      },
    });
  }

  it('avanzarJornada no avanza con una decisión sin tomar; decide y sigue', () => {
    inyectarDecision();
    useGameStore.getState().avanzarJornada();
    expect(getSave().jornadaActual).toBe(0); // frenado

    // El jugador decide (aunque el evento ya no exista en el catálogo, el
    // mensaje se cierra igual: nunca puede trabar la partida).
    useGameStore.getState().elegirOpcionMensaje('decision-test', 0);
    expect(getSave().bandejaEntrada.find((m) => m.id === 'decision-test')?.resuelto).toBe(true);

    useGameStore.getState().avanzarJornada();
    expect(getSave().jornadaActual).toBe(1); // liberado
  });

  it('iniciarPartidoInteractivo devuelve false con una decisión sin tomar', () => {
    inyectarDecision();
    expect(useGameStore.getState().iniciarPartidoInteractivo()).toBe(false);
    expect(getSave().jornadaActual).toBe(0);
  });
});
