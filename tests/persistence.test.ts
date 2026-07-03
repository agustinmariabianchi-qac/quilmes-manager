// Tests de la capa de persistencia: ranuras, migración de la clave vieja,
// export/import y manejo de storage lleno o ausente (Sesión 1 del plan de beta).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { SaveGame } from '../src/domain/types';
import {
  NUM_RANURAS,
  guardarEnRanura,
  cargarDeRanura,
  borrarRanura,
  listarRanuras,
  getRanuraActiva,
  setRanuraActiva,
  migrarClaveLegacy,
  importarSaveDesdeJson,
} from '../src/state/persistence';

/** localStorage en memoria para correr los tests fuera del navegador. */
function crearStorageEnMemoria(): Storage {
  const datos = new Map<string, string>();
  return {
    get length() {
      return datos.size;
    },
    clear: () => datos.clear(),
    getItem: (k: string) => (datos.has(k) ? datos.get(k)! : null),
    key: (i: number) => [...datos.keys()][i] ?? null,
    removeItem: (k: string) => void datos.delete(k),
    setItem: (k: string, v: string) => void datos.set(k, String(v)),
  };
}

/** Save mínimo pero válido: pasa la validación de import y migrarSave. */
function saveMinimo(overrides: Partial<SaveGame> = {}): SaveGame {
  return {
    version: '0.1.0',
    seed: 'test-seed',
    fechaCreacion: '2026-01-01T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 5,
    equipos: {
      quilmes: {
        id: 'quilmes',
        nombre: 'Quilmes Atlético Club',
        nombreCorto: 'Quilmes',
        jugadores: [],
      } as unknown as SaveGame['equipos'][string],
    },
    jugadores: {},
    competiciones: {},
    partidos: {
      p1: {
        id: 'p1',
        competicionId: 'primera-nacional',
        fecha: 1,
        localId: 'quilmes',
        visitanteId: 'rival',
        jugado: true,
        golesLocal: 1,
        golesVisitante: 0,
        eventos: [],
      },
    },
    clubJugador: 'quilmes',
    tacticaJugador: { formacion: '4-4-2', sistema: 'equilibrado' },
    flags: {},
    bandejaEntrada: [],
    cantera: {},
    palmares: [],
    campeonesHistoricos: [],
    historialPromedios: {},
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', crearStorageEnMemoria());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ranuras: guardar y cargar', () => {
  it('roundtrip por ranura: guarda, sella guardadoEn y recarga la misma partida', () => {
    const save = saveMinimo();
    const res = guardarEnRanura(2, save);
    expect(res.ok).toBe(true);

    const cargado = cargarDeRanura(2);
    expect(cargado).not.toBeNull();
    expect(cargado!.seed).toBe('test-seed');
    expect(cargado!.jornadaActual).toBe(5);
    expect(cargado!.guardadoEn).toBeTruthy();
    // las otras ranuras siguen vacías
    expect(cargarDeRanura(1)).toBeNull();
    expect(cargarDeRanura(3)).toBeNull();
  });

  it('rechaza ranuras fuera de rango sin tocar el storage', () => {
    expect(guardarEnRanura(0, saveMinimo()).ok).toBe(false);
    expect(guardarEnRanura(NUM_RANURAS + 1, saveMinimo()).ok).toBe(false);
    expect(cargarDeRanura(0)).toBeNull();
    expect(listarRanuras().every((r) => r === null)).toBe(true);
  });

  it('borrarRanura vacía la ranura y deja las demás intactas', () => {
    guardarEnRanura(1, saveMinimo());
    guardarEnRanura(2, saveMinimo({ jornadaActual: 9 }));
    borrarRanura(1);
    expect(cargarDeRanura(1)).toBeNull();
    expect(cargarDeRanura(2)?.jornadaActual).toBe(9);
  });

  it('listarRanuras devuelve metadata de las ocupadas y null en las vacías', () => {
    guardarEnRanura(2, saveMinimo({ temporadaActual: 2028, jornadaActual: 12 }));
    const resumen = listarRanuras();
    expect(resumen).toHaveLength(NUM_RANURAS);
    expect(resumen[0]).toBeNull();
    expect(resumen[2]).toBeNull();
    expect(resumen[1]).toMatchObject({
      ranura: 2,
      clubNombre: 'Quilmes Atlético Club',
      temporada: 2028,
      jornada: 12,
    });
    expect(resumen[1]!.guardadoEn).toBeTruthy();
  });
});

describe('ranura activa', () => {
  it('por defecto es la 1 y persiste el cambio', () => {
    expect(getRanuraActiva()).toBe(1);
    setRanuraActiva(3);
    expect(getRanuraActiva()).toBe(3);
  });

  it('ignora valores inválidos', () => {
    setRanuraActiva(3);
    setRanuraActiva(0);
    setRanuraActiva(99);
    expect(getRanuraActiva()).toBe(3);
    localStorage.setItem('quilmes-ranura-activa', 'basura');
    expect(getRanuraActiva()).toBe(1);
  });
});

describe('migración de la clave vieja (save único)', () => {
  it('mueve el save viejo a la ranura 1, la activa y borra la clave vieja', () => {
    localStorage.setItem('quilmes-save', JSON.stringify(saveMinimo({ jornadaActual: 7 })));
    migrarClaveLegacy();
    expect(localStorage.getItem('quilmes-save')).toBeNull();
    expect(getRanuraActiva()).toBe(1);
    expect(cargarDeRanura(1)?.jornadaActual).toBe(7);
  });

  it('si la ranura 1 está ocupada usa la primera libre', () => {
    guardarEnRanura(1, saveMinimo({ jornadaActual: 1 }));
    localStorage.setItem('quilmes-save', JSON.stringify(saveMinimo({ jornadaActual: 7 })));
    migrarClaveLegacy();
    expect(cargarDeRanura(1)?.jornadaActual).toBe(1); // no pisó la existente
    expect(cargarDeRanura(2)?.jornadaActual).toBe(7);
    expect(getRanuraActiva()).toBe(2);
    expect(localStorage.getItem('quilmes-save')).toBeNull();
  });

  it('con todas las ranuras llenas conserva la clave vieja como respaldo', () => {
    for (let r = 1; r <= NUM_RANURAS; r++) guardarEnRanura(r, saveMinimo({ jornadaActual: r }));
    localStorage.setItem('quilmes-save', JSON.stringify(saveMinimo({ jornadaActual: 7 })));
    migrarClaveLegacy();
    expect(localStorage.getItem('quilmes-save')).not.toBeNull();
    for (let r = 1; r <= NUM_RANURAS; r++) expect(cargarDeRanura(r)?.jornadaActual).toBe(r);
  });

  it('sin clave vieja no hace nada', () => {
    migrarClaveLegacy();
    expect(listarRanuras().every((r) => r === null)).toBe(true);
    expect(getRanuraActiva()).toBe(1);
  });
});

describe('importar partida desde .json', () => {
  it('acepta un export válido y le aplica las migraciones', () => {
    // save "viejo": sin cantera ni campeonesHistoricos (migrarSave los completa)
    const viejo = saveMinimo() as Partial<SaveGame>;
    delete viejo.cantera;
    delete viejo.campeonesHistoricos;
    delete viejo.historialPromedios;

    const save = importarSaveDesdeJson(JSON.stringify(viejo));
    expect(save.seed).toBe('test-seed');
    expect(save.cantera).toEqual({});
    expect(save.campeonesHistoricos).toEqual([]);
    expect(save.historialPromedios).toEqual({});
  });

  it('corrige al importar los contratos ya vencidos (regla de migrarSave)', () => {
    const conJugador = saveMinimo({
      jugadores: {
        j1: {
          id: 'j1',
          nombre: 'Test',
          posicion: 'DEL',
          contrato: { salarioSemanal: 100, expiraTemporada: 2025 },
        } as unknown as SaveGame['jugadores'][string],
      },
    });
    const save = importarSaveDesdeJson(JSON.stringify(conJugador));
    expect(save.jugadores.j1.contrato.expiraTemporada).toBe(2028);
  });

  it('rechaza contenido que no es JSON', () => {
    expect(() => importarSaveDesdeJson('esto no es json')).toThrow(/JSON válido/);
  });

  it('rechaza JSON que no es una partida (faltan campos)', () => {
    expect(() => importarSaveDesdeJson('{"hola": 1}')).toThrow(/Quilmes Manager/);
    expect(() => importarSaveDesdeJson('[1,2,3]')).toThrow(/Quilmes Manager/);
    const sinPartidos = saveMinimo() as Partial<SaveGame>;
    delete sinPartidos.partidos;
    expect(() => importarSaveDesdeJson(JSON.stringify(sinPartidos))).toThrow(/partidos/);
  });

  it('rechaza una partida sin partidos generados', () => {
    expect(() => importarSaveDesdeJson(JSON.stringify(saveMinimo({ partidos: {} })))).toThrow(
      /vacía/,
    );
  });
});

describe('storage lleno o ausente', () => {
  it('devuelve el motivo cuando el storage tira QuotaExceededError', () => {
    const storage = crearStorageEnMemoria();
    storage.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    vi.stubGlobal('localStorage', storage);

    const res = guardarEnRanura(1, saveMinimo());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.motivo).toMatch(/lleno/);
  });

  it('sin localStorage no explota: guardar avisa y cargar devuelve null', () => {
    vi.stubGlobal('localStorage', undefined);
    const res = guardarEnRanura(1, saveMinimo());
    expect(res.ok).toBe(false);
    expect(cargarDeRanura(1)).toBeNull();
    expect(getRanuraActiva()).toBe(1);
    expect(listarRanuras().every((r) => r === null)).toBe(true);
  });
});
