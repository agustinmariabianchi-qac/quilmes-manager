import { useEffect } from 'react';
import { useGameStore } from './state/gameStore';

export default function App() {
  const save = useGameStore((s) => s.save);
  const nuevaPartida = useGameStore((s) => s.nuevaPartida);

  useEffect(() => {
    if (!save) nuevaPartida('quilmes-2026');
  }, [save, nuevaPartida]);

  if (!save) return null;

  return (
    <div className="pantalla">
      <header className="barra-titulo">QUILMES MANAGER v{save.version}</header>
      <main className="contenido">
        <h1>HOLA QUILMES</h1>
        <p>
          Temporada {save.temporadaActual} — Jornada {save.jornadaActual}
        </p>
        <p className="detalle">
          Club: {save.clubJugador} · Seed: {save.seed}
        </p>
      </main>
    </div>
  );
}
