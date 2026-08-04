// Simulador de temporada completa — modo "SIMULAR TEMPORADA".
// Reproduce el flujo real de la UI (mismo patrón que tests/simulacionLarga):
// partido interactivo con "saltar al final" cuando juega Quilmes, avance simple
// en fechas libres, resolución de decisiones de bandeja según las políticas que
// eligió el DT en el wizard, y cierre de temporada (Gran Final / Reducido /
// playoffs / copa incluidos). Corre async con yields para que la UI respire.

import { useGameStore } from './gameStore';
import type {
  Jugador,
  MensajeInbox,
  NombreFormacion,
  SaveGame,
  SistemaJuego,
} from '../domain/types';
import { procesarTransferencia } from '../engine/transferEngine';
import { etiquetaFaseCopa, nombreCopa } from '../engine/copaEngine';
import { esEquipoExterior } from '../domain/categorias';
import {
  relacionAfa,
  relacionHinchada,
  resolverElegirOpcion,
} from '../engine/eventEngine';
import {
  resolverEventoVestuario,
  seedResolucionVestuario,
} from '../engine/vestuarioEngine';
import {
  estadoPrensa,
  etiquetaMoralPlantel,
  etiquetaRelacionAfa,
  etiquetaRelacionHinchada,
} from '../engine/afaEngine';
import { crearRng } from '../engine/rng';

// ── Configuración elegida en el wizard ───────────────────────────────────────

/** Qué hacer cuando llega una oferta del exterior por una figura. */
export type PoliticaOfertas = 'vender' | 'solo-grandes' | 'retener';
/** Cómo encarar los dilemas de la bandeja (eventos, vestuario). */
export type PoliticaDilemas = 'prudente' | 'audaz';

/** Las tres puntas del triángulo del DT (GDD §9). */
export type Relacion = 'afa' | 'hinchada' | 'vestuario';

export const RELACIONES: readonly Relacion[] = ['afa', 'hinchada', 'vestuario'] as const;

/**
 * Cuánto le importa al DT cada punta del triángulo. No se elige a dedo: sale de
 * las respuestas indirectas del wizard, donde cada respuesta suma un punto a la
 * relación que delata. Un DT que contesta las dos preguntas para el mismo lado
 * queda con un peso 2 (bandera única); si las reparte, tiene un primario y un
 * secundario.
 */
export type PesosRelacion = Record<Relacion, number>;

export const PESOS_NEUTROS: PesosRelacion = { afa: 0, hinchada: 0, vestuario: 0 };

export interface ConfigSimulacion {
  formacion: NombreFormacion;
  sistema: SistemaJuego;
  politicaOfertas: PoliticaOfertas;
  politicaDilemas: PoliticaDilemas;
  /** A quién prefiere tener contento el DT ante cada decisión de la temporada. */
  prioridades: PesosRelacion;
  /** Jugadores propios a vender antes de arrancar (ids). */
  ventas: string[];
  /** Refuerzos a comprar antes de arrancar. */
  compras: { jugadorId: string; equipoActualId: string }[];
}

export interface MovimientoResumen {
  nombre: string;
  monto: number;
}

export interface ResumenTemporada {
  temporada: number;
  nombreCompeticion: string;
  categoriaAntes: string;
  categoriaDespues: string;
  ascendio: boolean;
  descendio: boolean;
  /** Logros nuevos registrados en el palmarés durante la simulación. */
  logros: string[];
  posicionFinal: number | null;
  record: { pj: number; pg: number; pe: number; pp: number; gf: number; gc: number };
  goleadores: { nombre: string; goles: number; asistencias: number }[];
  presupuestoInicial: number;
  presupuestoFinal: number;
  ventas: MovimientoResumen[];
  compras: MovimientoResumen[];
  /** Jugadores que se fueron durante la temporada (ofertas del exterior, etc.). */
  bajasTemporada: string[];
  /** Resultado de la copa internacional, si Quilmes la jugó. */
  copa: string | null;
  /** Cómo quedó el triángulo del DT al cerrar (etiquetas cualitativas, sin números). */
  relaciones: { afa: string; hinchada: string; vestuario: string };
  /** Veces que el DT habló en la sala de prensa durante la temporada. */
  declaraciones: number;
}

// ── Helpers de flujo (mismo criterio que Desktop.tsx / el harness de tests) ──

function getSave(): SaveGame {
  const save = useGameStore.getState().save;
  if (!save) throw new Error('sin partida en curso');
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
  const esLPF = comp.formato === 'apertura-clausura';
  return Math.max(
    ...Object.values(save.partidos)
      .filter((p) => p.competicionId === comp.id && (!esLPF || p.fecha < 999))
      .map((p) => p.fecha),
    0,
  );
}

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

// ── El triángulo del DT: cómo se elige cada decisión ─────────────────────────

/** Moral promedio del plantel — el "número" del vestuario. */
function moralPlantel(save: SaveGame): number {
  const club = save.equipos[save.clubJugador];
  const morales = (club?.jugadores ?? [])
    .map((id) => save.jugadores[id]?.moral)
    .filter((m): m is number => typeof m === 'number');
  if (morales.length === 0) return 0;
  return morales.reduce((a, b) => a + b, 0) / morales.length;
}

/** Foto de las tres puntas del triángulo en un save dado. */
function pulso(save: SaveGame): PesosRelacion {
  return {
    afa: relacionAfa(save),
    hinchada: relacionHinchada(save),
    vestuario: moralPlantel(save),
  };
}

/**
 * Cuánto le sirve al DT pasar de `antes` a `despues`, según lo que le importa.
 * Positivo = la decisión favorece a quien el DT eligió cuidar.
 */
function puntaje(antes: PesosRelacion, despues: PesosRelacion, pesos: PesosRelacion): number {
  return RELACIONES.reduce((acc, r) => acc + (despues[r] - antes[r]) * pesos[r], 0);
}

/**
 * Aplica una opción SIN tocar el store: los dos resolvers son puros, así que se
 * puede probar cada opción sobre una copia y quedarse con la que más conviene.
 * El sorteo del vestuario usa la misma semilla que usará el store al elegirla
 * de verdad, así que lo que se mide en seco es exactamente lo que va a pasar.
 */
function aplicarOpcionEnSeco(save: SaveGame, mensaje: MensajeInbox, indice: number): SaveGame {
  if (mensaje.vestuario) {
    return resolverEventoVestuario(
      save,
      mensaje.id,
      indice,
      crearRng(seedResolucionVestuario(save, mensaje.id, indice)),
    );
  }
  return resolverElegirOpcion(save, mensaje.id, indice);
}

/**
 * Elige qué opción tomar ante un dilema. Prueba todas en seco y se queda con
 * las que mejor tratan a la relación que el DT decidió cuidar; entre las que
 * empatan (o cuando el dilema no mueve el triángulo para ningún lado, como los
 * que solo tocan la plata) desempata la política prudente/audaz de siempre.
 */
export function elegirIndiceOpcion(
  save: SaveGame,
  mensaje: MensajeInbox,
  config: ConfigSimulacion,
): number {
  const indices = mensaje.opciones.map((_, i) => i);
  const desempatar = (candidatos: number[]) =>
    config.politicaDilemas === 'audaz'
      ? candidatos[candidatos.length - 1]
      : candidatos[0];

  const leImporta = RELACIONES.some((r) => config.prioridades[r] > 0);
  if (!leImporta) return desempatar(indices);

  const antes = pulso(save);
  const puntajes = indices.map((i) =>
    puntaje(antes, pulso(aplicarOpcionEnSeco(save, mensaje, i)), config.prioridades),
  );
  const maximo = Math.max(...puntajes);
  // Empate técnico: deltas de moral/relación son enteros chicos, pero el
  // promedio del plantel es fraccionario — un epsilon evita elegir por ruido.
  const mejores = indices.filter((i) => maximo - puntajes[i] < 0.01);
  return desempatar(mejores);
}

/** Resuelve las decisiones pendientes según las políticas del wizard. */
function resolverDecisiones(config: ConfigSimulacion, bajas: string[]): void {
  for (let guard = 0; guard < 50; guard++) {
    const save = getSave();
    const pendiente = save.bandejaEntrada.find(
      (m) => !m.resuelto && (m.opciones.length > 0 || m.oferta),
    );
    if (!pendiente) return;
    const store = useGameStore.getState();
    if (pendiente.oferta) {
      const jugador = save.jugadores[pendiente.oferta.jugadorId];
      const valor = jugador?.valorMercado ?? 0;
      const aceptar =
        config.politicaOfertas === 'vender' ||
        (config.politicaOfertas === 'solo-grandes' && pendiente.oferta.monto >= valor * 1.5);
      if (aceptar && jugador) bajas.push(jugador.nombre);
      store.resolverOfertaExterior(pendiente.id, aceptar);
    } else {
      store.elegirOpcionMensaje(pendiente.id, elegirIndiceOpcion(save, pendiente, config));
    }
  }
  throw new Error('decisiones pendientes que no se pudieron resolver');
}

/**
 * Si hoy hay conferencia, el DT habla para el lado que eligió cuidar. Solo
 * habla si algo le suma: cuando todo el temario del día lo perjudica, se calla
 * (el silencio también es una decisión). Devuelve true si declaró.
 */
function hablarEnPrensa(config: ConfigSimulacion): boolean {
  const save = getSave();
  const prensa = estadoPrensa(save);
  if (!prensa.abierta || prensa.yaDeclaro || prensa.declaraciones.length === 0) return false;
  if (!RELACIONES.some((r) => config.prioridades[r] > 0)) return false;

  let mejor: { id: string; valor: number } | null = null;
  for (const d of prensa.declaraciones) {
    const valor =
      d.deltaAfa * config.prioridades.afa +
      d.deltaHinchada * config.prioridades.hinchada +
      d.deltaMoral * config.prioridades.vestuario;
    if (!mejor || valor > mejor.valor) mejor = { id: d.id, valor };
  }
  if (!mejor || mejor.valor <= 0) return false;

  // Se aplica por el store para que quede autosaveado como cualquier decisión.
  useGameStore.getState().declararEnPrensa(mejor.id);
  return true;
}

/** Juega la próxima jornada como lo haría el usuario (saltar al final si juega Quilmes). */
function jugarProximaJornada(
  config: ConfigSimulacion,
  bajas: string[],
  contadorPrensa: { total: number },
): void {
  resolverDecisiones(config, bajas);
  // La sala se abre con el partido recién jugado, igual que en el escritorio:
  // se pasa por ahí antes de mandar a la cancha la fecha siguiente.
  if (hablarEnPrensa(config)) contadorPrensa.total++;
  const store = useGameStore.getState();
  const save = getSave();
  const quilmesId = save.clubJugador;
  const proxima = save.jornadaActual + 1;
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
}

// ── Mercado del wizard ───────────────────────────────────────────────────────

/**
 * Comprador plausible para una venta del wizard: un club argentino (no exterior,
 * no Quilmes) de la misma categoría o de Primera, el de mayor presupuesto. Es
 * determinista: el mismo save da siempre el mismo comprador.
 */
function elegirCompradorDomestico(save: SaveGame): string | null {
  const quilmesId = save.clubJugador;
  const catQuilmes = save.equipos[quilmesId]?.categoriaActual ?? '';
  const candidatos = Object.entries(save.equipos)
    .filter(([id, e]) => {
      if (id === quilmesId) return false;
      const cat = e.categoriaActual ?? '';
      if (esEquipoExterior(cat)) return false;
      return cat === catQuilmes || cat.startsWith('primera-division');
    })
    .sort((a, b) => b[1].presupuesto - a[1].presupuesto);
  return candidatos[0]?.[0] ?? null;
}

/** Aplica las ventas y compras elegidas en el wizard, antes de simular. */
function aplicarMercadoInicial(
  config: ConfigSimulacion,
): { ventas: MovimientoResumen[]; compras: MovimientoResumen[] } {
  const ventasHechas: MovimientoResumen[] = [];
  const comprasHechas: MovimientoResumen[] = [];

  let save = getSave();
  const quilmesId = save.clubJugador;

  for (const jugadorId of config.ventas) {
    const jugador = save.jugadores[jugadorId];
    const comprador = elegirCompradorDomestico(save);
    if (!jugador || !comprador) continue;
    if (!save.equipos[quilmesId].jugadores.includes(jugadorId)) continue;
    save = procesarTransferencia(save, jugadorId, quilmesId, comprador, jugador.valorMercado);
    ventasHechas.push({ nombre: jugador.nombre, monto: jugador.valorMercado });
  }

  for (const compra of config.compras) {
    const jugador = save.jugadores[compra.jugadorId];
    const origen = save.equipos[compra.equipoActualId];
    if (!jugador || !origen) continue;
    if (!origen.jugadores.includes(compra.jugadorId)) continue;
    if (save.equipos[quilmesId].presupuesto < jugador.valorMercado) continue;
    save = procesarTransferencia(
      save, compra.jugadorId, compra.equipoActualId, quilmesId, jugador.valorMercado,
    );
    comprasHechas.push({ nombre: jugador.nombre, monto: jugador.valorMercado });
  }

  useGameStore.setState({ save });
  return { ventas: ventasHechas, compras: comprasHechas };
}

// ── Simulación completa ──────────────────────────────────────────────────────

export interface ProgresoSimulacion {
  jornada: number;
  total: number;
  etiqueta: string;
}

/**
 * Simula lo que queda de la temporada según la configuración del wizard y
 * devuelve el resumen. Al terminar, la partida queda en la temporada siguiente
 * (igual que cerrar la temporada a mano) y autosaveada.
 */
export async function simularTemporadaCompleta(
  config: ConfigSimulacion,
  onProgress: (p: ProgresoSimulacion) => void,
): Promise<ResumenTemporada> {
  const saveInicial = getSave();
  const quilmesId = saveInicial.clubJugador;
  const temporada = saveInicial.temporadaActual;
  const categoriaAntes =
    saveInicial.competiciones[saveInicial.equipos[quilmesId].categoriaActual]?.nombre ??
    saveInicial.equipos[quilmesId].categoriaActual;
  const logrosPrevios = saveInicial.palmares.length;
  const partidosVistos = new Set(
    Object.values(saveInicial.partidos).filter((p) => p.jugado).map((p) => p.id),
  );

  // Táctica elegida en el wizard.
  useGameStore.getState().setTactica({ formacion: config.formacion, sistema: config.sistema });

  // Mercado inicial (ventas y compras del wizard).
  const movimientos = aplicarMercadoInicial(config);
  const presupuestoInicial = getSave().equipos[quilmesId].presupuesto;

  const bajas: string[] = [];
  const contadorPrensa = { total: 0 };
  const record = { pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0 };
  let posicionFinal: number | null = null;
  let goleadores: ResumenTemporada['goleadores'] = [];
  let copaResumen: string | null = null;
  // El triángulo se fotografía junto con el resto: el cierre de temporada
  // regenera el mundo y arrastra las relaciones a su punto de partida.
  let relaciones: ResumenTemporada['relaciones'] = {
    afa: etiquetaRelacionAfa(relacionAfa(saveInicial)),
    hinchada: etiquetaRelacionHinchada(relacionHinchada(saveInicial)),
    vestuario: etiquetaMoralPlantel(moralPlantel(saveInicial)),
  };

  /** Acumula los partidos de Quilmes recién jugados en el récord. */
  const acumularRecord = () => {
    const save = getSave();
    for (const p of Object.values(save.partidos)) {
      if (!p.jugado || partidosVistos.has(p.id)) continue;
      partidosVistos.add(p.id);
      const esLocal = p.localId === quilmesId;
      const esVisita = p.visitanteId === quilmesId;
      if (!esLocal && !esVisita) continue;
      const gf = esLocal ? p.golesLocal : p.golesVisitante;
      const gc = esLocal ? p.golesVisitante : p.golesLocal;
      record.pj++;
      record.gf += gf;
      record.gc += gc;
      if (gf > gc) record.pg++;
      else if (gf === gc) record.pe++;
      else record.pp++;
    }
  };

  /** Fotografía de posición, goleadores y copa (antes de que el cierre regenere el mundo). */
  const capturarEstadoFinal = () => {
    const save = getSave();
    relaciones = {
      afa: etiquetaRelacionAfa(relacionAfa(save)),
      hinchada: etiquetaRelacionHinchada(relacionHinchada(save)),
      vestuario: etiquetaMoralPlantel(moralPlantel(save)),
    };
    const comp = compDeQuilmes(save);
    if (comp) {
      // Posición por tabla simple de la fase regular (sin fechas especiales).
      const partidosLiga = Object.values(save.partidos).filter(
        (p) => p.competicionId === comp.id && p.fecha < 999 && p.jugado,
      );
      const puntos = new Map<string, { pts: number; dg: number; gf: number }>();
      for (const id of comp.equipos) puntos.set(id, { pts: 0, dg: 0, gf: 0 });
      for (const p of partidosLiga) {
        const l = puntos.get(p.localId);
        const v = puntos.get(p.visitanteId);
        if (l) {
          l.gf += p.golesLocal;
          l.dg += p.golesLocal - p.golesVisitante;
          l.pts += p.golesLocal > p.golesVisitante ? 3 : p.golesLocal === p.golesVisitante ? 1 : 0;
        }
        if (v) {
          v.gf += p.golesVisitante;
          v.dg += p.golesVisitante - p.golesLocal;
          v.pts += p.golesVisitante > p.golesLocal ? 3 : p.golesVisitante === p.golesLocal ? 1 : 0;
        }
      }
      // Posición dentro de la ZONA de Quilmes si la competición tiene zonas.
      const zona =
        comp.zonaEquipos?.find((z) => z.includes(quilmesId)) ?? comp.equipos;
      const orden = [...zona].sort((a, b) => {
        const fa = puntos.get(a) ?? { pts: 0, dg: 0, gf: 0 };
        const fb = puntos.get(b) ?? { pts: 0, dg: 0, gf: 0 };
        return fb.pts - fa.pts || fb.dg - fa.dg || fb.gf - fa.gf;
      });
      const idx = orden.indexOf(quilmesId);
      if (idx >= 0) posicionFinal = idx + 1;
    }

    goleadores = save.equipos[quilmesId].jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j) && (j.statsTemporada?.goles ?? 0) > 0)
      .sort((a, b) => (b.statsTemporada.goles ?? 0) - (a.statsTemporada.goles ?? 0))
      .slice(0, 3)
      .map((j) => ({
        nombre: j.nombre,
        goles: j.statsTemporada.goles ?? 0,
        asistencias: j.statsTemporada.asistencias ?? 0,
      }));

    const copa = save.copaInternacional;
    if (copa && copa.temporada === save.temporadaActual && copa.fase !== 'pendiente') {
      if (copa.campeonMundo) copaResumen = '¡CAMPEÓN DEL MUNDO! (Intercontinental)';
      else if (copa.campeonCopa) copaResumen = `¡Campeón de la ${nombreCopa(copa.tipo)}!`;
      else if (copa.eliminadoEn) {
        copaResumen = `${nombreCopa(copa.tipo)}: eliminado en ${etiquetaFaseCopa(copa.eliminadoEn).toLowerCase()}`;
      } else if (copa.fase === 'terminada') {
        copaResumen = `${nombreCopa(copa.tipo)}: participó`;
      }
    }
  };

  // ── Loop principal (mismo criterio de convergencia que el harness) ─────────
  let guard = 0;
  while (getSave().temporadaActual === temporada) {
    if (++guard > 300) throw new Error('la temporada no converge (loop infinito)');
    const save = getSave();
    const copa = save.copaInternacional;
    const copaEnCurso =
      copa &&
      copa.temporada === save.temporadaActual &&
      copa.fase !== 'pendiente' &&
      copa.fase !== 'terminada';
    const totales = jornadasTotales(save);

    if (copaEnCurso && save.jornadaActual >= 3000) {
      onProgress({
        jornada: Math.min(save.jornadaActual - 3000, totales),
        total: totales,
        etiqueta: `Copa internacional — ${etiquetaFaseCopa(copa.fase)}`,
      });
      jugarProximaJornada(config, bajas, contadorPrensa);
    } else if (totales > 0 && save.jornadaActual >= totales && playoffsLpfListos(save)) {
      // Temporada regular lista: capturar el estado y cerrar (Gran Final /
      // Reducido / copa agregan fases: se captura en cada pasada, gana la última).
      onProgress({ jornada: totales, total: totales, etiqueta: 'Cerrando la temporada…' });
      resolverDecisiones(config, bajas);
      acumularRecord();
      capturarEstadoFinal();
      useGameStore.getState().cerrarTemporada();
    } else {
      const etiqueta =
        save.jornadaActual >= 1000
          ? 'Fases finales…'
          : `Jornada ${Math.min(save.jornadaActual + 1, totales)} de ${totales}`;
      onProgress({
        jornada: Math.min(save.jornadaActual + 1, totales),
        total: totales,
        etiqueta,
      });
      jugarProximaJornada(config, bajas, contadorPrensa);
    }
    acumularRecord();
    // Ceder el hilo para que la barra de progreso se pinte.
    await new Promise((r) => setTimeout(r, 0));
  }

  const saveFinal = getSave();
  const categoriaDespues =
    saveFinal.competiciones[saveFinal.equipos[quilmesId].categoriaActual]?.nombre ??
    saveFinal.equipos[quilmesId].categoriaActual;
  const logros = saveFinal.palmares.slice(logrosPrevios).map((p) => p.logro);

  return {
    temporada,
    nombreCompeticion: categoriaAntes,
    categoriaAntes,
    categoriaDespues,
    ascendio: logros.some((l) => l.toLowerCase().includes('ascenso')) ||
      (categoriaAntes !== categoriaDespues &&
        categoriaDespues.toLowerCase().includes('primera')),
    descendio:
      categoriaAntes !== categoriaDespues &&
      !categoriaDespues.toLowerCase().includes('primera') &&
      categoriaAntes.toLowerCase().includes('primera'),
    logros,
    posicionFinal,
    record,
    goleadores,
    presupuestoInicial,
    presupuestoFinal: saveFinal.equipos[quilmesId].presupuesto,
    ventas: movimientos.ventas,
    compras: movimientos.compras,
    bajasTemporada: bajas,
    copa: copaResumen,
    relaciones,
    declaraciones: contadorPrensa.total,
  };
}
