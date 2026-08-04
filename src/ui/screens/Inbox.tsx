// Pantalla Bandeja de entrada — GDD §10 Fase 7.
// Lista los mensajes/eventos (bruja, AFA) ordenados por jornada desc. Los no
// resueltos muestran sus opciones como botones; los resueltos quedan colapsados.

import { useEffect } from 'react';
import { useGameStore } from '../../state/gameStore';
import { useUiStore } from '../../state/uiStore';
import type { MensajeInbox } from '../../domain/types';

export default function Inbox() {
  const save = useGameStore((s) => s.save);
  const elegirOpcionMensaje = useGameStore((s) => s.elegirOpcionMensaje);
  const resolverOfertaExterior = useGameStore((s) => s.resolverOfertaExterior);
  const marcarMensajesLeidos = useGameStore((s) => s.marcarMensajesLeidos);
  const irA = useUiStore((s) => s.irA);

  // Al abrir la bandeja, todo queda leído (apaga el indicador del escritorio).
  // También se re-dispara si la bandeja cambia mientras la pantalla sigue
  // abierta: resolver una decisión puede agregar un mensaje de "resultado"
  // nuevo (sin leer) que ya está a la vista, y si no lo marcamos acá queda
  // colgado como no leído aunque el jugador ya lo vio (bug: la burbujita
  // reaparece al volver al escritorio sin que haya nada nuevo que mostrar).
  useEffect(() => {
    marcarMensajesLeidos();
  }, [marcarMensajesLeidos, save?.bandejaEntrada]);

  if (!save) return null;

  // Las decisiones sin tomar van SIEMPRE arriba (son las que frenan el juego);
  // después el resto, de más nuevo a más viejo.
  const esPendiente = (m: MensajeInbox) =>
    !m.resuelto && (m.opciones.length > 0 || Boolean(m.oferta));
  const mensajes: MensajeInbox[] = [...save.bandejaEntrada].sort(
    (a, b) =>
      Number(esPendiente(b)) - Number(esPendiente(a)) ||
      b.temporada - a.temporada ||
      b.jornada - a.jornada,
  );

  return (
    <div className="pantalla-inner">
      <div className="sub-header">
        <button onClick={() => irA('escritorio')}>&lt; VOLVER</button>
        <span>BANDEJA DE ENTRADA</span>
        <span>{mensajes.length} mensaje{mensajes.length === 1 ? '' : 's'}</span>
      </div>

      {mensajes.length === 0 && (
        <p style={{ color: 'var(--gris-ventana)', padding: '16px', textAlign: 'center' }}>
          No hay mensajes. Las novedades del club aparecerán acá.
        </p>
      )}

      <div className="inbox-lista">
        {mensajes.map((m) => {
          const esOferta = Boolean(m.oferta);
          const pendiente = !m.resuelto && (m.opciones.length > 0 || esOferta);
          return (
            <div
              key={m.id}
              className={`inbox-msg${pendiente ? ' inbox-pendiente' : ' inbox-resuelto'}`}
            >
              <div className="inbox-msg-head">
                <span className="inbox-remitente">{m.remitente}</span>
                <span className="inbox-fecha">
                  T.{m.temporada} · J.{m.jornada}
                </span>
              </div>
              <div className="inbox-titulo">{m.titulo}</div>
              <p className="inbox-cuerpo">{m.cuerpo}</p>

              {pendiente ? (
                <div className="inbox-opciones">
                  {esOferta ? (
                    <>
                      <button
                        className="inbox-opcion"
                        onClick={() => resolverOfertaExterior(m.id, true)}
                      >
                        Aceptar
                      </button>
                      <button
                        className="inbox-opcion"
                        onClick={() => resolverOfertaExterior(m.id, false)}
                      >
                        Rechazar
                      </button>
                    </>
                  ) : (
                    m.opciones.map((op, i) => (
                      <button
                        key={i}
                        className="inbox-opcion"
                        onClick={() => elegirOpcionMensaje(m.id, op.indiceOpcion)}
                      >
                        {op.etiqueta}
                      </button>
                    ))
                  )}
                </div>
              ) : (
                (m.opciones.length > 0 || esOferta) && (
                  <span className="inbox-decidido">✓ Decisión tomada</span>
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
