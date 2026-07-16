// Persistencia del save en localStorage — 3 ranuras de partida + ranura activa.
// Separado de gameStore para poder testearlo sin navegador (los tests inyectan
// un localStorage en memoria vía globalThis).

import type { SaveGame, TacticaJugador } from '../domain/types';
import { repararPlantelesVacios } from '../engine/seasonEngine';
import { crearRng } from '../engine/rng';
import { cargarMundoInicial } from '../data/loader';

export const NUM_RANURAS = 3;

/** Clave del save único anterior al sistema de ranuras. */
const LS_LEGACY_KEY = 'quilmes-save';
const LS_RANURA_ACTIVA = 'quilmes-ranura-activa';

export const TACTICA_DEFAULT: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

/** Resumen de una ranura para el menú de carga. */
export interface ResumenRanura {
  ranura: number;
  clubNombre: string;
  temporada: number;
  jornada: number;
  /** ISO date del último guardado (null en saves migrados que nunca re-guardaron). */
  guardadoEn: string | null;
}

export type ResultadoGuardado = { ok: true } | { ok: false; motivo: string };

function claveRanura(ranura: number): string {
  return `quilmes-save-${ranura}`;
}

/**
 * localStorage puede no existir (tests en node) o tirar al accederlo
 * (navegadores con almacenamiento deshabilitado); en esos casos operamos
 * como si no hubiera nada guardado.
 */
function getStorage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

function esRanuraValida(ranura: number): boolean {
  return Number.isInteger(ranura) && ranura >= 1 && ranura <= NUM_RANURAS;
}

/**
 * Migra saves viejos a las reglas/estructuras actuales (la competición se hornea
 * dentro del save al crear la partida, así que un cambio en la data no llega a las
 * partidas ya empezadas; lo arreglamos al cargar). Muta el save recibido.
 */
export function migrarSave(save: SaveGame): SaveGame {
  if (!save.tacticaJugador) save.tacticaJugador = { ...TACTICA_DEFAULT };
  if (!save.cantera) save.cantera = {};
  if (!save.campeonesHistoricos) save.campeonesHistoricos = [];
  if (!save.historialPromedios) save.historialPromedios = {};
  if (!save.flags) save.flags = {};
  if (!save.bandejaEntrada) save.bandejaEntrada = [];
  if (!save.palmares) save.palmares = [];

  // La MLS (con Messi) se agregó en v0.1.5 y los equipos del mundo se hornean al
  // crear la partida: los saves anteriores no la traen, así que se inyecta acá.
  // Los jugadores llegan envejecidos según las temporadas ya transcurridas; el
  // fix de contratos de abajo levanta los que hubieran quedado vencidos.
  const tieneMls = Object.values(save.equipos).some((e) => e.liga === 'mls');
  if (!tieneMls) {
    const mundo = cargarMundoInicial();
    const aniosTranscurridos = Math.max(0, save.temporadaActual - 2026);
    for (const eq of Object.values(mundo.equipos)) {
      if (eq.liga !== 'mls' || save.equipos[eq.id]) continue;
      save.equipos[eq.id] = eq;
      for (const jId of eq.jugadores) {
        const j = mundo.jugadores[jId];
        if (!j || save.jugadores[jId]) continue;
        save.jugadores[jId] = { ...j, edad: j.edad + aniosTranscurridos };
      }
    }
  }

  // Corregir contratos que vencen en la temporada actual o anterior
  // (bug de datos: el converter usó 2025 como año base; la mayoría vencían en 2026).
  for (const jId of Object.keys(save.jugadores)) {
    const j = save.jugadores[jId];
    if (j && j.contrato.expiraTemporada <= save.temporadaActual) {
      save.jugadores[jId] = {
        ...j,
        contrato: { ...j.contrato, expiraTemporada: save.temporadaActual + 2 },
      };
    }
  }

  // Alerta de contratos a vencer si no se envió ya este año
  const alertaId = `contratos-vencen-${save.temporadaActual}`;
  const yaEnviada = save.bandejaEntrada.some((m) => m.id === alertaId);
  if (!yaEnviada) {
    const club = save.equipos[save.clubJugador];
    if (club) {
      const porVencer = club.jugadores.filter((id) => {
        const j = save.jugadores[id];
        return j && j.contrato.expiraTemporada <= save.temporadaActual + 1;
      });
      if (porVencer.length > 0) {
        const nombres = porVencer
          .map((id) => save.jugadores[id]?.nombre)
          .filter(Boolean)
          .join(', ');
        save.bandejaEntrada = [
          ...save.bandejaEntrada,
          {
            id: alertaId,
            temporada: save.temporadaActual,
            jornada: save.jornadaActual,
            remitente: 'Secretaría Técnica',
            titulo: `${porVencer.length} contrato${porVencer.length > 1 ? 's' : ''} vencen pronto`,
            cuerpo: `Los siguientes jugadores tienen contratos que finalizan en ${save.temporadaActual} o ${save.temporadaActual + 1}: ${nombres}. Podés renovarlos desde la pantalla PLANTEL antes de que el plazo venza.`,
            leido: false,
            resuelto: true,
            opciones: [],
          },
        ];
      }
    }
  }
  for (const comp of Object.values(save.competiciones)) {
    if (!comp.zonaEquipos || comp.zonaEquipos.length < 2) continue;
    // Descenso simétrico por zona: convertir la vieja regla de tabla combinada
    // (sin porZona) en una competición de zonas a "2 últimos de cada zona".
    for (const regla of comp.reglas.descensos) {
      if ((regla.tipo === 'tabla-anual' || regla.tipo === 'directo') && !regla.porZona) {
        regla.cantidad = 2;
        regla.porZona = true;
        regla.descripcion = 'Los 2 últimos de cada zona descienden a la Primera B / Federal A';
      }
    }
    // Gran Final: convertir la vieja regla "directo × 2" de zonas a "final-zonas × 1".
    for (const regla of comp.reglas.ascensos) {
      if (regla.tipo === 'directo' && regla.cantidad === 2) {
        (regla as { tipo: string }).tipo = 'final-zonas';
        regla.cantidad = 1;
        regla.descripcion = 'Los primeros de Zona A y Zona B juegan una Gran Final; el ganador asciende directo';
      }
    }
  }

  // Reparar equipos "fantasma": miembros de una competición sin plantel jugable
  // (bug de saves viejos que promovían equipos del pool sin generarles jugadores).
  // Sin esto, el partido contra ellos se resolvía por forfait automático (0-3) en
  // vez de jugarse. Determinista por la seed del save.
  const rngReparo = crearRng(`${save.seed}:reparo-planteles:${save.temporadaActual}`);
  repararPlantelesVacios(
    save.equipos, save.jugadores, save.competiciones, save.temporadaActual, rngReparo,
  );

  // Reparar partidos que perdieron el subTorneo al simularse (simularPartido
  // armaba el Partido desde cero): sin el tag, las tablas del Apertura/Clausura
  // y del grupo de copa contaban 0 partidos jugados. Se re-deriva por la fecha.
  for (const comp of Object.values(save.competiciones)) {
    if (comp.formato !== 'apertura-clausura') continue;
    const deLiga = Object.values(save.partidos).filter(
      (p) => p.competicionId === comp.id && p.fecha < 999,
    );
    const maxFecha = Math.max(...deLiga.map((p) => p.fecha), 0);
    const mitad = Math.ceil(maxFecha / 2); // 34 fechas → Apertura 1-17, Clausura 18-34
    for (const p of deLiga) {
      if (!p.subTorneo) {
        save.partidos[p.id] = { ...p, subTorneo: p.fecha <= mitad ? 'apertura' : 'clausura' };
      }
    }
  }
  const FASE_COPA_POR_FECHA: Record<number, string> = {
    3007: 'copa-octavos', 3008: 'copa-cuartos', 3009: 'copa-semifinal',
    3010: 'copa-final', 3011: 'copa-inter-semifinal', 3012: 'copa-inter-final',
  };
  for (const p of Object.values(save.partidos)) {
    if (!p.subTorneo && p.fecha >= 3001 && p.competicionId.startsWith('copa-')) {
      save.partidos[p.id] = {
        ...p,
        subTorneo: p.fecha <= 3006 ? 'copa-grupo' : FASE_COPA_POR_FECHA[p.fecha] ?? 'copa-grupo',
      };
    }
  }

  return save;
}

export function getRanuraActiva(): number {
  const ls = getStorage();
  if (!ls) return 1;
  const valor = Number(ls.getItem(LS_RANURA_ACTIVA));
  return esRanuraValida(valor) ? valor : 1;
}

export function setRanuraActiva(ranura: number): void {
  if (!esRanuraValida(ranura)) return;
  try {
    getStorage()?.setItem(LS_RANURA_ACTIVA, String(ranura));
  } catch {
    // sin storage no hay ranura activa que persistir
  }
}

/**
 * Guarda el save en la ranura, sellando `guardadoEn`. Si el almacenamiento está
 * lleno (QuotaExceededError) o deshabilitado, devuelve el motivo para que la UI
 * avise en lugar de fallar en silencio.
 */
export function guardarEnRanura(ranura: number, save: SaveGame): ResultadoGuardado {
  if (!esRanuraValida(ranura)) return { ok: false, motivo: `Ranura inválida: ${ranura}` };
  const ls = getStorage();
  if (!ls) {
    return {
      ok: false,
      motivo: 'El navegador tiene el almacenamiento deshabilitado; la partida no se puede guardar.',
    };
  }
  try {
    const conFecha: SaveGame = { ...save, guardadoEn: new Date().toISOString() };
    ls.setItem(claveRanura(ranura), JSON.stringify(conFecha));
    return { ok: true };
  } catch {
    return {
      ok: false,
      motivo:
        'No se pudo guardar la partida: el almacenamiento del navegador está lleno. ' +
        'Exportá tu partida a un archivo para no perder el progreso.',
    };
  }
}

export function cargarDeRanura(ranura: number): SaveGame | null {
  if (!esRanuraValida(ranura)) return null;
  const ls = getStorage();
  if (!ls) return null;
  try {
    const raw = ls.getItem(claveRanura(ranura));
    if (!raw) return null;
    const save = JSON.parse(raw) as SaveGame;
    if (Object.keys(save.partidos).length === 0) return null;
    return migrarSave(save);
  } catch {
    return null;
  }
}

export function borrarRanura(ranura: number): void {
  if (!esRanuraValida(ranura)) return;
  try {
    getStorage()?.removeItem(claveRanura(ranura));
  } catch {
    // sin storage no hay nada que borrar
  }
}

/** Resumen de las 3 ranuras (null en las vacías o ilegibles) para el menú. */
export function listarRanuras(): (ResumenRanura | null)[] {
  const resumen: (ResumenRanura | null)[] = [];
  const ls = getStorage();
  for (let r = 1; r <= NUM_RANURAS; r++) {
    try {
      const raw = ls?.getItem(claveRanura(r));
      if (!raw) {
        resumen.push(null);
        continue;
      }
      const save = JSON.parse(raw) as SaveGame;
      resumen.push({
        ranura: r,
        clubNombre:
          save.equipos[save.clubJugador]?.nombre ?? save.clubJugador ?? 'Quilmes',
        temporada: save.temporadaActual,
        jornada: save.jornadaActual,
        guardadoEn: save.guardadoEn ?? null,
      });
    } catch {
      resumen.push(null);
    }
  }
  return resumen;
}

/**
 * Si existe el save único del sistema viejo, lo mueve a la primera ranura libre
 * (normalmente la 1), la marca como activa y borra la clave vieja. Si no hay
 * ranura libre no toca nada: la clave vieja queda como respaldo.
 */
export function migrarClaveLegacy(): void {
  const ls = getStorage();
  if (!ls) return;
  try {
    const raw = ls.getItem(LS_LEGACY_KEY);
    if (!raw) return;
    let destino: number | null = null;
    for (let r = 1; r <= NUM_RANURAS; r++) {
      if (!ls.getItem(claveRanura(r))) {
        destino = r;
        break;
      }
    }
    if (destino === null) return;
    ls.setItem(claveRanura(destino), raw);
    ls.removeItem(LS_LEGACY_KEY);
    setRanuraActiva(destino);
  } catch {
    // si el storage falla a mitad de la migración, la clave vieja queda intacta
  }
}

// ── Exportar / importar partidas como archivo .json ───────────────────────────

const CAMPOS_REQUERIDOS: { campo: keyof SaveGame; tipo: 'string' | 'number' | 'object' }[] = [
  { campo: 'seed', tipo: 'string' },
  { campo: 'clubJugador', tipo: 'string' },
  { campo: 'temporadaActual', tipo: 'number' },
  { campo: 'jornadaActual', tipo: 'number' },
  { campo: 'equipos', tipo: 'object' },
  { campo: 'jugadores', tipo: 'object' },
  { campo: 'competiciones', tipo: 'object' },
  { campo: 'partidos', tipo: 'object' },
];

/**
 * Parsea y valida el contenido de un archivo de partida exportado.
 * Tira Error con mensaje apto para mostrar al usuario si el archivo no sirve.
 */
export function importarSaveDesdeJson(json: string): SaveGame {
  let datos: unknown;
  try {
    datos = JSON.parse(json);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
    throw new Error('El archivo no parece una partida de Quilmes Manager.');
  }
  const save = datos as Record<string, unknown>;
  for (const { campo, tipo } of CAMPOS_REQUERIDOS) {
    const valor = save[campo];
    const tipoOk =
      tipo === 'object'
        ? typeof valor === 'object' && valor !== null && !Array.isArray(valor)
        : typeof valor === tipo;
    if (!tipoOk) {
      throw new Error(
        `El archivo no parece una partida de Quilmes Manager (falta o es inválido el campo "${campo}").`,
      );
    }
  }
  if (Object.keys(save.partidos as object).length === 0) {
    throw new Error('La partida del archivo está vacía (no tiene partidos).');
  }
  return migrarSave(save as unknown as SaveGame);
}

/** Descarga el save como archivo .json (solo tiene sentido en el navegador). */
export function exportarSaveComoArchivo(save: SaveGame): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([JSON.stringify(save)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `quilmes-manager-t${save.temporadaActual}-j${save.jornadaActual}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
