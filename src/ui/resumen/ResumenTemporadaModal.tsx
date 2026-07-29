// La placa de fin de temporada, lista para mandar al grupo de WhatsApp.
//
// El canvas se dibuja a tamaño real (1080×1350) y se muestra escalado por CSS.
// "COMPARTIR" usa la Web Share API con el archivo adjunto — en Android e iOS
// abre la hoja nativa y WhatsApp aparece primero. Donde no hay Web Share
// (escritorio, casi siempre), queda la descarga del PNG.

import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { VERSION } from '../../version';
import { ALTO_PLACA, ANCHO_PLACA, dibujarPlacaResumen } from './dibujarPlaca';

/** Convierte el canvas en un PNG. */
function aBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export default function ResumenTemporadaModal() {
  const save = useGameStore((s) => s.save);
  const marcarResumenVisto = useGameStore((s) => s.marcarResumenVisto);
  const setResumenAbierto = useUiStore((s) => s.setResumenAbierto);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const resumen = save?.resumenTemporada ?? null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !resumen) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    dibujarPlacaResumen(ctx, resumen, VERSION);
  }, [resumen]);

  if (!resumen) return null;

  const nombreArchivo = `quilmes-manager-${resumen.temporada}.png`;
  const textoCompartir =
    `Temporada ${resumen.temporada} al frente de Quilmes: ${resumen.veredicto}\n` +
    `${resumen.remate}\n\nQuilmes Manager — quilmes-manager.pages.dev`;

  const cerrar = () => {
    marcarResumenVisto();
    setResumenAbierto(false);
  };

  const descargarBlob = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombreArchivo;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCompartir = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setAviso(null);
    const blob = await aBlob(canvas);
    if (!blob) {
      setAviso('No se pudo generar la imagen. Probá con DESCARGAR.');
      return;
    }
    const archivo = new File([blob], nombreArchivo, { type: 'image/png' });
    if (navigator.canShare?.({ files: [archivo] })) {
      try {
        await navigator.share({
          files: [archivo],
          title: `Quilmes ${resumen.temporada}`,
          text: textoCompartir,
        });
        return;
      } catch (e) {
        // El usuario canceló la hoja de compartir: no es un error que avisar.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    setAviso('Este navegador no comparte imágenes: se descargó el PNG para que lo adjuntes.');
    descargarBlob(blob);
  };

  const handleDescargar = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await aBlob(canvas);
    if (!blob) {
      setAviso('No se pudo generar la imagen.');
      return;
    }
    descargarBlob(blob);
    setAviso('Imagen guardada. Buscala en tus descargas.');
  };

  return (
    <div className="resumen-overlay" role="dialog" aria-label="Resumen de la temporada">
      <div className="resumen-modal">
        <div className="resumen-encabezado">
          <span>RESUMEN DE LA TEMPORADA {resumen.temporada}</span>
          <button className="resumen-cerrar" onClick={cerrar} aria-label="Cerrar">
            ✕
          </button>
        </div>

        <div className="resumen-placa">
          <canvas ref={canvasRef} width={ANCHO_PLACA} height={ALTO_PLACA} />
        </div>

        {aviso && <p className="resumen-aviso">{aviso}</p>}

        <div className="resumen-acciones">
          <button className="resumen-btn-primario" onClick={handleCompartir}>
            ↗ COMPARTIR
          </button>
          <button onClick={handleDescargar}>⬇ GUARDAR IMAGEN</button>
          <button onClick={cerrar}>SEGUIR JUGANDO</button>
        </div>
        <p className="resumen-pie">
          Mandásela al grupo. El que se ríe primero es el que también descendió.
        </p>
      </div>
    </div>
  );
}
