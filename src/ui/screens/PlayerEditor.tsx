// Editor de atributos — GDD §12: los stats son generados y EDITABLES.
// Lista el plantel del club del jugador y permite ajustar los 5 atributos.

import { useState } from 'react';
import type { Atributos, Jugador } from '../../domain/types';
import { ATRIBUTO_IRRELEVANTE, calcularMedia, type AtributoCampo } from '../../data/proceduralGen';
import { useGameStore } from '../../state/gameStore';

const CAMPOS: AtributoCampo[] = ['ataque', 'defensa', 'pase', 'fisico', 'arquero'];

function clamp99(v: number): number {
  return Math.min(99, Math.max(1, Math.round(v)));
}

interface FilaProps {
  jugador: Jugador;
  seleccionado: boolean;
  onSeleccionar: () => void;
}

function Fila({ jugador, seleccionado, onSeleccionar }: FilaProps) {
  return (
    <tr className={seleccionado ? 'fila-seleccionada' : ''} onClick={onSeleccionar}>
      <td className="num">{jugador.dorsal}</td>
      <td className="nombre">{jugador.nombre}</td>
      <td>{jugador.posicion}</td>
      <td className="num">{jugador.edad}</td>
      <td className="num">{calcularMedia(jugador.posicion, jugador.atributos)}</td>
      <td className="num">{jugador.esStatGenerado ? 'gen' : 'edit'}</td>
    </tr>
  );
}

export default function PlayerEditor() {
  const save = useGameStore((s) => s.save);
  const editarAtributosJugador = useGameStore((s) => s.editarAtributosJugador);
  const [seleccionadoId, setSeleccionadoId] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Atributos | null>(null);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) => a.dorsal - b.dorsal);

  const seleccionado = seleccionadoId ? save.jugadores[seleccionadoId] : null;
  const atributos = borrador ?? seleccionado?.atributos ?? null;
  const hayCambios =
    seleccionado && borrador
      ? CAMPOS.some((c) => borrador[c] !== seleccionado.atributos[c])
      : false;

  const seleccionar = (id: string) => {
    setSeleccionadoId(id);
    setBorrador(null);
  };

  const cambiar = (campo: AtributoCampo, valor: number) => {
    if (!seleccionado) return;
    setBorrador({ ...(borrador ?? seleccionado.atributos), [campo]: clamp99(valor) });
  };

  const guardar = () => {
    if (!seleccionado || !borrador || !hayCambios) return;
    editarAtributosJugador(seleccionado.id, borrador);
    setBorrador(null);
  };

  return (
    <div className="editor">
      <table className="tabla-plantel">
        <thead>
          <tr>
            <th>#</th>
            <th>Nombre</th>
            <th>Pos</th>
            <th>Edad</th>
            <th>Media</th>
            <th>Stats</th>
          </tr>
        </thead>
        <tbody>
          {plantel.map((j) => (
            <Fila
              key={j.id}
              jugador={j}
              seleccionado={j.id === seleccionadoId}
              onSeleccionar={() => seleccionar(j.id)}
            />
          ))}
        </tbody>
      </table>

      {seleccionado && atributos && (
        <div className="panel-atributos">
          <h2>
            {seleccionado.dorsal} · {seleccionado.nombre} ({seleccionado.posicion})
          </h2>
          {CAMPOS.map((campo) => {
            const irrelevante = campo === ATRIBUTO_IRRELEVANTE[seleccionado.posicion];
            return (
              <label key={campo} className={`control-atributo${irrelevante ? ' irrelevante' : ''}`}>
                <span className="etiqueta">{campo}</span>
                <input
                  type="range"
                  min={1}
                  max={99}
                  value={atributos[campo]}
                  onChange={(e) => cambiar(campo, Number(e.target.value))}
                />
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={atributos[campo]}
                  onChange={(e) => cambiar(campo, Number(e.target.value))}
                />
              </label>
            );
          })}
          <p>
            Media: <strong>{calcularMedia(seleccionado.posicion, atributos)}</strong>
          </p>
          <button onClick={guardar} disabled={!hayCambios}>
            GUARDAR
          </button>
          <button onClick={() => setBorrador(null)} disabled={!hayCambios}>
            DESCARTAR
          </button>
        </div>
      )}
    </div>
  );
}
