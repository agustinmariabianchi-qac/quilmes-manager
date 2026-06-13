import { useEffect } from 'react';
import { useGameStore } from './state/gameStore';
import { useUiStore } from './state/uiStore';
import PlayerEditor from './ui/screens/PlayerEditor';

export default function App() {
  const save = useGameStore((s) => s.save);
  const nuevaPartida = useGameStore((s) => s.nuevaPartida);
  const pantalla = useUiStore((s) => s.pantalla);
  const irA = useUiStore((s) => s.irA);

  useEffect(() => {
    if (!save) nuevaPartida('quilmes-2026');
  }, [save, nuevaPartida]);

  if (!save) return null;

  return (
    <div className="pantalla">
      <header className="barra-titulo">QUILMES MANAGER v{save.version}</header>
      <main className="contenido">
        {pantalla === 'editor' ? (
          <>
            <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
            <PlayerEditor />
          </>
        ) : (
          <>
            <h1>HOLA QUILMES</h1>
            <p>
              Temporada {save.temporadaActual} — Jornada {save.jornadaActual}
            </p>
            <button onClick={() => irA('editor')}>EDITOR DE JUGADORES</button>
            <p className="detalle">
              Club: {save.clubJugador} · Plantel: {save.equipos[save.clubJugador]?.jugadores.length}{' '}
              jugadores · Seed: {save.seed}
            </p>
          </>
        )}
      </main>
    </div>
  );
}
