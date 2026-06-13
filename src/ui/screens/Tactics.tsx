// Pantalla Táctica — GDD §10 Fase 4.
// El jugador elige sus 11 titulares. Lógica simple: dos columnas — plantel
// disponible a la izquierda, once elegido a la derecha. Click para intercambiar.

import { useState, useEffect } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularMedia } from '../../data/proceduralGen';
import { elegirOnce } from '../../engine/matchEngine';
import type { Jugador } from '../../domain/types';

const POS_ORDEN = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };

function sortPlantel(jugadores: Jugador[]): Jugador[] {
  return [...jugadores].sort(
    (a, b) =>
      POS_ORDEN[a.posicion] - POS_ORDEN[b.posicion] ||
      calcularMedia(b.posicion, b.atributos) - calcularMedia(a.posicion, a.atributos),
  );
}

function FilaJugador({
  jugador,
  onClick,
  esOnce,
}: {
  jugador: Jugador;
  onClick: () => void;
  esOnce: boolean;
}) {
  return (
    <tr
      className={`fila-tactica ${esOnce ? 'fila-once' : ''} ${jugador.lesionado.activa ? 'fila-lesionado' : ''}`}
      onClick={onClick}
      title={jugador.lesionado.activa ? 'LESIONADO' : undefined}
    >
      <td className="num">{jugador.dorsal}</td>
      <td className="nombre">{jugador.nombre}</td>
      <td className={`pos pos-${jugador.posicion.toLowerCase()}`}>{jugador.posicion}</td>
      <td className="num">{calcularMedia(jugador.posicion, jugador.atributos)}</td>
    </tr>
  );
}

export default function Tactics() {
  const save = useGameStore((s) => s.save);
  const { irA, alineacionManual, setAlineacionManual } = useUiStore();
  const [onceIds, setOnceIds] = useState<string[]>(alineacionManual);

  useEffect(() => {
    if (onceIds.length === 0 && save) {
      const club = save.equipos[save.clubJugador];
      const plantel = club.jugadores
        .map((id) => save.jugadores[id])
        .filter((j): j is Jugador => Boolean(j));
      const autoOnce = elegirOnce(plantel);
      setOnceIds(autoOnce.map((j) => j.id));
    }
  }, [save]);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));

  const onceSet = new Set(onceIds);
  const bancaSorted = sortPlantel(plantel.filter((j) => !onceSet.has(j.id)));
  const onceSorted = sortPlantel(plantel.filter((j) => onceSet.has(j.id)));

  const toggleJugador = (jugador: Jugador) => {
    if (onceSet.has(jugador.id)) {
      setOnceIds(onceIds.filter((id) => id !== jugador.id));
    } else {
      if (onceIds.length >= 11) return;
      setOnceIds([...onceIds, jugador.id]);
    }
  };

  const guardar = () => {
    setAlineacionManual(onceIds);
    irA('escritorio');
  };

  const autoCompletar = () => {
    const auto = elegirOnce(plantel);
    setOnceIds(auto.map((j) => j.id));
  };

  const valido = onceIds.length === 11;

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>TÁCTICA — {club.nombreCorto}</span>
        <span className={valido ? 'ok' : 'warn'}>
          {onceIds.length}/11
        </span>
      </div>

      <div className="tactica-acciones">
        <button onClick={autoCompletar}>AUTO</button>
        <button onClick={guardar} disabled={!valido} className={valido ? 'btn-jugar' : ''}>
          GUARDAR ALINEACIÓN
        </button>
      </div>

      <div className="tactica-columnas">
        <div className="tactica-col">
          <div className="col-titulo">ONCE INICIAL</div>
          <table className="tabla-plantel">
            <thead>
              <tr><th>#</th><th>Nombre</th><th>Pos</th><th className="num">Med</th></tr>
            </thead>
            <tbody>
              {onceSorted.map((j) => (
                <FilaJugador key={j.id} jugador={j} esOnce onClick={() => toggleJugador(j)} />
              ))}
              {onceIds.length === 0 && (
                <tr><td colSpan={4} style={{ opacity: 0.5, textAlign: 'center' }}>vacío</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="tactica-col">
          <div className="col-titulo">BANCA</div>
          <table className="tabla-plantel">
            <thead>
              <tr><th>#</th><th>Nombre</th><th>Pos</th><th className="num">Med</th></tr>
            </thead>
            <tbody>
              {bancaSorted.map((j) => (
                <FilaJugador
                  key={j.id}
                  jugador={j}
                  esOnce={false}
                  onClick={() => toggleJugador(j)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="detalle" style={{ padding: '4px 0' }}>
        Click para mover entre once inicial y banca. Necesitás exactamente 11 para guardar.
      </p>
    </div>
  );
}
