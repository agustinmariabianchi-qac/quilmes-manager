// Pantalla de título — se muestra al arrancar la app y desde "VOLVER AL MENÚ".

import { useRef, useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { NUM_RANURAS, type ResumenRanura } from '../../state/persistence';

type Vista = 'menu' | 'nueva' | 'continuar' | 'importar' | 'exportar' | 'creditos';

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
  const irA = useUiStore((s) => s.irA);

  const [vista, setVista] = useState<Vista>('menu');
  const [ranuras, setRanuras] = useState<(ResumenRanura | null)[]>([]);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [avisoReporte, setAvisoReporte] = useState(false);
  const ranuraImportObjetivo = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const abrirVista = (v: Vista) => {
    setMensaje(null);
    setRanuras(listarRanurasFn());
    setVista(v);
  };

  const volverAlMenu = () => {
    setMensaje(null);
    setVista('menu');
  };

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

  const handleExportarEnRanura = (ranura: number, resumen: ResumenRanura | null) => {
    if (!resumen) return;
    cargarRanura(ranura);
    exportarPartida();
    setMensaje(`Partida de la ranura ${ranura} exportada — revisá las descargas del navegador.`);
  };

  return (
    <div className="pantalla titulo-pantalla">
      <div className="titulo-crt">
        <div className="titulo-logo">
          <span className="titulo-nombre">QUILMES<br />MANAGER</span>
          <span className="titulo-beta">BETA v0.1</span>
        </div>

        {vista === 'menu' && !avisoReporte && (
          <nav className="titulo-menu">
            <button onClick={() => abrirVista('nueva')}>NUEVA PARTIDA</button>
            <button onClick={() => abrirVista('continuar')}>CONTINUAR</button>
            <button onClick={() => abrirVista('importar')}>IMPORTAR PARTIDA</button>
            <button onClick={() => abrirVista('exportar')}>EXPORTAR PARTIDA</button>
            <button onClick={() => abrirVista('creditos')}>CRÉDITOS</button>
            <button onClick={() => setAvisoReporte(true)}>REPORTAR UN ERROR</button>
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

        {vista === 'creditos' && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">CRÉDITOS</span>
            <div className="titulo-creditos">
              <p>QUILMES MANAGER — un manager de fútbol hecho por un hincha, para hinchas.</p>
              <p>Diseño, código y datos: Agustín Bianchi.</p>
              <p>Hecho con Claude Code.</p>
            </div>
            <button className="titulo-volver" onClick={volverAlMenu}>‹ VOLVER</button>
          </div>
        )}

        {avisoReporte && (
          <div className="titulo-sub">
            <span className="titulo-sub-header">REPORTAR UN ERROR</span>
            <div className="titulo-creditos">
              <p>Próximamente un link directo para reportar errores.</p>
              <p>Por ahora, guardá los detalles y avisale al desarrollador.</p>
            </div>
            <button className="titulo-volver" onClick={() => setAvisoReporte(false)}>‹ VOLVER</button>
          </div>
        )}
      </div>
    </div>
  );
}
