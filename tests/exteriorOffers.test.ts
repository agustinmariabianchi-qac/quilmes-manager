// Tests de la Sesión 5 (PLAN-EXTERIOR §4): los clubes del exterior ofertan por
// las figuras de Quilmes. Reusa el patrón de construcción de save de las
// sesiones anteriores.

import { describe, expect, it } from 'vitest';
import type { Jugador, Partido, SaveGame, TacticaJugador } from '../src/domain/types';
import { cargarMundoInicial } from '../src/data/loader';
import { crearRng } from '../src/engine/rng';
import { generarFixture } from '../src/engine/tournamentEngine';
import { calcularMedia } from '../src/data/proceduralGen';
import { valorDesdeMedia } from '../src/engine/progressionEngine';
import { elegirOnce } from '../src/engine/matchEngine';
import { esEquipoExterior } from '../src/domain/categorias';
import {
  generarOfertasExterior,
  resolverOfertaExterior,
} from '../src/engine/exteriorEngine';

const TACTICA: TacticaJugador = { formacion: '4-4-2', sistema: 'equilibrado' };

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
    jornadaActual: 0, // apertura de la ventana de inicio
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

/** Fabrica un jugador de la media pedida y lo agrega al plantel de Quilmes. */
function agregarFiguraQuilmes(save: SaveGame, media: number, id: string): SaveGame {
  const jugador: Jugador = {
    id,
    nombre: `Figura ${media}`,
    posicion: 'DEL',
    edad: 27,
    dorsal: 99,
    nacionalidad: 'ARG',
    atributos: { ataque: media, defensa: media, pase: media, fisico: media, arquero: 1 },
    moral: 70,
    condicionFisica: 100,
    lesionado: { activa: false, semanasRestantes: 0 },
    contrato: { salarioSemanal: 1000, expiraTemporada: 2029 },
    valorMercado: valorDesdeMedia(media),
    statsTemporada: { partidos: 0, goles: 0, asistencias: 0, amarillas: 0, rojas: 0, vallasInvictas: 0 },
    esStatGenerado: true,
  };
  const quilmes = save.equipos['quilmes'];
  return {
    ...save,
    jugadores: { ...save.jugadores, [id]: jugador },
    equipos: {
      ...save.equipos,
      quilmes: { ...quilmes, jugadores: [...quilmes.jugadores, id] },
    },
  };
}

describe('generarOfertasExterior — elegibilidad por tier', () => {
  it('una figura de 85 recibe ofertas T2/T1 a lo largo de varias ventanas', () => {
    let save = crearSaveDePrueba('figura-85');
    const figuraId = 'quilmes-figura-85';
    save = agregarFiguraQuilmes(save, 85, figuraId);

    const tiersRecibidos = new Set<number>();
    let ofertasFigura = 0;
    for (let i = 0; i < 60; i++) {
      const rng = crearRng(`ventana:${i}`);
      const ofertas = generarOfertasExterior(save, rng);
      for (const m of ofertas) {
        if (m.oferta?.jugadorId === figuraId) {
          ofertasFigura++;
          tiersRecibidos.add(m.oferta.tierComprador);
        }
      }
    }

    expect(ofertasFigura).toBeGreaterThan(0);
    // Toda oferta por la figura de 85 debe ser de un club T2 o T1.
    for (const tier of tiersRecibidos) expect([1, 2]).toContain(tier);
    // Y a lo largo de las ventanas debe aparecer alguna T2/T1 (garantizado arriba).
    expect(tiersRecibidos.size).toBeGreaterThan(0);
  });

  it('un jugador de 65 NUNCA recibe oferta (y en particular ninguna T1)', () => {
    let save = crearSaveDePrueba('jugador-65');
    const flojoId = 'quilmes-flojo-65';
    save = agregarFiguraQuilmes(save, 65, flojoId);

    for (let i = 0; i < 200; i++) {
      const rng = crearRng(`ventana-flojo:${i}`);
      const ofertas = generarOfertasExterior(save, rng);
      const porFlojo = ofertas.filter((m) => m.oferta?.jugadorId === flojoId);
      expect(porFlojo.length).toBe(0);
      expect(ofertas.some((m) => m.oferta?.jugadorId === flojoId && m.oferta.tierComprador === 1)).toBe(false);
    }
  });

  it('solo genera ofertas en apertura de ventana', () => {
    let save = crearSaveDePrueba('sin-ventana');
    save = agregarFiguraQuilmes(save, 85, 'quilmes-figura-x');
    save = { ...save, jornadaActual: 10 }; // fuera de apertura
    for (let i = 0; i < 20; i++) {
      const rng = crearRng(`cerrada:${i}`);
      expect(generarOfertasExterior(save, rng)).toEqual([]);
    }
  });

  it('respeta el máximo de 2 ofertas simultáneas por ventana', () => {
    let save = crearSaveDePrueba('max-ofertas');
    // Muchas figuras elegibles: aún así, nunca más de 2 ofertas por ventana.
    for (let k = 0; k < 8; k++) save = agregarFiguraQuilmes(save, 85, `quilmes-fig-${k}`);
    for (let i = 0; i < 40; i++) {
      const rng = crearRng(`muchas:${i}`);
      expect(generarOfertasExterior(save, rng).length).toBeLessThanOrEqual(2);
    }
  });
});

describe('resolverOfertaExterior — aceptar/rechazar', () => {
  /** Genera una ventana hasta obtener una oferta concreta (seed determinista). */
  function primeraOferta(save: SaveGame) {
    for (let i = 0; i < 500; i++) {
      const ofertas = generarOfertasExterior(save, crearRng(`gen:${i}`));
      if (ofertas.length > 0) return ofertas[0];
    }
    throw new Error('No se generó ninguna oferta');
  }

  it('aceptar mueve plata y jugador al club exterior; queda fuera del plantel y del once', () => {
    let save = crearSaveDePrueba('aceptar');
    const figuraId = 'quilmes-figura-vendible';
    save = agregarFiguraQuilmes(save, 85, figuraId);

    // Forzar que la oferta sea por nuestra figura: buscamos una ventana que la incluya.
    let oferta = null as ReturnType<typeof primeraOferta> | null;
    for (let i = 0; i < 2000 && !oferta; i++) {
      const ofertas = generarOfertasExterior(save, crearRng(`aceptar-gen:${i}`));
      oferta = ofertas.find((m) => m.oferta?.jugadorId === figuraId) ?? null;
    }
    expect(oferta).not.toBeNull();
    const { clubOfertanteId, monto } = oferta!.oferta!;
    expect(esEquipoExterior(save.equipos[clubOfertanteId].categoriaActual)).toBe(true);

    // Insertar el mensaje en la bandeja y resolverlo aceptando.
    save = { ...save, bandejaEntrada: [...save.bandejaEntrada, oferta!] };
    const presupQuilmesAntes = save.equipos['quilmes'].presupuesto;
    const presupClubAntes = save.equipos[clubOfertanteId].presupuesto;

    const despues = resolverOfertaExterior(save, oferta!.id, true);

    expect(despues.equipos['quilmes'].jugadores).not.toContain(figuraId);
    expect(despues.equipos[clubOfertanteId].jugadores).toContain(figuraId);
    expect(despues.equipos['quilmes'].presupuesto).toBe(presupQuilmesAntes + monto);
    expect(despues.equipos[clubOfertanteId].presupuesto).toBe(presupClubAntes - monto);

    // El mensaje queda resuelto.
    expect(despues.bandejaEntrada.find((m) => m.id === oferta!.id)?.resuelto).toBe(true);

    // Fuera del once: elegirOnce sobre el plantel resultante no lo incluye.
    const plantel = despues.equipos['quilmes'].jugadores
      .map((jid) => despues.jugadores[jid])
      .filter((j): j is Jugador => Boolean(j));
    const once = elegirOnce(plantel, despues.tacticaJugador.formacion);
    expect(once.some((j) => j.id === figuraId)).toBe(false);
  });

  it('rechazar una oferta T1/T2 baja 5 puntos la moral del jugador', () => {
    let save = crearSaveDePrueba('rechazar-moral');
    const figuraId = 'quilmes-figura-moral';
    save = agregarFiguraQuilmes(save, 85, figuraId);

    let oferta = null as ReturnType<typeof primeraOferta> | null;
    for (let i = 0; i < 2000 && !oferta; i++) {
      const ofertas = generarOfertasExterior(save, crearRng(`moral-gen:${i}`));
      oferta = ofertas.find((m) => m.oferta?.jugadorId === figuraId) ?? null;
    }
    expect(oferta).not.toBeNull();
    expect([1, 2]).toContain(oferta!.oferta!.tierComprador); // figura 85 ⇒ T2/T1

    save = { ...save, bandejaEntrada: [...save.bandejaEntrada, oferta!] };
    const moralAntes = save.jugadores[figuraId].moral;
    const despues = resolverOfertaExterior(save, oferta!.id, false);

    expect(despues.jugadores[figuraId].moral).toBe(moralAntes - 5);
    expect(despues.equipos['quilmes'].jugadores).toContain(figuraId); // no se fue
    expect(despues.bandejaEntrada.find((m) => m.id === oferta!.id)?.resuelto).toBe(true);
  });

  it('es idempotente: no reprocesa un mensaje ya resuelto', () => {
    let save = crearSaveDePrueba('idempotente');
    const figuraId = 'quilmes-figura-idem';
    save = agregarFiguraQuilmes(save, 85, figuraId);
    let oferta = null as ReturnType<typeof primeraOferta> | null;
    for (let i = 0; i < 2000 && !oferta; i++) {
      const ofertas = generarOfertasExterior(save, crearRng(`idem-gen:${i}`));
      oferta = ofertas.find((m) => m.oferta?.jugadorId === figuraId) ?? null;
    }
    expect(oferta).not.toBeNull();
    save = { ...save, bandejaEntrada: [...save.bandejaEntrada, oferta!] };

    const unaVez = resolverOfertaExterior(save, oferta!.id, true);
    const presupTrasAceptar = unaVez.equipos['quilmes'].presupuesto;
    // Segundo intento sobre el mensaje ya resuelto: sin efecto.
    const dosVeces = resolverOfertaExterior(unaVez, oferta!.id, true);
    expect(dosVeces.equipos['quilmes'].presupuesto).toBe(presupTrasAceptar);
  });
});

describe('presupuestos del exterior — pueden pagar figuras de Primera', () => {
  it('un club de cada tier cubre una oferta de 3-5× sobre una figura top', () => {
    const save = crearSaveDePrueba('presupuestos');
    // Figura top de Primera in-game (~80-90): valorMercado y su ×5.
    const valorFiguraTop = valorDesdeMedia(90);
    const ofertaMaxT1 = valorFiguraTop * 5;
    const presupPorTier: Record<number, number> = {};
    for (const eq of Object.values(save.equipos)) {
      if (!esEquipoExterior(eq.categoriaActual) || !eq.tierExterior) continue;
      presupPorTier[eq.tierExterior] = Math.max(presupPorTier[eq.tierExterior] ?? 0, eq.presupuesto);
    }
    // Los T1 aguantan la oferta más cara (×5 sobre una figura de 90).
    expect(presupPorTier[1]).toBeGreaterThan(ofertaMaxT1);
    // Y cada tier aguanta su propio techo (×3 T2, ×2 T3, ×1.5 T4).
    expect(presupPorTier[2]).toBeGreaterThan(valorFiguraTop * 3);
    expect(presupPorTier[3]).toBeGreaterThan(valorFiguraTop * 2);
    expect(presupPorTier[4]).toBeGreaterThan(valorFiguraTop * 1.5);
  });
});
