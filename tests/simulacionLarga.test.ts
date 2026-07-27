// Verificación integral: juega 5 temporadas completas a través del store,
// reproduciendo el flujo real de la UI (partido interactivo por tramos para
// Quilmes, avance simple para fechas libres, cierre de temporada con Gran
// Final / Reducido interactivo). Chequea invariantes del mundo en cada cierre.

import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from '../src/state/gameStore';
import { esEquipoExterior } from '../src/domain/categorias';
import type { SaveGame } from '../src/domain/types';

// ── Helpers de flujo (imitan Desktop.tsx / MatchView.tsx) ─────────────────────

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin save');
  return save;
}

function compDeQuilmes(save: SaveGame) {
  const quilmesId = save.clubJugador;
  return (
    Object.values(save.competiciones).find((c) => c.equipos.includes(quilmesId)) ??
    Object.values(save.competiciones)[0]
  );
}

function jornadasTotales(save: SaveGame): number {
  const comp = compDeQuilmes(save);
  if (!comp) return 0;
  // LPF: las jornadas son solo la fase de zonas; las fechas 1001+/2001+ son
  // los playoffs, que se juegan intercalados (misma lógica que Desktop.tsx).
  const esLPF = comp.formato === 'apertura-clausura';
  return Math.max(
    ...Object.values(save.partidos)
      .filter((p) => p.competicionId === comp.id && (!esLPF || p.fecha < 999))
      .map((p) => p.fecha),
    0,
  );
}

/**
 * LPF: true si ambos playoffs (Apertura y Clausura) ya se jugaron completos.
 * Solo aplica cuando Quilmes JUEGA la LPF (categoriaActual = comp.id): si está
 * en un pool sin competición, los playoffs de las demás ligas se resuelven
 * invisibles al cierre y no deben frenar el avance (igual que triggerPlayoffLpf).
 */
function playoffsLpfListos(save: SaveGame): boolean {
  const club = save.equipos[save.clubJugador];
  const comp = club ? save.competiciones[club.categoriaActual] : undefined;
  if (!comp || comp.formato !== 'apertura-clausura') return true;
  if (save.playoffLpf) return false;
  const partidos = Object.values(save.partidos).filter((p) => p.competicionId === comp.id);
  return (['playoff-apertura', 'playoff-clausura'] as const).every((st) => {
    const ps = partidos.filter((p) => p.subTorneo === st);
    return ps.length > 0 && ps.every((p) => p.jugado);
  });
}

/** Flag global de test: se jugó al menos una fecha de copa internacional (3001+). */
let seJugoFechaCopa = false;

// ── Medición de goles/partido (forma no debe desviar el balance del motor) ───
// Referencia medida SIN el factor de forma en matchEngine.factorEstado, mismo
// escenario (2 seeds × 5 temporadas, Quilmes sin potenciar): 2.4364 y 2.4874
// goles/partido (promedio 2.4619). Con forma activo (factor 0.96-1.04) el
// promedio no debe moverse más de un 10% de esa referencia.
const PROMEDIO_GOLES_REFERENCIA = 2.4619;
let totalGolesMedidos = 0;
let totalPartidosMedidos = 0;
const partidosVistosMedicion = new Set<string>();

/** Acumula goles de los partidos recién jugados (diff por id contra lo ya visto). */
function acumularGoles(): void {
  const save = getSave();
  for (const p of Object.values(save.partidos)) {
    if (!p.jugado || partidosVistosMedicion.has(p.id)) continue;
    partidosVistosMedicion.add(p.id);
    totalGolesMedidos += p.golesLocal + p.golesVisitante;
    totalPartidosMedidos++;
  }
}

/**
 * Resuelve las decisiones pendientes de la bandeja (el juego ahora frena el
 * avance hasta que el DT decida): primera opción para eventos/vestuario,
 * rechazo para ofertas del exterior (mantiene el plantel estable).
 */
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
  throw new Error('decisiones pendientes que no se pudieron resolver');
}

/** Juega una jornada como lo haría el usuario: interactivo si juega Quilmes. */
function jugarProximaJornada(): void {
  resolverDecisionesPendientes();
  const store = useGameStore.getState();
  const save = getSave();
  const quilmesId = save.clubJugador;
  const proxima = save.jornadaActual + 1;
  if (proxima >= 3001) seJugoFechaCopa = true;
  const partidoQuilmes = Object.values(save.partidos).find(
    (p) =>
      p.fecha === proxima &&
      !p.jugado &&
      (p.localId === quilmesId || p.visitanteId === quilmesId),
  );
  if (partidoQuilmes) {
    const abrio = store.iniciarPartidoInteractivo();
    if (abrio) {
      useGameStore.getState().saltarAlFinal();
      useGameStore.getState().cerrarSesionPartido();
    }
    // si no abrió (forfait), iniciarPartidoInteractivo ya avanzó la jornada
  } else {
    store.avanzarJornada();
  }
  acumularGoles();
}

/**
 * Juega la temporada completa hasta que cerrarTemporada() avanza el año.
 * Devuelve el número de invocaciones de cerrarTemporada (Gran Final / Reducido
 * agregan fases intermedias). Tira si el flujo no converge.
 */
function jugarTemporadaCompleta(): void {
  const temporadaInicio = getSave().temporadaActual;
  let guard = 0;
  while (getSave().temporadaActual === temporadaInicio) {
    if (++guard > 300) {
      const s = getSave();
      const comp = compDeQuilmes(s);
      const cat = s.equipos[s.clubJugador]?.categoriaActual;
      const ps = Object.values(s.partidos).filter((p) => p.competicionId === comp?.id);
      const ap = ps.filter((p) => p.subTorneo === 'apertura');
      const st = `j=${s.jornadaActual} t=${s.temporadaActual} comp=${comp?.id}/${comp?.formato} cat=${cat} partidos=${ps.length} apertura=${ap.length}(jug ${ap.filter((p)=>p.jugado).length}) playoffAp=${ps.filter((p)=>p.subTorneo==='playoff-apertura').length} pl=${JSON.stringify(s.playoffLpf ?? null)} copa=${s.copaInternacional?.fase}`;
      throw new Error('la temporada no converge (loop infinito): ' + st);
    }
    const save = getSave();
    const copa = save.copaInternacional;
    const copaEnCurso =
      copa &&
      copa.temporada === save.temporadaActual &&
      copa.fase !== 'pendiente' &&
      copa.fase !== 'terminada';
    const totales = jornadasTotales(save);
    if (copaEnCurso && save.jornadaActual >= 3000) {
      // Desvío de copa en curso: se juega la fecha internacional.
      jugarProximaJornada();
    } else if (totales > 0 && save.jornadaActual >= totales && playoffsLpfListos(save)) {
      resolverDecisionesPendientes();
      useGameStore.getState().cerrarTemporada();
      acumularGoles();
    } else {
      jugarProximaJornada();
    }
  }
}

/** Potencia el plantel de Quilmes para forzar el camino ascenso → campeón. */
function potenciarQuilmes(): void {
  const save = getSave();
  const quilmesId = save.clubJugador;
  const jugadores = { ...save.jugadores };
  for (const id of save.equipos[quilmesId].jugadores) {
    const j = jugadores[id];
    if (!j) continue;
    jugadores[id] = {
      ...j,
      edad: Math.min(j.edad, 26),
      atributos: {
        ataque: 90,
        defensa: 90,
        pase: 90,
        fisico: 90,
        arquero: j.posicion === 'ARQ' ? 92 : 1,
      },
      potencial: 95,
      moral: 90,
    };
  }
  useGameStore.setState({ save: { ...save, jugadores } });
}

// ── Invariantes del mundo ─────────────────────────────────────────────────────

function verificarInvariantes(save: SaveGame, contexto: string): string[] {
  const errores: string[] = [];
  const err = (msg: string) => errores.push(`[${contexto}] ${msg}`);

  // 1. Competiciones: tamaño, zonas y membresía coherentes
  const vistosEnComp = new Map<string, string>();
  for (const comp of Object.values(save.competiciones)) {
    if (comp.equipos.length !== comp.cantidadEquipos) {
      err(`${comp.id}: ${comp.equipos.length} equipos (esperados ${comp.cantidadEquipos})`);
    }
    const set = new Set(comp.equipos);
    if (set.size !== comp.equipos.length) err(`${comp.id}: equipos duplicados`);
    if (comp.zonaEquipos) {
      const flat = comp.zonaEquipos.flat();
      if (flat.length !== comp.equipos.length || !flat.every((id) => set.has(id))) {
        err(`${comp.id}: zonaEquipos no particiona equipos`);
      }
      const tam = comp.zonaEquipos.map((z) => z.length);
      if (Math.max(...tam) - Math.min(...tam) > 1) {
        err(`${comp.id}: zonas desbalanceadas ${tam.join('/')}`);
      }
    }
    for (const id of comp.equipos) {
      if (vistosEnComp.has(id)) {
        err(`${id} está en ${comp.id} y en ${vistosEnComp.get(id)}`);
      }
      vistosEnComp.set(id, comp.id);
      const eq = save.equipos[id];
      if (!eq) err(`${comp.id}: equipo ${id} no existe en save.equipos`);
      else if (eq.categoriaActual !== comp.id) {
        err(`${id}: categoriaActual=${eq.categoriaActual} pero juega ${comp.id}`);
      }
    }
  }

  // 2. Fixture: cada equipo de cada comp tiene partidos de liga
  for (const comp of Object.values(save.competiciones)) {
    const deLiga = Object.values(save.partidos).filter(
      (p) => p.competicionId === comp.id && p.fecha < 999,
    );
    for (const id of comp.equipos) {
      const n = deLiga.filter((p) => p.localId === id || p.visitanteId === id).length;
      if (n === 0) err(`${comp.id}: ${id} sin partidos de liga`);
    }
  }

  // 3. Jugadores: sin NaN, cada uno referenciado por a lo sumo un equipo
  const dueño = new Map<string, string>();
  for (const eq of Object.values(save.equipos)) {
    for (const jId of eq.jugadores) {
      if (dueño.has(jId)) err(`jugador ${jId} en ${eq.id} y en ${dueño.get(jId)}`);
      dueño.set(jId, eq.id);
      const j = save.jugadores[jId];
      if (!j) {
        err(`jugador ${jId} de ${eq.id} no existe en save.jugadores`);
        continue;
      }
      for (const [k, v] of Object.entries(j.atributos)) {
        if (!Number.isFinite(v) || v < 1 || v > 99) err(`${jId}: atributo ${k}=${v}`);
      }
      if (j.forma !== undefined && (!Number.isFinite(j.forma) || j.forma < 0 || j.forma > 100)) {
        err(`${jId}: forma=${j.forma}`);
      }
      if (!Number.isFinite(j.valorMercado) || j.valorMercado < 0) {
        err(`${jId}: valorMercado=${j.valorMercado}`);
      }
      if (j.edad > 48) err(`${jId}: edad=${j.edad} (retiro no aplicado)`);
    }
  }

  // 4. Presupuestos finitos
  for (const eq of Object.values(save.equipos)) {
    if (!Number.isFinite(eq.presupuesto)) err(`${eq.id}: presupuesto=${eq.presupuesto}`);
  }

  // 5. Quilmes: plantel jugable y contratos vigentes
  const quilmes = save.equipos[save.clubJugador];
  if (quilmes.jugadores.length < 11) {
    err(`Quilmes con plantel de ${quilmes.jugadores.length} (<11)`);
  }

  // 6. Exterior: planteles estables (≥16 tras regeneración) y sin competición
  for (const eq of Object.values(save.equipos)) {
    if (!esEquipoExterior(eq.categoriaActual)) continue;
    if (vistosEnComp.has(eq.id)) err(`equipo exterior ${eq.id} metido en una competición`);
    if (eq.jugadores.length < 16) {
      err(`exterior ${eq.id}: plantel ${eq.jugadores.length} (<16)`);
    }
  }

  // 7. historialPromedios acotado a 3 temporadas
  for (const [id, h] of Object.entries(save.historialPromedios)) {
    if (h.temporadas.length > 3) err(`historialPromedios[${id}]: ${h.temporadas.length} temporadas`);
  }

  return errores;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('simulación larga (5 temporadas, flujo real de UI)', () => {
  beforeEach(() => {
    useGameStore.setState({ save: null, sesion: null });
  });

  it('camino del campeón: asciende y gana títulos en Primera', () => {
    useGameStore.getState().nuevaPartida('verificacion-campeon');
    potenciarQuilmes();

    const crónica: string[] = [];
    const todosErrores: string[] = [];
    seJugoFechaCopa = false;

    for (let t = 0; t < 5; t++) {
      const temporada = getSave().temporadaActual;
      jugarTemporadaCompleta();
      const save = getSave();
      todosErrores.push(...verificarInvariantes(save, `campeón T${temporada}`));

      const cat = save.equipos[save.clubJugador].categoriaActual;
      const logros = save.palmares.filter((p) => p.temporada === temporada).map((p) => p.logro);
      const copasT = save.campeonesHistoricos.filter(
        (c) => c.temporada === temporada && c.tipo === 'copa',
      );
      crónica.push(
        `${temporada}: → ${cat} | logros: ${logros.join('; ') || '—'}` +
          (copasT.length ? ` | copas: ${copasT.map((c) => c.competicionNombre).join(', ')}` : ''),
      );
    }

    // Reporte visible al correr con --reporter=verbose
     
    console.log('CRÓNICA CAMPEÓN\n' + crónica.join('\n'));
     
    if (todosErrores.length) console.log('ERRORES:\n' + todosErrores.join('\n'));

    expect(todosErrores).toEqual([]);
    // Con plantel 90 debe haber ascendido a Primera en algún momento
    const save = getSave();
    expect(save.equipos[save.clubJugador].categoriaActual).toContain('primera-division');
    expect(save.palmares.length).toBeGreaterThan(0);
    // La temporada avanzó 5 años
    expect(save.temporadaActual).toBe(2031);
    // Campeón de Liga en Primera → clasifica y juega la copa internacional
    expect(seJugoFechaCopa).toBe(true);
  }, 30_000);

  it('Gran Final perdida: Quilmes entra al Reducido con bye y el bracket avanza (bug v0.1.1)', () => {
    useGameStore.getState().nuevaPartida('gf-perdida-regresion');
    potenciarQuilmes();

    // Temporada regular completa (34 fechas, sin cerrar)
    while (getSave().jornadaActual < 34) jugarProximaJornada();

    // Cierre 1: Quilmes potenciado termina 1° de su zona → se genera la Gran Final
    resolverDecisionesPendientes();
    useGameStore.getState().cerrarTemporada();
    let save = getSave();
    const quilmesId = save.clubJugador;
    const gf = Object.values(save.partidos).find((p) => p.subTorneo === 'gran-final');
    expect(gf, 'Quilmes potenciado debe llegar a la Gran Final').toBeDefined();
    expect([gf!.localId, gf!.visitanteId]).toContain(quilmesId);

    // Forzar la derrota de Quilmes en la Gran Final (como la jugó el usuario)
    const esLocal = gf!.localId === quilmesId;
    const gfPerdida = {
      ...gf!,
      jugado: true,
      golesLocal: esLocal ? 0 : 3,
      golesVisitante: esLocal ? 3 : 0,
    };
    useGameStore.setState({
      save: { ...save, jornadaActual: 999, partidos: { ...save.partidos, [gf!.id]: gfPerdida } },
    });

    // Cierre 2: entra al Reducido — repechaje (ronda 1003) donde Quilmes tiene bye
    resolverDecisionesPendientes();
    useGameStore.getState().cerrarTemporada();
    save = getSave();
    expect(save.temporadaActual).toBe(2026);
    expect(save.reducidoInteractivo?.rondaNum).toBe(1003);
    const partidoQuilmes1003 = Object.values(save.partidos).find(
      (p) => p.fecha === 1003 && (p.localId === quilmesId || p.visitanteId === quilmesId),
    );
    expect(partidoQuilmes1003, 'Quilmes tiene bye en el repechaje').toBeUndefined();

    // Cierre 3 — el click que en v0.1.1 resolvía la temporada con el bracket
    // incompleto y dejaba a Quilmes afuera sin jugar. Ahora debe avanzar el
    // bracket: simular el repechaje IA y generar las semis con Quilmes.
    resolverDecisionesPendientes();
    useGameStore.getState().cerrarTemporada();
    save = getSave();
    expect(save.temporadaActual, 'la temporada NO debe resolverse con el bracket incompleto').toBe(2026);
    expect(save.reducidoInteractivo?.rondaNum).toBe(1004);
    const semiQuilmes = Object.values(save.partidos).find(
      (p) => p.fecha === 1004 && !p.jugado && (p.localId === quilmesId || p.visitanteId === quilmesId),
    );
    expect(semiQuilmes, 'Quilmes debe tener su semifinal por jugar').toBeDefined();

    // Jugar la semifinal por el flujo normal de la UI
    jugarProximaJornada();
    save = getSave();
    expect(save.partidos[semiQuilmes!.id].jugado).toBe(true);
    // Si ganó, queda la final (ronda 1005); si perdió, el bracket se auto-completó
    expect(
      save.reducidoInteractivo === undefined || save.reducidoInteractivo.rondaNum === 1005,
    ).toBe(true);

    // Terminar el año por el flujo normal: debe converger sin colgarse
    jugarTemporadaCompleta();
    expect(getSave().temporadaActual).toBe(2027);
  }, 60_000);

  it('mundo estable con Quilmes sin potenciar (2 seeds × 5 temporadas)', () => {
    for (const seed of ['beta-seed-1', 'beta-seed-2']) {
      useGameStore.setState({ save: null, sesion: null });
      useGameStore.getState().nuevaPartida(seed);
      const todosErrores: string[] = [];
      const jugadoresPorTemporada: number[] = [];
      partidosVistosMedicion.clear();
      totalGolesMedidos = 0;
      totalPartidosMedidos = 0;

      for (let t = 0; t < 5; t++) {
        const temporada = getSave().temporadaActual;
        jugarTemporadaCompleta();
        const save = getSave();
        todosErrores.push(...verificarInvariantes(save, `${seed} T${temporada}`));
        jugadoresPorTemporada.push(Object.keys(save.jugadores).length);
      }


      if (todosErrores.length) console.log(`ERRORES ${seed}:\n` + todosErrores.join('\n'));
      expect(todosErrores).toEqual([]);

      // El save no crece sin techo: la población de jugadores se mantiene acotada
      const primero = jugadoresPorTemporada[0];
      const ultimo = jugadoresPorTemporada[jugadoresPorTemporada.length - 1];
      expect(ultimo).toBeLessThan(primero * 1.5);

      // La forma (racha anímica) no debe correrse del rango del motor
      const promedioGoles = totalGolesMedidos / totalPartidosMedidos;

      console.log(`${seed}: goles/partido=${promedioGoles.toFixed(4)} (referencia ${PROMEDIO_GOLES_REFERENCIA})`);
      expect(promedioGoles).toBeGreaterThan(PROMEDIO_GOLES_REFERENCIA * 0.9);
      expect(promedioGoles).toBeLessThan(PROMEDIO_GOLES_REFERENCIA * 1.1);
    }
  }, 120_000);
});
