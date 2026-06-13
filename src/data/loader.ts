// Carga de JSON de /data — GDD §3. Usa import.meta.glob de Vite (eager), así
// los datos viajan en el bundle y la carga es síncrona tanto en la app como
// en los tests (vitest corre sobre vite).

import type { Competicion, Equipo, Jugador } from '../domain/types';
import type { CategoriaCalibracion, PerfilCategoria } from './proceduralGen';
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
  const competiciones: Record<string, Competicion> = {};
  for (const data of Object.values(archivosCompeticiones)) {
    const comp = data as Competicion;
    if (comp?.id) competiciones[comp.id] = comp;
  }
  return { equipos, jugadores, competiciones };
}
