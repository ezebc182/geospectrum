# Proposal: Toda la app mobile-first y con UX nativa en 360 px

## Intent

El usuario declaró que la app **no es usable en el celular** (backlog beta dic-2026) y fijó la regla: toda la app mobile-first con UX nativa. Eso significa 360 px de ancho, áreas táctiles ≥ 44 px, nada que dependa de hover, hojas desde abajo, `dvh` y safe-area. Incluye tablas, filtros, botones y formularios ("todo super mobile native").

La exploración (`exploration.md`) encontró la causa raíz con evidencia de producción. **No es un contenedor de ancho fijo: es el `<header>` del shell.** Sus dos grupos flex no tienen `min-w-0`, y el trigger de `AreaSelector` aporta el nombre entero del área como min-content, así que el `truncate` no recorta nada. El header mide entre 489 y 565 px **según el nombre del área activa**. Chrome agranda el layout viewport a ese ancho y todo `w-full` de la app se maqueta ahí, por eso todas las rutas autenticadas medían lo mismo. En la prueba con Playwright, agregar `min-w-0` y ocultar el rótulo devolvió el documento a 360.

Sobre esa causa raíz hay un hallazgo transversal: **las primitivas de `components/ui` están escritas con sintaxis de Tailwind v4 y el proyecto corre 3.4**. `focus-visible:ring-3`, `data-open:*`, `in-data-*`, `has-data-*` y `not-aria-*` **no generan CSS** (verificado contra el CSS servido en prod). El resultado es que `Button` no tiene anillo de foco (falla WCAG 2.4.7), que `Sheet` y `Dialog` no animan, y que toda clase nueva copiada de ese estilo falla en silencio. Además, **ningún tamaño de `Button` llega a 44 px** (el `default` mide 32).

De paso se suma el **kit PWA del usuario** (íconos, favicons, apple-touch-icon, manifest y lockup). La app hoy no tiene favicon y su `metadata` está en inglés y con un nombre viejo ("GeoSpectrum Dashboard").

## Scope

### In Scope

Una fase por PR, mergeadas en orden. Cada merge es un deploy a prod.

**F1: shell + kit PWA (desbloquea todo)**
- `min-w-0` en los dos grupos del header (`app/(app)/layout.tsx:36-53`), en `AreaHeader` y en el trigger de `AreaSelector`, para que el `truncate` corte de verdad.
- Rótulo "Estación de monitoreo" con `hidden sm:inline`, oculto **solo en mobile** (decisión del usuario).
- `SidebarTrigger` y botones del header a ≥ 44 px con puntero grueso y la densidad actual con puntero fino.
- `export const viewport` en `app/layout.tsx` con `viewportFit: 'cover'` y `themeColor`, más safe-area (`env(safe-area-inset-*)`) en el header.
- Banner "Colaborar" (`SupportBanner`) compacto, de una línea y descartable en mobile. El descarte se persiste en `localStorage` (decisión del usuario).
- **Kit PWA**:
  - Copiar a `dashboard/public/` los íconos (72-512), los favicons 16/32/48, `favicon.ico`, `apple-touch-icon` y `lockups/logo-horizontal.png`.
  - **Dos manifests, uno en español y otro en inglés**, que sigan el locale de la app (cookie `NEXT_LOCALE` → Accept-Language → `es`, la misma cascada de `i18n/request.ts`). Se eligen en `generateMetadata` del layout raíz con `getLocale()`: `/manifest.es.webmanifest` o `/manifest.en.webmanifest`. Usar dos URLs distintas evita que el CDN cachee un idioma para todos. Llevan `name`/`short_name` `GeoSpectrum`, `description` traducida, `lang`, `start_url: "/"`, `display: "standalone"`, `theme_color: "#0A2540"` y `background_color: "#ffffff"`.
  - **Íconos maskable dedicados** (`icon-maskable-192.png`, `icon-maskable-512.png`) generados desde `icon-512` con padding de zona segura (el globo dentro del círculo del 80% central), con `purpose: "maskable"`. Los íconos del kit quedan como `purpose: "any"`. Motivo: el globo del kit ocupa ~88% del lienzo, así que la máscara de Android le corta el borde. El `"any maskable"` del manifest del kit se corrige.
  - `metadata` del layout raíz: `icons` (favicons + apple-touch-icon), `manifest`, `appleWebApp` y `title`/`description` traducidos con `GeoSpectrum` (regla de `openspec/specs/product-branding`).
  - **El `matcher` de `middleware.ts` tiene que exceptuar estos assets.** Hoy solo exceptúa `favicon.ico`, `textures` y `geo`: sin sesión, `/manifest.*.webmanifest`, `/icons/*` y `/favicons/*` redirigirían a `/login` y el navegador recibiría HTML en vez del manifest.

**F2: primitivas mobile (sin tocar pantallas)**
- **Reescribir en sintaxis v3** las clases v4 inertes de `button`, `input`, `dialog`, `alert-dialog`, `sheet` y `dropdown-menu`: `ring-[3px]`, `data-[state=open]:`, `group-data-[...]`/`[&:has(...)]`, etc. Se verifica contra el CSS compilado, no leyendo el código. Esto arregla el anillo de foco ausente (a11y preexistente).
- `Button` táctil por tipo de puntero (opción A de la exploración): 44 px con `pointer:coarse` y el tamaño actual con `pointer:fine`. Sigue el molde ya probado de `WallBuilder.tsx:91` (`TAP`) y arregla los 49 call sites de una vez.
- `DialogContent`/`AlertDialogContent` como hoja inferior en `max-md:`, **solo con CSS**, con `max-h-[90dvh]`, scroll interno y pie seguro. El lightbox de `FeedbackCardDetail` queda excluido.
- Nuevas: `ui/textarea.tsx` y `ui/native-select.tsx` (`text-base md:text-sm` y `min-h-11`, que matan el zoom de iOS por construcción). `ResponsiveMenu`, que tiene la API de `DropdownMenu` y en mobile abre un `Sheet` inferior, con `useIsMobile` evaluado al abrir porque el contenido es post-hidratación. `FilterSheet` (búsqueda + "Filtros (n)" + hoja con pie fijo; en `md:` los controles van en línea). Utilidad `pb-safe` en `globals.css` que reemplace los dos strings copiados (`GlobeEventPanel.tsx:148`, `WallBuilder.tsx:746`).

**F3-F9: pantallas (consumo de F2)**
- **F3, header**: `AreaSelector`, `StationQuickSearch`, `LocaleSwitcher`, `NotificationBell` y `UserMenu` pasan a `ResponsiveMenu`; buscadores a 16 px con `enterKeyHint="search"`; se conserva `data-tour-id`.
- **F4, `/` y `EventsTable`**: mapa a todo ancho y eventos apilados o en hoja; `dvh` en vez de `100vh`; `EventFiltersBar` sobre `FilterSheet` con chips de filtros activos (arregla también `/explore` y `/analytics`); filas como `<button>` operables por teclado; estado revisado/sentido visible y no solo en `title`; paginación y menú de columnas a ≥ 44 px.
- **F5, `/spectrograms` (tarjetas)**: grilla `grid-cols-1 sm:grid-cols-2 …` con el selector de columnas capado en mobile; controles visibles sin hover (`[@media(hover:none)]:opacity-100`) y ≥ 44 px; nombre accesible en los 3 botones de solo ícono; buscadores del modal con etiqueta.
- **F6, `/globe`**: los dos `aside` absolutos del HUD pasan a hoja inferior o pestañas en mobile; opciones del broadcast dentro de `FilterSheet`.
- **F7, `/feedback`**: carrusel `snap-x` con columnas de `85vw` (molde `WallBuilder.tsx:465`); "Mover a" sobre `ResponsiveMenu`.
- **F8, `/explore`**: `FilterPanel` sobre `FilterSheet`, con `<label htmlFor>` en los 7 controles y lat/lon que admitan el signo menos en iOS (no `inputMode="decimal"`).
- **F9, el resto**:
  - `/analytics`: `TremorPanel` como lista de tarjetas en `max-md:` (caso puntual, **sin** primitiva `ResponsiveTable`), `AnalyticsWindowSelector` y `StationPicker`.
  - `/stations/[channel]`: hints que hoy viven en `title` pasan a texto visible o a un botón "?"; `PickingOverlay` y `WindowCommentsPanel`.
  - `/settings`: `autoComplete` faltantes y `NativeSelect`.
  - `/admin`: motivo visible del deshabilitado y `NativeSelect`.
  - Targets de `/landing`, `/login` e `/invite` (sin tocar la lógica de auth).
- Transversal en todas: los 19 inputs con `text-sm`/`text-xs` pasan a ≥ 16 px en mobile; `enterKeyHint` donde corresponda (hoy hay 0 usos).

### Out of Scope

- **Service worker, offline, push y geolocalización**: van en un change PWA posterior, que depende de F1 (manifest, `viewport-fit`, safe-area). Sin service worker la app es instalable en Android/Chrome según el navegador, pero **no se promete instalabilidad** como criterio de este change.
- ~~Layout mobile separado (bottom tab bar, shell distinto): se evalúa después de F2 junto con la PWA.~~ **Superado (decisión del usuario, 2026-12-07)**: la barra de navegación inferior entra en el alcance como fase F2b (debajo de `md`: 4 pestañas + "Más", sin sidebar ni ☰). Escritorio sin cambios. Ver design "F2b" y tasks "F2b".
- Primitiva `ResponsiveTable`: hay una sola `<table>` real.
- Cambios de backend, de contrato de API o de esquema.
- `dashboard/app/login` y la auth de `src/main.py`: otro agente trabaja ahí (Turnstile). F9 solo toca tamaños de targets en `/login` **después** de que ese trabajo esté mergeado.
- El widget UserWay (32×32, de terceros): queda como excepción documentada a la regla de 44 px.
- Commitear `geospectrum-pwa-kit.zip` (raíz del repo): **no se versiona**; solo se copian los archivos extraídos.

## Approach

Fases verticales por superficie: shell primero, primitivas después, pantallas al final (Approach 1 de la exploración). F1 es chica y tiene causa raíz probada. Cuando se mergee F1, **se re-mide cada ruta** antes de detallar F4-F9, porque varios síntomas de la auditoría (el 541 de `/spectrograms`, botones "perdidos" del header) pueden ser solo efectos del header.

Reglas técnicas:
1. **CSS antes que JS**: `max-md:`, `[@media(pointer:coarse)]`, `[@media(hover:none)]` siempre que el mismo DOM sirva para los dos tamaños. `useIsMobile` solo para cambiar de componente Radix, y solo dentro de contenido que se monta al abrir (sin riesgo de hidratación).
2. **Solo sintaxis Tailwind 3.4.** Cada PR que agrega clases arbitrarias o variantes verifica que aparezcan en el CSS compilado.
3. **Reutilizar**: `components/ui/sheet.tsx` (`side="bottom"`), el molde `TAP` y el carrusel de `WallBuilder`, y `useIsMobile`. No se agregan dependencias.
4. **i18n**: todo texto nuevo va con claves en `messages/es.json` y `en.json`; el usuario se trata de usted.

Verificación por fase:
- Script Playwright 360×780 (`isMobile`, `hasTouch`) **contra prod** después de cada merge: `document.documentElement.scrollWidth`, conteo de targets < 44 px y captura.
- QA visual del usuario con URL exacta y qué mirar.
- Los unit tests (jsdom no hace layout) **solo afirman clases declaradas** (`min-w-0`, `hidden sm:inline`, `side="bottom"`) y la lógica (descarte del banner en `localStorage`, elección del manifest por locale). Se verifican por mutación.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `dashboard/app/layout.tsx` | Modified | `viewport` export, `generateMetadata` con manifest por locale, íconos, `appleWebApp`, título/descripción traducidos (F1) |
| `dashboard/app/(app)/layout.tsx` | Modified | `min-w-0` en grupos del header, safe-area, targets (F1) |
| `dashboard/middleware.ts` | Modified | `matcher` exceptúa manifests, `icons/`, `favicons/`, `lockups/`, `apple-touch-icon` (F1) |
| `dashboard/public/` | New | Íconos, favicons, `favicon.ico`, lockup, `manifest.es.webmanifest`, `manifest.en.webmanifest`, íconos maskable (F1) |
| `dashboard/components/AreaHeader.tsx`, `AreaSelector.tsx`, `SupportBanner.tsx` | Modified | `min-w-0`, rótulo oculto en mobile, banner compacto y descartable (F1) |
| `dashboard/components/ui/{button,input,dialog,alert-dialog,sheet,dropdown-menu}.tsx` | Modified | Clases v4 → v3, `Button` táctil, diálogo como hoja en mobile (F2) |
| `dashboard/components/ui/{textarea,native-select,responsive-menu,filter-sheet}.tsx` | New | Primitivas mobile (F2) |
| `dashboard/app/globals.css` | Modified | Utilidad `pb-safe` (F2) |
| `dashboard/components/{StationQuickSearch,LocaleSwitcher,NotificationBell,UserMenu}.tsx` | Modified | `ResponsiveMenu` (F3) |
| `dashboard/app/(app)/page.tsx`, `components/EventsTable.tsx`, `EventFiltersBar.tsx` | Modified | Layout apilado, `dvh`, `FilterSheet`, filas accesibles (F4) |
| `dashboard/app/(app)/spectrograms/page.tsx`, `components/SortableSpectrogramCard.tsx` | Modified | Grilla responsive, controles sin hover (F5) |
| `dashboard/components/GlobeBroadcastOverlay.tsx` | Modified | HUD en hoja/pestañas (F6) |
| `dashboard/components/feedback/*` | Modified | Carrusel snap, `ResponsiveMenu` (F7) |
| `dashboard/components/FilterPanel.tsx`, `app/(app)/explore/page.tsx` | Modified | `FilterSheet`, labels, lat/lon negativas (F8) |
| `dashboard/components/analytics/*`, `app/(app)/stations/[channel]/*`, `components/settings/*`, `components/admin/*`, `components/landing/*`, `app/invite/*` | Modified | F9 |
| `dashboard/messages/es.json`, `en.json` | Modified | Claves nuevas por fase (banner, manifest, menús, filtros) |
| `src/` (backend) | Sin cambios | — |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| **El ancho depende de datos**: con "Área por defecto" da verde y con un área larga desborda (489 → 565) | High | El script de 360 fuerza el área de **nombre más largo** del catálogo ("Papúa Nueva Guinea y alrededores" o la que sea más larga al medir) |
| Sin cuenta QA no hay medición real de rutas autenticadas: hoy solo `/globe` (anónimo) y las públicas | High | La cuenta QA es prerequisito para dar por verificado F3 en adelante. F1 se valida en `/globe` inyectando las clases reales, como en la exploración, más el QA visual del usuario |
| El `Button` táctil (F2) agranda todos los botones en táctil a la vez y reabre desbordes en barras densas (header, toolbars, paginación) | Med | F2 se mergea inmediatamente después de F1 y se re-mide todo con el script; con puntero fino no cambia la densidad |
| Las clases v3 nuevas también podrían no generar CSS (mismo error que el original) | Med | Cada PR de F2 incluye un chequeo del CSS compilado con las clases críticas (`ring-[3px]`, `[@media(pointer:coarse)]:min-h-11`, `max-md:bottom-0`) |
| `DialogContent` como hoja cambia la geometría de los 7 diálogos a la vez (onboarding, confirmaciones de admin) | Med | QA visual dirigido de esos diálogos en el PR de F2 |
| Manifest/íconos detrás del middleware → redirect a `/login` sin sesión | High si se omite | Exceptuarlos en el `matcher` y verificar con `curl -I` en prod que respondan 200 con `Content-Type` `application/manifest+json`/`image/png`. **No alcanza con el status**: se descarga el body y se compara (lección de CARTO) |
| Manifest en un idioma cacheado para todos | Low | Una URL por idioma; la elección la hace el HTML, que ya es dinámico por locale |
| El maskable generado queda mal recortado o desalineado | Low | Verificar en maskable.app o con una máscara circular del 80%; QA del usuario instalando en Android |
| Pasar filtros a una hoja oculta que hay filtros activos (el usuario cree que faltan datos) | Med | Contador en el botón y chips removibles **obligatorios** en `FilterSheet` |
| `ResponsiveMenu` rompe el tour de onboarding (`data-tour-id`) y los tests que abren Radix con `mouseDown` | Med | Mantener las anclas en el trigger; ajustar los tests en la misma fase |
| Conflicto con el trabajo de Turnstile en `/login` | Low | F1-F8 no tocan `app/login`; los targets de `/login` de F9 se hacen después de ese merge |
| La app queda heterogénea entre fases (mitad nativa, mitad no) | Med | Aceptado; el orden prioriza lo más usado (shell → primitivas → `/` → espectrogramas) |

## Rollback Plan

Cambio solo de frontend: sin migraciones ni cambios de contrato.
- **Por fase**: cada fase es un PR squash, así que el rollback es `git revert <sha>` del squash de esa fase más el redeploy automático de Vercel. Las fases posteriores dependen de F2. Si hay que revertir F2 con F3+ ya mergeadas, se revierte en orden inverso o se re-aplica el fix puntual.
- **Kit PWA**: revertir F1 saca el manifest y los íconos. Un usuario que ya "agregó a inicio" conserva el acceso directo apuntando a `/`, que sigue funcionando. No hay service worker que desregistrar (está fuera de alcance a propósito).
- **Banner**: la clave de `localStorage` es inocua si se revierte (queda huérfana; no hay datos del servidor).
- **Escape fino para F2**: si el `Button` táctil rompe una pantalla puntual, se puede quitar la variante `pointer:coarse` de un solo tamaño sin revertir el resto de F2.

## Dependencies

- Archivos del kit ya extraídos en el scratchpad de la sesión (`.../scratchpad/pwa-kit/geospectrum-pwa-kit/`). Hay que copiarlos al repo en F1; el `.zip` no se versiona.
- Una herramienta local para generar los maskable (ImageMagick/`sips` o `sharp`, que ya viene con Next). No se agrega dependencia al `package.json`.
- **Cuenta QA** (backlog beta) para medir rutas autenticadas desde F3.
- Merge previo del trabajo de Turnstile antes de tocar `/login` en F9.

## Success Criteria

Medidos con Playwright en prod a 360×780 (`isMobile: true`, `hasTouch: true`) con el **área activa de nombre más largo**, más el QA visual del usuario:

- [ ] `document.documentElement.scrollWidth === 360` en **todas** las rutas no-redirect: `/`, `/spectrograms` (Tarjetas y Muro), `/globe`, `/feedback`, `/explore`, `/analytics`, `/stations`, `/stations/[channel]`, `/settings`, `/admin/access`, `/landing`, `/login` e `/invite/[token]`. F1 debe lograrlo como mínimo en `/globe` con sesión simulada.
- [ ] Con `pointer: coarse`, **0 elementos interactivos visibles < 44×44 px** por ruta, salvo excepciones documentadas (UserWay e íconos dentro de canvas/mapa con área ampliada).
- [ ] Con `pointer: fine` (escritorio), la altura del header y de los botones `default` no cambia respecto de hoy (sin regresión de densidad).
- [ ] Ningún control esencial depende de hover: en `hover: none` los controles de `SortableSpectrogramCard` son visibles y los motivos de deshabilitado de admin se leen sin `title`.
- [ ] Todo input de texto, búsqueda o select calcula `font-size ≥ 16px` en 360 px (sin zoom de iOS al enfocar).
- [ ] El header mide una sola línea (alto ≤ 56 px más safe-area) y el rótulo "Estación de monitoreo" está oculto en < 640 px y visible en ≥ 640 px.
- [ ] El banner "Colaborar" ocupa una línea en 360 px; al descartarlo no vuelve tras recargar (`localStorage`).
- [ ] El CSS compilado de prod contiene las clases críticas de F2 (anillo de foco `ring-[3px]`, `[@media(pointer:coarse)]` de `Button`, `max-md:` de `DialogContent`) y el foco por teclado en un `Button` muestra un anillo visible.
- [ ] Los diálogos y menús del header abren como hoja inferior en < 768 px, con su pie dentro de `safe-area-inset-bottom`.
- [ ] Con locale `es`, el `<link rel="manifest">` apunta a `/manifest.es.webmanifest` y su `description`/`lang` está en español; con locale `en`, al inglés. Ambos responden 200 sin sesión con `Content-Type` de manifest (no el HTML de `/login`).
- [ ] Favicon, `apple-touch-icon` e íconos responden 200 sin sesión; el manifest declara íconos `any` (192, 512) y `maskable` dedicados (192, 512) con zona segura; `theme_color` es `#0A2540`.
- [ ] `tsc --noEmit` limpio y vitest verde por fase; los tests nuevos (descarte del banner, manifest por locale, clases declaradas de las primitivas) están verificados por mutación.
