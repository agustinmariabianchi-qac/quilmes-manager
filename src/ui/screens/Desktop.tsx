// Escritorio del DT — GDD §10 Fase 4.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import type { Partido } from '../../domain/types';
import { calcularTabla } from '../../engine/tournamentEngine';
import {
  calcularTablaGrupo,
  etiquetaFaseCopa,
  nombreCopa,
} from '../../engine/copaEngine';
import { crearRng } from '../../engine/rng';
import { decisionesPendientes } from '../../engine/eventEngine';
import { buildBugReportUrl } from '../../version';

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
  const iniciarPartidoInteractivo = useGameStore((s) => s.iniciarPartidoInteractivo);
  const cerrarTemporada = useGameStore((s) => s.cerrarTemporada);
  const { irA, alineacionManual, setPartidoActual, setAlineacionManual } = useUiStore();

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const quilmesId = save.clubJugador;
  // Buscar la competición donde Quilmes está participando (puede haber cambiado
  // de categoría por ascenso/descenso).
  const comp =
    (club ? save.competiciones[club.categoriaActual] : null) ??
    Object.values(save.competiciones).find((c) => c.equipos.includes(quilmesId)) ??
    Object.values(save.competiciones)[0];

  const noLeidos = save.bandejaEntrada.filter((m) => !m.leido).length;
  // Decisiones sin tomar en la bandeja: frenan el avance (el store también las
  // bloquea; esto le explica al jugador por qué no puede seguir).
  const pendientes = decisionesPendientes(save);

  const ri = save.reducidoInteractivo;
  const pl = save.playoffLpf;
  // La lógica LPF (playoffs intercalados) solo aplica si Quilmes JUEGA la LPF.
  // Si está en un pool sin competición, `comp` viene del fallback y los
  // playoffs de esa liga se resuelven invisibles al cierre (no frenan nada).
  const esLPF = comp?.formato === 'apertura-clausura' && club?.categoriaActual === comp?.id;

  const partidosComp = comp
    ? Object.values(save.partidos).filter((p) => p.competicionId === comp.id)
    : [];

  // Para la LPF las "jornadas" son solo la fase de zonas (las fechas 1001+/2001+
  // son playoffs); para el resto se mantiene el máximo total (el Reducido usa
  // sus fechas 1001+ para extender la temporada hasta jugarse entero).
  const jornadasTotales = comp
    ? Math.max(
        ...partidosComp.filter((p) => !esLPF || p.fecha < 999).map((p) => p.fecha),
        0,
      )
    : 0;

  // LPF: la temporada termina cuando las zonas Y ambos playoffs están jugados.
  const playoffsLpfCompletos =
    !esLPF ||
    (['playoff-apertura', 'playoff-clausura'].every((st) => {
      const ps = partidosComp.filter((p) => p.subTorneo === st);
      return ps.length > 0 && ps.every((p) => p.jugado);
    }) && !pl);
  // Playoffs pendientes con las zonas ya jugadas (estado transitorio o save viejo).
  const playoffLpfPendiente =
    esLPF && !playoffsLpfCompletos &&
    partidosComp.filter((p) => p.subTorneo === 'apertura' || p.subTorneo === 'clausura').every((p) => p.jugado);

  // Durante el reducido interactivo, la temporada no se considera "terminada"
  // hasta que se hayan jugado todas las rondas (jornadaActual >= jornadasTotales).
  const temporadaTerminada =
    jornadasTotales > 0 && save.jornadaActual >= jornadasTotales && playoffsLpfCompletos;
  const proximaJornada = save.jornadaActual + 1;

  // Ronda actual del playoff LPF (para labels). `participantes` se actualiza a
  // los ganadores en cada ronda, así que su largo ES el tamaño de la ronda actual.
  const plRondaNombre = pl
    ? (() => {
        const enRonda = pl.participantes.filter((p) => p !== '__bye__').length;
        if (enRonda <= 2) return 'FINAL';
        if (enRonda <= 4) return 'SEMIFINALES';
        if (enRonda <= 8) return 'CUARTOS DE FINAL';
        return 'OCTAVOS DE FINAL';
      })()
    : '';
  const plTorneo = pl
    ? (pl.subTorneo === 'playoff-apertura' ? 'APERTURA' : 'CLAUSURA')
    : '';

  // ── Copa internacional (Libertadores / Sudamericana / Intercontinental) ─────
  const copa = save.copaInternacional;
  /** La copa se está jugando ahora (fechas 3001+). */
  const copaActiva =
    !!copa &&
    copa.temporada === save.temporadaActual &&
    copa.fase !== 'pendiente' &&
    copa.fase !== 'terminada';
  /** Quilmes está clasificado y la copa se disputa al cierre de ESTA temporada. */
  const copaPendiente =
    !!copa && copa.temporada === save.temporadaActual && copa.fase === 'pendiente';
  /** La copa de esta temporada ya terminó (para el banner de resultado). */
  const copaTerminada =
    !!copa && copa.temporada === save.temporadaActual && copa.fase === 'terminada';
  const tablaGrupoCopa =
    copa && copaActiva && copa.fase === 'grupos'
      ? calcularTablaGrupo(
          copa.grupo,
          Object.values(save.partidos).filter((p) => p.competicionId === copa.competicionId),
        )
      : null;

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

  // ── Resultado de fin de temporada ──────────────────────────────────────────
  const reducidoJugado = Object.values(save.partidos).some(
    (p) => p.subTorneo === 'reducido' && p.fecha >= 1001 && p.jugado,
  );
  const granFinalPendiente = Object.values(save.partidos).some(
    (p) => p.subTorneo === 'gran-final' && !p.jugado,
  );
  const granFinalJugadaPartido = Object.values(save.partidos).find(
    (p) => p.subTorneo === 'gran-final' && p.jugado,
  );
  let granFinalResult: 'ganada' | 'perdida' | null = null;
  if (granFinalJugadaPartido && temporadaTerminada && !reducidoJugado) {
    const gf = granFinalJugadaPartido;
    let ganadorGF: string;
    if (gf.golesLocal > gf.golesVisitante) ganadorGF = gf.localId;
    else if (gf.golesVisitante > gf.golesLocal) ganadorGF = gf.visitanteId;
    else ganadorGF = gf.localId;
    granFinalResult = ganadorGF === quilmesId ? 'ganada' : 'perdida';
  }

  let posicionQuilmes: number | null = null;
  let zonaResultado: 'gran-final' | 'ascenso' | 'descenso' | 'neutral' | null = null;

  if (temporadaTerminada && comp && !reducidoJugado && !granFinalResult) {
    const partidosComp = Object.values(save.partidos).filter(
      (p) => p.competicionId === comp.id && p.fecha < 1001,
    );
    const tabla = calcularTabla(comp, partidosComp, crearRng('tabla-final'));
    const filaQ = tabla.find((f) => f.equipoId === quilmesId);
    if (filaQ) {
      posicionQuilmes = filaQ.posicion;
      const tieneFinalZonas = comp.reglas.ascensos.some((r) => r.tipo === 'final-zonas');
      const ascDirectoTotal =
        comp.reglas.ascensos.find((r) => r.tipo === 'directo')?.cantidad ?? 0;
      const nZonas = comp.zonaEquipos?.length ?? 1;
      const ascPorZona = Math.max(1, Math.floor(ascDirectoTotal / nZonas));
      const reglaDesc = comp.reglas.descensos.find(
        (r) => r.tipo === 'tabla-anual' || r.tipo === 'directo',
      );
      const cantDesc = reglaDesc?.cantidad ?? 0;
      // Descenso por zona (simétrico) o por tabla general combinada
      const filasZonaQ = tabla.filter((f) => f.zona === filaQ.zona);
      const generalOrdenada = [...tabla].sort(
        (a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf,
      );
      const posGeneral = generalOrdenada.findIndex((f) => f.equipoId === quilmesId) + 1;
      const enDescenso = reglaDesc?.porZona
        ? filaQ.posicion > filasZonaQ.length - cantDesc
        : posGeneral >= comp.equipos.length - cantDesc + 1;

      if (tieneFinalZonas && filaQ.posicion === 1) {
        zonaResultado = 'gran-final';
      } else if (filaQ.posicion <= ascPorZona) {
        zonaResultado = 'ascenso';
      } else if (enDescenso && cantDesc > 0) {
        zonaResultado = 'descenso';
      } else {
        zonaResultado = 'neutral';
      }
    }
  }

  const handleCerrarTemporada = () => {
    setAlineacionManual([]);
    setPartidoActual(null);
    cerrarTemporada();
  };

  const handleJugar = () => {
    const alineacion = alineacionManual.length === 11 ? alineacionManual : undefined;
    if (partidoProxima) {
      // Quilmes juega: partido interactivo por tramos (cambios en 45/60/75).
      const interactivo = iniciarPartidoInteractivo(alineacion);
      if (interactivo) {
        setPartidoActual(partidoProxima.id);
        irA('partido');
      }
      // Si no fue interactivo (forfait/plantel insuficiente), ya avanzó la jornada.
    } else {
      // Fecha libre (bye): se simula la jornada sin interacción.
      avanzarJornada(alineacion);
    }
  };

  const handleNuevaPartida = () => {
    setAlineacionManual([]);
    setPartidoActual(null);
    useGameStore.getState().nuevaPartida('quilmes-2026');
  };

  const handleReiniciar = () => {
    const ok = window.confirm(
      '¿Empezar una partida nueva? Se perderá el progreso actual (temporada, plantel, finanzas).',
    );
    if (ok) handleNuevaPartida();
  };

  const handleReportarBug = () => {
    const url = buildBugReportUrl(save.temporadaActual, save.jornadaActual);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="desktop">
      <div className="desktop-header">
        <span className="desktop-club">{club?.nombre ?? 'Quilmes AC'}</span>
        <span className="desktop-cat">{comp?.nombre ?? 'Sin competición'} {save.temporadaActual}</span>
      </div>

      <div className="desktop-stats">
        {copaActiva && copa && save.jornadaActual >= 3000
          ? <span>{nombreCopa(copa.tipo).toUpperCase()} — {etiquetaFaseCopa(copa.fase).toUpperCase()}</span>
          : pl
            ? <span>PLAYOFF {plTorneo} — {plRondaNombre}</span>
            : ri
              ? <span>REDUCIDO — RONDA {ri.rondaNum - 1000}</span>
              : granFinalPendiente
                ? <span>GRAN FINAL — {save.temporadaActual}</span>
                : <span>JORNADA {save.jornadaActual} / {jornadasTotales}</span>}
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

      {(!temporadaTerminada || copaActiva) && proximoQuilmes && (
        <div className="desktop-proximo">
          <span className="label">
            {copaActiva && copa && proximoQuilmes.fecha >= 3001
              ? copa.fase === 'grupos'
                ? `★ ${nombreCopa(copa.tipo).toUpperCase()} — FASE DE GRUPOS, FECHA ${proximoQuilmes.fecha - 3000} de 6`
                : `★ ${nombreCopa(copa.tipo).toUpperCase()} — ${etiquetaFaseCopa(copa.fase).toUpperCase()}`
              : pl && proximoQuilmes.fecha >= 1001
                ? `★ PLAYOFF DEL ${plTorneo} — ${plRondaNombre} (partido único)`
                : ri
                  ? `REDUCIDO — RONDA ${ri.rondaNum - 1000} de ${Math.ceil(Math.log2(ri.participantes.filter(p => p !== '__bye__').length))}`
                  : proximoQuilmes.subTorneo === 'gran-final'
                    ? '★ GRAN FINAL — ASCENSO DIRECTO A PRIMERA DIVISIÓN'
                    : partidoProxima
                      ? `PRÓXIMO PARTIDO — JORNADA ${proximoQuilmes.fecha}`
                      : `PRÓXIMO PARTIDO — JORNADA ${proximoQuilmes.fecha} (fecha libre en J${proximaJornada})`}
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
            {ri
              ? `REDUCIDO — Quilmes pasó de ronda sin jugar (ronda ${ri.rondaNum - 1000}): avanzá para simular los otros cruces y pasar a la siguiente ronda`
              : 'Temporada en curso — sin próximos partidos'}
          </span>
        </div>
      )}

      {/* Tabla del grupo de la copa (fase de grupos en curso) */}
      {tablaGrupoCopa && copa && (
        <div className="desktop-proximo">
          <span className="label">GRUPO DE QUILMES — {nombreCopa(copa.tipo).toUpperCase()}</span>
          <table style={{ width: '100%', fontSize: '0.85em', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--gris-texto)' }}>
                <th>EQUIPO</th><th>PJ</th><th>DG</th><th>PTS</th>
              </tr>
            </thead>
            <tbody>
              {tablaGrupoCopa.map((fila, i) => (
                <tr
                  key={fila.equipoId}
                  style={{
                    color: fila.equipoId === quilmesId ? 'var(--celeste)' : 'var(--blanco)',
                    fontWeight: fila.equipoId === quilmesId ? 'bold' : 'normal',
                    opacity: i < 2 ? 1 : 0.65,
                  }}
                >
                  <td>{i + 1}. {nombre(fila.equipoId)}</td>
                  <td>{fila.pj}</td>
                  <td>{fila.dg > 0 ? `+${fila.dg}` : fila.dg}</td>
                  <td>{fila.puntos}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <span style={{ fontSize: '0.75em', color: 'var(--gris-texto)' }}>
            Avanzan a octavos los 2 primeros
          </span>
        </div>
      )}

      {temporadaTerminada && !copaActiva && (
        <div className="desktop-proximo">
          {copaTerminada && copa?.campeonMundo && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★★★ ¡QUILMES CAMPEÓN DEL MUNDO! — Copa Intercontinental {copa.temporada} ★★★
            </span>
          )}
          {copaTerminada && copa?.campeonCopa && !copa?.campeonMundo && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★★ ¡QUILMES CAMPEÓN DE LA {nombreCopa(copa.tipo).toUpperCase()} {copa.temporada}! ★★
            </span>
          )}
          {copaTerminada && !copa?.campeonCopa && copa?.eliminadoEn && (
            <span className="label" style={{ color: '#e8c44a' }}>
              {nombreCopa(copa.tipo)}: eliminado en {etiquetaFaseCopa(copa.eliminadoEn).toLowerCase()}
            </span>
          )}
          {copaPendiente && copa && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ Quilmes clasificado a la {nombreCopa(copa.tipo)} {copa.temporada} — se juega intercalada con el torneo local ★
            </span>
          )}
          {reducidoJugado && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ REDUCIDO JUGADO — cerrá la temporada para resolver el ascenso ★
            </span>
          )}
          {!reducidoJugado && granFinalResult === 'ganada' && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ ¡QUILMES GANÓ LA GRAN FINAL! — Cerrá la temporada para confirmar el ASCENSO a Primera División ★
            </span>
          )}
          {!reducidoJugado && granFinalResult === 'perdida' && (
            <span className="label" style={{ color: '#e8c44a' }}>
              ▲ Quilmes perdió la Gran Final — Cerrá la temporada para entrar al Reducido desde las semi-finales
            </span>
          )}
          {!reducidoJugado && !granFinalResult && zonaResultado === 'gran-final' && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ ¡GRAN FINAL! Quilmes terminó 1° en su zona — cerrá la temporada para jugar la final de ascenso ★
            </span>
          )}
          {!reducidoJugado && zonaResultado === 'ascenso' && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ ¡ASCENSO DIRECTO! Quilmes terminó {posicionQuilmes}° en su zona ★
            </span>
          )}
          {!reducidoJugado && zonaResultado === 'descenso' && (
            <span className="label" style={{ color: '#e05555' }}>
              ▼ DESCENSO — Quilmes termina en zona de descenso ({posicionQuilmes}° en su zona)
            </span>
          )}
          {!reducidoJugado && zonaResultado === 'neutral' && (
            <span className="label" style={{ color: 'var(--blanco)' }}>
              ★ TEMPORADA {save.temporadaActual} FINALIZADA — Quilmes {posicionQuilmes}° en su zona
            </span>
          )}
          {!reducidoJugado && !zonaResultado && (
            <span className="label" style={{ color: 'var(--celeste)' }}>
              ★ TEMPORADA {save.temporadaActual} FINALIZADA ★
            </span>
          )}
        </div>
      )}

      <div className="desktop-nav">
        <button onClick={() => irA('plantel')}>PLANTEL</button>
        <button onClick={() => irA('tactica')}>TÁCTICA</button>
        <button onClick={() => irA('fixture')}>FIXTURE</button>
        <button onClick={() => irA('tabla')}>TABLA</button>
        <button onClick={() => irA('finanzas')}>FINANZAS</button>
        <button onClick={() => irA('mercado')}>MERCADO</button>
        <button onClick={() => irA('cantera')}>CANTERA</button>
        <button onClick={() => irA('otras-ligas')}>OTRAS LIGAS</button>
        <button className="btn-bandeja" onClick={() => irA('bandeja')}>
          BANDEJA
          {noLeidos > 0 && <span className="bandeja-badge">{noLeidos}</span>}
        </button>
        <button onClick={() => irA('campeones-historicos')}>HISTORIA</button>
        <button onClick={() => irA('guia')}>GUÍA</button>
        <button onClick={() => irA('creditos')}>CRÉDITOS</button>
        <button className="btn-reportar-bug" onClick={handleReportarBug}>⚑ REPORTAR BUG</button>
        <button className="btn-reiniciar" onClick={handleReiniciar}>↺ NUEVA PARTIDA</button>
        <button onClick={() => irA('titulo')}>‹ MENÚ</button>
      </div>

      <div className="desktop-actions">
        {/* Obstáculo: hay decisiones esperando en la bandeja — no se sigue sin decidir */}
        {pendientes.length > 0 && (
          <div className="desktop-decisiones">
            <span className="label">
              ⚠ HAY {pendientes.length === 1
                ? 'UNA DECISIÓN PENDIENTE'
                : `${pendientes.length} DECISIONES PENDIENTES`}{' '}
              EN LA BANDEJA
            </span>
            <span className="desktop-decisiones-detalle">
              {pendientes
                .slice(0, 3)
                .map((m) => m.titulo)
                .join(' · ')}
              {pendientes.length > 3 ? ' · …' : ''}
            </span>
            <button className="btn-jugar btn-decisiones" onClick={() => irA('bandeja')}>
              ▶ IR A LA BANDEJA Y DECIDIR
            </button>
          </div>
        )}
        {/* Pre-temporada: semana de mercado antes de la primera jornada */}
        {pendientes.length === 0 && !temporadaTerminada && save.jornadaActual === 0 && jornadasTotales > 0 && (
          <div className="desktop-pretemporada">
            <span className="label" style={{ color: 'var(--celeste)', display: 'block', marginBottom: '6px' }}>
              PRE-TEMPORADA — Mercado abierto hasta Jornada 5
            </span>
            <span style={{ fontSize: '0.8em', color: 'var(--gris-texto)', display: 'block', marginBottom: '8px' }}>
              Reforzá el plantel antes de arrancar. El mercado sigue abierto hasta J5.
            </span>
          </div>
        )}
        {!temporadaTerminada && proximaJornada <= jornadasTotales && partidoProxima && save.jornadaActual > 0 && (
          <button className="btn-scout" onClick={() => irA('scout')}>
            SCOUT RIVAL
          </button>
        )}
        {pendientes.length === 0 && copaActiva && copa && partidoProxima && proximaJornada >= 3001 && (
          <button className="btn-jugar" onClick={handleJugar}>
            {copa.fase === 'grupos'
              ? `▶ JUGAR COPA — FECHA ${proximaJornada - 3000} DEL GRUPO`
              : `▶ JUGAR ${etiquetaFaseCopa(copa.fase).toUpperCase()}`}
          </button>
        )}
        {/* Playoff LPF en curso: Quilmes juega su cruce en vivo */}
        {pendientes.length === 0 && pl && partidoProxima && (
          <button className="btn-jugar" onClick={handleJugar}>
            ▶ JUGAR PLAYOFF {plTorneo} — {plRondaNombre}
          </button>
        )}
        {/* Zonas terminadas con playoff sin disputar (save viejo): dispararlo */}
        {pendientes.length === 0 && !pl && playoffLpfPendiente && proximaJornada > jornadasTotales && proximaJornada < 999 && (
          <button className="btn-jugar" onClick={() => avanzarJornada()}>
            ▶ DEFINICIÓN DEL{' '}
            {partidosComp.some((p) => p.subTorneo === 'playoff-apertura') ? 'CLAUSURA' : 'APERTURA'}
            {' '}— JUGAR PLAYOFF
          </button>
        )}
        {pendientes.length === 0 && !temporadaTerminada && proximaJornada <= jornadasTotales && (
          <button className="btn-jugar" onClick={handleJugar}>
            {ri
              ? partidoProxima
                ? `▶ JUGAR REDUCIDO — RONDA ${ri.rondaNum - 1000}`
                : `▶ AVANZAR REDUCIDO — QUILMES YA PASÓ DE RONDA (${ri.rondaNum - 1000})`
              : granFinalPendiente
                ? '▶ JUGAR GRAN FINAL'
                : save.jornadaActual === 0
                  ? `▶ COMENZAR TEMPORADA (JORNADA 1)`
                  : partidoProxima
                    ? `▶ JUGAR JORNADA ${proximaJornada}`
                    : `▶ SIMULAR JORNADA ${proximaJornada} (día libre)`}
          </button>
        )}
        {/* Simulación de toda la temporada de un tirón (wizard con plan de juego) */}
        {!temporadaTerminada && jornadasTotales > 0 && !ri && !pl && !granFinalPendiente && (
          <button className="btn-simular-temporada" onClick={() => irA('simular-temporada')}>
            ⏩ SIMULAR TEMPORADA COMPLETA
          </button>
        )}
        {pendientes.length === 0 && temporadaTerminada && !copaActiva && (
          <>
            <button className="btn-jugar" onClick={handleCerrarTemporada}>
              {copaPendiente && copa && zonaResultado !== 'gran-final' && granFinalResult !== 'perdida'
                ? `▶ IR A LA ${nombreCopa(copa.tipo).toUpperCase()}`
                : 'CERRAR TEMPORADA Y CONTINUAR'}
            </button>
            <button
              style={{
                marginTop: '6px',
                background: 'none',
                border: '1px solid var(--gris-ventana)',
                color: 'var(--blanco)',
                cursor: 'pointer',
                padding: '4px 16px',
                fontFamily: 'inherit',
                fontSize: '0.8em',
                letterSpacing: '1px',
              }}
              onClick={handleNuevaPartida}
            >
              NUEVA PARTIDA
            </button>
          </>
        )}
      </div>
    </div>
  );
}
