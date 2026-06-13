// Escritorio del DT — GDD §10 Fase 4.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import type { Partido } from '../../domain/types';

function buscarPartidoQuilmes(
  partidos: Record<string, Partido>,
  quilmesId: string,
  jornada: number,
): Partido | null {
  return (
    Object.values(partidos).find(
      (p) =>
        p.fecha === jornada &&
        !p.jugado &&
        (p.localId === quilmesId || p.visitanteId === quilmesId),
    ) ?? null
  );
}

function ultimoPartidoJugado(
  partidos: Record<string, Partido>,
  quilmesId: string,
  jornada: number,
): Partido | null {
  return (
    Object.values(partidos).find(
      (p) =>
        p.fecha === jornada &&
        p.jugado &&
        (p.localId === quilmesId || p.visitanteId === quilmesId),
    ) ?? null
  );
}

export default function Desktop() {
  const save = useGameStore((s) => s.save);
  const avanzarJornada = useGameStore((s) => s.avanzarJornada);
  const { irA, alineacionManual, setPartidoActual, setAlineacionManual } = useUiStore();

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const comp = Object.values(save.competiciones)[0];
  const quilmesId = save.clubJugador;

  const jornadasTotales = comp
    ? Math.max(
        ...Object.values(save.partidos)
          .filter((p) => p.competicionId === comp.id)
          .map((p) => p.fecha),
        0,
      )
    : 0;

  const temporadaTerminada = jornadasTotales > 0 && save.jornadaActual >= jornadasTotales;
  const proximaJornada = save.jornadaActual + 1;

  // ¿Juega Quilmes en la próxima jornada?
  const partidoProxima = buscarPartidoQuilmes(save.partidos, quilmesId, proximaJornada);

  // Próximo partido de Quilmes (puede estar más adelante si tiene bye ahora)
  const proximoQuilmes =
    partidoProxima ??
    Object.values(save.partidos)
      .filter(
        (p) =>
          !p.jugado &&
          p.fecha > save.jornadaActual &&
          (p.localId === quilmesId || p.visitanteId === quilmesId),
      )
      .sort((a, b) => a.fecha - b.fecha)[0] ??
    null;

  const ultimo = ultimoPartidoJugado(save.partidos, quilmesId, save.jornadaActual);

  const nombre = (id: string) => save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  const handleJugar = () => {
    const alineacion = alineacionManual.length === 11 ? alineacionManual : undefined;
    avanzarJornada(alineacion);
    if (partidoProxima) {
      setPartidoActual(partidoProxima.id);
      irA('partido');
    }
    // Si es bye, solo avanzamos y nos quedamos en escritorio
  };

  const handleNuevaPartida = () => {
    setAlineacionManual([]);
    setPartidoActual(null);
    useGameStore.getState().nuevaPartida('quilmes-2026');
  };

  return (
    <div className="desktop">
      <div className="desktop-header">
        <span className="desktop-club">{club?.nombre ?? 'Quilmes AC'}</span>
        <span className="desktop-cat">{comp?.nombre ?? 'Sin competición'} {save.temporadaActual}</span>
      </div>

      <div className="desktop-stats">
        <span>JORNADA {save.jornadaActual} / {jornadasTotales}</span>
        <span>PRESUPUESTO ${club?.presupuesto?.toLocaleString('es-AR') ?? '—'}</span>
        <span>REP {club?.reputacion ?? '—'}/100</span>
      </div>

      {ultimo && (
        <div className="desktop-ultimo">
          <span className="label">ÚLTIMO RESULTADO — JORNADA {save.jornadaActual}</span>
          <span className="resultado">
            {nombre(ultimo.localId)} {ultimo.golesLocal} — {ultimo.golesVisitante} {nombre(ultimo.visitanteId)}
          </span>
          <button className="btn-ver" onClick={() => { setPartidoActual(ultimo.id); irA('partido'); }}>
            VER PARTIDO
          </button>
        </div>
      )}

      {!temporadaTerminada && proximoQuilmes && (
        <div className="desktop-proximo">
          <span className="label">
            {partidoProxima
              ? `PRÓXIMO PARTIDO — JORNADA ${proximoQuilmes.fecha}`
              : `PRÓXIMO PARTIDO — JORNADA ${proximoQuilmes.fecha} (después del bye en J${proximaJornada})`}
          </span>
          <span className="matchup">
            {proximoQuilmes.localId === quilmesId ? (
              <>
                <strong>{nombre(proximoQuilmes.localId)}</strong>
                {' vs '}
                {nombre(proximoQuilmes.visitanteId)}
                <span className="condicion"> (LOCAL)</span>
              </>
            ) : (
              <>
                {nombre(proximoQuilmes.localId)}
                {' vs '}
                <strong>{nombre(proximoQuilmes.visitanteId)}</strong>
                <span className="condicion"> (VISITA)</span>
              </>
            )}
          </span>
          {partidoProxima && (
            alineacionManual.length === 11
              ? <span className="alin-ok">✓ Alineación configurada ({alineacionManual.length}/11)</span>
              : <span className="alin-warn">⚠ Sin alineación manual — se usará la mejor automática</span>
          )}
        </div>
      )}

      {!temporadaTerminada && !proximoQuilmes && jornadasTotales > 0 && (
        <div className="desktop-proximo">
          <span className="label" style={{ color: 'var(--celeste)' }}>
            Temporada en curso — sin próximos partidos
          </span>
        </div>
      )}

      {temporadaTerminada && (
        <div className="desktop-proximo">
          <span className="label" style={{ color: 'var(--celeste)' }}>
            ★ TEMPORADA {save.temporadaActual} FINALIZADA ★
          </span>
        </div>
      )}

      <div className="desktop-nav">
        <button onClick={() => irA('plantel')}>PLANTEL</button>
        <button onClick={() => irA('tactica')}>TÁCTICA</button>
        <button onClick={() => irA('fixture')}>FIXTURE</button>
        <button onClick={() => irA('tabla')}>TABLA</button>
        <button onClick={() => irA('finanzas')}>FINANZAS</button>
        <button onClick={() => irA('mercado')}>MERCADO</button>
        <button onClick={() => irA('editor')}>EDITOR</button>
      </div>

      <div className="desktop-actions">
        {!temporadaTerminada && proximaJornada <= jornadasTotales && (
          <button className="btn-jugar" onClick={handleJugar}>
            {partidoProxima
              ? `▶ JUGAR JORNADA ${proximaJornada}`
              : `▶ SIMULAR JORNADA ${proximaJornada} (día libre)`}
          </button>
        )}
        {temporadaTerminada && (
          <button className="btn-jugar" onClick={handleNuevaPartida}>
            NUEVA PARTIDA
          </button>
        )}
      </div>
    </div>
  );
}
