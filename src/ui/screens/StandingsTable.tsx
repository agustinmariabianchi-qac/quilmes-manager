// Pantalla Tabla de posiciones — GDD §10 Fase 4.
// Lee las reglas de la competición para colorear zonas de ascenso/descenso.

import { useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularTabla, calcularTablaAnualLPF, calcularTablaPromedios } from '../../engine/tournamentEngine';
import { calcularEstadisticasTorneo } from '../../engine/statsEngine';
import { crearRng } from '../../engine/rng';
import type { FilaTabla } from '../../engine/tournamentEngine';
import type { Partido } from '../../domain/types';

type SeccionTabla = 'tabla' | 'reducido' | 'goleadores' | 'asistidores' | 'vallas';
type TabLPF = 'apertura' | 'clausura' | 'anual' | 'promedios';

/** Ganador de un partido de eliminación directa ya jugado (goles o penales). */
function ganadorDe(p: Partido): string | null {
  if (!p.jugado) return null;
  if (p.golesLocal > p.golesVisitante) return p.localId;
  if (p.golesVisitante > p.golesLocal) return p.visitanteId;
  if (p.penalesLocal !== undefined && p.penalesVisitante !== undefined) {
    return p.penalesLocal > p.penalesVisitante ? p.localId : p.visitanteId;
  }
  return null;
}

/** Nombres de las rondas del Reducido, de la primera a la final. */
const NOMBRES_RONDAS = [
  'DIECISEISAVOS DE FINAL',
  'OCTAVOS DE FINAL',
  'CUARTOS DE FINAL',
  'SEMIFINALES',
  'FINAL DEL REDUCIDO',
];

export default function StandingsTable() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);
  const setPartidoActual = useUiStore((s) => s.setPartidoActual);
  const [seccion, setSeccion] = useState<SeccionTabla>('tabla');

  if (!save) return null;

  const _club = save.equipos[save.clubJugador];
  const comp =
    (_club ? save.competiciones[_club.categoriaActual] : null) ??
    Object.values(save.competiciones).find((c) => c.equipos.includes(save.clubJugador)) ??
    Object.values(save.competiciones)[0];
  if (!comp) return (
    <div className="pantalla-inner">
      <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
      <p>Sin competición cargada.</p>
    </div>
  );

  const partidos = Object.values(save.partidos).filter(
    (p) => p.competicionId === comp.id,
  );
  const rng = crearRng('tabla-sort');
  const tabla = calcularTabla(comp, partidos, rng);

  const esLPF = comp.formato === 'apertura-clausura';
  const defaultTabLPF: TabLPF = save.jornadaActual <= 17 ? 'apertura' : 'clausura';
  const [tabLPF, setTabLPF] = useState<TabLPF>(defaultTabLPF);

  // LPF-specific computations
  const N = comp.configAperturaClausura?.playoffPorZona ?? 8;
  const partidosAp = esLPF ? partidos.filter((p) => p.subTorneo === 'apertura') : [];
  const partidosCl = esLPF ? partidos.filter((p) => p.subTorneo === 'clausura') : [];
  const tabAp = esLPF ? calcularTabla(comp, partidosAp, rng) : [];
  const tabCl = esLPF ? calcularTabla(comp, partidosCl, rng) : [];
  const zonasAp = esLPF && comp.zonaEquipos
    ? comp.zonaEquipos.map((_, i) => tabAp.filter((f) => f.zona === i))
    : [tabAp];
  const zonasCl = esLPF && comp.zonaEquipos
    ? comp.zonaEquipos.map((_, i) => tabCl.filter((f) => f.zona === i))
    : [tabCl];
  const tablaAnualLPF = esLPF ? calcularTablaAnualLPF(comp, partidos, rng) : [];
  const tablaPromediosLPF = esLPF
    ? calcularTablaPromedios(comp, partidos, save.historialPromedios, rng)
    : [];

  // Primer bloque verde de la tabla: ascenso directo, o clasificación a la
  // Gran Final cuando la regla es 'final-zonas' (el 1° de cada zona NO asciende
  // directo: juega la Gran Final y el perdedor va al Reducido en semis).
  const tieneFinalZonas = comp.reglas.ascensos.some((r) => r.tipo === 'final-zonas');
  const ascDirectoTotal =
    comp.reglas.ascensos.find((r) => r.tipo === 'directo')?.cantidad ?? 0;
  const nZonas = comp.zonaEquipos?.length ?? 1;
  const ascDirectoPorZona = tieneFinalZonas
    ? 1
    : Math.max(1, Math.floor(ascDirectoTotal / nZonas));

  // Reducido: siguiente bloque después del ascenso directo
  const tieneReducido = comp.reglas.ascensos.some((r) => r.tipo === 'reducido');

  // Descensos: por zona (simétrico) o por tabla general combinada
  const reglaDescenso = comp.reglas.descensos.find(
    (r) => r.tipo === 'tabla-anual' || r.tipo === 'directo',
  );
  const cantDescensos = reglaDescenso?.cantidad ?? 0;
  const descensoPorZona = reglaDescenso?.porZona ?? false;

  const quilmesId = save.clubJugador;
  const stats = seccion !== 'tabla' ? calcularEstadisticasTorneo(save, comp.id) : null;

  // Para tabla general (descensos) necesitamos todos los equipos ordenados
  const totalEquipos = comp.equipos.length;

  // Calcular tabla general (sumar puntos de todas las zonas)
  const generalMap = new Map<string, FilaTabla>();
  for (const f of tabla) {
    const prev = generalMap.get(f.equipoId);
    if (!prev) {
      generalMap.set(f.equipoId, { ...f, zona: -1, posicion: 0 });
    } else {
      prev.puntos += f.puntos;
      prev.pj += f.pj;
      prev.pg += f.pg;
      prev.pe += f.pe;
      prev.pp += f.pp;
      prev.gf += f.gf;
      prev.gc += f.gc;
      prev.dg += f.dg;
    }
  }
  const generalList = Array.from(generalMap.values()).sort(
    (a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf,
  );
  generalList.forEach((f, i) => (f.posicion = i + 1));
  const descensoDesde = totalEquipos - cantDescensos + 1;

  // Zonas
  const zonas = comp.zonaEquipos
    ? comp.zonaEquipos.map((_, i) => tabla.filter((f) => f.zona === i))
    : [tabla];

  const nombre = (id: string) =>
    save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  const jugadorAEquipo = (s: typeof save, jugadorId: string): string => {
    for (const [eqId, eq] of Object.entries(s.equipos)) {
      if (eq.jugadores.includes(jugadorId)) return eqId;
    }
    return '';
  };

  const renderTabla = (filas: FilaTabla[], zonaIdx: number, titulo: string) => {
    // Partidos reducido: siguiente bloque después de ascenso directo
    const enReducido = (pos: number) => tieneReducido && pos > ascDirectoPorZona && pos <= ascDirectoPorZona + 8;
    return (
      <div key={zonaIdx} className="standings-bloque">
        <div className="standings-titulo">{titulo}</div>
        <table className="tabla-posiciones">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Equipo</th>
              <th className="num">PJ</th>
              <th className="num">PG</th>
              <th className="num">PE</th>
              <th className="num">PP</th>
              <th className="num">GF</th>
              <th className="num">GC</th>
              <th className="num">DG</th>
              <th className="num">PTS</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const posGeneral = generalList.find((g) => g.equipoId === f.equipoId)?.posicion ?? 0;
              const esDescenso = cantDescensos > 0 && (
                descensoPorZona
                  ? f.posicion > filas.length - cantDescensos
                  : posGeneral >= descensoDesde
              );
              const esAscensoDirecto = f.posicion <= ascDirectoPorZona;
              const esReducido = enReducido(f.posicion);
              const esQuilmes = f.equipoId === quilmesId;

              let rowClass = '';
              if (esAscensoDirecto) rowClass = 'zona-ascenso';
              else if (esReducido) rowClass = 'zona-reducido';
              else if (esDescenso) rowClass = 'zona-descenso';
              if (esQuilmes) rowClass += ' fila-quilmes';

              return (
                <tr key={f.equipoId} className={rowClass}>
                  <td className="num">{f.posicion}</td>
                  <td className="nombre">{nombre(f.equipoId)}</td>
                  <td className="num">{f.pj}</td>
                  <td className="num">{f.pg}</td>
                  <td className="num">{f.pe}</td>
                  <td className="num">{f.pp}</td>
                  <td className="num">{f.gf}</td>
                  <td className="num">{f.gc}</td>
                  <td className="num">{f.dg > 0 ? '+' : ''}{f.dg}</td>
                  <td className="num pts">{f.puntos}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>TABLA — {comp.nombre} {comp.temporada}</span>
        <span className="detalle">J{save.jornadaActual}</span>
      </div>

      {/* Tabs principales — para LPF se muestran las 4 tabs de torneo más las de stats */}
      <div className="mercado-tabs" style={{ borderBottom: '1px solid #2a3a2a', marginBottom: 0 }}>
        {esLPF ? (
          <>
            <button className={tabLPF === 'apertura' ? 'tab-activo' : ''} onClick={() => { setTabLPF('apertura'); setSeccion('tabla'); }}>APERTURA</button>
            <button className={tabLPF === 'clausura' ? 'tab-activo' : ''} onClick={() => { setTabLPF('clausura'); setSeccion('tabla'); }}>CLAUSURA</button>
            <button className={tabLPF === 'anual' ? 'tab-activo' : ''} onClick={() => { setTabLPF('anual'); setSeccion('tabla'); }}>ANUAL</button>
            <button className={tabLPF === 'promedios' ? 'tab-activo' : ''} onClick={() => { setTabLPF('promedios'); setSeccion('tabla'); }}>PROMEDIOS</button>
          </>
        ) : (
          <>
            <button className={seccion === 'tabla' ? 'tab-activo' : ''} onClick={() => setSeccion('tabla')}>TABLA</button>
            {tieneReducido && (
              <button className={seccion === 'reducido' ? 'tab-activo' : ''} onClick={() => setSeccion('reducido')}>REDUCIDO</button>
            )}
          </>
        )}
        <button className={seccion === 'goleadores' ? 'tab-activo' : ''} onClick={() => setSeccion('goleadores')}>GOLEADORES</button>
        <button className={seccion === 'asistidores' ? 'tab-activo' : ''} onClick={() => setSeccion('asistidores')}>ASISTIDORES</button>
        <button className={seccion === 'vallas' ? 'tab-activo' : ''} onClick={() => setSeccion('vallas')}>VALLAS INVICTAS</button>
      </div>

      {seccion === 'tabla' && !esLPF && (
        <>
          <div className="standings-leyenda">
            <span className="leyenda-item zona-ascenso-leyenda">
              {tieneFinalZonas ? 'Gran Final (1er ascenso)' : 'Ascenso directo'}
            </span>
            {tieneReducido && <span className="leyenda-item zona-reducido-leyenda">Reducido</span>}
            {cantDescensos > 0 && <span className="leyenda-item zona-descenso-leyenda">Descenso</span>}
          </div>
          {zonas.map((filas, i) =>
            renderTabla(
              filas,
              i,
              comp.zonaEquipos ? `ZONA ${String.fromCharCode(65 + i)}` : 'TABLA GENERAL',
            ),
          )}
        </>
      )}

      {/* REDUCIDO — llaves de la fase final (Gran Final + rondas del playoff) */}
      {seccion === 'reducido' && !esLPF && (() => {
        const granFinal = partidos.find((p) => p.subTorneo === 'gran-final');
        const partidosReducido = partidos.filter(
          (p) => p.subTorneo === 'reducido' && p.fecha >= 1001,
        );

        // Etiquetas de ronda: el Reducido arranca en la fecha 1001 y tiene
        // log2(participantes) rondas (16 participantes → octavos ... final).
        // Con Gran Final hay una ronda extra de repechaje: el perdedor entra
        // al bracket cuando quedan 4 sobrevivientes.
        const reglaRed = comp.reglas.ascensos.find((r) => r.tipo === 'reducido');
        const nParticipantes = reglaRed?.participantes ?? 16;
        const rondasBase = Math.ceil(Math.log2(Math.max(2, nParticipantes)));
        const nombresBase = NOMBRES_RONDAS.slice(NOMBRES_RONDAS.length - rondasBase);
        const nombresRondas = tieneFinalZonas
          ? [
              ...nombresBase.slice(0, nombresBase.length - 2),
              'REPECHAJE — ENTRA EL PERDEDOR DE LA GRAN FINAL',
              ...nombresBase.slice(nombresBase.length - 2),
            ]
          : nombresBase;
        const nombreRonda = (fecha: number) =>
          nombresRondas[fecha - 1001] ?? `RONDA ${fecha - 1000}`;

        const fechas = [...new Set(partidosReducido.map((p) => p.fecha))].sort((a, b) => a - b);
        const empezo = Boolean(granFinal) || partidosReducido.length > 0;

        // Instancia actual de Quilmes / resultado final del Reducido.
        const ri = save.reducidoInteractivo;
        // La final es la última fecha con exactamente 1 partido jugado y sin
        // Reducido interactivo pendiente (el bracket sin Quilmes se auto-simula
        // completo, así que en estado estable la última fecha siempre es la final).
        const partidosUltimaFecha = partidosReducido.filter(
          (p) => p.fecha === fechas[fechas.length - 1],
        );
        const final =
          partidosUltimaFecha.length === 1 && partidosUltimaFecha[0].jugado
            ? partidosUltimaFecha[0]
            : null;
        const campeon = !save.reducidoInteractivo && final ? ganadorDe(final) : null;

        let banner: string | null = null;
        if (ri && ri.competicionId === comp.id) {
          banner = `Quilmes está en: ${nombreRonda(ri.rondaNum)}`;
        } else if (campeon) {
          banner = `Campeón del Reducido: ${nombre(campeon)} — asciende a Primera División`;
        }

        const renderPartido = (p: Partido) => {
          const ganador = ganadorDe(p);
          const esDeQuilmes = p.localId === quilmesId || p.visitanteId === quilmesId;
          const marcador = p.jugado
            ? `${p.golesLocal} - ${p.golesVisitante}` +
              (p.penalesLocal !== undefined && p.penalesVisitante !== undefined
                ? ` (${p.penalesLocal}-${p.penalesVisitante} pen)`
                : '')
            : 'vs';
          return (
            <tr key={p.id} className={esDeQuilmes ? 'fila-quilmes' : ''}>
              <td className="nombre" style={{ fontWeight: ganador === p.localId ? 'bold' : 'normal', textAlign: 'right' }}>
                {nombre(p.localId)}
              </td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{marcador}</td>
              <td className="nombre" style={{ fontWeight: ganador === p.visitanteId ? 'bold' : 'normal' }}>
                {nombre(p.visitanteId)}
              </td>
              <td>
                {p.jugado && p.eventos.length > 0 && (
                  <button
                    className="btn-ver"
                    onClick={() => { setPartidoActual(p.id); irA('partido'); }}
                  >
                    VER
                  </button>
                )}
              </td>
            </tr>
          );
        };

        return (
          <>
            {banner && (
              <div className="standings-leyenda">
                <span className="leyenda-item zona-reducido-leyenda">{banner}</span>
              </div>
            )}
            {!empezo && (
              <div style={{ padding: 16, opacity: 0.6, fontSize: 12, lineHeight: 1.6 }}>
                La fase final se juega al terminar la temporada regular.
                <br />— GRAN FINAL: los primeros de cada zona; el ganador asciende directo.
                <br />— REDUCIDO: los siguientes {nParticipantes / 2} de cada zona (franja
                amarilla de la tabla) juegan una eliminatoria; el campeón logra el
                segundo ascenso. Acá vas a ver las llaves ronda por ronda.
              </div>
            )}
            {granFinal && (
              <div className="standings-bloque">
                <div className="standings-titulo">GRAN FINAL — 1° ZONA A vs 1° ZONA B (ganador asciende directo)</div>
                <table className="tabla-posiciones">
                  <tbody>{renderPartido(granFinal)}</tbody>
                </table>
              </div>
            )}
            {fechas.map((fecha) => (
              <div key={fecha} className="standings-bloque">
                <div className="standings-titulo">{nombreRonda(fecha)}</div>
                <table className="tabla-posiciones">
                  <tbody>
                    {partidosReducido
                      .filter((p) => p.fecha === fecha)
                      .map(renderPartido)}
                  </tbody>
                </table>
              </div>
            ))}
            {empezo && campeon === null && !ri && fechas.length > 0 && (
              <div style={{ padding: 12, opacity: 0.5, fontSize: 11 }}>
                Las llaves se completan a medida que avanza la fase final.
              </div>
            )}
          </>
        );
      })()}

      {/* LPF — APERTURA y CLAUSURA: tablas por zona con zona playoff verde */}
      {seccion === 'tabla' && esLPF && (tabLPF === 'apertura' || tabLPF === 'clausura') && (() => {
        const zonas = tabLPF === 'apertura' ? zonasAp : zonasCl;
        return (
          <>
            <div className="standings-leyenda">
              <span className="leyenda-item zona-ascenso-leyenda">Zona playoff (Top {N})</span>
            </div>
            {zonas.map((filas, zi) => (
              <div key={zi} className="standings-bloque">
                <div className="standings-titulo">ZONA {String.fromCharCode(65 + zi)}</div>
                <table className="tabla-posiciones">
                  <thead>
                    <tr>
                      <th className="num">#</th><th>Equipo</th>
                      <th className="num">PJ</th><th className="num">PG</th><th className="num">PE</th><th className="num">PP</th>
                      <th className="num">GF</th><th className="num">GC</th><th className="num">DG</th><th className="num">PTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((f) => {
                      const esPlayoff = f.posicion <= N;
                      const esQ = f.equipoId === quilmesId;
                      const cls = `${esPlayoff ? 'zona-ascenso' : ''} ${esQ ? 'fila-quilmes' : ''}`.trim();
                      return (
                        <tr key={f.equipoId} className={cls}>
                          <td className="num">{f.posicion}</td>
                          <td className="nombre">{nombre(f.equipoId)}</td>
                          <td className="num">{f.pj}</td><td className="num">{f.pg}</td><td className="num">{f.pe}</td><td className="num">{f.pp}</td>
                          <td className="num">{f.gf}</td><td className="num">{f.gc}</td>
                          <td className="num">{f.dg > 0 ? '+' : ''}{f.dg}</td>
                          <td className="num pts">{f.puntos}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        );
      })()}

      {/* LPF — ANUAL: tabla combinada, último 1 = descenso directo */}
      {seccion === 'tabla' && esLPF && tabLPF === 'anual' && (
        <>
          <div className="standings-leyenda">
            <span className="leyenda-item zona-descenso-leyenda">Descenso directo</span>
          </div>
          <div className="standings-bloque">
            <div className="standings-titulo">TABLA ANUAL COMBINADA</div>
            <table className="tabla-posiciones">
              <thead>
                <tr>
                  <th className="num">#</th><th>Equipo</th>
                  <th className="num">PJ</th><th className="num">PG</th><th className="num">PE</th><th className="num">PP</th>
                  <th className="num">GF</th><th className="num">GC</th><th className="num">DG</th><th className="num">PTS</th>
                </tr>
              </thead>
              <tbody>
                {tablaAnualLPF.map((f) => {
                  const esUltimo = f.posicion === tablaAnualLPF.length;
                  const esQ = f.equipoId === quilmesId;
                  const cls = `${esUltimo ? 'zona-descenso' : ''} ${esQ ? 'fila-quilmes' : ''}`.trim();
                  return (
                    <tr key={f.equipoId} className={cls}>
                      <td className="num">{f.posicion}</td>
                      <td className="nombre">{nombre(f.equipoId)}</td>
                      <td className="num">{f.pj}</td><td className="num">{f.pg}</td><td className="num">{f.pe}</td><td className="num">{f.pp}</td>
                      <td className="num">{f.gf}</td><td className="num">{f.gc}</td>
                      <td className="num">{f.dg > 0 ? '+' : ''}{f.dg}</td>
                      <td className="num pts">{f.puntos}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* LPF — PROMEDIOS: último 1 = descenso por promedios */}
      {seccion === 'tabla' && esLPF && tabLPF === 'promedios' && (
        <>
          <div className="standings-leyenda">
            <span className="leyenda-item zona-descenso-leyenda">Descenso por promedios</span>
          </div>
          <div className="standings-bloque">
            <div className="standings-titulo">TABLA DE PROMEDIOS</div>
            <table className="tabla-posiciones">
              <thead>
                <tr>
                  <th className="num">#</th><th>Equipo</th>
                  <th className="num">PTS</th>
                </tr>
              </thead>
              <tbody>
                {tablaPromediosLPF.map((f) => {
                  const esUltimo = f.posicion === tablaPromediosLPF.length;
                  const esQ = f.equipoId === quilmesId;
                  const cls = `${esUltimo ? 'zona-descenso' : ''} ${esQ ? 'fila-quilmes' : ''}`.trim();
                  return (
                    <tr key={f.equipoId} className={cls}>
                      <td className="num">{f.posicion}</td>
                      <td className="nombre">{nombre(f.equipoId)}</td>
                      <td className="num pts">{(f.puntos / 100).toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {seccion === 'goleadores' && stats && (
        <div className="standings-bloque">
          <div className="standings-titulo">TABLA DE GOLEADORES</div>
          {stats.goleadores.length === 0 ? (
            <div style={{ padding: 16, opacity: 0.5, textAlign: 'center' }}>Sin goles registrados aún.</div>
          ) : (
            <table className="tabla-posiciones">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Jugador</th>
                  <th>Equipo</th>
                  <th className="num">Goles</th>
                </tr>
              </thead>
              <tbody>
                {stats.goleadores.map((f, i) => (
                  <tr key={f.jugadorId} className={jugadorAEquipo(save, f.jugadorId) === quilmesId ? 'fila-quilmes' : ''}>
                    <td className="num">{i + 1}</td>
                    <td className="nombre">{f.nombre}</td>
                    <td style={{ fontSize: 11, opacity: 0.75 }}>{f.equipo}</td>
                    <td className="num pts">{f.goles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {seccion === 'asistidores' && stats && (
        <div className="standings-bloque">
          <div className="standings-titulo">TABLA DE ASISTIDORES</div>
          {stats.asistidores.length === 0 ? (
            <div style={{ padding: 16, opacity: 0.5, textAlign: 'center' }}>Sin asistencias registradas aún.</div>
          ) : (
            <table className="tabla-posiciones">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Jugador</th>
                  <th>Equipo</th>
                  <th className="num">Asist.</th>
                </tr>
              </thead>
              <tbody>
                {stats.asistidores.map((f, i) => (
                  <tr key={f.jugadorId} className={jugadorAEquipo(save, f.jugadorId) === quilmesId ? 'fila-quilmes' : ''}>
                    <td className="num">{i + 1}</td>
                    <td className="nombre">{f.nombre}</td>
                    <td style={{ fontSize: 11, opacity: 0.75 }}>{f.equipo}</td>
                    <td className="num pts">{f.asistencias}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {seccion === 'vallas' && stats && (
        <div className="standings-bloque">
          <div className="standings-titulo">VALLAS INVICTAS — ARQUEROS</div>
          {stats.vallas.length === 0 ? (
            <div style={{ padding: 16, opacity: 0.5, textAlign: 'center' }}>Sin partidos jugados aún.</div>
          ) : (
            <table className="tabla-posiciones">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Arquero</th>
                  <th>Equipo</th>
                  <th className="num">PJ</th>
                  <th className="num">Vallas</th>
                </tr>
              </thead>
              <tbody>
                {stats.vallas.map((f, i) => (
                  <tr key={f.jugadorId} className={jugadorAEquipo(save, f.jugadorId) === quilmesId ? 'fila-quilmes' : ''}>
                    <td className="num">{i + 1}</td>
                    <td className="nombre">{f.nombre}</td>
                    <td style={{ fontSize: 11, opacity: 0.75 }}>{f.equipo}</td>
                    <td className="num">{f.pj}</td>
                    <td className="num pts">{f.vallasInvictas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
