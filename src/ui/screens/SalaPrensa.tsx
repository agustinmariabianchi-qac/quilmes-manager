// Pantalla Sala de Prensa — GDD §9 (el triángulo del DT).
// La sala NO está siempre abierta: se abre cuando pasó algo (una derrota con un
// club protegido, una racha, la zona roja, la previa de un partido caliente) y
// cada motivo trae sus declaraciones. Además el temario del día es un RECORTE
// sorteado de todo lo que se podría preguntar: la declaración cómoda no está
// siempre a mano. Cada frase mueve las tres puntas —vestuario, tribuna y
// Viamonte— y ninguna suma en las tres. Los números nunca se muestran (igual
// que la bruja): se habla en texto.

import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import { relacionAfa, relacionHinchada } from '../../engine/eventEngine';
import {
  estadoPrensa,
  etiquetaRelacionAfa,
  etiquetaRelacionHinchada,
  consecuenciaRelacionAfa,
  consecuenciaRelacionHinchada,
} from '../../engine/afaEngine';

/** Color del chip de impacto según a dónde empuje el vínculo. */
function colorImpacto(delta: number): string {
  if (delta <= -12) return '#e05555';
  if (delta < 0) return '#e8c44a';
  if (delta === 0) return 'var(--gris-texto)';
  return '#6fcf6f';
}

/** Textos del impacto — cualitativos, nunca el número crudo, y en el idioma de cada punta. */
function textoAfa(delta: number): string {
  if (delta <= -12) return 'AFA: ruptura fuerte';
  if (delta <= -6) return 'AFA: les va a caer mal';
  if (delta < 0) return 'AFA: ruido menor';
  if (delta === 0) return 'AFA: no se entera';
  if (delta < 6) return 'AFA: suma un poco';
  if (delta < 10) return 'AFA: suma puntos';
  return 'AFA: los deja contentos';
}

function textoPlantel(delta: number): string {
  if (delta <= -8) return 'Vestuario: no te lo perdonan';
  if (delta <= -4) return 'Vestuario: cae mal';
  if (delta < 0) return 'Vestuario: murmullo';
  if (delta === 0) return 'Vestuario: ni se entera';
  if (delta < 5) return 'Vestuario: lo agradece';
  return 'Vestuario: te lo devuelve entero';
}

function textoTribuna(delta: number): string {
  if (delta <= -9) return 'Tribuna: silbidos asegurados';
  if (delta <= -5) return 'Tribuna: no te lo perdona';
  if (delta < 0) return 'Tribuna: murmullo';
  if (delta === 0) return 'Tribuna: ni se entera';
  if (delta < 6) return 'Tribuna: le gusta';
  return 'Tribuna: te aplaude de pie';
}

function ChipImpacto({ texto, delta }: { texto: string; delta: number }) {
  return (
    <span className="prensa-chip" style={{ color: colorImpacto(delta) }}>
      {texto}
    </span>
  );
}

export default function SalaPrensa() {
  const save = useGameStore((s) => s.save);
  const declararEnPrensa = useGameStore((s) => s.declararEnPrensa);
  const irA = useUiStore((s) => s.irA);

  if (!save) return null;

  const relacion = relacionAfa(save);
  const tribuna = relacionHinchada(save);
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

      <div className="prensa-estado">
        <div className="prensa-relacion">
          <span className="fin-label">LA HINCHADA</span>
          <span className="prensa-etiqueta">{etiquetaRelacionHinchada(tribuna).toUpperCase()}</span>
        </div>
        <p className="prensa-consecuencia">{consecuenciaRelacionHinchada(tribuna)}</p>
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
              : 'Una sola declaración, y hoy te preguntan solo esto: el temario lo arma el ' +
                'periodismo, no vos. Lo que digas lo leen el vestuario, la tribuna y Viamonte — ' +
                'y entre el micrófono y el título hay un cronista, así que puede salir más ' +
                'fuerte o más flojo de lo que quisiste. Callarte también es una opción.'}
          </p>

          <div className="prensa-lista">
            {prensa.declaraciones.map((d) => (
              <div key={d.id} className="prensa-decl">
                <div className="prensa-decl-head">
                  <span className="prensa-decl-titulo">{d.etiqueta}</span>
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <ChipImpacto texto={textoAfa(d.deltaAfa)} delta={d.deltaAfa} />
                    <ChipImpacto texto={textoPlantel(d.deltaMoral)} delta={d.deltaMoral} />
                    <ChipImpacto texto={textoTribuna(d.deltaHinchada)} delta={d.deltaHinchada} />
                  </span>
                </div>
                <p className="prensa-decl-detalle">{d.detalle}</p>
                <p className="prensa-decl-riesgo">{d.riesgo}</p>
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
        Llevarte bien con los tres al mismo tiempo no se puede: cada frase que suma de un lado
        resta del otro. Si no declarás nada, ningún vínculo se mueve por prensa: el de la AFA
        tiende solo hacia la neutralidad entre temporadas, y la tribuna mira sobre todo los
        resultados.
      </p>
    </div>
  );
}
