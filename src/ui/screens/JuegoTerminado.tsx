// Pantalla de cierre cuando el club del jugador cae en una categoría sin
// liga jugable (hoy: Primera B Metropolitana, destino del descenso de la
// Primera Nacional). No hay fixture ni tabla ahí — sin este corte el juego
// quedaba en un "limbo" avanzando jornadas fantasma para siempre.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import EscudoQuilmes from '../escudo/EscudoQuilmes';

export default function JuegoTerminado() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  const club = save ? save.equipos[save.clubJugador] : undefined;
  const nombreClub = club?.nombreCorto ?? club?.nombre ?? 'el club';

  return (
    <div className="pantalla titulo-pantalla">
      <div className="titulo-crt">
        <div className="titulo-cancha" aria-hidden="true" />
        <div className="titulo-logo">
          <EscudoQuilmes palmares={{ locales: 0, internacionales: 0, mundiales: 0 }} ancho={76} />
          <span className="titulo-nombre">JUEGO<br />TERMINADO</span>
          <span className="titulo-lema">EL DESCENSO NOS DEJÓ SIN CATEGORÍA</span>
        </div>

        <div className="titulo-sub">
          <p className="titulo-creditos">
            {nombreClub} descendió a la Primera B Metropolitana, una categoría que
            todavía no está implementada como liga jugable. No hay más partidos
            para dirigir en esta partida.
          </p>
          <p className="titulo-creditos">
            El Decano no se muere: toma carrera. Arrancá una partida nueva y
            buscá otra vez la Primera.
          </p>
          <button className="titulo-btn-primario" onClick={() => irA('titulo')}>
            ‹ VOLVER AL MENÚ
          </button>
        </div>
      </div>
    </div>
  );
}
