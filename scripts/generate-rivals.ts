// Genera los 37 equipos rivales de la Primera Nacional 2026.
// Cada equipo obtiene ~20 jugadores con atributos procedurales (perfil 'nacional').
// Determinista: misma definición + misma seed → mismo archivo.
// Correr: node scripts/generate-rivals.ts

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearRng } from '../src/engine/rng.ts';
import { generarAtributos, calcularMedia } from '../src/data/proceduralGen.ts';
import type { PerfilCategoria } from '../src/data/proceduralGen.ts';
import type { Jugador, Posicion } from '../src/domain/types.ts';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

function leerJson<T>(ruta: string): T {
  return JSON.parse(readFileSync(join(raiz, ruta), 'utf-8')) as T;
}

const calibracion = leerJson<{ nacional: PerfilCategoria }>('data/sources/fc26-calibration.json');
const nombres = leerJson<string[]>('data/names/nombres.json');
const apellidos = leerJson<string[]>('data/names/apellidos.json');

interface DefEquipo {
  id: string;
  nombre: string;
  nombreCorto: string;
  apodo?: string;
  estadio: string;
  colores: { primario: string; secundario: string };
  presupuesto: number;
  reputacion: number;
  hinchada: number;
  /** Media OVR objetivo (~60-72 para Primera Nacional) */
  rating: number;
}

// ── Definiciones de los 37 rivales ──────────────────────────────────────────

const RIVALES: DefEquipo[] = [
  // Zona A
  {
    id: 'brown-adro', nombre: 'Club Atlético Brown', nombreCorto: 'Brown Adrogué',
    estadio: 'Eduardo Gallardo', colores: { primario: '#1a1a1a', secundario: '#ffffff' },
    presupuesto: 350000, reputacion: 50, hinchada: 55, rating: 68,
  },
  {
    id: 'all-boys', nombre: 'All Boys', nombreCorto: 'All Boys', apodo: 'El Albo',
    estadio: 'Roberto Carminatti', colores: { primario: '#ffffff', secundario: '#000000' },
    presupuesto: 400000, reputacion: 52, hinchada: 60, rating: 67,
  },
  {
    id: 'almirante-brown', nombre: 'Club Social y Deportivo Almirante Brown',
    nombreCorto: 'Almirante Brown', apodo: 'El Submarino',
    estadio: 'Juan Pasquale', colores: { primario: '#0000ff', secundario: '#ffffff' },
    presupuesto: 300000, reputacion: 48, hinchada: 52, rating: 65,
  },
  {
    id: 'atlanta', nombre: 'Atlanta', nombreCorto: 'Atlanta', apodo: 'El Bohemio',
    estadio: 'Villa Crespo', colores: { primario: '#0000cd', secundario: '#ffd700' },
    presupuesto: 350000, reputacion: 50, hinchada: 58, rating: 66,
  },
  {
    id: 'chacarita', nombre: 'Chacarita Juniors', nombreCorto: 'Chacarita', apodo: 'El Funebrero',
    estadio: 'Estadio Chacarita', colores: { primario: '#000000', secundario: '#cc0000' },
    presupuesto: 420000, reputacion: 55, hinchada: 65, rating: 69,
  },
  {
    id: 'dep-moron', nombre: 'Deportivo Morón', nombreCorto: 'Morón', apodo: 'El Gaucho',
    estadio: 'Nuevo Francisco Urbano', colores: { primario: '#cc0000', secundario: '#ffffff' },
    presupuesto: 380000, reputacion: 51, hinchada: 57, rating: 66,
  },
  {
    id: 'dep-madryn', nombre: 'Deportivo Madryn', nombreCorto: 'Madryn',
    estadio: 'Jorge Benedicto', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 200000, reputacion: 40, hinchada: 35, rating: 62,
  },
  {
    id: 'flandria', nombre: 'Flandria', nombreCorto: 'Flandria', apodo: 'El Canario',
    estadio: 'El Rolito', colores: { primario: '#ffff00', secundario: '#000000' },
    presupuesto: 180000, reputacion: 38, hinchada: 30, rating: 61,
  },
  {
    id: 'gimnasia-jujuy', nombre: 'Gimnasia y Esgrima de Jujuy', nombreCorto: 'Gym. Jujuy',
    apodo: 'El Lobo del Norte',
    estadio: '23 de Agosto', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 280000, reputacion: 46, hinchada: 48, rating: 65,
  },
  {
    id: 'guemes', nombre: 'Güemes de Santiago del Estero', nombreCorto: 'Güemes',
    estadio: 'Ciudad de Santiago', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 220000, reputacion: 42, hinchada: 38, rating: 63,
  },
  {
    id: 'los-andes', nombre: 'Los Andes', nombreCorto: 'Los Andes', apodo: 'El Milrayitas',
    estadio: 'Estadio Los Andes', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 280000, reputacion: 46, hinchada: 48, rating: 64,
  },
  {
    id: 'nueva-chicago', nombre: 'Nueva Chicago', nombreCorto: 'N. Chicago', apodo: 'El Torito',
    estadio: 'Estadio N. Chicago', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 310000, reputacion: 48, hinchada: 52, rating: 65,
  },
  {
    id: 'sacachispas', nombre: 'Sacachispas', nombreCorto: 'Sacachispas',
    estadio: 'Sacachispas', colores: { primario: '#cc0000', secundario: '#0000cd' },
    presupuesto: 160000, reputacion: 35, hinchada: 28, rating: 60,
  },
  {
    id: 'temperley', nombre: 'Temperley', nombreCorto: 'Temperley', apodo: 'El Celeste',
    estadio: 'Carlos Mery', colores: { primario: '#87ceeb', secundario: '#ffffff' },
    presupuesto: 250000, reputacion: 44, hinchada: 42, rating: 63,
  },
  {
    id: 'san-telmo', nombre: 'San Telmo', nombreCorto: 'San Telmo', apodo: 'El Candombero',
    estadio: 'Julio Pellegrini', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 200000, reputacion: 40, hinchada: 36, rating: 62,
  },
  {
    id: 'ferro', nombre: 'Ferro Carril Oeste', nombreCorto: 'Ferro', apodo: 'El Verde',
    estadio: 'Estadio Ferro', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 450000, reputacion: 58, hinchada: 68, rating: 70,
  },
  {
    id: 'villa-dalmine', nombre: 'Villa Dálmine', nombreCorto: 'Villa Dálmine',
    estadio: 'Estadio Villa Dálmine', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 200000, reputacion: 40, hinchada: 34, rating: 62,
  },
  {
    id: 'tristan-suarez', nombre: 'Tristán Suárez', nombreCorto: 'T. Suárez',
    estadio: 'Estadio T. Suárez', colores: { primario: '#006400', secundario: '#ffff00' },
    presupuesto: 180000, reputacion: 37, hinchada: 30, rating: 61,
  },
  // Zona B
  {
    id: 'agropecuario', nombre: 'Agropecuario Argentino', nombreCorto: 'Agropecuario',
    apodo: 'El Sojero',
    estadio: 'Juan Circelli', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 200000, reputacion: 40, hinchada: 32, rating: 62,
  },
  {
    id: 'alvarado', nombre: 'Alvarado', nombreCorto: 'Alvarado', apodo: 'El Torito del Puerto',
    estadio: 'José María Minella', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 220000, reputacion: 42, hinchada: 36, rating: 63,
  },
  {
    id: 'atletico-rafaela', nombre: 'Atlético de Rafaela', nombreCorto: 'Atl. Rafaela',
    apodo: 'La Crema',
    estadio: 'Nuevo Monumental', colores: { primario: '#87ceeb', secundario: '#ffffff' },
    presupuesto: 300000, reputacion: 48, hinchada: 45, rating: 66,
  },
  {
    id: 'chaco-for-ever', nombre: 'Chaco For Ever', nombreCorto: 'Chaco F.E.',
    estadio: 'Estadio Negro de la Selva', colores: { primario: '#000000', secundario: '#ffffff' },
    presupuesto: 220000, reputacion: 42, hinchada: 38, rating: 63,
  },
  {
    id: 'def-belgrano', nombre: 'Defensores de Belgrano', nombreCorto: 'Def. Belgrano',
    apodo: 'El Dragón',
    estadio: 'Ramón Villanueva', colores: { primario: '#cc0000', secundario: '#ffffff' },
    presupuesto: 260000, reputacion: 44, hinchada: 40, rating: 64,
  },
  {
    id: 'gimnasia-mendoza', nombre: 'Gimnasia de Mendoza', nombreCorto: 'Gym. Mendoza',
    estadio: 'Ciudad de Mendoza', colores: { primario: '#0000cd', secundario: '#ffffff' },
    presupuesto: 280000, reputacion: 46, hinchada: 44, rating: 65,
  },
  {
    id: 'mitre-santiago', nombre: 'Mitre de Santiago del Estero', nombreCorto: 'Mitre',
    estadio: 'Estadio Mitre', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 240000, reputacion: 43, hinchada: 40, rating: 63,
  },
  {
    id: 'racing-cordoba', nombre: 'Racing de Córdoba', nombreCorto: 'Racing Cba',
    estadio: 'Estadio Racing Cba', colores: { primario: '#87ceeb', secundario: '#ffffff' },
    presupuesto: 320000, reputacion: 50, hinchada: 52, rating: 66,
  },
  {
    id: 'san-martin-sj', nombre: 'San Martín de San Juan', nombreCorto: 'San Martín SJ',
    apodo: 'El Santo',
    estadio: 'Hilario Sánchez', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 350000, reputacion: 52, hinchada: 55, rating: 68,
  },
  {
    id: 'santamarina', nombre: 'Santamarina de Tandil', nombreCorto: 'Santamarina',
    estadio: 'Estadio Santamarina', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 180000, reputacion: 37, hinchada: 30, rating: 61,
  },
  {
    id: 'sp-belgrano', nombre: 'Sportivo Belgrano', nombreCorto: 'Sp. Belgrano',
    estadio: 'Estadio Sp. Belgrano', colores: { primario: '#cc0000', secundario: '#ffffff' },
    presupuesto: 160000, reputacion: 35, hinchada: 28, rating: 60,
  },
  {
    id: 'brown-madryn', nombre: 'Brown de Puerto Madryn', nombreCorto: 'Brown Madryn',
    estadio: 'Jorge Benedicto', colores: { primario: '#8b0000', secundario: '#ffffff' },
    presupuesto: 180000, reputacion: 36, hinchada: 28, rating: 61,
  },
  {
    id: 'estudiantes-rc', nombre: 'Estudiantes de Río Cuarto', nombreCorto: 'Estudiantes RC',
    estadio: 'Estadio Estudiantes RC', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 260000, reputacion: 44, hinchada: 38, rating: 64,
  },
  {
    id: 'juv-antoniana', nombre: 'Juventud Antoniana', nombreCorto: 'Jud. Antoniana',
    estadio: 'Estadio Antoniana', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 200000, reputacion: 40, hinchada: 34, rating: 62,
  },
  {
    id: 'ind-mendoza', nombre: 'Independiente de Mendoza', nombreCorto: 'Ind. Mendoza',
    estadio: 'Bautista Gargantini', colores: { primario: '#cc0000', secundario: '#000000' },
    presupuesto: 280000, reputacion: 46, hinchada: 42, rating: 65,
  },
  {
    id: 'sp-san-martin', nombre: 'Sportivo San Martín (Marcos Juárez)', nombreCorto: 'Sp. San Martín',
    estadio: 'Estadio Sp. San Martín', colores: { primario: '#006400', secundario: '#ffff00' },
    presupuesto: 150000, reputacion: 34, hinchada: 26, rating: 60,
  },
  {
    id: 'deportivo-roca', nombre: 'Deportivo Roca', nombreCorto: 'Dep. Roca',
    estadio: 'Estadio Deportivo Roca', colores: { primario: '#0000cd', secundario: '#ffffff' },
    presupuesto: 200000, reputacion: 40, hinchada: 32, rating: 62,
  },
  {
    id: 'canuelas', nombre: 'Cañuelas', nombreCorto: 'Cañuelas',
    estadio: 'Estadio Cañuelas', colores: { primario: '#cc0000', secundario: '#ffff00' },
    presupuesto: 160000, reputacion: 35, hinchada: 26, rating: 60,
  },
  {
    id: 'laferrere', nombre: 'Laferrere', nombreCorto: 'Laferrere', apodo: 'El Glorioso',
    estadio: 'Estadio Laferrere', colores: { primario: '#006400', secundario: '#ffffff' },
    presupuesto: 180000, reputacion: 37, hinchada: 30, rating: 61,
  },
];

// ── Generación de planteles ──────────────────────────────────────────────────

const PLANTILLA: { pos: Posicion; cantidad: number }[] = [
  { pos: 'ARQ', cantidad: 2 },
  { pos: 'DEF', cantidad: 6 },
  { pos: 'MED', cantidad: 6 },
  { pos: 'DEL', cantidad: 5 },
];

function slug(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function generarNombre(rng: ReturnType<typeof crearRng>): string {
  const n = nombres[Math.floor(rng.next() * nombres.length)];
  const a = apellidos[Math.floor(rng.next() * apellidos.length)];
  return `${n} ${a}`;
}

function generarEdad(rng: ReturnType<typeof crearRng>, pos: Posicion): number {
  // ARQ tienden a ser mayores, DEL jóvenes o maduros
  const base = pos === 'ARQ' ? 26 : pos === 'DEF' ? 25 : 24;
  return Math.max(18, Math.min(36, base + Math.floor((rng.next() - 0.5) * 14)));
}

function generarContrato(
  edad: number,
  rng: ReturnType<typeof crearRng>,
  rating: number
): { salarioSemanal: number; expiraTemporada: number } {
  const salarioBase = Math.round(rating * 15 + rng.next() * 500);
  return {
    salarioSemanal: Math.max(300, salarioBase),
    expiraTemporada: edad >= 30 ? 2027 : 2028,
  };
}

function generarEquipo(def: DefEquipo): { equipo: object; jugadores: Jugador[] } {
  const SEED = `rivals-2026:${def.id}`;
  const rng = crearRng(SEED);
  const perfil = calibracion.nacional;

  const jugadores: Jugador[] = [];
  let dorsal = 1;

  for (const { pos, cantidad } of PLANTILLA) {
    for (let k = 0; k < cantidad; k++) {
      const nombreCompleto = generarNombre(rng);
      const nombreSlug = slug(nombreCompleto);
      // Elige un ratingObjetivo individual: entorno al del equipo, con varianza
      const ratingJugador = Math.max(58, Math.min(75,
        Math.round(def.rating + (rng.next() - 0.5) * 8)
      ));
      const atributos = generarAtributos({
        posicion: pos,
        perfil,
        rng: crearRng(`${SEED}:${pos}:${k}`),
        ratingObjetivo: ratingJugador,
      });
      const edad = generarEdad(rng, pos);
      jugadores.push({
        id: `${def.id}-${nombreSlug}`,
        nombre: nombreCompleto,
        posicion: pos,
        edad,
        dorsal: dorsal++,
        nacionalidad: 'ARG',
        atributos,
        moral: 70,
        condicionFisica: 100,
        lesionado: { activa: false, semanasRestantes: 0 },
        contrato: generarContrato(edad, rng, ratingJugador),
        valorMercado: Math.round(ratingJugador * 3000 + rng.next() * 50000),
        statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
        esStatGenerado: true,
      });
    }
  }

  // Garantizar ids únicos si hay colisión de nombres (unlikely pero posible)
  const idsVistas = new Set<string>();
  for (const j of jugadores) {
    let id = j.id;
    let suffix = 2;
    while (idsVistas.has(id)) { id = `${j.id}-${suffix++}`; }
    j.id = id;
    idsVistas.add(id);
  }

  const equipo = {
    id: def.id,
    nombre: def.nombre,
    nombreCorto: def.nombreCorto,
    ...(def.apodo ? { apodo: def.apodo } : {}),
    estadio: def.estadio,
    colores: def.colores,
    jugadores: jugadores.map((j) => j.id),
    presupuesto: def.presupuesto,
    reputacion: def.reputacion,
    hinchada: def.hinchada,
    categoriaActual: 'primera-nacional-2026',
    esControladoPorJugador: false,
  };

  return { equipo, jugadores };
}

// ── Escribir archivos ─────────────────────────────────────────────────────────

const destDir = join(raiz, 'data/teams/primera-nacional');
mkdirSync(destDir, { recursive: true });

for (const def of RIVALES) {
  const { equipo, jugadores } = generarEquipo(def);
  const medias = jugadores.map((j) => calcularMedia(j.posicion, j.atributos));
  const promedio = (medias.reduce((a, b) => a + b, 0) / medias.length).toFixed(1);
  const archivo = {
    nota: `Generado proceduralmente (seed rivals-2026:${def.id}). Rating objetivo: ${def.rating}. Media real: ${promedio}.`,
    equipo,
    jugadores,
  };
  const destino = join(destDir, `${def.id}.json`);
  writeFileSync(destino, JSON.stringify(archivo, null, 2) + '\n', 'utf-8');
  console.log(`  ${def.id}: ${jugadores.length} jugadores, media ${promedio}`);
}

console.log(`\nOK: ${RIVALES.length} equipos → ${destDir}`);
