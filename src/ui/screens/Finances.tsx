// Pantalla Finanzas — GDD §10 Fase 5.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import {
  calcularSueldosSemana,
  calcularIngresosSocios,
  calcularIngresosJornada,
  asistenciaPorHumor,
} from '../../engine/financeEngine';
import { calcularMedia } from '../../data/proceduralGen';
import { relacionAfa, relacionHinchada } from '../../engine/eventEngine';
// El texto cualitativo de la relación con la AFA vive en el afaEngine: el número
// nunca se muestra (opaco, como la bruja) y la sala de prensa usa la misma escala.
import { etiquetaRelacionAfa, etiquetaRelacionHinchada } from '../../engine/afaEngine';
import type { Jugador } from '../../domain/types';

export default function Finances() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const club = save.equipos[save.clubJugador];
  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j));

  const sueldosSemana = calcularSueldosSemana(save.jugadores, club.jugadores);
  const ingresosSocios = calcularIngresosSocios(club);
  // Taquilla estimada: se recauda en ~50 % de las jornadas (cuando Quilmes es
  // local) y la llena —o la vacía— el humor de la tribuna con el DT.
  const asistencia = asistenciaPorHumor(relacionHinchada(save));
  const taquillaEstimada = Math.round(calcularIngresosJornada(club, true, asistencia) * 0.5);
  const ingresosTotalesEstimados = ingresosSocios + taquillaEstimada;

  const top5 = [...plantel]
    .sort((a, b) => b.contrato.salarioSemanal - a.contrato.salarioSemanal)
    .slice(0, 5);

  const etiquetaAfa = etiquetaRelacionAfa(relacionAfa(save));
  const etiquetaHinchada = etiquetaRelacionHinchada(relacionHinchada(save));

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>FINANZAS — {club.nombreCorto}</span>
        <span>T.{save.temporadaActual} J.{save.jornadaActual}</span>
      </div>

      <div className="finanzas-cards">
        <div className="finanzas-card">
          <span className="fin-label">PRESUPUESTO ACTUAL</span>
          <span className="fin-valor positivo">
            ${club.presupuesto.toLocaleString('es-AR')}
          </span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">SUELDOS SEMANALES</span>
          <span className="fin-valor negativo">
            -${sueldosSemana.toLocaleString('es-AR')}
          </span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">SOCIOS / SPONSORS / TV</span>
          <span className="fin-valor positivo">
            +${ingresosSocios.toLocaleString('es-AR')}/sem
          </span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">TAQUILLA (est. 50% local)</span>
          <span className="fin-valor positivo">
            +${taquillaEstimada.toLocaleString('es-AR')}/jorn.
          </span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">BALANCE ESTIMADO/SEM.</span>
          <span className="fin-valor" style={{ color: ingresosTotalesEstimados - sueldosSemana >= 0 ? '#6fcf6f' : '#f08080' }}>
            {ingresosTotalesEstimados - sueldosSemana >= 0 ? '+' : ''}
            ${(ingresosTotalesEstimados - sueldosSemana).toLocaleString('es-AR')}
          </span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">RELACIÓN CON LA AFA</span>
          <span className="fin-valor">{etiquetaAfa}</span>
        </div>
        <div className="finanzas-card">
          <span className="fin-label">LA HINCHADA (ASIST. {asistencia}%)</span>
          <span className="fin-valor">{etiquetaHinchada}</span>
        </div>
      </div>

      <div className="sub-header" style={{ marginTop: 10 }}>
        <span>TOP 5 SUELDOS DEL PLANTEL</span>
      </div>

      <table className="tabla-plantel">
        <thead>
          <tr>
            <th>#</th>
            <th>Nombre</th>
            <th>Pos</th>
            <th className="num">Edad</th>
            <th className="num">Media</th>
            <th className="num">Sueldo/sem</th>
            <th className="num">Vence</th>
          </tr>
        </thead>
        <tbody>
          {top5.map((j) => (
            <tr key={j.id}>
              <td className="num">{j.dorsal}</td>
              <td className="nombre">{j.nombre}</td>
              <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
              <td className="num">{j.edad}</td>
              <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
              <td className="num" style={{ color: '#f08080' }}>
                ${j.contrato.salarioSemanal.toLocaleString('es-AR')}
              </td>
              <td className="num">{j.contrato.expiraTemporada}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
