# Guía del DT — Quilmes Manager

Esta guía explica cómo funciona el motor DE VERDAD, no en términos genéricos. Todo lo que sigue son los números y las reglas que realmente usa el juego (podés ir a buscarlos vos mismo en `src/engine/`). La idea es que cuando pierdas 0-3 sepas por qué, y cuando ganes sepas qué hiciste bien.

---

## 1. Mentalidad: ofensivo, equilibrado, defensivo

Cuando elegís el sistema de juego en TÁCTICA, estás aplicando un multiplicador directo sobre el ataque y la defensa de todo el equipo:

| Sistema | Ataque | Defensa |
|---|---|---|
| Ofensivo | ×1.12 | ×0.90 |
| Equilibrado | ×1.00 | ×1.00 |
| Defensivo | ×0.90 | ×1.12 |

Es un intercambio de 12% por 10%, no es gratis. Ojo con la trampa: **estos porcentajes se aplican sobre TUS fuerzas, no directamente sobre el resultado**. Como los goles salen de una Poisson elevada a la potencia 1.8 sobre el ratio ataque/defensa, un +12% de ataque puede traducirse en bastante más de un 12% de ocasiones generadas cuando el partido está parejo, y bastante menos cuando ya le ganás de arriba a un equipo mucho más flojo (ahí el ratio ya es tan favorable que el margen extra no suma casi nada).

**Cuándo conviene cada uno:**

- **Ofensivo**: cuando necesitás el partido sí o sí (estás perdiendo, jugás la Gran Final, te estás por ir al descenso) o cuando enfrentás a un rival mucho más débil y querés liquidarlo rápido. El riesgo real es que tu defensa cae un 10%, así que contra un rival parejo o superior te vas a comer más contras de las que esperás.
- **Defensivo**: cuando vas ganando y querés cerrar el partido, cuando el rival es netamente superior y jugar de igual a igual es un suicidio, o cuando te quedaste con 10 por una expulsión. Baja tu ataque un 10% pero sube tu defensa un 12%: es la mentalidad más "segura" en números netos.
- **Equilibrado**: el default razonable para partidos parejos donde no tenés un motivo puntual para forzar el resultado.

Importante: el sistema se puede **cambiar en vivo** en las ventanas de cambios (ver sección 3), así que no hace falta jugarte todo el partido a una carta. Arrancar equilibrado y pasar a ofensivo si vas perdiendo al minuto 60 es una jugada totalmente legítima.

---

## 2. Formación: cómo pega en ataque y defensa

La formación (4-4-2, 4-3-3, 3-5-2, 5-3-2, 4-5-1, 3-4-3) no es solo estética: define cuántos jugadores cubren cada línea (DEF/MED/DEL), y el motor la usa para modular tus fuerzas alrededor del 4-4-2, que es la base neutral (factor 1.00 en ambos lados).

La fórmula real (`matchEngine.ts`):

- Por cada DELANTERO de más (o de menos) respecto del 4-4-2 (que tiene 2): **+4% de ataque**, pero también **-2% de defensa**.
- Por cada DEFENSOR de más (o de menos): **+4% de defensa**, pero también **-2% de ataque**.

Ejemplos concretos:
- **3-4-3** (1 defensor menos, 1 delantero más que el 4-4-2): ataque ≈ +6%, defensa ≈ -6%. Formación de ir a buscar el partido.
- **5-3-2** (1 defensor más, 0 delanteros extra): defensa ≈ +4%, ataque ≈ -2%. Formación para cerrar filas.
- **4-5-1** (1 delantero menos): ataque ≈ -4%, defensa ≈ +2%. Útil quiando te sobran mediocampistas de buen nivel y te falta un 9 confiable.

Estos efectos son **más chicos que la mentalidad** (tope ±6% contra ±12%), así que la mentalidad pesa más que la formación pura. Pero se **suman**: 3-4-3 + ofensivo es la combinación más desequilibrada que podés armar (mucho ataque, defensa muy floja); 5-3-2 + defensivo es la más cerrada.

**Fuera de posición**: si en la formación elegida ponés a un jugador en una línea que no es la suya, rinde peor:
- Línea adyacente (ej. un DEF jugando de MED, o un MED de DEL): rinde al **85%**.
- Dos líneas de distancia (ej. un DEF jugando de DEL): rinde al **70%**.

Por eso, si tenés pocos delanteros buenos, conviene más un 4-5-1 (tirar un MED de punta rinde 85%) que forzar un 3-4-3 con un DEF corriendo de 9 (70%).

**Cómo elegir formación según tu plantel:**
- Si tenés 3 o 4 delanteros de buena media y el mediocampo es tu punto flojo, andá a 4-3-3 o 3-4-3.
- Si tu fuerte son los defensores centrales y te faltan delanteros de área, 5-3-2 o 4-5-1 te dejan un equipo sólido sin forzar a nadie fuera de posición.
- El 4-4-2 es el punto de referencia: si dudás, arrancá ahí y ajustá según cómo viene el plantel.

---

## 3. Energía, edad y físico en los 90 minutos — cuándo hacer los cambios

La energía **no se gasta de jornada a jornada** (eso es otra cosa, ver sección 5): se gasta **durante el partido**. Cada jugador arranca al 100% de su rendimiento en el minuto 1 y va cayendo, sobre todo en el tramo final. La fórmula (`staminaEnPartido` en `matchEngine.ts`) combina tres factores:

1. **Edad**: hasta los 23 años el jugador aguanta pleno. A partir de ahí pierde fondo (-4.5% de "aguante" por cada año arriba de 23). Un pibe de 20 llega mucho mejor al final que un veterano de 35.
2. **Físico** (atributo): entre 0.5 y 1.0 según el atributo `fisico` — a más físico, menos se vacía.
3. **Condición física de arranque**: si el jugador entra ya cansado (condición baja), se le acaba antes.

La caída **se acelera en el segundo tiempo** (no es lineal, es una curva con exponente 1.5 sobre el minuto): un jugador con mal aguante puede estar bien al minuto 60 y desplomarse entre el 75 y el 90. La pérdida máxima posible es del 50% de rendimiento para el peor caso (viejo, sin físico, cansado) al minuto 90.

**Las ventanas de cambios son al 45' (entretiempo), 60' y 75'.** Esto es literal en el motor: el partido se juega en 4 tramos y solo podés tocar la alineación en esos cortes. Planificá así:

- **Al 45'**: si tu XI titular tiene jugadores grandes (30+) o con físico bajo, es el momento de meter mano preventivamente si el partido está trabado, más que esperar a que se note el cansancio.
- **Al 60'**: acá empieza a notarse la fatiga en los que menos aguantan. Es la ventana clásica para sacar al que ya rindió lo suyo y meter piernas frescas, sobre todo en mediocampistas y delanteros (cargan el peso ofensivo del equipo).
- **Al 75'**: la ventana de "salvar el resultado". Si vas ganando, es el momento de meter un defensor extra o pasar a mentalidad defensiva (podés combinar ambas cosas). Si vas perdiendo, es tu última chance real de tirar todo arriba (mentalidad ofensiva + delantero fresco) antes de que se apague el partido.

Un jugador de campo lesionado o expulsado deja al equipo con menos de 11: el motor **escala** el ataque y la defensa proporcionalmente (con 10 jugás al ~91% de tu fuerza, con 9 al ~82%), así que jugar en inferioridad numérica te pega directo en ambas puntas, no solo en un costado.

---

## 4. Moral y condición física: qué hacen realmente

**Moral** (0-100): escala tu rendimiento en partido entre 0.92 y 1.00 — un jugador con 0 de moral rinde un 8% menos que uno con 100. No es enorme, pero en partidos parejos ese 8% puede ser la diferencia.

Cómo se mueve la moral (`gameStore.ts`):
- **Ganaste**: +5 para los que jugaron, +2 para el resto del plantel.
- **Empataste**: +1 para los que jugaron, 0 para el resto.
- **Perdiste**: -5 para los que jugaron, -2 para el resto.
- Sin partido esa semana, la moral deriva 1 punto hacia su base (70) — ni sube ni baja mucho, tiende a normalizarse solo.
- Playoffs/copas y logros grandes (clasificar, ser campeón) dan saltos fuertes de moral (+5 a +15) además del efecto en la tabla de resultado semanal.

**Condición física** (0-100, la "frescura semanal"): es distinta de la energía intra-partido. Entre jornada y jornada casi no se mueve — se recupera solo:
- Un **titular** recupera el 70% de lo que le faltaba para llegar a 100, y después se le resta un desgaste chico según su físico y edad (jugadores con `fisico` alto se desgastan menos; veteranos de 30+ se desgastan un poco más por cada año arriba de esa edad).
- Un **suplente/no convocado** recupera el 85% de lo que le faltaba — casi se resetea.

En la práctica, un titular fijo con buen físico se estabiliza alto (~90) semana a semana; no se va desplomando partido a partido. La condición física de arranque **sí** afecta cuánto aguanta ESE partido (entra en la fórmula de energía de la sección 3): si un jugador arrastra condición baja por jugar demasiado seguido, se te va a cansar antes en el segundo tiempo, aunque en la tabla de plantel se vea "recuperado".

**Consejo práctico**: rotar no es solo para cuidar lesiones — un jugador que arranca el partido con condición alta te aguanta mejor los 90 minutos. Si tenés fixture cargado (dos partidos seguidos exigentes), pensá en descansar a los de peor físico/mayor edad, porque son los que más sufren la fórmula de la sección 3.

---

## 5. Lesiones: cómo aparecen y cuánto duran

Cada equipo tiene ~4% de probabilidad por partido de sufrir una lesión (evento aleatorio, cualquier jugador del XI). Cuando pasa:
- El jugador queda fuera **entre 2 y 6 semanas** (la duración exacta sale de un hash determinístico del ID del jugador, no es pura suerte reproducible entre partidas iguales).
- Su condición física cae a 0 mientras está lesionado.
- Al recuperarse, vuelve con condición física en 30 — **no** vuelve al 100% de un saque. Si lo metés de titular apenas vuelve, va a rendir peor y se va a cansar antes en ese partido.

No hay forma de "prevenir" una lesión puntual (es aleatoria), pero tener plantel de fondo para no forzar a un jugador recién recuperado sí importa.

---

## 6. Amarillas, rojas y el peso de jugar con 10

- Amarillas: ~1.1 esperadas por equipo por partido, repartidas según qué tan "de contacto" es la posición (los defensores son los que más cobran, los arqueros casi nunca).
- Rojas: ~4.5% de probabilidad por equipo por partido, **nunca antes del minuto 30** (el motor lo fuerza así, no vas a ver una roja al minuto 5).
- Como se explicó en la sección 3, jugar con menos de 11 te escala TODA la fuerza del equipo hacia abajo, no solo te saca un jugador. Con una roja temprana, cambiar a mentalidad defensiva de entrada es casi obligatorio.
- **El expulsado se pierde la fecha siguiente entera**: no lo podés poner de titular y tampoco lo vas a encontrar en el banco para meterlo en una ventana de cambios. Si estaba en tu alineación guardada, la pantalla de TÁCTICA lo saca sola y completa el once con el mejor disponible — igual conviene entrar a revisar el equipo, porque el reemplazo automático no siempre es el que vos hubieras puesto.

---

## 7. Mercado de pases

### Valor vs. media

El valor de mercado de un jugador sale de una fórmula logarítmica calibrada sobre datos reales (no es un número inventado): a mayor media, el valor crece **exponencialmente**, no linealmente. Pasar de media 60 a 65 aumenta el valor bastante menos en términos absolutos que pasar de 80 a 85. Conclusión práctica: los jugadores de alta media son carísimos por naturaleza del mercado, no porque el juego "castigue" comprarlos — comparar precio/media tiene sentido sobre todo en el rango medio-bajo, donde el crecimiento es más suave.

### Mercado doméstico (Nacional/Primera)

- Rivales de tu categoría (o de Primera, que siempre mira hacia abajo a reforzarse) hacen ofertas por tus jugadores: ~15% de probabilidad por jugador propio, por cada vez que se generan ofertas. El monto ofrecido es entre 80% y 120% del valor de mercado — a veces te van a ofrecer de más, conviene revisar antes de rechazar por costumbre.
- Podés comprar del Nacional a cualquier jugador cuyo valor esté dentro de tu presupuesto.
- Primera es un mercado aparte, más caro: podés consultarlo siempre, pero la UI te deja ver que son caros a propósito — son fichajes de excepción, no la vía normal de refuerzos.

### Mercado del exterior (disposición a venir)

Fichar del exterior no es plata y ya: el jugador tiene que **querer** venir, y eso depende de una probabilidad de aceptación con varios factores reales:

- **Techo de media** que tu club puede "atraer": depende de tu categoría actual y tu reputación. Cuanto más arriba juegues y más reputación tengas, más alto el techo.
- **Brecha** entre la media del jugador y ese techo: cada punto de media por encima de tu techo te resta ~3.5 puntos de probabilidad. Ofertar por alguien muy por encima de tu nivel es tirar la plata.
- **Edad**: jugadores de 33+ tienen +15 puntos de probabilidad extra (quieren cerrar carrera en algún lado tranquilo), de 30-32 +7. Apuntar a veteranos con nombre es más viable que apuntar a jóvenes promesa del exterior.
- **Tier del club vendedor**: un club Tier 1 (los grandes de verdad) **directamente no te atiende** salvo que ya seas Primera con reputación 85+ (básicamente, campeón). Tier 2 te escucha, pero con la probabilidad reducida a un 40%.

La UI no te muestra el número crudo, sino una etiqueta: "Ni te atiende" / "Difícil" / "Escucha ofertas" / "Interesado" — priorizá los "Interesado" y no pierdas tiempo tirando ofertas a los "Ni te atiende".

**Ventanas de mercado**: el mercado (doméstico y exterior) solo está abierto en dos momentos de la temporada — al inicio (jornadas 0 a 5) y a mitad de temporada (jornadas 16 a 20). Fuera de esas ventanas no se puede operar. Si un jugador del exterior rechaza tu oferta, no podés volver a insistirle en la misma ventana — esperá a la siguiente.

---

## 8. Cantera y renovaciones

### Cantera

Cada temporada tu club (y todos los rivales) produce una camada de 3 juveniles de 16 a 18 años. La mayoría son flojos a propósito (media 47-57 al nacer) porque son apuestas a futuro, no refuerzos inmediatos. Con ~16% de probabilidad, un juvenil sale "joya": media inicial más alta (62-71) y sobre todo **potencial** mucho más alto (hasta 12-26 puntos de techo de crecimiento contra 5-16 del resto).

El **potencial** es el techo real: el motor de progresión (`progressionEngine.ts`) no deja crecer a un jugador más allá de su potencial, sin importar cuánto juegue. Por eso conviene fijarse en el potencial de un juvenil antes de promoverlo, no solo en su media actual — un pibe de media 50 con potencial 78 vale mucho más a mediano plazo que uno de media 57 con potencial 62.

Cómo crece un juvenil una vez que está en el plantel (temporada a temporada):
- **Curva de edad**: hasta los 18 sube +3.2 de media por temporada, de ahí decrece gradualmente hasta estabilizarse (pico físico 24-27, con solo +0.2), y después de los 33 empieza a bajar (-3.0/temporada). Los pibes crecen solos con solo tenerlos en el plantel.
- **Desempeño**: sumás hasta +0.8 extra por jugar seguido (rodaje, tope a los 25 partidos), más un aporte según su rol — para MED/DEL cuentan goles y asistencias, para ARQ/DEF cuentan vallas invictas (y algo de goles por pelota parada). **Un juvenil que juega progresa más rápido que uno que se pudre en el banco.**
- Un poco de ruido aleatorio (±0.6) para que no sea 100% predecible.

**Consejo práctico**: si tenés una joya con potencial alto, priorizá darle minutos por sobre un titular mayor de media similar — el desempeño acelera su crecimiento real, no solo la edad.

### Renovaciones

Cuando renovás contrato, el jugador pide un aumento del **12% sobre su sueldo actual** (fórmula fija, no es negociable en el sentido de regatear más bajo). Tené en cuenta el impacto en la planilla semanal de sueldos antes de salir a renovar a todo el plantel de una — la masa salarial pesa directo en las finanzas de cada semana.

---

## 9. Finanzas: lo esencial

- Los **sueldos** se descuentan cada dos jornadas ("semana" = jornadas impares), sumando el sueldo semanal de todo tu plantel activo.
- Los **ingresos de socios/sponsors/TV** también entran cada semana, y escalan con tu hinchada (0.30 a 1.30× según cuánta tenés).
- La **taquilla** solo entra cuando jugás de LOCAL, y también escala con hinchada (0.40 a 1.40×) y con la asistencia estimada al partido.
- Un club de hinchada media-alta está calibrado para quedar cerca del equilibrio en la temporada; clubes de poca hinchada pierden plata de forma estructural — no es un bug, es el diseño: hay que crecer la hinchada (rendimiento deportivo, títulos) para volverse rentable.
- **Premios**: clasificar a playoffs, avanzar rondas y salir campeón dan montos grandes y acumulativos (hasta $3.000.000 por ser campeón del reducido/playoff). La posición en la tabla anual también paga (1° $2.000.000, top 4 $800.000, top 8 $400.000). Pelear arriba de la tabla no es solo prestigio, es la inyección de plata más grande de la temporada.

---

## 10. Eventos y folklore: lo que te puede pasar (y qué te conviene hacer)

El juego tiene un sistema de eventos basado en el folklore REAL del club. Aparecen en la BANDEJA; algunos te piden una decisión y otros solo te cuentan algo (pero igual mueven moral, plata o flags invisibles). Los importantes:

### La bruja (y su deuda)

Si acumulás finales perdidas o temporadas sin ascender, una señora se ofrece a hacer "un trabajito" por $150.000. Basado en la historia real de 1994: los directivos le quedaron debiendo a una bruja y la deuda se pagó cara.

- **Pagarle**: te da un buff real en los partidos parejos durante 6 fechas.
- **No pagarle**: quedás maldito por 3 temporadas (debuff real en partidos chivos) y el plantel pierde moral. Si seguís perdiendo finales, la deuda vuelve **con intereses** ($400.000). Ascender rompe la maldición gratis.

### Operativo papelitos

En la previa de un clásico (Argentino de Quilmes, Banfield, Lanús, Temperley, Los Andes, Chicago, Almirante, Chacarita), la peña puede pedirte $80.000 para el recibimiento — homenaje a la hinchada que inventó los papelitos en el 61. Si pagás y ganás el clásico: **+8 de moral** para todo el plantel. Si pagás y perdés: **-5** y la prensa se burla. Es una apuesta: pagala cuando el partido te da confianza.

### El cumpleaños del Decano

Todas las temporadas, cerca del 27 de noviembre (jornada 12), la Comisión te hace elegir el festejo del club más antiguo del fútbol argentino: fiesta grande con las glorias ($120.000, **+6 de moral**) o torta en el vestuario (gratis, **+2**). En números fríos, la fiesta es cara para lo que da — pero si venís en racha negativa y con plata, esos 6 puntos de moral en todo el plantel llegan en un buen momento del calendario.

### El clásico fantasma

Quilmes vs **Argentino de Quilmes** no se juega oficialmente desde 1981. Si los dos clubes se cruzan en la misma categoría, se activa la previa del clásico de la ciudad — el club de los ingleses (1887) contra el primer club criollo (1899). La apuesta emocional es más fuerte que la de cualquier otro clásico: **moral ±12 según el resultado** (contra los ±5 de un partido normal). Si ves venir este partido en el fixture, llegá con el equipo descansado: perderlo te deja el vestuario en el piso justo cuando arranca la recta de la temporada.

### El récord de los descensos

Quilmes es el club con más descensos de la historia argentina: **12 reales**, y el juego lleva la cuenta. Si estás en zona de descenso en las últimas 4 fechas, la prensa te lo va a recordar (con cariño, pero te lo va a recordar). Y si descendés, el titular ya está escrito: "descenso N° 13". No tiene efecto en números — es puro folklore autoconsciente — pero consideralo tu recordatorio de que la sección 9 (premios por posición) también funciona al revés.

### Noches de copa

Si clasificás a la Libertadores (campañas reales: 1979 con Independiente, Deportivo Cali y Millonarios; 2005 cuando le ganamos a Colo-Colo con São Paulo en el grupo), un socio vitalicio te va a escribir. Y cada vez que ganes un partido de copa **de visitante**, también. Solo mensajes — pero si los estás recibiendo, ya ganaste algo que el club esperó 20 años.

### La AFA

A mitad de temporada, con ~15% de probabilidad, la AFA puede cambiar las reglas de la categoría **en caliente y sin consultarte**: suspender descensos, eliminar el Reducido, cambiar el criterio de desempate, hacer que los goles de visitante valgan doble. No hay decisión que tomar (es la AFA): leé el comunicado y adaptá la estrategia — si suspenden los descensos, por ejemplo, podés arriesgar mucho más en las fechas finales.

### La relación con la Casa Madre (y el Chiqui)

El club tiene una **relación con la AFA** que arranca neutral y se ve en FINANZAS y en la SALA DE PRENSA, siempre como texto (Pésima / Tensa / Neutral / Cordial / Buena / Excelente), nunca como número. No es decorativa: **con la relación Buena o mejor, los fallos parejos empiezan a caer para tu lado; con la relación Tensa o peor, caen en contra**. Además, si toca fondo llegan multas "por incumplimiento de protocolo" y si llega al techo aparecen amistosos pagos.

El presidente de la AFA te escribe apenas asumís y después vuelve **cada tanto**, con temas que dependen de cómo viene el torneo: un llamado de cortesía, la asamblea anual (jornada 18), un pibe que quieren llevar a Ezeiza, felicitaciones cuando encadenás 4 victorias, una mano cuando estás en zona de descenso, y un pedido de "partido tranquilo" en la previa de ciertos rivales. Nunca amenaza de frente. **Lo que le contestás mueve la relación**, y en general la respuesta más obediente es la que más suma.

### La sala de prensa: hablar también cuesta

Desde el escritorio (DESPACHO → PRENSA). **La sala NO está siempre abierta**: un DT no convoca a conferencia porque sí. Los micrófonos se prenden cuando pasó algo, y la pantalla te dice exactamente qué. En una temporada te vas a encontrar con **8 a 11 conferencias**, no con un menú permanente.

Lo que abre la sala:

| Se abre cuando… | Y ahí te pueden preguntar por… |
|---|---|
| **Arranca la temporada** (jornada 0) | Prometerle un equipo a la gente; elogiar la organización; pedir refuerzos |
| **Perdiste con un club protegido** | Apuntar contra ese club; poner en duda el arbitraje |
| **Te golearon** (3+ de diferencia) | Bancar al plantel; hacer autocrítica; reclamar por el calendario |
| **3 derrotas al hilo** | Arbitraje; calendario; bancar al plantel; autocrítica; pedir refuerzos |
| **3 victorias al hilo** | Elogiar al plantel; elogiar la organización; prometerle a la gente |
| **Zona de descenso en las últimas 8 fechas** | Pedir que no haya descensos; arbitraje; autocrítica |
| **La próxima fecha es contra un protegido o el puntero** | Apuntar contra ese rival |

**El temario no es un menú fijo**: de todo lo que se podría preguntar ese día, a la sala llegan **como mucho 3 preguntas**, y cambian de fecha en fecha. O sea: la declaración cómoda no siempre está a mano. Esa es la gracia.

Y si además el vínculo con la AFA o el humor de la tribuna están en un extremo, se suma un tema: con la AFA por el piso podés **bajar el tono y pedir una reunión en Viamonte**; con la AFA alta, **respaldar la gestión**; con la gente caliente, **pedirle a la tribuna que acompañe en vez de silbar**; con la gente de fiesta, hablar de ellos. Esos temas solo aparecen si la sala ya se abrió por otra cosa.

Si Quilmes tuvo fecha libre, o si la fecha pasada fue un empate anodino a mitad de tabla, **no hay conferencia**. Podés hacer **una sola declaración por jornada**.

### El triángulo: el plantel, la hinchada y la AFA

Este es el corazón del sistema. Cada cosa que decís mueve **tres vínculos a la vez**: el **vestuario** (la moral del plantel), la **hinchada** (Insoportable / Caliente / Expectante / Contenta / Enamorada / Idolatría) y la **AFA**. Los tres se ven juntos en el escritorio, en EL CLIMA DEL CLUB.

**Ninguna declaración suma en las tres y ninguna sale gratis.** Quedar bien con todo el mundo no se puede: podés estar más o menos bien con dos, o ser ídolo de uno y enemigo de los otros dos. Elegir es el juego.

- Elogiar a la AFA o respaldar la gestión: **suma con Viamonte, enfría al vestuario y calienta a la tribuna**.
- Cruzar al arbitraje o apuntar contra un club protegido: **rompe con la AFA, envalentona al plantel y te hace ídolo en la tribuna**.
- Bancar al plantel en público: **el vestuario te lo devuelve entero, pero la gente no quiere escuchar que estos jugadores dejan todo**.
- Autocrítica dura ("faltó actitud"): **la tribuna te aplaude, el vestuario no te lo perdona**.
- Prometerle un equipo a la gente o pedir refuerzos por los medios: **suma en la tribuna y le pega al vestuario**, que lo escucha como "no me alcanzan".

**Y no controlás el titular.** Entre lo que decís y lo que se publica hay un cronista: el efecto real puede salir más fuerte o más flojo de lo que esperabas, y **una de cada cuatro veces la frase sale recortada** y termina diciendo otra cosa (lo que iba a sumar no suma, y lo que iba a costar cuesta más). Aclarar sería peor.

**Qué hace la hinchada, además de mirarte feo**:

- **La localía del Centenario**: con la gente enamorada el equipo rinde más de local; con la gente caliente, los silbidos juegan en contra.
- **La taquilla**: la asistencia va del 40 % al 100 % según el humor. Una hinchada enojada te vacía la cancha y se nota en las finanzas.
- **El vestuario**: con la tribuna a favor el plantel gana moral fecha a fecha; con la tribuna en contra, la pierde. Tener a la gente en contra se paga adentro.

Y sobre todo: **la hinchada mira la tabla, no las conferencias**. Ganar la levanta, perder la calienta (las goleadas pesan doble), ascender la enamora y descender la rompe. Ninguna frase linda compra un ascenso.

La clave de todo el sistema está en **apuntar contra un rival**: el plantel se envalentona y la tribuna te aplaude siempre, pero el costo institucional depende de **quién sea el club**. Hay clubes que la Casa Madre cuida y otros que no. No hay lista a la vista: te vas a enterar porque, si tocaste a uno protegido, te llega un mensaje del presidente al rato.

Aparte de la sala, cuando te expulsan a alguien en un partido que no ganaste — o cuando perdés contra uno de los clubes protegidos — el periodismo te espera con **la pregunta del arbitraje de ESE partido**, y eso sí te obliga a elegir qué decir antes de seguir. Callarse siempre es válido: si no declarás nada, la relación no se mueve (entre temporada y temporada tiende sola hacia la neutralidad, un punto por año).

**Consejo de gestión**: las tres relaciones son monedas, no virtudes. Si venís peleando el ascenso y los partidos se te definen por detalles, la AFA en Buena te paga en la cancha; si tenés la cancha llena y la gente enamorada, la localía y la taquilla te pagan solas; si el plantel está enchufado, rinde. Elegí cuál de las tres te sirve para ESTE año y bancate el costo en las otras dos. Lo que no funciona es querer las tres.

### El vestuario (personalidades y quilombos)

Cada jugador tiene un **rasgo de personalidad** que se ve en la pantalla PLANTEL, al lado del nombre: 🎖️ referente, 🍻 fiestero, 🧨 conflictivo (el 60% del plantel es profesional y no lleva marca). No cambia atributos: cambia lo que te puede pasar en la semana. Como máximo salta **un quilombo cada 4 jornadas**, y nunca dos abiertos a la vez.

**"Sacalo del plantel"**: un jugador con la moral por el piso (menos de 40) o directamente conflictivo te exige que eches a un compañero de su puesto — casi siempre el que le está sacando el lugar. Tenés tres salidas:

- **Bancar al acusado**: el quejoso pierde 15 de moral y queda enojado con vos. Si es conflictivo, la mitad de las veces pide el pase.
- **Ponerlo transferible**: el acusado se hunde (-20 de moral) y queda en la lista — los clubes preguntan por él mucho más seguido, pero ofrecen entre un 70% y un 95% de su valor. El quejoso festeja (+10).
- **Mediar**: 60% de que se den la mano (+5 a los dos) y 40% de que explote (-8 a los dos y **-3 a todo el plantel**). Es la opción de mayor techo y mayor riesgo: mediá cuando el vestuario está entero, no cuando ya viene golpeado.

**"El fiestero"**: si tenés un 🍻 en el plantel, cada tanto llega al entrenamiento en condiciones dudosas.

- **Multa**: dos sueldos que entran a la caja del club, -12 de moral, y no se manda ninguna por 10 jornadas. Aburrido y efectivo.
- **Charla en privado**: **75% de éxito si tenés un referente 🎖️ en el plantel, 40% si no**. Si sale bien, +5 de moral y se acomoda; si sale mal, reincide antes. Tener un líder en el plantel se paga solo acá.
- **Vista gorda**: -4 de moral a **todo** el vestuario (el grupo ve que no pasa nada), reincide con el doble de probabilidad y encima llega al próximo partido a media máquina. Solo si el tipo es imprescindible y viene la fecha brava.

### Las voces del barrio

Además de la Comisión y La Hinchada, te van a escribir **Radio Kilme AM 890** (alarmista profesional: 3 derrotas seguidas son "una CRISIS TOTAL"), **Don Cholo el utilero** (30 años lavando camisetas; cuando te aconseja en una racha ganadora, hacele caso) y **el canillita del Centenario** (te chicanea y chicanea a los rivales según cómo venga la venta de diarios). No mueven números: te cuentan cómo se vive tu campaña en el barrio. La radio exagera siempre; el utilero, nunca.

## 11. La placa de fin de temporada (para mandar al grupo)

Cuando cerrás una temporada, el juego te arma una **imagen** con lo que pasó: el veredicto en grande (¡ASCENSO!, DESCENSO, ¡CAMPEONES DEL MUNDO!), el récord del año contando **todos** los partidos (liga, playoffs, Reducido y copa internacional), los logros, el goleador del plantel y —lo que le da la gracia— **dos oraciones**: cómo quedaste con el vestuario y cómo quedaste con la AFA.

- **COMPARTIR** abre el menú del teléfono con la imagen adjunta (WhatsApp aparece primero). En la compu, donde el navegador no comparte archivos, se descarga el PNG.
- **GUARDAR IMAGEN** baja el PNG (1080×1350, el formato que WhatsApp e Instagram muestran sin recortar).
- Se abre sola una única vez. Después queda en **DESPACHO › ↗ RESUMEN**, para volver a mirarla o mandarla cuando quieras.

Las dos oraciones no son decorativas: salen de la **moral promedio del plantel** y de tu **relación con la Casa Madre**, los mismos números que el motor usa para rendir en cancha y para inclinar los fallos parejos. Si la placa dice que el Chiqui te bloqueó, es porque los árbitros te lo están cobrando.

---

*Esta guía se corresponde con el motor real del juego (`src/engine/`). Si en algún parche cambian los números de calibración, esta guía puede quedar desactualizada — ante la duda, el código manda.*
