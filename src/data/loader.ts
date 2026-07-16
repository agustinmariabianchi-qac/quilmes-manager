// Carga de JSON de /data — GDD §3. Usa import.meta.glob de Vite (eager), así
// los datos viajan en el bundle y la carga es síncrona tanto en la app como
// en los tests (vitest corre sobre vite).

import type { Atributos, Competicion, Equipo, Jugador, Posicion } from '../domain/types';
import { PREFIJO_EXTERIOR } from '../domain/categorias';
import type { CategoriaCalibracion, PerfilCategoria } from './proceduralGen';
import { calcularMedia } from './proceduralGen';
import { valorDesdeMedia } from '../engine/progressionEngine';
import { validarArchivoEquipo, type ArchivoEquipo } from './validator';
import calibracion from '../../data/sources/fc26-calibration.json';

const archivosEquipos = import.meta.glob('../../data/teams/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

const archivosCompeticiones = import.meta.glob('../../data/competitions/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

// Planteles reales de Primera (LPF) desde FC26 — se cargan como equipos solo para
// consulta y mercado: NO se crea competición ni fixture, así no se simulan. El key
// del glob es la ruta del archivo; de ahí sale el slug/id del club.
const archivosPrimera = import.meta.glob('../../data/sources/fc26-lpf/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

// Planteles reales del exterior (12 ligas internacionales) desde FC26 — mismo
// patrón que fc26-lpf: se cargan como equipos SOLO para consulta y mercado, sin
// competición ni fixture. Su categoriaActual "exterior-<liga>" nunca coincide con
// un competicion.id, así el rollover de temporada jamás los toca (PLAN-EXTERIOR §2).
const archivosExterior = import.meta.glob('../../data/sources/fc26-exterior/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

/** Categoría que marca a los equipos de Primera (no es una competición jugable). */
export const CATEGORIA_PRIMERA = 'primera-division-2026';
/** Sobreprecio de los jugadores de Primera: el presupuesto rara vez alcanza. */
const PREMIUM_PRIMERA = 2.4;

/** Perfil media/desvío/min/max por posición de fc26-calibration.json. */
export function cargarCalibracion(categoria: CategoriaCalibracion): PerfilCategoria {
  return calibracion[categoria] as unknown as PerfilCategoria;
}

/**
 * Carga y valida todos los archivos de data/teams/. Lanza si alguno no pasa
 * el schema: un dato roto debe frenar el arranque, no romper el juego después.
 */
export function cargarArchivosEquipos(): ArchivoEquipo[] {
  return Object.entries(archivosEquipos).map(([ruta, data]) => {
    const resultado = validarArchivoEquipo(data, ruta);
    if (!resultado.valido) {
      throw new Error(`Datos inválidos en ${ruta}:\n${resultado.errores.join('\n')}`);
    }
    return data as ArchivoEquipo;
  });
}

// ── Equipos de Primera (LPF) desde FC26 ──────────────────────────────────────

interface JugadorFC26 {
  nombreFC26: string;
  posicion: Posicion;
  edad: number;
  nacionalidad: string;
  ovrFC26: number;
  atributos: Atributos;
}
interface ArchivoFC26 {
  equipoFC26: string;
  jugadores: JugadorFC26[];
}

/** Nombre de país (FC26, inglés) → código de 3 letras del juego. Default ARG. */
const NACIONALIDAD3: Record<string, string> = {
  Argentina: 'ARG', Uruguay: 'URU', Paraguay: 'PAR', Colombia: 'COL', Chile: 'CHI',
  Brazil: 'BRA', Peru: 'PER', Ecuador: 'ECU', Venezuela: 'VEN', Spain: 'ESP',
  Italy: 'ITA', Mexico: 'MEX', 'United States': 'USA',
};

function slug(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Genera ids de jugador únicos dentro de un plantel: dos homónimos (ej. los dos
 * "Zé Carlos" de Gil Vicente) producirían el mismo slug y el segundo pisaría al
 * primero en save.jugadores; al repetirse, se sufija -2, -3, …
 */
function crearGeneradorIdJugador(equipoId: string): (nombre: string) => string {
  const vistos = new Map<string, number>();
  return (nombre: string) => {
    const base = `${equipoId}-${slug(nombre)}`;
    const n = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

/** Convierte un archivo fc26-lpf en un Equipo + sus Jugadores (identidad real). */
function convertirEquipoPrimera(rutaArchivo: string, data: ArchivoFC26): {
  equipo: Equipo;
  jugadores: Jugador[];
} {
  const id = rutaArchivo.split('/').pop()!.replace('.json', '');
  const nombre = data.equipoFC26;
  const idJugador = crearGeneradorIdJugador(id);
  const jugadores: Jugador[] = data.jugadores.map((p, idx) => {
    const media = calcularMedia(p.posicion, p.atributos);
    return {
      id: idJugador(p.nombreFC26),
      nombre: p.nombreFC26,
      posicion: p.posicion,
      edad: p.edad,
      dorsal: idx + 1,
      nacionalidad: NACIONALIDAD3[p.nacionalidad] ?? 'ARG',
      atributos: p.atributos,
      moral: 70,
      condicionFisica: 100,
      lesionado: { activa: false, semanasRestantes: 0 },
      contrato: { salarioSemanal: Math.round(media * 45), expiraTemporada: 2029 },
      // Sobreprecio de Primera: caros respecto a un club del Nacional.
      valorMercado: Math.round((valorDesdeMedia(media) * PREMIUM_PRIMERA) / 1000) * 1000,
      statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      esStatGenerado: false,
    };
  });
  const equipo: Equipo = {
    id,
    nombre,
    nombreCorto: nombre,
    estadio: `Estadio ${nombre}`,
    colores: { primario: '#1d3461', secundario: '#ffffff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: 8_000_000,
    reputacion: 80,
    hinchada: 75,
    categoriaActual: CATEGORIA_PRIMERA,
    esControladoPorJugador: false,
  };
  return { equipo, jugadores };
}

// ── Equipos del exterior (12 ligas internacionales) desde FC26 ───────────────

type Tier = 1 | 2 | 3 | 4;

interface ArchivoFC26Exterior extends ArchivoFC26 {
  liga: string; // slug de liga, ej "premier-league"
  region: string; // "sudamerica" | "europa" | "asia"
  pais: string;
  tierExterior: Tier;
}

/** Premium de compra sobre valorDesdeMedia, por tier (PLAN-EXTERIOR §4). */
const PREMIUM_EXTERIOR: Record<Tier, number> = { 1: 6, 2: 4, 3: 2.5, 4: 1.8 };

/**
 * Leyendas del fútbol con tratamiento especial (hoy: solo Messi). Los atributos
 * pisan a los del dataset para que la media sea 91 (DEL: .45 ataque + .25 físico
 * + .2 pase + .1 defensa); `leyenda: true` congela su progresión hasta los 45,
 * posterga su retiro y activa el aura de equipo en el motor de partido.
 */
const LEYENDAS: Record<string, { atributos: Atributos; apodo: string; dorsal: number }> = {
  'Lionel Messi': {
    atributos: { ataque: 98, defensa: 58, pase: 97, fisico: 85, arquero: 1 },
    apodo: 'La Pulga',
    dorsal: 10,
  },
};
/** Presupuesto y reputación por tier (ajustables). */
const PRESUPUESTO_EXTERIOR: Record<Tier, number> = {
  1: 200_000_000, 2: 60_000_000, 3: 25_000_000, 4: 12_000_000,
};
const REPUTACION_EXTERIOR: Record<Tier, number> = { 1: 95, 2: 85, 3: 75, 4: 68 };

/** Hash determinista de un string (FNV-1a de 32 bits) para escalonar vencimientos. */
function hashDeterminista(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Convierte un archivo fc26-exterior en un Equipo + sus Jugadores. Igual que
 * Primera pero con premium/presupuesto/reputación por tier y categoriaActual
 * "exterior-<liga>" (nunca un id de competición real).
 */
function convertirEquipoExterior(rutaArchivo: string, data: ArchivoFC26Exterior): {
  equipo: Equipo;
  jugadores: Jugador[];
} {
  const clubSlug = rutaArchivo.split('/').pop()!.replace('.json', '');
  // id global-único prefijado por liga: evita colisiones entre ligas (ej. dos
  // clubes "nacional") y con los ids de Primera.
  const id = `${data.liga}-${clubSlug}`;
  const nombre = data.equipoFC26;
  const tier = data.tierExterior;
  const premium = PREMIUM_EXTERIOR[tier];
  // Vencimientos escalonados: 2027 + hash(id) % 3 → no vencen todos a la vez.
  const expiraTemporada = 2027 + (hashDeterminista(id) % 3);

  const idJugador = crearGeneradorIdJugador(id);
  const jugadores: Jugador[] = data.jugadores.map((p, idx) => {
    const leyenda = LEYENDAS[p.nombreFC26];
    const atributos = leyenda?.atributos ?? p.atributos;
    const media = calcularMedia(p.posicion, atributos);
    return {
      id: idJugador(p.nombreFC26),
      nombre: p.nombreFC26,
      ...(leyenda ? { apodo: leyenda.apodo, leyenda: true, potencial: media } : {}),
      posicion: p.posicion,
      edad: p.edad,
      dorsal: leyenda?.dorsal ?? idx + 1,
      // El JSON del exterior ya trae el código de 3 letras; NACIONALIDAD3 es
      // fallback por si alguno viniera con nombre de país en inglés.
      nacionalidad: NACIONALIDAD3[p.nacionalidad] ?? p.nacionalidad,
      atributos,
      moral: 70,
      condicionFisica: 100,
      lesionado: { activa: false, semanasRestantes: 0 },
      contrato: { salarioSemanal: Math.round(media * 45), expiraTemporada },
      valorMercado: Math.round((valorDesdeMedia(media) * premium) / 1000) * 1000,
      statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
      esStatGenerado: false,
    };
  });

  const equipo: Equipo = {
    id,
    nombre,
    nombreCorto: nombre,
    estadio: `Estadio ${nombre}`,
    colores: { primario: '#1d3461', secundario: '#ffffff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: PRESUPUESTO_EXTERIOR[tier],
    reputacion: REPUTACION_EXTERIOR[tier],
    hinchada: 75,
    categoriaActual: `${PREFIJO_EXTERIOR}${data.liga}`,
    esControladoPorJugador: false,
    tierExterior: tier,
    region: data.region,
    liga: data.liga,
  };
  return { equipo, jugadores };
}

export interface MundoInicial {
  equipos: Record<string, Equipo>;
  jugadores: Record<string, Jugador>;
  competiciones: Record<string, Competicion>;
}

/** Mundo inicial para un save nuevo: equipos, jugadores y competiciones indexados por id. */
export function cargarMundoInicial(): MundoInicial {
  const equipos: Record<string, Equipo> = {};
  const jugadores: Record<string, Jugador> = {};
  for (const archivo of cargarArchivosEquipos()) {
    equipos[archivo.equipo.id] = archivo.equipo;
    for (const jugador of archivo.jugadores) {
      jugadores[jugador.id] = jugador;
    }
  }
  // Equipos de Primera (identidad real FC26): solo para consulta y mercado.
  for (const [ruta, data] of Object.entries(archivosPrimera)) {
    const { equipo, jugadores: plantel } = convertirEquipoPrimera(ruta, data as ArchivoFC26);
    equipos[equipo.id] = equipo;
    for (const j of plantel) jugadores[j.id] = j;
  }
  // Equipos del exterior (12 ligas): categoriaActual "exterior-<liga>", sin
  // competición. Solo para consulta y mercado (PLAN-EXTERIOR §2).
  for (const [ruta, data] of Object.entries(archivosExterior)) {
    const { equipo, jugadores: plantel } = convertirEquipoExterior(
      ruta, data as ArchivoFC26Exterior,
    );
    equipos[equipo.id] = equipo;
    for (const j of plantel) jugadores[j.id] = j;
  }
  const competiciones: Record<string, Competicion> = {};
  for (const data of Object.values(archivosCompeticiones)) {
    const comp = data as Competicion;
    if (comp?.id) competiciones[comp.id] = comp;
  }

  // ── Normalización de categorías ─────────────────────────────────────────────
  // 1. La membresía manda: si un equipo figura en una competición, su
  //    categoriaActual es esa (corrige archivos con categoría desactualizada,
  //    ej. un ascendido a Primera cuyo JSON todavía dice Nacional).
  for (const comp of Object.values(competiciones)) {
    for (const id of comp.equipos) {
      if (equipos[id]) equipos[id].categoriaActual = comp.id;
    }
  }
  // 2. Equipos "zombi": su categoriaActual apunta a una competición en la que
  //    NO juegan (ej. los extras del Nacional que no entraron al sorteo 2026).
  //    Sin esto quedan estancados para siempre: no juegan, no entran al pool de
  //    ascensos y su plantel se vacía al vencer los contratos. Van al pool
  //    inferior de esa competición, solo si es un pool estático (sin año).
  for (const equipo of Object.values(equipos)) {
    const comp = competiciones[equipo.categoriaActual];
    if (comp && !comp.equipos.includes(equipo.id)) {
      const pool = comp.descenderA;
      if (pool && !/\d{4}/.test(pool)) equipo.categoriaActual = pool;
    }
  }

  return { equipos, jugadores, competiciones };
}
