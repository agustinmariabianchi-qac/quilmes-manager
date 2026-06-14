// Pantalla Plantel — GDD §10 Fase 4.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularMedia } from '../../data/proceduralGen';
import type { Jugador } from '../../domain/types';

const POS_ORDEN = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };

function estadoJugador(j: Jugador): string {
  if (j.lesionado.activa) return `🤕 ${j.lesionado.semanasRestantes}sem`;
  if (j.condicionFisica < 50) return '😓 cansado';
  return '';
}

export default function Squad() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) =>
      POS_ORDEN[a.posicion] - POS_ORDEN[b.posicion] || a.dorsal - b.dorsal,
    );

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>PLANTEL — {club.nombreCorto}</span>
        <span>{plantel.length} jugadores</span>
      </div>

      <table className="tabla-plantel">
        <thead>
          <tr>
            <th>#</th>
            <th>Nombre</th>
            <th>Pos</th>
            <th className="num">Edad</th>
            <th className="num">Media</th>
            <th className="num">Moral</th>
            <th className="num">Cond</th>
            <th>Estado</th>
            <th className="num">PJ</th>
            <th className="num">Goles</th>
            <th className="num">Asist</th>
          </tr>
        </thead>
        <tbody>
          {plantel.map((j) => (
            <tr key={j.id} className={j.lesionado.activa ? 'fila-lesionado' : ''}>
              <td className="num">{j.dorsal}</td>
              <td className="nombre">{j.nombre}</td>
              <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
              <td className="num">{j.edad}</td>
              <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
              <td className="num">{j.moral}</td>
              <td className="num">{j.condicionFisica}</td>
              <td>{estadoJugador(j)}</td>
              <td className="num">{j.statsTemporada.partidos}</td>
              <td className="num">{j.statsTemporada.goles}</td>
              <td className="num">{j.statsTemporada.asistencias}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
