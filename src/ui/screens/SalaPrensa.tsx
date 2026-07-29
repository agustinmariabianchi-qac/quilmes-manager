// Pantalla Sala de Prensa — GDD §9 (relación con la AFA).
// Una declaración por jornada. Lo que el DT dice en público mueve el vínculo con
// la Casa Madre: elogiar la organización suma, apuntarle al arbitraje resta, y
// hablar de más sobre un club con padrinos resta MUCHO. El número de la relación
// nunca se muestra (igual que la bruja): solo la etiqueta cualitativa.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { relacionAfa } from '../../engine/eventEngine';
import {
  declaracionesDisponibles,
  puedeDeclarar,
  etiquetaRelacionAfa,
  consecuenciaRelacionAfa,
  type Declaracion,
} from '../../engine/afaEngine';

/** Color del chip de impacto según a dónde empuje la relación con la AFA. */
function colorImpacto(delta: number): string {
  if (delta <= -12) return '#e05555';
  if (delta < 0) return '#e8c44a';
  if (delta === 0) return 'var(--gris-texto)';
  return '#6fcf6f';
}

/** Texto del impacto — cualitativo, nunca el número crudo de la relación. */
function textoImpacto(delta: number): string {
  if (delta <= -12) return 'AFA: ruptura fuerte';
  if (delta <= -6) return 'AFA: les va a caer mal';
  if (delta < 0) return 'AFA: ruido menor';
  if (delta === 0) return 'AFA: indiferente';
  if (delta < 10) return 'AFA: suma puntos';
  return 'AFA: los deja contentos';
}

export default function SalaPrensa() {
  const save = useGameStore((s) => s.save);
  const declararEnPrensa = useGameStore((s) => s.declararEnPrensa);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const relacion = relacionAfa(save);
  const disponible = puedeDeclarar(save);
  const declaraciones: Declaracion[] = declaracionesDisponibles(save);

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>SALA DE PRENSA</span>
        <span>T.{save.temporadaActual} · J.{save.jornadaActual}</span>
      </div>

      <div className="prensa-estado">
        <div className="prensa-relacion">
          <span className="fin-label">RELACIÓN CON LA AFA</span>
          <span className="prensa-etiqueta">{etiquetaRelacionAfa(relacion).toUpperCase()}</span>
        </div>
        <p className="prensa-consecuencia">{consecuenciaRelacionAfa(relacion)}</p>
      </div>

      {disponible ? (
        <p className="prensa-intro">
          Los micrófonos están abiertos. Podés hacer <strong>una declaración por jornada</strong> —
          lo que digas se publica, lo lee el vestuario y lo lee Viamonte.
        </p>
      ) : (
        <p className="prensa-intro prensa-cerrada">
          Ya hablaste con la prensa en esta jornada. La sala vuelve a abrirse después del
          próximo partido.
        </p>
      )}

      <div className="prensa-lista">
        {declaraciones.map((d) => (
          <div key={d.id} className="prensa-decl">
            <div className="prensa-decl-head">
              <span className="prensa-decl-titulo">{d.etiqueta}</span>
              <span className="prensa-chip" style={{ color: colorImpacto(d.deltaAfa) }}>
                {textoImpacto(d.deltaAfa)}
              </span>
            </div>
            <p className="prensa-decl-detalle">{d.detalle}</p>
            <p className="prensa-decl-riesgo">
              {d.riesgo}
              {d.deltaMoral !== 0 && (
                <span style={{ color: d.deltaMoral > 0 ? '#6fcf6f' : '#e8c44a' }}>
                  {' '}· Moral del plantel {d.deltaMoral > 0 ? '+' : ''}{d.deltaMoral}
                </span>
              )}
            </p>
            <button
              className="inbox-opcion"
              disabled={!disponible}
              onClick={() => declararEnPrensa(d.id)}
            >
              DECLARAR
            </button>
          </div>
        ))}
      </div>

      <p className="prensa-pie">
        Callarse también es una opción: si no declarás nada, la relación con la AFA no se mueve
        (fuera de temporada tiende sola hacia la neutralidad).
      </p>
    </div>
  );
}
