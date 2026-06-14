// Pantalla Primera (consulta) — GDD §10.
// Muestra los equipos de Primera (identidad real FC26) ordenados por media de
// plantel. No es una liga simulada: es una referencia para scoutear y comprar.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { listarEquiposPrimera } from '../../engine/transferEngine';
import { calcularMedia } from '../../data/proceduralGen';

export default function PrimeraTabla() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const filas = listarEquiposPrimera(save, (j) => calcularMedia(j.posicion, j.atributos));

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>PRIMERA DIVISIÓN — Referencia</span>
        <span>{filas.length} equipos</span>
      </div>

      <p className="cantera-intro">
        Plantel real de la Primera (datos FC26), ordenado por media. No se juega acá: es
        para mirar a los grandes y, si te alcanza, ficharlos desde el MERCADO (pestaña PRIMERA).
      </p>

      <table className="tabla-posiciones">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Equipo</th>
            <th className="num">Media</th>
            <th>Figura</th>
            <th className="num">Media fig.</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => {
            const eq = save.equipos[f.equipoId];
            return (
              <tr key={f.equipoId}>
                <td className="num">{i + 1}</td>
                <td className="nombre">{eq?.nombreCorto ?? f.equipoId}</td>
                <td className="num media">{f.media}</td>
                <td className="nombre" style={{ fontSize: 12 }}>{f.figura?.nombre ?? '—'}</td>
                <td className="num">
                  {f.figura ? calcularMedia(f.figura.posicion, f.figura.atributos) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
