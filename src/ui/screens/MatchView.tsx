// Pantalla MatchView — GDD §10 §5.2 Fase 4.
// Muestra el relato del partido evento a evento, estilo PC Fútbol.
// El jugador puede ir rápido (ver todos los eventos ya) o esperar la animación.

import { useState, useEffect, useRef } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import type { EventoPartido, Partido } from '../../domain/types';

const DELAY_MS = 1400; // ms entre eventos

const ICONOS: Record<EventoPartido['tipo'], string> = {
  gol: '⚽',
  ocasion: '💨',
  amarilla: '🟡',
  roja: '🔴',
  lesion: '🤕',
  cambio: '🔄',
};

interface MarcadorProps {
  partido: Partido;
  localNombre: string;
  visitanteNombre: string;
  eventosVisibles: EventoPartido[];
}

function Marcador({ partido, localNombre, visitanteNombre, eventosVisibles }: MarcadorProps) {
  const golesLocal = eventosVisibles.filter(
    (e) => e.tipo === 'gol' && e.equipoId === partido.localId,
  ).length;
  const golesVisitante = eventosVisibles.filter(
    (e) => e.tipo === 'gol' && e.equipoId === partido.visitanteId,
  ).length;

  return (
    <div className="marcador">
      <span className="marcador-equipo">{localNombre}</span>
      <span className="marcador-resultado">{golesLocal} — {golesVisitante}</span>
      <span className="marcador-equipo">{visitanteNombre}</span>
    </div>
  );
}

export default function MatchView() {
  const save = useGameStore((s) => s.save);
  const { irA, partidoActualId } = useUiStore();
  const [eventoIdx, setEventoIdx] = useState(0);
  const [corriendo, setCorriendo] = useState(false);
  const [terminado, setTerminado] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const partido = save && partidoActualId ? save.partidos[partidoActualId] : null;

  // Resetear estado cuando cambia el partido
  useEffect(() => {
    if (!partido) return;
    if (partido.jugado && partido.eventos.length === 0) {
      // Partido sin eventos (forfait): mostrar resultado directamente
      setEventoIdx(0);
      setTerminado(true);
      setCorriendo(false);
    } else {
      setEventoIdx(0);
      setTerminado(false);
      setCorriendo(true);
    }
  }, [partidoActualId]);

  useEffect(() => {
    if (!corriendo || !partido) return;
    intervalRef.current = setInterval(() => {
      setEventoIdx((prev) => {
        const next = prev + 1;
        if (next >= partido.eventos.length) {
          setCorriendo(false);
          setTerminado(true);
          clearInterval(intervalRef.current!);
        }
        return next;
      });
    }, DELAY_MS);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [corriendo, partido]);

  // Auto-scroll al último evento
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [eventoIdx]);

  if (!save || !partido) {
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

  const localNombre =
    save.equipos[partido.localId]?.nombreCorto ??
    save.equipos[partido.localId]?.nombre ??
    partido.localId;
  const visitanteNombre =
    save.equipos[partido.visitanteId]?.nombreCorto ??
    save.equipos[partido.visitanteId]?.nombre ??
    partido.visitanteId;

  const eventosVisibles = partido.eventos.slice(0, eventoIdx + 1);
  const esQuilmes =
    partido.localId === save.clubJugador || partido.visitanteId === save.clubJugador;

  const saltar = () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setEventoIdx(partido.eventos.length - 1);
    setCorriendo(false);
    setTerminado(true);
  };

  const reiniciar = () => {
    setEventoIdx(0);
    setTerminado(false);
    setCorriendo(true);
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>
          {esQuilmes ? '★ ' : ''}JORNADA {partido.fecha}
        </span>
        <span className="detalle">
          {corriendo ? '▶ en curso...' : terminado ? 'FT' : ''}
        </span>
      </div>

      <Marcador
        partido={partido}
        localNombre={localNombre}
        visitanteNombre={visitanteNombre}
        eventosVisibles={terminado ? partido.eventos : eventosVisibles}
      />

      <div className="match-eventos" ref={listRef}>
        {partido.eventos.length === 0 && (
          <p className="evento-item" style={{ opacity: 0.5 }}>Sin eventos registrados.</p>
        )}
        {(terminado ? partido.eventos : eventosVisibles).map((ev, i) => (
          <div
            key={i}
            className={`evento-item evento-${ev.tipo} ${ev.equipoId === save.clubJugador ? 'ev-quilmes' : ''}`}
          >
            <span className="ev-min">{ev.minuto}&apos;</span>
            <span className="ev-icono">{ICONOS[ev.tipo]}</span>
            <span className="ev-relato">{ev.relato}</span>
          </div>
        ))}
        {corriendo && !terminado && (
          <div className="evento-item" style={{ opacity: 0.4 }}>
            <span className="ev-min">…</span>
            <span className="ev-relato">El partido continúa</span>
          </div>
        )}
      </div>

      <div className="match-acciones">
        {corriendo && (
          <button onClick={saltar}>SALTAR AL FINAL ▶▶</button>
        )}
        {terminado && (
          <>
            <button onClick={reiniciar}>VER DE NUEVO</button>
            <button className="btn-jugar" onClick={() => irA('escritorio')}>
              VOLVER AL ESCRITORIO
            </button>
          </>
        )}
      </div>

      {terminado && (
        <div className="match-resultado-final">
          RESULTADO FINAL: {localNombre} {partido.golesLocal} — {partido.golesVisitante} {visitanteNombre}
        </div>
      )}
    </div>
  );
}
