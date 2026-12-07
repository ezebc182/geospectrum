# Delta for Dashboard UI — Toda la app mobile-first y con UX nativa en 360 px

Delta sobre `openspec/specs/dashboard-ui/spec.md`. Ese documento especifica la
página `/` (paleta, mapa, contador, sincronización tabla → mapa) y el detalle de
estación (wave view, progresividad, picking). **No especifica nada del shell,
del kit PWA ni de las primitivas de `components/ui`**, así que casi todo lo de
acá es **ADDED**. Hay tres requirements existentes que este change **MODIFICA**
(ver la sección MODIFIED al final): la sincronización tabla → mapa (la fila deja
de ser un `div` con `onClick` y pasa a activarse también por teclado), la
paleta industrial (el `Tooltip` deja de ser un lugar válido para información
esencial) y el selector de idioma en el header (por debajo de 640 px sale del
header y se alcanza desde el sidebar y Settings; el requirement base vive en el
change `i18n-dashboard`, todavía sin archivar).

El dominio `product-branding` ya fija `GeoSpectrum` como nombre de display; el
requirement de metadata de acá lo consume y no lo cambia, así que no hay delta
para ese dominio. No hay cambios de backend, de contrato de API ni de esquema.

## Cómo se verifica cada escenario

Cada escenario lleva una etiqueta con su método. jsdom no hace layout ni evalúa
media queries (memoria "jsdom no hace layout"), así que **ningún unit test
puede afirmar un ancho, un alto ni lo que entra en pantalla**: solo clases
declaradas, atributos, lógica y contenido de archivos.

| Etiqueta | Qué significa |
|---|---|
| **[unit]** | Vitest + Testing Library (o un test que lee archivos del repo). Afirma clases declaradas, atributos, lógica pura o contenido de `public/`. Todo test nuevo se verifica por mutación. |
| **[e2e-prod]** | Playwright contra **producción**, después del merge, con el **perfil móvil**: viewport 360×780, `isMobile: true`, `hasTouch: true` (puntero grueso, sin hover). Incluye `fetch`/`curl` de assets y del CSS servido. |
| **[e2e-prod · fino]** | Playwright contra prod con el **perfil escritorio**: 1280×800, `isMobile: false`, `hasTouch: false` (puntero fino, con hover). Sirve para probar que la densidad de escritorio no cambió. |

Condiciones fijas del perfil móvil:
- **Área activa = la de nombre más largo** disponible para la cuenta al medir
  (hoy, "Papúa Nueva Guinea y alrededores" o la que resulte más larga). El ancho
  del shell depende de ese dato: medir con "Área por defecto" da un verde falso.
- **Rutas autenticadas**: requieren la cuenta QA del backlog. Hasta que exista,
  F1 se mide en `/globe` (pública, renderiza el shell) inyectando las clases
  reales de `AreaSelector` y `UserMenu`, como en la exploración.
- **"Target"** = todo elemento interactivo visible (`a[href]`, `button`,
  `input`, `select`, `textarea`, `[role=button]`, `[role=tab]`,
  `[role=menuitem]`, `summary`) cuyo `getBoundingClientRect()` es mayor que 0.
  **Excepciones documentadas**: el widget de UserWay (terceros, 32×32) y los
  íconos dentro de canvas o mapas que tengan el área de toque ampliada.

**Base de comparación para "sin regresión de densidad"**: las alturas medidas
con el perfil escritorio en prod **antes** del merge de F1/F2 (header, botones
`default`/`sm`/`icon*` en una pantalla de muestra), guardadas como referencia
del PR. Se toman en la fase F0 (línea de base), con el mismo script de
auditoría que después re-mide cada fase.

---

## ADDED Requirements

### F1 — Shell y kit PWA

### Requirement: El header del shell nunca ensancha el documento

El `<header>` de `app/(app)/layout.tsx` MUST caber en el ancho del viewport
cualquiera sea el nombre del área activa. Los dos grupos del header, el
contenedor de `AreaHeader` y el trigger de `AreaSelector` MUST poder encogerse
por debajo de su min-content (`min-w-0`), para que el nombre del área se
recorte con elipsis en vez de empujar el layout.

El nombre completo del área MUST seguir disponible para tecnologías de
asistencia aunque el texto visible esté recortado.

#### Scenario: El documento mide 360 con el área de nombre más largo

- GIVEN el perfil móvil y el área activa de nombre más largo
- WHEN se carga cualquier ruta autenticada que renderice el shell (o `/globe` con las clases inyectadas, mientras no haya cuenta QA)
- THEN `document.documentElement.scrollWidth === 360`
- AND `window.innerWidth === 360`
- AND el `getBoundingClientRect().right` del header es ≤ 360

**[e2e-prod]**

#### Scenario: El nombre del área se recorta en vez de desbordar

- GIVEN el perfil móvil y el área activa de nombre más largo
- WHEN se inspecciona el `<span>` del nombre dentro del trigger de `AreaSelector`
- THEN su `scrollWidth` es mayor que su `clientWidth` (está recortado)
- AND el nombre accesible del trigger contiene el nombre completo del área

**[e2e-prod]**

#### Scenario: Las clases que permiten encoger están declaradas

- GIVEN el render del layout de `(app)`, de `AreaHeader` y de `AreaSelector` con un área cuyo nombre tiene más de 30 caracteres
- WHEN se inspeccionan los dos grupos hijos del `<header>`, el contenedor raíz de `AreaHeader` y el trigger de `AreaSelector`
- THEN los cuatro declaran `min-w-0`
- AND el `<span>` del nombre declara `truncate`

**[unit]**

#### Scenario: El header ocupa una sola línea en mobile

- GIVEN el perfil móvil y el área activa de nombre más largo
- WHEN se mide el `<header>`
- THEN su alto es ≤ 56 px más `env(safe-area-inset-top)` (con inset 0 en el emulador, ≤ 56 px)
- AND ningún hijo directo del header ocupa más de una línea de texto

**[e2e-prod]**

#### Scenario: Sin regresión de densidad en escritorio

- GIVEN el perfil escritorio
- WHEN se mide el alto del `<header>` en una ruta autenticada
- THEN es igual al alto de referencia medido antes del change (±1 px)

**[e2e-prod · fino]**

### Requirement: Rótulo "Estación de monitoreo" oculto solo en mobile

El rótulo "Estación de monitoreo" de `AreaHeader` MUST ocultarse por debajo de
640 px (`sm`) y MUST seguir visible desde 640 px. Ocultarlo MUST NOT quitarle
al selector de área su nombre accesible.

#### Scenario: El rótulo declara el ocultamiento responsive

- GIVEN el render de `AreaHeader`
- WHEN se busca el elemento con el texto del rótulo
- THEN declara `hidden` y `sm:inline` (o `sm:block`)

**[unit]**

#### Scenario: Oculto a 360, visible a 640

- GIVEN una ruta autenticada
- WHEN se mide con viewport 360×780 y después con 640×780
- THEN a 360 el rótulo no es visible (`display: none`)
- AND a 640 el rótulo es visible y el header sigue en una sola línea

**[e2e-prod]**

### Requirement: Targets del header de 44 px con puntero grueso

`SidebarTrigger` y cada control interactivo visible del header (`AreaSelector`,
`StationQuickSearch`, `NotificationBell`, `UserMenu` y, desde 640 px,
`LocaleSwitcher`) MUST
medir al menos 44×44 px con puntero grueso y MUST conservar su tamaño actual
con puntero fino. La decisión MUST tomarse por media query de puntero
(`pointer: coarse` / `pointer: fine`), no por ancho de pantalla ni por
JavaScript.

#### Scenario: Todos los targets del header miden ≥ 44 px en táctil

- GIVEN el perfil móvil y el área de nombre más largo
- WHEN se miden los targets visibles dentro del `<header>`
- THEN cada uno mide ≥ 44 px de alto y ≥ 44 px de ancho
- AND `document.documentElement.scrollWidth` sigue siendo 360

**[e2e-prod]**

#### Scenario: Con mouse el header conserva la densidad

- GIVEN el perfil escritorio
- WHEN se mide `SidebarTrigger`
- THEN mide lo mismo que la referencia previa (28×28 px)

**[e2e-prod · fino]**

### Requirement: Viewport con `viewport-fit=cover`, color de tema y safe-area

El layout raíz (`app/layout.tsx`) MUST exportar `viewport` con
`width: 'device-width'`, `initialScale: 1`, `viewportFit: 'cover'` y
`themeColor: '#0A2540'`. MUST NOT declarar `maximumScale`, `userScalable: false`
ni nada que impida el zoom del usuario (WCAG 1.4.4).

Con `viewport-fit=cover`, el contenido MUST respetar
`env(safe-area-inset-left)` y `env(safe-area-inset-right)` (una regla sobre
`body` en `app/globals.css`), de modo que ningún control quede bajo el notch o
las esquinas redondeadas en horizontal. El inset superior no hace falta porque
`appleWebApp.statusBarStyle` es `'default'` (iOS no dibuja contenido bajo la
barra de estado); el inferior lo resuelve `pb-safe` en cada hoja.

#### Scenario: El export de viewport es el esperado

- GIVEN el módulo `app/layout.tsx`
- WHEN se importa su export `viewport`
- THEN contiene `width: 'device-width'`, `initialScale: 1`, `viewportFit: 'cover'` y `themeColor: '#0A2540'`
- AND no contiene `maximumScale` ni `userScalable`

**[unit]**

#### Scenario: El HTML servido lleva el meta viewport y theme-color

- GIVEN el perfil móvil
- WHEN se carga `/globe`
- THEN existe `meta[name=viewport]` cuyo `content` incluye `viewport-fit=cover` y `width=device-width`
- AND su `content` no incluye `user-scalable=no` ni `maximum-scale`
- AND existe `meta[name=theme-color]` con `content="#0A2540"`

**[e2e-prod]**

#### Scenario: El body declara los insets laterales de safe-area

- GIVEN `app/globals.css`
- WHEN se lee su contenido
- THEN la regla de `body` declara `padding-left: env(safe-area-inset-left)` y `padding-right: env(safe-area-inset-right)`
- AND `generateMetadata` devuelve `appleWebApp.statusBarStyle` igual a `'default'`

**[unit]**

### Requirement: Banner "Colaborar" compacto en mobile

`SupportBanner` MUST ocupar una sola línea a 360 px, con su CTA y su botón de
descarte de ≥ 44 px con puntero grueso. El descarte, que ya existe y ya se
persiste en `localStorage` con la clave `geospectrum:support-banner-dismissed`,
MUST mantenerse con **la misma clave**: quien ya lo cerró no lo vuelve a ver
por este change.

MUST conservarse el comportamiento actual de hidratación: el banner arranca
oculto y solo se muestra después de leer `localStorage`, para no parpadear a
quien ya lo descartó; si `localStorage` no se puede leer, no se muestra.

#### Scenario: Una línea a 360 px

- GIVEN el perfil móvil, una sesión sin el banner descartado y al menos una plataforma de colaboración configurada
- WHEN se carga una ruta autenticada
- THEN el banner es visible y su texto ocupa una sola línea (alto del párrafo ≤ 1 `line-height`)
- AND el CTA y el botón de descarte miden ≥ 44×44 px
- AND `document.documentElement.scrollWidth === 360`

**[e2e-prod]**

#### Scenario: El descarte persiste con la clave existente

- GIVEN `localStorage` vacío
- WHEN se renderiza el banner y se activa el botón de descarte
- THEN el banner deja de estar en el DOM
- AND `localStorage.getItem('geospectrum:support-banner-dismissed')` no es `null`
- AND un nuevo montaje del componente no lo renderiza

**[unit]**

#### Scenario: El botón de descarte tiene nombre accesible

- GIVEN el banner visible
- WHEN se busca el botón de descarte por rol
- THEN `getByRole('button', { name: <texto de supportBanner.dismiss> })` lo encuentra

**[unit]**

#### Scenario: Sin storage no se muestra y no rompe

- GIVEN un `localStorage` cuyo `getItem` tira una excepción
- WHEN se monta el banner
- THEN no se renderiza y no se propaga ninguna excepción

**[unit]**

### Requirement: Manifest web por idioma

La app MUST servir dos manifests estáticos, `/manifest.es.webmanifest` y
`/manifest.en.webmanifest`, y el layout raíz MUST enlazar con
`<link rel="manifest">` el del locale efectivo de la request. El locale se
resuelve con la misma cascada de `i18n/request.ts`: cookie `NEXT_LOCALE` (si
vale `es` o `en`), después `Accept-Language`, y si no, `es`.

Cada manifest MUST declarar: `name` y `short_name` `GeoSpectrum`; `description`
en su idioma; `lang` (`es` o `en`); `start_url: "/"`; `scope: "/"`;
`display: "standalone"`; `theme_color: "#0A2540"`; `background_color: "#0A2540"`
(el fondo oscuro de marca, para que la splash de Android no salga blanca).

Los íconos del manifest MUST separar propósitos: `purpose: "any"` para todos los
del kit y, además, dos entradas `purpose: "maskable"` que reutilizan los mismos
`icon-192.png` e `icon-512.png` (no hay archivos maskable dedicados: el globo del
kit ya entra en la zona segura, medido en ~67% del lienzo). MUST NOT existir una entrada
con `purpose: "any maskable"`. Todo `src` de ícono MUST apuntar a un archivo que
exista en `dashboard/public/`, con `sizes` igual a sus dimensiones reales.

#### Scenario: Cookie `en` elige el manifest en inglés

- GIVEN una request con la cookie `NEXT_LOCALE=en`
- WHEN se resuelve la metadata del layout raíz
- THEN el `manifest` es `/manifest.en.webmanifest`

**[unit]**

#### Scenario: Sin cookie, Accept-Language decide

- GIVEN una request sin cookie y con `Accept-Language: en-US,en;q=0.9`
- WHEN se resuelve la metadata del layout raíz
- THEN el `manifest` es `/manifest.en.webmanifest`

**[unit]**

#### Scenario: Idioma no soportado cae en español

- GIVEN una request sin cookie y con `Accept-Language: fr-FR`
- WHEN se resuelve la metadata del layout raíz
- THEN el `manifest` es `/manifest.es.webmanifest`

**[unit]**

#### Scenario: El HTML de prod enlaza el manifest del locale

- GIVEN el perfil móvil con la cookie `NEXT_LOCALE=es`, y después con `NEXT_LOCALE=en`
- WHEN se carga `/landing`
- THEN `link[rel=manifest]` apunta a `/manifest.es.webmanifest` en el primer caso y a `/manifest.en.webmanifest` en el segundo

**[e2e-prod]**

#### Scenario: Contenido de los dos manifests

- GIVEN `public/manifest.es.webmanifest` y `public/manifest.en.webmanifest`
- WHEN se parsean como JSON
- THEN ambos tienen `name` y `short_name` iguales a `GeoSpectrum`, `start_url` `/`, `display` `standalone`, `theme_color` `#0A2540` y `background_color` `#0A2540`
- AND el de `es` tiene `lang: "es"` y una `description` en español; el de `en`, `lang: "en"` y una `description` en inglés, distinta de la española
- AND cada `src` de `icons` existe en `public/` y sus dimensiones coinciden con `sizes`
- AND hay íconos `any` de 192 y 512 y `maskable` de 192 y 512, y los `maskable` apuntan a `/icons/icon-192.png` y `/icons/icon-512.png`
- AND ninguna entrada tiene `purpose` con más de un valor

**[unit]**

### Requirement: Íconos maskable con zona segura

Los íconos que el manifest declara `maskable` (`icon-192.png` e `icon-512.png`
del kit, reutilizados) MUST tener fondo opaco a sangre completa y todo el
contenido del logo dentro del círculo central de diámetro 80% del lienzo (zona
segura de la especificación de íconos maskable), para que la máscara de Android
no recorte el globo.

#### Scenario: Fuera del círculo del 80% solo hay fondo

- GIVEN `public/icons/icon-512.png`
- WHEN se leen sus píxeles (con `sharp`, ya presente como dependencia de Next)
- THEN todo píxel a una distancia del centro mayor que 0,40 × 512 tiene el color de fondo (el del píxel `0,0`), con tolerancia ≤ 8 por canal
- AND ningún píxel del lienzo es transparente (alpha 255)
- AND lo mismo vale para `public/icons/icon-192.png` con su tamaño

**[unit]**

### Requirement: Los assets PWA se sirven sin sesión

El `matcher` de `dashboard/middleware.ts` MUST exceptuar los assets del kit:
`/manifest.es.webmanifest`, `/manifest.en.webmanifest`, el directorio `/icons/`,
el directorio `/favicons/`, el directorio `/lockups/` y `/favicon.ico`. El
`apple-touch-icon` vive en `/icons/apple-touch-icon.png`, cubierto por la
excepción de `/icons/`. Sin sesión, esos paths MUST responder con el archivo y no con
un redirect a `/login`.

La excepción MUST estar anclada al archivo exacto o al directorio con su barra
final: un path que solo **empiece** con esas letras (por ejemplo `/iconsx` o
`/manifest-admin`) MUST seguir pasando por el middleware. Ninguna ruta de página
autenticada MUST quedar fuera del middleware por este cambio.

#### Scenario: El manifest responde JSON y no el HTML de login

- GIVEN ninguna cookie de sesión
- WHEN se hace `GET /manifest.es.webmanifest` y `GET /manifest.en.webmanifest` en prod sin seguir redirects
- THEN ambos responden 200 con `Content-Type` que empieza con `application/manifest+json`
- AND el body parsea como JSON con `name` `GeoSpectrum`
- AND el body es idéntico byte a byte al archivo del repo (no alcanza con el status: lección de CARTO)

**[e2e-prod]**

#### Scenario: Íconos y favicons responden la imagen real

- GIVEN ninguna cookie de sesión
- WHEN se hace `GET` de `/favicon.ico`, `/icons/apple-touch-icon.png`, `/icons/icon-192.png`, `/icons/icon-512.png`, un archivo de `/favicons/` y `/lockups/logo-horizontal.png`
- THEN cada uno responde 200 con `Content-Type` `image/*` sin redirect
- AND el hash SHA-256 del body coincide con el del archivo en `dashboard/public/`

**[e2e-prod]**

#### Scenario: El matcher exceptúa los assets y nada más

- GIVEN la expresión del `matcher` exportada por `middleware.ts`
- WHEN se evalúa contra una lista de paths
- THEN NO matchea `/manifest.es.webmanifest`, `/manifest.en.webmanifest`, `/icons/icon-192.png`, `/favicons/favicon-32.png`, `/lockups/logo-horizontal.png`, `/icons/apple-touch-icon.png` ni `/favicon.ico`
- AND SÍ matchea `/`, `/analytics`, `/settings`, `/admin/access`, `/iconsx`, `/manifest-admin` y `/icons` (sin barra ni archivo)

**[unit]**

#### Scenario: Las páginas protegidas siguen protegidas

- GIVEN ninguna cookie de sesión
- WHEN se hace `GET /analytics` en prod sin seguir redirects
- THEN la respuesta es un redirect a `/login`, igual que antes del change

**[e2e-prod]**

### Requirement: Metadata de la app con marca, idioma e íconos

`generateMetadata` del layout raíz MUST devolver `title` y `description`
traducidos al locale efectivo, con el nombre `GeoSpectrum` (regla de
`product-branding`). MUST NOT quedar el título `GeoSpectrum Dashboard` ni la
descripción en inglés para el locale `es`. MUST declarar `icons` (favicons 16,
32 y 48, `favicon.ico` y `apple-touch-icon`), el `manifest` del locale y
`appleWebApp` con `capable: true` y `title: 'GeoSpectrum'`. Los textos nuevos
MUST salir de `messages/es.json` y `messages/en.json`.

#### Scenario: Metadata en español

- GIVEN el locale efectivo `es`
- WHEN se resuelve `generateMetadata`
- THEN `title` contiene `GeoSpectrum` y no contiene `Dashboard`
- AND `description` es la clave traducida en español
- AND `appleWebApp.title` es `GeoSpectrum` y `appleWebApp.capable` es `true`
- AND `icons` incluye un `apple` que apunta a `/icons/apple-touch-icon.png`

**[unit]**

#### Scenario: El `<head>` servido trae íconos y título

- GIVEN el perfil móvil sin sesión
- WHEN se carga `/landing`
- THEN existen `link[rel=icon]` hacia los favicons y `link[rel=apple-touch-icon]`
- AND el `<title>` contiene `GeoSpectrum`

**[e2e-prod]**

---

### F2 — Primitivas mobile

### Requirement: Primitivas `components/ui` solo con sintaxis de Tailwind 3.4

Las primitivas `button`, `input`, `dialog`, `alert-dialog`, `sheet` y
`dropdown-menu` MUST usar solo sintaxis que Tailwind 3.4 compila. MUST NOT
contener clases de sintaxis v4 que en 3.4 no generan CSS: `ring-3`,
`data-open:`, `data-closed:`, `in-data-`, `has-data-`, `not-aria-`,
`supports-backdrop-filter:`, `backdrop-blur-xs`, ni otra clase que no produzca
una regla en el CSS compilado. Una clase que no se pueda expresar en 3.4 MUST
reescribirse (`ring-[3px]`, `data-[state=open]:`, `group-data-[…]`,
`[&:has(…)]`, etc.) o eliminarse: **no puede quedar inerte**.

La verificación MUST hacerse contra CSS compilado, no leyendo el código: antes
del merge, con una compilación de Tailwind a un archivo temporal (nunca
`next build`, que rompe el server de dev); después del merge, contra el CSS
servido por prod.

Como consecuencia, `Button` e `Input` MUST mostrar un anillo de foco visible al
recibir foco por teclado (WCAG 2.4.7). Las hojas inferiores (`Sheet
side="bottom"` y `Dialog`/`AlertDialog` en `max-md:`) MUST animar su entrada y
salida, y los overlays MUST hacer un fundido; el resto (diálogo centrado en
escritorio, tooltip, menús, slides laterales) MAY quedar sin animación, como
hoy. Las animaciones salen de keyframes propios en `tailwind.config.ts`, sin
dependencia nueva, y con `prefers-reduced-motion: reduce` MUST desactivarse
(`motion-reduce:animate-none`).

#### Scenario: No quedan tokens v4 en las primitivas

- GIVEN los seis archivos de `components/ui` listados
- WHEN se buscan con una expresión regular los tokens `ring-3\b`, `data-open:`, `data-closed:`, `in-data-`, `has-data-`, `not-aria-`, `supports-backdrop-filter:` y `backdrop-blur-xs`
- THEN no hay ninguna coincidencia

**[unit]**

#### Scenario: El CSS de prod contiene las clases críticas

- GIVEN el CSS servido por prod después del merge de F2
- WHEN se buscan los selectores escapados de `focus-visible:ring-[3px]`, la variante `pointer-coarse:` usada por `Button` (`pointer-coarse:min-h-11`, `pointer-coarse:size-11`), las `max-md:` de `DialogContent` y `data-[state=open]:` de `Sheet`
- THEN cada uno tiene al menos una regla

**[e2e-prod]**

#### Scenario: Foco por teclado visible en un Button

- GIVEN el perfil escritorio en `/landing` (o una pantalla con un `Button` alcanzable)
- WHEN se lleva el foco a un `Button` con `Tab`
- THEN su `box-shadow` calculado no es `none` (o su `outline-width` es > 0)
- AND al quitar el foco vuelve al valor anterior

**[e2e-prod · fino]**

### Requirement: Button táctil por tipo de puntero

Cada tamaño de `buttonVariants` MUST medir al menos 44 px de alto con puntero
grueso, y los tamaños `icon*` al menos 44×44 px. Con puntero fino, cada tamaño
MUST conservar exactamente su alto actual (`xs` 24, `sm` 28, `default` 32,
`lg` 36; `icon-xs` 24, `icon-sm` 28, `icon` 32, `icon-lg` 36). La decisión MUST
tomarse con media queries de puntero, sin JavaScript, en la primitiva: ningún
call site MUST tener que cambiar para recibir el comportamiento.

#### Scenario: Cada tamaño declara mínimo táctil y reversión fina

- GIVEN `buttonVariants` evaluado para cada `size`
- WHEN se inspecciona la cadena de clases resultante
- THEN los tamaños de texto incluyen `pointer-coarse:min-h-11` y los `icon*` incluyen `pointer-coarse:size-11` (aditivo: con puntero fino no se agrega nada, y si la variante fallara el resultado sería la densidad actual)
- AND la clase de alto base (`h-6`/`h-7`/`h-8`/`h-9`, `size-*`) sigue presente

**[unit]**

#### Scenario: En táctil ningún Button mide menos de 44

- GIVEN el perfil móvil
- WHEN se miden todos los elementos con `data-slot="button"` visibles en `/landing` y, con cuenta QA, en `/`
- THEN cada uno mide ≥ 44 px de alto y los de ícono ≥ 44×44
- AND `document.documentElement.scrollWidth === 360`

**[e2e-prod]**

#### Scenario: Con mouse la densidad no cambia

- GIVEN el perfil escritorio
- WHEN se miden botones `default`, `sm` e `icon-sm` en la pantalla de referencia
- THEN miden 32, 28 y 28×28 px respectivamente, igual que la referencia previa

**[e2e-prod · fino]**

### Requirement: Diálogos como hoja inferior por debajo de `md`

`DialogContent` y `AlertDialogContent` MUST presentarse por debajo de 768 px
como hoja inferior: anclados abajo, a todo el ancho, con esquinas redondeadas
solo arriba, alto máximo `90dvh`, scroll interno del cuerpo y padding inferior
de safe-area. MUST lograrse **solo con CSS** (`max-md:`), con un único árbol
Radix para todos los tamaños (sin `useIsMobile`, sin riesgo de hidratación).
Desde 768 px MUST conservar la presentación centrada actual.

En la hoja, los botones del pie de `AlertDialog` MUST apilarse a ancho
completo. Se MUST conservar el foco atrapado, el cierre con `Escape` y la
devolución del foco al trigger.

MUST existir una forma explícita de excluir un diálogo de la hoja; el lightbox
de imagen de `FeedbackCardDetail` MUST usarla y abrir a pantalla completa.

#### Scenario: Las clases de hoja están declaradas

- GIVEN `DialogContent` y `AlertDialogContent` renderizados abiertos
- WHEN se inspecciona el elemento de contenido
- THEN declara `max-md:bottom-0`, `max-md:inset-x-0`, `max-md:top-auto`, la anulación de la traslación centrada en `max-md:`, `max-md:max-w-none`, `max-md:rounded-b-none`, un alto máximo en `dvh` y `overflow-y-auto`
- AND declara la utilidad `pb-safe` (o su equivalente en `max-md:`)

**[unit]**

#### Scenario: Un diálogo abre como hoja a 360

- GIVEN el perfil móvil y una pantalla con un `Dialog` (por ejemplo, el widget de feedback)
- WHEN se abre el diálogo
- THEN el borde inferior del contenido coincide con el borde inferior del viewport (±1 px)
- AND su ancho es 360 px
- AND su alto es ≤ 90% de la altura del viewport
- AND si el contenido es más alto, el scroll ocurre dentro del diálogo y el documento no se desplaza

**[e2e-prod]**

#### Scenario: En escritorio sigue centrado

- GIVEN el perfil escritorio
- WHEN se abre el mismo diálogo
- THEN su centro horizontal y vertical coincide con el del viewport (±2 px)

**[e2e-prod · fino]**

#### Scenario: El lightbox queda excluido

- GIVEN el detalle de una tarjeta de feedback con captura
- WHEN se abre el lightbox de la imagen
- THEN su contenido NO declara las clases `max-md:` de hoja inferior

**[unit]**

#### Scenario: Teclado y foco no cambian

- GIVEN un `AlertDialog` abierto desde un botón
- WHEN se presiona `Escape`
- THEN el diálogo se cierra y el foco vuelve al botón que lo abrió

**[unit]**

### Requirement: Primitivas `Textarea` y `NativeSelect`

MUST existir `components/ui/textarea.tsx` y `components/ui/native-select.tsx`.
Ambas MUST tener tipografía de 16 px salvo con puntero fino
(`text-base pointer-fine:text-sm`: un iPad táctil ≥ `md` también hace zoom con
menos de 16 px) para evitar el zoom de iOS al enfocar, alto mínimo táctil de
44 px con puntero grueso (`pointer-coarse:min-h-11`), el mismo anillo de foco
v3 que `Input` y estilo de
`aria-invalid`. MUST reenviar `ref` y todas las props nativas (`id`, `name`,
`aria-*`, `autoComplete`, `required`, `disabled`, `enterKeyHint`), para que un
`<label htmlFor>` las asocie.

`NativeSelect` MUST renderizar un `<select>` nativo (el selector del sistema
operativo es el patrón nativo en mobile), no un Radix Select. Su chevron
decorativo, si existe, MUST ser `aria-hidden` y MUST NOT capturar el toque.

#### Scenario: Clases mínimas declaradas

- GIVEN `Textarea` y `NativeSelect` renderizados
- WHEN se inspecciona el elemento de control
- THEN ambos declaran `text-base`, `pointer-fine:text-sm` y `pointer-coarse:min-h-11`
- AND `NativeSelect` es un elemento `SELECT`

**[unit]**

#### Scenario: Se asocian a un label

- GIVEN `<label htmlFor="x">Rol</label><NativeSelect id="x">…</NativeSelect>`
- WHEN se busca por rol
- THEN `getByRole('combobox', { name: 'Rol' })` encuentra el select
- AND lo mismo vale para `Textarea` con `getByRole('textbox', { name })`

**[unit]**

#### Scenario: 16 px calculados a 360

- GIVEN el perfil móvil y una pantalla que use `NativeSelect` o `Textarea`
- WHEN se lee `getComputedStyle(el).fontSize`
- THEN es ≥ `16px`

**[e2e-prod]**

### Requirement: `ResponsiveMenu` — menú desplegable en escritorio, hoja inferior en mobile

MUST existir `ResponsiveMenu` con la misma API de composición que
`DropdownMenu` (raíz, trigger, contenido, ítem, separador, etiqueta), para que
migrar un menú sea cambiar imports. Al abrirse por debajo de 768 px MUST
presentar su contenido en un `Sheet` con `side="bottom"`, ítems de ≥ 44 px de
alto, título accesible y padding de safe-area; desde 768 px MUST comportarse
como el `DropdownMenu` actual.

El modo (menú u hoja) MUST evaluarse **al abrir**, dentro de contenido que solo
se monta abierto, de modo que el HTML del servidor y el primer render del
cliente sean idénticos cualquiera sea el ancho. El trigger MUST conservar los
atributos que recibe, incluido `data-tour-id` (anclas del tour de onboarding).

En la hoja, elegir un ítem MUST ejecutar su acción y cerrar la hoja, `Escape`
MUST cerrarla y el foco MUST volver al trigger.

#### Scenario: Mismo HTML de servidor en mobile y escritorio

- GIVEN `ResponsiveMenu` cerrado
- WHEN se renderiza a string con `matchMedia` simulando 360 px y después 1280 px
- THEN los dos HTML son idénticos

**[unit]**

#### Scenario: En mobile abre como hoja inferior

- GIVEN `matchMedia` simulando un ancho < 768 px
- WHEN se abre el menú
- THEN el contenido está dentro de un `Sheet` con `data-side="bottom"`
- AND tiene un título accesible (`role="dialog"` con nombre)
- AND cada ítem declara el alto mínimo de 44 px

**[unit]**

#### Scenario: En escritorio abre como menú desplegable

- GIVEN `matchMedia` simulando un ancho ≥ 768 px
- WHEN se abre el menú
- THEN el contenido tiene `role="menu"` y no hay ningún `role="dialog"`

**[unit]**

#### Scenario: Elegir un ítem ejecuta y cierra

- GIVEN el menú abierto como hoja
- WHEN se activa un ítem
- THEN su `onSelect` se llama una vez
- AND la hoja se cierra y el foco vuelve al trigger

**[unit]**

#### Scenario: El ancla del tour sobrevive

- GIVEN `<ResponsiveMenuTrigger data-tour-id="area-selector">`
- WHEN se renderiza
- THEN el elemento del trigger tiene `data-tour-id="area-selector"`

**[unit]**

### Requirement: `FilterSheet` — búsqueda visible y filtros en hoja, con estado activo siempre a la vista

MUST existir `FilterSheet`, que recibe una búsqueda, los controles de filtro,
el conteo de filtros activos, la lista de filtros activos (etiqueta + acción de
quitar), el conteo de resultados y una acción de limpiar.

Por debajo de 768 px MUST mostrar: la búsqueda a todo el ancho; un botón
"Filtros" con el conteo entre paréntesis cuando es > 0 ("Filtros (3)"); debajo,
un chip removible por cada filtro activo; y, al tocar el botón, una hoja
inferior con los controles a todo el ancho y un pie fijo con "Ver N
resultados" y "Limpiar". Desde 768 px MUST mostrar los mismos controles en
línea, sin botón ni hoja.

Los filtros MUST aplicarse **en vivo**, igual que hoy: no hay estado borrador.
"Ver N resultados" solo cierra la hoja; N MUST ser el conteo vigente con los
filtros actuales. "Limpiar" MUST quitar todos los filtros de la hoja y MUST NOT
borrar el texto de búsqueda. La búsqueda MUST NOT contar como filtro activo
(ya está a la vista).

Los chips y el contador MUST ser obligatorios en mobile: con filtros activos y
la hoja cerrada, el usuario MUST ver que la lista está filtrada. Cada chip MUST
tener un nombre accesible que diga qué quita ("Quitar filtro: M ≥ 4") y medir
≥ 44 px de alto con puntero grueso. El pie MUST quedar dentro de
`safe-area-inset-bottom` y el cuerpo de la hoja MUST hacer scroll propio.

#### Scenario: Sin filtros activos

- GIVEN `FilterSheet` en mobile con 0 filtros activos
- WHEN se renderiza
- THEN el botón dice "Filtros" sin número
- AND no hay chips
- AND en la hoja, "Limpiar" está deshabilitado

**[unit]**

#### Scenario: Con filtros activos se ve el estado sin abrir la hoja

- GIVEN `FilterSheet` en mobile con 2 filtros activos ("M ≥ 4" y "Fuente: USGS")
- WHEN se renderiza con la hoja cerrada
- THEN el botón tiene el nombre accesible "Filtros (2)"
- AND hay dos chips con nombres accesibles "Quitar filtro: M ≥ 4" y "Quitar filtro: Fuente: USGS"

**[unit]**

#### Scenario: Quitar un chip quita ese filtro

- GIVEN el caso anterior
- WHEN se activa el chip "Quitar filtro: M ≥ 4"
- THEN se llama la acción de quitar de ese filtro una vez
- AND no se llama la de ningún otro

**[unit]**

#### Scenario: Los filtros se aplican en vivo y el pie muestra el conteo vigente

- GIVEN la hoja abierta con 120 resultados
- WHEN se cambia un control de filtro y el consumidor pasa a 37 resultados
- THEN el pie dice "Ver 37 resultados" sin cerrar la hoja
- AND activar ese botón cierra la hoja sin llamar a ninguna acción de aplicar

**[unit]**

#### Scenario: Limpiar no borra la búsqueda

- GIVEN el texto de búsqueda "Salta" y 2 filtros activos
- WHEN se activa "Limpiar"
- THEN se llama la acción de limpiar
- AND el valor del campo de búsqueda sigue siendo "Salta"

**[unit]**

#### Scenario: En escritorio los controles van en línea

- GIVEN `FilterSheet` con `matchMedia` ≥ 768 px (o, en e2e, el perfil escritorio)
- WHEN se renderiza
- THEN los controles de filtro son visibles sin abrir nada
- AND no hay botón "Filtros"

**[unit]**

#### Scenario: Hoja de filtros a 360

- GIVEN el perfil móvil y una pantalla que use `FilterSheet`
- WHEN se abre la hoja
- THEN el pie es visible sin hacer scroll y su borde inferior es ≥ `safe-area-inset-bottom` desde el fondo
- AND el botón "Filtros", los chips, "Ver N resultados" y "Limpiar" miden ≥ 44 px de alto
- AND `document.documentElement.scrollWidth === 360`

**[e2e-prod]**

### Requirement: Utilidad `pb-safe` única

`globals.css` MUST definir una utilidad `pb-safe` equivalente a
`padding-bottom: max(1rem, env(safe-area-inset-bottom))`. Las dos copias
literales actuales (`GlobeEventPanel.tsx`, `WallBuilder.tsx`) MUST
reemplazarse por la utilidad, y toda hoja nueva de este change MUST usarla.

#### Scenario: No quedan copias del literal

- GIVEN `dashboard/components` y `dashboard/app` (sin `globals.css`)
- WHEN se busca `env(safe-area-inset-bottom)` en clases de JSX
- THEN no hay coincidencias
- AND `globals.css` define `.pb-safe`

**[unit]**

#### Scenario: La utilidad llega al CSS de prod

- GIVEN el CSS servido por prod
- WHEN se busca la regla de `.pb-safe`
- THEN existe y contiene `env(safe-area-inset-bottom)`

**[e2e-prod]**

---

### Reglas transversales (aplican a F3-F9)

### Requirement: Campos de texto sin zoom de iOS y con teclado adecuado

Todo `input` de texto, búsqueda, email, número, teléfono o contraseña, todo
`select` y todo `textarea` visible MUST calcular `font-size ≥ 16px` a 360 px.
Los buscadores MUST declarar `type="search"` (o `role="searchbox"`) y
`enterKeyHint="search"`; los campos que envían un mensaje (`WindowCommentsPanel`,
feedback) MUST declarar `enterKeyHint="send"`.

#### Scenario: Ningún campo debajo de 16 px

- GIVEN el perfil móvil
- WHEN se recorre cada ruta del criterio de éxito y se lee `getComputedStyle(el).fontSize` de cada `input`, `select` y `textarea` visible (abriendo hojas y menús que los contengan)
- THEN ninguno es menor que 16 px

**[e2e-prod]**

#### Scenario: Buscadores con tecla de búsqueda

- GIVEN `StationQuickSearch`, `AreaSelector`, `StationSearch`, `StationPicker` y los buscadores del modal "agregar" de `/spectrograms`
- WHEN se renderiza cada buscador
- THEN su input declara `enterKeyHint="search"`

**[unit]**

### Requirement: Nada esencial depende de hover ni de `title`

Ningún control MUST aparecer solo con hover en dispositivos sin hover, y
ninguna información esencial (estado, motivo de deshabilitado, ayuda necesaria
para operar un control) MUST vivir solo en `title` o en un `Tooltip`. La
información esencial MUST verse como texto visible o detrás de un control
explícito (botón "?" que abre una hoja). El `title` MAY quedar como
complemento decorativo (por ejemplo, un nombre truncado).

Todo botón de solo ícono MUST tener nombre accesible (`aria-label` o texto
`sr-only`); `title` solo no alcanza.

#### Scenario: Todos los botones tienen nombre accesible

- GIVEN el perfil móvil
- WHEN se recorre cada ruta del criterio de éxito y se calcula el nombre accesible de cada `button` y `[role=button]` visible (árbol de accesibilidad de Playwright)
- THEN ninguno tiene nombre vacío

**[e2e-prod]**

### Requirement: Paridad de claves i18n ES/EN (app mobile-first)

Toda cadena visible nueva de este change (banner, manifest, metadata, menús en
hoja, `FilterSheet`, chips, motivos y ayudas visibles) MUST existir en
`messages/es.json` y en `messages/en.json`, y MUST NOT haber literales de
interfaz en el JSX. Los textos en español MUST tratar al usuario de usted.

#### Scenario: Mismo conjunto de claves

- GIVEN `es.json` y `en.json` después de cada fase
- WHEN se comparan sus claves recursivamente por path completo
- THEN los dos conjuntos son iguales

**[unit]**

---

### F3-F9 — Pantallas

Cada pantalla se re-mide con el perfil móvil al mergear su fase. "Criterio de
360" abrevia: `document.documentElement.scrollWidth === 360` con el área de
nombre más largo, y 0 targets visibles < 44×44 px salvo las excepciones
documentadas.

### Requirement: F3 — Selectores del header como hojas inferiores

`AreaSelector`, `StationQuickSearch`, `LocaleSwitcher`, `NotificationBell` y
`UserMenu` MUST usar `ResponsiveMenu`: por debajo de 768 px abren como hoja
inferior y desde 768 px como el menú actual. MUST conservar `data-tour-id` en
sus triggers y su comportamiento funcional (cambiar de área, buscar y navegar a
una estación, cambiar idioma, marcar notificaciones, cerrar sesión).
`LocaleSwitcher` no está en el header por debajo de 640 px (ver MODIFIED "Selector
de idioma"); a 360 se abre desde el sidebar.

#### Scenario: Cada selector abre como hoja a 360

- GIVEN el perfil móvil con cuenta QA
- WHEN se abre cada uno de los cuatro selectores visibles en el header y el `LocaleSwitcher` del sidebar
- THEN el contenido aparece anclado al borde inferior del viewport y a todo el ancho
- AND sus ítems y su buscador (si tiene) miden ≥ 44 px de alto
- AND el buscador calcula 16 px
- AND se cumple el criterio de 360 con la hoja abierta

**[e2e-prod]**

#### Scenario: Elegir un área desde la hoja cambia el área activa

- GIVEN `AreaSelector` abierto como hoja con dos áreas
- WHEN se elige la segunda
- THEN se invoca el cambio de área con su id
- AND la hoja se cierra

**[unit]**

#### Scenario: El tour sigue encontrando sus anclas

- GIVEN el layout de `(app)` renderizado
- WHEN se buscan los `data-tour-id` que usa el onboarding
- THEN cada uno existe exactamente una vez

**[unit]**

### Requirement: F4 — `/` y `EventsTable` usables a 360

En `/` el mapa y la lista de eventos MUST apilarse por debajo de `md` (o la
lista ir en hoja), con alturas en `dvh` y no en `vh`. `EventFiltersBar` MUST
usar `FilterSheet`, lo que vale también para `/explore` y `/analytics`, que usan
el mismo `EventsTable`. Cada fila de evento MUST ser un elemento activable por
teclado (`<button>` o enlace) a todo el ancho. El estado revisado/sentido MUST
ser visible (ícono con texto `sr-only` en la fila y etiqueta visible en el
detalle), no solo `title`. La paginación y el menú de columnas MUST tener
targets ≥ 44 px con puntero grueso. Se MUST mantener la decisión de usar botones
de período en vez de `type="date"`.

#### Scenario: Criterio de 360 en `/`

- GIVEN el perfil móvil con cuenta QA
- WHEN se carga `/`
- THEN se cumple el criterio de 360
- AND el mapa mide 360 px de ancho (o el ancho del contenido sin el padding)
- AND no hay alturas calculadas a partir de `100vh` en el mapa ni en la lista (inspección de clases)

**[e2e-prod]**

#### Scenario: La fila se activa por teclado

- GIVEN `EventsTable` con un evento `evt-123`
- WHEN se lleva el foco a su fila y se presiona `Enter` (y en otro caso, `Space`)
- THEN se invoca `onRowClick` con `evt-123`

**[unit]**

#### Scenario: El estado sentido no depende de `title`

- GIVEN un evento marcado como sentido
- WHEN se renderiza su fila
- THEN existe un texto accesible (visible o `sr-only`) que indica "sentido" en el contenido de la fila, no solo en un atributo `title`

**[unit]**

#### Scenario: Filtros de eventos en hoja con chips

- GIVEN el perfil móvil con cuenta QA en `/` y un filtro de magnitud activo
- WHEN se cierra la hoja de filtros
- THEN debajo de la búsqueda se ve un chip del filtro de magnitud
- AND el botón dice "Filtros (1)"

**[e2e-prod]**

### Requirement: F5 — `/spectrograms` (tarjetas) sin hover y a una columna en mobile

La grilla de tarjetas MUST ser de una columna por debajo de `sm` y crecer con
prefijos responsive; el selector de cantidad de columnas MUST no ofrecer más
columnas de las que el ancho permite en mobile, y MUST ser un `NativeSelect`
con nombre accesible. Los controles de `SortableSpectrogramCard` MUST verse sin
hover en dispositivos sin hover (`[@media(hover:none)]:opacity-100`) y medir
≥ 44 px con puntero grueso. El asa de arrastre, eliminar y cualquier otro botón
de solo ícono MUST tener nombre accesible. Los buscadores del modal "agregar"
MUST tener etiqueta asociada (puede ser `sr-only`).

#### Scenario: Criterio de 360 con controles visibles

- GIVEN el perfil móvil con cuenta QA en `/spectrograms`, pestaña Tarjetas, con al menos una tarjeta
- WHEN se carga sin interactuar
- THEN se cumple el criterio de 360
- AND las tarjetas ocupan una sola columna
- AND los controles de cada tarjeta tienen `opacity` calculada 1

**[e2e-prod]**

#### Scenario: Botones de ícono con nombre

- GIVEN `SortableSpectrogramCard` renderizada
- WHEN se buscan por rol el asa de arrastre y el botón de eliminar
- THEN ambos se encuentran por nombre accesible
- AND ambos declaran `[@media(hover:none)]:opacity-100`

**[unit]**

### Requirement: F6 — `/globe` con HUD en hoja o pestañas

Por debajo de `md`, los dos paneles laterales del HUD de
`GlobeBroadcastOverlay` MUST dejar de superponerse: pasan a una hoja inferior o
a pestañas, y los contadores 24 h/HOY MUST quedar visibles sin taparse. Las
opciones del broadcast MUST ir dentro de `FilterSheet`. Es la única ruta
medible sin cuenta QA.

#### Scenario: Paneles sin superposición a 360

- GIVEN el perfil móvil sin sesión en `/globe`
- WHEN se cargan el globo y el HUD
- THEN se cumple el criterio de 360
- AND los rectángulos de los paneles visibles del HUD no se intersecan entre sí
- AND los contadores 24 h y HOY son visibles y no están cubiertos (`elementFromPoint` en su centro devuelve el contador o un descendiente)

**[e2e-prod]**

### Requirement: F7 — `/feedback` como carrusel de columnas

Por debajo de `md`, el kanban MUST mostrarse como carrusel horizontal con
`scroll-snap` y columnas de ~85% del ancho (molde de `WallBuilder`), de modo
que se vea una columna y el borde de la siguiente. "Mover a" MUST usar
`ResponsiveMenu`. El asa y los controles de cada tarjeta MUST medir ≥ 44 px con
puntero grueso.

#### Scenario: Una columna por pantalla, con snap

- GIVEN el perfil móvil con cuenta QA admin en `/feedback`
- WHEN se carga el tablero
- THEN se cumple el criterio de 360
- AND el contenedor de columnas declara `scroll-snap-type` en `x`
- AND la primera columna mide entre 80% y 90% del ancho del viewport

**[e2e-prod]**

### Requirement: F8 — `/explore` con filtros en hoja y coordenadas negativas

`FilterPanel` MUST usar `FilterSheet`. Sus siete controles MUST tener
`<label htmlFor>` asociado. Los campos de latitud y longitud MUST permitir
tipear el signo menos en el teclado de iOS (no `inputMode="decimal"`) y MUST
seguir validando el rango (latitud −90..90, longitud −180..180). Las alturas
MUST usar `dvh`.

#### Scenario: Controles con etiqueta

- GIVEN `FilterPanel` renderizado
- WHEN se busca cada uno de sus siete controles por rol y nombre
- THEN todos se encuentran por el texto de su etiqueta

**[unit]**

#### Scenario: Latitud negativa

- GIVEN el campo de latitud mínima
- WHEN se tipea `-33.5`
- THEN el filtro recibe `-33.5`
- AND el input no declara `inputMode="decimal"`

**[unit]**

#### Scenario: Fuera de rango no se aplica

- GIVEN el campo de latitud mínima
- WHEN se tipea `-95`
- THEN el filtro no se aplica con ese valor y el campo queda marcado como inválido (`aria-invalid="true"`)

**[unit]**

#### Scenario: Criterio de 360 en `/explore`

- GIVEN el perfil móvil con cuenta QA en `/explore`
- WHEN se carga la página y se abre la hoja de filtros
- THEN se cumple el criterio de 360

**[e2e-prod]**

### Requirement: F9 — `/analytics` sin tabla horizontal en mobile

Por debajo de `md`, la tabla de episodios de `TremorPanel` MUST mostrarse como
lista de tarjetas (inicio–fin y duración como línea primaria, el resto como
pares término/valor), sin scroll horizontal; desde `md` MUST seguir siendo
tabla. Se resuelve en el componente, **sin** primitiva `ResponsiveTable`.
`AnalyticsWindowSelector` MUST tener segmentos de ≥ 44 px que, si no entran,
hagan scroll horizontal con snap dentro de su propio contenedor.
`StationPicker` MUST tener buscador de 16 px con `enterKeyHint="search"`.

#### Scenario: Episodios como tarjetas a 360

- GIVEN el perfil móvil con cuenta QA en `/analytics`, pestaña de tremor, con al menos un episodio
- WHEN se carga el panel
- THEN se cumple el criterio de 360
- AND no hay ningún `<table>` visible en el panel
- AND cada episodio muestra sus siete valores como texto visible

**[e2e-prod]**

#### Scenario: Mismos datos en tabla y en tarjetas

- GIVEN `TremorPanel` con dos episodios
- WHEN se renderiza
- THEN la tabla (`hidden md:table` o equivalente) y la lista (`md:hidden`) contienen los mismos siete valores por episodio

**[unit]**

### Requirement: F9 — `/stations/[channel]` con ayudas visibles

Las ayudas de los controles del detalle de estación que hoy viven solo en
`title` MUST pasar a texto visible o a un botón "?" con nombre accesible que
abra la explicación. La cabecera y las pestañas MUST no desbordar a 360 (wrap o
scroll propio). `PickingOverlay` y `WindowCommentsPanel` MUST cumplir el
criterio de 360 y las reglas de 16 px y targets. El comportamiento de picking
especificado en "UI de picking de un solo nivel" no cambia.

#### Scenario: Cada control con ayuda la expone sin hover

- GIVEN el detalle de estación renderizado con todos los controles visibles
- WHEN se busca, para cada control que antes tenía `title` de ayuda, su texto de ayuda
- THEN está en el DOM como texto visible o es alcanzable mediante un botón "?" con nombre accesible

**[unit]**

#### Scenario: Criterio de 360 en el detalle

- GIVEN el perfil móvil con cuenta QA en `/stations/<canal con datos>`
- WHEN se carga la vista y se recorren sus pestañas
- THEN se cumple el criterio de 360 en cada pestaña

**[e2e-prod]**

### Requirement: F9 — `/settings` y `/admin` con formularios nativos

En `/settings`, los campos de nombre y teléfono de `ProfileSection` MUST
declarar `autoComplete` (`given-name`/`family-name` o `name`, y `tel`). En
`/admin`, el email de una invitación MUST declarar `autoComplete="off"`. Los
`<select>` de rol MUST ser `NativeSelect`. El motivo por el que un rol o acción
está deshabilitado MUST verse como texto visible junto al control, no solo en
`title` + `sr-only`. Los usuarios, invitaciones y altas MUST presentarse como
tarjetas apiladas a 360 con sus acciones de ≥ 44 px.

#### Scenario: Motivo de deshabilitado visible

- GIVEN `UsersPanel` con un usuario cuyo cambio de rol está deshabilitado
- WHEN se renderiza
- THEN el texto del motivo está en el DOM como texto visible (sin `sr-only`) asociado al control con `aria-describedby`

**[unit]**

#### Scenario: Autocompletado del perfil

- GIVEN `ProfileSection` renderizado
- WHEN se inspeccionan los campos de nombre y teléfono
- THEN declaran un `autoComplete` válido y el de teléfono es `type="tel"` con `autoComplete="tel"`

**[unit]**

#### Scenario: Criterio de 360 en `/settings` y `/admin/access`

- GIVEN el perfil móvil con cuenta QA (admin para `/admin/access`)
- WHEN se carga cada ruta
- THEN se cumple el criterio de 360

**[e2e-prod]**

### Requirement: F9 — Targets de las páginas públicas

`/landing`, `/login` e `/invite/[token]` MUST cumplir el criterio de 360 con
targets ≥ 44 px (salvo UserWay), sin tocar la lógica de autenticación. Los
cambios en `/login` MUST hacerse recién después de que el trabajo de Turnstile
esté mergeado.

#### Scenario: Criterio de 360 en las públicas

- GIVEN el perfil móvil sin sesión
- WHEN se carga `/landing`, `/login` y una URL `/invite/<token>` (aunque el token sea inválido)
- THEN en cada una se cumple el criterio de 360
- AND el selector de idioma y los links de navegación miden ≥ 44 px de alto

**[e2e-prod]**

### Requirement: Criterio de cierre del change en todas las rutas

Al mergear la última fase, todas las rutas no-redirect (`/`, `/spectrograms`
en Tarjetas y Muro, `/globe`, `/feedback`, `/explore`, `/analytics`,
`/stations`, `/stations/[channel]`, `/settings`, `/admin/access`, `/landing`,
`/login`, `/invite/[token]`) MUST cumplir el criterio de 360, y con el perfil
escritorio MUST conservar la densidad de referencia.

#### Scenario: Barrido final

- GIVEN el perfil móvil con cuenta QA y el área de nombre más largo
- WHEN se recorre la lista de rutas
- THEN cada una tiene `scrollWidth === 360` y 0 targets < 44×44 px fuera de las excepciones documentadas
- AND la captura de cada una queda adjunta al PR para el QA visual del usuario

**[e2e-prod]**

---

## MODIFIED Requirements

### Requirement: Sincronización unidireccional tabla → mapa

`EventsTable`, cuando se usa dentro del Dashboard, MUST exponer un callback
(`onRowClick` o equivalente) que se invoca al **activar** una fila, con el
identificador del evento correspondiente. Activar una fila MUST poder hacerse
con click o tap **y con teclado** (`Enter` o `Space` sobre la fila enfocada):
cada fila MUST ser un elemento enfocable y activable (`<button>` o enlace).

`page.tsx` MUST mantener el identificador del evento seleccionado en estado local (`useState`, sin store global) y MUST pasarlo como prop al mapa extendido.

El mapa del Dashboard MUST, al recibir un `selectedEventId` no nulo correspondiente a un evento presente en sus datos, centrar la vista del mapa en las coordenadas de ese evento y resaltarlo visualmente (por ejemplo, cambio de estilo del marcador o apertura de su popup) de forma distinguible del resto de los eventos no seleccionados.

Por debajo de `md`, donde el mapa y la lista quedan apilados (o la lista en
hoja), activar una fila MUST dejar el mapa con el evento resaltado dentro del
viewport (cerrando la hoja o desplazando hasta el mapa).

Esta sincronización MUST ser unidireccional: interacciones en el mapa (click o hover sobre un marcador) MUST NOT modificar la fila seleccionada o el scroll de `EventsTable`. Hover sobre filas de la tabla MUST NOT disparar ningún efecto en el mapa (solo la activación).

(Previously: la selección se disparaba solo con click sobre la fila, que era un `div role="row"` con `onClick`, sin `tabIndex` ni manejo de teclado; no había comportamiento definido para el layout apilado en mobile.)

#### Scenario: Click en fila centra y resalta el evento en el mapa

- GIVEN que el Dashboard muestra `EventsTable` con al menos un evento y el mapa correspondiente
- WHEN el usuario hace click en una fila de la tabla correspondiente al evento con id `evt-123`
- THEN el mapa centra su vista en las coordenadas de `evt-123`
- AND el marcador de `evt-123` se muestra visualmente distinguido (resaltado) respecto a los demás marcadores de eventos

#### Scenario: Activar la fila con teclado selecciona el evento

- GIVEN `EventsTable` con el evento `evt-123`
- WHEN el usuario llega a su fila con `Tab` y presiona `Enter`
- THEN se invoca `onRowClick` con `evt-123`
- AND lo mismo ocurre con `Space`

**[unit]**

#### Scenario: Click en otra fila cambia la selección

- GIVEN que el evento `evt-123` está actualmente seleccionado y resaltado en el mapa
- WHEN el usuario hace click en la fila del evento `evt-456`
- THEN el mapa centra su vista en `evt-456` y lo resalta
- AND `evt-123` deja de mostrarse resaltado

#### Scenario: En mobile, activar una fila muestra el mapa

- GIVEN el perfil móvil con cuenta QA en `/` y la lista de eventos desplazada por debajo del mapa
- WHEN se toca la fila de un evento
- THEN el contenedor del mapa queda dentro del viewport (su rectángulo interseca la ventana visible)
- AND el marcador del evento está resaltado

**[e2e-prod]**

#### Scenario: Interacción en el mapa no afecta la tabla

- GIVEN que ningún evento está seleccionado (o `evt-123` está seleccionado desde la tabla)
- WHEN el usuario hace click o hover directamente sobre un marcador del mapa (sin pasar por la tabla)
- THEN la fila resaltada/seleccionada en `EventsTable` no cambia como resultado de esa interacción
- AND el estado `selectedEventId` en `page.tsx` no se modifica por esa interacción de mapa

#### Scenario: Click en fila de un evento fuera del viewport actual del mapa

- GIVEN que el usuario hizo pan/zoom de forma que el evento `evt-789` no está dentro del viewport visible actual
- WHEN el usuario hace click en la fila de `evt-789` en `EventsTable`
- THEN el mapa ajusta su centro (y opcionalmente zoom) para que `evt-789` quede visible y resaltado
- AND el contador "N of M events in map area" se recalcula reflejando el nuevo viewport tras el ajuste

### Requirement: Paleta industrial en el Dashboard y componentes compartidos

`dashboard/app/page.tsx`, `KPICard`, `AlertBanner` y `EventsTable` MUST usar los tokens CSS de severidad (`--severity-low`, `--severity-moderate`, `--severity-high`, `--severity-critical`) definidos en `globals.css` para toda codificación visual de severidad/magnitud/estado, y MUST NOT usar clases Tailwind de color hardcodeadas del sistema anterior (por ejemplo `text-gray-900 dark:text-white`, `bg-blue-50`, `border-red-200 dark:border-red-800`, o valores de retorno fijos de `getMagnitudeColor()` no derivados de tokens).

Todo valor numérico de datos sísmicos (magnitud, profundidad, coordenadas, timestamps en formato de dato, conteos) renderizado en estos cuatro componentes MUST usar la clase utilitaria `.font-data`.

Estos cuatro componentes MUST construirse sobre los componentes `ui/*` de shadcn ya disponibles en el inventario del proyecto (`Card`, `Badge`, `Skeleton`) en reemplazo de divs con clases Tailwind genéricas equivalentes, en los casos donde exista un componente shadcn aplicable (por ejemplo: `KPICard` MUST usar `Card`; indicadores de magnitud/fuente/estado sentido MUST usar `Badge`). `Tooltip` MAY usarse solo para información **complementaria**: un estado o dato esencial (por ejemplo, revisado/sentido) MUST NOT depender de `Tooltip` ni de `title`, porque en táctil no hay hover.

(Previously: la lista de componentes shadcn a usar incluía `Tooltip` sin restricción, lo que habilitaba poner información esencial detrás de hover. En la práctica `Tooltip` tiene 0 usos y el estado revisado/sentido de `EventsTable` vivía en `title`.)

#### Scenario: KPICard usa tokens de severidad y font-data

- GIVEN un KPI de "Magnitud Máxima" con valor 5.8
- WHEN se renderiza `KPICard` en el Dashboard
- THEN el valor numérico `5.8` se renderiza con la clase `.font-data`
- AND el color de acento del card (borde, ícono o fondo) usa una variable `--severity-*` correspondiente a la magnitud, no una clase Tailwind de color hardcodeada
- AND el componente raíz del card usa el componente `Card` de shadcn

#### Scenario: AlertBanner mapea severidad de alerta a tokens

- GIVEN una alerta de tipo `evento_significativo` calificada como severidad alta por el backend
- WHEN se renderiza `AlertBanner` con esa alerta
- THEN el estilo visual de esa alerta usa `--severity-high` (o el token que corresponda a su nivel), no `severityStyles` con clases `red-`/`yellow-`/`blue-` hardcodeadas

#### Scenario: EventsTable no usa colores hardcodeados por magnitud

- GIVEN una fila de `EventsTable` para un evento de magnitud 6.2
- WHEN se renderiza la tabla
- THEN el color asociado a esa magnitud proviene de un token `--severity-*` (directamente o vía una función de mapeo derivada de esos tokens), no de un valor de color fijo retornado por la función de coloreo anterior
- AND los valores numéricos de la fila (magnitud, profundidad, coordenadas) usan `.font-data`

#### Scenario: El estado sentido es visible sin hover

- GIVEN una fila de `EventsTable` para un evento sentido
- WHEN se renderiza
- THEN el estado se comunica con un `Badge` o ícono acompañado de texto accesible dentro del contenido de la fila
- AND no depende de un atributo `title` ni de un `Tooltip`

**[unit]**

#### Scenario: No quedan clases del sistema de color anterior tras la migración

- GIVEN el código fuente de `page.tsx`, `KPICard.tsx`, `AlertBanner.tsx` y `EventsTable.tsx` después de este change
- WHEN se inspeccionan las clases Tailwind usadas para color y tipografía de datos
- THEN no aparecen clases como `text-gray-900`, `dark:text-white`, `bg-blue-50`, `border-red-200`, `dark:border-red-800`, ni literales de color asociados a `getMagnitudeColor()` fuera de una función que derive esos colores de tokens `--severity-*`

### Requirement: Selector de idioma en el header y en Settings, con persistencia en cuenta

(Requirement base: `openspec/changes/i18n-dashboard/specs/dashboard-ui/spec.md`.
Cambia **dónde** está el acceso rápido por debajo de 640 px; la persistencia no
cambia.)

La app MUST ofrecer el selector de idioma en tres lugares: acceso rápido en el
header **desde 640 px**, acceso desde el sidebar **en mobile** (el sidebar que se
abre como hoja por debajo de 768 px) y la página de Settings. Por debajo de
640 px el selector MUST NOT estar en el header (el ancho se reserva para el
nombre del área activa), y MUST seguir alcanzable en dos toques desde cualquier
pantalla autenticada (abrir el sidebar, elegir idioma). Para un usuario
autenticado, cambiar el idioma desde CUALQUIERA de los lugares MUST además
persistir la preferencia en su cuenta vía el `PATCH /account/profile`
existente, de modo que la elección sobreviva a otro dispositivo/navegador. Para
un visitante sin sesión (landing, `/login`, `/invite`), el cambio MUST
persistir solo en la cookie y MUST NOT llamar a ninguna API de cuenta.

#### Scenario: Cambio desde el header persiste en la cuenta

- GIVEN un usuario autenticado con `users.locale = 'es'` y un viewport ≥ 640 px
- WHEN cambia a inglés desde el acceso rápido del header
- THEN la UI pasa a inglés en caliente y se llama a `PATCH /account/profile` con la preferencia `en`
- AND en un dispositivo nuevo (sin cookie), su siguiente login renderiza el dashboard en inglés

#### Scenario: En mobile el selector sale del header y está en el sidebar

- GIVEN el render del layout de `(app)` y de `AppSidebar` en modo mobile
- WHEN se inspecciona el contenedor del `LocaleSwitcher` del header y el pie del sidebar
- THEN el del header declara `hidden` y `sm:flex`
- AND el pie del sidebar contiene un `LocaleSwitcher` con nombre accesible "Idioma"
- AND en modo escritorio el sidebar no lo duplica

**[unit]**

#### Scenario: Cambio desde el sidebar a 360

- GIVEN el perfil móvil con cuenta QA
- WHEN se abre el sidebar y se elige "English" en su selector de idioma
- THEN la UI pasa a inglés y el header no contiene ningún selector de idioma visible
- AND el selector del sidebar mide ≥ 44 px de alto

**[e2e-prod]**

#### Scenario: Settings muestra y edita la preferencia

- GIVEN un usuario autenticado en la página de Settings
- WHEN abre la sección de perfil
- THEN ve un selector de idioma reflejando su preferencia actual
- AND al cambiarlo, la UI cambia de idioma en caliente y la preferencia se guarda en la cuenta

#### Scenario: Visitante anónimo cambia idioma sin tocar la API

- GIVEN un visitante sin sesión en la landing pública
- WHEN alterna el idioma con el toggle
- THEN la landing re-renderiza en el idioma elegido y la cookie de locale se escribe
- AND no se realiza ninguna llamada a `PATCH /account/profile` ni a ningún endpoint autenticado

#### Scenario: La falla del PATCH no bloquea el cambio visual

- GIVEN un usuario autenticado con el backend momentáneamente inaccesible
- WHEN cambia el idioma desde el header o desde el sidebar
- THEN la UI cambia de idioma igual (la cookie manda para este navegador)
- AND la falla de persistencia en cuenta no produce un estado bloqueante

## REMOVED Requirements

Ninguno.
