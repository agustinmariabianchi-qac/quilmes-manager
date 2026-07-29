// Pantalla Sala de Prensa — GDD §9 (relación con la AFA).
// La sala NO está siempre abierta: se abre cuando pasó algo (una derrota con un
// club protegido, una racha, la zona roja, la previa de un partido caliente) y
// cada motivo trae sus declaraciones. Si no hay conferencia, la pantalla explica
// por qué. El número de la relación nunca se muestra (igual que la bruja).

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { relacionAfa } from '../../engine/eventEngine';
import {
  estadoPrensa,
  etiquetaRelacionAfa,
  consecuenciaRelacionAfa,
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
  if (delta === 0) return 'AFA: no se entera';
  if (delta < 10) return 'AFA: suma puntos';
  return 'AFA: los deja contentos';
}

export default function SalaPrensa() {
  const save = useGameStore((s) => s.save);
  const declararEnPrensa = useGameStore((s) => s.declararEnPrensa);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const relacion = relacionAfa(save);
  const prensa = estadoPrensa(save);
  const puedeHablar = prensa.abierta && !prensa.yaDeclaro;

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

      {!prensa.abierta ? (
        <div className="prensa-cerrada-box">
          <span className="label">SIN CONFERENCIA ESTA SEMANA</span>
          <p>{prensa.motivoCierre}</p>
        </div>
      ) : (
        <>
          <div className="prensa-motivos">
            <span className="label">POR QUÉ TE ESPERAN LOS MICRÓFONOS</span>
            <ul>
              {prensa.motivos.map((m) => (
                <li key={m.id}>{m.titular}</li>
              ))}
            </ul>
          </div>

          <p className={`prensa-intro${prensa.yaDeclaro ? ' prensa-cerrada' : ''}`}>
            {prensa.yaDeclaro
              ? 'Ya hablaste con la prensa en esta jornada. Lo que dijiste ya está publicado.'
              : 'Podés hacer una sola declaración — la lee el vestuario y la lee Viamonte. Callarte también es una opción.'}
          </p>

          <div className="prensa-lista">
            {prensa.declaraciones.map((d) => (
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
                  disabled={!puedeHablar}
                  onClick={() => declararEnPrensa(d.id)}
                >
                  DECLARAR
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="prensa-pie">
        Si no declarás nada, la relación con la AFA no se mueve (entre temporadas tiende sola
        hacia la neutralidad). Los micrófonos vuelven cuando el partido, la racha o la tabla
        pongan un tema sobre la mesa.
      </p>
    </div>
  );
}
