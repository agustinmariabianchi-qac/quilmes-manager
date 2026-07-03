// Pantalla Historia — listado de campeones históricos registrados en el save.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';

const TIPO_LABEL: Record<string, string> = {
  apertura: 'Apertura',
  clausura: 'Clausura',
  liga: 'Liga',
  reducido: 'Reducido',
  campeonato: 'Campeonato',
  exterior: 'Exterior',
  copa: 'Copa',
};

export default function CampeonesHistoricos() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const quilmesId = save.clubJugador;
  const campeones = [...(save.campeonesHistoricos ?? [])].sort(
    (a, b) => b.temporada - a.temporada || a.tipo.localeCompare(b.tipo),
  );

  const nombre = (id: string) =>
    save.equipos[id]?.nombre ?? save.equipos[id]?.nombreCorto ?? id;

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>HISTORIA — CAMPEONES</span>
      </div>

      {campeones.length === 0 ? (
        <div style={{ padding: 24, textAlign: 'center', opacity: 0.5 }}>
          Todavía no hay campeones registrados.
        </div>
      ) : (
        <div className="standings-bloque">
          <table className="tabla-posiciones">
            <thead>
              <tr>
                <th>Temp.</th>
                <th>Torneo</th>
                <th>Tipo</th>
                <th>Campeón</th>
              </tr>
            </thead>
            <tbody>
              {campeones.map((c, i) => (
                <tr
                  key={i}
                  className={c.equipoId === quilmesId ? 'fila-quilmes' : ''}
                >
                  <td className="num">{c.temporada}</td>
                  <td>{c.competicionNombre}</td>
                  <td>{TIPO_LABEL[c.tipo] ?? c.tipo}</td>
                  <td className="nombre">{nombre(c.equipoId)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
