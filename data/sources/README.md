# data/sources — datos derivados de EA FC 26 (Kaggle)

Generado por `scripts/convert_fc26.py` a partir de `database 2/EAFC26-Men.csv`
(no versionado). Volver a generar: `python3 scripts/convert_fc26.py`.

## Restricción clave
FC 26 **solo licencia la Primera División argentina (LPF)**. Quilmes y **toda la
Primera Nacional NO están** en el dataset. Por eso:
- La categoría **Primera** (Fase 6+) se resuelve con datos reales de acá.
- La categoría **Nacional** (donde arranca el juego) usa **identidad real por
  búsqueda web** (GDD §12) + **stats generados** por `proceduralGen`, calibrados
  con `fc26-calibration.json`.

## Reescalado de nivel (importante)
FC26 mide a los argentinos en escala mundial: la Primera entera vive en 50-82
(media 67.6). Como el juego es solo de Argentina, se aplica una transformada afín
a TODOS los valores: **`rating = 0.83·fc26 + 18`**. Resultado: media Primera **74**,
estrella **86**, piso **60**; Nacional media **~67**. Los valores 87-99 quedan
libres para importar planteles de Libertadores con la misma transformada (por tener
FC más alto quedan naturalmente por encima de los argentinos). Tunear: constantes
`LIFT_A`/`LIFT_B` en `scripts/convert_fc26.py`.

## Primera Nacional → vía transfermarkt.com.ar
Como Nacional no está en FC26, sus jugadores se cargan por **transfermarkt.com.ar**
(identidad real) y el rating sale del **valor de mercado**:
**`rating = round(clamp(14.5·log10(valorEUR) − 8, 58, 88))`**. Validado contra el
plantel real de Quilmes 2026: regular €175k→68, mejor (Lavezzi €350k)→72, piso 58.
proceduralGen reparte ese `ratingObjetivo` en los 5 atributos según el perfil de
posición de `nacional` en `fc26-calibration.json`.

## Contenido
- `fc26-lpf/<slug>.json` — 30 clubes de Primera, 869 jugadores, ya mapeados y
  reescalados al esquema `Atributos` del GDD (1-99). `*FC26` conserva el original.
- `fc26-calibration.json` — perfil media/desvío/min/max por posición y atributo
  (Primera real + Nacional derivado, ya reescalados), parámetros del reescalado y
  la fórmula `valorMercadoARating`. Input de `proceduralGen` en Fase 1.
- `transfermarkt-quilmes-2026.json` — plantel real de Quilmes 2026 (nombre,
  posición, edad, valor €, `ratingObjetivo`). Base del "golden file" de Fase 1.
  Faltan dorsales.

## Mapeo de atributos (FC26 → GDD)
- Jugador de campo: `ataque=0.6·SHO+0.4·DRI`, `defensa=0.7·DEF+0.3·PHY`,
  `pase=PAS`, `fisico=0.5·PAC+0.5·PHY`, `arquero=1`.
- Arquero: `arquero=media(GK Diving/Handling/Kicking/Positioning/Reflexes)`,
  `defensa=media(Positioning/Reflexes/Diving)`, `pase=GK Kicking`,
  `fisico=Strength`, `ataque=1`.
