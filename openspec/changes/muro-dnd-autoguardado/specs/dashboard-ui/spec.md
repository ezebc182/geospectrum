# Delta for Dashboard UI — Armador de muros: mover entre columnas, autoguardado y mobile-first

Delta sobre `openspec/specs/dashboard-ui/spec.md`. Ese documento no especifica
nada del armador de muros (`WallManager` / `WallBuilder`; verificado con `rg`
el 2026-12-06), así que todo lo de acá es **ADDED**. No hay cambios de backend
ni de contrato de `/walls`: este change consume `PUT /walls/{id}` tal cual
existe (reemplazo completo `name` + `layout`).

Nota de verificación: jsdom no hace layout ni simula arrastre por puntero/táctil.
Los escenarios marcados **[QA visual]** (anchos, carrusel, scroll vs. arrastre
táctil, tamaño real de las áreas táctiles) los valida el usuario en prod a
360 px, convención ya establecida en el repo. Lo demás es automatizable con
Vitest/Testing Library (lógica pura, teclado, "Mover a…", autoguardado con
timers falsos).

## Decisiones del usuario que gobiernan esta spec (2026-12-06)

Reemplazan a las Open Questions del proposal donde difieran.

| Tema | Decisión |
|------|----------|
| Concurrencia | **Last-write-wins**. Sin cambio de backend ni versión en `walls` |
| Qué se autoguarda | **Todo el layout** de un muro ya creado: mover/reordenar/agregar/quitar grupos y canales, títulos de grupo, `showMetrics`. **Crear** el muro y **renombrarlo** siguen con botón |
| Mobile | El armador entero pasa a **mobile-first en este change**: catálogo en hoja inferior, columnas en carrusel horizontal con scroll-snap a 360 px, áreas táctiles ≥ 44 px, nada que dependa de hover; en móvil el camino principal es **"Mover a…"**, el arrastre es solo por asa; DnD por teclado para accesibilidad |
| Ids de grupo | **Efímeros del cliente**, no se persisten; el JSON guardado no cambia de formato |
| Indicador de guardado | **Texto inline** junto al nombre del muro con `aria-live="polite"`: "Guardando…" / "Guardado" / "No se guardó" + botón "Reintentar" |
| Errores de guardado | **Simples**: 401 → aviso de sesión; 404 → "Este muro ya no existe"; cualquier otro (red, 5xx, 422…) → "No se guardó" + "Reintentar". Nunca se revierte lo local. Sin "Guardar como nuevo" ni "Volver a lo último guardado" |
| UI del armador | **Espaciosa y con DnD evidente**: filas ≥ 44 px con aire entre canales, grupos y columnas; asa siempre visible como affordance principal; pista de primer uso descartable; feedback claro durante el arrastre; "Suelte acá" en vacíos; "Mover a…" visible en la fila; Subir/Bajar/Quitar como secundarias en el menú "Más acciones" |

## ADDED Requirements

### Requirement: Operaciones puras para mover grupos y canales entre contenedores

El sistema MUST exponer en `dashboard/lib/wall-editor.ts` operaciones puras e
inmutables para mover un grupo a otra columna/posición y un canal a otro
grupo (de cualquier columna)/posición. Toda forma de mover (Subir/Bajar,
arrastre, teclado, "Mover a…") MUST pasar por estas operaciones. Una operación
que no cambia nada (origen igual a destino, índices fuera de rango) MUST
devolver el MISMO objeto `layout` (igualdad por referencia), igual que las
operaciones existentes. Ninguna operación de mover MUST agregar, duplicar ni
perder canales: el multiconjunto de SCNL del muro es idéntico antes y después.

#### Scenario: Mover un grupo a otra columna

- GIVEN un layout con la columna 0 = [ANDES, CENTRO] y la columna 2 = [PACÍFICO]
- WHEN se mueve el grupo 0 de la columna 0 a la columna 2, índice 1
- THEN la columna 0 queda [CENTRO]
- AND la columna 2 queda [PACÍFICO, ANDES], con ANDES conservando sus canales en el mismo orden
- AND el layout original no fue mutado

#### Scenario: Mover un grupo a una columna vacía

- GIVEN la columna 1 sin grupos
- WHEN se mueve un grupo de la columna 0 a la columna 1, índice 0
- THEN la columna 1 contiene solo ese grupo

#### Scenario: Mover un canal a un grupo de otra columna

- GIVEN el canal `C1.STA.00.HHZ` en el grupo ANDES (columna 0) y el grupo PACÍFICO (columna 2) con dos canales
- WHEN se mueve el canal a PACÍFICO, índice 1
- THEN ANDES ya no contiene el canal
- AND PACÍFICO lo contiene en la posición 1 con su `label` intacto
- AND la cantidad total de canales del muro no cambia

#### Scenario: Mover un canal a un grupo vacío

- GIVEN un grupo sin canales
- WHEN se mueve un canal a ese grupo, índice 0
- THEN el grupo contiene solo ese canal

#### Scenario: Reordenar dentro del mismo contenedor

- GIVEN un grupo con canales [A, B, C]
- WHEN se mueve A al índice 2 del mismo grupo
- THEN el grupo queda [B, C, A]

#### Scenario: No-op devuelve la misma referencia

- GIVEN un layout cualquiera
- WHEN se mueve un grupo o canal a su misma posición, o con un origen/destino inexistente
- THEN la operación devuelve exactamente el mismo objeto `layout` (`===`)
- AND no se dispara autoguardado por ese no-op

### Requirement: Resolución pura del drop

El sistema MUST traducir el resultado de un arrastre (elemento activo y
destino) a una operación de mover mediante una función pura testeable, sin
depender del DOM. Arrastrar un grupo sobre un canal o un canal sobre una
columna MUST resolverse a un destino válido o a no-op, nunca a un layout
inconsistente. Soltar fuera de cualquier destino MUST ser no-op.

#### Scenario: Grupo soltado sobre otro grupo de otra columna

- GIVEN el grupo activo ANDES (columna 0) y el destino es el grupo PACÍFICO (columna 2, índice 0)
- WHEN se resuelve el drop
- THEN resulta "mover grupo a columna 2, índice 0"

#### Scenario: Canal soltado sobre un grupo vacío

- GIVEN un canal activo y el destino es el contenedor de un grupo sin canales
- WHEN se resuelve el drop
- THEN resulta "mover canal a ese grupo, índice 0"

#### Scenario: Soltar fuera de destino

- GIVEN un arrastre activo
- WHEN se suelta sin destino
- THEN no hay operación y el layout no cambia

#### Scenario: Tipos incompatibles

- GIVEN un grupo activo soltado sobre un canal
- WHEN se resuelve el drop
- THEN el destino es el grupo que contiene ese canal (misma columna, su índice), o no-op; nunca se inserta un grupo dentro de un grupo

### Requirement: Identidad de grupos efímera del cliente

El armador MUST asignar a cada grupo un id único y estable durante la sesión de
edición del muro, generado en el cliente, que acompaña al grupo en cualquier
movimiento. Ese id MUST NOT enviarse al backend: el `layout` del `PUT` MUST
tener exactamente la forma actual (`columns[].groups[] {title, channels[]}` +
`showMetrics`). Dos grupos con el mismo título MUST poder moverse de forma
independiente. Los canales se identifican por su SCNL.

#### Scenario: Títulos duplicados

- GIVEN dos grupos titulados "ANDES" en columnas distintas
- WHEN se mueve el primero a otra columna
- THEN solo se mueve el primero; el segundo queda donde estaba

#### Scenario: El payload no lleva ids

- GIVEN un muro editado con grupos movidos
- WHEN se autoguarda
- THEN ningún grupo del `layout` enviado contiene una clave distinta de `title` y `channels`

### Requirement: Arrastre con mouse, táctil y teclado desde un asa dedicada

El armador MUST permitir arrastrar grupos entre columnas y canales entre grupos
de cualquier columna, incluidas columnas y grupos vacíos. El arrastre MUST
iniciarse SOLO desde un asa dedicada por grupo y por canal; el resto de la fila
MUST conservar el scroll y los clics normales. En táctil el arrastre MUST
requerir una pulsación sostenida sobre el asa, para no competir con el scroll.
Durante el arrastre MUST NOT montarse espectrogramas en vivo (la vista
arrastrada es texto). El arrastre MUST ser operable por teclado (tomar con
Espacio/Enter, mover con flechas, soltar con Espacio/Enter, cancelar con
Escape) y MUST anunciar inicio, posición y resultado en español a lectores de
pantalla.

#### Scenario: Mover un canal entre grupos por teclado

- GIVEN el foco en el asa de un canal del grupo ANDES
- WHEN el usuario presiona Espacio, navega con flechas hasta el grupo PACÍFICO y presiona Espacio
- THEN el canal queda en PACÍFICO
- AND un anuncio `aria-live` en español informa dónde quedó

#### Scenario: Cancelar con Escape

- GIVEN un arrastre por teclado en curso
- WHEN el usuario presiona Escape
- THEN el layout queda igual que antes de tomar el elemento
- AND no se dispara autoguardado

#### Scenario: Scroll táctil no arrastra [QA visual]

- GIVEN un teléfono a 360 px con una columna con scroll
- WHEN el usuario desliza el dedo sobre una fila fuera del asa
- THEN la columna scrollea y no se inicia ningún arrastre

#### Scenario: Arrastre con mouse entre columnas [QA visual]

- GIVEN escritorio con mouse
- WHEN el usuario arrastra un grupo por su asa a otra columna y suelta
- THEN el grupo queda en la columna destino y la preview refleja el cambio al soltar

### Requirement: Acción "Mover a…" sin arrastre

Cada grupo y cada canal MUST ofrecer una acción "Mover a…" que no requiere
arrastre, visible en la fila o el grupo sin abrir otro menú (MUST NOT estar
solo dentro de "Más acciones"). Para un grupo lista las columnas destino; para un canal lista los
grupos destino de todas las columnas (identificados por columna y título, para
desambiguar títulos repetidos). El destino actual MUST aparecer deshabilitado
(`aria-disabled`) y elegirlo es imposible. Elegir un destino mueve el elemento
al FINAL del contenedor destino. En móvil la acción MUST abrirse como hoja
inferior; en escritorio MAY ser un menú desplegable. Es el camino principal de
mover en móvil.

#### Scenario: Mover un grupo a otra columna con "Mover a…"

- GIVEN un muro con 3 columnas y el grupo ANDES en la columna 1
- WHEN el usuario abre "Mover a…" en ANDES y elige "Columna 3"
- THEN ANDES queda último en la columna 3
- AND "Columna 1" aparecía deshabilitada en la lista

#### Scenario: Mover un canal a un grupo de otra columna con "Mover a…"

- GIVEN un canal en ANDES (columna 1) y un grupo PACÍFICO en la columna 3
- WHEN el usuario abre "Mover a…" en el canal y elige "Columna 3 · PACÍFICO"
- THEN el canal queda último en PACÍFICO

#### Scenario: Hoja inferior en móvil [QA visual]

- GIVEN un viewport de 360 px
- WHEN el usuario toca "Mover a…"
- THEN se abre una hoja desde abajo con opciones de al menos 44 px de alto, cerrable con el gesto/botón de cerrar y con Escape

#### Scenario: Única columna o único grupo

- GIVEN un muro con una sola columna
- WHEN el usuario abre "Mover a…" en un grupo
- THEN la única opción aparece deshabilitada y no hay forma de emitir un movimiento

### Requirement: Armador espacioso y arrastre evidente

El armador MUST comunicar sin explicación previa que grupos y canales se
arrastran, y MUST tener aire suficiente para operarse con el dedo:

- Filas de canal de al menos 44 px de alto, con separación visible entre canales, entre grupos y entre columnas.
- Un asa con ícono `GripVertical` MUST estar siempre visible en cada grupo y cada canal (MUST NOT aparecer solo con hover), con cursor de agarre en dispositivos con puntero.
- En el primer uso MUST mostrarse una pista: "Arrastre los grupos y canales desde el asa para reordenarlos o moverlos de columna. También puede usar «Mover a…»." con un botón para descartarla. Descartada, MUST NOT volver a mostrarse en ese navegador (persistida en `localStorage`). Si `localStorage` no está disponible, la pista MUST mostrarse y la vista MUST NOT romperse.
- Un grupo sin canales y una columna sin grupos MUST mostrar una zona de soltado visible con el texto "Suelte acá", también sin arrastre en curso.
- Durante un arrastre: la vista arrastrada MUST verse elevada (sombra); el origen MUST verse atenuado; los destinos válidos para el tipo arrastrado MUST resaltarse (contorno punteado y fondo tenue) y el que está bajo el puntero/foco MUST distinguirse del resto; MUST mostrarse una línea de inserción en la posición donde caería el elemento. Un destino inválido (p. ej. una columna para un canal) MUST NOT resaltarse.
- Con `prefers-reduced-motion: reduce`, el sistema MUST NOT animar escala ni la transición de soltado; el resaltado de destinos y la línea de inserción MUST mantenerse.
- Todos los colores MUST salir de los tokens del tema (sin hex), y verse correctamente en tema claro y oscuro.

#### Scenario: Asa visible sin hover

- GIVEN el armador con un muro de varios grupos y canales
- WHEN se renderiza sin interacción
- THEN cada grupo y cada canal muestra un asa con nombre accesible ("Arrastrar …")

#### Scenario: Pista de primer uso

- GIVEN un navegador que nunca descartó la pista
- WHEN se abre el armador
- THEN se muestra la pista de arrastre
- AND al tocar "Entendido" desaparece y no vuelve a mostrarse al reabrir el armador

#### Scenario: localStorage no disponible

- GIVEN un navegador donde leer o escribir `localStorage` lanza error
- WHEN se abre el armador y se descarta la pista
- THEN la pista se mostró, se oculta en esa sesión y la vista no rompe

#### Scenario: Zona "Suelte acá" en vacíos

- GIVEN un grupo sin canales y una columna sin grupos
- WHEN se renderiza el armador
- THEN ambos muestran "Suelte acá"

#### Scenario: Feedback durante el arrastre [QA visual]

- GIVEN un canal tomado por su asa
- WHEN el usuario lo lleva sobre otro grupo
- THEN la vista arrastrada se ve elevada, el origen atenuado, los cuerpos de grupo resaltados, las columnas sin resaltar, y una línea marca dónde caerá

#### Scenario: Movimiento reducido [QA visual]

- GIVEN el sistema operativo con "reducir movimiento" activo
- WHEN el usuario arrastra y suelta
- THEN no hay animación de escala ni de soltado, pero sí resaltado de destinos y línea de inserción

### Requirement: Armador mobile-first

El armador (`WallBuilder` dentro de `WallManager`) MUST ser usable a 360 px de
ancho sin scroll horizontal de la página. A ese ancho el catálogo de canales
MUST abrirse en una hoja inferior (no al lado de las columnas), y las columnas
MUST presentarse como un carrusel horizontal con scroll-snap, una columna por
vista. Todo control interactivo del armador (asas, "Mover a…", "Más acciones"
y sus opciones Subir/Bajar/Quitar, agregar, abrir catálogo, descartar la pista)
MUST tener un área táctil de al menos 44×44 px.
Ninguna acción MUST depender de hover para ser descubierta o ejecutada. En
escritorio el armador MAY mostrar catálogo y columnas lado a lado.

#### Scenario: Catálogo en hoja inferior a 360 px [QA visual]

- GIVEN un viewport de 360 px
- WHEN el usuario toca "Agregar canales"
- THEN el catálogo se abre en una hoja desde abajo
- AND agregar un canal lo incorpora al grupo elegido y la hoja puede cerrarse

#### Scenario: Columnas en carrusel [QA visual]

- GIVEN un muro de 4 columnas en un viewport de 360 px
- WHEN el usuario desliza horizontalmente sobre las columnas
- THEN cada columna encaja (snap) ocupando el ancho visible
- AND la página no tiene scroll horizontal fuera del carrusel

#### Scenario: Áreas táctiles

- GIVEN el armador renderizado
- WHEN se inspeccionan asas, "Mover a…", "Más acciones" y agregar
- THEN cada uno declara un tamaño mínimo de 44×44 px (verificable por clase/estilo en unit; el tamaño efectivo en QA visual)

#### Scenario: Sin affordances de hover

- GIVEN un dispositivo sin hover
- WHEN el usuario mira un grupo o canal
- THEN el asa y "Mover a…" están visibles sin necesidad de pasar el puntero

### Requirement: Autoguardado del layout de muros existentes

Para un muro ya creado (con id), todo cambio del layout MUST guardarse solo, sin
apretar ningún botón, mediante `PUT /walls/{id}`. El guardado MUST esperar un
debounce de ~800 ms desde el ÚLTIMO cambio (cada cambio reinicia la espera).
MUST haber como máximo UN `PUT` en vuelo por muro; los cambios ocurridos
mientras uno vuela MUST coalescer en un único `PUT` posterior con el estado más
reciente. El `name` enviado MUST ser el último nombre guardado del muro, no el
borrador del campo de nombre (renombrar sigue siendo explícito). Crear un muro
nuevo y renombrar MUST seguir requiriendo el botón. El muro "Global" (virtual)
MUST NOT autoguardarse.

#### Scenario: Debounce

- GIVEN un muro existente abierto en el armador
- WHEN el usuario hace tres cambios separados por 300 ms
- THEN no se emite ningún `PUT` antes de ~800 ms desde el tercer cambio
- AND luego se emite exactamente un `PUT` con el layout resultante de los tres

#### Scenario: Un solo PUT en vuelo con coalescencia

- GIVEN un `PUT` en vuelo que todavía no respondió
- WHEN el usuario hace dos cambios más y vence el debounce
- THEN no se emite un segundo `PUT` concurrente
- AND al responder el primero se emite exactamente un `PUT` más con el estado que incluye ambos cambios

#### Scenario: El nombre en borrador no se autoguarda

- GIVEN un muro guardado como "Andes" y el usuario escribió "Andes 2" en el campo de nombre sin apretar Guardar
- WHEN un cambio de layout dispara el autoguardado
- THEN el `PUT` lleva `name: "Andes"`

#### Scenario: Muro nuevo no se autoguarda

- GIVEN el armador en modo "muro nuevo" (sin id)
- WHEN el usuario mueve grupos y canales
- THEN no se emite ningún `PUT` ni `POST` hasta que apriete el botón de crear

#### Scenario: Persistencia real

- GIVEN un muro existente
- WHEN el usuario mueve un canal y espera el indicador "Guardado"
- THEN al recargar la página el canal aparece en su nueva posición

### Requirement: La revalidación del servidor no pisa la edición local

El editor MUST cargar el layout desde el servidor SOLO al cambiar de muro
seleccionado (o en la carga inicial). Revalidaciones posteriores de la lista de
muros (foco, reconexión, respuesta de un `PUT`) MUST NOT reemplazar el layout
que el usuario está editando. Tras cada `PUT` exitoso el cache de la lista MUST
quedar actualizado con la respuesta del servidor sin re-sembrar el editor.

#### Scenario: Cambio durante un PUT en vuelo

- GIVEN un `PUT` en vuelo con el layout L1
- WHEN el usuario hace un cambio que produce L2 y luego el `PUT` responde con L1 y la lista se revalida
- THEN el editor sigue mostrando L2
- AND L2 se guarda en el `PUT` siguiente

#### Scenario: Revalidación por foco

- GIVEN cambios locales pendientes de guardar
- WHEN la lista de muros se revalida (p. ej. al volver el foco a la pestaña) con el layout viejo del servidor
- THEN el editor conserva los cambios locales

#### Scenario: Cambiar de muro sí carga del servidor

- GIVEN el muro A abierto sin cambios pendientes
- WHEN el usuario selecciona el muro B
- THEN el editor muestra el layout de B tal como lo devuelve el servidor

#### Scenario: Cambiar de muro con guardado pendiente

- GIVEN un cambio en el muro A con debounce sin vencer
- WHEN el usuario selecciona el muro B
- THEN se emite el `PUT` pendiente de A con el layout de A (nunca con el de B)
- AND luego el editor carga B

### Requirement: Flush del guardado pendiente al salir

Si hay un cambio pendiente (debounce sin vencer) cuando el armador se desmonta
(p. ej. cambio a la pestaña Tarjetas o navegación interna) o cuando la página
dispara `pagehide`, el sistema MUST enviar ese guardado de inmediato, de forma
que sobreviva a la descarga de la página. Si no hay nada pendiente MUST NOT
emitir ninguna petición.

#### Scenario: Desmontaje con debounce pendiente

- GIVEN un cambio hecho hace 200 ms en un muro existente
- WHEN el usuario pasa a la pestaña Tarjetas
- THEN se emite inmediatamente un `PUT` con ese cambio

#### Scenario: pagehide con debounce pendiente

- GIVEN un cambio pendiente
- WHEN la página dispara `pagehide`
- THEN se envía el `PUT` con el último layout, de una forma que el navegador completa aunque la página se descargue

#### Scenario: Sin cambios pendientes

- GIVEN el último cambio ya guardado
- WHEN el armador se desmonta o se dispara `pagehide`
- THEN no se emite ninguna petición

### Requirement: Fallo de guardado conserva el estado local y ofrece reintentar

Un autoguardado fallido MUST NOT revertir el layout local en ningún caso, y
el sistema MUST NOT ofrecer acciones de rollback ni de recreación. Según la
causa:

- **401**: aviso de sesión vencida (mismo mensaje `needSession` existente); se conserva lo local.
- **404** (muro borrado, p. ej. en otra pestaña): "Este muro ya no existe"; se conserva lo local en pantalla.
- **Cualquier otro error** (red, 5xx, 422, etc.): "No se guardó" + botón "Reintentar"; el próximo cambio también reintenta.

#### Scenario: Backend caído

- GIVEN el backend respondiendo error de red
- WHEN vence el debounce de un cambio
- THEN el cambio sigue en pantalla
- AND el indicador muestra "No se guardó" con un botón "Reintentar"

#### Scenario: Reintentar exitoso

- GIVEN el estado "No se guardó"
- WHEN el backend vuelve y el usuario aprieta "Reintentar"
- THEN se emite un `PUT` con el layout local actual y el indicador pasa a "Guardado"

#### Scenario: Muro borrado en otra pestaña

- GIVEN el `PUT` responde 404
- WHEN termina el guardado
- THEN el layout local se conserva en pantalla
- AND el indicador muestra "Este muro ya no existe"
- AND no se emite ningún `POST` ni se ofrece recrearlo

#### Scenario: Layout inválido se trata como error genérico

- GIVEN el `PUT` responde 422
- WHEN termina el guardado
- THEN el layout local se conserva
- AND el indicador muestra "No se guardó" con "Reintentar"

#### Scenario: Sesión vencida

- GIVEN el `PUT` responde 401
- WHEN termina el guardado
- THEN el layout local se conserva y se muestra el aviso de sesión

### Requirement: Indicador de estado de guardado accesible

Junto al nombre del muro MUST mostrarse un texto de estado dentro de una región
`aria-live="polite"` con los estados: "Guardando…" (hay `PUT` en vuelo o
debounce pendiente), "Guardado" (lo último local coincide con lo último
confirmado por el servidor), "No se guardó" con el botón "Reintentar", el aviso
de sesión y "Este muro ya no existe". El
estado MUST NOT mostrar "Guardado" mientras exista un cambio local sin
confirmar. Los textos MUST existir en `es` y `en` con paridad de claves.

#### Scenario: Secuencia normal

- GIVEN un muro existente sin cambios
- WHEN el usuario mueve un canal
- THEN el indicador pasa a "Guardando…" y, al confirmar el servidor, a "Guardado"

#### Scenario: Cambio después de un guardado exitoso

- GIVEN el indicador en "Guardado"
- WHEN el usuario hace otro cambio
- THEN el indicador deja de decir "Guardado" hasta que ese cambio se confirme

#### Scenario: Paridad i18n

- GIVEN los archivos `messages/es.json` y `messages/en.json`
- WHEN corre el test de paridad de claves
- THEN las claves nuevas del armador (asa, "Mover a…", estados de guardado, anuncios de arrastre, catálogo en hoja, pista de primer uso, "Suelte acá") existen en ambos

### Requirement: Concurrencia last-write-wins

Con el mismo muro abierto en dos pestañas, el último `PUT` que llega al
servidor MUST prevalecer, sin detección de conflicto. El sistema MUST NOT
fusionar layouts ni mostrar error por esa causa. (Comportamiento aceptado: los
muros son de un solo dueño.)

#### Scenario: Dos pestañas

- GIVEN el muro A abierto en las pestañas 1 y 2
- WHEN la pestaña 1 guarda L1 y luego la pestaña 2 guarda L2
- THEN el servidor queda con L2 y ninguna pestaña muestra error
