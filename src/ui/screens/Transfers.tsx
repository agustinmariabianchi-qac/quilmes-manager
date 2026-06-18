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
import { crearRng } from '../../engine/rng';
import { calcularMedia } from '../../data/proceduralGen';
import type { Jugador, Posicion } from '../../domain/types';

type Seccion = 'vender' | 'comprar' | 'ofertas';
type FiltroPos = 'TODOS' | Posicion;
type FuenteCompra = 'nacional' | 'primera';

const FILTROS: FiltroPos[] = ['TODOS', 'ARQ', 'DEF', 'MED', 'DEL'];

export default function Transfers() {
  const save = useGameStore((s) => s.save);
  const realizarTransferencia = useGameStore((s) => s.realizarTransferencia);
  const irA = useUiStore((s) => s.irA);

  const [seccion, setSeccion] = useState<Seccion>('vender');
  const [ofertas, setOfertas] = useState<OfertaIA[]>([]);
  const [ofertasConsultadas, setOfertasConsultadas] = useState(false);
  const [filtroPos, setFiltroPos] = useState<FiltroPos>('TODOS');
  const [fuenteCompra, setFuenteCompra] = useState<FuenteCompra>('nacional');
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

  const listaCompra =
    fuenteCompra === 'primera'
      ? listarMercadoPrimera(save)
      : buscarJugadoresDisponibles(save, club.presupuesto);
  const disponiblesFiltrados =
    filtroPos === 'TODOS'
      ? listaCompra
      : listaCompra.filter((d) => d.jugador.posicion === filtroPos);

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
              ESCUCHAR OFERTAS DE LA IA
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
                  <td className="nombre">{j.nombre}</td>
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
              onClick={() => setFuenteCompra('nacional')}
            >
              NACIONAL
            </button>
            <button
              className={fuenteCompra === 'primera' ? 'tab-activo' : ''}
              onClick={() => setFuenteCompra('primera')}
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
                {disponiblesFiltrados.slice(0, 40).map(({ jugador: j, equipoActualId }) => (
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
              <button onClick={handleEscucharOfertas}>ESCUCHAR OFERTAS DE LA IA</button>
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
    </div>
  );
}
