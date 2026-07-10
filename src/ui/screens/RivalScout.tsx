// Scout de rival pre-partido: tabla, últimos 5 resultados, XI probable y comparativa de fuerzas.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularTabla } from '../../engine/tournamentEngine';
import { elegirOnce, calcularFuerzas } from '../../engine/matchEngine';
import { calcularMedia } from '../../data/proceduralGen';
import { crearRng } from '../../engine/rng';
import type { Jugador, Partido } from '../../domain/types';

const FACTOR_SISTEMA = {
  ofensivo:    { ataque: 1.12, defensa: 0.90 },
  equilibrado: { ataque: 1.00, defensa: 1.00 },
  defensivo:   { ataque: 0.90, defensa: 1.12 },
} as const;

function getPlantelActivo(save: NonNullable<ReturnType<typeof useGameStore.getState>['save']>, equipoId: string): Jugador[] {
  return (save.equipos[equipoId]?.jugadores ?? [])
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j) && !j.lesionado.activa);
}

function ultimos5(partidos: Record<string, Partido>, equipoId: string): { resultado: 'V' | 'E' | 'D'; rival: string; gf: number; gc: number }[] {
  const jugados = Object.values(partidos)
    .filter(
      (p) =>
        p.jugado &&
        (p.localId === equipoId || p.visitanteId === equipoId),
    )
    .sort((a, b) => b.fecha - a.fecha)
    .slice(0, 5);

  return jugados.map((p) => {
    const esLocal = p.localId === equipoId;
    const gf = esLocal ? p.golesLocal : p.golesVisitante;
    const gc = esLocal ? p.golesVisitante : p.golesLocal;
    const rival = esLocal ? p.visitanteId : p.localId;
    const resultado: 'V' | 'E' | 'D' = gf > gc ? 'V' : gf < gc ? 'D' : 'E';
    return { resultado, rival, gf, gc };
  });
}

function PosTag({ pos }: { pos: Jugador['posicion'] }) {
  const cls = { ARQ: 'pos-arq', DEF: 'pos-def', MED: 'pos-med', DEL: 'pos-del' }[pos];
  return <td className={`pos ${cls}`}>{pos}</td>;
}

function TablaJugadores({ jugadores, titulo, highlight }: { jugadores: Jugador[]; titulo: string; highlight?: boolean }) {
  return (
    <div className="scout-bloque">
      <div className={`scout-bloque-titulo${highlight ? ' scout-highlight' : ''}`}>{titulo}</div>
      <table className="tabla-plantel">
        <thead>
          <tr>
            <th>Jugador</th>
            <th>POS</th>
            <th className="num">MED</th>
            <th className="num">ATQ</th>
            <th className="num">DEF</th>
            <th className="num">PASE</th>
            <th className="num">FÍS</th>
            <th className="num">EDAD</th>
          </tr>
        </thead>
        <tbody>
          {jugadores.map((j) => (
            <tr key={j.id}>
              <td>{j.apodo ?? j.nombre}</td>
              <PosTag pos={j.posicion} />
              <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
              <td className="num">{j.atributos.ataque}</td>
              <td className="num">{j.atributos.defensa}</td>
              <td className="num">{j.atributos.pase}</td>
              <td className="num">{j.atributos.fisico}</td>
              <td className="num">{j.edad}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RivalScout() {
  const save = useGameStore((s) => s.save);
  const { irA, alineacionManual } = useUiStore();

  if (!save) return null;

  const jornada = save.jornadaActual + 1;
  const quilmesId = save.clubJugador;

  const partidoProximo = Object.values(save.partidos).find(
    (p) =>
      p.fecha === jornada &&
      !p.jugado &&
      (p.localId === quilmesId || p.visitanteId === quilmesId),
  );

  if (!partidoProximo) {
    return (
      <div className="pantalla-inner">
        <div className="sub-header">
          <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
          <span>SCOUT DE RIVAL</span>
        </div>
        <div style={{ padding: '16px', opacity: 0.6, fontSize: '12px' }}>
          Sin partido próximo.
        </div>
      </div>
    );
  }

  const quilmesEsLocal = partidoProximo.localId === quilmesId;
  const rivalId = quilmesEsLocal ? partidoProximo.visitanteId : partidoProximo.localId;
  const rivalEquipo = save.equipos[rivalId];
  const condicion = quilmesEsLocal ? 'LOCAL' : 'VISITA';

  // Tabla
  const comp = Object.values(save.competiciones)[0];
  const partidos = Object.values(save.partidos).filter((p) => p.competicionId === comp?.id);
  const rng = crearRng('scout-tabla');
  const tabla = comp ? calcularTabla(comp, partidos, rng) : [];

  const filaRival = tabla.find((f) => f.equipoId === rivalId);
  const filaQuilmes = tabla.find((f) => f.equipoId === quilmesId);
  const zonaLetra = filaRival && filaRival.zona >= 0
    ? ` Zona ${String.fromCharCode(65 + filaRival.zona)}`
    : '';

  // Últimos 5
  const u5 = ultimos5(save.partidos, rivalId);
  const nombreCorto = (id: string) =>
    save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  // XI del rival (igual que usa el motor)
  const plantelRival = getPlantelActivo(save, rivalId);
  const onceRival = elegirOnce(plantelRival, '4-4-2');

  // XI de Quilmes
  const plantelQuilmes = getPlantelActivo(save, quilmesId);
  const onceQuilmes: Jugador[] =
    alineacionManual.length === 11
      ? alineacionManual
          .map((id) => save.jugadores[id])
          .filter((j): j is Jugador => Boolean(j) && !j.lesionado.activa)
      : elegirOnce(plantelQuilmes, save.tacticaJugador.formacion);

  // Fuerzas (minuto 1 = inicio del partido)
  const minuto = 1;
  const fRivalRaw = calcularFuerzas(onceRival, minuto);
  const sistRival = FACTOR_SISTEMA.equilibrado;
  const fRival = { ataque: fRivalRaw.ataque * sistRival.ataque, defensa: fRivalRaw.defensa * sistRival.defensa };

  const fQuilmesRaw = calcularFuerzas(onceQuilmes, minuto, save.tacticaJugador.formacion);
  const sistQ = FACTOR_SISTEMA[save.tacticaJugador.sistema];
  const fQuilmes = { ataque: fQuilmesRaw.ataque * sistQ.ataque, defensa: fQuilmesRaw.defensa * sistQ.defensa };

  const ventajaAtq = fQuilmes.ataque > fRival.defensa;
  const ventajaDef = fQuilmes.defensa > fRival.ataque;

  const r = (n: number) => Math.round(n);

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>SCOUT — JORNADA {jornada}</span>
        <span className="detalle">{condicion}</span>
      </div>

      <div className="scout-contenido">

        {/* Header rival */}
        <div className="scout-header-rival">
          <span className="scout-rival-nombre">{rivalEquipo?.nombre ?? rivalId}</span>
          {filaRival && (
            <span className="scout-rival-pos">
              {filaRival.posicion}°{zonaLetra}
              {' — '}
              <strong>{filaRival.puntos} pts</strong>
              {' '}PJ {filaRival.pj} · PG {filaRival.pg} · PE {filaRival.pe} · PP {filaRival.pp}
              {' · '}GF {filaRival.gf} GC {filaRival.gc} DG {filaRival.dg > 0 ? '+' : ''}{filaRival.dg}
            </span>
          )}
          {filaQuilmes && (
            <span className="scout-rival-pos" style={{ opacity: 0.6 }}>
              Quilmes: {filaQuilmes.posicion}°{filaQuilmes.zona >= 0 ? ` Zona ${String.fromCharCode(65 + filaQuilmes.zona)}` : ''} — {filaQuilmes.puntos} pts
            </span>
          )}
        </div>

        {/* Últimos 5 */}
        <div className="scout-bloque">
          <div className="scout-bloque-titulo">ÚLTIMOS 5 PARTIDOS</div>
          {u5.length === 0 ? (
            <span style={{ fontSize: '11px', opacity: 0.6 }}>Sin partidos jugados aún.</span>
          ) : (
            <div className="scout-u5">
              {u5.map((r, i) => (
                <div key={i} className={`scout-resultado scout-resultado-${r.resultado.toLowerCase()}`}>
                  <span className="scout-res-badge">{r.resultado}</span>
                  <span className="scout-res-detalle">
                    vs {nombreCorto(r.rival)} ({r.gf}-{r.gc})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Comparativa de fuerzas */}
        <div className="scout-bloque">
          <div className="scout-bloque-titulo">COMPARATIVA DE FUERZAS</div>
          <div className="scout-fuerzas">
            <div className="scout-fuerza-row">
              <span className="scout-fuerza-label">TU ATAQUE</span>
              <span className={`scout-fuerza-val${ventajaAtq ? ' scout-ventaja' : ' scout-desventaja'}`}>
                {r(fQuilmes.ataque)}
              </span>
              <span className="scout-fuerza-sep">vs</span>
              <span className={`scout-fuerza-val${!ventajaAtq ? ' scout-ventaja' : ' scout-desventaja'}`} style={{ opacity: 0.8 }}>
                {r(fRival.defensa)}
              </span>
              <span className="scout-fuerza-label" style={{ textAlign: 'right' }}>DEF RIVAL</span>
              <span className={`scout-fuerza-badge${ventajaAtq ? ' scout-badge-ok' : ' scout-badge-warn'}`}>
                {ventajaAtq ? '▲ VENTAJA' : '▼ DIFICIL'}
              </span>
            </div>
            <div className="scout-fuerza-row">
              <span className="scout-fuerza-label">TU DEFENSA</span>
              <span className={`scout-fuerza-val${ventajaDef ? ' scout-ventaja' : ' scout-desventaja'}`}>
                {r(fQuilmes.defensa)}
              </span>
              <span className="scout-fuerza-sep">vs</span>
              <span className={`scout-fuerza-val${!ventajaDef ? ' scout-ventaja' : ' scout-desventaja'}`} style={{ opacity: 0.8 }}>
                {r(fRival.ataque)}
              </span>
              <span className="scout-fuerza-label" style={{ textAlign: 'right' }}>ATQ RIVAL</span>
              <span className={`scout-fuerza-badge${ventajaDef ? ' scout-badge-ok' : ' scout-badge-warn'}`}>
                {ventajaDef ? '▲ SOLIDO' : '▼ PRESION'}
              </span>
            </div>
          </div>
          <div className="scout-sistemas">
            <span>Rival: <strong>4-4-2</strong> · equilibrado</span>
            <span>Quilmes: <strong>{save.tacticaJugador.formacion}</strong> · {save.tacticaJugador.sistema}
              {alineacionManual.length === 11 ? ' (manual)' : ' (auto)'}
            </span>
          </div>
        </div>

        {/* XI del rival */}
        <TablaJugadores jugadores={onceRival} titulo={`XI PROBABLE — ${rivalEquipo?.nombreCorto ?? rivalId} (4-4-2 equilibrado)`} />

        {/* XI de Quilmes */}
        <TablaJugadores
          jugadores={onceQuilmes}
          titulo={`TU XI — Quilmes (${save.tacticaJugador.formacion} · ${save.tacticaJugador.sistema}${alineacionManual.length === 11 ? ' — manual' : ' — auto'})`}
          highlight
        />

      </div>
    </div>
  );
}
