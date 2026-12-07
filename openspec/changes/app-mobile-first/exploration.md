## Exploration: app-mobile-first — toda la app usable y nativa en 360 px

### Current State

**Causa raíz del ancho mínimo de ~489 px: el `<header>` del shell, NO un contenedor con ancho fijo.** Verificada con evidencia de producción.

- `dashboard/app/(app)/layout.tsx:36-53`: el header es `flex ... justify-between` con dos grupos `flex items-center gap-2` **sin `min-w-0` y sin permiso para encogerse**. El grupo izquierdo apila `SidebarTrigger` (28 px) + `Separator` + `AreaHeader` + `StationQuickSearch` (32 px); el derecho `LocaleSwitcher` (32) + `NotificationBell` (32) + `UserMenu` (48).
- `dashboard/components/AreaHeader.tsx:37-43`: rótulo "Estación de monitoreo" + `AreaSelector`, en un `flex` sin `min-w-0`. El rótulo es lo único que puede partirse, y por eso termina en 3 líneas (48 px de alto).
- `dashboard/components/AreaSelector.tsx:140-146`: el trigger es `flex max-w-[16rem] ... px-3` con `<span className="truncate">`. El `truncate` no sirve de nada: un flex item con `min-width:auto` aporta su min-content, que es el texto entero en `nowrap`. **El ancho del shell depende del NOMBRE del área activa.**
- Un ítem flex no baja de su min-content si nadie le pone `min-w-0`. La suma de min-contents del header supera 360 px y desborda. Con `isMobile`, Chrome agranda el layout viewport hasta ese ancho (`innerWidth` = 489), y **todo** contenedor `w-full` de la app (`SidebarInset`, `main`, el banner) se maqueta a 489. Eso explica por qué TODAS las rutas autenticadas medían lo mismo.
- `SidebarInset` (`components/ui/sidebar.tsx:304-316`) y `main` (`layout.tsx:65`) YA tienen `min-w-0`. El parche anterior (comentario de `layout.tsx:57-64`) protegió `main` pero no el header, que es hermano de `main` y desborda solo.

**Prueba (Playwright contra prod, 360×780, `isMobile`, script en el scratchpad).** `/globe` es pública y renderiza el shell (`middleware.ts:44`), pero sin sesión `AreaSelector` y `UserMenu` devuelven `null`. Con eso:

| Escenario en `/globe` | `scrollWidth` | ancho izq./der. del header | alto del rótulo |
|---|---|---|---|
| Anónimo (sin área ni menú de usuario) | **360** | 235 / 72 | 16 |
| + `AreaSelector` "Área por defecto" + `UserMenu` (clases reales inyectadas) | **489** | 337 / 128 | 48 (3 líneas) |
| + área "Andes (Argentina y Chile)" | 543 | 391 / 128 | 48 |
| + área "Papúa Nueva Guinea y alrededores" | 565 | 413 / 128 | 48 |
| Último caso + `min-w-0` en el grupo izq., en `AreaHeader` y en el trigger, sin el rótulo | **360** | 192 / 128 | — |

El 489 reproduce al píxel el de la auditoría. El 541 de `/spectrograms` es casi seguro el mismo header con otra área activa (543 en la prueba) y no la grilla de esa página. Como la grilla también está rota, conviene re-medir después del fix del shell.

**Lo demás del shell está bien:**
- `SupportBanner` mide 360 (`components/SupportBanner.tsx:58`, con `min-w-0 flex-1`).
- El sidebar en mobile ya es un `Sheet` (`components/ui/sidebar.tsx:180-203`, breakpoint 768 en `hooks/use-mobile.ts:3`).
- El ticker del globo (2738 px) vive dentro de un `overflow-hidden` y no ensancha el documento.

**Otros datos medidos:**
- `/landing`, `/login` e `/invite/*` miden 360 sin desborde, pero tienen targets chicos: UserWay 32×32, idioma 32×32, links de nav de 18 px de alto.
- No hay `export const viewport` en `app/layout.tsx`: Next pone el default `width=device-width, initial-scale=1`. Falta `viewport-fit=cover`, que `env(safe-area-inset-*)` necesita.

### Inventario de rutas (`dashboard/app`)

| Ruta | Estado 360 px | Componente culpable (file:line) |
|---|---|---|
| Shell `(app)/layout.tsx` | **ROTO (causa raíz)** | header `layout.tsx:36-53`; `AreaHeader.tsx:37`; `AreaSelector.tsx:140`; `SidebarTrigger` `icon-sm` 28 px (`ui/sidebar.tsx:263`, `ui/button.tsx:32`); banner de 2 líneas + botón `sm` de 28 px |
| `/` (dashboard) | **ROTO** | mapa y panel de eventos en fila a todo ancho: `(app)/page.tsx:260` `flex items-start gap-4` + panel `w-full max-w-sm` (`:316`); alturas `h-[calc(100vh-20rem)] min-h-[500px]` (`:281,:327`); toggle de 36 px |
| `/spectrograms` | **ROTO** | `gridColsClass` sin prefijo responsive, default 3 (`spectrograms/page.tsx:82,208-213,404`); controles solo con hover `opacity-0 group-hover:opacity-100` y botones de 12 px (`SortableSpectrogramCard.tsx:164,183,192`); cabecera `flex justify-between` con `text-3xl` (`page.tsx:221-255`) |
| `/spectrograms` pestaña Muro | menor (Fases 3-5 de muros ya mobile-first) | `WallBuilder.tsx:269,465,746` ya usa carrusel y `Sheet` inferior con `dvh` y safe-area. Es el precedente a copiar |
| `/globe` | **ROTO** | dos `aside` absolutos `w-72` (izq.) y `w-80` (der.) que se pisan en 360 (`GlobeBroadcastOverlay.tsx:709,795`); header del HUD tapa los contadores 24h/HOY |
| `/feedback` | ROTO (usabilidad) | kanban de 5 columnas `w-72 shrink-0` (`feedback/FeedbackColumn.tsx:41`) en `overflow-x-auto` (`FeedbackBoard.tsx:78`): el scroll queda contenido, pero no hay snap ni vista de una columna; asa de 28 px |
| `/explore` | menor | `grid-cols-1 lg:grid-cols-4` (`explore/page.tsx:203`) ya apila; mapas `h-[calc(100vh-22rem)] min-h-[420px]` (`:299,:322`); `FilterPanel` `max-h-[calc(100vh-200px)]` y `grid-cols-2` en 360 (`FilterPanel.tsx:90,160,209`) |
| `/analytics` | menor (a confirmar) | tabs Radix + gráficos; el "img de 564 px" de la auditoría muy probablemente es un tile de Leaflet de `HypocenterMap` dentro de un contenedor `overflow-hidden`, o sea un falso positivo. `TremorPanel` tiene la única `<table>` (con `overflow-x-auto`) |
| `/stations` | OK | la más sana según la auditoría |
| `/stations/[channel]` | menor (sin medir) | cabecera `flex justify-between gap-4` (`:357`), tabs `flex gap-2` sin wrap (`:381`), `PickingOverlay` input `w-64` (`PickingOverlay.tsx:253`); canvases de helicorder/espectrograma a revisar en vivo |
| `/settings` | menor | `TwoFactorSection.tsx:200` códigos `grid-cols-2` (en 360 entra); sin otros fijos |
| `/admin/access` | sin medir | paneles de usuarios/invitaciones/waitlist; sin anchos fijos detectados por análisis estático |
| `/live`, `/beta`, `/admin/users`, `/admin/invitations`, `/spectrograms-live` | N/A | son redirects |
| `/landing`, `/login`, `/invite/[token]` | OK con targets chicos | 360 medido; ya usan `min-h-dvh` |

Sin sesión no se puede medir con layout real ninguna ruta autenticada salvo `/globe`. Las filas "sin medir" salen de análisis estático más la auditoría del 2026-12-07.

### Primitivas reutilizables y anti-patrones

**Reutilizar:**
- `components/ui/sheet.tsx` (`side="bottom"`, ya soporta las 4 direcciones).
- Precedentes de hoja inferior con `max-h-[80dvh|90dvh]` y `pb-[max(1rem,env(safe-area-inset-bottom))]`: `GlobeEventPanel.tsx:148` y `WallBuilder.tsx:746`. Conviene extraer ese patrón a una sola variante en vez de copiar el string una tercera vez.
- `useIsMobile` (`hooks/use-mobile.ts`, 768 px) y el `Sidebar`, que ya cambia a `Sheet` en mobile.
- Tokens `--severity-*` y `chart-theme`.
- Tailwind con breakpoints por defecto (`tailwind.config.ts`, sin `screens` custom).

**Anti-patrones repetidos:**
1. Flex rows sin `min-w-0`: header, `AreaHeader`, cabeceras de página con `justify-between`.
2. `truncate` dentro de un ítem flex sin `min-w-0` en el ancestro, que no recorta nada (`AreaSelector`).
3. Grillas sin prefijo mobile-first (`spectrograms/page.tsx:208`).
4. Layouts lado a lado sin breakpoint (`/`, globo).
5. Controles que solo aparecen con hover (`SortableSpectrogramCard`).
6. Targets de 28-36 px por variantes `icon-sm`/`sm`/`size-7`/`p-1.5` de `ui/button.tsx`.
7. `100vh` en vez de `dvh` (`page.tsx`, `explore`, `FilterPanel`).
8. Dropdowns Radix chicos en el header (`AreaSelector` `w-[18rem]`, `StationQuickSearch` `w-72`, `LocaleSwitcher`, `NotificationBell`, `UserMenu`) donde el requisito pide hoja inferior.
9. Cero `safe-area` y sin `viewport-fit=cover`.

### Approaches (cómo partir el change)

1. **Fases verticales por superficie, shell primero, primitivas en segundo lugar** (recomendado; actualizado tras el relevamiento de componentes, ver la sección "Relevamiento a nivel componente"):
   - **F1, shell**: `min-w-0` en los grupos del header y en `AreaHeader`/trigger; el rótulo "Estación de monitoreo" pasa a `hidden sm:inline` (decisión tomada: se oculta solo en mobile); `SidebarTrigger` y botones del header a ≥44 px en mobile; `viewport` export con `viewport-fit=cover` y safe-area en header; banner "Colaborar" compacto, de una línea y descartable en mobile, persistido en `localStorage` (decisión tomada). Desbloquea TODO.
   - **F2, primitivas mobile** (NUEVA): (a) `Button` táctil por defecto, 44 px con `pointer:coarse` y denso con `pointer:fine`; (b) reescribir las clases de sintaxis Tailwind v4 que en 3.4 no generan CSS (`ring-3`, `data-open:`, `in-data-*`, `has-data-*`, `not-aria-*`) en `button`, `input`, `dialog`, `sheet` y `dropdown-menu`; (c) `Textarea` y `NativeSelect` nuevos con `text-base md:text-sm` y `min-h-11`; (d) `DialogContent` que en `max-md:` se vuelve hoja inferior solo con CSS; (e) `ResponsiveMenu`, que en mobile usa la misma API que `DropdownMenu` y abre un `Sheet` inferior; (f) `FilterSheet` (búsqueda + botón "Filtros (n)" + hoja con pie fijo); (g) utilidad `pb-safe` en `globals.css`. No toca pantallas, salvo lo que cambia solo al cambiar la primitiva.
   - **F3, selectores del header sobre `ResponsiveMenu`**: `AreaSelector`, `StationQuickSearch`, `LocaleSwitcher`, `NotificationBell` y `UserMenu`.
   - **F4, `/` y tabla de eventos**: mapa a todo ancho y eventos apilados o en hoja; `dvh`; `EventFiltersBar` sobre `FilterSheet` (de paso arregla `/explore` y `/analytics`, que usan el mismo `EventsTable`); filas de eventos accesibles por teclado; menú de columnas y paginación a ≥44 px.
   - **F5, `/spectrograms` tarjetas**: grilla `grid-cols-1 sm:grid-cols-2 ...` con el selector de columnas capado en mobile; controles visibles sin hover y ≥44 px; los 3 botones sin nombre accesible; buscadores del modal "agregar" con etiqueta y 16 px.
   - **F6, `/globe`**: HUD con paneles en hoja inferior o pestañas en mobile; opciones del broadcast (`GlobeBroadcastOverlay.tsx:947-1023`) dentro de `FilterSheet`.
   - **F7, `/feedback`**: carrusel con `snap-x` y columna a `85vw` (molde de `WallBuilder.tsx:465`); el menú "mover a" pasa a `ResponsiveMenu`. Los diálogos ya quedan como hoja inferior desde F2.
   - **F8, `/explore`**: `FilterPanel` sobre `FilterSheet`, con etiquetas asociadas y teclado correcto para lat/lon negativas.
   - **F9, el resto**: `/analytics` (`TremorPanel` como lista de tarjetas en mobile, `AnalyticsWindowSelector`, `StationPicker`), `/stations/[channel]` (hints solo en `title` pasan a texto visible o a un botón "?"; `PickingOverlay`, `WindowCommentsPanel`), `/settings` (autocomplete y `NativeSelect`), `/admin` (motivo del deshabilitado visible, `NativeSelect`), más targets de las páginas públicas.
   - Pros: cada PR se mergea solo y se valida con QA visual del usuario; F1 arregla el 80% del "no usable" en un diff chico; con F2, las fases de pantalla son mayormente de consumo y no de invención.
   - Cons: 9 PRs; la app queda heterogénea entre fases; F2 cambia el tamaño de TODOS los botones en táctil de una vez (ver Risks).
   - Effort: Medio en total; F1 Bajo.
2. **Fases horizontales por anti-patrón** (todos los targets, después todos los `dvh`, después todas las hojas):
   - Pros: consistencia por regla.
   - Cons: cada PR toca 15+ archivos, el QA visual es por pantalla y no por regla, y el riesgo de regresión es más alto.
   - Effort: Medio-Alto.
3. **Big-bang con layout mobile separado** (bottom tab bar, shell distinto bajo 768 px):
   - Pros: la UX más "nativa".
   - Cons: duplica el shell; sobre-ingeniería para el estado actual. Se puede evaluar DESPUÉS de F1-F2 junto con la PWA.
   - Effort: Alto.

### Recommendation

Approach 1. **F1 es chica y de impacto máximo**: 3-4 archivos y la prueba ya demostró que vuelve a 360. Mergearla sola y re-medir todas las rutas antes de planificar en detalle el resto, porque varios síntomas de la auditoría (la etiqueta de `/`, el 541 de `/spectrograms`, botones del header "perdidos") son consecuencia del header y pueden desaparecer o cambiar.

Verificación por fase:
- Un script Playwright 360×780 (`channel:'chrome'`, comparar `scrollWidth` contra 360 y contar targets <44 px) contra prod después de cada merge, más el QA visual del usuario.
- Los unit tests (jsdom, sin layout) solo pueden afirmar clases declaradas (`min-w-0`, `size-11`, `side="bottom"`), no que algo entre en pantalla.
- Para medir rutas autenticadas hace falta la **cuenta QA** pendiente del backlog. Hasta entonces solo `/globe` y las rutas públicas son medibles en prod.

**Fuera de alcance**: PWA (manifest, íconos, service worker, push, geolocalización) va en un change posterior. Depende de F1 (sobre todo de `viewport-fit=cover` y safe-area).

### Risks

- **Sin cuenta QA no hay medición real de rutas autenticadas**: el inventario de `/analytics`, `/stations/[channel]` y `/admin` es estático.
- **El ancho depende de datos**: el nombre del área cambia el desborde (489→565). Un test con "Área por defecto" puede dar verde y fallar con un área larga. La prueba debe usar el nombre más largo.
- **Cambiar dropdowns del header por hojas en mobile** toca anclas del tour de onboarding (`data-tour-id="area-selector"`) y tests existentes que abren con Radix (`mouseDown`, ver memoria de Radix).
- **Agrandar `SidebarTrigger`/`Button` globalmente** puede romper densidad en desktop: hacerlo con variantes responsive (`size-11 md:size-8`), no cambiando `icon-sm`.
- **UserWay** (widget de terceros, 32×32) no es controlable; documentarlo como excepción o configurar su tamaño si el script lo permite.
- `useIsMobile` arranca `undefined` en SSR: un wrapper `Dropdown↔Sheet` puede parpadear o desajustar la hidratación. Preferir CSS (`md:hidden`) cuando alcance.

### Ready for Proposal

Sí. Recomendación al usuario: aprobar la división en fases y arrancar por F1 (shell), que tiene causa raíz probada. Decisiones de producto ya tomadas: el rótulo "Estación de monitoreo" se oculta solo en mobile; el banner "Colaborar" queda compacto, en una línea y descartable en mobile, persistido en `localStorage`.

---

## Relevamiento a nivel componente (tablas, filtros, botones, formularios, overlays)

Pedido del usuario: "relevá también tablas/filtros/botones/formularios, todo que sea super mobile native". Es un análisis estático de `dashboard/app` y `dashboard/components` (sin `components/ui` ni tests), más una verificación del CSS servido en producción. **No se corrió Playwright**: sin cuenta QA, las pantallas con estos componentes no renderizan, y las rutas públicas ya estaban medidas en la sección anterior. Los scripts de conteo quedaron en el scratchpad de la sesión.

### Hallazgo transversal: las primitivas usan sintaxis de Tailwind v4 y el proyecto corre Tailwind 3.4

`package.json` declara `tailwindcss ^3.4.17` y `tailwind.config.ts` no tiene plugins (`plugins: []`). Las primitivas shadcn de `components/ui` vienen escritas con sintaxis de v4. Se bajó el CSS de producción (`/login`, 98 KB) y se buscó cada clase:

| Clase (de `ui/button.tsx`, `ui/sheet.tsx`, `ui/dialog.tsx`) | En el CSS de prod |
|---|---|
| `focus-visible:ring-3` | **AUSENTE** |
| `data-open:animate-in` / `data-closed:*` | **AUSENTE** |
| `in-data-[slot=button-group]:*`, `has-data-[icon=...]:*`, `not-aria-[haspopup]:*` | **AUSENTE** |
| `data-[side=bottom]:inset-x-0`, `aria-expanded:bg-muted`, `size-7`, `h-8`, `min-h-11` | presentes |

Consecuencias: (1) **el `Button` no tiene anillo de foco visible** con teclado (falla WCAG 2.4.7) porque `ring-3` no existe en v3. Lo que queda es el cambio de `border-ring`, que en variantes `ghost` con borde transparente apenas se nota. (2) Las animaciones de entrada y salida de `Sheet`/`Dialog` no corren. (3) Cualquier variante nueva que se escriba copiando el estilo de estas primitivas **va a fallar en silencio**. Por eso F2 tiene que escribir en sintaxis v3 (`ring-[3px]`, `data-[state=open]:`, `[@media(pointer:coarse)]:`) y verificar contra el CSS compilado, no a ojo.

### 1. Tablas y listas

Hay **una sola `<table>`** en toda la app. El resto ya son listas.

| Componente | file:line | Columnas | Comportamiento en 360 | Patrón nativo recomendado |
|---|---|---|---|---|
| `TremorPanel` (episodios de tremor) | `components/analytics/TremorPanel.tsx:243-244` | **7** (inicio, fin, duración, razón media, banda, signo FI, razón de onset) | `overflow-x-auto`: scroll horizontal dentro de la tarjeta, sin pista visual de que hay más columnas | En `max-md:`, lista de tarjetas: inicio–fin y duración como línea primaria, y razón/banda/FI/onset como `dl` de 2 columnas abajo. En `md:` se mantiene la tabla. No se justifica una columna fija: es un registro de episodios, no una matriz que se compare en horizontal |
| `EventsTable` | `components/EventsTable.tsx:291-371` | lista estilo USGS (magnitud + lugar + fecha·profundidad) | **Ya es mobile-first** (el comentario de `:276` lo dice) | Mantener. Corregir: filas `div role="row"` con `onClick` y **sin `tabIndex` ni manejo de teclado**, sin un `role="grid"`/`table` que las contenga (`:296-305`), así que con teclado no se puede elegir un evento; el estado "revisado/sentido" solo vive en `title` (`:339,:344`), invisible al tacto; paginación con botones de ~26 px (`:391-410`); menú de columnas armado a mano con `w-56` (`:202-237`). Recomendado: la fila es un `<button>` (o `<a>`) a ancho completo y en mobile el tap abre el detalle en hoja inferior; el estado es un ícono con texto `sr-only` y una etiqueta visible en el detalle |
| `UsersPanel` | `components/admin/UsersPanel.tsx:423` (`li flex flex-wrap`) | — | Ya apila por `flex-wrap`; el `<select>` de rol mide `h-8 w-36 text-xs` (`:444-451`) | Tarjeta: email (línea 1), rol y estado (línea 2), acciones en fila de 44 px. Reemplazar el select por `NativeSelect` |
| `InvitationsPanel` | `components/admin/InvitationsPanel.tsx:530` | — | Igual que arriba | Igual |
| `BetaSignupsPanel` | `components/admin/BetaSignupsPanel.tsx:117` | — | Ya hace `truncate` con `min-w-0` | OK, solo revisar targets |
| `FeedbackBoard` (kanban) | ver la sección anterior | 5 columnas | — | Ya está en la fase de `/feedback` |

**Conclusión**: no conviene crear una primitiva `ResponsiveTable`. Hay una sola tabla real, y un patrón genérico de tabla a tarjetas para un único consumidor es abstracción sin retorno. Se resuelve como caso puntual con `hidden md:table` y una lista `md:hidden`, o con un solo render que use `max-md:block` sobre `tr`/`td`.

### 2. Filtros, búsquedas y selectores

| Superficie | file:line | Problema en 360 | Patrón recomendado |
|---|---|---|---|
| `EventFiltersBar` (en `EventsTable`, que se usa en `/`, `/explore` y `/analytics`) | `components/EventFiltersBar.tsx:102-277` | La búsqueda tiene `min-w-[200px]` (`:104`); "Más filtros" despliega en línea magnitud (2 inputs `w-20`), 6 botones de período `sm` (28 px), chips de fuente (`Badge`, ~20 px de alto) y un checkbox de 16 px; empuja la lista hacia abajo | **Consumidor principal de `FilterSheet`**: búsqueda a ancho completo + botón "Filtros (n)" → hoja inferior con controles a ancho completo, período como segmented control de 44 px y pie fijo "Ver N eventos / Limpiar". Los filtros activos se muestran como chips removibles debajo de la búsqueda. Hoy los filtros se aplican en vivo, así que conviene mantenerlo: el botón del pie solo cierra la hoja y muestra el conteo, sin estado borrador que sincronizar |
| `FilterPanel` (`/explore`) | `components/FilterPanel.tsx:90-280` | `max-h-[calc(100vh-200px)]` (`:90`); inputs `number` en `grid-cols-2`; **ningún `<label>` tiene `htmlFor`** (`:157-250`, 7 controles sin asociar); los 4 de lat/lon son `text-sm` | `FilterSheet`. Ojo con lat/lon: en iOS `inputMode="decimal"` **no trae el signo menos**, así que para coordenadas negativas va `type="text"` con `inputMode="text"` o `pattern`, o bien `type="number"` sin `inputMode` |
| `AnalyticsWindowSelector` | `components/analytics/AnalyticsWindowSelector.tsx:40-60` | Segmented control `inline-flex` de botones chicos; usa `gray-*` hardcodeado | Segmented de 44 px que hace scroll horizontal con snap si no entra |
| `StationPicker` (`/analytics`) | `components/analytics/StationPicker.tsx:104` | `type="search"` `text-sm` (dispara el zoom de iOS) | 16 px, `enterKeyHint="search"`; en mobile, la lista de resultados en hoja |
| `StationSearch` (`/stations`) | `components/StationSearch.tsx:155` | `text-sm` | 16 px, `enterKeyHint="search"` |
| `StationQuickSearch` (header) | `components/StationQuickSearch.tsx:77,90` | Dropdown `w-72` + input `text-sm` | Ya está en F3 (`ResponsiveMenu`) + 16 px |
| `AreaSelector` (header) | `components/AreaSelector.tsx:155,174` | Dropdown `w-[18rem]` + buscador `text-sm` | F3 |
| Selector de columnas de `/spectrograms` | `app/(app)/spectrograms/page.tsx:235` | `<select>` sin etiqueta, `text-sm`, sin borde | `NativeSelect` con `aria-label`; capado en mobile (F5) |
| Buscadores del modal "agregar" de `/spectrograms` | `app/(app)/spectrograms/page.tsx:327,364` | Solo `placeholder`, sin etiqueta; autocomplete armado a mano (`:339`) | Etiqueta (`sr-only` sirve), `type="search"`, `enterKeyHint="search"` |
| Opciones del broadcast del globo | `components/GlobeBroadcastOverlay.tsx:947-1023` | Checkboxes + `<select>` `text-xs` (`:991`) en un panel `w-80` | Hoja inferior (F6) |
| Controles de `/stations/[channel]` | `app/(app)/stations/[channel]/page.tsx:461-496,672` | Dos `range` y checkboxes; la explicación de cada uno vive solo en `title` | `FilterSheet` o sección plegable; hint visible |

`FilterSheet` **sí paga**: tiene 4 consumidores claros (`EventFiltersBar`, `FilterPanel`, el broadcast del globo y los controles de estación), y `EventFiltersBar` solo ya cubre 3 rutas.

### 3. Botones

**Conteo**: 143 botones en total, 49 `<Button>` de la primitiva y 94 `<button>` crudos.

- **Ningún tamaño de `ui/button.tsx` llega a 44 px**: `default` mide 32 (`h-8`), `xs` 24, `sm` 28, `lg` 36, `icon` 32, `icon-xs` 24, `icon-sm` 28 e `icon-lg` 36. O sea, **los 49 `<Button>` están por debajo de 44 px** (39 sin `size`, es decir `default` de 32; 18 `sm`; 3 `lg`; 1 `icon-sm`). Más usos de `sm`: `admin/UsersPanel` 4, `admin/InvitationsPanel` 3, `EventFiltersBar` 3, `feedback/*` 5.
- De los 94 crudos, solo los de `WallBuilder`, `admin/*`, `login`, `invite`, `landing/*`, `GlobeEventPanel`, `WallManager` y `SpectrogramViewReal` declaran `min-h-11`/`size-11`. **El precedente que ya funciona es `WallBuilder.tsx:91`**: `const TAP = 'inline-flex min-h-11 min-w-11 ... [@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8'`. Es mobile-first, la variante arbitraria compila en 3.4 y `min-h-11` está en el CSS de prod.
- Peores casos de botones crudos: `SortableSpectrogramCard.tsx:164,183,192` (`p-1` + ícono de 12 px ≈ 20 px, y además solo con hover); paginación de `EventsTable.tsx:391,404`; `NotificationBell` (5), `WindowCommentsPanel` (6), `GlobeBroadcastOverlay` (9), `stations/[channel]/page.tsx` (4).
- **Botones de solo ícono sin nombre accesible** (solo `title`, que con tacto no se ve y que los lectores de pantalla no anuncian de forma consistente): `AdvancedSeismicMap.tsx:686`, `SortableSpectrogramCard.tsx:180` (asa de arrastre) y `:190` (eliminar). Los otros 140 tienen texto, `aria-label` o `sr-only`.

**Fix sistémico en la primitiva, con alternativas:**

| Opción | Cómo | Pros | Contras |
|---|---|---|---|
| **A. Tamaño visible por tipo de puntero** (recomendada) | En `buttonVariants`, cada tamaño queda en 44 px con puntero grueso y conserva el actual con puntero fino: `min-h-11 [@media(pointer:fine)]:min-h-0` sobre `h-8`, y para `icon-*` `min-w-11 min-h-11` con la reversión fina. Mismo molde que `WallBuilder.TAP` | Un solo archivo arregla 49 call sites; el escritorio con mouse no cambia de densidad; usa media queries y no `useIsMobile` (sin problemas de SSR); hay precedente en el repo | En táctil, las barras densas (header, toolbars de espectrograma, paginación) crecen y pueden desbordar: hay que re-medir cada pantalla. Las tablets con mouse quedan densas, lo cual es correcto |
| B. Área de toque invisible con pseudo-elemento | `relative after:absolute after:-inset-2 after:content-['']` en `pointer:coarse` | No cambia el layout visual | Si dos botones están a menos de 44 px, las áreas **se superponen** y el tap va al último en el DOM; un ancestro con `overflow-hidden` las recorta (hay varios: tarjetas, `EventsTable`); choca con cualquier `after:` que ya use un call site. Sirve solo para íconos aislados |
| C. Edición por call site | `className="size-11 md:size-8"` en cada uso | Control fino | 143 ediciones; deriva garantizada, porque el próximo botón vuelve a nacer chico |
| D. Tamaños nuevos (`touch`, `icon-touch`) | Variantes nuevas, opt-in | No rompe nada existente | Igual que C: hay que migrar cada uso, y el default sigue mal |

Recomendación: **A** para `<Button>`, y que los `<button>` crudos con estilo propio migren a `<Button>` o adopten la constante `TAP` cuando su pantalla entre en fase. B solo como excepción documentada para íconos dentro de canvas o mapas, donde el layout no admite crecer.

### 4. Formularios

9 `<form>`: `invite/[token]/page.tsx:314`, `login/page.tsx:186,236`, `settings/ProfileSection.tsx:154`, `settings/TwoFactorSection.tsx:158`, `WindowCommentsPanel.tsx:186`, `feedback/FeedbackWidget.tsx:266`, `landing/LandingFooter.tsx:139` y `admin/InvitationsPanel.tsx:321`. Hay unos 45 campos de texto o select.

**Tamaño de fuente < 16 px (zoom automático de iOS al enfocar)**. `ui/input.tsx` está bien (`text-base md:text-sm`) y los dos textareas de feedback también. Los que fallan son crudos con `text-sm`/`text-xs` explícito, **19 confirmados**:
`AreaSelector.tsx:174`, `StationQuickSearch.tsx:90`, `StationSearch.tsx:155`, `analytics/StationPicker.tsx:104`, `PickingOverlay.tsx:246`, `WindowCommentsPanel.tsx:187`, `WallBuilder.tsx:331` (xs) y `:821`, `WallManager.tsx:244`, `FilterPanel.tsx:212,223,234,245`, `GlobeBroadcastOverlay.tsx:991` (xs), `spectrograms/page.tsx:235`, `admin/InvitationsPanel.tsx:342,364`, `admin/UsersPanel.tsx:444` (xs) y `settings/ProfileSection.tsx:207`. Otros ~6 heredan el tamaño del contenedor y hay que verificarlos en vivo: `spectrograms/page.tsx:327,364`, `FilterPanel.tsx:163,173,189` y `GlobeBroadcastOverlay.tsx:985`.

**Atributos:**
- `enterKeyHint`: **0 usos** en toda la app. Corresponde `search` en los 6 buscadores, `send` en `WindowCommentsPanel` y en el formulario de feedback, y `go` o `done` en login, invite y 2FA.
- `autoComplete`: bien en login (`email`, `current-password`, `one-time-code`), invite (`new-password`), 2FA (`one-time-code` + `inputMode="numeric"`) y onboarding (`name`). **Faltan** en `ProfileSection.tsx:159,174` (`given-name`/`family-name` o `name`) y `:189` (`type="tel"` sin `autoComplete="tel"`). En `InvitationsPanel.tsx:326` conviene `autoComplete="off"` porque es el email de un tercero.
- `type`/`inputMode`: magnitud OK (`number` + `decimal`). Coordenadas: ver la advertencia de iOS sobre el signo menos.

**Etiquetas**: sin asociación en `FilterPanel.tsx:157-250` (todos), `spectrograms/page.tsx:235,327,364` y `WallBuilder.tsx:821` (solo `placeholder`). `settings/DangerZoneSection.tsx:99` también parece tener solo `placeholder` y falta confirmarlo.

**Pie fijo / teclado**: ningún formulario tiene submit fijo ni contempla el teclado virtual. La forma más simple es la hoja inferior de F2: `max-h-[90dvh]`, cuerpo con `overflow-y-auto` y pie `sticky bottom-0` con `pb-safe`. Con `dvh`, el pie sube con el teclado en iOS ≥ 16 y en Chrome Android. Los formularios de página (login, invite, settings) son cortos y no necesitan pie fijo, alcanza con que el botón sea de ancho completo en mobile.

**Fechas**: no hay pickers de fecha. `EventFiltersBar` reemplazó a propósito `type="date"` por botones de período (comentario de `:219-223`), una decisión correcta que hay que mantener.

**Primitivas faltantes**: no existen `Textarea` ni `Select`. Hay 2 copias de `TEXTAREA_CLASS` (`FeedbackWidget.tsx:71`, `FeedbackCardDetail.tsx:42`) y unos 8 `<select>` crudos con clases distintas, por lo que conviene crear `ui/textarea.tsx` y `ui/native-select.tsx`. Se recomienda un `<select>` **nativo** y no un Radix Select: en mobile, el selector del sistema operativo ES el patrón nativo.

### 5. Overlays: Dialog, DropdownMenu, Tooltip y hover

| Primitiva | Usos (file:line) | Recomendación |
|---|---|---|
| `DialogContent` (4) | `OnboardingWizard.tsx:136`, `FeedbackWidget.tsx:246`, `FeedbackCardDetail.tsx:95` (lightbox) y `:241` | Hoja inferior en mobile **solo con CSS** en `ui/dialog.tsx` (`max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:translate-x-0 max-md:translate-y-0 max-md:max-w-none max-md:rounded-b-none max-h-[90dvh] overflow-y-auto pb-safe`). Es un solo Radix root, así que no hay problema de hidratación. El lightbox (`:95`) se excluye: es imagen y va a pantalla completa |
| `AlertDialogContent` (4) | `DangerZoneSection.tsx:87`, `InvitationsPanel.tsx:570`, `UsersPanel.tsx:337,546` | Mismo tratamiento CSS; las confirmaciones como hoja inferior con botones de ancho completo apilados son el patrón de iOS y Android |
| `DropdownMenuContent` (8) | header: `AreaSelector:155`, `StationQuickSearch:77`, `NotificationBell:133`, `UserMenu:116`, `LocaleSwitcher:69`; otros: `FeedbackCard:89`, `WallBuilder:682,722` | `ResponsiveMenu`. El contenido del menú **solo se renderiza al abrirlo**, o sea después de hidratar: ahí `useIsMobile` ya tiene valor, así que el trigger es idéntico en SSR y cliente y el cambio Dropdown↔Sheet ocurre recién al abrir. Esto anula el riesgo de hidratación anotado en Risks para este caso puntual. Los de `WallBuilder` ya conviven con su propia hoja: revisar antes de migrarlos |
| Popovers hechos a mano | menú de columnas `EventsTable.tsx:202-237`; autocomplete `spectrograms/page.tsx:339` | El primero, a `ResponsiveMenu` o dentro de `FilterSheet`; el segundo, lista en línea dentro del modal |
| `Tooltip` | `ui/tooltip.tsx` existe pero tiene **0 usos** | No adoptarlo para información esencial: en táctil no hay hover |
| `title=` como tooltip | ~70 usos | Los que llevan **información esencial**: motivo de por qué un rol o acción está deshabilitado en `UsersPanel.tsx:448,487,518,534` (hoy `title` + `sr-only`: el usuario vidente con tacto **no ve nunca** el motivo, así que corresponde texto visible chico debajo del control); hints de `stations/[channel]/page.tsx:461,477,495,633,678` (botón "?" que abre una hoja, o texto de ayuda visible); estado revisado/sentido de `EventsTable.tsx:339,344`. El resto (nombres repetidos, truncados con `title`) es decorativo y puede quedar |
| Revelado por hover | `SortableSpectrogramCard.tsx:164,183,192` (`opacity-0 group-hover:opacity-100`) | Ya está en la fase de `/spectrograms`: visible siempre en `pointer:coarse` (`[@media(hover:none)]:opacity-100`) |

### 6. ¿Qué primitivas compartidas conviene crear?

| Primitiva | Consumidores | ¿Vale? | Mecanismo |
|---|---|---|---|
| `Button` táctil (opción A) | 49 directos + migración gradual de crudos | **Sí**, máximo retorno por línea | CSS `pointer:` |
| `DialogContent`/`AlertDialogContent` como hoja en mobile | 7 (sin el lightbox) | **Sí**, todos de golpe sin tocar call sites | CSS `max-md:` |
| `ResponsiveMenu` (Dropdown↔Sheet) | 6-8 | **Sí** | `useIsMobile` al abrir (seguro porque el contenido es post-hidratación) |
| `FilterSheet` | 4 | **Sí** | Sheet + slot de controles + pie fijo; en `md:` renderiza los mismos controles en línea |
| `Textarea`, `NativeSelect` | 2 y ~8 | **Sí**, baratos y matan el zoom de iOS por construcción | CSS |
| `pb-safe` (utilidad) | 2 hoy (`GlobeEventPanel.tsx:148`, `WallBuilder.tsx:746`) + todas las hojas nuevas | Sí | `@layer utilities` en `globals.css` |
| `ResponsiveTable` | 1 | **No**, caso puntual en `TremorPanel` | — |

Regla: CSS (`max-md:`, `[@media(pointer:coarse)]`, `[@media(hover:none)]`) siempre que el mismo DOM sirva para los dos tamaños. `useIsMobile` solo cuando hay que cambiar de componente Radix, y solo dentro de contenido que se monta al abrir.

### Riesgos adicionales de esta parte

- **Sintaxis v4 inerte**: cualquier clase nueva copiada del estilo de `components/ui` puede no generar CSS. La verificación de F2 tiene que inspeccionar el CSS compilado (o el de prod, como se hizo acá), no confiar en el código. Es un bug de a11y preexistente (sin anillo de foco) que se arregla de paso, y conviene avisarlo en el PR.
- **Opción A agranda todos los botones en táctil a la vez**: puede reabrir desbordes en barras densas (header, toolbars de espectrograma, paginación). Mergear F2 inmediatamente después de F1 y re-medir con el script de 360.
- **Los tests de jsdom no ven media queries**: `pointer:coarse` y `max-md:` no son observables en unit tests. Solo se puede afirmar que la clase está declarada (ver memoria "jsdom no hace layout").
- **`DialogContent` como hoja por CSS** cambia la geometría de los 7 diálogos a la vez: el onboarding y las confirmaciones de admin necesitan QA visual.
- **Pasar filtros a una hoja** cambia el descubrimiento: si el usuario no ve que hay filtros activos, cree que faltan datos. Los chips de filtros activos y el contador en el botón son obligatorios, no un adorno.
- **Coordenadas en iOS**: `inputMode="decimal"` no trae el signo menos, así que un lat/lon negativo queda imposible de tipear.
