// Pantalla SIMULAR TEMPORADA — wizard que define el plan de juego (táctica,
// prioridades, mercado), simula la temporada completa y muestra el resumen.

import { useMemo, useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import {
  PESOS_NEUTROS,
  RELACIONES,
  simularTemporadaCompleta,
  type ConfigSimulacion,
  type PesosRelacion,
  type PoliticaDilemas,
  type PoliticaOfertas,
  type ProgresoSimulacion,
  type Relacion,
  type ResumenTemporada,
} from '../../state/simuladorTemporada';
import { FORMACIONES } from '../../engine/matchEngine';
import { buscarJugadoresDisponibles, listarMercadoPrimera } from '../../engine/transferEngine';
import { calcularMedia } from '../../data/proceduralGen';
import type { Jugador, NombreFormacion, SistemaJuego } from '../../domain/types';

type Paso = 'tactica' | 'prioridades' | 'mercado' | 'confirmar' | 'simulando' | 'resultados';

const PLANTEL_MINIMO = 16;

const SISTEMAS: { id: SistemaJuego; label: string; detalle: string }[] = [
  { id: 'ofensivo', label: 'OFENSIVO', detalle: 'A ganar los partidos arriba: más goles a favor… y en contra.' },
  { id: 'equilibrado', label: 'EQUILIBRADO', detalle: 'Sin volverse locos: el clásico punto medio.' },
  { id: 'defensivo', label: 'DEFENSIVO', detalle: 'Primero el cero: cuesta ganar, cuesta perder.' },
];

const OFERTAS: { id: PoliticaOfertas; label: string; detalle: string }[] = [
  { id: 'retener', label: 'NO SE VENDE NADIE', detalle: 'Las figuras se quedan aunque llueva plata del exterior.' },
  { id: 'solo-grandes', label: 'SOLO OFERTAS IRRESISTIBLES', detalle: 'Se vende únicamente si ofrecen 150% del valor o más.' },
  { id: 'vender', label: 'VENDER Y HACER CAJA', detalle: 'Toda oferta del exterior se acepta: el club necesita plata.' },
];

const DILEMAS: { id: PoliticaDilemas; label: string; detalle: string }[] = [
  { id: 'prudente', label: 'MANO PRUDENTE', detalle: 'Ante cada dilema del club, la opción segura.' },
  { id: 'audaz', label: 'MANO AUDAZ', detalle: 'Ante cada dilema, la jugada arriesgada.' },
];

/**
 * Las dos preguntas que definen a quién va a cuidar el DT durante la temporada.
 * A propósito NO se pregunta "¿con quién te querés llevar bien?": se pregunta
 * por escenas del oficio, y la respuesta delata la prioridad. Cada respuesta
 * suma un punto a su relación; contestar las dos para el mismo lado deja un DT
 * de bandera única, repartirlas deja un primario y un secundario.
 */
interface PreguntaPerfil {
  id: 'micrófono' | 'centenario';
  enunciado: string;
  opciones: { texto: string; relacion: Relacion }[];
}

const PREGUNTAS_PERFIL: PreguntaPerfil[] = [
  {
    id: 'micrófono',
    enunciado:
      'Termina el partido, el línea te anuló un gol que estaba bien y te meten un micrófono en la cara. ¿Qué decís?',
    opciones: [
      {
        texto: 'Que el error es humano y que el reglamento está para respetarlo',
        relacion: 'afa',
      },
      {
        texto: 'Que a Quilmes lo perjudican siempre y que la gente ya lo sabe',
        relacion: 'hinchada',
      },
      {
        texto: 'Que mis jugadores dejaron todo y que un fallo no los define',
        relacion: 'vestuario',
      },
    ],
  },
  {
    id: 'centenario',
    enunciado:
      'Última fecha. Un viejo hincha te para en la puerta del Centenario. ¿Qué te gustaría escucharle decir?',
    opciones: [
      {
        texto: '"Volvimos a ser un club serio, de los que se respetan en las oficinas"',
        relacion: 'afa',
      },
      { texto: '"Me hiciste emocionar como cuando era pibe"', relacion: 'hinchada' },
      { texto: '"Se nota que estos muchachos se matan por vos"', relacion: 'vestuario' },
    ],
  },
];

const NOMBRE_RELACION: Record<Relacion, string> = {
  afa: 'la AFA',
  hinchada: 'la hinchada',
  vestuario: 'el vestuario',
};

/** Traduce las respuestas a pesos y arma la frase que resume el perfil. */
function perfilDe(pesos: PesosRelacion): string {
  const ordenadas = [...RELACIONES]
    .filter((r) => pesos[r] > 0)
    .sort((a, b) => pesos[b] - pesos[a]);
  if (ordenadas.length === 0) return 'Sin preferencias: cada dilema se resuelve por instinto.';
  if (ordenadas.length === 1) return `Todo por ${NOMBRE_RELACION[ordenadas[0]]}, sin medias tintas.`;
  return `Primero ${NOMBRE_RELACION[ordenadas[0]]}; después, ${NOMBRE_RELACION[ordenadas[1]]}.`;
}

function plata(n: number): string {
  return `$${n.toLocaleString('es-AR')}`;
}

export default function SimularTemporada() {
  const save = useGameStore((s) => s.save);
  const irA = useUiStore((s) => s.irA);

  const [paso, setPaso] = useState<Paso>('tactica');
  const [formacion, setFormacion] = useState<NombreFormacion>(
    save?.tacticaJugador.formacion ?? '4-4-2',
  );
  const [sistema, setSistema] = useState<SistemaJuego>(
    save?.tacticaJugador.sistema ?? 'equilibrado',
  );
  const [politicaOfertas, setPoliticaOfertas] = useState<PoliticaOfertas>('solo-grandes');
  const [politicaDilemas, setPoliticaDilemas] = useState<PoliticaDilemas>('prudente');
  // Respuesta elegida en cada pregunta de perfil (índice dentro de sus opciones).
  const [respuestas, setRespuestas] = useState<Record<string, number>>({});
  const [ventas, setVentas] = useState<string[]>([]);
  const [compras, setCompras] = useState<{ jugadorId: string; equipoActualId: string }[]>([]);
  const [progreso, setProgreso] = useState<ProgresoSimulacion | null>(null);
  const [resumen, setResumen] = useState<ResumenTemporada | null>(null);
  const [error, setError] = useState<string | null>(null);

  const quilmesId = save?.clubJugador ?? '';

  const plantel = useMemo(() => {
    if (!save) return [];
    return save.equipos[quilmesId].jugadores
      .map((id) => save.jugadores[id])
      .filter((j): j is Jugador => Boolean(j))
      .sort((a, b) => b.valorMercado - a.valorMercado);
  }, [save, quilmesId]);

  // Cada respuesta suma un punto a la relación que delata.
  const prioridades: PesosRelacion = PREGUNTAS_PERFIL.reduce((acc, p) => {
    const elegida = respuestas[p.id];
    if (elegida === undefined) return acc;
    const relacion = p.opciones[elegida].relacion;
    return { ...acc, [relacion]: acc[relacion] + 1 };
  }, PESOS_NEUTROS);
  const perfilCompleto = PREGUNTAS_PERFIL.every((p) => respuestas[p.id] !== undefined);

  if (!save) return null;

  const presupuesto = save.equipos[quilmesId].presupuesto;
  const totalVentas = ventas.reduce(
    (s, id) => s + (save.jugadores[id]?.valorMercado ?? 0), 0,
  );
  const totalCompras = compras.reduce(
    (s, c) => s + (save.jugadores[c.jugadorId]?.valorMercado ?? 0), 0,
  );
  const presupuestoProyectado = presupuesto + totalVentas - totalCompras;
  const plantelFinal = plantel.length - ventas.length + compras.length;

  // Candidatos a comprar: mercado del Nacional + los de Primera que se puedan
  // pagar con el presupuesto proyectado. Los mejores primero.
  const candidatosCompra = (() => {
    // Tope de búsqueda: todo lo gastable (presupuesto + ventas marcadas). Los
    // que exceden el saldo restante quedan visibles pero deshabilitados.
    const tope = Math.max(0, presupuesto + totalVentas);
    const nacional = buscarJugadoresDisponibles(save, tope);
    const primera = listarMercadoPrimera(save).filter((c) => c.jugador.valorMercado <= tope);
    const vistos = new Set<string>();
    return [...nacional, ...primera]
      .filter((c) => {
        if (vistos.has(c.jugador.id)) return false;
        vistos.add(c.jugador.id);
        return true;
      })
      .sort(
        (a, b) =>
          calcularMedia(b.jugador.posicion, b.jugador.atributos) -
          calcularMedia(a.jugador.posicion, a.jugador.atributos),
      )
      .slice(0, 20);
  })();

  const toggleVenta = (id: string) =>
    setVentas(ventas.includes(id) ? ventas.filter((x) => x !== id) : [...ventas, id]);

  const toggleCompra = (jugadorId: string, equipoActualId: string) => {
    if (compras.some((c) => c.jugadorId === jugadorId)) {
      setCompras(compras.filter((c) => c.jugadorId !== jugadorId));
    } else {
      setCompras([...compras, { jugadorId, equipoActualId }]);
    }
  };

  const arrancar = async () => {
    setPaso('simulando');
    setError(null);
    const config: ConfigSimulacion = {
      formacion, sistema, politicaOfertas, politicaDilemas, prioridades, ventas, compras,
    };
    try {
      const res = await simularTemporadaCompleta(config, setProgreso);
      setResumen(res);
      setPaso('resultados');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'La simulación falló.');
      setPaso('confirmar');
    }
  };

  const balance = resumen ? resumen.presupuestoFinal - resumen.presupuestoInicial : 0;

  return (
    <div className="pantalla-inner simtemp">
      <div className="sub-header">
        <span>⏩ SIMULAR TEMPORADA {save.temporadaActual}</span>
        {paso !== 'simulando' && paso !== 'resultados' && (
          <button className="titulo-volver" onClick={() => irA('escritorio')}>‹ CANCELAR</button>
        )}
      </div>

      {/* Pasos del wizard */}
      {paso !== 'simulando' && paso !== 'resultados' && (
        <div className="simtemp-pasos">
          {(['tactica', 'prioridades', 'mercado', 'confirmar'] as const).map((p, i) => (
            <span key={p} className={`simtemp-paso ${paso === p ? 'activo' : ''}`}>
              {i + 1}. {p === 'tactica' ? 'TÁCTICA' : p === 'prioridades' ? 'PRIORIDADES' : p === 'mercado' ? 'MERCADO' : 'CONFIRMAR'}
            </span>
          ))}
        </div>
      )}

      {paso === 'tactica' && (
        <div className="simtemp-panel">
          <p className="simtemp-pregunta">¿Cómo juega tu Quilmes esta temporada?</p>
          <div className="simtemp-grupo">
            <span className="simtemp-label">FORMACIÓN</span>
            <div className="simtemp-opciones-fila">
              {(Object.keys(FORMACIONES) as NombreFormacion[]).map((f) => (
                <button
                  key={f}
                  className={`simtemp-chip ${formacion === f ? 'sel' : ''}`}
                  onClick={() => setFormacion(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div className="simtemp-grupo">
            <span className="simtemp-label">MENTALIDAD</span>
            {SISTEMAS.map((s) => (
              <button
                key={s.id}
                className={`simtemp-opcion ${sistema === s.id ? 'sel' : ''}`}
                onClick={() => setSistema(s.id)}
              >
                <span className="simtemp-opcion-titulo">{s.label}</span>
                <span className="simtemp-opcion-detalle">{s.detalle}</span>
              </button>
            ))}
          </div>
          <div className="simtemp-nav">
            <button className="btn-jugar" onClick={() => setPaso('prioridades')}>SIGUIENTE ▶</button>
          </div>
        </div>
      )}

      {paso === 'prioridades' && (
        <div className="simtemp-panel">
          <p className="simtemp-pregunta">Si llega una oferta del exterior por una figura…</p>
          <div className="simtemp-grupo">
            {OFERTAS.map((o) => (
              <button
                key={o.id}
                className={`simtemp-opcion ${politicaOfertas === o.id ? 'sel' : ''}`}
                onClick={() => setPoliticaOfertas(o.id)}
              >
                <span className="simtemp-opcion-titulo">{o.label}</span>
                <span className="simtemp-opcion-detalle">{o.detalle}</span>
              </button>
            ))}
          </div>
          <p className="simtemp-pregunta">Y ante los dilemas del club (bruja, vestuario, AFA…)</p>
          <div className="simtemp-grupo">
            {DILEMAS.map((d) => (
              <button
                key={d.id}
                className={`simtemp-opcion ${politicaDilemas === d.id ? 'sel' : ''}`}
                onClick={() => setPoliticaDilemas(d.id)}
              >
                <span className="simtemp-opcion-titulo">{d.label}</span>
                <span className="simtemp-opcion-detalle">{d.detalle}</span>
              </button>
            ))}
          </div>

          {/* Perfil del DT: define a quién cuida sin preguntárselo de frente. */}
          {PREGUNTAS_PERFIL.map((p) => (
            <div key={p.id}>
              <p className="simtemp-pregunta">{p.enunciado}</p>
              <div className="simtemp-grupo">
                {p.opciones.map((op, i) => (
                  <button
                    key={i}
                    className={`simtemp-opcion ${respuestas[p.id] === i ? 'sel' : ''}`}
                    onClick={() => setRespuestas((prev) => ({ ...prev, [p.id]: i }))}
                  >
                    <span className="simtemp-opcion-titulo">{op.texto}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!perfilCompleto && (
            <p className="simtemp-aviso">
              ⚠ Contestá las dos: de ahí sale a quién vas a cuidar cuando haya que elegir.
            </p>
          )}

          <div className="simtemp-nav">
            <button onClick={() => setPaso('tactica')}>‹ ATRÁS</button>
            <button
              className="btn-jugar"
              disabled={!perfilCompleto}
              onClick={() => setPaso('mercado')}
            >
              SIGUIENTE ▶
            </button>
          </div>
        </div>
      )}

      {paso === 'mercado' && (
        <div className="simtemp-panel">
          <div className="simtemp-mercado-resumen">
            <span>PRESUPUESTO: {plata(presupuesto)}</span>
            <span className={presupuestoProyectado < 0 ? 'rojo' : ''}>
              PROYECTADO: {plata(presupuestoProyectado)}
            </span>
            <span className={plantelFinal < PLANTEL_MINIMO ? 'rojo' : ''}>
              PLANTEL: {plantelFinal} jugadores
            </span>
          </div>
          <div className="simtemp-mercado-cols">
            <div className="simtemp-mercado-col">
              <span className="simtemp-label">VENDER (tocá para marcar)</span>
              <div className="simtemp-lista">
                {plantel.slice(0, 14).map((j) => (
                  <button
                    key={j.id}
                    className={`simtemp-fila ${ventas.includes(j.id) ? 'sel-venta' : ''}`}
                    onClick={() => toggleVenta(j.id)}
                  >
                    <span className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</span>
                    <span className="simtemp-fila-nombre">{j.nombre}</span>
                    <span className="simtemp-fila-datos">
                      {calcularMedia(j.posicion, j.atributos)} · {j.edad} años · {plata(j.valorMercado)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="simtemp-mercado-col">
              <span className="simtemp-label">COMPRAR (a valor de mercado)</span>
              <div className="simtemp-lista">
                {candidatosCompra.length === 0 && (
                  <p className="detalle" style={{ padding: 6 }}>
                    No hay refuerzos al alcance del presupuesto.
                  </p>
                )}
                {candidatosCompra.map(({ jugador: j, equipoActualId }) => {
                  const marcado = compras.some((c) => c.jugadorId === j.id);
                  const inalcanzable = !marcado && j.valorMercado > presupuestoProyectado;
                  return (
                    <button
                      key={j.id}
                      className={`simtemp-fila ${marcado ? 'sel-compra' : ''}`}
                      disabled={inalcanzable}
                      onClick={() => toggleCompra(j.id, equipoActualId)}
                    >
                      <span className={`pos pos-${j.posicion.toLowerCase()}`}>{j.posicion}</span>
                      <span className="simtemp-fila-nombre">{j.nombre}</span>
                      <span className="simtemp-fila-datos">
                        {calcularMedia(j.posicion, j.atributos)} · {j.edad} años · {plata(j.valorMercado)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          {presupuestoProyectado < 0 && (
            <p className="simtemp-aviso">
              ⚠ El presupuesto proyectado es negativo: marcá jugadores para VENDER (o sacá alguna
              compra) hasta que quede en $0 o más para poder avanzar.
            </p>
          )}
          {plantelFinal < PLANTEL_MINIMO && (
            <p className="simtemp-aviso">
              ⚠ El plantel no puede quedar con menos de {PLANTEL_MINIMO} jugadores.
            </p>
          )}
          <div className="simtemp-nav">
            <button onClick={() => setPaso('prioridades')}>‹ ATRÁS</button>
            <button
              className="btn-jugar"
              disabled={presupuestoProyectado < 0 || plantelFinal < PLANTEL_MINIMO}
              onClick={() => setPaso('confirmar')}
            >
              SIGUIENTE ▶
            </button>
          </div>
        </div>
      )}

      {paso === 'confirmar' && (
        <div className="simtemp-panel">
          <p className="simtemp-pregunta">El plan de la temporada {save.temporadaActual}:</p>
          <div className="simtemp-confirmar">
            <div><span className="simtemp-label">TÁCTICA</span> {formacion} · {SISTEMAS.find((s) => s.id === sistema)?.label}</div>
            <div><span className="simtemp-label">OFERTAS</span> {OFERTAS.find((o) => o.id === politicaOfertas)?.label}</div>
            <div><span className="simtemp-label">DILEMAS</span> {DILEMAS.find((d) => d.id === politicaDilemas)?.label}</div>
            <div><span className="simtemp-label">TU GENTE</span> {perfilDe(prioridades)}</div>
            <div>
              <span className="simtemp-label">VENTAS</span>{' '}
              {ventas.length === 0
                ? 'ninguna'
                : ventas.map((id) => save.jugadores[id]?.nombre).join(', ') + ` (+${plata(totalVentas)})`}
            </div>
            <div>
              <span className="simtemp-label">COMPRAS</span>{' '}
              {compras.length === 0
                ? 'ninguna'
                : compras.map((c) => save.jugadores[c.jugadorId]?.nombre).join(', ') + ` (−${plata(totalCompras)})`}
            </div>
          </div>
          <p className="simtemp-detalle-aviso">
            Se simula la temporada entera de un tirón: partidos, mercado, dilemas,
            fases finales y copas. No hay vuelta atrás — el resultado queda guardado.
          </p>
          {error && <p className="simtemp-aviso">⚠ {error}</p>}
          <div className="simtemp-nav">
            <button onClick={() => setPaso('mercado')}>‹ ATRÁS</button>
            <button className="btn-jugar" onClick={arrancar}>⏩ SIMULAR LA TEMPORADA</button>
          </div>
        </div>
      )}

      {paso === 'simulando' && (
        <div className="simtemp-panel simtemp-simulando">
          <p className="simtemp-pregunta">SIMULANDO TEMPORADA {save.temporadaActual}…</p>
          <div className="simtemp-barra">
            <div
              className="simtemp-barra-relleno"
              style={{
                width: progreso && progreso.total > 0
                  ? `${Math.min(100, Math.round((progreso.jornada / progreso.total) * 100))}%`
                  : '5%',
              }}
            />
          </div>
          <p className="detalle">{progreso?.etiqueta ?? 'Preparando…'}</p>
        </div>
      )}

      {paso === 'resultados' && resumen && (
        <div className="simtemp-panel simtemp-resultados">
          <p className="simtemp-pregunta">★ TEMPORADA {resumen.temporada} — {resumen.nombreCompeticion} ★</p>

          {resumen.logros.length > 0 && (
            <div className="simtemp-logros">
              {resumen.logros.map((l, i) => (
                <p key={i} className="simtemp-logro">🏆 {l}</p>
              ))}
            </div>
          )}
          {resumen.copa && <p className="simtemp-logro">🌎 {resumen.copa}</p>}
          {resumen.categoriaAntes !== resumen.categoriaDespues && (
            <p className={`simtemp-logro ${resumen.descendio ? 'malo' : ''}`}>
              {resumen.descendio ? '▼' : '▲'} {resumen.categoriaAntes} → {resumen.categoriaDespues}
            </p>
          )}

          <div className="simtemp-res-grid">
            <div className="simtemp-res-caja">
              <span className="simtemp-label">CAMPAÑA</span>
              {resumen.posicionFinal && <p>{resumen.posicionFinal}° en su zona</p>}
              <p>
                {resumen.record.pj} PJ — {resumen.record.pg}G {resumen.record.pe}E {resumen.record.pp}P
              </p>
              <p>{resumen.record.gf} GF · {resumen.record.gc} GC</p>
            </div>
            <div className="simtemp-res-caja">
              <span className="simtemp-label">GOLEADORES</span>
              {resumen.goleadores.length === 0 && <p className="detalle">Sin goles propios…</p>}
              {resumen.goleadores.map((g) => (
                <p key={g.nombre}>{g.nombre} — {g.goles}G {g.asistencias}A</p>
              ))}
            </div>
            <div className="simtemp-res-caja">
              <span className="simtemp-label">FINANZAS</span>
              <p>Inicial: {plata(resumen.presupuestoInicial)}</p>
              <p>Final: {plata(resumen.presupuestoFinal)}</p>
              <p className={balance < 0 ? 'rojo' : 'verde'}>
                {balance >= 0 ? '+' : ''}{plata(balance)}
              </p>
            </div>
            <div className="simtemp-res-caja">
              <span className="simtemp-label">TU GENTE</span>
              <p>AFA: {resumen.relaciones.afa}</p>
              <p>Hinchada: {resumen.relaciones.hinchada}</p>
              <p>Vestuario: {resumen.relaciones.vestuario}</p>
              <p className="detalle">
                {resumen.declaraciones === 0
                  ? 'No hablaste con la prensa en todo el año.'
                  : `Hablaste ${resumen.declaraciones} ${resumen.declaraciones === 1 ? 'vez' : 'veces'} ante los micrófonos.`}
              </p>
            </div>
            <div className="simtemp-res-caja">
              <span className="simtemp-label">MOVIMIENTOS</span>
              {resumen.ventas.map((v) => (
                <p key={v.nombre}>← {v.nombre} ({plata(v.monto)})</p>
              ))}
              {resumen.compras.map((c) => (
                <p key={c.nombre}>→ {c.nombre} ({plata(c.monto)})</p>
              ))}
              {resumen.bajasTemporada.map((n) => (
                <p key={n}>← {n} (oferta del exterior)</p>
              ))}
              {resumen.ventas.length + resumen.compras.length + resumen.bajasTemporada.length === 0 && (
                <p className="detalle">Sin movimientos.</p>
              )}
            </div>
          </div>

          <div className="simtemp-nav">
            <button className="btn-jugar" onClick={() => irA('escritorio')}>
              ▶ CONTINUAR EN LA TEMPORADA {save.temporadaActual}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
