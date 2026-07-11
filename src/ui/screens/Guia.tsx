// Pantalla Guía del DT — accesible desde el escritorio.

import { useUiStore } from '../../state/uiStore';
import GuiaContenido from './GuiaContenido';

export default function Guia() {
  const irA = useUiStore((s) => s.irA);

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>GUÍA DEL DT</span>
      </div>
      <GuiaContenido />
    </div>
  );
}
