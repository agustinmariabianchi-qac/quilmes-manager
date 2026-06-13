// Tipos del dominio — GDD sección 4
// Modelo puro: sin React, sin efectos. Solo datos.

export type Posicion = 'ARQ' | 'DEF' | 'MED' | 'DEL';

export interface Atributos {
  // 4-6 atributos clásicos, 1-99
  ataque: number; // capacidad ofensiva / definición
  defensa: number; // capacidad defensiva / marca
  pase: number; // creación / distribución
  fisico: number; // resistencia, velocidad, fuerza (agregado)
  arquero: number; // solo relevante para ARQ; 1 para el resto
  // media calculada según posición (no se guarda, se deriva)
}

export interface Lesion {
  activa: boolean;
  semanasRestantes: number;
}

export interface Contrato {
  salarioSemanal: number;
  expiraTemporada: number; // año
}

export interface StatsTemporada {
  partidos: number;
  goles: number;
  asistencias: number;
  amarillas: number;
  rojas: number;
}

export interface Jugador {
  id: string; // uuid estable
  nombre: string; // "Juan Pérez" — REAL
  apodo?: string;
  posicion: Posicion;
  posicionSecundaria?: Posicion;
  edad: number; // REAL
  dorsal: number; // REAL
  nacionalidad: string; // default "ARG"
  atributos: Atributos; // GENERADOS, editables
  // estado dinámico (cambia durante la partida)
  moral: number; // 0-100
  condicionFisica: number; // 0-100 (fatiga)
  lesionado: Lesion;
  contrato: Contrato;
  valorMercado: number;
  // stats acumulados de la temporada
  statsTemporada: StatsTemporada;
  // bandera de datos
  esStatGenerado: boolean; // true si los atributos son procedurales
}

export interface Equipo {
  id: string; // "quilmes"
  nombre: string; // "Quilmes Atlético Club"
  nombreCorto: string; // "Quilmes"
  apodo?: string; // "El Cervecero"
  fundacion?: number;
  estadio: string; // "Centenario Ciudad de Quilmes"
  colores: { primario: string; secundario: string };
  escudoUrl?: string;
  jugadores: string[]; // ids de jugadores
  // management
  presupuesto: number;
  reputacion: number; // 1-100, afecta fichajes y eventos
  hinchada: number; // afecta localía y finanzas
  // estado en competición
  categoriaActual: string; // id de competición
  esControladoPorJugador: boolean; // true solo para Quilmes
}

export interface ReglaAscenso {
  tipo: 'directo' | 'reducido' | 'promocion';
  cantidad: number; // cuántos ascienden por esta vía
  /** Para tipo='reducido': total de equipos en el mini-torneo. Default: 16. */
  participantes?: number;
  descripcion: string;
}

export interface ReglaDescenso {
  tipo: 'tabla-anual' | 'promedios' | 'directo';
  cantidad: number;
  descripcion: string;
}

export type CriterioDesempate =
  | 'puntos'
  | 'dif-gol'
  | 'goles-favor'
  | 'enfrentamiento-directo'
  | 'sorteo';

export interface ReglasCompeticion {
  puntosVictoria: number; // 3
  puntosEmpate: number; // 1
  ascensos: ReglaAscenso[];
  descensos: ReglaDescenso[];
  criteriosDesempate: CriterioDesempate[];
}

export interface Competicion {
  id: string; // "primera-nacional-2026"
  nombre: string; // "Primera Nacional"
  temporada: number; // 2026
  nivel: number; // 1 = Primera, 2 = Nacional, 3 = B Metro/Federal A, ...
  formato: 'zonas' | 'liga-unica' | 'apertura-clausura';
  cantidadEquipos: number;
  zonas?: number; // si formato === 'zonas'
  /** Para formato='zonas': lista de listas de ids por zona (índice = nº de zona). */
  zonaEquipos?: string[][];
  equipos: string[]; // ids de equipos
  // REGLAS — todo editable, incluso a mitad de torneo (evento AFA)
  reglas: ReglasCompeticion;
  // ascenso/descenso entre categorías
  ascenderA?: string; // id de la categoría superior
  descenderA?: string; // id de la categoría inferior
}

export type TipoEventoPartido = 'gol' | 'amarilla' | 'roja' | 'lesion' | 'cambio' | 'ocasion';

export interface EventoPartido {
  minuto: number;
  tipo: TipoEventoPartido;
  equipoId: string;
  jugadorId: string;
  relato: string; // "¡GOOOL de Quilmes! Definió...".
}

export interface Partido {
  id: string;
  competicionId: string;
  fecha: number; // nº de jornada
  localId: string;
  visitanteId: string;
  jugado: boolean;
  golesLocal: number;
  golesVisitante: number;
  eventos: EventoPartido[];
}

export interface OpcionInbox {
  etiqueta: string; // "Pagarle a la bruja"
  eventoId: string; // definición de evento que origina el mensaje
  indiceOpcion: number; // índice de la opción dentro de la definición
}

export interface MensajeInbox {
  id: string;
  temporada: number;
  jornada: number;
  remitente: string; // "Directivos", "AFA", ...
  titulo: string;
  cuerpo: string;
  leido: boolean;
  resuelto: boolean; // true si ya se eligió una opción (o no tenía opciones)
  opciones: OpcionInbox[];
}

export type ValorFlag = boolean | number | string;

export interface SaveGame {
  version: string;
  seed: string; // para RNG determinista
  fechaCreacion: string;
  temporadaActual: number; // 2026, 2027...
  jornadaActual: number;
  // mundo
  equipos: Record<string, Equipo>;
  jugadores: Record<string, Jugador>;
  competiciones: Record<string, Competicion>;
  partidos: Record<string, Partido>;
  // estado del club del jugador (Quilmes)
  clubJugador: string; // "quilmes"
  // sistema de eventos
  flags: Record<string, ValorFlag>; // ej: { maldicionBruja: true, temporadasSinAscender: 3 }
  bandejaEntrada: MensajeInbox[];
  // historial
  palmares: { temporada: number; logro: string }[];
}
