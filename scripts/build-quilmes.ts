// Construye el golden file data/teams/primera-nacional/quilmes.json a partir
// de data/sources/transfermarkt-quilmes-2026.json (identidad real) + atributos
// generados por proceduralGen calibrados al ratingObjetivo de cada jugador.
//
// Correr: npm run build:quilmes  (Node ≥23 ejecuta TS por type stripping).
// Es determinista: misma fuente + misma seed → mismo archivo. Los dorsales son
// PROVISORIOS: transfermarkt no publica los de Quilmes 2026 (todas las celdas
// muestran "-"); se asignaron números verosímiles por puesto y jerarquía.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearRng } from '../src/engine/rng.ts';
import { generarAtributos, calcularMedia } from '../src/data/proceduralGen.ts';
import type { PerfilCategoria } from '../src/data/proceduralGen.ts';
import type { Jugador, Posicion } from '../src/domain/types.ts';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = 'quilmes-2026:gen-v1';

interface JugadorFuente {
  nombre: string;
  posicion: Posicion;
  posicionTM: string;
  edad: number;
  nacionalidad: string;
  valorMercadoEUR: number;
  ratingObjetivo: number;
}

interface Fuente {
  equipo: string;
  fuente: string;
  temporada: number;
  jugadores: JugadorFuente[];
}

// Provisorios (ver nota arriba): 1/12 arqueros, línea de 4 clásica, 5 al
// pivote, 10 al enganche, 9 al delantero de mayor valor.
const DORSALES: Record<string, number> = {
  'Esteban Glellel': 1,
  'Gonzalo Marinelli': 12,
  'Luciano Recalde': 2,
  'Ariel Kippes': 6,
  'Ián Rasso': 13,
  'Mirko Juárez': 26,
  'Lucas Romeo': 31,
  'Thomas Ortega': 3,
  'Agustín Bindella': 16,
  'Julián Gurzi': 33,
  'Martín Vallejos': 4,
  'Agustín Bolívar': 5,
  'Joaquín Postigo': 20,
  'Ulises Vera': 8,
  'Juan Yangali': 15,
  'Máximo Paredes': 30,
  'Ramiro Luna': 14,
  'Ramiro Martínez': 17,
  'Axel Batista': 10,
  'José Barreto': 11,
  'Mauro Fernández': 7,
  'Agustín Lavezzi': 9,
  'Alexis Domínguez': 19,
  'Gabriel Vázquez': 29,
  'Jano Coronel': 18,
  'Aaron Spetale': 21,
};

function slug(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function leerJson<T>(ruta: string): T {
  return JSON.parse(readFileSync(join(raiz, ruta), 'utf-8')) as T;
}

const fuente = leerJson<Fuente>('data/sources/transfermarkt-quilmes-2026.json');
const calibracion = leerJson<{ nacional: PerfilCategoria }>('data/sources/fc26-calibration.json');

const jugadores: Jugador[] = fuente.jugadores.map((j) => {
  const id = `quilmes-${slug(j.nombre)}`;
  const dorsal = DORSALES[j.nombre];
  if (!dorsal) throw new Error(`Sin dorsal asignado para ${j.nombre}`);
  const atributos = generarAtributos({
    posicion: j.posicion,
    perfil: calibracion.nacional,
    rng: crearRng(`${SEED}:${id}`),
    ratingObjetivo: j.ratingObjetivo,
  });
  const media = calcularMedia(j.posicion, atributos);
  if (Math.abs(media - j.ratingObjetivo) > 1) {
    throw new Error(`${j.nombre}: media ${media} lejos del objetivo ${j.ratingObjetivo}`);
  }
  return {
    id,
    nombre: j.nombre,
    posicion: j.posicion,
    edad: j.edad,
    dorsal,
    nacionalidad: j.nacionalidad,
    atributos,
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: {
      salarioSemanal: Math.max(500, Math.round(j.valorMercadoEUR / 100)),
      expiraTemporada: j.edad >= 30 ? 2027 : 2028,
    },
    valorMercado: j.valorMercadoEUR,
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0 },
    esStatGenerado: true,
  };
});

const archivo = {
  nota:
    'Golden file Fase 1. Identidad real (transfermarkt.com.ar/verein/1826, plantel 2026); ' +
    'atributos generados por proceduralGen calibrados al ratingObjetivo (seed ' +
    SEED +
    '). Dorsales PROVISORIOS: transfermarkt no los publica para Quilmes 2026. ' +
    'Regenerar: npm run build:quilmes.',
  equipo: {
    id: 'quilmes',
    nombre: 'Quilmes Atlético Club',
    nombreCorto: 'Quilmes',
    apodo: 'El Cervecero',
    fundacion: 1887,
    estadio: 'Centenario Ciudad de Quilmes',
    colores: { primario: '#0033a0', secundario: '#ffffff' },
    jugadores: jugadores.map((j) => j.id),
    presupuesto: 500000,
    reputacion: 55,
    hinchada: 70,
    categoriaActual: 'primera-nacional-2026',
    esControladoPorJugador: true,
  },
  jugadores,
};

const destino = join(raiz, 'data/teams/primera-nacional/quilmes.json');
mkdirSync(dirname(destino), { recursive: true });
writeFileSync(destino, JSON.stringify(archivo, null, 2) + '\n', 'utf-8');

const medias = jugadores.map((j) => calcularMedia(j.posicion, j.atributos));
const promedio = medias.reduce((a, b) => a + b, 0) / medias.length;
console.log(
  `OK: ${jugadores.length} jugadores → ${destino}\n` +
    `Media del plantel: ${promedio.toFixed(1)} (min ${Math.min(...medias)}, max ${Math.max(...medias)})`,
);
