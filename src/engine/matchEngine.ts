// Motor de simulación de partido — GDD §5.
// Función pura: recibe las alineaciones y un Rng, devuelve un Partido con
// eventos y relato estilo PC Fútbol. Sin React, sin estado global; el
// determinismo viene de la seed (misma seed → mismo partido).
//
// Los modificadores de eventos (bruja, etc.) entran por ModificadoresPartido
// y solo sesgan la conversión de ocasiones en partidos parejos (GDD §5.1.6 y
// §9): el motor no sabe de brujas, solo recibe un número.

import type {
  Equipo,
  EventoPartido,
  Jugador,
  NombreFormacion,
  Partido,
  Posicion,
  SistemaJuego,
  ValorFlag,
} from '../domain/types';
import type { Rng } from './rng';
import { calcularMedia } from '../data/proceduralGen';
import { formaDe } from './formaEngine';

export interface AlineacionEquipo {
  equipo: Equipo;
  titulares: Jugador[]; // los 11 que juegan
}

export interface ModificadoresPartido {
  /** Sesgo en la probabilidad de gol por ocasión (ej. +0.05 favor, -0.05 maldición). */
  sesgoLocal?: number;
  sesgoVisitante?: number;
}

export interface OpcionesPartido {
  id: string;
  competicionId: string;
  fecha: number; // nº de jornada
  local: AlineacionEquipo;
  visitante: AlineacionEquipo;
  rng: Rng;
  modificadores?: ModificadoresPartido;
  /**
   * Flags del save (GDD §9). Si el club del jugador (esControladoPorJugador)
   * disputa este partido y está parejo, `favorBruja`/`maldicionBruja` y
   * `relacionAfa` sesgan su conversión. El motor no sabe de brujas ni de AFA:
   * solo lee un puñado de flags.
   */
  flags?: Record<string, ValorFlag>;
  /** Sistema de juego de cada lado (default 'equilibrado'). */
  sistemaLocal?: SistemaJuego;
  sistemaVisitante?: SistemaJuego;
  /**
   * Formación declarada de cada lado. Si se pasa, la distribución DEF/MED/DEL
   * modula ataque/defensa y los jugadores fuera de posición rinden menos. Si se
   * omite (equipos IA), las fuerzas se calculan como siempre: neutro.
   */
  formacionLocal?: NombreFormacion;
  formacionVisitante?: NombreFormacion;
}

/** Opciones para simular un tramo (segmento) de partido — cambios en vivo. */
export interface OpcionesSegmento {
  local: AlineacionEquipo;
  visitante: AlineacionEquipo;
  /** Minuto inicial del tramo (inclusive). */
  desde: number;
  /** Minuto final del tramo (inclusive). */
  hasta: number;
  rng: Rng;
  modificadores?: ModificadoresPartido;
  flags?: Record<string, ValorFlag>;
  sistemaLocal?: SistemaJuego;
  sistemaVisitante?: SistemaJuego;
  formacionLocal?: NombreFormacion;
  formacionVisitante?: NombreFormacion;
  /**
   * Minuto de ingreso por jugador (id → minuto). Los que faltan arrancaron de
   * titulares: su fatiga corre desde el minuto 0. Un suplente que entró a los
   * 60' llega al final con piernas frescas — sin esto, los cambios no aportan.
   */
  entradasLocal?: Record<string, number>;
  entradasVisitante?: Record<string, number>;
}

export interface ResultadoTramo {
  golesLocal: number;
  golesVisitante: number;
  eventos: EventoPartido[];
}

// ── Calibración del motor ────────────────────────────────────────────────────
// Con equipos parejos y localía: xG local ≈ 1.45, visitante ≈ 1.05 → ~2.5
// goles/partido (test §5.3). Tocar estos números rompe los tests estadísticos.

const FACTOR_LOCALIA = 1.06; // multiplica ataque y defensa del local
const OCASIONES_BASE = 4.4; // λ de Poisson para ratio fuerza 1:1
const EXPONENTE_OCASIONES = 1.8; // sensibilidad de las ocasiones al ratio
const PROB_GOL_BASE = 0.28; // conversión por ocasión para ratio 1:1
const PROB_GOL_MIN = 0.04;
const PROB_GOL_MAX = 0.55;
const UMBRAL_PARTIDO_PAREJO = 0.06; // dif. relativa de fuerzas para aplicar sesgos
const UMBRAL_MEDIAS_BRUJA = 10; // dif. absoluta de medias para que la bruja influya (GDD §9.2)
const SESGO_BRUJA = 0.05; // ±5% de conversión por favor/maldición de la bruja
const UMBRAL_AFA_ALTA = 75; // relacionAfa >= esto: sesgo arbitral a favor (GDD §9)
const UMBRAL_AFA_BAJA = 25; // relacionAfa <= esto: sesgo arbitral en contra
// El humor de la tribuna (relacionHinchada, 0-100) mueve la localía del club del
// jugador: con la gente enamorada el Centenario empuja, con la gente caliente
// los silbidos juegan en contra. ±4 % sobre el factor de localía en los extremos.
const SESGO_HINCHADA_LOCALIA = 0.04;
const AMARILLAS_ESPERADAS = 1.1; // λ de Poisson por equipo
const PROB_ROJA = 0.045; // por equipo por partido
const PROB_LESION = 0.04; // por equipo por partido

/** Formaciones disponibles: cantidad de jugadores por línea (ARQ siempre 1). */
export const FORMACIONES: Record<NombreFormacion, Record<'DEF' | 'MED' | 'DEL', number>> = {
  '4-4-2': { DEF: 4, MED: 4, DEL: 2 },
  '4-3-3': { DEF: 4, MED: 3, DEL: 3 },
  '3-5-2': { DEF: 3, MED: 5, DEL: 2 },
  '5-3-2': { DEF: 5, MED: 3, DEL: 2 },
  '4-5-1': { DEF: 4, MED: 5, DEL: 1 },
  '3-4-3': { DEF: 3, MED: 4, DEL: 3 },
};

/** Sistema de juego: multiplicadores sobre ataque/defensa del equipo (GDD §8). */
const FACTOR_SISTEMA: Record<SistemaJuego, { ataque: number; defensa: number }> = {
  ofensivo: { ataque: 1.12, defensa: 0.9 },
  equilibrado: { ataque: 1, defensa: 1 },
  defensivo: { ataque: 0.9, defensa: 1.12 },
};

// ── Formación declarada (GDD §8) ─────────────────────────────────────────────
// La distribución DEF/MED/DEL del XI modula ataque/defensa alrededor del 4-4-2,
// que es la base de calibración: con 4-4-2 y todos en su posición natural los
// factores valen exactamente 1 y las fuerzas coinciden con las de siempre. El
// efecto extremo (3-4-3 vs 5-3-2) es ±6%, menor que la mentalidad (±12%).
const LINEAS_BASE = FORMACIONES['4-4-2'];
const ATAQUE_POR_DELANTERO = 0.04; // cada DEL por encima/debajo de 2
const ATAQUE_POR_DEFENSOR = 0.02; // cada DEF de más resta empuje
const DEFENSA_POR_DEFENSOR = 0.04;
const DEFENSA_POR_DELANTERO = 0.02;
type Linea = 'DEF' | 'MED' | 'DEL';

const ORDEN_LINEA: Record<Linea, number> = { DEF: 0, MED: 1, DEL: 2 };

/**
 * Rendimiento de un jugador cubriendo una línea que no es la suya: 85% en la
 * línea adyacente (DEF↔MED, MED↔DEL) y 70% a dos líneas (un DEF de DEL o un
 * DEL de DEF rinden mucho peor).
 */
export function factorFueraDePosicion(natural: Linea, asignada: Linea): number {
  if (natural === asignada) return 1;
  return Math.abs(ORDEN_LINEA[asignada] - ORDEN_LINEA[natural]) >= 2 ? 0.7 : 0.85;
}

/** A qué líneas puede ir cada posición natural, de la más cercana a la más lejana. */
const PREFERENCIA_LINEA: Record<Linea, Linea[]> = {
  DEF: ['DEF', 'MED', 'DEL'],
  MED: ['MED', 'DEF', 'DEL'],
  DEL: ['DEL', 'MED', 'DEF'],
};

/**
 * Asigna cada jugador de campo a una línea de la formación declarada: primero
 * los naturales de cada línea, y los que no tienen cupo cubren los huecos que
 * queden (fuera de posición). El ARQ nunca entra acá. Si no hay cupo libre
 * (equipo con menos de 11), el jugador queda en su línea natural.
 */
export function asignarLineas(titulares: Jugador[], formacion: NombreFormacion): Map<string, Linea> {
  const cupos = { ...FORMACIONES[formacion] };
  const asignacion = new Map<string, Linea>();
  const sinCupo: Jugador[] = [];
  for (const j of titulares) {
    if (j.posicion === 'ARQ') continue;
    if (cupos[j.posicion] > 0) {
      cupos[j.posicion]--;
      asignacion.set(j.id, j.posicion);
    } else {
      sinCupo.push(j);
    }
  }
  for (const j of sinCupo) {
    const linea = PREFERENCIA_LINEA[j.posicion as Linea].find((l) => cupos[l] > 0);
    if (linea) cupos[linea]--;
    asignacion.set(j.id, linea ?? (j.posicion as Linea));
  }
  return asignacion;
}

/** Cuánto pesa cada posición en la fuerza ofensiva del equipo. */
const PESO_ATAQUE: Record<Posicion, number> = { ARQ: 0, DEF: 0.3, MED: 0.8, DEL: 1 };
/** Cuánto pesa cada posición en la fuerza defensiva del equipo. */
const PESO_DEFENSA: Record<Posicion, number> = { ARQ: 1, DEF: 1, MED: 0.5, DEL: 0.15 };
/** Propensión a la amarilla por posición (los que más cruzan, más cobran). */
const PESO_AMARILLA: Record<Posicion, number> = { ARQ: 0.15, DEF: 1, MED: 0.9, DEL: 0.5 };
/** Peso de cada posición como repartidor de asistencias. */
const PESO_ASISTENCIA: Record<Posicion, number> = { ARQ: 0.05, DEF: 0.35, MED: 1, DEL: 0.75 };
/** ~65 % de los goles llevan asistencia; el resto es jugada individual. */
const PROB_ASISTENCIA = 0.65;

// Aura de leyenda (GDD: "el efecto Messi"): con una leyenda en cancha todo el
// equipo juega mejor — más llegada y más orden. Multiplica las fuerzas del 11.
const AURA_LEYENDA_ATAQUE = 1.08;
const AURA_LEYENDA_DEFENSA = 1.04;
// Mejora dudosa: boost temporal al rendimiento del plantel cuando la flag está
// activa. Mismo orden que el aura defensiva de leyenda — tentador pero finito.
const BOOST_MEJORA_DUDOSA = 1.04;

interface Fuerzas {
  ataque: number;
  defensa: number;
}

// ── Energía intra-partido (GDD §8) ───────────────────────────────────────────
// La energía del jugador NO se gasta de semana a semana (eso lo maneja
// injuryEngine y es casi insignificante): se gasta DURANTE el partido. Arranca
// ~1.0 al minuto 1 y cae a medida que avanza, sobre todo en el tramo final. Los
// jugadores jóvenes y con buen físico aguantan los 90'; los veteranos se
// quedan sin piernas y "no pueden terminar el partido".
const MAX_PERDIDA_PARTIDO = 0.5; // tope de energía perdida al minuto 90 (jugador peor aguante)

/**
 * Multiplicador de energía del jugador en un minuto dado (0–1). Combina:
 *  - edad: hasta ~23 años aguanta pleno; a partir de ahí pierde fondo (un 38
 *    años apenas llega).
 *  - físico (resistencia): más físico, menos se vacía.
 *  - condición física de arranque: si entra cansado, se le acaba antes.
 * La fatiga se acelera en el segundo tiempo (exponente 1.5 sobre el minuto).
 */
export function staminaEnPartido(j: Jugador, minutosJugados: number): number {
  const componenteEdad = clamp(1 - Math.max(0, j.edad - 23) * 0.045, 0.25, 1);
  const componenteFisico = 0.5 + (j.atributos.fisico / 100) * 0.5; // 0.5 – 1.0
  const frescura = 0.7 + (j.condicionFisica / 100) * 0.3; // 0.7 – 1.0
  const aguante = componenteEdad * componenteFisico * frescura; // 0 – 1
  const perdidaMax = MAX_PERDIDA_PARTIDO * (1 - aguante);
  const progreso = Math.pow(clamp(minutosJugados, 0, 90) / 90, 1.5);
  return 1 - perdidaMax * progreso;
}

/**
 * Moral, forma y energía (condición de arranque + desgaste del partido)
 * escalan el aporte (GDD §5.1.1). Forma es la racha anímica reciente (goles,
 * asistencias, vallas, resultado — ver formaEngine.ts): mismo patrón chico y
 * acotado que la moral, pero derivada del desempeño individual, no del humor.
 * La fatiga cuenta desde que el jugador PISÓ la cancha (`entrada`): un suplente
 * que entró a los 60' está fresco a los 80'.
 */
function factorEstado(j: Jugador, minuto: number, entrada = 0): number {
  const moral = 0.92 + (j.moral / 100) * 0.08; // 0.92 – 1.00
  const forma = 0.96 + (formaDe(j) / 100) * 0.08; // 0.96 – 1.04
  return moral * forma * staminaEnPartido(j, Math.max(0, minuto - entrada));
}

/**
 * Fuerza ofensiva/defensiva del 11: promedio ponderado por posición. `minuto`
 * es el momento del partido en el que se evalúa el estado (la energía baja con
 * los minutos). Por defecto el arranque (minuto 1), donde la energía es ~plena.
 *
 * Si se pasa `formacion`, cada jugador pesa según la LÍNEA que cubre en esa
 * formación (no su posición natural), los fuera de posición rinden menos y la
 * distribución de líneas modula el balance ataque/defensa alrededor del 4-4-2.
 */
export function calcularFuerzas(
  titulares: Jugador[],
  minuto = 1,
  formacion?: NombreFormacion,
  entradas?: Record<string, number>,
): Fuerzas {
  const asignacion = formacion ? asignarLineas(titulares, formacion) : undefined;
  let ataque = 0;
  let pesoAtaque = 0;
  let defensa = 0;
  let pesoDefensa = 0;
  const lineas = { DEF: 0, MED: 0, DEL: 0 };
  for (const j of titulares) {
    const posicion = j.posicion === 'ARQ' ? 'ARQ' : (asignacion?.get(j.id) ?? j.posicion);
    if (posicion !== 'ARQ') lineas[posicion]++;
    const penalizacion = posicion === 'ARQ'
      ? 1
      : factorFueraDePosicion(j.posicion as Linea, posicion);
    const estado = factorEstado(j, minuto, entradas?.[j.id] ?? 0) * penalizacion;
    const pa = PESO_ATAQUE[posicion];
    ataque += pa * (0.65 * j.atributos.ataque + 0.35 * j.atributos.pase) * estado;
    pesoAtaque += pa;
    const pd = PESO_DEFENSA[posicion];
    const valorDefensivo = posicion === 'ARQ' ? j.atributos.arquero : j.atributos.defensa;
    defensa += pd * valorDefensivo * estado;
    pesoDefensa += pd;
  }
  // Aura de leyenda: con Messi (u otra leyenda) en cancha, el equipo entero rinde más.
  const auraAtaque = titulares.some((j) => j.leyenda) ? AURA_LEYENDA_ATAQUE : 1;
  const auraDefensa = auraAtaque > 1 ? AURA_LEYENDA_DEFENSA : 1;
  const fuerzas = {
    ataque: (ataque / pesoAtaque) * auraAtaque,
    defensa: (defensa / pesoDefensa) * auraDefensa,
  };
  if (!formacion) return fuerzas;
  const factorAtaque =
    1 +
    ATAQUE_POR_DELANTERO * (lineas.DEL - LINEAS_BASE.DEL) -
    ATAQUE_POR_DEFENSOR * (lineas.DEF - LINEAS_BASE.DEF);
  const factorDefensa =
    1 +
    DEFENSA_POR_DEFENSOR * (lineas.DEF - LINEAS_BASE.DEF) -
    DEFENSA_POR_DELANTERO * (lineas.DEL - LINEAS_BASE.DEL);
  return { ataque: fuerzas.ataque * factorAtaque, defensa: fuerzas.defensa * factorDefensa };
}

/** Poisson por el método de Knuth, sobre el Rng seedeado. */
function poisson(rng: Rng, lambda: number): number {
  const limite = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > limite);
  return k - 1;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Elige un jugador con probabilidad proporcional a peso(j). */
function elegirPonderado(rng: Rng, items: Jugador[], peso: (j: Jugador) => number): Jugador {
  const pesos = items.map(peso);
  const total = pesos.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < items.length; i++) {
    r -= pesos[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/**
 * Elige al autor de la asistencia de un gol entre los compañeros en cancha
 * (excluido el goleador), ponderado por posición y pase. Se resuelve al momento
 * del gol y queda persistido en el evento: las estadísticas leen ese id en vez
 * de re-sintetizarlo con el plantel completo (que incluía suplentes sin jugar).
 */
function elegirAsistente(rng: Rng, titulares: Jugador[], goleadorId: string): string | undefined {
  if (rng.next() >= PROB_ASISTENCIA) return undefined;
  const candidatos = titulares.filter((j) => j.id !== goleadorId);
  if (candidatos.length === 0) return undefined;
  return elegirPonderado(
    rng,
    candidatos,
    (j) => PESO_ASISTENCIA[j.posicion] * (j.atributos.pase / 100 + 0.5),
  ).id;
}

// ── Relato (GDD §5.1.5) ──────────────────────────────────────────────────────

const RELATOS_GOL = [
  '¡GOOOL de {e}! {j} definió cruzado y la clavó contra el palo.',
  '¡GOOOL de {e}! Centro al área y {j} la peinó al primer palo. Imposible para el arquero.',
  '¡GOOOOOL de {e}! {j} sacó un zapatazo desde afuera del área que se metió en el ángulo.',
  '¡GOL de {e}! Jugada colectiva de manual y {j} la empujó solo abajo del arco.',
  '¡GOOOL de {e}! {j} ganó en lo alto tras el córner y la mandó a guardar.',
];

const RELATOS_OCASION = [
  '{j} remató desde afuera para {e}: apenas desviado.',
  '¡Casi {e}! {j} definió ante la salida del arquero y la pelota se fue besando el palo.',
  '{j} cabeceó en el área chica y el arquero la sacó con una mano increíble.',
  'Contra de {e}: {j} amagó a definir y un defensor salvó sobre la línea.',
  '{j} probó de media distancia y el arquero la mandó al córner con lo justo.',
];

const RELATOS_AMARILLA = [
  'Amarilla para {j} ({e}) por una entrada fuerte en mitad de cancha.',
  'El árbitro le saca la amarilla a {j} ({e}) por demorar la reposición.',
  'Tarjeta amarilla para {j} ({e}): llegó tarde al cruce.',
];

const RELATOS_ROJA = [
  '¡ROJA! {j} ({e}) se va expulsado tras una plancha imperdonable.',
  '¡Expulsado {j} ({e})! Segunda amarilla por protestar de más. Increíble.',
];

const RELATOS_LESION = [
  'Preocupación en {e}: {j} queda tendido en el césped y no puede continuar.',
  '{j} ({e}) pide el cambio entre gestos de dolor. Pinta mal.',
];

function relatar(rng: Rng, plantillas: string[], jugador: Jugador, equipo: Equipo): string {
  return rng
    .pick(plantillas)
    .replaceAll('{j}', jugador.apodo ?? jugador.nombre)
    .replaceAll('{e}', equipo.nombreCorto);
}

// ── Simulación ───────────────────────────────────────────────────────────────

interface LadoPartido {
  alineacion: AlineacionEquipo;
  /** ratio fuerza ataque propio / defensa rival (1 = parejos) */
  ratio: number;
  sesgo: number;
}

/**
 * Genera y resuelve las ocasiones de un equipo en un tramo (GDD §5.1.2-3).
 * `fraccion` es la porción del partido que cubre el tramo (1 = partido completo);
 * los minutos caen en [minDesde, minHasta]. Muta eventos.
 */
function simularOcasiones(
  lado: LadoPartido,
  rng: Rng,
  eventos: EventoPartido[],
  fraccion: number,
  minDesde: number,
  minHasta: number,
): number {
  const { equipo, titulares } = lado.alineacion;
  const lambda = OCASIONES_BASE * Math.pow(lado.ratio, EXPONENTE_OCASIONES) * fraccion;
  const ocasiones = poisson(rng, lambda);
  const probGol = clamp(PROB_GOL_BASE * lado.ratio + lado.sesgo, PROB_GOL_MIN, PROB_GOL_MAX);
  let goles = 0;
  for (let i = 0; i < ocasiones; i++) {
    const minuto = rng.int(minDesde, minHasta);
    // el goleador sale ponderado por posición y atributo ataque (GDD §5.1.4)
    const jugador = elegirPonderado(
      rng,
      titulares,
      (j) => PESO_ATAQUE[j.posicion] * j.atributos.ataque + 1,
    );
    const esGol = rng.chance(probGol);
    if (esGol) goles++;
    eventos.push({
      minuto,
      tipo: esGol ? 'gol' : 'ocasion',
      equipoId: equipo.id,
      jugadorId: jugador.id,
      relato: relatar(rng, esGol ? RELATOS_GOL : RELATOS_OCASION, jugador, equipo),
      ...(esGol ? { asistenteId: elegirAsistente(rng, titulares, jugador.id) } : {}),
    });
  }
  return goles;
}

/** Amarillas, rojas y lesiones de un equipo en un tramo, escaladas por fraccion. */
function simularIncidencias(
  lado: LadoPartido,
  rng: Rng,
  eventos: EventoPartido[],
  fraccion: number,
  minDesde: number,
  minHasta: number,
): void {
  const { equipo, titulares } = lado.alineacion;
  const amarillas = poisson(rng, AMARILLAS_ESPERADAS * fraccion);
  for (let i = 0; i < amarillas; i++) {
    const jugador = elegirPonderado(rng, titulares, (j) => PESO_AMARILLA[j.posicion]);
    eventos.push({
      minuto: rng.int(minDesde, minHasta),
      tipo: 'amarilla',
      equipoId: equipo.id,
      jugadorId: jugador.id,
      relato: relatar(rng, RELATOS_AMARILLA, jugador, equipo),
    });
  }
  if (rng.chance(PROB_ROJA * fraccion)) {
    const jugador = elegirPonderado(rng, titulares, (j) => PESO_AMARILLA[j.posicion]);
    // las rojas tempranas son rarísimas: nunca antes del minuto 30
    const desdeRoja = Math.min(minHasta, Math.max(minDesde, 30));
    eventos.push({
      minuto: rng.int(desdeRoja, minHasta),
      tipo: 'roja',
      equipoId: equipo.id,
      jugadorId: jugador.id,
      relato: relatar(rng, RELATOS_ROJA, jugador, equipo),
    });
  }
  if (rng.chance(PROB_LESION * fraccion)) {
    const jugador = rng.pick(titulares);
    eventos.push({
      minuto: rng.int(minDesde, minHasta),
      tipo: 'lesion',
      equipoId: equipo.id,
      jugadorId: jugador.id,
      relato: relatar(rng, RELATOS_LESION, jugador, equipo),
    });
  }
}

/** Aplica el sistema de juego (mentalidad) a las fuerzas de un equipo. */
function aplicarSistema(f: Fuerzas, sistema: SistemaJuego = 'equilibrado'): Fuerzas {
  const m = FACTOR_SISTEMA[sistema];
  return { ataque: f.ataque * m.ataque, defensa: f.defensa * m.defensa };
}

/**
 * Construye los dos lados (ratio + sesgo) a partir de las alineaciones, el
 * sistema de juego, los modificadores y las flags. Centraliza la localía, la
 * paridad y el sesgo de la bruja para que partido completo y tramo compartan
 * exactamente la misma calibración.
 */
function construirLados(
  local: AlineacionEquipo,
  visitante: AlineacionEquipo,
  modificadores: ModificadoresPartido | undefined,
  flags: Record<string, ValorFlag> | undefined,
  sistemaLocal: SistemaJuego | undefined,
  sistemaVisitante: SistemaJuego | undefined,
  minuto: number,
  formacionLocal?: NombreFormacion,
  formacionVisitante?: NombreFormacion,
  entradasLocal?: Record<string, number>,
  entradasVisitante?: Record<string, number>,
): { ladoLocal: LadoPartido; ladoVisitante: LadoPartido } {
  // Jugar con menos de 11 (expulsión) achica las fuerzas proporcionalmente:
  // el promedio ponderado por posición no distingue 10 de 11 por sí solo.
  const escalar = (f: Fuerzas, n: number): Fuerzas => ({
    ataque: f.ataque * (n / 11),
    defensa: f.defensa * (n / 11),
  });
  let fuerzasLocal = escalar(
    aplicarSistema(calcularFuerzas(local.titulares, minuto, formacionLocal, entradasLocal), sistemaLocal),
    local.titulares.length,
  );
  let fuerzasVisitante = escalar(
    aplicarSistema(calcularFuerzas(visitante.titulares, minuto, formacionVisitante, entradasVisitante), sistemaVisitante),
    visitante.titulares.length,
  );

  // Boost por mejora dudosa: +4 % a ataque y defensa del club del jugador.
  if (flags?.mejoraDudosa) {
    if (local.equipo.esControladoPorJugador) {
      fuerzasLocal = {
        ataque: fuerzasLocal.ataque * BOOST_MEJORA_DUDOSA,
        defensa: fuerzasLocal.defensa * BOOST_MEJORA_DUDOSA,
      };
    }
    if (visitante.equipo.esControladoPorJugador) {
      fuerzasVisitante = {
        ataque: fuerzasVisitante.ataque * BOOST_MEJORA_DUDOSA,
        defensa: fuerzasVisitante.defensa * BOOST_MEJORA_DUDOSA,
      };
    }
  }

  // Los sesgos de eventos solo operan en partidos parejos (GDD §9.2: "sesgo en
  // partidos ajustados"). La paridad se mide sin localía: calidad de planteles.
  const fuerzaGlobalLocal = (fuerzasLocal.ataque + fuerzasLocal.defensa) / 2;
  const fuerzaGlobalVisitante = (fuerzasVisitante.ataque + fuerzasVisitante.defensa) / 2;
  const difRelativa =
    Math.abs(fuerzaGlobalLocal - fuerzaGlobalVisitante) /
    ((fuerzaGlobalLocal + fuerzaGlobalVisitante) / 2);
  const esParejo = difRelativa < UMBRAL_PARTIDO_PAREJO;

  // Sesgo de la bruja (GDD §9.2): solo si el club del jugador disputa el partido
  // y las medias están cerca (dif. absoluta < 10). favorBruja suma, maldición resta.
  const difMedias = Math.abs(fuerzaGlobalLocal - fuerzaGlobalVisitante);
  const partidoParejoParaSesgo = difMedias < UMBRAL_MEDIAS_BRUJA;
  const buffBruja =
    flags && partidoParejoParaSesgo
      ? (flags.favorBruja ? SESGO_BRUJA : 0) + (flags.maldicionBruja ? -SESGO_BRUJA : 0)
      : 0;
  // Sesgo de la relación con la AFA (GDD §9): mismo mecanismo que la bruja.
  // relacionAfa >= 75 sesga a favor, <= 25 en contra; entre medio, cero efecto
  // (zona neutral amplia para que la mayoría de las partidas no lo sientan).
  const relacionAfaVal = Number(flags?.relacionAfa ?? 50);
  const buffAfa =
    flags && partidoParejoParaSesgo
      ? relacionAfaVal >= UMBRAL_AFA_ALTA
        ? SESGO_BRUJA
        : relacionAfaVal <= UMBRAL_AFA_BAJA
        ? -SESGO_BRUJA
        : 0
      : 0;
  const buffLocal = local.equipo.esControladoPorJugador ? buffBruja + buffAfa : 0;
  const buffVisitante = visitante.equipo.esControladoPorJugador ? buffBruja + buffAfa : 0;

  // Localía con tribuna: solo cuando el local es el club del jugador (de los
  // rivales no modelamos el humor de su gente). 50 = neutral → factor intacto.
  const humorTribuna = Number(flags?.relacionHinchada ?? 50);
  const factorLocalia = local.equipo.esControladoPorJugador
    ? FACTOR_LOCALIA * (1 + ((humorTribuna - 50) / 50) * SESGO_HINCHADA_LOCALIA)
    : FACTOR_LOCALIA;

  const ladoLocal: LadoPartido = {
    alineacion: local,
    ratio: (fuerzasLocal.ataque * factorLocalia) / fuerzasVisitante.defensa,
    sesgo: (esParejo ? (modificadores?.sesgoLocal ?? 0) : 0) + buffLocal,
  };
  const ladoVisitante: LadoPartido = {
    alineacion: visitante,
    ratio: fuerzasVisitante.ataque / (fuerzasLocal.defensa * factorLocalia),
    sesgo: (esParejo ? (modificadores?.sesgoVisitante ?? 0) : 0) + buffVisitante,
  };
  return { ladoLocal, ladoVisitante };
}

/** Juega un tramo de partido [minDesde, minHasta] y devuelve goles + eventos. */
function jugarTramo(
  ladoLocal: LadoPartido,
  ladoVisitante: LadoPartido,
  rng: Rng,
  fraccion: number,
  minDesde: number,
  minHasta: number,
): ResultadoTramo {
  const eventos: EventoPartido[] = [];
  const golesLocal = simularOcasiones(ladoLocal, rng, eventos, fraccion, minDesde, minHasta);
  const golesVisitante = simularOcasiones(ladoVisitante, rng, eventos, fraccion, minDesde, minHasta);
  simularIncidencias(ladoLocal, rng, eventos, fraccion, minDesde, minHasta);
  simularIncidencias(ladoVisitante, rng, eventos, fraccion, minDesde, minHasta);
  eventos.sort((a, b) => a.minuto - b.minuto);
  return { golesLocal, golesVisitante, eventos };
}

/**
 * Simula un partido completo y devuelve el Partido con eventos ordenados por
 * minuto. El modo "rápido" vs "narrado" (GDD §5.2) es asunto de la UI: acá
 * siempre se genera el relato completo y la pantalla decide cómo mostrarlo.
 */
export function simularPartido(opts: OpcionesPartido): Partido {
  const { id, competicionId, fecha, local, visitante, rng, modificadores, flags } = opts;
  if (local.titulares.length !== 11 || visitante.titulares.length !== 11) {
    throw new Error(
      `simularPartido necesita 11 titulares por equipo (local ${local.titulares.length}, visitante ${visitante.titulares.length})`,
    );
  }

  const { ladoLocal, ladoVisitante } = construirLados(
    local, visitante, modificadores, flags, opts.sistemaLocal, opts.sistemaVisitante, 45,
    opts.formacionLocal, opts.formacionVisitante,
  );
  const { golesLocal, golesVisitante, eventos } = jugarTramo(ladoLocal, ladoVisitante, rng, 1, 1, 90);

  return {
    id,
    competicionId,
    fecha,
    localId: local.equipo.id,
    visitanteId: visitante.equipo.id,
    jugado: true,
    golesLocal,
    golesVisitante,
    eventos,
    arqueroLocalId: local.titulares.find((j) => j.posicion === 'ARQ')?.id,
    arqueroVisitanteId: visitante.titulares.find((j) => j.posicion === 'ARQ')?.id,
  };
}

/**
 * Simula un tramo (segmento) de un partido entre dos ventanas de cambios. Las
 * fuerzas se recalculan según el XI vigente, de modo que las sustituciones del
 * tramo anterior impactan en este. Determinista por el rng que se le pase.
 */
export function simularSegmento(opts: OpcionesSegmento): ResultadoTramo {
  const { local, visitante, desde, hasta, rng, modificadores, flags } = opts;
  // Expulsiones y lesiones en vivo pueden dejar equipos con menos de 11 (hasta 7,
  // como el reglamento: con menos el partido no continúa).
  if (
    local.titulares.length < 7 || local.titulares.length > 11 ||
    visitante.titulares.length < 7 || visitante.titulares.length > 11
  ) {
    throw new Error(
      `simularSegmento necesita 7-11 titulares por equipo (local ${local.titulares.length}, visitante ${visitante.titulares.length})`,
    );
  }
  const minutoMedio = Math.round((desde + hasta) / 2);
  const { ladoLocal, ladoVisitante } = construirLados(
    local, visitante, modificadores, flags, opts.sistemaLocal, opts.sistemaVisitante, minutoMedio,
    opts.formacionLocal, opts.formacionVisitante, opts.entradasLocal, opts.entradasVisitante,
  );
  const fraccion = (hasta - desde + 1) / 90;
  return jugarTramo(ladoLocal, ladoVisitante, rng, fraccion, desde, hasta);
}

/**
 * true si el jugador arrastra una sanción que le impide jugar la PRÓXIMA fecha
 * (la sanción se anota como `suspendidoHasta = jornada + 1` al ver la roja y se
 * limpia una vez cumplida). Fuente única: la usan la pantalla de Táctica, el
 * armado del XI y la ventana de cambios, para que un expulsado no pueda entrar
 * por la ventana después de que la puerta le quedó cerrada.
 */
export function estaSuspendido(jugador: Jugador, jornadaActual: number): boolean {
  return jugador.suspendidoHasta !== undefined && jugador.suspendidoHasta > jornadaActual;
}

/** true si el jugador está entero para jugar la próxima fecha (ni lesionado ni sancionado). */
export function estaDisponible(jugador: Jugador, jornadaActual: number): boolean {
  return !jugador.lesionado.activa && !estaSuspendido(jugador, jornadaActual);
}

/**
 * Elige el mejor 11 de un plantel en la formación dada (default 4-4-2): el mejor
 * arquero más los mejores por línea según su media, excluyendo lesionados. Si una
 * línea no se llena, completa con los mejores jugadores de campo restantes. La
 * alineación manual (pantalla Táctica) reemplaza esto para Quilmes; la IA lo usa siempre.
 */
export function elegirOnce(plantel: Jugador[], formacion: NombreFormacion = '4-4-2'): Jugador[] {
  const FORMACION = FORMACIONES[formacion];
  const disponibles = plantel
    .filter((j) => !j.lesionado.activa && j.suspendidoHasta === undefined)
    .sort((a, b) => calcularMedia(b.posicion, b.atributos) - calcularMedia(a.posicion, a.atributos));

  const once: Jugador[] = [];
  const arquero = disponibles.find((j) => j.posicion === 'ARQ');
  if (arquero) once.push(arquero);

  const deCampo = disponibles.filter((j) => j.posicion !== 'ARQ');
  for (const pos of ['DEF', 'MED', 'DEL'] as const) {
    once.push(...deCampo.filter((j) => j.posicion === pos).slice(0, FORMACION[pos]));
  }
  for (const j of deCampo) {
    if (once.length >= 11) break;
    if (!once.includes(j)) once.push(j);
  }
  return once.slice(0, 11);
}
