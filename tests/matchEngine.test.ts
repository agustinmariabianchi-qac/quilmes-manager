// Tests de Fase 2 — GDD §5.3: superioridad, localía, distribución de goles y
// determinismo. Los estadísticos usan equipos sintéticos de media controlada
// para aislar el motor de los datos reales.

import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import {
  calcularFuerzas,
  elegirOnce,
  simularPartido,
  simularSegmento,
  staminaEnPartido,
  type AlineacionEquipo,
  type OpcionesPartido,
} from '../src/engine/matchEngine';
import { cargarMundoInicial } from '../src/data/loader';
import type { Equipo, Jugador, Posicion } from '../src/domain/types';

// ── Fábrica de equipos sintéticos ────────────────────────────────────────────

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
    contrato: { salarioSemanal: 1000, expiraTemporada: 2028 },
    valorMercado: 100000,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
}

const POSICIONES_11: Posicion[] = [
  'ARQ',
  'DEF', 'DEF', 'DEF', 'DEF',
  'MED', 'MED', 'MED', 'MED',
  'DEL', 'DEL',
];

function crearAlineacion(
  idEquipo: string,
  media: number,
  posiciones: Posicion[] = POSICIONES_11,
): AlineacionEquipo {
  const titulares = posiciones.map((pos, i) =>
    jugadorSintetico(`${idEquipo}-${i}`, pos, media, i + 1),
  );
  const equipo: Equipo = {
    id: idEquipo,
    nombre: idEquipo,
    nombreCorto: idEquipo,
    estadio: 'Estadio Sintético',
    colores: { primario: '#000000', secundario: '#ffffff' },
    jugadores: titulares.map((j) => j.id),
    presupuesto: 0,
    reputacion: 50,
    hinchada: 50,
    categoriaActual: 'primera-nacional-2026',
    esControladoPorJugador: false,
  };
  return { equipo, titulares };
}

function simular(
  seed: string,
  local: AlineacionEquipo,
  visitante: AlineacionEquipo,
  modificadores?: OpcionesPartido['modificadores'],
) {
  return simularPartido({
    id: `p-${seed}`,
    competicionId: 'primera-nacional-2026',
    fecha: 1,
    local,
    visitante,
    rng: crearRng(seed),
    modificadores,
  });
}

// ── §5.3 Tests obligatorios ──────────────────────────────────────────────────

describe('matchEngine — determinismo', () => {
  it('misma seed → mismo partido, evento por evento', () => {
    const a = simular('det', crearAlineacion('quilmes', 68), crearAlineacion('rival', 64));
    const b = simular('det', crearAlineacion('quilmes', 68), crearAlineacion('rival', 64));
    expect(a).toEqual(b);
  });

  it('seeds distintas → partidos distintos (al menos uno de cinco)', () => {
    const base = simular('seed-0', crearAlineacion('a', 65), crearAlineacion('b', 65));
    const distintos = [1, 2, 3, 4, 5].map((i) => {
      const p = simular(`seed-${i}`, crearAlineacion('a', 65), crearAlineacion('b', 65));
      return JSON.stringify(p.eventos) !== JSON.stringify(base.eventos);
    });
    expect(distintos.some(Boolean)).toBe(true);
  });
});

describe('matchEngine — equipo muy superior (media 78 vs 60)', () => {
  it('gana la mayoría de las veces, pero no siempre', () => {
    const N = 300;
    let victorias = 0;
    let noVictorias = 0;
    for (let i = 0; i < N; i++) {
      const p = simular(`sup-${i}`, crearAlineacion('grande', 78), crearAlineacion('chico', 60));
      if (p.golesLocal > p.golesVisitante) victorias++;
      else noVictorias++;
    }
    expect(victorias / N).toBeGreaterThan(0.7);
    expect(noVictorias).toBeGreaterThan(0); // el fútbol no es justo
  });

  it('también es favorito jugando de visitante', () => {
    const N = 300;
    let victorias = 0;
    for (let i = 0; i < N; i++) {
      const p = simular(`supv-${i}`, crearAlineacion('chico', 60), crearAlineacion('grande', 78));
      if (p.golesVisitante > p.golesLocal) victorias++;
    }
    expect(victorias / N).toBeGreaterThan(0.6);
  });
});

describe('matchEngine — localía (equipos parejos, media 65)', () => {
  it('da una ventaja medible en victorias y goles', () => {
    const N = 400;
    let victoriasLocal = 0;
    let victoriasVisitante = 0;
    let golesLocal = 0;
    let golesVisitante = 0;
    for (let i = 0; i < N; i++) {
      const p = simular(`loc-${i}`, crearAlineacion('a', 65), crearAlineacion('b', 65));
      golesLocal += p.golesLocal;
      golesVisitante += p.golesVisitante;
      if (p.golesLocal > p.golesVisitante) victoriasLocal++;
      if (p.golesVisitante > p.golesLocal) victoriasVisitante++;
    }
    expect(victoriasLocal).toBeGreaterThan(victoriasVisitante);
    expect(golesLocal / N).toBeGreaterThan(golesVisitante / N + 0.15);
  });
});

describe('matchEngine — distribución de goles (equipos parejos)', () => {
  it('promedio ~2.5 por partido y mayoría de partidos con 0-4 goles', () => {
    const N = 500;
    let total = 0;
    let de0a4 = 0;
    for (let i = 0; i < N; i++) {
      const p = simular(`dist-${i}`, crearAlineacion('a', 65), crearAlineacion('b', 65));
      const goles = p.golesLocal + p.golesVisitante;
      total += goles;
      if (goles <= 4) de0a4++;
    }
    expect(total / N).toBeGreaterThan(2.0);
    expect(total / N).toBeLessThan(3.1);
    expect(de0a4 / N).toBeGreaterThan(0.8);
  });
});

describe('matchEngine — consistencia del Partido', () => {
  it('los eventos de gol coinciden con el marcador y todo evento es coherente', () => {
    const local = crearAlineacion('quilmes', 68);
    const visitante = crearAlineacion('rival', 64);
    const idsLocal = new Set(local.titulares.map((j) => j.id));
    const idsVisitante = new Set(visitante.titulares.map((j) => j.id));
    for (let i = 0; i < 50; i++) {
      const p = simular(`cons-${i}`, local, visitante);
      const golesEvLocal = p.eventos.filter(
        (e) => e.tipo === 'gol' && e.equipoId === 'quilmes',
      ).length;
      const golesEvVisitante = p.eventos.filter(
        (e) => e.tipo === 'gol' && e.equipoId === 'rival',
      ).length;
      expect(golesEvLocal).toBe(p.golesLocal);
      expect(golesEvVisitante).toBe(p.golesVisitante);
      let minutoAnterior = 0;
      for (const e of p.eventos) {
        expect(e.minuto).toBeGreaterThanOrEqual(1);
        expect(e.minuto).toBeLessThanOrEqual(90);
        expect(e.minuto).toBeGreaterThanOrEqual(minutoAnterior); // ordenados
        minutoAnterior = e.minuto;
        expect(e.relato.length).toBeGreaterThan(0);
        const ids = e.equipoId === 'quilmes' ? idsLocal : idsVisitante;
        expect(ids.has(e.jugadorId), `${e.tipo} de ${e.jugadorId}`).toBe(true);
      }
      expect(p.jugado).toBe(true);
    }
  });

  it('rechaza alineaciones que no tengan 11 titulares', () => {
    const local = crearAlineacion('a', 65);
    const visitante = crearAlineacion('b', 65);
    expect(() =>
      simularPartido({
        id: 'x',
        competicionId: 'c',
        fecha: 1,
        local: { ...local, titulares: local.titulares.slice(0, 10) },
        visitante,
        rng: crearRng('x'),
      }),
    ).toThrow(/11 titulares/);
  });
});

describe('matchEngine — modificadores de eventos (GDD §9)', () => {
  it('un sesgo positivo del local aumenta sus goles en partidos parejos', () => {
    const N = 400;
    let golesSinSesgo = 0;
    let golesConSesgo = 0;
    for (let i = 0; i < N; i++) {
      const sin = simular(`sesgo-${i}`, crearAlineacion('a', 65), crearAlineacion('b', 65));
      const con = simular(`sesgo-${i}`, crearAlineacion('a', 65), crearAlineacion('b', 65), {
        sesgoLocal: 0.1,
      });
      golesSinSesgo += sin.golesLocal;
      golesConSesgo += con.golesLocal;
    }
    expect(golesConSesgo / N).toBeGreaterThan(golesSinSesgo / N + 0.2);
  });

  it('en partidos NO parejos el sesgo se ignora (solo opera en partidos ajustados)', () => {
    const sin = simular('despareja', crearAlineacion('grande', 78), crearAlineacion('chico', 60));
    const con = simular('despareja', crearAlineacion('grande', 78), crearAlineacion('chico', 60), {
      sesgoLocal: 0.2,
      sesgoVisitante: -0.2,
    });
    expect(con).toEqual(sin);
  });
});

describe('matchEngine — sesgo por relación con la AFA (GDD §9, mismo mecanismo que la bruja)', () => {
  /** Alineación parejo con el club del jugador marcado como local o visitante. */
  function alineacionJugador(idEquipo: string, media: number): AlineacionEquipo {
    const a = crearAlineacion(idEquipo, media);
    return { ...a, equipo: { ...a.equipo, esControladoPorJugador: true } };
  }

  function simularConFlags(
    seed: string,
    flags?: Record<string, number>,
  ) {
    return simularPartido({
      id: `p-${seed}`,
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: alineacionJugador('quilmes', 65),
      visitante: crearAlineacion('rival', 65),
      rng: crearRng(seed),
      flags,
    });
  }

  it('relacionAfa >= 75 aumenta los goles del club del jugador en partidos parejos', () => {
    const N = 400;
    let sinAfa = 0;
    let conAfa = 0;
    for (let i = 0; i < N; i++) {
      sinAfa += simularConFlags(`afa-alta-${i}`).golesLocal;
      conAfa += simularConFlags(`afa-alta-${i}`, { relacionAfa: 90 }).golesLocal;
    }
    expect(conAfa / N).toBeGreaterThan(sinAfa / N + 0.05);
  });

  it('relacionAfa <= 25 reduce los goles del club del jugador en partidos parejos', () => {
    const N = 400;
    let sinAfa = 0;
    let conAfa = 0;
    for (let i = 0; i < N; i++) {
      sinAfa += simularConFlags(`afa-baja-${i}`).golesLocal;
      conAfa += simularConFlags(`afa-baja-${i}`, { relacionAfa: 10 }).golesLocal;
    }
    expect(conAfa / N).toBeLessThan(sinAfa / N - 0.05);
  });

  it('relacionAfa neutral (50, o sin flag) es idéntico a no tener flags — determinismo de saves existentes', () => {
    const base = simularConFlags('afa-neutral');
    const conFlagNeutral = simularConFlags('afa-neutral', { relacionAfa: 50 });
    const sinFlags = simularPartido({
      id: 'p-afa-neutral',
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: alineacionJugador('quilmes', 65),
      visitante: crearAlineacion('rival', 65),
      rng: crearRng('afa-neutral'),
    });
    expect(conFlagNeutral).toEqual(base);
    expect(sinFlags).toEqual(base);
  });

  it('en partidos NO parejos el sesgo AFA se ignora', () => {
    const sin = simularPartido({
      id: 'p-afa-despareja',
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: alineacionJugador('quilmes', 78),
      visitante: crearAlineacion('rival', 60),
      rng: crearRng('afa-despareja'),
    });
    const con = simularPartido({
      id: 'p-afa-despareja',
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: alineacionJugador('quilmes', 78),
      visitante: crearAlineacion('rival', 60),
      rng: crearRng('afa-despareja'),
      flags: { relacionAfa: 95 },
    });
    expect(con).toEqual(sin);
  });

  it('sin esControladoPorJugador en ninguno de los dos lados, relacionAfa no tiene efecto', () => {
    const sin = simularPartido({
      id: 'p-afa-sin-jugador',
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: crearAlineacion('a', 65),
      visitante: crearAlineacion('b', 65),
      rng: crearRng('afa-sin-jugador'),
    });
    const con = simularPartido({
      id: 'p-afa-sin-jugador',
      competicionId: 'primera-nacional-2026',
      fecha: 1,
      local: crearAlineacion('a', 65),
      visitante: crearAlineacion('b', 65),
      rng: crearRng('afa-sin-jugador'),
      flags: { relacionAfa: 90 },
    });
    expect(con).toEqual(sin);
  });
});

describe('elegirOnce', () => {
  it('arma un 11 válido con el plantel real de Quilmes', () => {
    const mundo = cargarMundoInicial();
    const plantel = mundo.equipos.quilmes.jugadores.map((id) => mundo.jugadores[id]);
    const once = elegirOnce(plantel);
    expect(once).toHaveLength(11);
    expect(once.filter((j) => j.posicion === 'ARQ')).toHaveLength(1);
    expect(new Set(once.map((j) => j.id)).size).toBe(11);
  });

  it('excluye lesionados', () => {
    const mundo = cargarMundoInicial();
    const plantel = mundo.equipos.quilmes.jugadores.map((id) => mundo.jugadores[id]);
    const mejorArquero = elegirOnce(plantel).find((j) => j.posicion === 'ARQ')!;
    const conLesion = plantel.map((j) =>
      j.id === mejorArquero.id
        ? { ...j, lesionado: { activa: true, semanasRestantes: 3 } }
        : j,
    );
    const once = elegirOnce(conLesion);
    expect(once.map((j) => j.id)).not.toContain(mejorArquero.id);
  });

  it('smoke test: Quilmes real vs sintético se puede simular', () => {
    const mundo = cargarMundoInicial();
    const plantel = mundo.equipos.quilmes.jugadores.map((id) => mundo.jugadores[id]);
    const local: AlineacionEquipo = {
      equipo: mundo.equipos.quilmes,
      titulares: elegirOnce(plantel),
    };
    const p = simular('quilmes-real', local, crearAlineacion('rival', 65));
    expect(p.jugado).toBe(true);
    expect(p.golesLocal).toBeGreaterThanOrEqual(0);
    expect(p.eventos.length).toBeGreaterThan(0);
  });
});

describe('elegirOnce — formaciones', () => {
  // Plantel con jugadores de sobra en cada línea para que la formación se cumpla exacta.
  function plantelVariado(): Jugador[] {
    const jugadores: Jugador[] = [];
    let n = 0;
    const agregar = (pos: Posicion, cant: number) => {
      for (let i = 0; i < cant; i++) jugadores.push(jugadorSintetico(`p${n++}`, pos, 65, n));
    };
    agregar('ARQ', 3);
    agregar('DEF', 7);
    agregar('MED', 7);
    agregar('DEL', 7);
    return jugadores;
  }

  it('4-3-3 arma 1 ARQ, 4 DEF, 3 MED y 3 DEL', () => {
    const once = elegirOnce(plantelVariado(), '4-3-3');
    expect(once).toHaveLength(11);
    expect(once.filter((j) => j.posicion === 'ARQ')).toHaveLength(1);
    expect(once.filter((j) => j.posicion === 'DEF')).toHaveLength(4);
    expect(once.filter((j) => j.posicion === 'MED')).toHaveLength(3);
    expect(once.filter((j) => j.posicion === 'DEL')).toHaveLength(3);
  });

  it('5-3-2 arma 5 defensores; 3-4-3 arma 3 delanteros', () => {
    const cinco = elegirOnce(plantelVariado(), '5-3-2');
    expect(cinco.filter((j) => j.posicion === 'DEF')).toHaveLength(5);
    const tresAtras = elegirOnce(plantelVariado(), '3-4-3');
    expect(tresAtras.filter((j) => j.posicion === 'DEL')).toHaveLength(3);
    expect(tresAtras.filter((j) => j.posicion === 'DEF')).toHaveLength(3);
  });

  it('default sigue siendo 4-4-2', () => {
    const once = elegirOnce(plantelVariado());
    expect(once.filter((j) => j.posicion === 'DEF')).toHaveLength(4);
    expect(once.filter((j) => j.posicion === 'MED')).toHaveLength(4);
    expect(once.filter((j) => j.posicion === 'DEL')).toHaveLength(2);
  });
});

describe('matchEngine — sistema de juego', () => {
  it('ofensivo marca más goles que defensivo (mismo rival, misma seed)', () => {
    const N = 300;
    let golesOf = 0;
    let golesDef = 0;
    for (let i = 0; i < N; i++) {
      const of = simularPartido({
        id: `of-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
        rng: crearRng(`sis-${i}`), sistemaLocal: 'ofensivo',
      });
      const def = simularPartido({
        id: `def-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
        rng: crearRng(`sis-${i}`), sistemaLocal: 'defensivo',
      });
      golesOf += of.golesLocal;
      golesDef += def.golesLocal;
    }
    expect(golesOf).toBeGreaterThan(golesDef);
  });

  it('un equipo defensivo recibe menos goles que uno ofensivo', () => {
    const N = 300;
    let recibeOf = 0;
    let recibeDef = 0;
    for (let i = 0; i < N; i++) {
      const of = simularPartido({
        id: `rof-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
        rng: crearRng(`rsis-${i}`), sistemaLocal: 'ofensivo',
      });
      const def = simularPartido({
        id: `rdef-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
        rng: crearRng(`rsis-${i}`), sistemaLocal: 'defensivo',
      });
      recibeOf += of.golesVisitante;
      recibeDef += def.golesVisitante;
    }
    expect(recibeDef).toBeLessThan(recibeOf);
  });
});

describe('matchEngine — formación', () => {
  const POS_343: Posicion[] = [
    'ARQ', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'DEL', 'DEL', 'DEL',
  ];
  const POS_532: Posicion[] = [
    'ARQ', 'DEF', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'DEL', 'DEL',
  ];

  it('declarar 4-4-2 con un XI natural 4-4-2 no cambia las fuerzas (base de calibración)', () => {
    const { titulares } = crearAlineacion('a', 65);
    expect(calcularFuerzas(titulares, 1, '4-4-2')).toEqual(calcularFuerzas(titulares, 1));
  });

  it('a igual media, 3-4-3 tiene más ataque y menos defensa que 5-3-2', () => {
    const f343 = calcularFuerzas(crearAlineacion('a', 65, POS_343).titulares, 1, '3-4-3');
    const f532 = calcularFuerzas(crearAlineacion('b', 65, POS_532).titulares, 1, '5-3-2');
    expect(f343.ataque).toBeGreaterThan(f532.ataque);
    expect(f343.defensa).toBeLessThan(f532.defensa);
  });

  it('jugadores fuera de posición rinden menos que un XI natural de la formación', () => {
    // XI natural 4-4-2 forzado a 3-4-3: un DEF termina jugando de DEL penalizado.
    const forzado = calcularFuerzas(crearAlineacion('a', 65).titulares, 1, '3-4-3');
    const natural = calcularFuerzas(crearAlineacion('b', 65, POS_343).titulares, 1, '3-4-3');
    expect(forzado.ataque).toBeLessThan(natural.ataque);
  });

  it('jugando 3-4-3 se marca y se recibe más que jugando 5-3-2 (misma media)', () => {
    const N = 300;
    let marca343 = 0;
    let marca532 = 0;
    let recibe343 = 0;
    let recibe532 = 0;
    for (let i = 0; i < N; i++) {
      const p343 = simularPartido({
        id: `f343-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65, POS_343), visitante: crearAlineacion('b', 65),
        rng: crearRng(`form-${i}`), formacionLocal: '3-4-3',
      });
      const p532 = simularPartido({
        id: `f532-${i}`, competicionId: 'c', fecha: 1,
        local: crearAlineacion('a', 65, POS_532), visitante: crearAlineacion('b', 65),
        rng: crearRng(`form-${i}`), formacionLocal: '5-3-2',
      });
      marca343 += p343.golesLocal;
      marca532 += p532.golesLocal;
      recibe343 += p343.golesVisitante;
      recibe532 += p532.golesVisitante;
    }
    expect(marca343).toBeGreaterThan(marca532);
    expect(recibe343).toBeGreaterThan(recibe532);
  });

  it('la formación declarada también influye en los tramos (simularSegmento)', () => {
    const N = 400;
    let marcaOfensiva = 0;
    let marcaDefensiva = 0;
    for (let i = 0; i < N; i++) {
      const of = simularSegmento({
        local: crearAlineacion('a', 65, POS_343), visitante: crearAlineacion('b', 65),
        desde: 46, hasta: 90, rng: crearRng(`segf-${i}`), formacionLocal: '3-4-3',
      });
      const df = simularSegmento({
        local: crearAlineacion('a', 65, POS_532), visitante: crearAlineacion('b', 65),
        desde: 46, hasta: 90, rng: crearRng(`segf-${i}`), formacionLocal: '5-3-2',
      });
      marcaOfensiva += of.golesLocal;
      marcaDefensiva += df.golesLocal;
    }
    expect(marcaOfensiva).toBeGreaterThan(marcaDefensiva);
  });
});

describe('simularSegmento — tramos', () => {
  it('los eventos caen dentro del rango de minutos del tramo', () => {
    for (let i = 0; i < 30; i++) {
      const res = simularSegmento({
        local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
        desde: 46, hasta: 60, rng: crearRng(`seg-${i}`),
      });
      for (const e of res.eventos) {
        expect(e.minuto).toBeGreaterThanOrEqual(46);
        expect(e.minuto).toBeLessThanOrEqual(60);
      }
    }
  });

  it('determinismo: misma seed → mismo tramo', () => {
    const a = simularSegmento({
      local: crearAlineacion('a', 66), visitante: crearAlineacion('b', 64),
      desde: 1, hasta: 45, rng: crearRng('det-seg'),
    });
    const b = simularSegmento({
      local: crearAlineacion('a', 66), visitante: crearAlineacion('b', 64),
      desde: 1, hasta: 45, rng: crearRng('det-seg'),
    });
    expect(a).toEqual(b);
  });

  it('los 4 tramos juntos producen un partido con goles plausibles', () => {
    const tramos = [
      { desde: 1, hasta: 45 },
      { desde: 46, hasta: 60 },
      { desde: 61, hasta: 75 },
      { desde: 76, hasta: 90 },
    ];
    let totalGoles = 0;
    const N = 200;
    for (let i = 0; i < N; i++) {
      let g = 0;
      tramos.forEach((t, idx) => {
        const res = simularSegmento({
          local: crearAlineacion('a', 65), visitante: crearAlineacion('b', 65),
          desde: t.desde, hasta: t.hasta, rng: crearRng(`full-${i}-t${idx}`),
        });
        g += res.golesLocal + res.golesVisitante;
      });
      totalGoles += g;
    }
    // Promedio por partido en una banda razonable (no estalla ni se apaga).
    expect(totalGoles / N).toBeGreaterThan(1.5);
    expect(totalGoles / N).toBeLessThan(3.6);
  });
});

describe('calcularFuerzas', () => {
  it('un 11 plano de media M tiene fuerzas cerca de M (escaladas por estado)', () => {
    const { titulares } = crearAlineacion('plano', 70);
    const f = calcularFuerzas(titulares);
    // moral 70 y condición 100 → factor ~0.976
    expect(f.ataque).toBeGreaterThan(70 * 0.93);
    expect(f.ataque).toBeLessThan(70);
    expect(f.defensa).toBeGreaterThan(70 * 0.93);
    expect(f.defensa).toBeLessThan(70);
  });

  it('avanzado el partido, un 11 viejo rinde menos que al arranque', () => {
    const { titulares } = crearAlineacion('viejos', 70);
    const viejos = titulares.map((j) => ({ ...j, edad: 35 }));
    const arranque = calcularFuerzas(viejos, 1);
    const final = calcularFuerzas(viejos, 85);
    expect(final.ataque).toBeLessThan(arranque.ataque);
    expect(final.defensa).toBeLessThan(arranque.defensa);
  });
});

describe('staminaEnPartido — energía intra-partido', () => {
  const base = (edad: number, fisico: number) => ({
    ...jugadorSintetico('x', 'MED', fisico, 1),
    edad,
  });

  it('al minuto 1 la energía es prácticamente plena', () => {
    expect(staminaEnPartido(base(30, 60), 1)).toBeGreaterThan(0.99);
  });

  it('la energía baja a lo largo del partido', () => {
    const j = base(30, 60);
    expect(staminaEnPartido(j, 90)).toBeLessThan(staminaEnPartido(j, 45));
    expect(staminaEnPartido(j, 45)).toBeLessThan(staminaEnPartido(j, 1));
  });

  it('un joven aguanta el final mejor que un veterano (mismo físico)', () => {
    const joven = base(20, 70);
    const veterano = base(36, 70);
    expect(staminaEnPartido(joven, 90)).toBeGreaterThan(staminaEnPartido(veterano, 90));
  });

  it('el veterano se queda sin piernas al final; el joven casi entero', () => {
    expect(staminaEnPartido(base(36, 60), 88)).toBeLessThan(0.8); // no puede terminar
    expect(staminaEnPartido(base(20, 80), 88)).toBeGreaterThan(0.9); // llega entero
  });

  it('más físico (resistencia) = más aguante al final', () => {
    expect(staminaEnPartido(base(30, 90), 90)).toBeGreaterThan(staminaEnPartido(base(30, 40), 90));
  });
});
