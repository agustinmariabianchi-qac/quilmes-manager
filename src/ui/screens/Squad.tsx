// Pantalla Plantel — GDD §10 Fase 4.

import { Fragment, useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularMedia } from '../../data/proceduralGen';
import { calcularSalarioRenovacion } from '../../engine/financeEngine';
import { formaDe, UMBRAL_RACHA, UMBRAL_FRIO } from '../../engine/formaEngine';
import { personalidadDe } from '../../engine/vestuarioEngine';
import type { Jugador, Personalidad } from '../../domain/types';

const POS_ORDEN = { ARQ: 0, DEF: 1, MED: 2, DEL: 3 };

/** Marca de personalidad en el plantel (el profesional no lleva ninguna). */
const MARCA_PERSONALIDAD: Record<Personalidad, { icono: string; titulo: string }> = {
  profesional: { icono: '', titulo: '' },
  lider: { icono: ' 🎖️', titulo: 'Referente: ordena el vestuario' },
  fiestero: { icono: ' 🍻', titulo: 'Fiestero: alguna se manda' },
  conflictivo: { icono: ' 🧨', titulo: 'Conflictivo: prende fuego el vestuario' },
};

function estadoJugador(j: Jugador): string {
  if (j.lesionado.activa) return `${j.lesionado.semanasRestantes}sem lesion`;
  if (j.condicionFisica < 50) return 'cansado';
  return '';
}

/** 🔥 en racha (forma >= 85), ❄️ en frío (forma <= 20), nada en el medio. */
function iconoForma(forma: number): string {
  if (forma >= UMBRAL_RACHA) return ' 🔥';
  if (forma <= UMBRAL_FRIO) return ' ❄️';
  return '';
}

export default function Squad() {
  const save = useGameStore((s) => s.save);
  const renovarContrato = useGameStore((s) => s.renovarContrato);
  const irA = useUiStore((s) => s.irA);
  const [renovando, setRenovando] = useState<string | null>(null);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const temporada = save.temporadaActual;
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) =>
      POS_ORDEN[a.posicion] - POS_ORDEN[b.posicion] || a.dorsal - b.dorsal,
    );

  function colorContrato(vence: number): string {
    if (vence <= temporada) return '#e05555';
    if (vence <= temporada + 1) return '#f0a040';
    return '';
  }

  function handleRenovar(jugadorId: string, anios: number) {
    renovarContrato(jugadorId, anios);
    setRenovando(null);
  }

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
            <th className="num">Forma</th>
            <th className="num">Cond</th>
            <th>Estado</th>
            <th className="num">PJ</th>
            <th className="num">Goles</th>
            <th className="num">Asist</th>
            <th className="num">Contrato</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {plantel.map((j) => {
            const esRenovando = renovando === j.id;
            const nuevoSueldo = calcularSalarioRenovacion(j.contrato.salarioSemanal);
            const alertaContrato = colorContrato(j.contrato.expiraTemporada);
            const marca = MARCA_PERSONALIDAD[personalidadDe(save.seed, j)];
            const titulos = [
              j.leyenda ? 'Leyenda: potencia a todo el equipo en cancha' : '',
              marca.titulo,
              j.transferible ? 'En la lista de transferibles' : '',
              j.enConflicto ? 'Enojado con el cuerpo técnico' : '',
            ].filter(Boolean);
            return (
              <Fragment key={j.id}>
                <tr className={j.lesionado.activa ? 'fila-lesionado' : ''}>
                  <td className="num">{j.dorsal}</td>
                  <td className="nombre" title={titulos.length > 0 ? titulos.join(' · ') : undefined}>
                    {j.leyenda ? '⭐ ' : ''}{j.nombre}{marca.icono}
                    {j.transferible ? ' 💸' : ''}{j.enConflicto ? ' ⚡' : ''}
                  </td>
                  <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
                  <td className="num">{j.edad}</td>
                  <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
                  <td className="num">{j.moral}</td>
                  <td className="num" title="Racha anímica: sube con goles, asistencias, vallas y victorias">
                    {formaDe(j)}{iconoForma(formaDe(j))}
                  </td>
                  <td className="num">{Math.round(j.condicionFisica)}</td>
                  <td>{estadoJugador(j)}</td>
                  <td className="num">{j.statsTemporada.partidos}</td>
                  <td className="num">{j.statsTemporada.goles}</td>
                  <td className="num">{j.statsTemporada.asistencias}</td>
                  <td className="num" style={{ color: alertaContrato || undefined }}>
                    {j.contrato.expiraTemporada}
                    {alertaContrato ? ' ⚠' : ''}
                  </td>
                  <td>
                    {j.contrato.expiraTemporada <= temporada + 1 && !esRenovando && (
                      <button
                        onClick={() => setRenovando(j.id)}
                        style={{
                          fontSize: '0.7em',
                          padding: '2px 6px',
                          background: 'var(--celeste)',
                          border: 'none',
                          color: '#000',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          letterSpacing: '1px',
                        }}
                      >
                        RENOVAR
                      </button>
                    )}
                    {esRenovando && (
                      <button
                        onClick={() => setRenovando(null)}
                        style={{
                          fontSize: '0.7em',
                          padding: '2px 6px',
                          background: 'none',
                          border: '1px solid var(--gris-ventana)',
                          color: 'var(--blanco)',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        X
                      </button>
                    )}
                  </td>
                </tr>
                {esRenovando && (
                  <tr style={{ background: 'var(--fondo-panel)' }}>
                    <td colSpan={14} style={{ padding: '8px 12px' }}>
                      <span style={{ fontSize: '0.8em', color: 'var(--gris-texto)' }}>
                        {j.nombre} pide{' '}
                        <strong style={{ color: 'var(--celeste)' }}>
                          ${nuevoSueldo.toLocaleString('es-AR')}/sem
                        </strong>
                        {' '}(+12% sobre ${j.contrato.salarioSemanal.toLocaleString('es-AR')}). Elegí duración:
                      </span>
                      {[1, 2, 3].map((a) => (
                        <button
                          key={a}
                          onClick={() => handleRenovar(j.id, a)}
                          style={{
                            marginLeft: 8,
                            fontSize: '0.75em',
                            padding: '3px 10px',
                            background: 'none',
                            border: '1px solid var(--celeste)',
                            color: 'var(--celeste)',
                            cursor: 'pointer',
                            fontFamily: 'inherit',
                            letterSpacing: '1px',
                          }}
                        >
                          {a} {a === 1 ? 'AÑO' : 'AÑOS'} (hasta {temporada + a})
                        </button>
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
