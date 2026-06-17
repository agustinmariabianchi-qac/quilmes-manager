// Pantalla Fixture — GDD §10 Fase 4.
// Lista de partidos agrupados por jornada. Destaca Quilmes y permite ver relato.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import type { Partido } from '../../domain/types';

export default function Fixture() {
  const save = useGameStore((s) => s.save);
  const { irA, setPartidoActual } = useUiStore();

  if (!save) return null;

  const _club = save.equipos[save.clubJugador];
  const comp =
    (_club ? save.competiciones[_club.categoriaActual] : null) ??
    Object.values(save.competiciones).find((c) => c.equipos.includes(save.clubJugador)) ??
    Object.values(save.competiciones)[0];
  if (!comp) return <div className="pantalla-inner"><button onClick={() => irA('escritorio')}>&lt; VOLVER</button><p>Sin competición cargada.</p></div>;

  const quilmesId = save.clubJugador;
  const partidos = Object.values(save.partidos)
    .filter((p) => p.competicionId === comp.id)
    .sort((a, b) => a.fecha - b.fecha || a.id.localeCompare(b.id));

  const maxJornada = partidos.reduce((m, p) => Math.max(m, p.fecha), 0);

  const porJornada: Record<number, Partido[]> = {};
  for (const p of partidos) {
    (porJornada[p.fecha] ??= []).push(p);
  }

  const verPartido = (id: string) => {
    setPartidoActual(id);
    irA('partido');
  };

  const nombre = (id: string) =>
    save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  const renderPartido = (p: Partido) => {
    const esQuilmes = p.localId === quilmesId || p.visitanteId === quilmesId;
    return (
      <div
        key={p.id}
        className={`fixture-partido ${esQuilmes ? 'partido-quilmes' : ''} ${p.jugado ? 'partido-jugado' : ''}`}
        onClick={p.jugado ? () => verPartido(p.id) : undefined}
        title={p.jugado ? 'Ver relato' : undefined}
        style={{ cursor: p.jugado ? 'pointer' : 'default' }}
      >
        <span className="eq-local">{nombre(p.localId)}</span>
        <span className="resultado-fixture">
          {p.jugado ? `${p.golesLocal} — ${p.golesVisitante}` : 'vs'}
        </span>
        <span className="eq-visit">{nombre(p.visitanteId)}</span>
      </div>
    );
  };

  const renderJornadas = (ps: Partido[]) => {
    const pj: Record<number, Partido[]> = {};
    for (const p of ps) (pj[p.fecha] ??= []).push(p);
    const jornadas = Object.keys(pj).map(Number).sort((a, b) => a - b);
    return jornadas.map((jornada) => {
      const lista = pj[jornada];
      const esActual = jornada === save.jornadaActual + 1;
      const esJugada = lista.every((p) => p.jugado);
      return (
        <div key={jornada} className={`fixture-jornada ${esActual ? 'jornada-actual' : ''}`}>
          <div className="jornada-titulo">
            Jornada {jornada}
            {esActual && <span className="badge-proxima"> PRÓXIMA</span>}
            {esJugada && !esActual && <span className="badge-jugada"> ✓</span>}
          </div>
          {lista.map(renderPartido)}
        </div>
      );
    });
  };

  // Para el formato apertura-clausura: seccionar por subTorneo
  if (comp.formato === 'apertura-clausura') {
    const SECCIONES: { key: string; label: string }[] = [
      { key: 'apertura', label: 'APERTURA — Fase de Zonas' },
      { key: 'playoff-apertura', label: 'APERTURA — Playoff' },
      { key: 'clausura', label: 'CLAUSURA — Fase de Zonas' },
      { key: 'playoff-clausura', label: 'CLAUSURA — Playoff' },
    ];
    return (
      <div className="pantalla-inner">
        <div className="sub-header">
          <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
          <span>FIXTURE — {comp.nombre} {comp.temporada}</span>
          <span className="detalle">J{save.jornadaActual}</span>
        </div>
        <div className="fixture-lista">
          {SECCIONES.map(({ key, label }) => {
            const ps = partidos.filter((p) => p.subTorneo === key);
            if (ps.length === 0) return null;
            return (
              <div key={key}>
                <div className="fixture-seccion-header">{label}</div>
                {renderJornadas(ps)}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>FIXTURE — {comp.nombre} {comp.temporada}</span>
        <span className="detalle">{maxJornada} jornadas</span>
      </div>

      <div className="fixture-lista">
        {Array.from({ length: maxJornada }, (_, i) => i + 1).map((jornada) => {
          const ps = porJornada[jornada] ?? [];
          const esActual = jornada === save.jornadaActual + 1;
          const esJugada = ps.length > 0 && ps.every((p) => p.jugado);
          return (
            <div
              key={jornada}
              className={`fixture-jornada ${esActual ? 'jornada-actual' : ''}`}
            >
              <div className="jornada-titulo">
                Jornada {jornada}
                {esActual && <span className="badge-proxima"> PRÓXIMA</span>}
                {esJugada && !esActual && <span className="badge-jugada"> ✓</span>}
              </div>
              {ps.map(renderPartido)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
