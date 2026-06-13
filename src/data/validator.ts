// Validación contra los JSON Schema de data/schema/ — GDD §12.
// Todo archivo de datos pasa por acá antes de entrar al juego.

import { Ajv, type ValidateFunction } from 'ajv';
import type { Equipo, Jugador } from '../domain/types';
import playerSchema from '../../data/schema/player.schema.json';
import teamSchema from '../../data/schema/team.schema.json';
import competitionSchema from '../../data/schema/competition.schema.json';

export interface ResultadoValidacion {
  valido: boolean;
  errores: string[];
}

/** Archivo de data/teams/: identidad del equipo + plantel embebido. */
export interface ArchivoEquipo {
  nota?: string;
  equipo: Equipo;
  jugadores: Jugador[];
}

const ajv = new Ajv({ allErrors: true });
const validarJugadorSchema = ajv.compile(playerSchema);
const validarEquipoSchema = ajv.compile(teamSchema);
const validarCompeticionSchema = ajv.compile(competitionSchema);

function formatearErrores(validate: ValidateFunction, contexto: string): string[] {
  return (validate.errors ?? []).map(
    (e) => `${contexto}${e.instancePath || '/'}: ${e.message ?? 'inválido'}`,
  );
}

function validarCon(
  validate: ValidateFunction,
  data: unknown,
  contexto: string,
): ResultadoValidacion {
  const valido = validate(data) as boolean;
  return { valido, errores: valido ? [] : formatearErrores(validate, contexto) };
}

export function validarJugador(data: unknown, contexto = 'jugador'): ResultadoValidacion {
  return validarCon(validarJugadorSchema, data, contexto);
}

export function validarEquipo(data: unknown, contexto = 'equipo'): ResultadoValidacion {
  return validarCon(validarEquipoSchema, data, contexto);
}

export function validarCompeticion(data: unknown, contexto = 'competicion'): ResultadoValidacion {
  return validarCon(validarCompeticionSchema, data, contexto);
}

/**
 * Valida un archivo de equipo completo: schema del equipo, schema de cada
 * jugador y consistencia interna (ids referenciados, dorsales e ids únicos).
 */
export function validarArchivoEquipo(data: unknown, contexto = 'archivo'): ResultadoValidacion {
  const errores: string[] = [];
  if (typeof data !== 'object' || data === null) {
    return { valido: false, errores: [`${contexto}: no es un objeto`] };
  }
  const archivo = data as Partial<ArchivoEquipo>;
  if (!archivo.equipo || !Array.isArray(archivo.jugadores)) {
    return {
      valido: false,
      errores: [`${contexto}: debe tener 'equipo' (objeto) y 'jugadores' (array)`],
    };
  }

  errores.push(...validarEquipo(archivo.equipo, `${contexto}/equipo`).errores);
  archivo.jugadores.forEach((j, i) => {
    const id = (j as Jugador | undefined)?.id ?? `#${i}`;
    errores.push(...validarJugador(j, `${contexto}/jugadores/${id}`).errores);
  });

  // Consistencia interna (solo si las partes pasaron el schema)
  if (errores.length === 0) {
    const equipo = archivo.equipo as Equipo;
    const jugadores = archivo.jugadores as Jugador[];

    const ids = jugadores.map((j) => j.id);
    if (new Set(ids).size !== ids.length) {
      errores.push(`${contexto}: ids de jugadores repetidos`);
    }
    const dorsales = jugadores.map((j) => j.dorsal);
    if (new Set(dorsales).size !== dorsales.length) {
      errores.push(`${contexto}: dorsales repetidos`);
    }
    const idsSet = new Set(ids);
    for (const ref of equipo.jugadores) {
      if (!idsSet.has(ref)) errores.push(`${contexto}: equipo referencia id inexistente '${ref}'`);
    }
    if (equipo.jugadores.length !== jugadores.length) {
      errores.push(
        `${contexto}: equipo.jugadores (${equipo.jugadores.length}) no coincide con el plantel (${jugadores.length})`,
      );
    }
  }

  return { valido: errores.length === 0, errores };
}
