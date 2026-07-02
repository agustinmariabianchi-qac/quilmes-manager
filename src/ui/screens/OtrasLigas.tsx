// Pantalla "Otras Ligas" — dos solapas:
//  · ARGENTINA: las competiciones donde Quilmes NO juega (Primera/Nacional).
//  · EXTERIOR: drill-down región → liga → clubes → plantel de las 12+1 ligas
//    internacionales (consulta, sin partidos). PLAN-EXTERIOR.md Sesión 6.

import { useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { calcularTabla } from '../../engine/tournamentEngine';
import { listarEquiposExterior } from '../../engine/exteriorEngine';
import { crearRng } from '../../engine/rng';
import { calcularMedia } from '../../data/proceduralGen';
import { esEquipoExterior } from '../../domain/categorias';
import { NOMBRE_REGION, ORDEN_REGION, nombreLiga } from '../../domain/ligas';
import type { Competicion, Jugador, SaveGame } from '../../domain/types';
import type { FilaTabla } from '../../engine/tournamentEngine';

const mediaDe = (j: Jugador) => calcularMedia(j.posicion, j.atributos);

export default function OtrasLigas() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);
  const [tab, setTab] = useState<'argentina' | 'exterior'>('argentina');

  if (!save) return null;

  const quilmesId = save.clubJugador;
  const _club = save.equipos[quilmesId];
  const compQuilmes =
    (_club ? save.competiciones[_club.categoriaActual] : null) ??
    Object.values(save.competiciones).find((c) => c.equipos.includes(quilmesId));

  const otrasComps = Object.values(save.competiciones).filter(
    (c) => c.id !== compQuilmes?.id,
  );

  const nombre = (id: string) =>
    save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  const renderTablaComp = (comp: Competicion) => {
    const rng = crearRng('otras-ligas-tabla');
    const partidos = Object.values(save.partidos).filter(
      (p) => p.competicionId === comp.id,
    );
    const tabla = calcularTabla(comp, partidos, rng);

    const generalMap = new Map<string, FilaTabla>();
    for (const f of tabla) {
      const prev = generalMap.get(f.equipoId);
      if (!prev) {
        generalMap.set(f.equipoId, { ...f, zona: -1, posicion: 0 });
      } else {
        prev.puntos += f.puntos;
        prev.pj += f.pj;
        prev.pg += f.pg;
        prev.pe += f.pe;
        prev.pp += f.pp;
        prev.gf += f.gf;
        prev.gc += f.gc;
        prev.dg += f.dg;
      }
    }
    const general = Array.from(generalMap.values()).sort(
      (a, b) => b.puntos - a.puntos || b.dg - a.dg || b.gf - a.gf,
    );
    general.forEach((f, i) => (f.posicion = i + 1));

    const usarZonas = comp.formato === 'zonas' && comp.zonaEquipos && comp.zonaEquipos.length > 1;
    const zonas = usarZonas
      ? comp.zonaEquipos!.map((_, i) => tabla.filter((f) => f.zona === i))
      : null;

    return (
      <div key={comp.id} style={{ marginBottom: 24 }}>
        <div className="sub-header" style={{ marginTop: 8 }}>
          <span style={{ fontWeight: 'bold' }}>{comp.nombre} {comp.temporada}</span>
          <span style={{ fontSize: '0.8em', opacity: 0.6 }}>{comp.equipos.length} equipos</span>
        </div>

        {usarZonas && zonas ? (
          zonas.map((filas, zi) => (
            <div key={zi} className="standings-bloque">
              <div className="standings-titulo">ZONA {String.fromCharCode(65 + zi)}</div>
              <RenderFilas filas={filas} nombre={nombre} />
            </div>
          ))
        ) : (
          <div className="standings-bloque">
            <RenderFilas filas={general} nombre={nombre} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>OTRAS LIGAS</span>
        <span style={{ fontSize: '0.8em', opacity: 0.6 }}>
          {compQuilmes ? `Vos jugás en ${compQuilmes.nombre}` : ''}
        </span>
      </div>

      <div className="mercado-tabs">
        <button
          className={tab === 'argentina' ? 'tab-activo' : ''}
          onClick={() => setTab('argentina')}
        >
          ARGENTINA
        </button>
        <button
          className={tab === 'exterior' ? 'tab-activo' : ''}
          onClick={() => setTab('exterior')}
        >
          EXTERIOR
        </button>
      </div>

      {tab === 'argentina' ? (
        otrasComps.length === 0 ? (
          <p style={{ padding: 16, opacity: 0.5 }}>No hay otras competiciones cargadas.</p>
        ) : (
          otrasComps.map(renderTablaComp)
        )
      ) : (
        <VistaExterior save={save} />
      )}
    </div>
  );
}

// ── Vista EXTERIOR: región → liga → clubes → plantel ──────────────────────────

function VistaExterior({ save }: { save: SaveGame }) {
  const [region, setRegion] = useState<string | null>(null);
  const [liga, setLiga] = useState<string | null>(null);
  const [clubId, setClubId] = useState<string | null>(null);

  // Regiones disponibles (con cantidad de clubes), en orden fijo.
  const clubesPorRegion = new Map<string, number>();
  const ligasPorRegion = new Map<string, Map<string, number>>();
  for (const eq of Object.values(save.equipos)) {
    if (!esEquipoExterior(eq.categoriaActual) || !eq.region || !eq.liga) continue;
    clubesPorRegion.set(eq.region, (clubesPorRegion.get(eq.region) ?? 0) + 1);
    const ligas = ligasPorRegion.get(eq.region) ?? new Map<string, number>();
    ligas.set(eq.liga, (ligas.get(eq.liga) ?? 0) + 1);
    ligasPorRegion.set(eq.region, ligas);
  }
  const regiones = ORDEN_REGION.filter((r) => clubesPorRegion.has(r));

  const volver = (nivel: 'region' | 'liga') => {
    if (nivel === 'region') {
      setRegion(null);
      setLiga(null);
      setClubId(null);
    } else {
      setLiga(null);
      setClubId(null);
    }
  };

  // Nivel 3: plantel de un club.
  if (clubId) {
    const club = save.equipos[clubId];
    const plantel = (club?.jugadores ?? [])
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j))
      .sort((a, b) => mediaDe(b) - mediaDe(a));
    return (
      <div>
        <div className="sub-header" style={{ marginTop: 8 }}>
          <button onClick={() => setClubId(null)}>&lt; {nombreLiga(liga ?? undefined)}</button>
          <span style={{ fontWeight: 'bold' }}>{club?.nombre ?? clubId}</span>
        </div>
        <div className="standings-bloque">
          <table className="tabla-posiciones">
            <thead>
              <tr>
                <th>Jugador</th>
                <th>Pos</th>
                <th className="num">Edad</th>
                <th className="num">Nac</th>
                <th className="num">Media</th>
                <th className="num">Valor</th>
              </tr>
            </thead>
            <tbody>
              {plantel.map((j) => (
                <tr key={j.id}>
                  <td className="nombre">{j.nombre}</td>
                  <td>{j.posicion}</td>
                  <td className="num">{j.edad}</td>
                  <td className="num">{j.nacionalidad}</td>
                  <td className="num pts">{mediaDe(j)}</td>
                  <td className="num">${j.valorMercado.toLocaleString('es-AR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Nivel 2: clubes de una liga.
  if (region && liga) {
    const clubes = listarEquiposExterior(save, liga, mediaDe);
    const campeones = [...(save.campeonesHistoricos ?? [])]
      .filter((c) => c.competicionId === `exterior-${liga}`)
      .sort((a, b) => b.temporada - a.temporada)
      .slice(0, 3);
    return (
      <div>
        <div className="sub-header" style={{ marginTop: 8 }}>
          <button onClick={() => volver('liga')}>&lt; {NOMBRE_REGION[region] ?? region}</button>
          <span style={{ fontWeight: 'bold' }}>{nombreLiga(liga)}</span>
          <span style={{ fontSize: '0.8em', opacity: 0.6 }}>{clubes.length} clubes</span>
        </div>
        {campeones.length > 0 && (
          <p style={{ padding: '4px 8px', fontSize: '0.8em', opacity: 0.7 }}>
            Últimos campeones:{' '}
            {campeones
              .map((c) => `${c.temporada} ${save.equipos[c.equipoId]?.nombreCorto ?? c.equipoId}`)
              .join(' · ')}
          </p>
        )}
        <div className="standings-bloque">
          <table className="tabla-posiciones">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Club</th>
                <th className="num">Media</th>
                <th>Figura</th>
                <th className="num">Valor plantel</th>
              </tr>
            </thead>
            <tbody>
              {clubes.map((c, i) => (
                <tr
                  key={c.equipoId}
                  onClick={() => setClubId(c.equipoId)}
                  style={{ cursor: 'pointer' }}
                >
                  <td className="num">{i + 1}</td>
                  <td className="nombre">{save.equipos[c.equipoId]?.nombreCorto ?? c.equipoId}</td>
                  <td className="num pts">{c.media}</td>
                  <td className="nombre">
                    {c.figura ? `${c.figura.nombre} (${mediaDe(c.figura)})` : '—'}
                  </td>
                  <td className="num">${c.valorTotal.toLocaleString('es-AR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Nivel 1: ligas de una región.
  if (region) {
    const ligas = [...(ligasPorRegion.get(region)?.entries() ?? [])].sort((a, b) =>
      nombreLiga(a[0]).localeCompare(nombreLiga(b[0])),
    );
    return (
      <div>
        <div className="sub-header" style={{ marginTop: 8 }}>
          <button onClick={() => volver('region')}>&lt; REGIONES</button>
          <span style={{ fontWeight: 'bold' }}>{NOMBRE_REGION[region] ?? region}</span>
        </div>
        <div className="standings-bloque">
          <table className="tabla-posiciones">
            <thead>
              <tr>
                <th>Liga</th>
                <th className="num">Clubes</th>
              </tr>
            </thead>
            <tbody>
              {ligas.map(([slug, count]) => (
                <tr key={slug} onClick={() => setLiga(slug)} style={{ cursor: 'pointer' }}>
                  <td className="nombre">{nombreLiga(slug)}</td>
                  <td className="num">{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Nivel 0: regiones.
  return (
    <div className="standings-bloque" style={{ marginTop: 8 }}>
      <table className="tabla-posiciones">
        <thead>
          <tr>
            <th>Región</th>
            <th className="num">Ligas</th>
            <th className="num">Clubes</th>
          </tr>
        </thead>
        <tbody>
          {regiones.map((r) => (
            <tr key={r} onClick={() => setRegion(r)} style={{ cursor: 'pointer' }}>
              <td className="nombre">{NOMBRE_REGION[r] ?? r}</td>
              <td className="num">{ligasPorRegion.get(r)?.size ?? 0}</td>
              <td className="num">{clubesPorRegion.get(r) ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RenderFilas({
  filas,
  nombre,
}: {
  filas: FilaTabla[];
  nombre: (id: string) => string;
}) {
  return (
    <table className="tabla-posiciones">
      <thead>
        <tr>
          <th className="num">#</th>
          <th>Equipo</th>
          <th className="num">PJ</th>
          <th className="num">PG</th>
          <th className="num">PE</th>
          <th className="num">PP</th>
          <th className="num">GF</th>
          <th className="num">GC</th>
          <th className="num">DG</th>
          <th className="num">PTS</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.equipoId}>
            <td className="num">{f.posicion}</td>
            <td className="nombre">{nombre(f.equipoId)}</td>
            <td className="num">{f.pj}</td>
            <td className="num">{f.pg}</td>
            <td className="num">{f.pe}</td>
            <td className="num">{f.pp}</td>
            <td className="num">{f.gf}</td>
            <td className="num">{f.gc}</td>
            <td className="num">{f.dg > 0 ? '+' : ''}{f.dg}</td>
            <td className="num pts">{f.puntos}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
