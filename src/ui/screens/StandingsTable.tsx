// Pantalla Tabla de posiciones — GDD §10 Fase 4.
// Lee las reglas de la competición para colorear zonas de ascenso/descenso.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularTabla } from '../../engine/tournamentEngine';
import { crearRng } from '../../engine/rng';
import type { FilaTabla } from '../../engine/tournamentEngine';

export default function StandingsTable() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const comp = Object.values(save.competiciones)[0];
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

  // Cuántos ascienden directo por zona
  const ascDirectoTotal =
    comp.reglas.ascensos.find((r) => r.tipo === 'directo')?.cantidad ?? 0;
  const nZonas = comp.zonaEquipos?.length ?? 1;
  const ascDirectoPorZona = Math.max(1, Math.floor(ascDirectoTotal / nZonas));

  // Reducido: siguiente bloque después del ascenso directo
  const tieneReducido = comp.reglas.ascensos.some((r) => r.tipo === 'reducido');

  // Descensos: por zona (simétrico) o por tabla general combinada
  const reglaDescenso = comp.reglas.descensos.find(
    (r) => r.tipo === 'tabla-anual' || r.tipo === 'directo',
  );
  const cantDescensos = reglaDescenso?.cantidad ?? 0;
  const descensoPorZona = reglaDescenso?.porZona ?? false;

  const quilmesId = save.clubJugador;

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

      <div className="standings-leyenda">
        <span className="leyenda-item zona-ascenso-leyenda">Ascenso directo</span>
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
    </div>
  );
}
