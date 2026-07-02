// Tests de la Sesión 4 (PLAN-EXTERIOR §4): comprar del exterior con fricción
// realista. Reusa el helper de construcción de save de tests/exteriorGuard.test.ts.

import { describe, expect, it } from 'vitest';
import type { Partido, SaveGame, TacticaJugador } from '../src/domain/types';
import { esEquipoExterior } from '../src/domain/categorias';
import { cargarMundoInicial } from '../src/data/loader';
import { crearRng } from '../src/engine/rng';
import { generarFixture } from '../src/engine/tournamentEngine';
import {
  listarMercadoExterior,
  probabilidadAceptacion,
  intentarFichajeExterior,
} from '../src/engine/exteriorEngine';

const TACTICA: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

/** Construye un save inicial completo (sin depender de gameStore/localStorage). */
function crearSaveDePrueba(seed: string): SaveGame {
  const mundo = cargarMundoInicial();
  const partidos: Record<string, Partido> = {};
  for (const comp of Object.values(mundo.competiciones)) {
    const rngFixture = crearRng(`${seed}:fixture:${comp.id}`);
    for (const p of generarFixture(comp, rngFixture)) partidos[p.id] = p;
  }
  return {
    version: '0.1.0',
    seed,
    fechaCreacion: '2026-07-02T00:00:00.000Z',
    temporadaActual: 2026,
    jornadaActual: 0,
    equipos: mundo.equipos,
    jugadores: mundo.jugadores,
    competiciones: mundo.competiciones,
    partidos,
    clubJugador: 'quilmes',
    tacticaJugador: { ...TACTICA },
    flags: {},
    bandejaEntrada: [],
    palmares: [],
    cantera: {},
    campeonesHistoricos: [],
    historialPromedios: {},
  };
}

describe('listarMercadoExterior', () => {
  it('solo lista jugadores de equipos exterior y respeta filtros', () => {
    const save = crearSaveDePrueba('mercado-list');
    const lista = listarMercadoExterior(save);
    expect(lista.length).toBeGreaterThan(0);
    for (const { equipoActualId } of lista) {
      expect(esEquipoExterior(save.equipos[equipoActualId].categoriaActual)).toBe(true);
    }

    const soloArqueros = listarMercadoExterior(save, { posicion: 'ARQ' });
    expect(soloArqueros.length).toBeGreaterThan(0);
    expect(soloArqueros.every((d) => d.jugador.posicion === 'ARQ')).toBe(true);

    const soloEuropa = listarMercadoExterior(save, { region: 'europa' });
    expect(soloEuropa.length).toBeGreaterThan(0);
    expect(soloEuropa.every((d) => save.equipos[d.equipoActualId].region === 'europa')).toBe(true);
  });

  it('ordena por valor ascendente', () => {
    const save = crearSaveDePrueba('mercado-orden');
    const lista = listarMercadoExterior(save);
    for (let i = 1; i < lista.length; i++) {
      expect(lista[i].jugador.valorMercado).toBeGreaterThanOrEqual(lista[i - 1].jugador.valorMercado);
    }
  });
});

describe('probabilidadAceptacion — gating por reputación/categoría', () => {
  it('Quilmes en Nacional con reputación 50 NO puede fichar un 85 aunque tenga plata', () => {
    const save = crearSaveDePrueba('gating-nacional');
    const quilmes = { ...save.equipos['quilmes'], reputacion: 50 };
    // Buscamos (o fabricamos) un jugador de media alta para el test.
    const candidato = listarMercadoExterior(save)
      .map((d) => d.jugador)
      .find((j) => true);
    expect(candidato).toBeDefined();
    const jugador85 = { ...candidato!, atributos: { ataque: 85, defensa: 85, pase: 85, fisico: 85, arquero: 1 } };
    const prob = probabilidadAceptacion(jugador85, quilmes, save);
    expect(prob).toBe(0);
  });

  it('Quilmes en Primera con reputación 88 tiene probabilidad > 0.3 con un jugador de 84 de T3', () => {
    const save = crearSaveDePrueba('gating-primera');
    const quilmesPrimera = {
      ...save.equipos['quilmes'],
      categoriaActual: 'primera-division-2026',
      reputacion: 88,
    };
    // Un jugador T3 (libertadores) con media forzada a 84.
    const t3 = listarMercadoExterior(save).find(
      (d) => save.equipos[d.equipoActualId].tierExterior === 3,
    );
    expect(t3).toBeDefined();
    const jugador84 = {
      ...t3!.jugador,
      edad: 27,
      atributos: { ataque: 84, defensa: 84, pase: 84, fisico: 84, arquero: 1 },
    };
    const prob = probabilidadAceptacion(jugador84, quilmesPrimera, save);
    expect(prob).toBeGreaterThan(0.3);
  });
});

describe('intentarFichajeExterior', () => {
  it('el rechazo consume el intento de esa ventana para ese jugador', () => {
    let save = crearSaveDePrueba('rechazo');
    save = { ...save, equipos: { ...save.equipos, quilmes: { ...save.equipos['quilmes'], reputacion: 50 } } };
    const candidato = listarMercadoExterior(save).find(
      (d) => save.equipos[d.equipoActualId].tierExterior === 1,
    );
    expect(candidato).toBeDefined();

    const rng = crearRng('rechazo:rng');
    const resultado1 = intentarFichajeExterior(save, candidato!.jugador.id, rng);
    expect(resultado1.exito).toBe(false);

    const flagKey = Object.keys(resultado1.save.flags).find((k) =>
      k.startsWith(`rechazoFichaje:${candidato!.jugador.id}:`),
    );
    expect(flagKey).toBeDefined();
    expect(resultado1.save.flags[flagKey!]).toBe(true);

    // Reintentar en la misma ventana: el intento queda bloqueado por el flag.
    const resultado2 = intentarFichajeExterior(resultado1.save, candidato!.jugador.id, rng);
    expect(resultado2.exito).toBe(false);
    expect(resultado2.motivo).toMatch(/ya rechazó/i);
  });

  it('la transferencia efectiva mueve plata y jugador al aceptar', () => {
    let save = crearSaveDePrueba('exito');
    // Quilmes campeón de facto: Primera + alta reputación + presupuesto grande,
    // para garantizar una probabilidad de aceptación alta y determinista con rng.chance(1).
    save = {
      ...save,
      equipos: {
        ...save.equipos,
        quilmes: {
          ...save.equipos['quilmes'],
          categoriaActual: 'primera-division-2026',
          reputacion: 95,
          presupuesto: 500_000_000,
        },
      },
    };
    const candidato = listarMercadoExterior(save).find(
      (d) => save.equipos[d.equipoActualId].tierExterior === 4,
    );
    expect(candidato).toBeDefined();
    const jugadorId = candidato!.jugador.id;
    const equipoVendedorId = candidato!.equipoActualId;
    const presupuestoQuilmesAntes = save.equipos['quilmes'].presupuesto;
    const presupuestoVendedorAntes = save.equipos[equipoVendedorId].presupuesto;

    // rng.chance siempre true (rng "generoso").
    const rngSiempreAcepta = { next: () => 0, int: () => 0, chance: () => true, pick: <T,>(items: T[]) => items[0] };
    const resultado = intentarFichajeExterior(save, jugadorId, rngSiempreAcepta);

    expect(resultado.exito).toBe(true);
    expect(resultado.save.equipos['quilmes'].jugadores).toContain(jugadorId);
    expect(resultado.save.equipos[equipoVendedorId].jugadores).not.toContain(jugadorId);
    expect(resultado.save.equipos['quilmes'].presupuesto).toBe(
      presupuestoQuilmesAntes - candidato!.jugador.valorMercado,
    );
    expect(resultado.save.equipos[equipoVendedorId].presupuesto).toBe(
      presupuestoVendedorAntes + candidato!.jugador.valorMercado,
    );
    expect(resultado.save.bandejaEntrada.length).toBe(1);
  });

  it('no permite fichar fuera de ventana de mercado', () => {
    let save = crearSaveDePrueba('fuera-ventana');
    save = { ...save, jornadaActual: 10 };
    const candidato = listarMercadoExterior(save)[0];
    const rng = crearRng('fuera-ventana:rng');
    const resultado = intentarFichajeExterior(save, candidato.jugador.id, rng);
    expect(resultado.exito).toBe(false);
    expect(resultado.motivo).toMatch(/cerrado/i);
  });
});
