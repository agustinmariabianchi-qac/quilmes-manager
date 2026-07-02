# PLAN EXTERIOR — Expansión a ligas internacionales

> Plan diseñado el 2026-07-02 (sesión Fable 5). Cada sesión de trabajo debe leer este
> archivo primero: acá está el contexto compartido, las reglas de oro y los riesgos.
> Los prompts para cada sesión están al final, listos para copiar y pegar.

## 1. El problema de datos está RESUELTO

El dataset local `database 2/EAFC26-Men.csv` (Kaggle EA FC 26, ~16.228 jugadores,
gitignored) **no cubre solo la Primera argentina: cubre el mundo entero**. Verificado
el 2026-07-02:

| Región | Ligas en el CSV | Clubes | Jugadores |
|---|---|---|---|
| Sudamérica | `Libertadores` (19) + `Sudamericana` (19) | 38 | 790 |
| Europa | Premier League, LALIGA EA SPORTS, Serie A Enilive, Bundesliga, Ligue 1 McDonald's, Liga Portugal, Eredivisie | 132 | 3.388 |
| Asia | ROSHN Saudi League, K League 1, CSL (China) | 46 | 1.274 |
| **Total propuesto** | 12 ligas | **216** | **5.452** (sin recorte) |

Las "ligas" `Libertadores` y `Sudamericana` del CSV son exactamente los clubes
NO argentinos y NO brasileños clasificados a copas 2025/26: Peñarol, Nacional,
Colo-Colo, U. de Chile, Atl. Nacional, LDU Quito, Cerro Porteño, Olimpia,
Sporting Cristal, Alianza Lima, Bolívar, etc. Los argentinos de copas ya están
en el juego (liga `LPF` → `data/sources/fc26-lpf/`).

**Único hueco: Brasil.** FC 26 no tiene la licencia del Brasileirão y los clubes
brasileños no aparecen. Se resuelve en la Sesión 3 con planteles curados
(nombres reales desde conocimiento del modelo, stats por calibración) — mismo
método que se usó para la B Nacional con el LTA MOD.

### Transformada de escala (NO inventar otra)

Todo import de FC26 usa la transformada afín ya calibrada del proyecto
(`LIFT_A`/`LIFT_B` en `scripts/convert_fc26.py`): **`rating = 0.83·fc26 + 18`**.
Con ella la élite mundial cae donde debe: FC26 91 (tope Premier) → 93–94 del juego,
media Premier 76.2 → ~81, media Libertadores 67.3 → ~74 (igual que la Primera
argentina — coherente con la realidad). No hay que recalibrar nada.

## 2. Regla de oro arquitectural (por qué esto NO rompe ascensos/descensos)

El rollover de temporada (`avanzarTemporada` y `resolverFinTemporada` en
`src/engine/seasonEngine.ts`) resuelve competiciones emparejando equipos por
`equipo.categoriaActual === competicion.id`, y rota equipos entre categorías vía
`ascenderA`/`descenderA`. Todo el "descuajeringue" histórico vino de ahí.

**La expansión no toca ese sistema porque los equipos del exterior NO pertenecen
a ninguna `Competicion`.** Es el mismo patrón que ya usó la Primera antes de ser
jugable (ver comentario en `src/data/loader.ts` sobre `fc26-lpf`): equipos que
existen en `save.equipos` solo para consulta y mercado — sin competición, sin
fixture, sin tabla, sin ascensos ni descensos. El rollover jamás los ve porque
su `categoriaActual` (`exterior-<liga>`) no coincide con ningún `competicion.id`.

Reglas fijas para TODAS las sesiones:

1. **Nunca** crear una `Competicion` para una liga del exterior.
2. `categoriaActual` de equipos del exterior siempre con prefijo **`exterior-`**
   (ej: `exterior-premier-league`). Ese prefijo es el discriminador universal.
3. Los datos van en `data/sources/fc26-exterior/` (patrón fc26-lpf), **no** en
   `data/teams/` (eso es solo para competiciones jugables argentinas).
4. Ninguna sesión modifica `data/competitions/`, ni las reglas de zonas,
   ascensos o descensos. Si un cambio parece necesitarlo, frenar y avisar.
5. Cada sesión termina con `npx tsc --noEmit && npm test && npm run build` en verde.

## 3. Riesgos concretos detectados (con archivo y línea, verificados 2026-07-02)

- **R1 — Mercado IA nacional contaminado.** `procesarMercadoIA`
  (`src/engine/aiTransferEngine.ts:75-79`) toma como equipos IA a todo lo que NO
  empieza con `primera-division`. Sin guarda, el Manchester City "compraría"
  jugadores de la B Nacional con lógica de club chico. → Excluir prefijo
  `exterior-` (Sesión 2).
- **R2 — Mercado nacional contaminado.** `buscarJugadoresDisponibles`
  (`src/engine/transferEngine.ts:84-104`) solo excluye Primera: los jugadores del
  exterior aparecerían mezclados en el mercado del Nacional. → Excluir
  `exterior-` (Sesión 2).
- **R3 — Ofertas absurdas.** `generarOfertasIA` (`src/engine/transferEngine.ts:25-44`)
  elige el club ofertante AL AZAR entre todos los equipos: el Real Madrid ofertaría
  el 100% del valor por un suplente de 62. → Sesión 2 lo blinda (excluir exterior
  del sorteo); Sesión 5 lo reemplaza por ofertas realistas por tier.
- **R4 — Retiros vacían planteles del exterior.** `avanzarTemporada`
  (`src/engine/seasonEngine.ts:619-647`) auto-renueva contratos de jugadores ≤35
  de equipos IA (los planteles NO se vacían por contratos — bien), pero los >35
  se retiran y nadie los reemplaza: en 10 temporadas los planteles se achican.
  → Regeneración procedural (Sesión 6).
- **R5 — Tamaño del save.** El save vive en localStorage (límite ~5 MB;
  `gameStore.ts:170`). Mundo actual: 102 equipos / 2.115 jugadores. Con recorte a
  los 18 mejores por club del exterior se agregan ~3.900 jugadores (~+1,5 MB
  estimado). Manejable, pero la Sesión 2 agrega un test que serializa el save
  inicial y falla si supera 4 MB. Contingencia si se pasa: recortar a 16 por club
  o comprimir con lz-string.
- **R6 — Progresión global.** `avanzarTemporada` progresa/envejece a TODOS los
  jugadores del save, incluidos exterior. Eso está bien (el mundo vive), solo
  tener en cuenta el costo: son funciones puras y ya procesan 2.100; pasar a
  6.000 sigue siendo trivial.

## 4. Diseño de gameplay (resumen)

- **Tiers de reputación del exterior** (guardar como campo `tierExterior` 1–4 en
  el equipo o derivado de la liga):
  - **T1** — Premier, LALIGA, Serie A, Bundesliga, Ligue 1: élite. Premium de
    compra ×6 sobre `valorDesdeMedia`, presupuestos enormes.
  - **T2** — Liga Portugal, Eredivisie, Saudi League: premium ×4.
  - **T3** — K League, CSL, Libertadores (incl. Brasil): premium ×2,5.
  - **T4** — Sudamericana: premium ×1,8 (comparable a Primera argentina, ×2,4).
- **Comprar del exterior**: solo en ventana; además del precio, el jugador debe
  ACEPTAR venir. Probabilidad según brecha entre su nivel/tier y la reputación +
  categoría de Quilmes. Un crack de 88 no viene a la B Nacional ni por toda la
  plata; con Quilmes campeón de Primera y reputación 85+, algún T1 veterano o un
  T3 estrella sí. Así se cumple el objetivo "en varios años poder comprar élite".
- **Vender al exterior**: la vía realista de ingresos grandes. Clubes de tier
  acorde ofertan por tus figuras (T4/T3 por jugadores 70+, T2 por 78+, T1 por 84+),
  con montos = valorMercado × multiplicador de tier (T1 ×3–5). Llega por bandeja.
- **Pantalla Otras Ligas**: solapas por región; por liga, tabla ficticia liviana
  (campeón simulado por media + rng al cierre de temporada, para color y noticias)
  y plantillas consultables. NO son partidos simulados.

## 5. Estado de avance

- [x] Sesión 1 — Converter y datos del exterior. `scripts/convert_fc26.py` extendido
  (`build_exterior()`), re-ejecutable e idempotente. Resultado real: **216 clubes**
  (bundesliga 18, csl 16, eredivisie 18, k-league 12, laliga 20, libertadores 19,
  liga-portugal 18, ligue-1 18, premier-league 20, saudi-league 18, serie-a 20,
  sudamericana 19 — coincide exacto con lo esperado), **3.814 jugadores** (recorte a
  máx. 18/club, desempate determinista por ID FC26), **1.183,3 KB** en disco.
  Verificado a mano: Peñarol (media titular top ~83), Colo-Colo (~82/79), Real Madrid
  (Mbappé 94, Bellingham 93, Courtois 92 — élite mundial en rango), Al Hilal (Cancelo/
  Milinković-Savić/Neves 88, tier 2), Shanghai Port FC (media plantel fc26 67.4 →
  lifted 74.0) y Racing Club de Uruguay/Sudamericana (media fc26 65.7 → lifted 72.5,
  en línea con la Primera argentina ~74 esperada para T4). `npm test` mantiene los
  mismos 171 pass / 5 fail preexistentes de `main` (financeEngine/seasonEngine, no
  relacionados, verificado con `git stash`); `npm run build` en verde. Sin cambios en
  `src/`.
- [x] Sesión 2 — Carga blindada al mundo + tests de regresión. `loader.ts` carga los
  **216 equipos exterior** con `categoriaActual` `exterior-<liga>`, id global `<liga>-<club>`,
  premium/presupuesto/reputación por tier (T1 ×6/200M/95 … T4 ×1.8/12M/68) y
  `contrato.expiraTemporada` = 2027 + hash(id)%3 (escalonado en 2027/2028/2029). Nuevos
  campos opcionales en `Equipo`: `tierExterior`, `region`, `liga`. Helper único
  `esEquipoExterior()` en **`src/domain/categorias.ts`** (único lugar con el literal
  `exterior-`). Blindajes: R1 `procesarMercadoIA`, R2 `buscarJugadoresDisponibles`,
  R3 `generarOfertasIA`, y además se excluyó al exterior de la generación de cantera en
  `avanzarTemporada` (evita juveniles argentinos en clubes reales; regeneración regional →
  Sesión 6). Tests nuevos `tests/exteriorGuard.test.ts` (7, todos en verde): carga de 216,
  aislamiento de competiciones, rollover ×5 temporadas manteniendo 30 Primera / 36 Nacional
  exactos sin cruces, `procesarMercadoIA` no toca el exterior, y tamaño del save.
  **Tamaño real del save inicial: 3.358 MB (3439,1 KB) < 4 MB.** `npx tsc --noEmit` y
  `npm run build` en verde; `npm test` = **178 pass / 5 fail** (los mismos 5 fails
  preexistentes de `main` en financeEngine/seasonEngine, verificado con `git stash`; +7
  tests nuevos sobre los 171 previos). Preview: partida nueva con Fixture (36 Nacional),
  Tabla (zonas argentinas) y Mercado (NACIONAL 1144 / PRIMERA 869) idénticos a antes, sin
  equipos del exterior a la vista y sin errores de consola.
- [x] Sesión 3 — Brasil curado. `scripts/build_brasil.py` (tabla embebida editable,
  re-ejecutable) genera `data/sources/fc26-exterior/libertadores-brasil/` con **12 clubes /
  215 jugadores**, todos con identidad REAL 2025/26 (18 por club, Vasco 17): Flamengo 18,
  Palmeiras 18, Botafogo 18, São Paulo 18, Atlético Mineiro 18, Corinthians 18,
  Fluminense 18, Grêmio 18, Internacional 18, Cruzeiro 18, Vasco da Gama 17, Bahia 18.
  Ningún jugador inventado; confianza alta en titulares, media en 5-6 suplentes/arqueros
  backup (Gabriel Delfim, Vitor Eudes, Ronaldo, Daniel Fuzato, Robert Renan, Lucas Villalba).
  Atributos derivados con el MISMO procedimiento de la B Nacional (perfil "primera" de
  fc26-calibration.json escalado al OVR objetivo + ajuste exacto de media), tier 3 /
  region sudamerica / liga libertadores-brasil. **Desvío documentado**: el prompt asumía
  River/Boca ~77-78, pero la media titular in-game real (calcularMedia, top-11) es River
  80.2 / Boca 78.4; se mantuvo la RELACIÓN pedida → Flamengo 80.5 (figuras 84-85) y
  Palmeiras 80.6 (figuras 82) por encima de River; Botafogo 76.7 / São Paulo 76.9 /
  Atlético-MG 76.7; resto 75.4-76.7 (Cruzeiro 76.7, justificado por su 2025). Además se
  ajustó `build_exterior()` de convert_fc26.py para que su rmtree regenere solo sus 12
  ligas del CSV y no borre libertadores-brasil/. El loader de Sesión 2 los levanta solo
  (glob); test de carga actualizado 216 → **228 equipos exterior**; exteriorGuard 7/7 en
  verde; **save inicial 3563,1 KB (3,480 MB) < 4 MB** (+124 KB). `npx tsc --noEmit` y
  `npm run build` en verde; `npm test` = 178 pass / 5 fail (los mismos 5 preexistentes de
  main). Preview: home, Mercado VENDER/COMPRAR idénticos (solo tabs NACIONAL/PRIMERA, sin
  jugadores del exterior a la vista) y consola sin errores.
- [x] Sesión 4 — Mercado exterior: comprar. Nuevo `src/engine/exteriorEngine.ts`:
  `listarMercadoExterior` (filtros región/liga/posición, orden ascendente por valor),
  `probabilidadAceptacion` (techo de media según categoría+reputación de Quilmes —
  Primera `55 + rep×0.4`, Nacional `35 + rep×0.25` — menos brecha media-techo ×0.035,
  bonus por edad 30+/33+, gate duro T1 exige Primera + reputación ≥85 como proxy de
  "campeón de Primera" ya que la reputación solo llega a ese piso ganando títulos,
  T2 penalizado ×0.4 fuera de Primera) y `intentarFichajeExterior` (valida ventana +
  presupuesto, tira la probabilidad con el rng del caller, aplica
  `procesarTransferencia` si acepta y agrega mensaje de bandeja "¡Refuerzo desde el
  exterior!"; si rechaza, graba flag `rechazoFichaje:<jugadorId>:<temporada>:<inicio|
  mitad>` que bloquea reintentos en la misma ventana). Acción nueva en gameStore
  `intentarFichajeExterior(jugadorId)` con rng seedeado por seed+temporada+jornada+
  jugadorId. UI: pestaña EXTERIOR en Transfers.tsx con filtros región/liga/posición,
  columna club con código de 3 letras por liga (aproximación: no hay país por club
  en el dato, así que el código es por liga, no por nacionalidad exacta) y columna
  de disposición cualitativa (`disposicionCualitativa`: Ni te atiende / Difícil /
  Escucha ofertas / Interesado) sin exponer el número crudo. Tests nuevos
  `tests/exteriorMarket.test.ts` (9, todos en verde): filtro/orden de
  `listarMercadoExterior`, gating Nacional rep50 vs jugador 85 (probabilidad 0),
  gating Primera rep88 vs T3 84 (probabilidad > 0.3), consumo del intento por
  ventana, transferencia efectiva mueve plata/jugador y agrega mensaje, bloqueo
  fuera de ventana; `exteriorGuard.test.ts` (7) sigue en verde. `npx tsc --noEmit`
  y `npm run build` en verde; `npm test` = **185 pass / 5 fail** (los mismos 5
  preexistentes de main en financeEngine/seasonEngine, +14 tests nuevos sobre los
  171 previos — ver Sesión 1/2). Preview: partida en jornada 0 (mercado abierto),
  tab EXTERIOR muestra 3.814 jugadores con disposición; un intento de fichaje T4
  barato (Nacional Potosí, media 60, $88.000) fue rechazado y el reintento quedó
  bloqueado ("Ya rechazó tu oferta en esta ventana"); otro intento (Atlético Grau,
  media 62, $121.000) fue aceptado: presupuesto bajó de $500.000 a $379.000, el
  jugador desapareció del mercado exterior y apareció el mensaje de bandeja
  correspondiente. Sin errores de consola.
- [x] Sesión 5 — Ofertas del exterior: vender (+ acotado de generarOfertasIA). Nuevo
  `generarOfertasExterior(save, rng)` en `src/engine/exteriorEngine.ts`: solo corre en
  apertura de ventana (`esAperturaDeVentana`), elegibilidad por media del jugador de
  Quilmes (70-77 → T4/T3, 78-83 → T3/T2, 84+ → T2/T1; joven <23 con potencial ≥78 baja
  el umbral 2 puntos), ~8-12 % de prob por jugador elegible, **máx 2 ofertas simultáneas
  por ventana**. Monto = `valorMercado × mult del tier comprador` (T4 ×1.2-1.5, T3 ×1.5-2,
  T2 ×2-3, T1 ×3-5); ofertante concreto elegido por **cercanía de nivel** (los 3 clubes
  del tier con media de plantel más cercana, priorizando los que pueden pagar). Las ofertas
  llegan como `MensajeInbox` con payload `oferta?: OfertaExterior` (campo nuevo en
  types.ts) y opciones **Aceptar/Rechazar** renderizadas en `Inbox.tsx`; la acción
  `resolverOfertaExterior(mensajeId, aceptar)` (gameStore + engine puro) mueve jugador y
  plata vía `procesarTransferencia` (Quilmes → club exterior) al aceptar, y al rechazar
  baja **−5 moral** si la oferta era T1/T2. Enganchado en dos aperturas: mitad de temporada
  en `aplicarPostJornada` (`jornada === VENTANA_MITAD.desde`, cubre partido simulado e
  interactivo) e inicio de temporada en el rollover (`cerrarTemporada`, jornada 0 tras
  resetear la bandeja). **Desvío/decisión documentada**: NO se unificaron los motores.
  `generarOfertasIA` (doméstico) se mantiene aparte — otro UX (se "escuchan" en el Mercado,
  no llegan como noticia) y otra escala de montos — pero se **acotó su ofertante** a rivales
  de la MISMA categoría de Quilmes o de Primera (antes: cualquiera al azar, R3), además de
  la exclusión del exterior ya existente. **Presupuestos (tarea 3): suficientes sin
  cambios** — test lo verifica: T1 200M > ×5 sobre una figura de 90 (~5,75M → ~28,7M);
  T2 60M > ×3, T3 25M > ×2, T4 12M > ×1,5. **Gap menor anotado**: la ventana de inicio de
  la PARTIDA NUEVA (no rollover) no dispara ofertas — el plantel inicial del Nacional rara
  vez tiene figuras 70+ y el primer disparo real llega en J16; se puede cerrar en Sesión 6
  si se desea. Tests nuevos `tests/exteriorOffers.test.ts` (8, en verde): figura 85 recibe
  T2/T1 sobre 60 ventanas, jugador 65 nunca recibe oferta (ni T1) sobre 200 ventanas, solo
  en apertura, tope de 2 por ventana, aceptar mueve plata+jugador y lo saca del plantel y
  del once (`elegirOnce`), rechazo T1/T2 −5 moral, idempotencia, y presupuestos por tier.
  `npx tsc --noEmit` y `npm run build` en verde; `npm test` = **193 pass / 5 fail** (los
  mismos 5 preexistentes de main en financeEngine/seasonEngine, verificado con `git stash`;
  +8 nuevos). Preview: partida nueva, simuladas 16 jornadas → en J16 llegaron **2 ofertas**
  a la bandeja (FBC Melgar por Marinelli $600k / U. Católica por Kippes $469k, ambas T4)
  con botones Aceptar/Rechazar; aceptar la primera subió el presupuesto de Quilmes
  $719.360 → $1.319.360, movió al jugador a FBC Melgar (−$600k a su presupuesto) y dejó el
  mensaje en "✓ Decisión tomada"; sin errores de consola.
- [x] Sesión 6 — Pantalla Otras Ligas, campeones del exterior y regeneración. Cierre
  de la expansión.
  · **Pantalla** (`src/ui/screens/OtrasLigas.tsx`): dos solapas (`mercado-tabs`/`tab-activo`,
    estilo existente). ARGENTINA = las competiciones donde Quilmes no juega (sin cambios).
    EXTERIOR = drill-down región → liga → clubes → plantel. Nivel región muestra
    Europa 7/132, Sudamérica 3/50, Asia 3/46 (= 228). Clubes por liga vía
    `listarEquiposExterior(save, liga, mediaDe)` nuevo en `exteriorEngine.ts` (patrón de
    `listarEquiposPrimera`): media titular top-11, figura, valor total; ordenados por media.
    Plantel del club: jugadores con Pos/Edad/Nac/Media/Valor. La liga muestra "Últimos
    campeones" desde `campeonesHistoricos`.
  · **Campeones del exterior** (`coronarCampeonesExterior` en `seasonEngine.ts`, corrido
    dentro de `avanzarTemporada` con los planteles vigentes antes de envejecer): 1 campeón
    por liga (13/temporada), elegido por **softmax de media de plantel** con `TAU_CAMPEON=1.5`
    (las medias titular están MUY comprimidas —Premier real 77.5-83.8 en 20 clubes— así que
    un exponente sobre la media cruda no favorecía a los grandes; verificado con Monte Carlo
    de 500 sorteos: los top-3 por media se llevan el **62%** de los títulos, Liverpool 29% /
    City 19% / Arsenal 13%, y una sorpresa tipo Everton cae a <1%). Se guardan en
    `campeonesHistoricos` con `competicionId "exterior-<liga>"`, `tipo: 'exterior'`.
    **Verificado (grep) que NADA asume que `competicionId` referencia una Competición real**:
    los únicos `save.competiciones[competicionId]` viven en `resolverFinTemporada*` (que
    reciben ids reales del `resolverCierreTemporada` iterando `save.competiciones`, nunca ids
    exterior); `CampeonesHistoricos.tsx` usa el `competicionNombre` guardado y busca el equipo
    en `save.equipos` (donde el club del exterior SÍ existe) → sin cambios necesarios, solo se
    agregó `exterior: 'Exterior'` al mapa de etiquetas. Mensaje **"Noticias del mundo"**
    (`construirMensajeNoticiasMundo`) con los campeones de las 5 ligas top (T1), agregado a la
    bandeja en `gameStore.cerrarTemporada` (la bandeja se resetea después de coronar, por eso
    se appendea ahí). Nuevo módulo de datos puros `src/domain/ligas.ts` (nombres/región/top).
  · **Regeneración (R4)** (`regenerarPlantelesExterior` en `avanzarTemporada`, tras retirar a
    los >35): todo club del exterior con <16 jugadores se rellena hasta 16 con reemplazos
    procedurales — nombres por región (`nombreProceduralRegion` en `youthEngine.ts` +
    `data/names/regionales.json` con pools de nombres/apellidos BRA/europa/asia; Sudamérica
    hispana usa el pool argentino), edad 19-24, media = media actual del plantel −2 ±3,
    potencial alto, `esStatGenerado: true`, nacionalidad = modal del plantel, plantilla mínima
    ARQ2/DEF5/MED6/DEL3 para que queden jugables. Los planteles quedan estables en tamaño para
    siempre.
  · **Limpieza de retirados (tamaño del save):** verificado que el juego **NO** limpia
    retirados en general (cuando un >35 sale del plantel, su objeto Jugador queda en
    `save.jugadores`; solo se depuran juveniles de cantera no promovidos). Para el exterior eso
    es insostenible (228 clubes renovando cada año), así que se limpian **solo los del
    exterior**: se captura el set de ids de jugadores de clubes exterior al inicio de
    `avanzarTemporada` y, tras el rollover, los que quedaron sin referencia en ningún plantel se
    ELIMINAN de `save.jugadores`. No se toca el comportamiento del fútbol argentino (evita
    romper otros tests). Documentado en el código.
  · **Tests** `tests/exteriorWorld.test.ts` (5, en verde): 10 temporadas seed fija → ningún
    plantel exterior <16; regenerados con `esStatGenerado` y edad 19-24; 1 campeón por liga y
    temporada (13/temp, club real de esa liga); los retirados del exterior se eliminan (ningún
    original huérfano sobrevive; algunos SÍ se retiraron; ningún `-regen-` huérfano); guard de
    aislamiento del mundo intacto.
  · `npx tsc --noEmit` y `npm run build` en verde; `npm test` = **198 pass / 5 fail** (los
    mismos 5 preexistentes de main en financeEngine/seasonEngine, verificado con `git stash -u`;
    +5 nuevos sobre los 193 de la Sesión 5). Preview: pantalla Otras Ligas → Exterior navegada
    (regiones 132/50/46 = 228, Brasileirão 12, plantel de Flamengo con 18 jugadores y
    nacionalidades reales URU/BRA/ARG); temporada simulada y cerrada → 13 campeones exterior
    registrados y "Noticias del mundo" en la bandeja con los 5 campeones de ligas top. Sin
    errores de consola. **GDD.md §9.5** actualizado con el alcance del mundo exterior (README es
    el template default de Vite, sin scope de juego que tocar).

Marcar cada casilla al terminar la sesión y anotar debajo cualquier desvío.

---

# PROMPTS (copiar y pegar, uno por sesión)

## Prompt Sesión 1 — Converter y datos del exterior

```
Leé PLAN-EXTERIOR.md (raíz del repo) completo antes de tocar nada. Esta es la
Sesión 1: SOLO datos y scripts, cero cambios en src/.

Tarea: extendé scripts/convert_fc26.py para exportar, además de fc26-lpf, las
ligas del exterior desde "database 2/EAFC26-Men.csv" a
data/sources/fc26-exterior/<liga-slug>/<club-slug>.json.

Ligas a exportar (columna League del CSV, exactas):
- Sudamérica: "Libertadores", "Sudamericana"
- Europa: "Premier League", "LALIGA EA SPORTS", "Serie A Enilive", "Bundesliga",
  "Ligue 1 McDonald's", "Liga Portugal", "Eredivisie"
- Asia: "ROSHN Saudi League", "K League 1", "CSL"

Requisitos:
1. Reusar EXACTAMENTE la misma transformada y derivación de atributos que ya usa
   el script para fc26-lpf (LIFT_A/LIFT_B: rating = 0.83*fc26 + 18). No inventar
   otra calibración.
2. Recorte: máximo los 18 jugadores de mejor OVR por club (control del tamaño
   del save — riesgo R5 del plan). Determinista: desempatar por ID de jugador.
3. Nombres de liga con slug limpio: premier-league, laliga, serie-a, bundesliga,
   ligue-1, liga-portugal, eredivisie, saudi-league, k-league, csl,
   libertadores, sudamericana.
4. Cada archivo de club lleva metadata: { equipoFC26, liga (slug), region
   ("sudamerica"|"europa"|"asia"), pais (del club si el CSV lo trae; si no,
   inferirlo de la liga), tierExterior (1-4 según la tabla de tiers de
   PLAN-EXTERIOR.md §4), jugadores: [...] } con el mismo shape de jugador que
   fc26-lpf para reusar el conversor del loader después.
5. Ampliar el mapa de nacionalidades (NACIONALIDAD3 en src/data/loader.ts NO se
   toca en esta sesión; el mapa nuevo vive en el script y escribe el código de
   3 letras ya resuelto en el JSON, con fallback al código FIFA del país si es
   desconocido).
6. El script debe ser re-ejecutable e idempotente (borra y regenera el
   directorio fc26-exterior).

Verificación de cierre:
- Correr el script; reportar: cantidad de clubes por liga (esperado: 19+19
  sudamérica, 20/20/20/18/18/18/18 europa, 18/12/16 asia = 216 total),
  jugadores totales (~216*18 máx), tamaño en KB del directorio.
- Chequear 5 clubes a mano (ej: peñarol, colo-colo, real-madrid o similar,
  al-hilal, un CSL) y validar que los ratings transformados sean plausibles
  (élite mundial 90-94, Sudamericana media ~72-74).
- npm test y npm run build siguen en verde (no debería cambiar nada: los JSON
  nuevos aún no se cargan).
Al terminar: marcá la casilla de Sesión 1 en PLAN-EXTERIOR.md §5 y anotá los
números reales obtenidos.
```

## Prompt Sesión 2 — Carga blindada al mundo + tests de regresión

```
Leé PLAN-EXTERIOR.md (raíz del repo) completo, en especial §2 (regla de oro) y
§3 (riesgos R1-R5). Esta es la Sesión 2, la más delicada: meter los equipos del
exterior en el mundo SIN que ninguna competición argentina se entere.

Prerrequisito: data/sources/fc26-exterior/ ya existe (Sesión 1). Si no existe,
frenar y avisar.

Tareas:
1. En src/data/loader.ts, cargar data/sources/fc26-exterior/**/*.json con el
   mismo patrón que archivosPrimera (import.meta.glob + conversión a
   Equipo+Jugador). Cada equipo del exterior:
   - categoriaActual: "exterior-<liga-slug>" (NUNCA un id de competición real).
   - Campo nuevo opcional en Equipo (src/domain/types.ts): tierExterior?: 1|2|3|4
     y region?: string, liga?: string (o un solo objeto exterior?: {...}; elegí
     lo más limpio y documentalo).
   - valorMercado con premium por tier (T1 ×6, T2 ×4, T3 ×2.5, T4 ×1.8 sobre
     valorDesdeMedia) en lugar del PREMIUM_PRIMERA fijo.
   - presupuesto y reputacion por tier (T1: 200M/95, T2: 60M/85, T3: 25M/75,
     T4: 12M/68 — ajustables).
   - contrato.expiraTemporada: 2027 + hash determinista del id módulo 3, para
     que no venzan todos juntos.
2. Blindajes (riesgos R1-R3):
   - transferEngine.buscarJugadoresDisponibles: excluir equipos cuya
     categoriaActual empiece con "exterior-".
   - transferEngine.generarOfertasIA: excluir equipos "exterior-" del sorteo de
     ofertante (la venta al exterior realista llega en Sesión 5).
   - aiTransferEngine.procesarMercadoIA: excluir "exterior-" de equiposIA.
   - Grep general: buscá TODOS los lugares que iteran save.equipos o filtran por
     categoriaActual (seasonEngine, statsEngine, mensajesEngine, financeEngine,
     eventEngine, pantallas) y verificá uno por uno que un equipo exterior no
     entra donde no debe. Listá en tu resumen final cada sitio revisado y su
     veredicto.
3. Helper único: exportá desde un solo lugar (ej: src/domain/types.ts o un
   src/domain/categorias.ts nuevo) esEquipoExterior(categoriaActual) y usalo en
   todos los filtros. Nada de repetir el string "exterior-" suelto.
4. Tests de regresión NUEVOS (tests/exteriorGuard.test.ts):
   - El mundo inicial carga 216 equipos exterior y ninguno aparece en
     competicion.equipos ni en zonaEquipos de NINGUNA competición.
   - Simular cierre de temporada + avanzarTemporada 5 veces seguidas (con
     resultados aleatorios seed fija): en CADA temporada, la cantidad de equipos
     por competición argentina se mantiene EXACTA (36 Nacional, 30 Primera,
     etc.), ningún equipo exterior adquiere categoriaActual de competición
     argentina, y ningún equipo argentino pasa a "exterior-".
   - procesarMercadoIA con seed fija: ningún equipo exterior compra ni vende.
   - Test de tamaño (riesgo R5): JSON.stringify del save inicial < 4 MB;
     reportar el tamaño real en el mensaje final.
5. UI mínima para no romper nada visual: si alguna pantalla lista "todos los
   equipos" (RivalScout, Transfers, etc.), verificar que el exterior no
   aparezca todavía (se integra en Sesiones 4-6).

Verificación de cierre: npx tsc --noEmit && npm test && npm run build en verde,
más una partida nueva arrancada en el navegador (preview) donde el Fixture, la
Tabla y el Mercado se ven idénticos a antes. Al terminar: marcá la casilla de
Sesión 2 en PLAN-EXTERIOR.md §5 y anotá el tamaño real del save.
```

## Prompt Sesión 3 — Brasil curado

```
Leé PLAN-EXTERIOR.md (raíz del repo). Sesión 3: agregar los clubes brasileños
que FC26 no licencia, con nombres REALES desde tu conocimiento (cutoff 2025/26)
y stats por calibración. Mismo método que se usó para la B Nacional (LTA MOD):
identidad real + stats derivadas.

Tarea:
1. Creá data/sources/fc26-exterior/libertadores-brasil/ con 12 clubes:
   Flamengo, Palmeiras, Botafogo, São Paulo, Corinthians, Fluminense, Grêmio,
   Internacional, Atlético Mineiro, Cruzeiro, Vasco da Gama, Bahia.
2. Para cada club, escribí un plantel de ~18 jugadores con NOMBRES REALES de la
   temporada 2025/26 según tu conocimiento (titulares seguros + suplentes que
   recuerdes con confianza; si no llegás a 18 reales confiables, completá con
   los que tengas y anotá cuántos son reales por club en el resumen). Posición
   (ARQ/DEF/MED/DEL), edad aproximada y nacionalidad (BRA default).
3. OVRs coherentes con la escala del juego (post-transformada): Flamengo y
   Palmeiras media titular ~78-80 con figuras 82-84 (élite Libertadores, por
   encima de River/Boca que rondan ~77-78 en el juego — verificalo leyendo
   data/sources/fc26-lpf/river-plate.json y boca-juniors.json y mantené esa
   relación); Botafogo/São Paulo/Atlético-MG ~76-78; el resto ~74-76.
   Atributos individuales derivados con el MISMO procedimiento del converter
   (perfil por posición de fc26-calibration.json escalado al OVR objetivo);
   metadata tierExterior: 3, region "sudamerica", liga "libertadores-brasil".
4. Podés generar los JSON con un script scripts/build_brasil.py que tome una
   tabla embebida (nombre, posición, edad, ovr) y derive el resto — así queda
   re-ejecutable y editable a mano.
5. El loader de la Sesión 2 los levanta solo (glob de fc26-exterior): verificá
   que cargan, que pasan los tests de exteriorGuard (ajustar el conteo de 216 →
   228 equipos exterior) y que el test de tamaño del save sigue < 4 MB.

Verificación: tsc + tests + build en verde; abrir el juego y confirmar que nada
visible cambió. Marcá la casilla de Sesión 3 en PLAN-EXTERIOR.md §5 y anotá
cuántos jugadores reales quedaron por club.
```

## Prompt Sesión 4 — Mercado exterior: comprar

```
Leé PLAN-EXTERIOR.md (raíz del repo), en especial §4 (diseño de gameplay).
Sesión 4: que el jugador pueda COMPRAR en el exterior, con fricción realista.

Contexto previo: los equipos exterior ya están en save.equipos con
categoriaActual "exterior-<liga>", tierExterior 1-4 y valorMercado con premium
por tier (Sesiones 1-3). La pantalla de mercado es src/ui/screens/Transfers.tsx
y ya tiene un modo para el mercado de Primera (listarMercadoPrimera en
src/engine/transferEngine.ts).

Tareas:
1. Motor (src/engine/transferEngine.ts o un exteriorEngine.ts nuevo):
   - listarMercadoExterior(save, filtros): jugadores del exterior con filtros
     por region, liga y posición, ordenados por valor ascendente (los
     alcanzables arriba, igual que listarMercadoPrimera).
   - probabilidadAceptacion(jugador, quilmes, save): [0-1]. Factores:
     reputación de Quilmes, categoría actual (Nacional = piso muy bajo para
     jugadores 75+; Primera abre puertas), brecha de media (un jugador con media
     > reputación/categoría no viene), edad (los 33+ aceptan más), tier del club
     vendedor (un T1 solo suelta jugadores si Quilmes es campeón de Primera con
     reputación 85+). Debe existir un camino real: Quilmes campeón de Primera y
     con plata puede traer élite — objetivo declarado del plan.
   - intentarFichajeExterior(save, jugadorId, rng): valida ventana de mercado
     (estaEnVentana de aiTransferEngine), presupuesto, tira la probabilidad y
     devuelve { exito, motivo } aplicando procesarTransferencia si acepta.
     El rechazo CONSUME el intento de esa ventana para ese jugador (flag en
     save.flags: "rechazoFichaje:<jugadorId>:<temporada>:<ventana>") para que no
     se pueda spamear.
2. UI en Transfers.tsx: pestaña "EXTERIOR" junto a las existentes, con filtros
   región/liga/posición, columna de club+liga+bandera (código 3 letras), valor,
   y un indicador cualitativo de disposición ("Ni te atiende" / "Difícil" /
   "Escucha ofertas" / "Interesado") derivado de probabilidadAceptacion, para
   que el jugador entienda el gating sin ver el número.
3. Mensaje de bandeja al fichar del exterior (mensajesEngine): color de época.
4. Tests (tests/exteriorMarket.test.ts): gating por reputación/categoría
   (Quilmes en Nacional con rep 50 NO puede fichar un 85 aunque tenga plata;
   Quilmes en Primera con rep 88 tiene probabilidad > 0.3 con un 84 de T3),
   consumo del intento por ventana, transferencia efectiva mueve plata y
   jugador, y los guards de exteriorGuard.test.ts siguen verdes.

Verificación: tsc + tests + build; probar en preview el flujo completo de un
fichaje T4 barato con una partida nueva. Marcá la casilla de Sesión 4 en
PLAN-EXTERIOR.md §5.
```

## Prompt Sesión 5 — Ofertas del exterior: vender

```
Leé PLAN-EXTERIOR.md (raíz del repo), §3 riesgo R3 y §4. Sesión 5: los clubes
del exterior OFERTAN por las figuras de Quilmes — la vía realista de ingresos
grandes — y las ofertas IA dejan de ser absurdas.

Contexto: generarOfertasIA (src/engine/transferEngine.ts) hoy elige ofertante
al azar; la Sesión 2 excluyó al exterior de ese sorteo. Ahora se reemplaza por
un sistema por tiers.

Tareas:
1. Nuevo generarOfertasExterior(save, rng) (en exteriorEngine.ts si existe de
   la Sesión 4, si no en transferEngine.ts):
   - Solo en apertura de ventana (esAperturaDeVentana).
   - Elegibilidad por media del jugador de Quilmes: 70-77 → ofertan T4/T3;
     78-83 → T3/T2; 84+ → T2/T1. Jóvenes (<23) con potencial alto bajan el
     umbral 2 puntos (los de afuera compran promesas).
   - Probabilidad por jugador elegible ~8-12% por ventana, máx 2 ofertas
     simultáneas por ventana.
   - Monto: valorMercado × multiplicador del tier comprador (T4 ×1.2-1.5,
     T3 ×1.5-2, T2 ×2-3, T1 ×3-5) — vender afuera paga MUCHO mejor que vender
     adentro. El ofertante es un club concreto (elegido por cercanía de nivel).
   - La oferta llega como MensajeInbox con opciones Aceptar/Rechazar (usar el
     mecanismo de opciones existente de la bandeja + gameStore). Aceptar mueve
     jugador y plata (procesarTransferencia hacia el club exterior); rechazar
     puede bajar 5 puntos la moral del jugador si la oferta era T1/T2 (se le
     escapó Europa).
2. Revisar generarOfertasIA (ofertas domésticas): mantenerlas pero acotar el
   ofertante a equipos argentinos de nivel plausible (misma categoría o
   Primera). Si al revisar resulta más limpio unificar ambas en un solo motor
   de ofertas por tiers (doméstico + exterior), hacelo — decisión tuya, pero
   documentala en el resumen.
3. Los equipos exterior deben poder PAGAR: verificar que sus presupuestos
   (Sesión 2) aguantan ofertas de 3-5× sobre figuras de Primera; si no, subir
   presupuestos por tier.
4. Tests (tests/exteriorOffers.test.ts): con seed fija y un plantel de Quilmes
   con una figura de 85, en apertura de ventana aparece alguna oferta T2/T1 a
   lo largo de N ventanas; jugador de 65 NUNCA recibe oferta T1; aceptar mueve
   plata y jugador al club exterior; el jugador vendido queda fuera del plantel
   y del once; guards previos verdes.

Verificación: tsc + tests + build; en preview, simular hasta una ventana y ver
una oferta llegar a la bandeja (podés forzar con seed o subiendo temporalmente
la probabilidad en un test manual, sin commitear ese cambio). Marcá la casilla
de Sesión 5 en PLAN-EXTERIOR.md §5.
```

## Prompt Sesión 6 — Pantalla Otras Ligas, campeones y regeneración

```
Leé PLAN-EXTERIOR.md (raíz del repo), §3 riesgo R4 y §4. Sesión 6, cierre de la
expansión: visibilidad del mundo + que el mundo no se degrade con los años.

Tareas:
1. Pantalla src/ui/screens/OtrasLigas.tsx: agregar a las solapas existentes una
   vista "Exterior" con drill-down región → liga → tabla de clubes (media de
   plantel, figura, valor total — reusar el patrón de listarEquiposPrimera de
   transferEngine.ts) → plantel consultable de cada club.
2. Campeones del exterior (color, sin partidos): al cerrar temporada, para cada
   liga del exterior elegir campeón con probabilidad ponderada por media de
   plantel (rng con seed del save). Guardarlo en campeonesHistoricos con
   competicionId "exterior-<liga>" — verificar antes que NADA en seasonEngine ni
   en las pantallas de historia asuma que competicionId referencia una
   Competicion existente (grep de campeonesHistoricos; si algo lo asume,
   proteger ese acceso). Mensaje de bandeja opcional con los campeones de las
   ligas top ("Noticias del mundo").
3. Regeneración de planteles del exterior (riesgo R4): en avanzarTemporada,
   tras el retiro de >35s, todo equipo exterior con menos de 16 jugadores
   recibe reemplazos procedurales hasta 16: proceduralGen con nombres del pool
   data/names/ está sesgado a Argentina — generá los nombres según el país del
   club si es razonable extender el pool (mínimo: agregar pools de apellidos
   por región en data/names/ para BRA, europa y asia; con 20-30 por región
   alcanza), edad 19-24, media = media actual del plantel −2 ±3, potencial
   alto. Marcar esStatGenerado: true. Los planteles del exterior deben quedar
   estables en tamaño para siempre.
4. Tests (tests/exteriorWorld.test.ts): avanzar 10 temporadas con seed fija →
   ningún plantel exterior baja de 16 jugadores, hay campeones exterior
   registrados por temporada y liga, el tamaño del save no crece sin límite
   (jugadores retirados del exterior se ELIMINAN de save.jugadores — verificá
   si el juego ya limpia retirados; si no lo hace, limpiá solo los del exterior
   y documentá por qué), y los guards de las sesiones anteriores siguen verdes.

Verificación: tsc + tests + build; en preview, jugar/simular una temporada
completa y revisar la pantalla Otras Ligas → Exterior y las noticias de
campeones. Marcá la casilla de Sesión 6 en PLAN-EXTERIOR.md §5. Con esto la
expansión queda completa: actualizá también el README/GDD si mencionan el
alcance de ligas.
```
