# Quilmes Manager — Documento de Diseño Técnico (GDD + Spec)

> Documento maestro para construir el juego con **Claude Code**.
> Pegá este archivo en la raíz del repo como `GDD.md` y usalo como contexto en cada sesión.
> Versión 1.0 — Junio 2026.

---

## 0. Pitch en una línea

Un *manager* de fútbol por turnos, estética retro tipo **PC Fútbol** (años 2000), donde **solo dirigís a Quilmes Atlético Club**. Empezás en la **Primera Nacional 2026** con el objetivo de ascender a Primera División, y a partir de ahí el juego continúa de forma ilimitada (Libertadores, Selección, copas, descensos, eventos absurdos).

---

## 1. Principios de diseño (no negociables)

1. **Datos separados del motor.** Los planteles viven en archivos JSON. El motor nunca tiene jugadores hardcodeados. Esto permite cargar datos reales por tandas y editarlos sin tocar código.
2. **Reglamento configurable, no hardcodeado.** Cantidad de equipos, formato de ascenso/descenso, criterios de desempate: todo es *data*. Esto habilita el evento "la AFA cambia las reglas en caliente".
3. **Eventos desacoplados.** El sistema de eventos (bruja, AFA, etc.) solo lee y escribe *flags* y parámetros de configuración. Nunca toca el motor de simulación. Infinitamente extensible.
4. **Stats clásicos (4-6 atributos).** Nada de FM con 40 sliders. Fidelidad PC Fútbol.
5. **Jugable desde la Fase 4.** Cada fase deja algo funcionando y testeable. No hay "big bang".
6. **Identidad de jugador real, stats generados/editables.** Nombres, posiciones, edades y dorsales son reales (cargados por búsqueda web por tandas). Los atributos los genera el motor calibrado por categoría, y son editables desde un editor interno.

---

## 2. Stack técnico

| Capa | Tecnología | Por qué |
|---|---|---|
| Lenguaje | **TypeScript** | Tipado fuerte para entidades; Claude Code rinde mucho mejor con tipos. |
| Build | **Vite** | Arranque y HMR instantáneos. |
| UI | **React 18** | Menús y tablas, 90% del juego. |
| Estado | **Zustand** | Store global del save, simple y serializable. |
| Estilos | **CSS Modules** o **Tailwind** | Para lograr la estética retro a gusto. |
| Persistencia | **JSON exportable** + `localStorage` | El "archivo de partida" .SAV moderno. |
| RNG | **seedrandom** | Aleatoriedad reproducible por seed (clave para testear y para que un save sea determinista). |
| Tests | **Vitest** | El motor de simulación DEBE tener tests. |
| (Opcional futuro) | **Tauri** | Empaquetar como app de escritorio retro. |

> **Para Agustín:** corre todo en el navegador en tu MacBook Air M4, cero fricción. No usar Godot/Unity: overkill para algo de menús y mata la velocidad de iteración con Claude Code.

---

## 3. Estructura de carpetas

```
quilmes-manager/
├── GDD.md                      # este documento
├── package.json
├── vite.config.ts
├── index.html
├── public/
│   └── assets/                 # escudos, fuentes retro, sonidos
├── data/                       # DATOS DEL JUEGO (no código)
│   ├── schema/                 # JSON Schemas para validar
│   │   ├── player.schema.json
│   │   ├── team.schema.json
│   │   └── competition.schema.json
│   ├── teams/
│   │   ├── primera-nacional/   # un .json por equipo
│   │   │   ├── quilmes.json     # ← plantel real completo (ejemplo de oro)
│   │   │   └── ...
│   │   └── primera-division/
│   ├── competitions/
│   │   ├── primera-nacional-2026.json   # reglamento configurable
│   │   └── primera-division-2026.json
│   ├── names/                  # pools para generación procedural de relleno
│   │   ├── nombres.json
│   │   └── apellidos.json
│   └── events/
│       └── events.json         # definiciones de eventos (bruja, AFA, ...)
├── src/
│   ├── domain/                 # MODELO: tipos + lógica pura, sin React
│   │   ├── types.ts
│   │   ├── player.ts
│   │   ├── team.ts
│   │   └── competition.ts
│   ├── engine/                 # MOTOR: lógica pura, testeable, sin UI
│   │   ├── matchEngine.ts      # simula un partido
│   │   ├── tournamentEngine.ts # fixture, tabla, ascensos/descensos
│   │   ├── seasonEngine.ts     # avance de temporada/año
│   │   ├── transferEngine.ts   # mercado de pases
│   │   ├── financeEngine.ts    # presupuesto, sueldos
│   │   ├── trainingEngine.ts   # entrenamiento, evolución de stats
│   │   ├── injuryEngine.ts     # lesiones
│   │   ├── eventEngine.ts      # eventos aleatorios (bruja, AFA)
│   │   └── rng.ts              # wrapper de seedrandom
│   ├── state/                  # Zustand stores
│   │   ├── gameStore.ts        # el save completo
│   │   └── uiStore.ts          # estado efímero de UI
│   ├── data/                   # loaders + validadores + generador
│   │   ├── loader.ts           # carga JSON de /data
│   │   ├── validator.ts        # valida contra JSON Schema
│   │   └── proceduralGen.ts    # genera stats y rellena planteles incompletos
│   ├── ui/                     # COMPONENTES React (pantallas)
│   │   ├── screens/
│   │   │   ├── Desktop.tsx      # escritorio del DT (menú principal)
│   │   │   ├── Squad.tsx        # plantel
│   │   │   ├── Tactics.tsx      # alineación/táctica
│   │   │   ├── Fixture.tsx      # calendario
│   │   │   ├── StandingsTable.tsx
│   │   │   ├── MatchView.tsx    # relato del partido
│   │   │   ├── Transfers.tsx    # mercado
│   │   │   ├── Finances.tsx
│   │   │   ├── Inbox.tsx        # mensajes/eventos (¡la bruja, la AFA!)
│   │   │   └── PlayerEditor.tsx # editar stats de jugadores
│   │   └── components/          # widgets reutilizables
│   ├── save/
│   │   └── saveManager.ts      # export/import JSON, localStorage
│   ├── App.tsx
│   └── main.tsx
└── tests/
    ├── matchEngine.test.ts
    ├── tournamentEngine.test.ts
    └── eventEngine.test.ts
```

---

## 4. Modelo de datos (entidades core)

### 4.1 Jugador

```typescript
type Posicion = 'ARQ' | 'DEF' | 'MED' | 'DEL';

interface Atributos {
  // 4-6 atributos clásicos, 1-99
  ataque: number;      // capacidad ofensiva / definición
  defensa: number;     // capacidad defensiva / marca
  pase: number;        // creación / distribución
  fisico: number;      // resistencia, velocidad, fuerza (agregado)
  arquero: number;     // solo relevante para ARQ; 1 para el resto
  // media calculada según posición (no se guarda, se deriva)
}

interface Jugador {
  id: string;                 // uuid estable
  nombre: string;             // "Juan Pérez" — REAL
  apodo?: string;
  posicion: Posicion;
  posicionSecundaria?: Posicion;
  edad: number;               // REAL
  dorsal: number;             // REAL
  nacionalidad: string;       // default "ARG"
  atributos: Atributos;       // GENERADOS, editables
  // estado dinámico (cambia durante la partida)
  moral: number;              // 0-100
  condicionFisica: number;    // 0-100 (fatiga)
  lesionado: { activa: boolean; semanasRestantes: number };
  contrato: {
    salarioSemanal: number;
    expiraTemporada: number;  // año
  };
  valorMercado: number;
  // stats acumulados de la temporada
  statsTemporada: { partidos: number; goles: number; asistencias: number;
                    amarillas: number; rojas: number };
  // bandera de datos
  esStatGenerado: boolean;    // true si los atributos son procedurales
}
```

### 4.2 Equipo

```typescript
interface Equipo {
  id: string;                 // "quilmes"
  nombre: string;             // "Quilmes Atlético Club"
  nombreCorto: string;        // "Quilmes"
  apodo?: string;             // "El Cervecero"
  fundacion?: number;
  estadio: string;            // "Centenario Ciudad de Quilmes"
  colores: { primario: string; secundario: string };
  escudoUrl?: string;
  jugadores: string[];        // ids de jugadores
  // management
  presupuesto: number;
  reputacion: number;         // 1-100, afecta fichajes y eventos
  hinchada: number;           // afecta localía y finanzas
  // estado en competición
  categoriaActual: string;    // id de competición
  esControladoPorJugador: boolean;  // true solo para Quilmes
}
```

### 4.3 Competición (REGLAMENTO CONFIGURABLE)

Este es el archivo más importante para la fidelidad y para el evento de la AFA.

```typescript
interface ReglaAscenso {
  tipo: 'directo' | 'reducido' | 'promocion';
  cantidad: number;           // cuántos ascienden por esta vía
  descripcion: string;
}

interface ReglaDescenso {
  tipo: 'tabla-anual' | 'promedios' | 'directo';
  cantidad: number;
  descripcion: string;
}

interface Competicion {
  id: string;                 // "primera-nacional-2026"
  nombre: string;             // "Primera Nacional"
  temporada: number;          // 2026
  nivel: number;              // 1 = Primera, 2 = Nacional, 3 = B Metro/Federal A, ...
  formato: 'zonas' | 'liga-unica' | 'apertura-clausura';
  cantidadEquipos: number;
  zonas?: number;             // si formato === 'zonas'
  equipos: string[];          // ids de equipos
  // REGLAS — todo editable, incluso a mitad de torneo (evento AFA)
  reglas: {
    puntosVictoria: number;   // 3
    puntosEmpate: number;     // 1
    ascensos: ReglaAscenso[];
    descensos: ReglaDescenso[];
    criteriosDesempate: ('puntos'|'dif-gol'|'goles-favor'|'enfrentamiento-directo'|'sorteo')[];
  };
  // ascenso/descenso entre categorías
  ascenderA?: string;         // id de la categoría superior
  descenderA?: string;        // id de la categoría inferior
}
```

### 4.4 Partido

```typescript
interface EventoPartido {
  minuto: number;
  tipo: 'gol' | 'amarilla' | 'roja' | 'lesion' | 'cambio' | 'ocasion';
  equipoId: string;
  jugadorId: string;
  relato: string;             // "¡GOOOL de Quilmes! Definió...".
}

interface Partido {
  id: string;
  competicionId: string;
  fecha: number;              // nº de jornada
  localId: string;
  visitanteId: string;
  jugado: boolean;
  golesLocal: number;
  golesVisitante: number;
  eventos: EventoPartido[];
}
```

### 4.5 Save (estado completo del juego)

```typescript
interface SaveGame {
  version: string;
  seed: string;               // para RNG determinista
  fechaCreacion: string;
  temporadaActual: number;    // 2026, 2027...
  jornadaActual: number;
  // mundo
  equipos: Record<string, Equipo>;
  jugadores: Record<string, Jugador>;
  competiciones: Record<string, Competicion>;
  partidos: Record<string, Partido>;
  // estado del club del jugador (Quilmes)
  clubJugador: string;        // "quilmes"
  // sistema de eventos
  flags: Record<string, boolean | number | string>;  // ej: { maldicionBruja: true, temporadasSinAscender: 3 }
  bandejaEntrada: MensajeInbox[];
  // historial
  palmares: { temporada: number; logro: string }[];
}
```

---

## 5. Motor de simulación de partido

El corazón del juego. **Debe ser una función pura y testeable**, sin React ni efectos secundarios.

### 5.1 Algoritmo base

```
simularPartido(local: Equipo, visitante: Equipo, rng): Partido
```

1. **Calcular fuerza de cada equipo** según el 11 alineado:
   - Fuerza ataque local = promedio(ataque + pase de delanteros/medios) × factor moral × factor físico × **factor localía**.
   - Fuerza defensa = promedio(defensa de defensores + arquero) × factores.
2. **Generar ocasiones** por equipo: nº de ocasiones ∝ fuerza ataque vs defensa rival, con ruido del RNG.
3. **Resolver cada ocasión** en gol/no-gol con probabilidad dependiente de la diferencia atacante-defensa.
4. **Distribuir eventos en el tiempo** (minutos 1-90), asignar goleador (ponderado por atributo ataque), generar amarillas/rojas/lesiones con baja probabilidad.
5. **Generar relato textual** estilo PC Fútbol para cada evento.
6. **Aplicar factores ocultos de eventos** (ej. maldición de la bruja = pequeño sesgo negativo en partidos ajustados). Esto se inyecta como un **modificador** que viene del `eventEngine`, no se hardcodea.

### 5.2 Modo de simulación

- **Rápido:** devuelve resultado instantáneo (para simular jornadas de otros equipos).
- **Narrado:** reproduce los eventos minuto a minuto en `MatchView` con texto que va apareciendo (el feeling PC Fútbol).

### 5.3 Tests obligatorios

- Un equipo muy superior gana la mayoría de las veces (no siempre).
- La localía da ventaja medible en N simulaciones.
- Distribución de goles realista (promedio ~2.5/partido, mayoría 0-4 goles).
- Determinismo: misma seed → mismo resultado.

---

## 6. Motor de torneo

```
generarFixture(competicion): Partido[]      // todos contra todos ida/vuelta o zonas
calcularTabla(competicion, partidos): FilaTabla[]   // aplica criterios de desempate de las reglas
resolverFinTemporada(competicion): { asciende: string[]; desciende: string[] }
```

- Respeta `reglas.criteriosDesempate` en orden.
- El **Reducido** (playoff de ascenso) se modela como una mini-competición de eliminación.
- Aplica `reglas.ascensos` y `reglas.descensos` leyendo SIEMPRE de la config (nunca hardcode), para que el evento de la AFA funcione.

---

## 7. Reglamento real de referencia (2026)

> Tratar como **valores por defecto editables**. La estructura del ascenso argentino cambia seguido; por eso es data.

- **Primera Nacional (nivel 2):** ~38 equipos en dos zonas. Asciende directo el ganador de cada zona; un 2º ascenso vía Reducido entre los mejores de ambas zonas. Descensos por tabla anual/promedios.
- **Primera División / Liga Profesional (nivel 1):** ~28-30 equipos. Para Quilmes los objetivos pasan a permanencia, copas nacionales, y clasificación a Libertadores/Sudamericana por tabla anual o Copa Argentina.
- **Categorías inferiores (nivel 3):** Primera B Metropolitana y/o Federal A, para el escenario de descenso.

> **Nota para Agustín (criminalista del paño):** igual que insistís en trabajar desde el texto legal y no de memoria, acá el principio es idéntico — el motor lee el reglamento del JSON, no "de memoria". Si la AFA (o vos) cambian una regla, se edita el JSON y el motor obedece.

---

## 8. Sistema de management

| Subsistema | Qué hace | Engine |
|---|---|---|
| **Alineación/Táctica** | Elegir 11, formación (4-4-2, etc.), mentalidad | `domain` + UI |
| **Finanzas** | Presupuesto, sueldos, ingresos por TV/entradas, balance | `financeEngine` |
| **Transferencias** | Comprar/vender/préstamos, IA de ofertas de otros clubes | `transferEngine` |
| **Entrenamiento** | Mejora gradual de atributos según edad y plan | `trainingEngine` |
| **Lesiones/Fatiga** | Probabilidad por carga, recuperación semanal | `injuryEngine` |
| **Sanciones** | Roja = se pierde la fecha siguiente entera | `matchEngine` + `gameStore` |
| **Cantera/Juveniles** | (Fase tardía) generar promesas | `proceduralGen` |

Reglas simples y legibles: jugadores jóvenes mejoran, veteranos declinan, la fatiga sube con minutos y baja con descanso.

**Sanciones (regla dura).** Una roja escribe `suspendidoHasta = jornada + 1` y el
jugador **no está disponible para nada** en esa fecha: ni XI ni banco. La fuente
única es `matchEngine.estaDisponible` / `estaSuspendido`, y la usan las tres
puertas por las que un jugador entra a un partido: el armado del XI
(`armarOnceQuilmes`, que además saca al sancionado de una alineación manual vieja
y la completa con el mejor disponible en vez de irse a un forfait), la lista de
convocables del banco (`plantelConvocable`) y la ventana de cambios
(`hacerCambios`). La pantalla de Táctica usa el mismo helper. Si una de las tres
se olvida del filtro, el expulsado vuelve a colarse desde el banco.

---

## 9. Sistema de eventos (la bruja, la AFA y más)

### 9.1 Arquitectura

Un evento es un objeto declarativo en `data/events/events.json`:

```typescript
interface DefinicionEvento {
  id: string;
  titulo: string;
  // condición evaluada al avanzar jornada/temporada
  disparador: {
    tipo: 'temporadasSinAscender' | 'finalesPerdidas' | 'probabilidadPorTemporada'
        | 'mitadDeTorneo' | 'flag';
    valor?: number;             // umbral o probabilidad
    flagRequerida?: string;
  };
  unaVezPorPartida?: boolean;
  cuerpoMensaje: string;        // texto del mensaje en la bandeja
  opciones: OpcionEvento[];
}

interface OpcionEvento {
  etiqueta: string;             // "Pagarle a la bruja"
  efectos: EfectoEvento[];
}

interface EfectoEvento {
  tipo: 'setFlag' | 'modPresupuesto' | 'modMoralPlantel'
      | 'modConfigCompeticion' | 'mostrarMensaje';
  payload: any;                 // datos del efecto
}
```

El `eventEngine`:
1. Tras cada jornada/temporada, evalúa los disparadores de todos los eventos no consumidos.
2. Si dispara, crea un `MensajeInbox` con las opciones.
3. Cuando el jugador elige, aplica los `efectos` → escribe flags / modifica presupuesto / **modifica la config de la competición en caliente**.

> **Clave:** los efectos solo tocan `flags`, finanzas y `Competicion.reglas`. El motor de partido lee esos flags como modificadores. Cero acoplamiento.

### 9.2 Evento "La Bruja" (detallado)

- **Disparador:** `finalesPerdidas >= 2` O `temporadasSinAscender >= 3`.
- **Gate obligatorio (`eventEngine.puedeAscender`):** el disparador
  `temporadasSinAscender` **solo evalúa si la categoría del club tiene a dónde
  ascender** (`comp.ascenderA` o `reglas.ascensos` no vacío). En Primera no hay
  categoría superior: la bruja no puede venir a cobrar por un ascenso que no
  existe. Por la misma razón, `cerrarTemporada` mantiene el contador en 0
  mientras el club está en la máxima categoría (y así repara saves viejos que lo
  venían inflando en Primera). `finalesPerdidas` no necesita gate: solo se
  incrementa perdiendo la final del Reducido, que únicamente existe abajo.
- **Mensaje (directivos):** *"DT, se acercó una señora... dice que es bruja y que puede hacer 'un trabajito' para que ascendamos. Pide una suma. ¿Qué hacemos?"*
- **Opciones:**
  - **Pagar:** `modPresupuesto(-X)` + `setFlag(favorBruja, true)` → buff temporal: pequeño sesgo POSITIVO en partidos ajustados durante N partidos.
  - **No pagar:** `setFlag(maldicionBruja, true)` + `setFlag(temporadasMaldito, N)` → sesgo NEGATIVO oculto en partidos parejos + leve baja de moral, durante N temporadas o hasta romper el maleficio.
- **Romper el maleficio:** al `resolverFinTemporada`, si Quilmes asciende con `maldicionBruja === true`:
  - Limpiar `maldicionBruja`.
  - `mostrarMensaje`: *"¡QUILMES ROMPIÓ LA MALDICIÓN! El ascenso llegó pese al conjuro. En el barrio dicen que la bruja se mudó a La Plata..."* (tono épico/absurdo).

### 9.3 Evento "La AFA cambia las reglas"

- **Disparador:** `mitadDeTorneo` con `probabilidadPorTemporada` baja (ej. 0.15).
- **Efecto (sin opciones, es impuesto):** `modConfigCompeticion` sobre la competición vigente. Variantes (elegir una al azar):
  - Suspender descensos esta temporada (`descensos = []`).
  - Solo asciende uno (`ascensos[].cantidad = 1`, eliminar Reducido).
  - Ampliar la categoría (+N equipos la próxima temporada → `cantidadEquipos += N`).
  - Cambiar criterio de desempate.
- **Mensaje:** comunicado burocrático y absurdo, en tono. *"COMUNICADO OFICIAL N° 4821: Atento a razones de público conocimiento, se resuelve que por la presente temporada NO HABRÁ DESCENSOS. Firmado: Comité Ejecutivo."*

### 9.3-bis Relación con la AFA: el Chiqui y la sala de prensa (implementado)

La flag `relacionAfa` (0-100, arranca en 50) es la moneda del vínculo con la Casa
Madre. Ya la leían el `matchEngine` (sesgo de fallos parejos con `>=75` a favor y
`<=25` en contra) y el sorteo de variantes de 9.3. Lo que agrega esta sección son
las dos puntas: **quién escribe** y **cómo se puede hablar de más**.

**Quién escribe** — `data/events/events.json`, remitente `Claudio 'Chiqui' Tapia`.
Toda partida arranca con su mensaje de bienvenida (`afaEngine.mensajeBienvenidaTapia`,
sin opciones: no frena la pre-temporada) y después vuelve *cada tanto*, con
disparadores atados al desarrollo del torneo:

| Evento | Disparador | Qué pide |
|---|---|---|
| `tapia-el-llamado` | `probabilidadPorTemporada` 0.05 | Nada. "¿Necesitan algo?" |
| `tapia-el-favor` | `proximoRivalClasico` sobre los clubes de la Casa Madre | "Un partido tranquilo" |
| `tapia-la-asamblea` | `jornadaExacta` 18 | El voto del club |
| `tapia-la-mano` | `zonaDescenso` | Ayudar… y que se la devuelvan |
| `tapia-felicitaciones` | `rachaVictorias` >= 4 | Que no se marée |
| `tapia-el-juvenil` | `probabilidadPorTemporada` 0.035 | Un pibe para Ezeiza |
| `conferencia-el-arbitro` | `flag: polemicaArbitral` | Es la prensa, no él |

Convención de orden **obligatoria** en estos eventos: la opción `0` es la que
acompaña a Viamonte y la última la que se planta. `simuladorTemporada` elige la
`0` con política *conservador* y la última con *audaz*; invertirlas daría vuelta
el sentido del vínculo al simular una temporada entera. Hay un test que lo cuida.

**Cómo se habla de más** — `src/engine/afaEngine.ts` + pantalla `SalaPrensa`:
**una declaración por jornada** (flag `ultimaDeclaracionPrensa`), y solo cuando
la sala está abierta. `estadoPrensa(save)` es la fuente única: devuelve si hay
conferencia, los MOTIVOS que la abrieron (que la UI muestra: el jugador siempre
sabe por qué lo esperan los micrófonos) y las declaraciones que esos motivos
habilitan, sin repetidos.

| Motivo | Condición |
|---|---|
| `inicio-temporada` | `jornadaActual === 0` |
| `cayo-con-protegido` | perdió con un club de `CLUBES_CASA_MADRE` |
| `goleada-en-contra` | diferencia >= 3 en contra |
| `crisis` | 3 derrotas al hilo |
| `racha-ganadora` | 3 victorias al hilo |
| `zona-roja` | en puestos de descenso, últimas 8 fechas |
| `previa-caliente` | próximo rival protegido o puntero de la zona |
| `tribuna-caliente` | `relacionHinchada <= 30` (no abre sola) |
| `gente-de-fiesta` | `relacionHinchada >= 70` (no abre sola) |

Tres reglas que sostienen el diseño y conviene no romper:

1. **Fuera de la jornada 0, la sala solo se abre si Quilmes jugó esa fecha.** Sin
   partido no hay conferencia (fecha libre, bye, pre-temporada avanzada).
2. **`vinculo-roto` (<=30) y `vinculo-fuerte` (>=70) NO abren la sala solos**:
   son estados pegajosos y, cuando abrían, dejaban la conferencia disponible las
   34 fechas (medido: 82-94 % de las jornadas). Solo agregan su declaración
   cuando la sala ya está abierta por otro motivo. Con la regla puesta, la sala
   se abre en el **24-32 % de las fechas** (8-11 conferencias por temporada),
   que es el número que hace que el sistema se sienta un evento y no un menú.
   `tribuna-caliente` / `gente-de-fiesta` funcionan igual: son estados
   pegajosos, se suman al temario pero nunca convocan solos.
3. **El temario del día es un recorte sorteado** (`recortarTemario`): de todas
   las declaraciones que los motivos habilitan (`EstadoPrensa.candidatas`) solo
   llegan a la sala hasta **3** (`EstadoPrensa.declaraciones`), sorteadas con un
   rng seedeado por `seed:temporada:jornada`. Es determinístico (dos renders de
   la misma fecha muestran lo mismo, y `aplicarDeclaracion` valida contra la
   misma lista) pero el DT no tiene siempre a mano la declaración cómoda.

**El triángulo (plantel / hinchada / AFA).** Cada declaración mueve las TRES
puntas: `relacionAfa`, la moral del plantel y `relacionHinchada` (0-100, arranca
en 50). **Ninguna suma en las tres y ninguna es gratis** — hay tests que lo
cuidan. Quedar bien con todos es imposible por diseño: se puede estar más o menos
bien con dos, o ser ídolo de uno y enemigo de los otros dos. Bancar a la AFA baja
vestuario y tribuna; romper con la AFA los levanta a los dos; bancar al plantel
en público enfría a la tribuna; la autocrítica dura levanta a la tribuna y hunde
al vestuario. Los eventos de Tapia y la conferencia por arbitraje llevan el mismo
costo cruzado (efecto `modRelacionHinchada` en `events.json`).

**La repercusión** (`repercusionDe`): los deltas del catálogo son la INTENCIÓN.
Entre el micrófono y el título hay un cronista: cada eje se multiplica por un
ruido de 0,6 a 1,4 y con probabilidad 0,28 el titular **sale torcido** (lo que
sumaba se diluye a un quinto, lo que restaba pega 1,5 veces, y el eje que iba a
quedar neutral se lleva un coletazo de -2 a -5). La tirada está seedeada por
`seed:temporada:jornada:declaracion`: es reproducible —no se puede volver a
apretar el botón buscando otra— pero nunca se sabe de antemano cuánto va a mover.
La respuesta de Tapia mira el delta PUBLICADO, no el nominal.

**Qué hace la hinchada en el juego** (si no, sería una flag decorativa):

- **Localía**: `matchEngine` escala `FACTOR_LOCALIA` ±4 % con el humor de la
  tribuna, solo en los partidos de local del club del jugador. Neutral (50) deja
  el factor intacto → los saves viejos simulan exactamente igual.
- **Taquilla**: `financeEngine.asistenciaPorHumor` mueve la asistencia entre 40 %
  y 100 % (70 % en el neutral, el valor histórico).
- **Vestuario**: en `aplicarPostJornada`, tribuna `>= 70` suma +1 de moral a todo
  el plantel por fecha y `<= 30` resta 1. Tener a la gente en contra se paga
  adentro del club.
- **Resultados**: la tribuna mira la tabla, no las conferencias. Ganar +2
  (+1 más si es goleada), empatar 0, perder -3 (-1 más si es goleada); sin
  partido deriva 1 hacia el neutral; ascenso +15 y descenso -20 al cerrar la
  temporada. Ninguna conferencia compra un ascenso.

**Moral con rendimientos decrecientes**: `modMoralPlantel` (y el delta por
resultado) aplican solo el 65 % de las subidas a partir de moral 75 y el 35 % a
partir de 85. Las bajadas pegan siempre enteras. Sin esto, cualquier frase linda
por fecha dejaba al plantel clavado en 100.

La polémica arbitral de un partido puntual NO vive en la sala: tiene su propia
conferencia obligatoria en la bandeja. La sala solo ofrece el reclamo general.

`CLUBES_CASA_MADRE` marca los clubes que la AFA cuida (`circulo` = -16 de
relación, `periferia` = -8; cualquier otro club, -1). El jugador no tiene la lista
a la vista: la descubre porque, al apuntar contra uno protegido, le llega el
llamado. El círculo se cierra solo — criticar al arbitraje empeora la relación, y
la relación mala empeora los fallos parejos del `matchEngine`.

`afaEngine.marcarPolemicaArbitral` corre en `aplicarPostJornada` **antes** de
`evaluarEventos` y deja la flag `polemicaArbitral` cuando Quilmes no ganó y le
expulsaron a alguien, o cuando perdió contra un club protegido (cooldown de 5
fechas). El evento la consume y la apaga en sus tres opciones.

### 9.4 Eventos futuros (Fase 8)

- Citación a la Selección (un jugador de Quilmes se ausenta N fechas, sube su valor).
- Clasificación a Libertadores/Sudamericana (nueva competición internacional).
- Audios filtrados, ofertas por tu crack, lluvia que suspende la fecha, etc.

### 9.5 Mundo exterior (implementado — ver `PLAN-EXTERIOR.md`)

Además del fútbol argentino jugable, el juego carga **228 clubes de 13 ligas
internacionales** (7 de Europa, 3 de Sudamérica —incluido un Brasileirão curado a
mano— y 3 de Asia) SOLO para consulta y mercado: no pertenecen a ninguna
`Competición`, no juegan partidos ni ascienden/descienden (su `categoriaActual`
es `exterior-<liga>`, que nunca matchea un `competicion.id`). Alcance:

- **Consulta:** pantalla *Otras Ligas → Exterior*, con drill-down región → liga
  → tabla de clubes (media, figura, valor) → plantel consultable.
- **Mercado:** se puede comprar del exterior (con fricción: el jugador debe
  aceptar venir) y los clubes de afuera ofertan por las figuras de Quilmes —la
  vía realista de ingresos grandes.
- **El mundo vive:** al cerrar cada temporada se corona un campeón por liga
  (ponderado por media de plantel; los top de las ligas top llegan como *Noticias
  del mundo* a la bandeja) y los planteles que pierden veteranos se regeneran con
  juveniles regionales, de modo que las ligas nunca se vacían con los años.

---

## 10. UI / Pantallas (estética retro)

| Pantalla | Contenido | Prioridad |
|---|---|---|
| **Escritorio del DT** | Menú principal con accesos (estilo escritorio Windows 98 / PC Fútbol) | Fase 4 |
| **Plantel** | Lista de jugadores con atributos, filtros por posición | Fase 4 |
| **Táctica** | Cancha con el 11, drag&drop, formación, mentalidad | Fase 4 |
| **Fixture** | Calendario de la temporada | Fase 4 |
| **Tabla** | Posiciones con zonas de ascenso/descenso coloreadas | Fase 4 |
| **Partido** | Relato narrado minuto a minuto + marcador | Fase 4 |
| **Mercado** | Buscar/ofertar jugadores, negociar | Fase 5 |
| **Finanzas** | Balance, sueldos, presupuesto | Fase 5 |
| **Bandeja** | Mensajes y EVENTOS (bruja, AFA) con botones de decisión | Fase 7 |
| **Editor de jugador** | Ajustar atributos manualmente | Fase 1/4 |

**Estética:** tipografía pixel/retro, paleta sobria, tablas densas de info (PC Fútbol era *información sobre todo*). Sonidos opcionales (clic, gol, multitud) en Fase 9.

---

## 11. Save / Load

- `exportarSave()` → descarga un `.json` (tu archivo de partida).
- `importarSave(file)` → valida versión y carga.
- Autosave en `localStorage` al avanzar jornada.
- El save incluye la `seed`, así toda la partida es determinista y reproducible.

---

## 12. Estrategia de datos reales (importante)

> Respuesta de Agustín: **datos reales desde el arranque**. Plan realista para lograrlo:

1. **Esquema de oro:** `data/teams/primera-nacional/quilmes.json` se carga a mano, **completo y real** (jugadores reales con nombre/posición/edad/dorsal; stats calibrados). Es el ejemplo que define el formato.
2. **Carga por tandas (sesiones aparte con Claude):** en sesiones dedicadas, se buscan por web los planteles reales equipo por equipo y se generan los JSON. Se valida cada uno contra `player.schema.json`.
3. **Stats:** los atributos NO existen como dato público real → los genera `proceduralGen` calibrado por categoría (Nacional media ~62-68, Primera media ~72-80), ajustado por edad/posición. Editables desde `PlayerEditor`.
4. **Relleno:** si falta un plantel, `proceduralGen` completa con nombres del pool para que el juego nunca se rompa.

> **Honestidad técnica:** ni yo ni Claude Code podemos transcribir confiablemente ~600 jugadores con stats inventados de una sola vez. Lo correcto es: identidad real cargada por tandas + stats generados/editables. Eso es exactamente lo que hacía el PC Fútbol original (los stats eran criterio editorial).

---

## 13. PLAN DE EJECUCIÓN PARA CLAUDE CODE (fase por fase)

> Pasale UNA fase por sesión. Verificá que funciona antes de la siguiente.
> Sugerencia: usá **Fable 5** para el diseño/arquitectura y prompts complejos; **Sonnet** para la implementación iterativa más mecánica.

### Fase 0 — Andamiaje
**Prompt sugerido:**
> "Creá un proyecto Vite + React + TypeScript llamado `quilmes-manager`. Configurá Zustand, Vitest y seedrandom. Armá la estructura de carpetas exactamente como en la sección 3 del GDD.md adjunto. Definí los tipos de `src/domain/types.ts` según la sección 4. Mostrá en pantalla un 'Hola Quilmes' usando el store de Zustand. No implementes lógica de juego todavía."

### Fase 1 — Datos
> "Implementá los JSON Schema de `data/schema/` para Jugador, Equipo y Competición según la sección 4. Creá `data/teams/primera-nacional/quilmes.json` con un plantel de ejemplo completo. Implementá `src/data/loader.ts`, `validator.ts` y `proceduralGen.ts` (genera atributos calibrados por categoría según la sección 12). Implementá `PlayerEditor.tsx` para editar atributos. Test: cargar y validar Quilmes."

### Fase 2 — Simulación de partido
> "Implementá `src/engine/matchEngine.ts` como función pura según la sección 5, usando `rng.ts` (seedrandom). Debe devolver un `Partido` con eventos y relato. Escribí los tests de la sección 5.3 en `tests/matchEngine.test.ts`. No toques la UI todavía."

### Fase 3 — Torneo
> "Implementá `tournamentEngine.ts` y `seasonEngine.ts` según secciones 6 y 7. Generá el fixture de la Primera Nacional, simulá una temporada completa con el matchEngine, calculá la tabla respetando los criterios de desempate de la config, y resolvé ascensos/descensos leyendo SIEMPRE de `Competicion.reglas`. Tests de tabla y desempates."

### Fase 4 — UI mínima jugable
> "Implementá las pantallas de prioridad 'Fase 4' de la sección 10: Escritorio, Plantel, Táctica, Fixture, Tabla y MatchView (relato narrado minuto a minuto). Conectá todo al gameStore. Objetivo: poder dirigir a Quilmes una temporada completa de Primera Nacional, jornada a jornada, con estética retro."

### Fase 5 — Management
> "Implementá `financeEngine`, `transferEngine`, `trainingEngine`, `injuryEngine` (sección 8) y las pantallas Mercado y Finanzas. IA básica de ofertas de otros clubes. Lesiones y fatiga afectando el matchEngine."

### Fase 6 — Multi-temporada
> "Implementá el avance de año: al terminar la temporada, aplicar ascensos/descensos reales, mover a Quilmes de categoría si corresponde, regenerar fixtures, envejecer jugadores, vencer contratos. Navegación entre categorías (Primera Nacional ↔ Primera ↔ inferiores)."

### Fase 7 — Sistema de eventos
> "Implementá `eventEngine.ts` y la pantalla Bandeja (Inbox) según la sección 9. Cargá en `data/events/events.json` los eventos 'La Bruja' (9.2) y 'La AFA cambia las reglas' (9.3) completos, incluyendo el romper-maleficio al ascender. Tests del eventEngine: disparadores, aplicación de efectos, modificación de config en caliente."

### Fase 8 — Endgame ilimitado
> "Agregá competiciones internacionales (Libertadores/Sudamericana) que se activan al clasificar, citaciones a la Selección, copas nacionales (Copa Argentina), y nuevos eventos. El juego debe poder continuar indefinidamente avanzando años."

### Fase 9 — Pulido
> "Estética retro final (tipografía pixel, sonidos de clic/gol/multitud), pantalla de carga, balance fino del matchEngine, e implementá el importador de planteles reales por tandas con validación contra schema."

---

## 14. Riesgos y cómo mitigarlos

| Riesgo | Mitigación |
|---|---|
| Scope infinito mata el proyecto | Fases estrictas; jugable desde Fase 4. |
| Datos reales = mantenimiento | Identidad real por tandas + stats generados/editables. |
| Motor desbalanceado (resultados raros) | Tests estadísticos en matchEngine desde Fase 2. |
| Acoplamiento de eventos al motor | Eventos solo tocan flags/config; regla de oro. |
| Saves rotos entre versiones | Campo `version` + migraciones simples. |

---

## 15. Glosario rápido para Claude Code

- **Engine = puro:** sin React, sin DOM, testeable. Recibe datos, devuelve datos.
- **Config-driven:** el reglamento es data, nunca `if (categoria === 'nacional')` hardcodeado.
- **Flags:** estado del mundo para eventos (`maldicionBruja`, `temporadasSinAscender`).
- **Seed:** semilla del RNG; garantiza determinismo y reproducibilidad del save.

---

*Fin del documento. Mantener actualizado a medida que el proyecto evoluciona.*
