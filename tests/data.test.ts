// Tests de Fase 1 — GDD §13: "cargar y validar quilmes.json contra el schema".

import { describe, expect, it } from 'vitest';
import { crearRng } from '../src/engine/rng';
import {
  calcularMedia,
  generarAtributos,
  PESOS_POSICION,
  type PerfilCategoria,
} from '../src/data/proceduralGen';
import {
  validarArchivoEquipo,
  validarCompeticion,
  validarJugador,
  type ArchivoEquipo,
} from '../src/data/validator';
import { cargarArchivosEquipos, cargarCalibracion, cargarMundoInicial } from '../src/data/loader';
import type { Posicion } from '../src/domain/types';
import quilmesFile from '../data/teams/primera-nacional/quilmes.json';

const quilmes = quilmesFile as unknown as ArchivoEquipo;

describe('golden file quilmes.json', () => {
  it('valida contra los schemas (equipo + plantel real + consistencia)', () => {
    const resultado = validarArchivoEquipo(quilmes, 'quilmes.json');
    expect(resultado.errores).toEqual([]);
    expect(resultado.valido).toBe(true);
    // Plantel real del LTA MOD 26 V2: 23 jugadores.
    expect(quilmes.jugadores).toHaveLength(23);
  });

  it('conserva la identidad real de Quilmes y su plantel del LTA MOD', () => {
    expect(quilmes.equipo.id).toBe('quilmes');
    expect(quilmes.equipo.nombre).toBe('Quilmes Atlético Club');
    // Todos los jugadores provienen de datos reales, no procedurales.
    for (const j of quilmes.jugadores) {
      expect(j.esStatGenerado, `${j.nombre} no debería ser procedural`).toBe(false);
    }
    // equipo.jugadores referencia exactamente a los jugadores del archivo.
    const idsArchivo = new Set(quilmes.jugadores.map((j) => j.id));
    expect(new Set(quilmes.equipo.jugadores)).toEqual(idsArchivo);
  });

  it('cada jugador tiene atributos válidos y una media coherente con su posición', () => {
    for (const j of quilmes.jugadores) {
      for (const v of Object.values(j.atributos)) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(99);
      }
      const media = calcularMedia(j.posicion, j.atributos);
      expect(media, `${j.nombre}: media ${media}`).toBeGreaterThanOrEqual(50);
      expect(media).toBeLessThanOrEqual(90);
    }
  });

  it('los dorsales son únicos y están en 1-99', () => {
    const dorsales = quilmes.jugadores.map((j) => j.dorsal);
    expect(new Set(dorsales).size).toBe(dorsales.length);
    for (const d of dorsales) {
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(99);
    }
  });
});

describe('loader', () => {
  it('carga el mundo inicial con Quilmes y su plantel', () => {
    const mundo = cargarMundoInicial();
    expect(mundo.equipos.quilmes).toBeDefined();
    expect(mundo.equipos.quilmes.jugadores).toHaveLength(23);
    for (const id of mundo.equipos.quilmes.jugadores) {
      expect(mundo.jugadores[id]).toBeDefined();
    }
  });

  it('valida todos los archivos de data/teams/ al cargarlos', () => {
    expect(() => cargarArchivosEquipos()).not.toThrow();
  });
});

describe('validator', () => {
  it('rechaza un jugador con atributos fuera de rango o posición inválida', () => {
    const roto = structuredClone(quilmes.jugadores[0]);
    roto.atributos.ataque = 120;
    expect(validarJugador(roto).valido).toBe(false);

    const posMala = structuredClone(quilmes.jugadores[0]) as { posicion: string };
    posMala.posicion = 'VOLANTE';
    expect(validarJugador(posMala).valido).toBe(false);
  });

  it('rechaza dorsales repetidos en un archivo de equipo', () => {
    const copia = structuredClone(quilmes);
    copia.jugadores[1].dorsal = copia.jugadores[0].dorsal;
    const resultado = validarArchivoEquipo(copia);
    expect(resultado.valido).toBe(false);
    expect(resultado.errores.join(' ')).toContain('dorsales repetidos');
  });

  it('acepta una competición válida y rechaza un formato desconocido', () => {
    const competicion = {
      id: 'primera-nacional-2026',
      nombre: 'Primera Nacional',
      temporada: 2026,
      nivel: 2,
      formato: 'zonas',
      cantidadEquipos: 38,
      zonas: 2,
      equipos: ['quilmes'],
      reglas: {
        puntosVictoria: 3,
        puntosEmpate: 1,
        ascensos: [
          { tipo: 'directo', cantidad: 1, descripcion: 'Ganador de la final entre 1ros de zona' },
          { tipo: 'reducido', cantidad: 1, descripcion: 'Ganador del reducido' },
        ],
        descensos: [{ tipo: 'tabla-anual', cantidad: 2, descripcion: 'Últimos de cada zona' }],
        criteriosDesempate: ['puntos', 'dif-gol', 'goles-favor'],
      },
      ascenderA: 'primera-division-2026',
    };
    expect(validarCompeticion(competicion).errores).toEqual([]);

    const malo = { ...competicion, formato: 'eliminacion-directa' };
    expect(validarCompeticion(malo).valido).toBe(false);
  });
});

describe('proceduralGen', () => {
  const posiciones: Posicion[] = ['ARQ', 'DEF', 'MED', 'DEL'];

  it('es determinista: misma seed → mismos atributos', () => {
    const perfil = cargarCalibracion('nacional');
    const a = generarAtributos({ posicion: 'MED', perfil, rng: crearRng('x') });
    const b = generarAtributos({ posicion: 'MED', perfil, rng: crearRng('x') });
    expect(a).toEqual(b);
  });

  it('respeta el perfil de la calibración: medias muestrales cerca de las reales', () => {
    for (const categoria of ['primera', 'nacional'] as const) {
      const perfil = cargarCalibracion(categoria);
      for (const posicion of posiciones) {
        const rng = crearRng(`perfil-${categoria}-${posicion}`);
        const n = 300;
        const sumas: Record<string, number> = {};
        for (let i = 0; i < n; i++) {
          const attrs = generarAtributos({ posicion, perfil, rng });
          for (const campo of Object.keys(PESOS_POSICION[posicion])) {
            sumas[campo] = (sumas[campo] ?? 0) + attrs[campo as keyof typeof attrs];
          }
        }
        for (const [campo, suma] of Object.entries(sumas)) {
          const esperado = (perfil as PerfilCategoria)[posicion][
            campo as keyof (typeof perfil)[Posicion]
          ] as { media: number };
          // tolerancia 2: el clamp a [min,max] sesga levemente la media muestral
          expect(
            Math.abs(suma / n - esperado.media),
            `${categoria}/${posicion}/${campo}`,
          ).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('calibra al ratingObjetivo en todo el rango de Nacional (58-88)', () => {
    const perfil = cargarCalibracion('nacional');
    for (const posicion of posiciones) {
      for (const objetivo of [58, 63, 68, 72, 79, 88]) {
        const rng = crearRng(`objetivo-${posicion}-${objetivo}`);
        for (let i = 0; i < 20; i++) {
          const attrs = generarAtributos({ posicion, perfil, rng, ratingObjetivo: objetivo });
          const media = calcularMedia(posicion, attrs);
          expect(Math.abs(media - objetivo), `${posicion} obj ${objetivo}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('los atributos quedan en 1-99 y el irrelevante en 1', () => {
    const perfil = cargarCalibracion('nacional');
    const attrs = generarAtributos({
      posicion: 'DEL',
      perfil,
      rng: crearRng('rango'),
      ratingObjetivo: 88,
    });
    for (const v of Object.values(attrs)) {
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(99);
    }
    expect(attrs.arquero).toBe(1);
  });
});
