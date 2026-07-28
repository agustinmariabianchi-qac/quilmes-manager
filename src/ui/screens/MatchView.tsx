// Pantalla MatchView — GDD §10 §5.2.
// Dos modos:
//  - EN VIVO: partido de Quilmes por tramos (sesión activa). Pausas en 45/60/75
//    para hacer cambios; "CONTINUAR" o "SALTAR AL FINAL".
//  - REPLAY: ver un partido ya jugado (desde el fixture / "VER PARTIDO").

import { useState, useEffect, useRef } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { FORMACIONES, asignarLineas, factorFueraDePosicion, staminaEnPartido } from '../../engine/matchEngine';
import { calcularMedia } from '../../data/proceduralGen';
import type {
  EventoPartido,
  Jugador,
  NombreFormacion,
  Partido,
  SesionPartido,
} from '../../domain/types';

const DELAY_MS = 1400; // ms entre eventos (replay)
const DELAY_EN_VIVO_MS = 900; // ms entre eventos (partido en vivo)

/** Minuto jugado al abrirse cada ventana de cambios (final del tramo recién jugado). */
const MINUTO_VENTANA = [0, 45, 60, 75, 90];

/** Orden de líneas para listar el once en cancha: arquero, defensa, medio, ataque. */
const ORDEN_POS: Record<string, number> = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };

/**
 * Energía efectiva 0-100 de un titular en cancha a esta altura del partido.
 * `entrada` es el minuto en el que pisó la cancha (0 si arrancó de titular):
 * la fatiga corre desde ahí, igual que en el motor.
 */
function energiaEnCancha(j: Jugador, minuto: number, entrada = 0): number {
  return Math.round(j.condicionFisica * staminaEnPartido(j, Math.max(0, minuto - entrada)));
}

/** Clase de color según el nivel de energía (verde → amarillo → rojo). */
function claseEnergia(energia: number): string {
  if (energia < 55) return 'cond-baja';
  if (energia < 75) return 'cond-media';
  return 'cond-alta';
}

/**
 * Etiqueta legible de una fecha de partido: las fechas especiales (Gran Final
 * 999, Reducido 1001+, playoffs LPF 1001+/2001+, copa internacional 3001+) no
 * son "jornadas" de liga y se nombran por su torneo.
 */
function etiquetaJornada(fecha: number, competicionId: string): string {
  if (fecha >= 3001 && competicionId.startsWith('copa-')) {
    if (fecha <= 3006) return `COPA — FECHA ${fecha - 3000} DEL GRUPO`;
    const FASE: Record<number, string> = {
      3007: 'COPA — OCTAVOS DE FINAL',
      3008: 'COPA — CUARTOS DE FINAL',
      3009: 'COPA — SEMIFINAL',
      3010: 'COPA — FINAL',
      3011: 'INTERCONTINENTAL — SEMIFINAL',
      3012: 'FINAL INTERCONTINENTAL',
    };
    return FASE[fecha] ?? 'COPA INTERNACIONAL';
  }
  if (fecha === 999) return 'GRAN FINAL';
  if (fecha >= 1001) return `FASE FINAL — RONDA ${fecha % 1000}`;
  return `JORNADA ${fecha}`;
}

const ICONOS: Record<EventoPartido['tipo'], string> = {
  gol: '⚽',
  ocasion: '💨',
  amarilla: '🟡',
  roja: '🔴',
  lesion: '🤕',
  cambio: '🔄',
};

const TRAMO_LABEL = ['', 'ENTRETIEMPO (45′)', 'MINUTO 60′', 'MINUTO 75′', 'FINAL'];

function ListaEventos({
  eventos,
  clubJugador,
  listRef,
  cola,
}: {
  eventos: EventoPartido[];
  clubJugador: string;
  listRef?: React.RefObject<HTMLDivElement | null>;
  cola?: string;
}) {
  return (
    <div className="match-eventos" ref={listRef}>
      {eventos.length === 0 && (
        <p className="evento-item" style={{ opacity: 0.5 }}>Sin eventos todavía.</p>
      )}
      {eventos.map((ev, i) => (
        <div
          key={i}
          className={`evento-item evento-${ev.tipo} ${ev.equipoId === clubJugador ? 'ev-quilmes' : ''}`}
        >
          <span className="ev-min">{ev.minuto}&apos;</span>
          <span className="ev-icono">{ICONOS[ev.tipo]}</span>
          <span className="ev-relato">{ev.relato}</span>
        </div>
      ))}
      {cola && (
        <div className="evento-item" style={{ opacity: 0.4 }}>
          <span className="ev-min">…</span>
          <span className="ev-relato">{cola}</span>
        </div>
      )}
    </div>
  );
}

// ── Modo EN VIVO ───────────────────────────────────────────────────────────────

function PartidoEnVivo({ sesion }: { sesion: SesionPartido }) {
  const save = useGameStore((s) => s.save)!;
  const continuarPartido = useGameStore((s) => s.continuarPartido);
  const saltarAlFinal = useGameStore((s) => s.saltarAlFinal);
  const hacerCambios = useGameStore((s) => s.hacerCambios);
  const setSistemaPartido = useGameStore((s) => s.setSistemaPartido);
  const setFormacionPartido = useGameStore((s) => s.setFormacionPartido);
  const cerrarSesionPartido = useGameStore((s) => s.cerrarSesionPartido);
  const irA = useUiStore((s) => s.irA);

  const [salidas, setSalidas] = useState<string[]>([]);
  const [entradas, setEntradas] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  // ── Animación de eventos ─────────────────────────────────────────────────────
  const [displayCount, setDisplayCount] = useState(0);
  const [animando, setAnimando] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Ref para evitar stale closures dentro del setInterval.
  const displayCountRef = useRef(0);

  // Reset completo cuando empieza un partido nuevo.
  useEffect(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    displayCountRef.current = 0;
    setDisplayCount(0);
    setAnimando(false);
  }, [sesion.partidoId]);

  // Cuando llegan eventos nuevos (tramo jugado), revelarlos uno a uno.
  useEffect(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);

    const sorted = [...sesion.eventos].sort((a, b) => a.minuto - b.minuto);
    const total = sorted.length;

    // SALTAR AL FINAL fue pulsado → mostrar todo de golpe.
    if (sesion.tramo >= 4) {
      displayCountRef.current = total;
      setDisplayCount(total);
      setAnimando(false);
      return;
    }

    if (displayCountRef.current >= total) {
      setAnimando(false);
      return;
    }

    setAnimando(true);
    intervalRef.current = setInterval(() => {
      displayCountRef.current++;
      setDisplayCount(displayCountRef.current);
      if (displayCountRef.current >= total) {
        if (intervalRef.current) clearInterval(intervalRef.current);
        intervalRef.current = null;
        setAnimando(false);
      }
    }, DELAY_EN_VIVO_MS);

    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [sesion.tramo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Al cambiar de tramo, limpiar la selección de cambios.
  useEffect(() => {
    setSalidas([]);
    setEntradas([]);
  }, [sesion.tramo]);

  // Scroll automático al último evento visible.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [displayCount]);

  // Saltar la animación del tramo actual (sin avanzar al siguiente tramo).
  const saltarAnimacion = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    const sorted = [...sesion.eventos].sort((a, b) => a.minuto - b.minuto);
    displayCountRef.current = sorted.length;
    setDisplayCount(sorted.length);
    setAnimando(false);
  };

  // ── Datos del partido ────────────────────────────────────────────────────────
  const quilmesId = save.clubJugador;
  const rival = save.equipos[sesion.rivalId];
  const quilmesNombre = save.equipos[quilmesId]?.nombreCorto ?? 'Quilmes';
  const rivalNombre = rival?.nombreCorto ?? rival?.nombre ?? sesion.rivalId;

  const izqNombre = sesion.quilmesEsLocal ? quilmesNombre : rivalNombre;
  const derNombre = sesion.quilmesEsLocal ? rivalNombre : quilmesNombre;

  const sortedEventos = [...sesion.eventos].sort((a, b) => a.minuto - b.minuto);
  const eventosAMostrar = sortedEventos.slice(0, displayCount);

  // Goles según los eventos visibles (no el total de la sesión, que puede estar adelantado).
  const izqGoles = eventosAMostrar.filter(
    (e) => e.tipo === 'gol' && e.equipoId === (sesion.quilmesEsLocal ? quilmesId : sesion.rivalId),
  ).length;
  const derGoles = eventosAMostrar.filter(
    (e) => e.tipo === 'gol' && e.equipoId === (sesion.quilmesEsLocal ? sesion.rivalId : quilmesId),
  ).length;

  const terminado = sesion.tramo >= 4;
  const mostrarCambios = !animando && !terminado;

  const jug = (id: string): Jugador | undefined => save.jugadores[id];
  const titulares = sesion.titularesIds.map(jug).filter((j): j is Jugador => Boolean(j));
  const sustituidos = new Set(sesion.sustituidos ?? []);
  // El banco se divide: frescos (pueden entrar) y ya sustituidos (no pueden volver).
  const bancaDisponible = sesion.bancaIds
    .filter((id) => !sustituidos.has(id))
    .map(jug)
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) => ORDEN_POS[a.posicion] - ORDEN_POS[b.posicion]);
  const bancaSustituida = sesion.bancaIds
    .filter((id) => sustituidos.has(id))
    .map(jug)
    .filter((j): j is Jugador => Boolean(j));

  const minutoActual = MINUTO_VENTANA[sesion.tramo] ?? 45;

  // Minuto del último evento visible (para el ticker durante animación).
  const minutoVisible =
    eventosAMostrar.length > 0
      ? eventosAMostrar[eventosAMostrar.length - 1].minuto
      : MINUTO_VENTANA[Math.max(0, sesion.tramo - 1)];

  const toggle = (arr: string[], setArr: (v: string[]) => void, id: string) => {
    setArr(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  };

  // Cada entrada consume un cambio. Con huecos por lesión pueden entrar más de
  // los que salen; el hueco de un expulsado no se puede cubrir (capacidad < 11).
  const expulsadosSet = new Set(sesion.expulsados ?? []);
  const lesionadosSet = new Set(sesion.lesionadosPartido ?? []);
  const capacidad = 11 - expulsadosSet.size;
  const resultante = sesion.titularesIds.length - salidas.length + entradas.length;
  const cambioValido =
    entradas.length > 0 &&
    entradas.length >= salidas.length &&
    entradas.length <= sesion.cambiosRestantes &&
    resultante <= capacidad;
  const jugandoConMenos = sesion.titularesIds.length < capacidad || expulsadosSet.size > 0;
  const sistemaActual = sesion.sistema ?? save.tacticaJugador.sistema;
  const formacionActual = sesion.formacion ?? save.tacticaJugador.formacion;

  // Qué línea cubre cada titular en la formación actual (igual que el motor):
  // se lista el once ordenado por línea en cancha y se marca a los que juegan
  // fuera de su posición natural (rinden 85% en la línea vecina, 70% a dos).
  const lineaAsignada = asignarLineas(titulares, formacionActual);
  const enCancha = titulares
    .map((j) => {
      const linea = j.posicion === 'ARQ' ? 'ARQ' : (lineaAsignada.get(j.id) ?? j.posicion);
      const factor = j.posicion === 'ARQ' || linea === 'ARQ'
        ? 1
        : factorFueraDePosicion(j.posicion, linea);
      return { j, linea, factor };
    })
    .sort((a, b) => ORDEN_POS[a.linea] - ORDEN_POS[b.linea]);
  const fueraDePosicion = enCancha.filter((e) => e.factor < 1).length;

  const aplicar = () => {
    if (!cambioValido) return;
    hacerCambios(salidas, entradas);
    setSalidas([]);
    setEntradas([]);
  };

  const volver = () => {
    cerrarSesionPartido();
    irA('escritorio');
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <span>★ {etiquetaJornada(sesion.jornada, sesion.competicionId)} — EN VIVO</span>
        <span className="detalle">
          {terminado ? 'FT' : animando ? `▶ ${minutoVisible}′` : TRAMO_LABEL[sesion.tramo]}
        </span>
      </div>

      <div className="marcador">
        <span className="marcador-equipo">{izqNombre}</span>
        <span className="marcador-resultado">{izqGoles} — {derGoles}</span>
        <span className="marcador-equipo">{derNombre}</span>
      </div>

      <ListaEventos
        eventos={eventosAMostrar}
        clubJugador={quilmesId}
        listRef={listRef}
        cola={animando ? 'Jugando…' : terminado ? undefined : 'El partido está parado…'}
      />

      {animando && (
        <div className="match-acciones">
          <button onClick={saltarAnimacion}>SALTAR TRAMO ▶▶</button>
          <button onClick={() => { saltarAnimacion(); saltarAlFinal(); }}>SALTAR AL FINAL ▶▶</button>
        </div>
      )}

      {mostrarCambios && (
        <div className="cambios-panel">
          <div className="cambios-header">
            <span>VENTANA DE CAMBIOS</span>
            <span className="detalle">
              Cambios restantes: {sesion.cambiosRestantes}
              {jugandoConMenos && (
                <span style={{ color: '#e08080', marginLeft: 8 }}>
                  ⚠ Quilmes juega con {sesion.titularesIds.length}
                  {expulsadosSet.size > 0 ? ` (${expulsadosSet.size} expulsado${expulsadosSet.size > 1 ? 's' : ''})` : ''}
                </span>
              )}
            </span>
          </div>
          <div className="cambios-header" style={{ borderTop: 'none' }}>
            <span className="detalle">MENTALIDAD:</span>
            <span style={{ display: 'flex', gap: 4 }}>
              {(['defensivo', 'equilibrado', 'ofensivo'] as const).map((s) => (
                <button
                  key={s}
                  className={sistemaActual === s ? 'tab-activo' : ''}
                  style={{ fontSize: 10, padding: '2px 8px' }}
                  onClick={() => setSistemaPartido(s)}
                >
                  {s.toUpperCase()}
                </button>
              ))}
            </span>
          </div>
          <div className="cambios-header" style={{ borderTop: 'none' }}>
            <span className="detalle">FORMACIÓN:</span>
            <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(Object.keys(FORMACIONES) as NombreFormacion[]).map((f) => (
                <button
                  key={f}
                  className={formacionActual === f ? 'tab-activo' : ''}
                  style={{ fontSize: 10, padding: '2px 8px' }}
                  onClick={() => setFormacionPartido(f)}
                >
                  {f}
                </button>
              ))}
            </span>
          </div>
          {fueraDePosicion > 0 && (
            <div className="cambios-aviso-pos">
              ⚠ {fueraDePosicion} jugador{fueraDePosicion > 1 ? 'es' : ''} fuera de posición en el{' '}
              {formacionActual}: rinde{fueraDePosicion > 1 ? 'n' : ''} menos (85% en la línea vecina,
              70% a dos líneas).
            </div>
          )}
          <div className="cambios-columnas">
            <div className="cambios-col">
              <div className="col-titulo">SALE (cancha) — energía {minutoActual}′</div>
              <div className="cambios-lista">
                {enCancha.map(({ j, linea, factor }) => {
                  const energia = energiaEnCancha(j, minutoActual, sesion.entradas?.[j.id] ?? 0);
                  const media = calcularMedia(j.posicion, j.atributos);
                  const statsLabel = j.posicion === 'ARQ'
                    ? `${j.statsTemporada.vallasInvictas ?? 0}VA`
                    : `${j.statsTemporada.goles}G ${j.statsTemporada.asistencias}A`;
                  return (
                    <button
                      key={j.id}
                      className={`cambio-item ${salidas.includes(j.id) ? 'sel-sale' : ''}`}
                      onClick={() => toggle(salidas, setSalidas, j.id)}
                    >
                      <span className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</span>
                      {factor < 1 && (
                        <span
                          className={`pos pos-${linea.toLowerCase()} fuera-pos`}
                          title={`${j.posicion} natural jugando de ${linea}: rinde al ${Math.round(factor * 100)}%`}
                        >
                          →{linea}⚠
                        </span>
                      )}
                      {j.nombre}
                      <span className="cambio-stats">{media} · {statsLabel}</span>
                      <span className={`cambio-cond ${claseEnergia(energia)}`}>
                        {energia}{energia < 55 ? ' 😮‍💨' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="cambios-col">
              <div className="col-titulo">ENTRA (banco) — frescos</div>
              <div className="cambios-lista">
                {bancaDisponible.length === 0 && bancaSustituida.length === 0 && (
                  <p className="detalle" style={{ padding: 6 }}>Sin suplentes.</p>
                )}
                {bancaDisponible.map((j) => {
                  const media = calcularMedia(j.posicion, j.atributos);
                  const statsLabel = j.posicion === 'ARQ'
                    ? `${j.statsTemporada.vallasInvictas ?? 0}VA`
                    : `${j.statsTemporada.goles}G ${j.statsTemporada.asistencias}A`;
                  return (
                    <button
                      key={j.id}
                      className={`cambio-item ${entradas.includes(j.id) ? 'sel-entra' : ''}`}
                      onClick={() => toggle(entradas, setEntradas, j.id)}
                    >
                      <span className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</span>
                      {j.nombre}
                      <span className="cambio-stats">{media} · {statsLabel}</span>
                      <span className={`cambio-cond ${claseEnergia(j.condicionFisica)}`}>{Math.round(j.condicionFisica)}</span>
                    </button>
                  );
                })}
                {bancaSustituida.map((j) => {
                  const etiqueta = expulsadosSet.has(j.id)
                    ? '🔴 expulsado'
                    : lesionadosSet.has(j.id)
                      ? '🤕 lesionado'
                      : '↩ fuera';
                  return (
                    <div
                      key={j.id}
                      className="cambio-item"
                      style={{ opacity: 0.4, cursor: 'default' }}
                      title="Fuera del partido, no puede volver"
                    >
                      <span className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</span>
                      {j.nombre}
                      <span className="cambio-stats" style={{ marginLeft: 'auto' }}>{etiqueta}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="match-acciones">
            <button onClick={aplicar} disabled={!cambioValido}>
              APLICAR CAMBIO ({salidas.length}↔{entradas.length})
            </button>
            <button className="btn-jugar" onClick={continuarPartido}>CONTINUAR ▶</button>
            <button onClick={saltarAlFinal}>SALTAR AL FINAL ▶▶</button>
          </div>
        </div>
      )}

      {terminado && (() => {
        const p = save.partidos[sesion.partidoId];
        const penalesLocal = p?.penalesLocal;
        const penalesVisitante = p?.penalesVisitante;
        const hasPenales = penalesLocal !== undefined && penalesVisitante !== undefined;
        const ganadorPenales = hasPenales
          ? (sesion.quilmesEsLocal
            ? (penalesLocal > penalesVisitante ? izqNombre : derNombre)
            : (penalesVisitante > penalesLocal ? derNombre : izqNombre))
          : null;
        return (
          <div className="match-acciones">
            <div className="match-resultado-final">
              RESULTADO FINAL: {izqNombre} {izqGoles} — {derGoles} {derNombre}
              {hasPenales && (
                <span style={{ display: 'block', fontSize: '0.9em', color: 'var(--celeste)', marginTop: 4 }}>
                  PENALES: {sesion.quilmesEsLocal ? penalesLocal : penalesVisitante} — {sesion.quilmesEsLocal ? penalesVisitante : penalesLocal} · Avanza {ganadorPenales}
                </span>
              )}
            </div>
            <button className="btn-jugar" onClick={volver}>VOLVER AL ESCRITORIO</button>
          </div>
        );
      })()}
    </div>
  );
}

// ── Modo REPLAY (partido ya jugado) ──────────────────────────────────────────

function PartidoReplay({ partido }: { partido: Partido }) {
  const save = useGameStore((s) => s.save)!;
  const irA = useUiStore((s) => s.irA);
  const [eventoIdx, setEventoIdx] = useState(0);
  const [corriendo, setCorriendo] = useState(false);
  const [terminado, setTerminado] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (partido.jugado && partido.eventos.length === 0) {
      setEventoIdx(0);
      setTerminado(true);
      setCorriendo(false);
    } else {
      setEventoIdx(0);
      setTerminado(false);
      setCorriendo(true);
    }
  }, [partido.id]);

  useEffect(() => {
    if (!corriendo) return;
    intervalRef.current = setInterval(() => {
      setEventoIdx((prev) => {
        const next = prev + 1;
        if (next >= partido.eventos.length) {
          setCorriendo(false);
          setTerminado(true);
          if (intervalRef.current) clearInterval(intervalRef.current);
        }
        return next;
      });
    }, DELAY_MS);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [corriendo, partido]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [eventoIdx]);

  const localNombre =
    save.equipos[partido.localId]?.nombreCorto ?? save.equipos[partido.localId]?.nombre ?? partido.localId;
  const visitanteNombre =
    save.equipos[partido.visitanteId]?.nombreCorto ?? save.equipos[partido.visitanteId]?.nombre ?? partido.visitanteId;

  const eventos = terminado ? partido.eventos : partido.eventos.slice(0, eventoIdx + 1);
  const golesLocal = eventos.filter((e) => e.tipo === 'gol' && e.equipoId === partido.localId).length;
  const golesVisitante = eventos.filter((e) => e.tipo === 'gol' && e.equipoId === partido.visitanteId).length;
  const esQuilmes = partido.localId === save.clubJugador || partido.visitanteId === save.clubJugador;

  const saltar = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setEventoIdx(partido.eventos.length - 1);
    setCorriendo(false);
    setTerminado(true);
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>{esQuilmes ? '★ ' : ''}{etiquetaJornada(partido.fecha, partido.competicionId)}</span>
        <span className="detalle">{corriendo ? '▶ en curso...' : terminado ? 'FT' : ''}</span>
      </div>

      <div className="marcador">
        <span className="marcador-equipo">{localNombre}</span>
        <span className="marcador-resultado">
          {terminado ? partido.golesLocal : golesLocal} — {terminado ? partido.golesVisitante : golesVisitante}
        </span>
        <span className="marcador-equipo">{visitanteNombre}</span>
      </div>

      <ListaEventos
        eventos={eventos}
        clubJugador={save.clubJugador}
        listRef={listRef}
        cola={corriendo && !terminado ? 'El partido continúa' : undefined}
      />

      <div className="match-acciones">
        {corriendo && <button onClick={saltar}>SALTAR AL FINAL ▶▶</button>}
        {terminado && (
          <button className="btn-jugar" onClick={() => irA('escritorio')}>
            VOLVER AL ESCRITORIO
          </button>
        )}
      </div>

      {terminado && (
        <div className="match-resultado-final">
          RESULTADO FINAL: {localNombre} {partido.golesLocal} — {partido.golesVisitante} {visitanteNombre}
          {partido.penalesLocal !== undefined && partido.penalesVisitante !== undefined && (
            <span style={{ display: 'block', fontSize: '0.9em', color: 'var(--celeste)', marginTop: 4 }}>
              PENALES: {partido.penalesLocal} — {partido.penalesVisitante} · Avanza{' '}
              {partido.penalesLocal > partido.penalesVisitante ? localNombre : visitanteNombre}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function MatchView() {
  const save = useGameStore((s) => s.save);
  const sesion = useGameStore((s) => s.sesion);
  const { irA, partidoActualId } = useUiStore();

  if (!save) return null;

  // Sesión en vivo tiene prioridad.
  if (sesion) return <PartidoEnVivo sesion={sesion} />;

  const partido = partidoActualId ? save.partidos[partidoActualId] : null;
  if (!partido) {
    return (
      <div className="pantalla-inner">
        <div className="sub-header">
          <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
          <span>PARTIDO</span>
        </div>
        <p style={{ padding: '16px', opacity: 0.6 }}>No hay partido seleccionado.</p>
      </div>
    );
  }
  return <PartidoReplay partido={partido} />;
}
