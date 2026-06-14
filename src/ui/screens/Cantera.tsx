// Pantalla Cantera (juveniles) — GDD §13 Fase 8.
// Lista la camada de juveniles del club del jugador. Cada uno se puede sumar al
// plantel (PROMOVER) o descartar, en cualquier momento del campeonato.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularMedia } from '../../data/proceduralGen';
import type { Jugador } from '../../domain/types';

const POS_ORDEN = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };

export default function Cantera() {
  const save = useGameStore((s) => s.save);
  const promoverJuvenil = useGameStore((s) => s.promoverJuvenil);
  const descartarJuvenil = useGameStore((s) => s.descartarJuvenil);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const clubId = save.clubJugador;
  const juveniles = (save.cantera[clubId] ?? [])
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) => POS_ORDEN[a.posicion] - POS_ORDEN[b.posicion]);

  const handleDescartar = (j: Jugador) => {
    if (window.confirm(`¿Descartar a ${j.nombre}? Se va del club para siempre.`)) {
      descartarJuvenil(j.id);
    }
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>CANTERA — Juveniles {save.temporadaActual}</span>
        <span>{juveniles.length} disponibles</span>
      </div>

      <p className="cantera-intro">
        Los juveniles del club (16-18 años). Sumalos al plantel cuando quieras o
        descartalos. Las joyas tienen media y potencial altos; el resto necesita rodaje
        para crecer. Cada temporada aparece una camada nueva.
      </p>

      {juveniles.length === 0 ? (
        <p className="cantera-vacia">
          No hay juveniles disponibles. La próxima camada llega al cerrar la temporada.
        </p>
      ) : (
        <table className="tabla-plantel">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Pos</th>
              <th className="num">Edad</th>
              <th className="num">Media</th>
              <th className="num">Potencial</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {juveniles.map((j) => {
              const media = calcularMedia(j.posicion, j.atributos);
              const joya = media >= 60 || (j.potencial ?? 0) >= 70;
              return (
                <tr key={j.id} className={joya ? 'fila-joya' : ''}>
                  <td className="nombre">
                    {j.nombre} {joya && <span className="badge-joya">★ promesa</span>}
                  </td>
                  <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
                  <td className="num">{j.edad}</td>
                  <td className="num media">{media}</td>
                  <td className="num">{j.potencial ?? '—'}</td>
                  <td className="cantera-acciones">
                    <button className="btn-promover" onClick={() => promoverJuvenil(j.id)}>
                      SUMAR
                    </button>
                    <button className="btn-descartar" onClick={() => handleDescartar(j)}>
                      DESCARTAR
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
