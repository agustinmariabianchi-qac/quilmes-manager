// Pantalla de título — se muestra al arrancar la app y desde "VOLVER AL MENÚ".

import { useRef, useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { NUM_RANURAS, type ResumenRanura } from '../../state/persistence';
import { VERSION, buildBugReportUrl } from '../../version';
import GuiaContenido from './GuiaContenido';
import EscudoQuilmes from '../escudo/EscudoQuilmes';

type Vista = 'menu' | 'nueva' | 'continuar' | 'importar' | 'exportar' | 'creditos' | 'guia';

const RANURAS_IDX = Array.from({ length: NUM_RANURAS }, (_, i) => i + 1);

function formatearFecha(iso: string | null): string {
  if (!iso) return 'sin guardar aún';
  try {
    return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export default function TitleScreen() {
  const nuevaPartidaEnRanura = useGameStore((s) => s.nuevaPartidaEnRanura);
  const cargarRanura = useGameStore((s) => s.cargarRanura);
  const listarRanurasFn = useGameStore((s) => s.listarRanuras);
  const importarPartida = useGameStore((s) => s.importarPartida);
  const exportarPartida = useGameStore((s) => s.exportarPartida);
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  const [vista, setVista] = useState<Vista>('menu');
  const [ranuras, setRanuras] = useState<(ResumenRanura | null)[]>(() => listarRanurasFn());
  const [mensaje, setMensaje] = useState<string | null>(null);
  const ranuraImportObjetivo = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const abrirVista = (v: Vista) => {
    setMensaje(null);
    setRanuras(listarRanurasFn());
    setVista(v);
  };

  const volverAlMenu = () => {
    setMensaje(null);
    setRanuras(listarRanurasFn());
    setVista('menu');
  };

  // Última partida guardada (para el botón CONTINUAR directo del menú).
  const ultima = ranuras.reduce<{ ranura: number; resumen: ResumenRanura } | null>(
    (mejor, resumen, i) => {
      if (!resumen) return mejor;
      if (!mejor || (resumen.guardadoEn ?? '') > (mejor.resumen.guardadoEn ?? '')) {
        return { ranura: i + 1, resumen };
      }
      return mejor;
    },
    null,
  );

  const handleNuevaEnRanura = (ranura: number, resumen: ResumenRanura | null) => {
    if (resumen) {
      const ok = window.confirm(
        `La ranura ${ranura} tiene una partida en curso (${resumen.clubNombre}, temporada ${resumen.temporada}, jornada ${resumen.jornada}).\n¿Reemplazarla con una partida nueva?`,
      );
      if (!ok) return;
    }
    nuevaPartidaEnRanura(ranura, 'quilmes-2026');
    irA('escritorio');
  };

  const handleContinuarEnRanura = (ranura: number, resumen: ResumenRanura | null) => {
    if (!resumen) return;
    cargarRanura(ranura);
    irA('escritorio');
  };

  const handleImportarClick = (ranura: number, resumen: ResumenRanura | null) => {
    if (resumen) {
      const ok = window.confirm(
        `La ranura ${ranura} tiene una partida en curso (${resumen.clubNombre}, temporada ${resumen.temporada}, jornada ${resumen.jornada}).\n¿Reemplazarla con la partida importada?`,
      );
      if (!ok) return;
    }
    ranuraImportObjetivo.current = ranura;
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    const ranura = ranuraImportObjetivo.current;
    if (!file || ranura === null) return;
    const reader = new FileReader();
    reader.onload = () => {
      const resultado = importarPartida(String(reader.result ?? ''), ranura);
      if (resultado.exito) {
        irA('escritorio');
      } else {
        setMensaje(resultado.motivo ?? 'No se pudo importar el archivo.');
      }
    };
    reader.readAsText(file);
  };

  const handleReportarBug = () => {
    const url = buildBugReportUrl(save?.temporadaActual, save?.jornadaActual);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleExportarEnRanura = (ranura: number, resumen: ResumenRanura | null) => {
    if (!resumen) return;
    cargarRanura(ranura);
    exportarPartida();
    setMensaje(`Partida de la ranura ${ranura} exportada — revisá las descargas del navegador.`);
  };

  return (
    <div className="pantalla titulo-pantalla">
      <div className="titulo-crt">
        <div className="titulo-cancha" aria-hidden="true" />
        <div className="titulo-logo">
          {/* En el título el escudo va siempre con las 3 estrellas históricas:
              el palmarés del juego es de cada partida, no del menú. */}
          <EscudoQuilmes palmares={{ locales: 0, internacionales: 0, mundiales: 0 }} ancho={76} />
          <span className="titulo-nombre">QUILMES<br />MANAGER</span>
          <span className="titulo-lema">EL MANAGER CERVECERO</span>
          <span className="titulo-beta">BETA v{VERSION}</span>
        </div>

        {vista === 'menu' && (
          <nav className="titulo-menu">
            {ultima && (
              <button
                className="titulo-btn-hero"
                onClick={() => handleContinuarEnRanura(ultima.ranura, ultima.resumen)}
              >
                <span className="titulo-hero-accion">▶ CONTINUAR</span>
                <span className="titulo-hero-detalle">
                  {ultima.resumen.clubNombre} — Temporada {ultima.resumen.temporada} · Jornada{' '}
                  {ultima.resumen.jornada}
                </span>
                <span className="titulo-hero-fecha">{formatearFecha(ultima.resumen.guardadoEn)}</span>
              </button>
            )}
            <button className="titulo-btn-primario" onClick={() => abrirVista('nueva')}>
              {ultima ? 'NUEVA PARTIDA' : '▶ NUEVA PARTIDA'}
            </button>
            {ultima && (
              <button className="titulo-btn-link" onClick={() => abrirVista('continuar')}>
                elegir otra ranura ›
              </button>
            )}
            <div className="titulo-menu-sec">
              <button onClick={() => abrirVista('importar')}>IMPORTAR</button>
              <button onClick={() => abrirVista('exportar')}>EXPORTAR</button>
              <button onClick={() => abrirVista('guia')}>GUÍA</button>
              <button onClick={() => abrirVista('creditos')}>CRÉDITOS</button>
            </div>
            <button className="titulo-btn-bug" onClick={handleReportarBug}>
              ⚑ REPORTAR UN ERROR
            </button>
          </nav>
        )}

        {vista === 'nueva' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">ELEGÍ UNA RANURA</span>
            <div className="titulo-ranuras">
              {RANURAS_IDX.map((r) => {
                const resumen = ranuras[r - 1] ?? null;
                return (
                  <button
                    key={r}
                    className="titulo-ranura-item"
                    onClick={() => handleNuevaEnRanura(r, resumen)}
                  >
                    <span className="titulo-ranura-num">RANURA {r}</span>
                    {resumen ? (
                      <span className="titulo-ranura-detalle">
                        {resumen.clubNombre} — T{resumen.temporada} J{resumen.jornada}
                      </span>
                    ) : (
                      <span className="titulo-ranura-vacia">VACÍA</span>
                    )}
                  </button>
                );
              })}
            </div>
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {vista === 'continuar' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">CONTINUAR PARTIDA</span>
            <div className="titulo-ranuras">
              {RANURAS_IDX.map((r) => {
                const resumen = ranuras[r - 1] ?? null;
                return (
                  <button
                    key={r}
                    className="titulo-ranura-item"
                    disabled={!resumen}
                    onClick={() => handleContinuarEnRanura(r, resumen)}
                  >
                    <span className="titulo-ranura-num">RANURA {r}</span>
                    {resumen ? (
                      <>
                        <span className="titulo-ranura-detalle">
                          {resumen.clubNombre} — T{resumen.temporada} J{resumen.jornada}
                        </span>
                        <span className="titulo-ranura-fecha">{formatearFecha(resumen.guardadoEn)}</span>
                      </>
                    ) : (
                      <span className="titulo-ranura-vacia">VACÍA</span>
                    )}
                  </button>
                );
              })}
            </div>
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {vista === 'importar' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">IMPORTAR EN QUÉ RANURA</span>
            <div className="titulo-ranuras">
              {RANURAS_IDX.map((r) => {
                const resumen = ranuras[r - 1] ?? null;
                return (
                  <button
                    key={r}
                    className="titulo-ranura-item"
                    onClick={() => handleImportarClick(r, resumen)}
                  >
                    <span className="titulo-ranura-num">RANURA {r}</span>
                    {resumen ? (
                      <span className="titulo-ranura-detalle">
                        {resumen.clubNombre} — T{resumen.temporada} J{resumen.jornada}
                      </span>
                    ) : (
                      <span className="titulo-ranura-vacia">VACÍA</span>
                    )}
                  </button>
                );
              })}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            {mensaje && <span className="titulo-mensaje-error">{mensaje}</span>}
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {vista === 'exportar' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">EXPORTAR QUÉ RANURA</span>
            <div className="titulo-ranuras">
              {RANURAS_IDX.map((r) => {
                const resumen = ranuras[r - 1] ?? null;
                return (
                  <button
                    key={r}
                    className="titulo-ranura-item"
                    disabled={!resumen}
                    onClick={() => handleExportarEnRanura(r, resumen)}
                  >
                    <span className="titulo-ranura-num">RANURA {r}</span>
                    {resumen ? (
                      <span className="titulo-ranura-detalle">
                        {resumen.clubNombre} — T{resumen.temporada} J{resumen.jornada}
                      </span>
                    ) : (
                      <span className="titulo-ranura-vacia">VACÍA</span>
                    )}
                  </button>
                );
              })}
            </div>
            {mensaje && <span className="titulo-mensaje-ok">{mensaje}</span>}
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {vista === 'guia' && (
          <div className="titulo-sub titulo-guia">
            <span className="titulo-sub-header">GUÍA DEL DT</span>
            <div className="titulo-guia-scroll">
              <GuiaContenido />
            </div>
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {vista === 'creditos' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">CRÉDITOS</span>
            <div className="titulo-creditos">
              <p>QUILMES MANAGER v{VERSION} — un manager de fútbol hecho por un hincha, para hinchas.</p>
              <p>Hecho con Claude Code.</p>
              <p>
                BETA: tu partida se guarda solo en este navegador — no hay servidor ni
                nube. Exportá tu partida seguido para no perderla.
              </p>
            </div>
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}
      </div>
    </div>
  );
}
