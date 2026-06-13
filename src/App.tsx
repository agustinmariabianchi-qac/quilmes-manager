import { useEffect } from 'react';
import { useGameStore } from './state/gameStore';
import { useUiStore } from './state/uiStore';
import Desktop from './ui/screens/Desktop';
import Squad from './ui/screens/Squad';
import Tactics from './ui/screens/Tactics';
import Fixture from './ui/screens/Fixture';
import StandingsTable from './ui/screens/StandingsTable';
import MatchView from './ui/screens/MatchView';
import PlayerEditor from './ui/screens/PlayerEditor';
import Finances from './ui/screens/Finances';
import Transfers from './ui/screens/Transfers';
import Inbox from './ui/screens/Inbox';

export default function App() {
  const save = useGameStore((s) => s.save);
  const nuevaPartida = useGameStore((s) => s.nuevaPartida);
  const pantalla = useUiStore((s) => s.pantalla);
  const irA = useUiStore((s) => s.irA);

  useEffect(() => {
    if (!save) nuevaPartida('quilmes-2026');
  }, [save, nuevaPartida]);

  if (!save) return <div className="pantalla"><div className="barra-titulo">QUILMES MANAGER</div><div className="contenido">Cargando…</div></div>;

  const tituloBarras: Record<string, string> = {
    escritorio: `QUILMES MANAGER v${save.version}`,
    plantel: 'PLANTEL',
    tactica: 'TÁCTICA',
    fixture: 'FIXTURE',
    tabla: 'TABLA DE POSICIONES',
    partido: 'PARTIDO',
    finanzas: 'FINANZAS',
    mercado: 'MERCADO DE PASES',
    bandeja: 'BANDEJA DE ENTRADA',
    editor: 'EDITOR DE JUGADORES',
  };

  return (
    <div className="pantalla">
      <header className="barra-titulo">
        {tituloBarras[pantalla] ?? 'QUILMES MANAGER'}
      </header>
      <main className="contenido contenido-pantalla">
        {pantalla === 'escritorio' && <Desktop />}
        {pantalla === 'plantel' && <Squad />}
        {pantalla === 'tactica' && <Tactics />}
        {pantalla === 'fixture' && <Fixture />}
        {pantalla === 'tabla' && <StandingsTable />}
        {pantalla === 'partido' && <MatchView />}
        {pantalla === 'finanzas' && <Finances />}
        {pantalla === 'mercado' && <Transfers />}
        {pantalla === 'bandeja' && <Inbox />}
        {pantalla === 'editor' && (
          <>
            <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
            <PlayerEditor />
          </>
        )}
      </main>
    </div>
  );
}
