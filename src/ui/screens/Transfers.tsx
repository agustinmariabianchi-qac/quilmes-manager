// Pantalla Mercado de pases — GDD §10 Fase 5.

import { useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import {
  generarOfertasIA,
  buscarJugadoresDisponibles,
  listarMercadoPrimera,
  type OfertaIA,
} from '../../engine/transferEngine';
import { estaEnVentana, etiquetaVentana } from '../../engine/aiTransferEngine';
import {
  listarMercadoExterior,
  probabilidadAceptacion,
  disposicionCualitativa,
} from '../../engine/exteriorEngine';
import { crearRng } from '../../engine/rng';
import { calcularMedia } from '../../data/proceduralGen';
import type { Jugador, Posicion } from '../../domain/types';

type Seccion = 'vender' | 'comprar' | 'ofertas' | 'exterior';
type FiltroPos = 'TODOS' | Posicion;
type FuenteCompra = 'nacional' | 'primera';
type OrdenLista = 'media' | 'valor-desc' | 'valor-asc';

const FILTROS: FiltroPos[] = ['TODOS', 'ARQ', 'DEF', 'MED', 'DEL'];

const ORDENES: { id: OrdenLista; etiqueta: string }[] = [
  { id: 'media', etiqueta: 'MEDIA ↓' },
  { id: 'valor-desc', etiqueta: 'VALOR ↓' },
  { id: 'valor-asc', etiqueta: 'VALOR ↑' },
];

function ordenarLista(
  lista: { jugador: Jugador; equipoActualId: string }[],
  orden: OrdenLista,
): { jugador: Jugador; equipoActualId: string }[] {
  const media = (j: Jugador) => calcularMedia(j.posicion, j.atributos);
  return [...lista].sort((a, b) => {
    if (orden === 'media') return media(b.jugador) - media(a.jugador);
    if (orden === 'valor-desc') return b.jugador.valorMercado - a.jugador.valorMercado;
    return a.jugador.valorMercado - b.jugador.valorMercado;
  });
}

/** Código de 3 letras por liga del exterior, a falta de país por club (bandera simplificada). */
const CODIGO_LIGA: Record<string, string> = {
  'premier-league': 'ENG',
  laliga: 'ESP',
  'serie-a': 'ITA',
  bundesliga: 'GER',
  'ligue-1': 'FRA',
  'liga-portugal': 'POR',
  eredivisie: 'NED',
  'saudi-league': 'KSA',
  'k-league': 'KOR',
  csl: 'CHN',
  libertadores: 'CONM',
  sudamericana: 'CONM',
  'libertadores-brasil': 'BRA',
  mls: 'USA',
};

const REGIONES = ['sudamerica', 'europa', 'norteamerica', 'asia'] as const;

export default function Transfers() {
  const save = useGameStore((s) => s.save);
  const realizarTransferencia = useGameStore((s) => s.realizarTransferencia);
  const intentarFichajeExterior = useGameStore((s) => s.intentarFichajeExterior);
  const irA = useUiStore((s) => s.irA);

  const [seccion, setSeccion] = useState<Seccion>('vender');
  const [ofertas, setOfertas] = useState<OfertaIA[]>([]);
  const [ofertasConsultadas, setOfertasConsultadas] = useState(false);
  const [filtroPos, setFiltroPos] = useState<FiltroPos>('TODOS');
  const [fuenteCompra, setFuenteCompra] = useState<FuenteCompra>('nacional');
  const [filtroRegion, setFiltroRegion] = useState<string>('TODOS');
  const [filtroLiga, setFiltroLiga] = useState<string>('TODOS');
  const [filtroClub, setFiltroClub] = useState<string>('TODOS');
  const [orden, setOrden] = useState<OrdenLista>('media');
  const [mensaje, setMensaje] = useState('');

  if (!save) return null;

  const quilmesId = save.clubJugador;
  const club = save.equipos[quilmesId];
  const ventanaAbierta = estaEnVentana(save.jornadaActual);
  const etiqueta = etiquetaVentana(save.jornadaActual);

  const plantel = club.jugadores
    .map((id) => save.jugadores[id])
    .filter((j): j is Jugador => Boolean(j))
    .sort((a, b) => b.valorMercado - a.valorMercado);

  const handleEscucharOfertas = () => {
    const rng = crearRng(`${save.seed}:ofertas:${save.jornadaActual}`);
    const nuevas = generarOfertasIA(save, rng);
    setOfertas(nuevas);
    setOfertasConsultadas(true);
    setSeccion('ofertas');
    setMensaje(
      nuevas.length === 0
        ? 'Ningún club presentó ofertas esta jornada.'
        : `${nuevas.length} oferta(s) recibida(s).`,
    );
  };

  const handleAceptar = (oferta: OfertaIA) => {
    if (!ventanaAbierta) {
      setMensaje('El mercado está cerrado, no se puede aceptar la oferta.');
      return;
    }
    const j = save.jugadores[oferta.jugadorId];
    realizarTransferencia(oferta.jugadorId, quilmesId, oferta.equipoOfertanteId, oferta.monto);
    setOfertas((prev) => prev.filter((o) => o.jugadorId !== oferta.jugadorId));
    setMensaje(
      `${j?.nombre ?? 'Jugador'} vendido por $${oferta.monto.toLocaleString('es-AR')}.`,
    );
  };

  const handleRechazar = (oferta: OfertaIA) => {
    setOfertas((prev) => prev.filter((o) => o.jugadorId !== oferta.jugadorId));
    const j = save.jugadores[oferta.jugadorId];
    setMensaje(`Oferta rechazada por ${j?.nombre ?? 'el jugador'}.`);
  };

  const handleFichar = (jugadorId: string, equipoActualId: string, monto: number) => {
    const j = save.jugadores[jugadorId];
    if (club.presupuesto < monto) {
      setMensaje('Presupuesto insuficiente.');
      return;
    }
    realizarTransferencia(jugadorId, equipoActualId, quilmesId, monto);
    setMensaje(
      `${j?.nombre ?? 'Jugador'} fichado por $${monto.toLocaleString('es-AR')}.`,
    );
  };

  const handleFicharExterior = (jugadorId: string) => {
    const resultado = intentarFichajeExterior(jugadorId);
    setMensaje(resultado.motivo);
  };

  const listaCompra =
    fuenteCompra === 'primera'
      ? listarMercadoPrimera(save)
      : buscarJugadoresDisponibles(save, club.presupuesto);
  const disponiblesFiltrados = ordenarLista(
    listaCompra
      .filter((d) => filtroPos === 'TODOS' || d.jugador.posicion === filtroPos)
      .filter((d) => filtroClub === 'TODOS' || d.equipoActualId === filtroClub),
    orden,
  );

  const ligasDisponibles = Array.from(
    new Set(
      Object.values(save.equipos)
        .filter((e) => (filtroRegion === 'TODOS' ? Boolean(e.liga) : e.region === filtroRegion))
        .map((e) => e.liga)
        .filter((l): l is string => Boolean(l)),
    ),
  ).sort();

  const listaExterior = ordenarLista(
    listarMercadoExterior(save, {
      region: filtroRegion === 'TODOS' ? undefined : filtroRegion,
      liga: filtroLiga === 'TODOS' ? undefined : filtroLiga,
      posicion: filtroPos === 'TODOS' ? undefined : filtroPos,
    }).filter((d) => filtroClub === 'TODOS' || d.equipoActualId === filtroClub),
    orden,
  );

  // Clubes elegibles para el filtro CLUB según la sección/fuente activa.
  const clubesFiltrables = (
    seccion === 'exterior'
      ? Object.values(save.equipos).filter(
          (e) =>
            Boolean(e.liga) &&
            (filtroRegion === 'TODOS' || e.region === filtroRegion) &&
            (filtroLiga === 'TODOS' || e.liga === filtroLiga),
        )
      : seccion === 'comprar' && fuenteCompra === 'primera'
        ? Object.values(save.equipos).filter((e) =>
            e.categoriaActual.startsWith('primera-division'),
          )
        : Object.values(save.equipos).filter(
            (e) => e.categoriaActual.startsWith('primera-nacional') && e.id !== quilmesId,
          )
  ).sort((a, b) => (a.nombreCorto ?? a.nombre).localeCompare(b.nombreCorto ?? b.nombre));

  const nombreEquipo = (id: string) =>
    save.equipos[id]?.nombreCorto ?? save.equipos[id]?.nombre ?? id;

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>MERCADO DE PASES</span>
        <span>${club.presupuesto.toLocaleString('es-AR')}</span>
      </div>

      <div
        className="mercado-ventana"
        style={{
          padding: '6px 12px',
          fontSize: 11,
          background: ventanaAbierta ? 'rgba(0,128,0,0.15)' : 'rgba(128,0,0,0.15)',
          borderBottom: `1px solid ${ventanaAbierta ? '#2a6a2a' : '#6a2a2a'}`,
          color: ventanaAbierta ? '#80e080' : '#e08080',
        }}
      >
        {ventanaAbierta ? '🟢' : '🔴'} {etiqueta}
      </div>

      <div className="mercado-tabs">
        <button
          className={seccion === 'vender' ? 'tab-activo' : ''}
          onClick={() => setSeccion('vender')}
          disabled={!ventanaAbierta}
          title={!ventanaAbierta ? 'El mercado está cerrado' : undefined}
        >
          VENDER
        </button>
        <button
          className={seccion === 'comprar' ? 'tab-activo' : ''}
          onClick={() => setSeccion('comprar')}
          disabled={!ventanaAbierta}
          title={!ventanaAbierta ? 'El mercado está cerrado' : undefined}
        >
          COMPRAR
        </button>
        <button
          className={seccion === 'ofertas' ? 'tab-activo' : ''}
          onClick={() => setSeccion('ofertas')}
          disabled={!ventanaAbierta}
          title={!ventanaAbierta ? 'El mercado está cerrado' : undefined}
        >
          OFERTAS RECIBIDAS{ofertas.length > 0 ? ` (${ofertas.length})` : ''}
        </button>
        <button
          className={seccion === 'exterior' ? 'tab-activo' : ''}
          onClick={() => setSeccion('exterior')}
          disabled={!ventanaAbierta}
          title={!ventanaAbierta ? 'El mercado está cerrado' : undefined}
        >
          EXTERIOR
        </button>
      </div>

      {mensaje && <div className="mercado-mensaje">{mensaje}</div>}

      {/* ── VENDER ─────────────────────────────────────────────────────────── */}
      {seccion === 'vender' && (
        <>
          <div className="mercado-accion-bar">
            <button
              onClick={handleEscucharOfertas}
              disabled={!ventanaAbierta}
              title={!ventanaAbierta ? 'El mercado está cerrado' : undefined}
            >
              ESCUCHAR OFERTAS
            </button>
          </div>
          <table className="tabla-plantel">
            <thead>
              <tr>
                <th>#</th>
                <th>Nombre</th>
                <th>Pos</th>
                <th className="num">Edad</th>
                <th className="num">Media</th>
                <th className="num">Valor mercado</th>
                <th className="num">Sueldo/sem</th>
              </tr>
            </thead>
            <tbody>
              {plantel.map((j) => (
                <tr key={j.id} className={j.lesionado.activa ? 'fila-lesionado' : ''}>
                  <td className="num">{j.dorsal}</td>
                  <td
                    className="nombre"
                    title={
                      j.transferible
                        ? 'En la lista de transferibles: los clubes preguntan más, pero ofrecen menos'
                        : undefined
                    }
                  >
                    {j.nombre}{j.transferible ? ' 💸' : ''}
                  </td>
                  <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
                  <td className="num">{j.edad}</td>
                  <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
                  <td className="num" style={{ color: '#80e080' }}>
                    ${j.valorMercado.toLocaleString('es-AR')}
                  </td>
                  <td className="num">
                    ${j.contrato.salarioSemanal.toLocaleString('es-AR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {/* ── COMPRAR ────────────────────────────────────────────────────────── */}
      {seccion === 'comprar' && (
        <>
          <div className="mercado-filtros">
            <span className="filtro-label">MERCADO:</span>
            <button
              className={fuenteCompra === 'nacional' ? 'tab-activo' : ''}
              onClick={() => {
                setFuenteCompra('nacional');
                setFiltroClub('TODOS');
              }}
            >
              NACIONAL
            </button>
            <button
              className={fuenteCompra === 'primera' ? 'tab-activo' : ''}
              onClick={() => {
                setFuenteCompra('primera');
                setFiltroClub('TODOS');
              }}
            >
              PRIMERA
            </button>
          </div>
          {fuenteCompra === 'primera' && (
            <div className="mercado-nota-primera">
              Jugadores de Primera (identidad real). Son caros: tu presupuesto rara vez
              alcanza, solo para algún caso puntual.
            </div>
          )}
          <div className="mercado-filtros">
            <span className="filtro-label">POSICIÓN:</span>
            {FILTROS.map((pos) => (
              <button
                key={pos}
                className={filtroPos === pos ? 'tab-activo' : ''}
                onClick={() => setFiltroPos(pos)}
              >
                {pos}
              </button>
            ))}
            <span style={{ marginLeft: 'auto', opacity: 0.6, fontSize: 11 }}>
              {disponiblesFiltrados.length} disponibles
            </span>
          </div>
          <div className="mercado-filtros">
            <span className="filtro-label">ORDEN:</span>
            {ORDENES.map((o) => (
              <button
                key={o.id}
                className={orden === o.id ? 'tab-activo' : ''}
                onClick={() => setOrden(o.id)}
              >
                {o.etiqueta}
              </button>
            ))}
            <span className="filtro-label" style={{ marginLeft: 12 }}>CLUB:</span>
            <select value={filtroClub} onChange={(e) => setFiltroClub(e.target.value)}>
              <option value="TODOS">TODOS</option>
              {clubesFiltrables.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombreCorto ?? e.nombre}
                </option>
              ))}
            </select>
          </div>
          <div style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 260px)' }}>
            <table className="tabla-plantel">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Pos</th>
                  <th className="num">Edad</th>
                  <th className="num">Media</th>
                  <th className="num">Valor</th>
                  <th>Equipo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {disponiblesFiltrados.slice(0, 60).map(({ jugador: j, equipoActualId }) => (
                  <tr key={j.id}>
                    <td className="nombre">{j.nombre}</td>
                    <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
                    <td className="num">{j.edad}</td>
                    <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
                    <td className="num" style={{ color: '#80e080' }}>
                      ${j.valorMercado.toLocaleString('es-AR')}
                    </td>
                    <td style={{ fontSize: 11, opacity: 0.75 }}>
                      {nombreEquipo(equipoActualId)}
                    </td>
                    <td>
                      <button
                        className="btn-ver"
                        disabled={club.presupuesto < j.valorMercado}
                        onClick={() =>
                          handleFichar(j.id, equipoActualId, j.valorMercado)
                        }
                      >
                        FICHAR
                      </button>
                    </td>
                  </tr>
                ))}
                {disponiblesFiltrados.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      style={{ textAlign: 'center', padding: 12, opacity: 0.5 }}
                    >
                      Sin jugadores disponibles con este filtro y presupuesto.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── OFERTAS RECIBIDAS ───────────────────────────────────────────────── */}
      {seccion === 'ofertas' && (
        <>
          {!ofertasConsultadas ? (
            <div className="mercado-aviso">
              Hacé clic en{' '}
              <button onClick={handleEscucharOfertas}>ESCUCHAR OFERTAS</button>
              {' '}para ver las ofertas de esta jornada.
            </div>
          ) : ofertas.length === 0 ? (
            <div className="mercado-aviso">
              No hay ofertas pendientes.
            </div>
          ) : (
            <table className="tabla-plantel">
              <thead>
                <tr>
                  <th>Jugador</th>
                  <th>Pos</th>
                  <th className="num">Media</th>
                  <th className="num">Valor</th>
                  <th className="num">Oferta</th>
                  <th>Ofertante</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ofertas.map((oferta) => {
                  const j = save.jugadores[oferta.jugadorId];
                  if (!j) return null;
                  const pct = Math.round((oferta.monto / j.valorMercado) * 100);
                  return (
                    <tr key={oferta.jugadorId}>
                      <td className="nombre">{j.nombre}</td>
                      <td className={`pos pos-${j.posicion.toLowerCase()}`}>
                        {j.posicion}
                      </td>
                      <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
                      <td className="num">${j.valorMercado.toLocaleString('es-AR')}</td>
                      <td className="num">
                        <span
                          style={{ color: pct >= 100 ? '#80e080' : '#e0c060', fontWeight: 'bold' }}
                        >
                          ${oferta.monto.toLocaleString('es-AR')}
                        </span>
                        <span style={{ fontSize: 10, opacity: 0.6, marginLeft: 4 }}>
                          ({pct}%)
                        </span>
                      </td>
                      <td style={{ fontSize: 11, opacity: 0.75 }}>
                        {nombreEquipo(oferta.equipoOfertanteId)}
                      </td>
                      <td style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="btn-ver"
                          style={{ background: '#1a4a1a', color: '#80e080', borderColor: '#80e080' }}
                          onClick={() => handleAceptar(oferta)}
                        >
                          ✓
                        </button>
                        <button
                          className="btn-ver"
                          style={{ background: '#4a1a1a', color: '#e08080', borderColor: '#e08080' }}
                          onClick={() => handleRechazar(oferta)}
                        >
                          ✗
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}

      {/* ── EXTERIOR ───────────────────────────────────────────────────────── */}
      {seccion === 'exterior' && (
        <>
          <div className="mercado-nota-primera">
            Fichar del exterior no depende solo de la plata: el jugador tiene que
            querer venir. La disposición mejora con tu reputación y categoría.
          </div>
          <div className="mercado-filtros">
            <span className="filtro-label">REGIÓN:</span>
            <button
              className={filtroRegion === 'TODOS' ? 'tab-activo' : ''}
              onClick={() => {
                setFiltroRegion('TODOS');
                setFiltroLiga('TODOS');
                setFiltroClub('TODOS');
              }}
            >
              TODAS
            </button>
            {REGIONES.map((r) => (
              <button
                key={r}
                className={filtroRegion === r ? 'tab-activo' : ''}
                onClick={() => {
                  setFiltroRegion(r);
                  setFiltroLiga('TODOS');
                  setFiltroClub('TODOS');
                }}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="mercado-filtros">
            <span className="filtro-label">LIGA:</span>
            <select
              value={filtroLiga}
              onChange={(e) => {
                setFiltroLiga(e.target.value);
                setFiltroClub('TODOS');
              }}
            >
              <option value="TODOS">TODAS</option>
              {ligasDisponibles.map((liga) => (
                <option key={liga} value={liga}>
                  {liga}
                </option>
              ))}
            </select>
            <span className="filtro-label" style={{ marginLeft: 12 }}>CLUB:</span>
            <select value={filtroClub} onChange={(e) => setFiltroClub(e.target.value)}>
              <option value="TODOS">TODOS</option>
              {clubesFiltrables.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombreCorto ?? e.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="mercado-filtros">
            <span className="filtro-label">POSICIÓN:</span>
            {FILTROS.map((pos) => (
              <button
                key={pos}
                className={filtroPos === pos ? 'tab-activo' : ''}
                onClick={() => setFiltroPos(pos)}
              >
                {pos}
              </button>
            ))}
            <span className="filtro-label" style={{ marginLeft: 12 }}>ORDEN:</span>
            {ORDENES.map((o) => (
              <button
                key={o.id}
                className={orden === o.id ? 'tab-activo' : ''}
                onClick={() => setOrden(o.id)}
              >
                {o.etiqueta}
              </button>
            ))}
            <span style={{ marginLeft: 'auto', opacity: 0.6, fontSize: 11 }}>
              {listaExterior.length} disponibles
            </span>
          </div>
          <div style={{ overflowY: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
            <table className="tabla-plantel">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Pos</th>
                  <th className="num">Edad</th>
                  <th className="num">Media</th>
                  <th className="num">Valor</th>
                  <th>Club</th>
                  <th>Disposición</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {listaExterior.slice(0, 60).map(({ jugador: j, equipoActualId }) => {
                  const equipo = save.equipos[equipoActualId];
                  const codigo = equipo?.liga ? CODIGO_LIGA[equipo.liga] ?? '???' : '???';
                  const prob = probabilidadAceptacion(j, club, save);
                  const disposicion = disposicionCualitativa(prob);
                  return (
                    <tr key={j.id}>
                      <td className="nombre">
                        {j.leyenda ? '⭐ ' : ''}{j.nombre}
                      </td>
                      <td className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</td>
                      <td className="num">{j.edad}</td>
                      <td className="num media">{calcularMedia(j.posicion, j.atributos)}</td>
                      <td className="num" style={{ color: '#80e080' }}>
                        ${j.valorMercado.toLocaleString('es-AR')}
                      </td>
                      <td style={{ fontSize: 11, opacity: 0.75 }}>
                        [{codigo}] {nombreEquipo(equipoActualId)}
                      </td>
                      <td style={{ fontSize: 11 }}>{disposicion}</td>
                      <td>
                        <button
                          className="btn-ver"
                          disabled={club.presupuesto < j.valorMercado}
                          onClick={() => handleFicharExterior(j.id)}
                        >
                          INTENTAR
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {listaExterior.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 12, opacity: 0.5 }}>
                      Sin jugadores disponibles con este filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
