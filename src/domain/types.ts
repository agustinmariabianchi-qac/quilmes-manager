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
  /** Vallas invictas (clean sheets) acumuladas — métrica defensiva para ARQ/DEF. */
  vallasInvictas?: number;
}

/**
 * Rasgo de personalidad del jugador — insumo de los eventos de vestuario
 * (src/engine/vestuarioEngine.ts). Se asigna LAZY y de forma determinista
 * (seed del save + id del jugador) la primera vez que hace falta: los saves
 * viejos no lo traen y no necesitan migración.
 */
export type Personalidad = 'profesional' | 'lider' | 'fiestero' | 'conflictivo';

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
  /** Número de jornada hasta la cual el jugador está suspendido (inclusive). */
  suspendidoHasta?: number;
  contrato: Contrato;
  valorMercado: number;
  // stats acumulados de la temporada
  statsTemporada: StatsTemporada;
  // bandera de datos
  esStatGenerado: boolean; // true si los atributos son procedurales
  /** Techo de desarrollo (media máxima que puede alcanzar progresando). */
  potencial?: number;
  /** true si es un juvenil de cantera (16-18) generado al inicio de temporada. */
  esJuvenil?: boolean;
  /**
   * Leyenda del fútbol (hoy: solo Messi). No declina ni se retira hasta los 45
   * y su presencia en cancha potencia a todo su equipo (aura en calcularFuerzas).
   */
  leyenda?: boolean;
  /**
   * Forma / racha anímica (0-100). A diferencia de moral (reacciona al humor
   * del plantel), forma reacciona al desempeño individual reciente (goles,
   * asistencias, vallas, resultado). Default 50 vía formaDe() — ausente en
   * saves viejos de la beta. Ver src/engine/formaEngine.ts.
   */
  forma?: number;
  /**
   * Rasgo de personalidad (ver Personalidad). Ausente en saves viejos y en
   * jugadores que todavía no lo necesitaron: vestuarioEngine.personalidadDe()
   * lo deriva de la seed del save cuando hace falta.
   */
  personalidad?: Personalidad;
  /**
   * El DT lo puso en la lista de transferibles (evento "Sacalo del plantel"):
   * los clubes preguntan mucho más por él y con un descuento leve.
   */
  transferible?: boolean;
  /**
   * Quedó enojado con el cuerpo técnico tras un evento de vestuario (se le
   * bancó al compañero que quería echar). Marca de color: el golpe de moral ya
   * se aplicó al resolver.
   */
  enConflicto?: boolean;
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
  categoriaActual: string; // id de competición (o "exterior-<liga>" para el exterior)
  esControladoPorJugador: boolean; // true solo para Quilmes
  // ── Metadata del exterior (PLAN-EXTERIOR.md) ────────────────────────────────
  // Solo presente en equipos con categoriaActual "exterior-…" (ligas
  // internacionales cargadas para consulta/mercado; sin competición). Se guardan
  // como tres campos opcionales sueltos (no un objeto anidado) porque replican
  // 1:1 la metadata del JSON de origen y así los filtros/UI acceden sin unwrap.
  /** Tier de reputación del exterior: 1 = élite europea … 4 = Sudamericana. */
  tierExterior?: 1 | 2 | 3 | 4;
  /** Región del exterior: "sudamerica" | "europa" | "asia". */
  region?: string;
  /** Slug de la liga del exterior (ej: "premier-league"). */
  liga?: string;
}

export interface ReglaAscenso {
  tipo: 'directo' | 'reducido' | 'promocion' | 'final-zonas';
  cantidad: number; // cuántos ascienden por esta vía
  /** Para tipo='reducido': total de equipos en el mini-torneo. Default: 16. */
  participantes?: number;
  descripcion: string;
}

export interface ReglaDescenso {
  tipo: 'tabla-anual' | 'promedios' | 'directo';
  cantidad: number;
  /**
   * Para formato 'zonas': si es true, `cantidad` es la cantidad de descensos
   * POR ZONA (descenso simétrico: bajan los últimos de cada zona). Si es false
   * o ausente, `cantidad` es el total sobre una tabla anual combinada.
   */
  porZona?: boolean;
  /** Para tipo='promedios': cuántas temporadas se acumulan (default 3). */
  temporadasAcumular?: number;
  descripcion: string;
}

export type CriterioDesempate =
  | 'puntos'
  | 'dif-gol'
  | 'goles-favor'
  | 'enfrentamiento-directo'
  | 'sorteo';

/** Configuración extra para formato='apertura-clausura' (Liga Profesional). */
export interface ConfigAperturaClausura {
  /** Equipos de cada zona que avanzan al playoff (default 8). */
  playoffPorZona: number;
}

/**
 * Registro de un campeón histórico: se añade al save cada vez que se corona
 * un campeón (Apertura, Clausura, Campeón de Liga, Reducido, etc.).
 */
export interface CampeonHistorico {
  temporada: number;
  competicionId: string;
  competicionNombre: string;
  equipoId: string;
  /** 'apertura' | 'clausura' | 'liga' | 'reducido' | 'campeonato' */
  tipo: string;
}

/**
 * Tono general de la temporada cerrada. Pinta la placa compartible: dorado si
 * hubo gloria, celeste si estuvo bien, gris si fue del montón, rojo si fue un
 * desastre.
 */
export type TonoResumen = 'gloria' | 'buena' | 'neutral' | 'desastre';

/**
 * Resumen de la temporada que acaba de cerrar, pensado para convertirse en una
 * imagen y compartirse por WhatsApp. Se guarda en el save para que la placa se
 * pueda volver a abrir desde el escritorio.
 */
export interface ResumenTemporada {
  temporada: number;
  club: string;
  /** Categoría donde se jugó la temporada (nombre legible). */
  categoria: string;
  /** Posición final; null si la temporada no dejó tabla (p. ej. save raro). */
  posicion: number | null;
  /** "en su zona" / "en la tabla anual" — contexto de la posición. */
  contextoPosicion: string;
  /** Récord de TODOS los partidos jugados en la temporada (liga + copas + playoffs). */
  pj: number;
  pg: number;
  pe: number;
  pp: number;
  gf: number;
  gc: number;
  /** Titular grande de la placa: "¡ASCENSO!", "DESCENSO", "CAMPEÓN DEL MUNDO". */
  veredicto: string;
  tono: TonoResumen;
  /** Logros de la temporada, ya redactados (máximo 4 en la placa). */
  logros: string[];
  goleador: { nombre: string; goles: number } | null;
  /** Una oración sobre cómo quedó el DT con el plantel. */
  fraseVestuario: string;
  /** Una oración sobre cómo quedó el DT con la AFA. */
  fraseAfa: string;
  /** Remate humorístico al pie de la placa. */
  remate: string;
  /** Estrellas del escudo al cierre (ganadas en la partida). */
  palmares: { locales: number; internacionales: number; mundiales: number };
  /** true una vez que el jugador cerró la placa: no se vuelve a abrir sola. */
  visto?: boolean;
}

/** Puntos y PJ de una sola temporada en fase de zonas, para calcular promedios. */
export interface TemporadaPromedios {
  temporada: number;
  /** Puntos obtenidos únicamente en la fase de zonas (los playoffs no cuentan). */
  puntosZonas: number;
  pjZonas: number;
}

/** Historial de promedios de un equipo: se guardan las últimas N temporadas. */
export interface HistorialPromedios {
  temporadas: TemporadaPromedios[];
}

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
  zonas?: number; // si formato === 'zonas' o 'apertura-clausura'
  /** Para formato='zonas' o 'apertura-clausura': listas de ids por zona (índice = nº de zona). */
  zonaEquipos?: string[][];
  equipos: string[]; // ids de equipos
  // REGLAS — todo editable, incluso a mitad de torneo (evento AFA)
  reglas: ReglasCompeticion;
  // ascenso/descenso entre categorías
  ascenderA?: string; // id de la categoría superior
  descenderA?: string; // id de la categoría inferior
  /** Flags de modificadores en caliente (ej: golVisitanteDobleReducido). Seteados por eventos AFA. */
  flags?: Record<string, ValorFlag>;
  /** Configuración extra solo para formato='apertura-clausura'. */
  configAperturaClausura?: ConfigAperturaClausura;
}

export type TipoEventoPartido = 'gol' | 'amarilla' | 'roja' | 'lesion' | 'cambio' | 'ocasion';

export interface EventoPartido {
  minuto: number;
  tipo: TipoEventoPartido;
  equipoId: string;
  jugadorId: string;
  relato: string; // "¡GOOOL de Quilmes! Definió...".
  /** Autor de la asistencia (solo en tipo 'gol'; ausente = jugada individual). */
  asistenteId?: string;
}

export interface Partido {
  id: string;
  competicionId: string;
  fecha: number; // nº de jornada global de la temporada
  localId: string;
  visitanteId: string;
  jugado: boolean;
  golesLocal: number;
  golesVisitante: number;
  eventos: EventoPartido[];
  /**
   * Sub-torneo al que pertenece el partido.
   * En formato 'apertura-clausura': 'apertura' | 'clausura' | 'playoff-apertura' | 'playoff-clausura'.
   * En formato 'zonas': 'reducido' para partidos del Reducido interactivo.
   * Ausente en partidos de liga regular.
   */
  subTorneo?: string;
  /** Resultado de la tanda de penales (solo en empates de partidos de eliminación directa). */
  penalesLocal?: number;
  penalesVisitante?: number;
  /**
   * Arquero que realmente disputó el partido por cada lado. Las estadísticas de
   * vallas invictas se acreditan a estos ids; los partidos de saves viejos no
   * los traen y caen a una heurística (mejor arquero del plantel).
   */
  arqueroLocalId?: string;
  arqueroVisitanteId?: string;
}

// ── Táctica del club del jugador — GDD §8 ─────────────────────────────────────

/** Formaciones disponibles (ARQ siempre 1; el resto define DEF-MED-DEL). */
export type NombreFormacion = '4-4-2' | '4-3-3' | '3-5-2' | '5-3-2' | '4-5-1' | '3-4-3';

/** Mentalidad/sistema de juego: sesga el balance ataque/defensa del equipo. */
export type SistemaJuego = 'ofensivo' | 'equilibrado' | 'defensivo';

export interface TacticaJugador {
  formacion: NombreFormacion;
  sistema: SistemaJuego;
}

/**
 * Estado de un partido de Quilmes en curso (simulación por tramos con ventanas
 * de cambios en los minutos 45, 60 y 75). Vive en el estado del store, no en el
 * SaveGame: el save solo se actualiza al finalizar el partido y la jornada.
 */
export interface SesionPartido {
  partidoId: string;
  competicionId: string;
  jornada: number;
  quilmesEsLocal: boolean;
  rivalId: string;
  /** XI vigente de Quilmes (cambia con las sustituciones). */
  titularesIds: string[];
  /** Suplentes disponibles en el banco. */
  bancaIds: string[];
  /** Todos los jugadores que disputaron algún tramo (titulares + los que entraron). */
  participaronIds: string[];
  /** IDs de jugadores que ya fueron sustituidos y no pueden volver a entrar. */
  sustituidos: string[];
  /**
   * Minuto de ingreso de cada jugador que ENTRÓ desde el banco (id → minuto).
   * Los titulares del arranque no figuran (entraron al 0'). El motor usa esto
   * para que la fatiga corra desde que el jugador pisó la cancha.
   */
  entradas?: Record<string, number>;
  cambiosRestantes: number;
  golesQuilmes: number;
  golesRival: number;
  /** Eventos acumulados de los tramos ya jugados (con equipoId real). */
  eventos: EventoPartido[];
  /** Tramos completados: 0 = nada, 1 = hasta 45', 2 = hasta 60', 3 = hasta 75', 4 = final. */
  tramo: number;
  /** Expulsados de Quilmes: dejan la cancha y su lugar NO se puede reemplazar. */
  expulsados?: string[];
  /** Lesionados de Quilmes durante el partido: dejan la cancha; su hueco se puede cubrir con un cambio. */
  lesionadosPartido?: string[];
  /** Expulsados del rival: su XI queda reducido en los tramos siguientes. */
  rivalExpulsados?: string[];
  /** Lesionados del rival: la IA los reemplaza con su banco en el tramo siguiente. */
  rivalLesionados?: string[];
  /** Mentalidad vigente del partido (se puede cambiar en las ventanas). Default: la táctica guardada. */
  sistema?: SistemaJuego;
  /** Formación vigente del partido (se puede cambiar en las ventanas). Default: la táctica guardada. */
  formacion?: NombreFormacion;
}

export interface OpcionInbox {
  etiqueta: string; // "Pagarle a la bruja"
  eventoId: string; // definición de evento que origina el mensaje
  indiceOpcion: number; // índice de la opción dentro de la definición
}

/**
 * Oferta de compra de un club del exterior por una figura de Quilmes
 * (PLAN-EXTERIOR.md §4, Sesión 5). Viaja como payload de un MensajeInbox: el
 * jugador la Acepta o Rechaza desde la bandeja. A diferencia de OpcionInbox
 * (ligada a EVENTOS estáticos), lleva sus datos concretos porque cada oferta es
 * dinámica (jugador, club, monto y tier resueltos al generarla).
 */
export interface OfertaExterior {
  jugadorId: string;
  /** Id del club del exterior que oferta (equipoOrigen del pago). */
  clubOfertanteId: string;
  monto: number;
  /** Tier del club comprador (1 = élite europea … 4 = Sudamericana). */
  tierComprador: 1 | 2 | 3 | 4;
}

/** Tipos de evento dinámico de vestuario (src/engine/vestuarioEngine.ts). */
export type TipoEventoVestuario = 'sacalo-del-plantel' | 'el-fiestero' | 'preparador-dudoso';

/**
 * Conflicto de vestuario que involucra a jugadores CONCRETOS del plantel.
 * Viaja como payload de un MensajeInbox, igual que OfertaExterior: el catálogo
 * declarativo de events.json no puede elegir jugadores, así que estos eventos
 * se generan en vestuarioEngine y se resuelven con su propio resolver (las
 * opciones del mensaje traen eventoId "vestuario:<tipo>" en vez de un id del
 * catálogo).
 */
export interface EventoVestuario {
  tipo: TipoEventoVestuario;
  /**
   * Protagonistas del conflicto:
   * - 'sacalo-del-plantel': [quejoso, acusado].
   * - 'el-fiestero': [fiestero].
   */
  jugadorIds: string[];
  /**
   * Solo en 'el-fiestero': referente del plantel al momento de generar el
   * evento. Si sigue en el club, la charla en privado tiene mucha más chance.
   */
  liderId?: string;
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
  /** Solo en mensajes de oferta del exterior: datos para Aceptar/Rechazar. */
  oferta?: OfertaExterior;
  /** Solo en eventos de vestuario: protagonistas y tipo de conflicto. */
  vestuario?: EventoVestuario;
}

export type ValorFlag = boolean | number | string;

// ── Sistema de eventos — GDD §9 ───────────────────────────────────────────────
// Eventos declarativos en data/events/events.json. El eventEngine los evalúa
// tras cada jornada/temporada y, al disparar, escribe flags / finanzas / config
// de competición. El motor de partido lee esos flags como modificadores: cero
// acoplamiento entre el evento y la lógica del juego.

export type TipoDisparador =
  | 'temporadasSinAscender'
  | 'finalesPerdidas'
  | 'probabilidadPorTemporada'
  | 'mitadDeTorneo'
  | 'jornadaExacta'
  | 'proximoRivalClasico'
  | 'zonaDescenso'
  | 'relacionAfaBaja'
  | 'relacionAfaAlta'
  | 'rachaVictorias'
  | 'flag';

export interface CondicionDisparador {
  tipo: TipoDisparador;
  /**
   * Umbral para flags numéricas (>=), nº de jornada para 'jornadaExacta',
   * jornadas restantes de la recta final para 'zonaDescenso', el corte de
   * relación con la AFA para 'relacionAfaBaja' (<=, default 15) / 'relacionAfaAlta'
   * (>=, default 90), o el largo mínimo de la racha para 'rachaVictorias'
   * (>=, default 3).
   */
  valor?: number;
  /**
   * Probabilidad [0-1] para 'probabilidadPorTemporada', 'mitadDeTorneo',
   * 'proximoRivalClasico', 'zonaDescenso' o 'rachaVictorias'.
   */
  probabilidad?: number;
  /**
   * Compuerta AND sobre cualquier tipo: la condición solo puede cumplirse si esta
   * flag es truthy. Para tipo='flag' es la condición en sí.
   */
  flagRequerida?: string;
  /** Para 'proximoRivalClasico': ids de equipos considerados clásico rival. */
  rivales?: string[];
}

export type TipoEfecto =
  | 'setFlag'
  | 'modPresupuesto'
  | 'modMoralPlantel'
  | 'modConfigCompeticion'
  | 'modRelacionAfa'
  | 'modRelacionHinchada'
  | 'mostrarMensaje';

/** Mutaciones posibles sobre Competicion.reglas en caliente (evento AFA). */
export interface CambioConfigCompeticion {
  /** Suspende los descensos de la temporada (reglas.descensos = []). */
  suspenderDescensos?: boolean;
  /** Deja un solo ascenso directo y elimina el Reducido. */
  soloUnAscenso?: boolean;
  /** Amplía la categoría: cantidadEquipos += N. */
  ampliarCategoria?: number;
  /** Reemplaza los criterios de desempate. */
  nuevoCriterioDesempate?: CriterioDesempate[];
  /** Los N primeros de cada zona ascienden directo; reemplaza todas las reglas de ascenso. */
  ascensoDirectoPorZona?: number;
  /** Reemplaza completamente las reglas de descenso. */
  nuevoSistemaDescenso?: ReglaDescenso[];
  /** En el Reducido, los goles de visitante valen doble (se guarda en Competicion.flags). */
  golVisitanteDobleReducido?: boolean;
}

export interface EfectoEvento {
  tipo: TipoEfecto;
  // setFlag
  flag?: string;
  valor?: ValorFlag;
  // modPresupuesto (delta sobre presupuesto) / modMoralPlantel (delta sobre moral) /
  // modRelacionAfa (delta sobre relación con la AFA, clamp 0-100) /
  // modRelacionHinchada (delta sobre el humor de la tribuna, clamp 0-100)
  delta?: number;
  // modConfigCompeticion
  cambioConfig?: CambioConfigCompeticion;
  // mostrarMensaje
  remitente?: string;
  titulo?: string;
  cuerpo?: string;
}

export interface OpcionEvento {
  etiqueta: string;
  efectos: EfectoEvento[];
}

/** Variante de un evento-impuesto (sin elección): se elige una al azar al disparar. */
export interface VarianteImpuesto {
  cuerpoMensaje: string;
  efectos: EfectoEvento[];
  /**
   * Tono de la variante para la AFA (GDD §9): con la relación en un extremo,
   * evaluarEventos pondera el sorteo a favor de las variantes de ese tono. Sin
   * tono, la variante pesa lo mismo que siempre (retrocompatible).
   */
  tono?: 'favorable' | 'desfavorable' | 'neutro';
}

export interface DefinicionEvento {
  id: string;
  titulo: string;
  remitente: string;
  /** Dispara si CUALQUIERA de estas condiciones se cumple (OR). */
  disparadores: CondicionDisparador[];
  /** Si true, una vez disparado no vuelve a dispararse en toda la partida. */
  unaVezPorPartida?: boolean;
  /** Efectos que se aplican de inmediato al disparar, sin esperar decisión (ej. armar una flag de previa). */
  efectosAlDisparar?: EfectoEvento[];
  cuerpoMensaje: string;
  /** Opciones de decisión (eventos con elección, ej. la bruja). */
  opciones: OpcionEvento[];
  /** Variantes para eventos-impuesto sin elección (ej. AFA): se elige una al azar. */
  variantesImpuesto?: VarianteImpuesto[];
}

/** Evento que efectivamente disparó: datos ya resueltos listos para la bandeja. */
export interface DispararEvento {
  eventoId: string;
  titulo: string;
  remitente: string;
  cuerpoMensaje: string;
  /** Opciones para la bandeja (vacío en eventos-impuesto). */
  opciones: OpcionInbox[];
  /** Efectos aplicados de inmediato (variante de impuesto + marca de consumido). */
  efectosInmediatos: EfectoEvento[];
}

export interface PlayoffRonda {
  nombre: string;
  partidos: Partido[];
  ganadores: string[];
}

export interface ResultadoPlayoff {
  campeon: string;
  subcampeon: string;
  partidos: Partido[];
  rondas: PlayoffRonda[];
}

export interface ReducidoInteractivoState {
  competicionId: string;
  /** Participantes en orden de semilla (mejor [0]). Relleno a potencia de 2 con '__bye__'. */
  participantes: string[];
  /** Número de jornada de la ronda actual (1001, 1002, …). */
  rondaNum: number;
  /** Perdedor de la Gran Final: entra al bracket cuando quedan 4 sobrevivientes. */
  entraEnSemis?: string;
}

/**
 * Estado del playoff LPF interactivo (Apertura/Clausura). Presente mientras
 * Quilmes disputa el playoff de un torneo ronda a ronda, igual que el Reducido.
 * Se limpia al coronar campeón (victoria o eliminación de Quilmes).
 */
export interface PlayoffLpfState {
  competicionId: string;
  /** Torneo que define este playoff. */
  subTorneo: 'playoff-apertura' | 'playoff-clausura';
  /** Participantes en orden de semilla (mejor [0]). Relleno a potencia de 2 con '__bye__'. */
  participantes: string[];
  /** Número de jornada de la ronda actual (1001+ Apertura, 2001+ Clausura). */
  rondaNum: number;
  /** Jornada local a restaurar al coronar (última fecha de zonas del torneo). */
  jornadaReanudar: number;
}

// ── Copas internacionales (Libertadores / Sudamericana / Intercontinental) ───
// Se juegan FUERA del sistema de Competicion (regla de oro del exterior): los
// partidos viven en save.partidos con competicionId "copa-…" (que nunca
// coincide con un competicion.id) y fechas 3001+, siguiendo el patrón del
// Reducido interactivo. Solo se materializa el camino de Quilmes.

export type TipoCopa = 'libertadores' | 'sudamericana';

export type FaseCopa =
  | 'pendiente' // clasificado; se juega al cierre de la temporada indicada
  | 'grupos' // fase de grupos: fechas 3001-3006 (grupo de 4, ida y vuelta)
  | 'octavos' // fecha 3007 (partido único)
  | 'cuartos' // fecha 3008
  | 'semifinal' // fecha 3009
  | 'final' // fecha 3010 (final única)
  | 'inter-semifinal' // fecha 3011: vs campeón de Asia (solo campeón de Libertadores)
  | 'inter-final' // fecha 3012: vs campeón de Europa
  | 'terminada';

export interface CopaInternacionalState {
  tipo: TipoCopa;
  /** Temporada en la que se JUEGA la copa (la clasificación es del año anterior). */
  temporada: number;
  /** Id de los partidos de la copa (ej. "copa-libertadores-2028"). Nunca es un competicion.id. */
  competicionId: string;
  fase: FaseCopa;
  /** Ids del grupo de Quilmes (4 equipos, Quilmes incluido), tras el sorteo. */
  grupo: string[];
  /** Rivales ya enfrentados en eliminatorias (no se repiten). */
  rivalesUsados: string[];
  /** Fase en la que Quilmes quedó eliminado (si no salió campeón). */
  eliminadoEn?: FaseCopa;
  /** true si Quilmes ganó la copa (Libertadores o Sudamericana). */
  campeonCopa?: boolean;
  /** true si Quilmes ganó además la final intercontinental. */
  campeonMundo?: boolean;
  /**
   * Jornada local del torneo doméstico a restaurar tras jugar la fecha de copa
   * intercalada en curso. Presente solo durante el "desvío" a una fecha 3001+;
   * se limpia al reanudar el calendario local.
   */
  jornadaReanudar?: number;
}

export interface SaveGame {
  version: string;
  seed: string; // para RNG determinista
  fechaCreacion: string;
  /** ISO date del último guardado; lo sella la capa de persistencia al escribir. */
  guardadoEn?: string;
  temporadaActual: number; // 2026, 2027...
  jornadaActual: number;
  // mundo
  equipos: Record<string, Equipo>;
  jugadores: Record<string, Jugador>;
  competiciones: Record<string, Competicion>;
  partidos: Record<string, Partido>;
  // estado del club del jugador (Quilmes)
  clubJugador: string; // "quilmes"
  // táctica persistente del club del jugador (formación + sistema de juego)
  tacticaJugador: TacticaJugador;
  // sistema de eventos
  flags: Record<string, ValorFlag>; // ej: { maldicionBruja: true, temporadasSinAscender: 3 }
  bandejaEntrada: MensajeInbox[];
  /**
   * Cantera por club: ids de juveniles disponibles que el club puede sumar al
   * plantel o descartar en cualquier momento. Los jugadores viven en `jugadores`;
   * acá solo se listan los que aún no fueron promovidos. GDD §13 (Fase 8).
   */
  cantera: Record<string, string[]>;
  // historial
  palmares: { temporada: number; logro: string }[];
  /** Registro de todos los campeones por torneo y temporada. */
  campeonesHistoricos: CampeonHistorico[];
  /**
   * Historial de puntos/PJ en fase de zonas por equipo y temporada.
   * Se usa para calcular la tabla de promedios (descenso en Primera).
   * Clave: equipoId. Se guardan las últimas 3 temporadas.
   */
  historialPromedios: Record<string, HistorialPromedios>;
  /**
   * Estado del Reducido interactivo. Presente cuando Quilmes está jugando el
   * Reducido ronda a ronda. Se limpia al terminar (victoria o eliminación).
   */
  reducidoInteractivo?: ReducidoInteractivoState;
  /**
   * Estado del playoff LPF interactivo (Apertura o Clausura). Presente cuando
   * Quilmes está en Primera y disputa el playoff ronda a ronda al cierre de la
   * fase de zonas de cada torneo. Se limpia al coronar campeón.
   */
  playoffLpf?: PlayoffLpfState;
  /**
   * Copa internacional de Quilmes (Libertadores / Sudamericana). Se setea
   * 'pendiente' al clasificar (cierre de temporada en Primera) y se juega
   * INTERCALADA con el calendario local de la temporada siguiente (fechas de
   * copa 3001+ que se disparan al alcanzar jornadas locales predefinidas).
   * undefined si no hay clasificación.
   */
  copaInternacional?: CopaInternacionalState;
  /**
   * Placa compartible de la última temporada cerrada. La escribe el cierre de
   * temporada y se muestra una sola vez (`visto`), pero queda en el save para
   * poder reabrirla desde el escritorio.
   */
  resumenTemporada?: ResumenTemporada;
}
