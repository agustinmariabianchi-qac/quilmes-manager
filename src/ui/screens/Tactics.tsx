// Pantalla Táctica — GDD §10 Fase 4 + §8.
// El jugador elige formación, sistema de juego y sus 11 titulares. Dos columnas:
// once elegido y banca; click para intercambiar.

import { useState, useEffect } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularMedia } from '../../data/proceduralGen';
import { elegirOnce, estaDisponible, estaSuspendido, FORMACIONES } from '../../engine/matchEngine';
import type { Jugador, NombreFormacion, Posicion, SistemaJuego } from '../../domain/types';

const POS_ORDEN = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };
const FORMACIONES_LISTA = Object.keys(FORMACIONES) as NombreFormacion[];
const SISTEMAS: { id: SistemaJuego; label: string }[] = [
  { id: 'ofensivo', label: 'OFENSIVO' },
  { id: 'equilibrado', label: 'EQUILIBRADO' },
  { id: 'defensivo', label: 'DEFENSIVO' },
];

function sortPlantel(jugadores: Jugador[]): Jugador[] {
  return [...jugadores].sort(
    (a, b) =>
      POS_ORDEN[a.posicion] - POS_ORDEN[b.posicion] ||
      calcularMedia(b.posicion, b.atributos) - calcularMedia(a.posicion, a.atributos),
  );
}

function contarLineas(jugadores: Jugador[]): Record<Posicion, number> {
  const c: Record<Posicion, number> = { ARQ: 0, DEF: 0, MED: 0, DEL: 0 };
  for (const j of jugadores) c[j.posicion]++;
  return c;
}

function FilaJugador({
  jugador,
  onClick,
  esOnce,
  suspendido = false,
}: {
  jugador: Jugador;
  onClick: () => void;
  esOnce: boolean;
  suspendido?: boolean;
}) {
  const claseExtra = jugador.lesionado.activa ? 'fila-lesionado' : suspendido ? 'fila-suspendido' : '';
  const titulo = jugador.lesionado.activa ? 'LESIONADO' : suspendido ? 'SUSPENDIDO' : undefined;
  return (
    <tr
      className={`fila-tactica ${esOnce ? 'fila-once' : ''} ${claseExtra}`}
      onClick={onClick}
      title={titulo}
    >
      <td className="num">{jugador.dorsal}</td>
      <td className="nombre">{jugador.nombre}</td>
      <td className={`pos pos-${jugador.posicion.toLowerCase()}`}>{jugador.posicion}</td>
      <td className="num">{calcularMedia(jugador.posicion, jugador.atributos)}</td>
      <td className="num">{Math.round(jugador.condicionFisica)}</td>
    </tr>
  );
}

export default function Tactics() {
  const save = useGameStore((s) => s.save);
  const setTactica = useGameStore((s) => s.setTactica);
  const { irA, alineacionManual, setAlineacionManual } = useUiStore();
  const [onceIds, setOnceIds] = useState<string[]>(alineacionManual);
  const [formacion, setFormacion] = useState<NombreFormacion>(
    save?.tacticaJugador.formacion ?? '4-4-2',
  );
  const [sistema, setSistema] = useState<SistemaJuego>(
    save?.tacticaJugador.sistema ?? 'equilibrado',
  );

  useEffect(() => {
    if (!save) return;
    const club = save.equipos[save.clubJugador];
    const plantel = club.jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j));

    if (onceIds.length === 0) {
      setOnceIds(elegirOnce(plantel, save.tacticaJugador.formacion).map((j) => j.id));
      return;
    }

    // Un titular guardado que vio la roja (o se lesionó) desde la última visita
    // ya no puede jugar: se lo saca del once y se completa con el mejor
    // disponible, así la pantalla muestra el equipo que realmente va a salir.
    const disponibles = onceIds.filter((id) => {
      const j = save.jugadores[id];
      return Boolean(j) && estaDisponible(j!, save.jornadaActual);
    });
    if (disponibles.length === onceIds.length) return;

    const yaElegidos = new Set(disponibles);
    const relleno = elegirOnce(
      plantel.filter((j) => !yaElegidos.has(j.id)),
      save.tacticaJugador.formacion,
    ).map((j) => j.id);
    setOnceIds([...disponibles, ...relleno].slice(0, 11));
  }, [save]);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));

  const onceSet = new Set(onceIds);
  const bancaSorted = sortPlantel(plantel.filter((j) => !onceSet.has(j.id)));
  const onceSorted = sortPlantel(plantel.filter((j) => onceSet.has(j.id)));
  const lineas = contarLineas(onceSorted);
  const objetivo = FORMACIONES[formacion];

  const esSuspendido = (j: Jugador) => estaSuspendido(j, save.jornadaActual);

  const toggleJugador = (jugador: Jugador) => {
    if (jugador.lesionado.activa || esSuspendido(jugador)) return;
    if (onceSet.has(jugador.id)) {
      setOnceIds(onceIds.filter((id) => id !== jugador.id));
    } else {
      if (onceIds.length >= 11) return;
      setOnceIds([...onceIds, jugador.id]);
    }
  };

  const guardar = () => {
    setTactica({ formacion, sistema });
    setAlineacionManual(onceIds);
    irA('escritorio');
  };

  const autoCompletar = () => {
    setOnceIds(elegirOnce(plantel, formacion).map((j) => j.id));
  };

  const valido = onceIds.length === 11;

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>TÁCTICA — {club.nombreCorto}</span>
        <span className={valido ? 'ok' : 'warn'}>{onceIds.length}/11</span>
      </div>

      <div className="tactica-config">
        <div className="config-grupo">
          <span className="config-label">FORMACIÓN</span>
          <div className="config-botones">
            {FORMACIONES_LISTA.map((f) => (
              <button
                key={f}
                className={f === formacion ? 'tab-activo' : ''}
                onClick={() => setFormacion(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="config-grupo">
          <span className="config-label">SISTEMA</span>
          <div className="config-botones">
            {SISTEMAS.map((s) => (
              <button
                key={s.id}
                className={s.id === sistema ? 'tab-activo' : ''}
                onClick={() => setSistema(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="tactica-acciones">
        <button onClick={autoCompletar}>AUTO ({formacion})</button>
        <button onClick={guardar} disabled={!valido} className={valido ? 'btn-jugar' : ''}>
          GUARDAR ALINEACIÓN
        </button>
        <span className="detalle" style={{ marginLeft: 'auto' }}>
          DEF {lineas.DEF}/{objetivo.DEF} · MED {lineas.MED}/{objetivo.MED} · DEL {lineas.DEL}/{objetivo.DEL}
        </span>
      </div>

      <div className="tactica-columnas">
        <div className="tactica-col">
          <div className="col-titulo">ONCE INICIAL</div>
          <table className="tabla-plantel">
            <thead>
              <tr><th>#</th><th>Nombre</th><th>Pos</th><th className="num">Med</th><th className="num">Cond</th></tr>
            </thead>
            <tbody>
              {onceSorted.map((j) => (
                <FilaJugador key={j.id} jugador={j} esOnce suspendido={esSuspendido(j)} onClick={() => toggleJugador(j)} />
              ))}
              {onceIds.length === 0 && (
                <tr><td colSpan={5} style={{ opacity: 0.5, textAlign: 'center' }}>vacío</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="tactica-col">
          <div className="col-titulo">BANCA</div>
          <table className="tabla-plantel">
            <thead>
              <tr><th>#</th><th>Nombre</th><th>Pos</th><th className="num">Med</th><th className="num">Cond</th></tr>
            </thead>
            <tbody>
              {bancaSorted.map((j) => (
                <FilaJugador key={j.id} jugador={j} esOnce={false} suspendido={esSuspendido(j)} onClick={() => toggleJugador(j)} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="detalle" style={{ padding: '4px 0' }}>
        Click para mover entre once inicial y banca. La columna Cond es la frescura semanal (0-100).
        El verdadero desgaste pasa durante el partido —los jóvenes y físicos aguantan los 90′, los
        veteranos se quedan sin piernas al final—, mirá la energía en vivo en la ventana de cambios.
        Necesitás exactamente 11 para guardar.
      </p>
    </div>
  );
}
