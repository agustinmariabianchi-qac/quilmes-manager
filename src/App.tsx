import { useGameStore } from './state/gameStore';
import { useUiStore } from './state/uiStore';
import { categoriaEsJugable } from './domain/categorias';
import TitleScreen from './ui/screens/TitleScreen';
import JuegoTerminado from './ui/screens/JuegoTerminado';
import Desktop from './ui/screens/Desktop';
import Squad from './ui/screens/Squad';
import Tactics from './ui/screens/Tactics';
import Fixture from './ui/screens/Fixture';
import StandingsTable from './ui/screens/StandingsTable';
import MatchView from './ui/screens/MatchView';
import Finances from './ui/screens/Finances';
import Transfers from './ui/screens/Transfers';
import Cantera from './ui/screens/Cantera';
import PrimeraTabla from './ui/screens/PrimeraTabla';
import OtrasLigas from './ui/screens/OtrasLigas';
import Inbox from './ui/screens/Inbox';
import SalaPrensa from './ui/screens/SalaPrensa';
import RivalScout from './ui/screens/RivalScout';
import SimularTemporada from './ui/screens/SimularTemporada';
import CampeonesHistoricos from './ui/screens/CampeonesHistoricos';
import Creditos from './ui/screens/Creditos';
import Guia from './ui/screens/Guia';
import ResumenTemporadaModal from './ui/resumen/ResumenTemporadaModal';
import { VERSION } from './version';

export default function App() {
  const save = useGameStore((s) => s.save);
  const pantalla = useUiStore((s) => s.pantalla);
  const resumenAbierto = useUiStore((s) => s.resumenAbierto);

  if (pantalla === 'titulo' || !save) return <TitleScreen />;

  // La placa de fin de temporada se abre sola la primera vez (apenas se cierra
  // la temporada) y después solo si el DT la pide desde el escritorio.
  const mostrarResumen =
    Boolean(save.resumenTemporada) && (!save.resumenTemporada?.visto || resumenAbierto);

  // Si el club cayó en una categoría sin liga jugable (ej: descenso a Primera
  // B Metropolitana), no hay nada más para dirigir: se corta el juego acá,
  // sin importar qué pantalla estaba abierta. El resumen de fin de temporada
  // (si lo hay) se sigue mostrando por encima, como overlay.
  //
  // Excepción: 'simular-temporada'. Si la temporada simulada termina en ese
  // descenso, el club YA está en la categoría no jugable apenas se cierra el
  // loop — pero el wizard todavía tiene su propia pantalla de resultados
  // (goleadores, finanzas, el triángulo AFA/hinchada/vestuario) para mostrar.
  // Cortar acá se la comía entera. El jugador la ve hasta que aprieta
  // "CONTINUAR" (que manda a 'escritorio'); ahí sí, el corte aplica.
  const club = save.equipos[save.clubJugador];
  const juegoTerminado =
    Boolean(club) &&
    !categoriaEsJugable(save, club.categoriaActual) &&
    pantalla !== 'simular-temporada';

  // Versión del BUILD que corre, no la del save: save.version quedó congelada
  // en la que creó la partida y mostraba "v0.1.0" en partidas viejas.
  const tituloBarras: Record<string, string> = {
    escritorio: `QUILMES MANAGER v${VERSION}`,
    plantel: 'PLANTEL',
    tactica: 'TÁCTICA',
    fixture: 'FIXTURE',
    tabla: 'TABLA DE POSICIONES',
    partido: 'PARTIDO',
    finanzas: 'FINANZAS',
    mercado: 'MERCADO DE PASES',
    cantera: 'CANTERA',
    primera: 'PRIMERA DIVISIÓN',
    'otras-ligas': 'OTRAS LIGAS',
    bandeja: 'BANDEJA DE ENTRADA',
    prensa: 'SALA DE PRENSA',
    scout: 'SCOUT DE RIVAL',
    'simular-temporada': 'SIMULAR TEMPORADA',
    'campeones-historicos': 'HISTORIA — CAMPEONES',
    creditos: 'CRÉDITOS',
    guia: 'GUÍA DEL DT',
  };

  return (
    <div className="pantalla">
      <header className="barra-titulo">
        {juegoTerminado ? 'JUEGO TERMINADO' : tituloBarras[pantalla] ?? 'QUILMES MANAGER'}
      </header>
      <main className="contenido contenido-pantalla">
        {juegoTerminado ? (
          <JuegoTerminado />
        ) : (
          <>
            {pantalla === 'escritorio' && <Desktop />}
            {pantalla === 'plantel' && <Squad />}
            {pantalla === 'tactica' && <Tactics />}
            {pantalla === 'fixture' && <Fixture />}
            {pantalla === 'tabla' && <StandingsTable />}
            {pantalla === 'partido' && <MatchView />}
            {pantalla === 'finanzas' && <Finances />}
            {pantalla === 'mercado' && <Transfers />}
            {pantalla === 'cantera' && <Cantera />}
            {pantalla === 'primera' && <PrimeraTabla />}
            {pantalla === 'otras-ligas' && <OtrasLigas />}
            {pantalla === 'bandeja' && <Inbox />}
            {pantalla === 'prensa' && <SalaPrensa />}
            {pantalla === 'scout' && <RivalScout />}
            {pantalla === 'simular-temporada' && <SimularTemporada />}
            {pantalla === 'campeones-historicos' && <CampeonesHistoricos />}
            {pantalla === 'creditos' && <Creditos />}
            {pantalla === 'guia' && <Guia />}
          </>
        )}
      </main>
      {mostrarResumen && <ResumenTemporadaModal />}
    </div>
  );
}
