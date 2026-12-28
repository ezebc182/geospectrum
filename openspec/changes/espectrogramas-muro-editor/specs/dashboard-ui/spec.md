# Delta for dashboard-ui — /spectrograms como Muro + Editor (mobile-first)

> Change: `espectrogramas-muro-editor`. Fases frontend: F2, F3, F4, F5, F6, F7, F8.
> El spec principal no cubre `/spectrograms`: todo lo de acá es ADDED, salvo lo REMOVED del modelo de tarjetas.
>
> **Decisiones del usuario (2026-12-07) que este delta fija:**
> - OQ1/OQ2: se migran SOLO las tarjetas con canal vivo; se pierden el modo PNG 24 h, el toggle Vivo/24h y los lugares geocodificados libres, con aviso. El `localStorage` original NUNCA se borra.
> - OQ3: el enlace compartido exige sesión para ver e importar.
> - OQ5: montaje perezoso por viewport y tope de **12** tiras vivas simultáneas en móvil.
> - OQ6: la cartelera del globo también lista plantillas (el proposal lo dejaba fuera de alcance "salvo que se decida": se decidió que sí).
>
> Convenciones de "móvil": ancho < 640 px; objetivo táctil ≥ 44×44 px; ninguna acción depende de hover.

## ADDED Requirements

### Requirement: Montaje perezoso de tiras y tope de tiras vivas (F2)

Toda vista que renderice tiras de un muro (pestaña Muro, preview del Editor) MUST abrir el WebSocket y el fetch de historial de una tira **solo** mientras la tira esté en el viewport (con margen) y MUST cerrarlos al salir de él, con histéresis que evite reconexiones en un scroll rápido. Una tira no montada MUST mostrar un placeholder con su etiqueta, sin WS ni fetch. En móvil, el número de tiras vivas simultáneas MUST NOT superar **12**.

#### Scenario: Tira fuera de viewport no abre conexión

- GIVEN un muro con 120 canales
- WHEN la página carga y solo 6 tiras son visibles
- THEN hay como máximo las conexiones de esas tiras visibles (más el margen), no 120
- AND las demás muestran placeholder con su etiqueta

#### Scenario: Tope móvil

- GIVEN un viewport móvil donde entrarían más de 12 tiras
- WHEN se renderiza el muro
- THEN nunca hay más de 12 WebSockets de espectrograma abiertos a la vez

#### Scenario: Salir de viewport cierra la conexión

- GIVEN una tira viva
- WHEN sale del viewport y vence la histéresis
- THEN su WebSocket se cierra y vuelve a placeholder

#### Scenario: Scroll rápido no reconecta

- GIVEN una tira viva
- WHEN sale y vuelve a entrar al viewport antes de que venza la histéresis
- THEN conserva la misma conexión, sin abrir una nueva

### Requirement: Página /spectrograms con pestañas Muro y Editor (F3)

`/spectrograms` MUST ofrecer las pestañas **Muro** y **Editor** seleccionables por `?tab=wall|editor` y el muro activo por `?wall=<id>`. Las pestañas MUST medir ≥ 44 px. Durante F3, la pestaña Tarjetas MAY seguir como tercera pestaña transitoria. Desde F4, `?tab=cards` MUST redirigir a `?tab=wall`. `/spectrograms-live` MUST seguir redirigiendo preservando los params.

#### Scenario: Deep link al editor

- GIVEN un usuario con sesión
- WHEN abre `/spectrograms?tab=editor&wall=<id propio>`
- THEN ve el Editor con ese muro cargado

#### Scenario: Link viejo de tarjetas

- GIVEN F4 desplegada
- WHEN se abre `/spectrograms?tab=cards`
- THEN se termina en `?tab=wall`

#### Scenario: Redirect legado preserva params

- GIVEN `/spectrograms-live?wall=<id>`
- WHEN se abre
- THEN redirige a `/spectrograms` conservando `wall=<id>`

### Requirement: Pestaña Muro con selector y render responsive (F3)

La pestaña Muro MUST permitir elegir entre Global, plantillas y muros propios: en móvil como hoja inferior, en desktop como selector desplegable. La elección MUST persistir por navegador con el mismo esquema que la cartelera, pero con clave propia de esta página; `?wall=` MUST tener prioridad sobre lo persistido. Un id persistido que ya no existe MUST caer al Global sin error. Render:

- móvil: **una columna del muro por vez**, con selector de columna (chips deslizables ≥ 44 px) y tiras a ancho completo;
- tablet/desktop: columnas lado a lado;
- pantallas grandes: todas las columnas sin scroll horizontal.

#### Scenario: Móvil muestra una columna

- GIVEN un muro de 4 columnas en un viewport de 360 px
- WHEN se abre la pestaña Muro
- THEN se ve una sola columna y chips para las otras 3
- AND la página no tiene scroll horizontal

#### Scenario: Cambio de columna en móvil

- GIVEN la columna 1 visible
- WHEN el usuario toca el chip de la columna 3
- THEN se ve la columna 3 y las tiras de la columna 1 dejan de estar vivas

#### Scenario: Persistencia de la elección

- GIVEN el usuario eligió un muro propio
- WHEN recarga `/spectrograms` sin `?wall=`
- THEN se muestra el mismo muro

#### Scenario: Muro persistido borrado

- GIVEN la elección persistida apunta a un muro eliminado
- WHEN se abre la pestaña Muro
- THEN se muestra el Global

#### Scenario: Selección independiente de la cartelera

- GIVEN la cartelera del globo tiene elegido el muro A
- WHEN en `/spectrograms` se elige el muro B
- THEN la cartelera sigue en A

### Requirement: Migración de Tarjetas al muro "Mis estaciones" (F4)

Al primer ingreso con sesión en un navegador que tenga tarjetas guardadas (`spectrograms.selectedCities.v1`) y sin marca de migración, el sistema MUST crear un muro propio "Mis estaciones" con **solo las tarjetas que tienen canal vivo** (un grupo por ciudad, con su canal primario). Tarjetas sin canal vivo y lugares geocodificados libres MUST NOT migrarse y MUST listarse al usuario en un aviso visible. La migración MUST ser idempotente (marca en `localStorage`); ante nombre tomado MUST usar sufijo sin pisar un muro existente. El `localStorage` de tarjetas MUST NOT borrarse. Si NINGÚN canal está vivo (ingesta caída), MUST migrar con la estación primaria de cada ciudad en vez de esperar en silencio.

#### Scenario: Migración con pérdidas reportadas

- GIVEN tarjetas de 3 ciudades con canal vivo, 1 ciudad sin canal y 1 lugar libre
- WHEN el usuario entra a `/spectrograms` con sesión
- THEN existe "Mis estaciones" con 3 grupos
- AND un aviso lista la ciudad sin canal y el lugar libre como no migrados

#### Scenario: Idempotencia

- GIVEN la migración ya corrió en este navegador
- WHEN el usuario recarga
- THEN no se crea un segundo muro ni se repite el aviso

#### Scenario: Nombre tomado

- GIVEN el usuario ya tiene un muro "Mis estaciones"
- WHEN corre la migración
- THEN se crea un muro con sufijo y el existente queda intacto

#### Scenario: Original conservado

- GIVEN la migración terminó
- WHEN se inspecciona `localStorage`
- THEN `spectrograms.selectedCities.v1` sigue con su contenido original

#### Scenario: Sin tarjetas con canal

- GIVEN solo lugares libres guardados
- WHEN corre la migración
- THEN no se crea ningún muro, se muestra el aviso y se marca como migrado

#### Scenario: Falla del backend

- GIVEN el `POST /walls` de la migración falla
- WHEN corre la migración
- THEN NO se marca como migrado y se reintenta en el próximo ingreso

### Requirement: Editor mobile-first (F5)

La pestaña Editor MUST ofrecer nuevo, renombrar, eliminar, duplicar, usar plantilla, importar, exportar y compartir, conservando el DnD táctil, "Mover a…" y el autoguardado existentes. En móvil: acciones agrupadas en hoja inferior, una columna por vez, catálogo en hoja inferior, todo objetivo ≥ 44 px, nada dependiente de hover. La preview en vivo MUST mostrarse solo en desktop y con montaje perezoso. Eliminar MUST pedir confirmación.

#### Scenario: Editor a 360 px

- GIVEN un viewport de 360 px
- WHEN se abre la pestaña Editor
- THEN no hay scroll horizontal, todo control mide ≥ 44 px y no hay preview en vivo

#### Scenario: Acciones sin hover

- GIVEN un dispositivo táctil
- WHEN el usuario abre la hoja de acciones
- THEN puede ejecutar cada acción con un toque

#### Scenario: Autoguardado se mantiene

- GIVEN un muro propio en edición
- WHEN el usuario mueve una tira con "Mover a…"
- THEN el cambio se guarda solo, como antes de este change

#### Scenario: Error de validación visible

- GIVEN el servidor responde 422 a un autoguardado
- WHEN ocurre
- THEN el Editor muestra el motivo y no descarta lo editado en pantalla

### Requirement: Plantillas en el selector y "Usar plantilla" (F6)

Los selectores de muro de `/spectrograms` **y de la cartelera del globo** MUST listar las plantillas del sistema (Global + regiones temáticas) diferenciadas de los muros propios. Una plantilla MUST NOT poder editarse en el Editor; "Usar plantilla" MUST crear un muro propio y abrirlo en el Editor.

#### Scenario: Cartelera lista plantillas

- GIVEN la cartelera del globo
- WHEN se abre su selector de muros
- THEN aparecen Global, las plantillas temáticas y los muros propios

#### Scenario: Plantilla no editable

- GIVEN una plantilla elegida en el Editor
- WHEN el usuario intenta arrastrar o renombrar
- THEN no puede; se le ofrece "Usar plantilla"

#### Scenario: Usar plantilla

- GIVEN una plantilla
- WHEN el usuario toca "Usar plantilla"
- THEN se crea un muro propio con ese layout y queda abierto en el Editor

### Requirement: Exportar e importar muros como JSON (F7)

Exportar MUST descargar `{format: "geospectrum.wall", version: 1, name, layout}` sin ids ni datos del usuario. Importar MUST: rechazar en el cliente archivos > 64 KB sin leerlos completos; parsear con manejo de error (JSON inválido = mensaje, nunca excepción no atrapada); mostrar una **preview y reporte** (canales aceptados/rechazados, devuelto por el servidor) antes de crear; crear solo al confirmar; nunca sobrescribir un muro existente. Todo texto importado MUST renderizarse como texto, nunca como HTML.

#### Scenario: Ida y vuelta

- GIVEN un muro propio exportado
- WHEN se importa ese archivo y se confirma
- THEN se crea un muro nuevo con el mismo layout

#### Scenario: Archivo grande

- GIVEN un archivo de 100 KB
- WHEN el usuario lo elige para importar
- THEN se rechaza con mensaje sin enviarlo al servidor

#### Scenario: JSON roto

- GIVEN un archivo con JSON inválido
- WHEN se importa
- THEN se muestra un error legible y la página sigue funcionando

#### Scenario: Preview con rechazos

- GIVEN un archivo con un canal fuera de catálogo
- WHEN se importa
- THEN la preview lista ese canal como rechazado y nada se crea hasta confirmar

#### Scenario: Cancelar

- GIVEN la preview abierta
- WHEN el usuario cancela
- THEN no se crea ningún muro

#### Scenario: Nombre con markup

- GIVEN un archivo con `name: "<img src=x onerror=alert(1)>"`
- WHEN se muestra la preview y el muro creado
- THEN el nombre aparece como texto literal y no se ejecuta nada

### Requirement: Compartir e importar por enlace (F8)

El Editor MUST permitir al dueño activar, copiar, rotar y revocar el enlace de un muro, mostrando claramente si está compartido. La página de import por enlace MUST exigir sesión (sin sesión, redirige a login y vuelve al enlace), MUST servir `Referrer-Policy: no-referrer`, MUST mostrar nombre, preview y reporte del muro y MUST crear una copia propia solo al confirmar. Un enlace inválido, revocado o rotado MUST mostrar un único mensaje genérico de "enlace no disponible", sin distinguir la causa.

#### Scenario: Ciclo de vida del enlace

- GIVEN un muro propio no compartido
- WHEN el dueño activa, luego rota y luego revoca el enlace
- THEN la UI refleja cada estado y el enlace copiado tras rotar es el nuevo

#### Scenario: Abrir enlace sin sesión

- GIVEN un usuario sin sesión
- WHEN abre un enlace compartido
- THEN va a login y, tras autenticarse, vuelve a la página del enlace

#### Scenario: Importar desde enlace

- GIVEN un usuario con sesión en la página de un enlace válido
- WHEN confirma "Importar"
- THEN se crea una copia propia y se abre en el Editor

#### Scenario: Enlace revocado

- GIVEN un enlace revocado
- WHEN se abre
- THEN se ve el mismo mensaje genérico que para un enlace inexistente

#### Scenario: Límite alcanzado

- GIVEN el servidor responde 429
- WHEN se abre un enlace
- THEN se muestra un mensaje de "reintentá más tarde", distinto del de enlace no disponible

### Requirement: Paridad i18n de los textos nuevos

Toda clave de texto nueva de este change MUST existir en `es.json` y `en.json`.

#### Scenario: Paridad

- GIVEN los mensajes de `/spectrograms`, migración, import y enlace
- WHEN se comparan las claves de ambos idiomas
- THEN el conjunto es idéntico

## REMOVED Requirements

### Requirement: Pestaña Tarjetas de /spectrograms (ciudades en localStorage)

(Reason: el modelo de tarjetas — ciudades, PNG de 24 h, toggle Vivo/24h, lugares geocodificados libres — se reemplaza por el muro "Mis estaciones" en F4. Su `localStorage` se conserva para rollback. El modo 24 h dentro de una tira queda como change aparte si se pide.)
