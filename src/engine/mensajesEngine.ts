// Mensajes de ambiente — comisión directiva e hinchada (GDD §9 / §10 Bandeja).
// Función pura: tras una jornada de Quilmes, según el resultado y la racha,
// genera (a veces) un mensaje de aliento o amenaza para la bandeja. No spamea:
// solo dispara en situaciones notables (rachas o goleadas).

import type { MensajeInbox, Partido, SaveGame } from '../domain/types';
import type { Rng } from './rng';

type ResultadoQuilmes = 'V' | 'E' | 'D';

function resultadoDe(p: Partido, quilmesId: string): ResultadoQuilmes {
  const gf = p.localId === quilmesId ? p.golesLocal : p.golesVisitante;
  const gc = p.localId === quilmesId ? p.golesVisitante : p.golesLocal;
  return gf > gc ? 'V' : gf < gc ? 'D' : 'E';
}

function diferenciaDe(p: Partido, quilmesId: string): number {
  const gf = p.localId === quilmesId ? p.golesLocal : p.golesVisitante;
  const gc = p.localId === quilmesId ? p.golesVisitante : p.golesLocal;
  return gf - gc;
}

/** Longitud de la racha actual (de victorias o derrotas) terminada en el último partido. */
function calcularRacha(resultados: ResultadoQuilmes[]): { tipo: ResultadoQuilmes; largo: number } {
  if (resultados.length === 0) return { tipo: 'E', largo: 0 };
  const ultimo = resultados[resultados.length - 1];
  let largo = 0;
  for (let i = resultados.length - 1; i >= 0; i--) {
    if (resultados[i] === ultimo) largo++;
    else break;
  }
  return { tipo: ultimo, largo };
}

const AMENAZA_COMISION = [
  'DT, la Comisión está MUY preocupada. {largo} derrotas al hilo es inaceptable para un club como Quilmes. O esto cambia ya, o vamos a tener que tomar decisiones. Usted sabe a qué nos referimos.',
  'Reunión de urgencia en la sede: {largo} caídas consecutivas tienen a los dirigentes con la soga al cuello. La paciencia se terminó, DT. El próximo partido es una final para usted.',
  'Comunicado interno de la Comisión: la racha de {largo} derrotas erosionó la confianza. Le pedimos resultados inmediatos. El hincha cervecero no perdona.',
];

const BRONCA_HINCHADA = [
  'La hinchada está caliente: bandera en el paredón del Centenario pidiendo huevo y actitud. "Así no, muchachos". El barrio mira de reojo.',
  'Silbatina en la salida del estadio tras la derrota. Los Indios Kilmes dejaron claro que bancan al club, pero no la falta de actitud.',
];

const EUFORIA_HINCHADA = [
  '¡EL BARRIO ESTÁ DE FIESTA! {largo} triunfos seguidos y el Centenario es una caldera. Los cánticos se escuchan hasta Quilmes centro. "¡Dale Cervecero!"',
  '¡QUÉ MOMENTO! La hinchada copó las redes festejando la {largo}ª victoria al hilo. Hay ilusión grande con este equipo, DT.',
];

const ALIENTO_HINCHADA = [
  '¡GOLEADA cervecera! La hinchada se va feliz del Centenario. Noche redonda, DT. Que no se corte.',
  'Festejo grande en las tribunas tras la goleada. El barrio canta y sueña. Bien ahí, DT.',
];

const BRONCA_GOLEADA = [
  'Mazazo: la goleada en contra dolió fuerte. La Comisión pide explicaciones y la hinchada, reacción urgente. Hay que levantar cabeza.',
  'Resultado durísimo. En la sede no lo pueden creer y el hincha está dolido. Toca dar la cara, DT.',
];

function nuevoMensaje(
  save: SaveGame,
  remitente: string,
  titulo: string,
  cuerpo: string,
): MensajeInbox {
  return {
    id: `ambiente-${save.temporadaActual}-${save.jornadaActual}-${save.bandejaEntrada.length}`,
    temporada: save.temporadaActual,
    jornada: save.jornadaActual,
    remitente,
    titulo,
    cuerpo,
    leido: false,
    resuelto: true,
    opciones: [],
  };
}

/**
 * Genera (a veces) un mensaje de la comisión o la hinchada según el resultado de
 * Quilmes en la jornada y su racha. Devuelve null si no hay nada notable que decir.
 * `save` debe incluir ya el partido recién jugado en save.partidos.
 */
export function generarMensajeResultado(
  save: SaveGame,
  partidoQuilmes: Partido,
  rng: Rng,
): MensajeInbox | null {
  const quilmesId = save.clubJugador;

  const jugados = Object.values(save.partidos)
    .filter((p) => p.jugado && (p.localId === quilmesId || p.visitanteId === quilmesId))
    .sort((a, b) => a.fecha - b.fecha);
  const resultados = jugados.map((p) => resultadoDe(p, quilmesId));
  const racha = calcularRacha(resultados);
  const resultadoActual = resultadoDe(partidoQuilmes, quilmesId);
  const dif = diferenciaDe(partidoQuilmes, quilmesId);

  // Rachas (prioridad): 3+ derrotas → amenaza; 3+ victorias → euforia.
  if (resultadoActual === 'D' && racha.tipo === 'D' && racha.largo >= 3) {
    return nuevoMensaje(
      save,
      'Comisión Directiva',
      'La Comisión perdió la paciencia',
      rng.pick(AMENAZA_COMISION).replace('{largo}', String(racha.largo)),
    );
  }
  if (resultadoActual === 'V' && racha.tipo === 'V' && racha.largo >= 3) {
    return nuevoMensaje(
      save,
      'La Hinchada',
      '¡El barrio está que arde!',
      rng.pick(EUFORIA_HINCHADA).replaceAll('{largo}', String(racha.largo)),
    );
  }

  // Goleadas puntuales (dif >= 3).
  if (resultadoActual === 'V' && dif >= 3) {
    return nuevoMensaje(save, 'La Hinchada', 'Noche de fiesta', rng.pick(ALIENTO_HINCHADA));
  }
  if (resultadoActual === 'D' && dif <= -3) {
    return nuevoMensaje(save, 'Comisión Directiva', 'Golpe duro', rng.pick(BRONCA_GOLEADA));
  }

  // Derrota simple: a veces la hinchada se hace escuchar (no siempre, para no spamear).
  if (resultadoActual === 'D' && rng.chance(0.35)) {
    return nuevoMensaje(save, 'La Hinchada', 'Malestar en la tribuna', rng.pick(BRONCA_HINCHADA));
  }

  return null;
}
