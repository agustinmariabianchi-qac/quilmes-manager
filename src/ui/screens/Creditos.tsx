// Pantalla Créditos — info del proyecto y estado de beta.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { VERSION } from '../../version';

export default function Creditos() {
  const irA = useUiStore((s) => s.irA);
  const exportarPartida = useGameStore((s) => s.exportarPartida);

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>CRÉDITOS</span>
      </div>

      <div style={{ padding: 24, lineHeight: 1.6 }}>
        <p>QUILMES MANAGER v{VERSION}</p>
        <p>
          Hecho por un hincha, para hinchas de Quilmes. Proyecto de fanático, sin
          fines comerciales.
        </p>
        <p style={{ color: 'var(--celeste)' }}>
          ★ BETA: los datos de tu partida se guardan solo en este navegador (no hay
          servidor ni nube). Si borrás el historial, cambiás de navegador o de
          dispositivo, vas a perder el progreso — exportá tu partida seguido para
          no perderla.
        </p>
        <button onClick={() => exportarPartida()}>⇩ EXPORTAR PARTIDA</button>
      </div>
    </div>
  );
}
