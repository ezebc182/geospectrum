# Tasks: Toda la app mobile-first y con UX nativa en 360 px

Fuentes: `exploration.md`, `proposal.md`, `design.md` (D1-D14) y `specs/dashboard-ui/spec.md` (ya alineada con las decisiones de abajo).

## Decisiones del usuario posteriores al design (vinculantes; pisan al design donde difieren)

- **Q1**: `LocaleSwitcher` se oculta del header por debajo de 640 px. Se verificó que **hoy NO está en el sidebar** (`AppSidebar.tsx` solo tiene el botón de feedback en el pie) y que en Settings existe un selector propio (`settings/ProfileSection.tsx`). Por eso F1 lo agrega al pie del sidebar en mobile (tarea 1.13). Spec: MODIFIED "Selector de idioma en el header y en Settings".
- **Q2**: maskable = los mismos `icon-192.png` e `icon-512.png` del kit (globo en ~67% del lienzo, medido). Sin archivos `icon-maskable-*`.
- **Q3**: `background_color: "#0A2540"` en los dos manifests (es y en). El design D7 dice `#ffffff`: queda superado.
- **Q4**: la auditoría usa la sesión de la cuenta QA (credenciales y email **nunca** en archivos del repo). **Superado (2026-12-07)**: Turnstile rechaza el browser de Playwright aun con `--headed` ("La verificación falló", 403 en `/auth/login`), y es correcto que lo haga. El setup ya no inicia sesión: la persona entra a mano en un Chrome normal con el puerto de depuración y el setup copia la sesión por CDP (ver 0.9). Sin evadir la detección de bots. El `storageState` queda en `dashboard/e2e/.auth/` (ignorado por git). URL de prod: `https://geospectrum.org`.
- **Q5**: los arreglos del sidebar (`data-active:` inerte y demás) van en F2.
- Rótulo "Estación de monitoreo" oculto en mobile; banner "Colaborar" compacto con la clave existente `geospectrum:support-banner-dismissed`.
- **Matcher (spec > design D9)**: la spec exige que la excepción esté anclada al directorio con barra final o al archivo exacto (`/iconsx` y `/manifest-admin` siguen pasando por el middleware). El design proponía prefijos sueltos; se implementa la versión anclada de la spec. `apple-touch-icon` vive en `/icons/apple-touch-icon.png` (cubierto por `/icons/`).

## Convenciones para todo el change

- Tests: `cd dashboard && ./node_modules/.bin/vitest run <archivo>` (NUNCA `npx`). Tipos: `cd dashboard && ./node_modules/.bin/tsc --noEmit`. **NUNCA `next build`** ni levantar el stack local: se prueba en prod después del merge.
- Node del shell es v12: exportar antes el `PATH` del v22.16.0 de nvm.
- TDD donde se puede: RED (correrlo y verlo rojo ANTES de escribir código) → GREEN.
- Mutación: mutar → `git diff --stat` para confirmar que la mutación se aplicó (lección `sd -s` con `\n`) → correr → ver rojo → revertir → ver verde.
- Identificadores en inglés; comentarios y textos en español (usted). Colores solo con tokens del tema.
- Radix en tests: abrir menús con `pointerDown`/`mouseDown` o teclado, no `fireEvent.click`.
- jsdom no hace layout: los `[unit]` afirman clases declaradas, atributos y lógica; anchos y altos solo en `[e2e-prod]`.
- **Una fase = un PR**, mergeable solo. Mergear = deploy a prod (Vercel). El usuario mergea. No tocar `dashboard/app/login/**` ni `src/main.py` hasta que el PR #72 (Turnstile) esté mergeado.

Etiquetas de verificación:
- **[unit]** vitest: clases declaradas, comportamiento, contenido de archivos.
- **[css]** CSS compilado con el `tailwindcss` local (en F1, a mano con el CLI; desde F2, con `components/ui/tailwind-v3.test.ts`).
- **[e2e-prod]** Playwright 360×780 (`isMobile`, `hasTouch`) contra prod después del merge, con el área activa de nombre más largo. `[e2e-prod · fino]` = perfil escritorio 1280×800.
- **[qa-user]** QA visual del usuario: se le pasan URL exacta y qué mirar.

---

## F0: Línea de base (auditoría reutilizable + medición previa) — PR propio, ANTES de F1

- [x] 0.1 `dashboard/.gitignore`: agregar `/e2e/.auth/` y `/test-results/`. Verificar con `git check-ignore -v dashboard/e2e/.auth/qa.json dashboard/test-results/x.png` (las dos ignoradas).
- [x] 0.2 `dashboard/playwright.config.ts`: agregar `testIgnore: 'mobile/**'`. Verificar con `./node_modules/.bin/playwright test --list` que no aparece nada de `e2e/mobile/`.
- [x] 0.3 Crear `dashboard/e2e/mobile/playwright.mobile.config.ts`: `testDir: '.'`, sin `webServer`, `baseURL: process.env.AUDIT_BASE_URL` (falla con mensaje claro si falta; sin URL hardcodeada), `channel: process.env.AUDIT_CHANNEL`, `locale: 'es-AR'`; proyectos `setup` (`/auth\.setup\.ts/`), `audit-mobile` (360×780, `isMobile`, `hasTouch`, `deviceScaleFactor: 3`, `storageState: 'e2e/.auth/qa.json'`, depende de `setup`) y `audit-desktop` (1280×800, sin touch, mismo `storageState`). Con `AUDIT_ANON=1` los proyectos no dependen de `setup` ni usan `storageState`.
- [x] 0.4 Crear `dashboard/e2e/mobile/auth.setup.ts`: si `e2e/.auth/qa.json` existe y `GET /auth/me` con ese estado da 200, lo reutiliza; si no, completa `/login` con `QA_EMAIL`/`QA_PASSWORD` y espera la navegación fuera de `/login` hasta 120 s (tiempo para resolver Turnstile a mano en `--headed`); guarda el `storageState`. Nunca loguea las credenciales ni firma cookies con secretos de prod. Verificar: sin las variables de entorno falla con un mensaje que las nombra.
  - **Reemplazado (2026-12-07)**: el setup ya no completa el formulario ni usa `QA_EMAIL`/`QA_PASSWORD`; copia por CDP (`AUDIT_CDP_URL`, por defecto `http://127.0.0.1:9222`) la sesión que la persona abrió a mano. Ver 0.9.
- [x] 0.5 Crear `dashboard/e2e/mobile/audit-helpers.ts`: `pickLongestArea(page)` (abre `[data-tour-id="area-selector"]`, mide `scrollWidth` de cada `[role=menuitem]` y devuelve el más ancho + el área original), `restoreArea(page, original)`, `measureRoute(page)` → `{ scrollWidth, innerWidth, smallTargets[], smallFonts[], unnamedButtons[] }` con la definición de "target" de la spec (excluye UserWay y `[data-touch-exempt]`).
- [x] 0.6 Crear `dashboard/e2e/mobile/mobile-audit.spec.ts` (proyecto `audit-mobile`): `beforeAll` elige el área más larga, `afterAll` la restaura (persiste en la cuenta QA); recorre `/`, `/spectrograms` (Tarjetas y Muro), `/globe`, `/feedback`, `/explore`, `/analytics`, `/stations`, `/stations/<AUDIT_CHANNEL o primer link>`, `/settings`, `/admin/access`, `/landing`, `/login`, `/invite/<token-invalido>`; por ruta `expect.soft` de `scrollWidth === 360`, 0 targets < 44, 0 fuentes < 16, 0 botones sin nombre; captura en `test-results/mobile-audit/<ruta>.png` y `test-results/mobile-audit/summary.json`. En `AUDIT_ANON=1` solo rutas públicas.
- [x] 0.7 Crear `dashboard/e2e/mobile/desktop-density.spec.ts` (proyecto `audit-desktop`): mide alto del `<header>`, caja de `SidebarTrigger` y altos de un `Button` `default`, `sm` e `icon-sm` en `/` (o `/landing` en anónimo); escribe `test-results/mobile-audit/desktop-density.json`. Con `AUDIT_COMPARE=<archivo>` compara contra ese JSON con ±1 px y falla si difiere.
- [x] 0.8 Autoverificación del auditor [e2e-prod]: correr en anónimo contra prod (`AUDIT_ANON=1 AUDIT_BASE_URL=https://geospectrum.org`). Hoy `/globe` TIENE targets < 44 (p. ej. `SidebarTrigger` de 28 px): si `summary.json` reporta 0 targets chicos en `/globe`, el auditor está ciego y se corrige antes de seguir. Mutación: cambiar el umbral a 0 en `measureRoute` ⇒ reporta 0 ⇒ revertir.
- [ ] 0.9 Medición base [e2e-prod]: primera corrida `--headed --project setup` (la persona resuelve Turnstile), después `audit-mobile` y `audit-desktop` completos. Copiar `summary.json` y `desktop-density.json` a `dashboard/e2e/mobile/baseline/` (versionados: son números, sin datos sensibles; revisar que no contengan email ni cookies).
  - **Parcial (2026-12-07)**: hecha solo la corrida anónima → `baseline/summary.anonymous.json` y `baseline/desktop-density.anonymous.json` (rutas públicas; densidad medida en `/landing`, sin header del shell). Falta la autenticada: la corre la persona y copia los resultados como `baseline/summary.json` y `baseline/desktop-density.json`.
  - **Login por CDP (2026-12-07)**: Turnstile bloquea el `--headed` de Playwright. Pasos, desde `dashboard/` en zsh (macOS), con el Node 22 de nvm en el PATH:
    1. `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=9222 --user-data-dir="$HOME/.cache/geospectrum-audit-chrome"` (perfil SEPARADO y descartable: Chrome 136+ rechaza la depuración remota sobre el perfil por defecto).
    2. En esa ventana, iniciar sesión en `https://geospectrum.org/login` con la cuenta QA, resolviendo Turnstile.
    3. `AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project setup`
    4. `AUDIT_BASE_URL=https://geospectrum.org AUDIT_CHANNEL=chrome ./node_modules/.bin/playwright test -c e2e/mobile/playwright.mobile.config.ts --project audit-mobile --project audit-desktop`
    5. Cerrar ese Chrome: con el puerto 9222 abierto, cualquier proceso local puede controlarlo. `dashboard/e2e/.auth/qa.json` contiene cookies de sesión (ignorado por git): borrarlo al terminar si se desea.
- [ ] 0.10 Cierre F0: commit (`test(e2e): auditoría mobile 360 y línea de base de densidad`) + PR con la tabla de la línea de base por ruta en el cuerpo → el usuario mergea. No hay re-medición: esta ES la base.
  - PR abierto con la base anónima; queda sin tildar hasta sumar la base autenticada (0.9).
  - Desvíos de implementación: el canal de `/stations/<canal>` sale de `AUDIT_STATION` (`AUDIT_CHANNEL` ya es el canal del browser, 0.3); el chequeo de sesión reutilizable navega a `/stations` (el middleware redirige a `/login` sin sesión) en vez de llamar a `/auth/me`, que vive en otro origen; elegir y restaurar el área va en un `try/finally` dentro de un único test en vez de `beforeAll`/`afterAll`; la lógica pura está en `audit-logic.ts` con test de vitest (`vitest.config.ts` ahora excluye solo `e2e/**/*.spec.ts`).

## F1: Shell + kit PWA — PR propio

### Kit PWA y manifests

- [x] 1.1 Assets: si `/private/tmp/claude-501/-Users-ezebc182-work-deshoku-apps-espectro-chechu-seismic-monitor/bf6d4cb7-3a24-4d2a-87ab-9ffb657f3aa0/scratchpad/pwa-kit/geospectrum-pwa-kit/` no existe, extraer `geospectrum-pwa-kit.zip` (raíz del repo) en un directorio nuevo y vacío del scratchpad. Copiar a `dashboard/public/`: `favicon.ico`, `favicons/favicon-{16,32,48}.png`, `icons/icon-{72,96,144,192,384,512}.png`, `icons/apple-touch-icon.png`, `lockups/logo-horizontal.png`. **No** copiar el `manifest.json` del kit. Verificar con `shasum -a 256` que cada copia coincide con el original.
- [x] 1.2 Borrar `geospectrum-pwa-kit.zip` de la raíz del repo (está sin trackear; no se commitea). Verificar con `git status` que ya no aparece.
- [x] 1.3 RED `dashboard/lib/pwa-manifest.test.ts` (`// @vitest-environment node`): los dos `public/manifest.{es,en}.webmanifest` parsean; `name`/`short_name` `GeoSpectrum`, `start_url`/`scope` `/`, `display` `standalone`, `theme_color` y `background_color` `#0A2540`, `lang` correcto, `description` distinta entre idiomas; cada `icons[].src` existe en `public/` y `sharp(...).metadata()` coincide con `sizes`; ningún `purpose` con espacio; hay `maskable` 192 y 512 apuntando a `/icons/icon-192.png` y `/icons/icon-512.png`. Zona segura: con `sharp().raw()`, todo píxel a distancia > 0,40 × lado del centro tiene el color del píxel `0,0` (±8 por canal) y alpha 255, en 192 y 512. Correr: rojo (no existen los manifests).
- [x] 1.4 GREEN `dashboard/public/manifest.es.webmanifest` y `manifest.en.webmanifest` según la spec (íconos `any` para los 6 tamaños + 2 `maskable`, `id: "/"`, `dir: "ltr"`). Verde. Mutación: (a) `background_color` a `#ffffff` ⇒ rojo; (b) un `src` a un archivo inexistente ⇒ rojo; (c) `purpose: "any maskable"` ⇒ rojo. Revertir.

### Middleware

- [x] 1.5 RED `dashboard/middleware.test.ts`: con `new RegExp('^' + config.matcher[0] + '$')` NO matchea `/manifest.es.webmanifest`, `/manifest.en.webmanifest`, `/icons/icon-192.png`, `/icons/apple-touch-icon.png`, `/favicons/favicon-32.png`, `/lockups/logo-horizontal.png`, `/favicon.ico`; SÍ matchea `/`, `/analytics`, `/settings`, `/admin/access`, `/iconsx`, `/manifest-admin`, `/icons`. Comentar en el test que es una aproximación de `path-to-regexp` y que la prueba real es el `curl` de 1.20.
- [x] 1.6 GREEN `dashboard/middleware.ts:92`: matcher anclado (directorios con barra final: `icons/`, `favicons/`, `lockups/`; archivos exactos con `$`: `favicon\\.ico$`, `manifest\\.(?:es|en)\\.webmanifest$`; conservar `api`, `_next/static`, `_next/image`, `textures`, `geo`). Actualizar el comentario de `:80-91`. Mutación: quitar la barra de `icons/` ⇒ el caso `/iconsx` tiene que ponerse rojo. Revertir.

### Variantes de puntero, viewport y metadata

- [x] 1.7 `dashboard/tailwind.config.ts`: plugin inline `pointer-coarse`/`pointer-fine` (D1). Verificar [css]: compilar con `./node_modules/.bin/tailwindcss -c tailwind.config.ts -i app/globals.css -o <scratchpad>/f1.css` y `rg -F 'pointer-coarse\:size-11' <scratchpad>/f1.css` (y `@media (pointer: coarse)`). Mutación: comentar el plugin ⇒ la búsqueda vuelve vacía.
- [x] 1.8 `dashboard/messages/{es,en}.json`: claves `metadata.title`, `metadata.description` (textos de D8) y `supportBanner.textShort` ("Colabore con GeoSpectrum" / "Support GeoSpectrum"). Correr `messages/parity.test.ts` [unit].
- [x] 1.9 RED `dashboard/app/layout.test.ts` (mock de `next-intl/server`): `viewport` con `width: 'device-width'`, `initialScale: 1`, `viewportFit: 'cover'`, `themeColor: '#0A2540'` y sin `maximumScale`/`userScalable`; `generateMetadata` con `getLocale` → `en-US` da `manifest: '/manifest.en.webmanifest'`, con `es-AR` da `.es.`; `title` contiene `GeoSpectrum` y no `Dashboard`; `appleWebApp` `{ capable: true, title: 'GeoSpectrum', statusBarStyle: 'default' }`; `icons.apple` = `/icons/apple-touch-icon.png`; favicons 16/32/48 + `favicon.ico`. Además lee `app/globals.css` y afirma la regla de `body` con `env(safe-area-inset-left)` y `env(safe-area-inset-right)`.
- [x] 1.10 GREEN `dashboard/app/layout.tsx:1,25-28`: `export const viewport` y `generateMetadata` (D8), reemplazando `export const metadata`. `dashboard/app/globals.css` `@layer base`: insets laterales en `body`. Mutación: devolver siempre `/manifest.es.webmanifest` ⇒ el caso `en-US` rojo. Revertir.

### Header

- [x] 1.11 RED `dashboard/app/(app)/layout.test.tsx` (mockear hijos pesados como en `AppSidebar.test.tsx`): el `<header>` declara `px-2 sm:px-4`; los dos grupos hijos declaran `min-w-0`/`shrink-0` según D2; el `Separator` declara `hidden sm:block`; el contenedor del `LocaleSwitcher` declara `hidden sm:flex`; `SidebarTrigger` declara `pointer-coarse:size-11`.
- [x] 1.12 GREEN `dashboard/app/(app)/layout.tsx:31-44` (tabla F1 del design). `LocaleSwitcher` envuelto en `<div className="hidden sm:flex">` (sin tocar su API para esto).
- [x] 1.13 (**superada por F2b, 2026-12-07**: el idioma mobile vive en la hoja "Más") Idioma en el sidebar mobile (Q1): `dashboard/components/LocaleSwitcher.tsx` acepta `showLabel?: boolean` (muestra `t('language')` junto al ícono) y su trigger suma `inline-flex items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11`. `dashboard/components/AppSidebar.tsx`: en `SidebarFooter`, si `useSidebar().isMobile`, un `SidebarMenuItem` con `<LocaleSwitcher showLabel />`. Test en `AppSidebar.test.tsx` [unit]: con `isMobile` true hay un botón "Idioma" en el pie; con false no hay. Test en `LocaleSwitcher.test.tsx`: el cambio desde la instancia con `showLabel` sigue llamando a `updateProfile` (no se duplica lógica). Mutación: quitar la condición `isMobile` ⇒ el caso escritorio rojo.
- [x] 1.14 RED `dashboard/components/AreaHeader.test.tsx` (nuevo) + casos en `AreaSelector.test.tsx`: con un área de > 30 caracteres, la raíz de `AreaHeader` declara `min-w-0`; el rótulo "Estación de monitoreo" declara `hidden sm:inline`; el trigger de `AreaSelector` declara `min-w-0` y `pointer-coarse:min-h-11`, su `<span>` de nombre `truncate`, el ícono de globo `hidden sm:block`, y su nombre accesible contiene el nombre completo del área.
- [x] 1.15 GREEN `dashboard/components/AreaHeader.tsx:37-38` y `dashboard/components/AreaSelector.tsx:140-142` (tabla F1). Mutación: sacar `min-w-0` del trigger ⇒ rojo. Revertir.
- [x] 1.16 Targets del header: `StationQuickSearch.tsx:71` (`pointer-coarse:size-11`, `justify-center`), `NotificationBell.tsx:114` (`pointer-coarse:size-11 inline-flex items-center justify-center`), `UserMenu.tsx:105` (`pointer-coarse:min-h-11`). Un caso por componente en su test existente (`StationQuickSearch.test.tsx`, `NotificationBell.test.tsx`, `UserMenu.test.tsx`) afirmando la clase [unit].

### Banner "Colaborar"

- [x] 1.17 RED `dashboard/components/SupportBanner.test.tsx` (nuevo): con `localStorage` vacío se muestra después del efecto; el texto corto declara `sm:hidden` y el largo `hidden sm:block`; el `<p>` declara `truncate`; el botón de cierre se encuentra por `getByRole('button', { name: <supportBanner.dismiss> })` y declara `size-11 pointer-fine:size-7`; cerrarlo escribe `geospectrum:support-banner-dismissed` y un re-montaje no lo renderiza; `getItem` que tira ⇒ no renderiza y no propaga.
- [x] 1.18 GREEN `dashboard/components/SupportBanner.tsx:58-71` (D3), sin cambiar la lógica ni la clave. Mutación: borrar el `setItem` ⇒ rojo. Revertir.

### Cierre F1

- [x] 1.19 Suite completa `./node_modules/.bin/vitest run` + `tsc --noEmit` limpios. `git status` sin el `.zip` ni `e2e/.auth/`.
- [x] 1.20 Commit (`feat(mobile): shell que entra en 360 px y kit PWA con manifest por idioma (Fase 1)`) + PR con: decisiones Q1-Q3, lista de qué mirar en QA, URLs. El usuario mergea. Después del deploy [e2e-prod]: `curl -sD- -o body https://geospectrum.org/manifest.es.webmanifest` (y `.en.`) sin cookie → 200, `content-type` `application/manifest+json`, `cmp body dashboard/public/manifest.es.webmanifest`; `shasum -a 256` de `/favicon.ico`, `/icons/icon-512.png`, `/icons/apple-touch-icon.png`, `/favicons/favicon-32.png`, `/lockups/logo-horizontal.png` contra `public/`; `curl -sI /analytics` sin cookie → redirect a `/login`; `curl -sI /iconsx` → redirect a `/login`. Si el `content-type` del manifest viene mal: fallback de D9 (`headers()` en `next.config.ts`) en un PR chico.
- [ ] 1.21 Re-medición [e2e-prod]: `audit-mobile` (header: `scrollWidth === 360`, targets del header ≥ 44, header ≤ 56 px, nombre recortado; meta viewport/theme-color; `link[rel=manifest]` según cookie `NEXT_LOCALE`) y `audit-desktop` con `AUDIT_COMPARE=e2e/mobile/baseline/desktop-density.json` (header y `SidebarTrigger` sin cambios). Idioma desde el sidebar a 360. Adjuntar `summary.json` y capturas al PR.
- [ ] 1.22 [qa-user]: pasar al usuario `https://geospectrum.org/` en el teléfono: header en una línea con el área más larga, banner en una línea y descartable, idioma desde el menú lateral, "Agregar a pantalla de inicio" con ícono y splash `#0A2540`.

## F2: Primitivas mobile (sin tocar pantallas) — PR propio

### Verificación de Tailwind 3.4

- [x] 2.1 RED `dashboard/components/ui/tailwind-v3.test.ts` (`// @vitest-environment node`, D4): (a) lint por descubrimiento (`fs.readdirSync` recursivo de `components/`, `app/`, `lib/`, sin `*.test.*`, sin lista blanca) con el regex `V4_ONLY` del design, falla listando `archivo:línea: clase`; (b) `postcss([tailwindcss(config)])` con el `tailwind.config.ts` real y afirmación de los selectores críticos escapados de D4; (c) la función de escape se autoverifica contra un selector conocido. Correr: rojo en (a) con la lista actual (≈160 ocurrencias) y en (b).
- [x] 2.2 `dashboard/tailwind.config.ts`: keyframes/animations `fade-in`, `fade-out`, `sheet-in`, `sheet-out` (D6).
- [x] 2.3 `dashboard/app/globals.css`: utilidad `.pb-safe` en `@layer utilities`; borrar `@import "tw-animate-css";`. `dashboard/package.json` + lock: `npm uninstall tw-animate-css` (sin build). Verificar `rg tw-animate dashboard --glob '!node_modules'` vacío.

### Primitivas existentes (D5, D10, D11)

- [x] 2.4 `components/ui/button.tsx`: tabla D5 (ring, aria-invalid, `active:[&:not(...)]`, `has-[[...]]`, `[[data-slot=button-group]_&]`, `rounded-md`, `hover:bg-secondary/80`) + `pointer-coarse:min-h-11` en tamaños de texto y `pointer-coarse:size-11` en `icon*`. Test `components/ui/button.test.tsx` [unit]: `buttonVariants({ size })` para cada size contiene su clase `pointer-coarse:*` y su alto base. Mutación: quitar la de `icon-sm` ⇒ rojo.
- [x] 2.5 `components/ui/input.tsx`: ring/aria-invalid v3 y `md:text-sm` → `pointer-fine:text-sm`.
- [x] 2.6 `components/ui/dialog.tsx`: v4→v3, overlay con `animate-fade-*`, clases `max-md:` de hoja (D11), `sm:max-w-sm` → `md:max-w-sm`, prop `mobileSheet` (default `true`). Test `components/ui/dialog.test.tsx` [unit]: abierto declara `max-md:bottom-0`, `max-md:inset-x-0`, `max-md:top-auto`, `max-md:translate-y-0`, `max-md:max-w-none`, `max-md:rounded-b-none`, `max-md:max-h-[90dvh]`, `overflow-y-auto`, `max-md:pb-safe`; con `mobileSheet={false}` no declara ninguna `max-md:`.
- [x] 2.7 `components/ui/alert-dialog.tsx`: igual que 2.6 + `AlertDialogFooter` `max-md:flex-col-reverse max-md:[&>*]:w-full`. Test `components/ui/alert-dialog.test.tsx`: `Escape` cierra y el foco vuelve al botón que lo abrió.
- [x] 2.8 `components/ui/sheet.tsx`: v4→v3; lado `bottom` con `max-h-[90dvh] rounded-t-2xl pb-safe overflow-y-auto` y `data-[state=open]:animate-sheet-in data-[state=closed]:animate-sheet-out motion-reduce:animate-none`.
- [x] 2.9 `components/ui/{dropdown-menu,tooltip,separator,badge,toast}.tsx`: tabla D5 (`data-[state=…]`, `data-[orientation=…]`, `!` como prefijo, `outline-none`, `shadow-sm`/`rounded-sm`); animaciones tw-animate se borran.
- [x] 2.10 `components/ui/sidebar.tsx` (Q5): `data-active:` → `data-[active=true]:`, `in-data-[side=left]` → `[[data-side=left]_&]`, `group-has-data-[...]` → `group-has-[[...]]`, sufijos `!` → prefijo, `outline-hidden` → `outline-none`; el `sr-only` "Toggle Sidebar" pasa a clave i18n (`common.toggleSidebar` en es/en). Test en `AppSidebar.test.tsx`: el ítem de la ruta activa tiene `data-active="true"` y declara `data-[active=true]:bg-sidebar-accent`. Quitar de `app/(app)/layout.tsx` el `pointer-coarse:size-11` del `SidebarTrigger` (ya lo da `Button icon-sm`) y ajustar el caso de 1.11.
- [x] 2.11 Fuera de `ui/`: `components/spotlight-card.ts:30` (borrar tw-animate), `components/GlobeEventPanel.tsx:148` y `components/WallBuilder.tsx:746` → `pb-safe`. Verificar [unit] con `rg 'env\(safe-area-inset-bottom\)' dashboard/components dashboard/app -g '!globals.css'` vacío.

### Primitivas nuevas (D12-D14)

- [x] 2.12 `components/ui/textarea.tsx` y `components/ui/native-select.tsx` (D14) con `forwardRef`/props nativas, `text-base pointer-fine:text-sm`, `pointer-coarse:min-h-11`, ring y `aria-[invalid=true]` v3; chevron `aria-hidden` + `pointer-events-none`. Tests `textarea.test.tsx`/`native-select.test.tsx`: clases, `<label htmlFor>` asocia (`getByRole('combobox'|'textbox', { name })`), `NativeSelect` es `SELECT`.
- [x] 2.13 `components/feedback/FeedbackWidget.tsx:71-72` y `FeedbackCardDetail.tsx:42-43,177`: `TEXTAREA_CLASS` → `<Textarea>`, `ring-3` → `ring-[3px]`; lightbox `:95` con `mobileSheet={false}`. Test en `FeedbackCardDetail.test.tsx`: el lightbox no declara `max-md:bottom-0`.
- [x] 2.14 RED `components/ui/responsive-menu.test.tsx` (escenarios de la spec): mismo HTML con `renderToString` con `matchMedia` 360 y 1280; sin `matchMedia` abre `role="menu"` con `mouseDown`; con `matchMedia` → `true` abre `role="dialog"` con título y `data-side="bottom"`, ítems con `min-h-12`; elegir ítem llama `onSelect` una vez, cierra y devuelve el foco al trigger; `Escape` cierra; `data-tour-id` sobrevive en el trigger.
- [x] 2.15 GREEN `components/ui/responsive-menu.tsx` (D12, interfaz del design). Mutación: evaluar `matchMedia` en el render en vez de en `onOpenChange` ⇒ el test de HTML idéntico tiene que ponerse rojo (si no, endurecer el test). Revertir.
- [x] 2.16 RED `components/ui/filter-sheet.test.tsx` (escenarios de la spec): 0 activos ⇒ "Filtros" sin número, sin chips, "Limpiar" deshabilitado; 2 activos ⇒ "Filtros (2)" y chips "Quitar filtro: …"; quitar un chip llama solo a su acción; pie "Ver 37 resultados" refleja `resultCount` sin cerrar y su botón cierra sin "aplicar"; "Limpiar" no borra la búsqueda; con la hoja abierta los controles se montan una sola vez (id único).
- [x] 2.17 GREEN `components/ui/filter-sheet.tsx` (D13) + claves `filterSheet.*` en `messages/{es,en}.json` (usted). Mutación: renderizar los `children` en línea también con la hoja abierta ⇒ el caso de id único rojo. Revertir.

### Cierre F2

- [x] 2.18 `tailwind-v3.test.ts` verde. Mutaciones: (a) comentar el plugin de D1 ⇒ rojo en `pointer-coarse\:size-11`; (b) escribir `ring-3` en un componente ⇒ rojo en el lint con `archivo:línea`. Revertir. Suite completa + `tsc --noEmit` + `messages/parity.test.ts` verdes.
  - **Desvíos de implementación (2026-12-07)**: (1) `Textarea` NO declara `pointer-coarse:min-h-11`: el bloque `@media (pointer: coarse)` sale después de las utilidades base en el CSS y le ganaría al `min-h-24`/`min-h-28` del call site, achicando el campo a 44 px en táctil; usa `min-h-16` (64 px, ya ≥ 44). (2) Las clases `max-md:` salen ANTES que `sm:` en el CSS compilado: los 3 call sites con `sm:max-w-*` en `DialogContent` (`FeedbackWidget`, `FeedbackCardDetail` detalle, `OnboardingWizard`) pasaron a `md:max-w-*` para no pisar la hoja entre 640 y 767 ni quedar en `max-w-sm` en escritorio; el lightbox (`mobileSheet={false}`) conserva `sm:max-w-3xl`. (3) `motion-reduce:!animate-none` (con `!`) en vez de `motion-reduce:animate-none`: el selector `data-[state=open]:animate-*` tiene más especificidad y le ganaba. (4) `FilterSheet` recibe `activeFilters: { id, label, onRemove }[]` (la spec pide "etiqueta + acción de quitar") en vez de `activeCount` + `chips: ReactNode`: el contador sale de la lista y el nombre accesible "Quitar filtro: …" queda garantizado por la primitiva. (5) `AlertDialog`: los anchos por `data-size` pasan a `md:` (el selector de atributo le ganaba a `max-md:max-w-none`) y el pie arranca en fila desde `md`. (6) Además de la tabla D5 se corrigieron inertes que el regex no cubre: `rounded-4xl` → `rounded-full` y `[a]:hover:` → `[a&]:hover:` en `badge`, `*:[a]:…`/`underline-offset-3` → `[&_a]:…`/`underline-offset-4` en las descripciones de diálogo, `peer-data-active/…:` en `sidebar`, y `shadow-xs` en `InvitationsPanel`, `UsersPanel` y `ProfileSection` (los marcó el lint). (7) Los tests de `ResponsiveMenu` abren con `keyDown Enter` (en jsdom `pointerDown` no abre el trigger de Radix), igual que los tests existentes del repo.
- [ ] 2.19 Commit (`feat(ui): primitivas mobile y sintaxis Tailwind 3.4 (Fase 2)`) + PR (tabla D5 en el cuerpo, escapes de rollback de D10/D11) → el usuario mergea. Después del deploy [css]+[e2e-prod]: bajar el CSS servido por prod y buscar `focus-visible\:ring-\[3px\]`, `pointer-coarse\:min-h-11`, `max-md\:bottom-0`, `data-\[state\=open\]\:animate-sheet-in`, `.pb-safe`; foco visible con `Tab` en un `Button` [e2e-prod · fino]; el diálogo de feedback abre como hoja a 360 y centrado a 1280.
  - Commit + PR abiertos (2026-12-07), apilado sobre F1 (#76); queda sin tildar hasta los chequeos post-deploy.
- [ ] 2.20 Re-medición completa (`audit-mobile` + `audit-desktop` con `AUDIT_COMPARE`): densidad de escritorio igual a la base; ítem activo del sidebar resaltado. [qa-user]: sidebar, diálogo de feedback como hoja, botones a 44 en el teléfono.

## F2b: barra inferior mobile — mismo PR que F4, apilado sobre F2 (#77)

Decisión del usuario 2026-12-07 (design D15-D20). Supera 1.13: el idioma sale del pie del sidebar y va a la hoja "Más".

- [x] 2b.1 `components/nav-routes.ts`: `useNavRoutes()` + `PRIMARY_TAB_HREFS`; `AppSidebar` pasa a consumirlo sin cambiar su salida (los tests existentes de `AppSidebar.test.tsx` siguen verdes).
- [x] 2b.2 RED `components/MobileTabBar.test.tsx`: `<nav>` con nombre declara `md:hidden`, `fixed`, `bottom-0` y `pb-safe-inset`; 4 enlaces (`/`, `/spectrograms`, `/globe`, `/explore`) con los íconos de la lista compartida; el activo tiene `aria-current="page"` y los demás no; "Más" abre una hoja (`role="dialog"`) con Estaciones, Análisis, Feedback, "Configuración de cuenta" e "Idioma"; Accesos solo con rol admin; "Enviar feedback" abre el diálogo de `FeedbackWidget`; en `/stations/X` el botón "Más" queda `data-active`; con `isMobile` el enlace Globo lleva `data-tour-id="nav-globe"` y sin él no.
- [x] 2b.3 GREEN `components/MobileTabBar.tsx` + claves `nav.more`, `nav.mobileNav`, `nav.spectrogramsShort` en es/en. Mutaciones: (a) `aria-current` siempre `undefined` ⇒ rojo; (b) mostrar Accesos sin la condición de admin ⇒ rojo; (c) quitar `md:hidden` ⇒ rojo. Revertir.
- [x] 2b.4 RED/GREEN `AppSidebar.test.tsx`: con `isMobile` el sidebar no renderiza nada (ni hoja, ni "Idioma"); en escritorio igual que antes. `app/(app)/layout.test.tsx`: `SidebarTrigger` declara `hidden md:inline-flex`, `<main>` declara `max-md:pb-tabbar`, la barra está montada. Mutación: quitar el `return null` de mobile ⇒ rojo.
- [x] 2b.5 `app/globals.css`: `--tabbar-h`, `.pb-tabbar`, `.pb-safe-inset`, regla de UserWay (D20); `components/ui/toast.tsx` viewport `max-md:pb-tabbar`. Verificar [css] en `tailwind-v3.test.ts`: `max-md\:pb-tabbar` y `md\:hidden` existen en el CSS compilado; [unit] el CSS de UserWay está dentro de `@media (max-width: 767px)` y usa `var(--tabbar-h)`.
- [x] 2b.6 Suite + `tsc` + `messages/parity.test.ts` verdes.
  - **Desvíos (2026-12-07)**: (1) `SidebarInset` ya es un `<main>`: el `<main>` del contenido queda anidado (preexistente, no se tocó); el test busca el interno. (2) "Más" incluye además "Enviar feedback" (el `FeedbackWidget` vivía solo en el pie del sidebar, que en mobile ya no existe) y se monta solo con `isMobile` para no duplicar el diálogo en escritorio. (3) Los toasts (`toast.tsx`, abajo a la derecha) suman `max-md:pb-tabbar`.
- [ ] 2b.7 [e2e-prod] a 360 en `/`, `/explore`, `/globe`: barra visible, el final del contenido queda por encima de la barra al hacer scroll hasta abajo, botón de UserWay sin intersección con la barra; a 1280 sin barra y con sidebar. [qa-user] en el teléfono.

## F3: Selectores del header como hojas — PR propio

- [ ] 3.1 `components/AreaSelector.tsx` sobre `ResponsiveMenu`; buscador `type="search"`, `enterKeyHint="search"`, `text-base pointer-fine:text-sm`; `stopPropagation` del typeahead solo en modo menú; `data-tour-id` en el trigger. Tests en `AreaSelector.test.tsx`: con `matchMedia` mobile, elegir la segunda área invoca el cambio con su id y cierra la hoja; `enterKeyHint`.
- [ ] 3.2 `components/StationQuickSearch.tsx` sobre `ResponsiveMenu` + mismas reglas de buscador. Test en `StationQuickSearch.test.tsx`.
- [ ] 3.3 `components/LocaleSwitcher.tsx` sobre `ResponsiveMenu` (en el sidebar mobile abre como hoja). Test en `LocaleSwitcher.test.tsx`: elegir idioma en modo hoja llama `setLocaleCookie` + `updateProfile`.
- [ ] 3.4 `components/NotificationBell.tsx` y `components/UserMenu.tsx` sobre `ResponsiveMenu`. Tests existentes adaptados a `mouseDown`; caso de hoja por componente.
- [ ] 3.5 Test [unit] en `app/(app)/layout.test.tsx`: cada `data-tour-id` del onboarding existe exactamente una vez.
- [ ] 3.6 Mutación: quitar `enterKeyHint` de un buscador ⇒ su test rojo. Suite + `tsc`.
- [ ] 3.7 Cierre: commit + PR → merge del usuario → [e2e-prod] cada selector abre anclado abajo a 360, ítems y buscador ≥ 44, buscador 16 px, `scrollWidth === 360` con la hoja abierta; re-medición completa; [qa-user].

## F4: `/` + `EventsTable` — PR propio

- [ ] 4.1 `app/(app)/page.tsx:260`: `flex-col lg:flex-row`, panel `w-full lg:max-w-sm`, alturas `h-[60dvh] lg:h-[calc(100dvh-20rem)]` (sin `100vh`).
- [ ] 4.2 RED `components/EventsTable.test.tsx`: la fila es un `<button>` a ancho completo; `Enter` y `Space` invocan `onRowClick('evt-123')`; un evento sentido tiene texto accesible "sentido" en el contenido (no solo `title`).
- [ ] 4.3 GREEN `components/EventsTable.tsx:296-305` (fila como `<button>`, ícono + `sr-only`), paginación con `<Button>`, menú de columnas (`:202-237`) sobre `ResponsiveMenu`. Mutación: volver la fila a `div` con `onClick` ⇒ el caso de teclado rojo.
- [ ] 4.4 `components/EventFiltersBar.tsx` sobre `FilterSheet` con `activeCount`, chips y `resultCount`; claves i18n de chips. Test: con un filtro de magnitud activo, chip "Quitar filtro: M ≥ …" y "Filtros (1)".
- [ ] 4.5 Spec MODIFIED "Sincronización tabla → mapa": caso [unit] "en mobile, activar una fila muestra el mapa" según el escenario de la spec.
- [ ] 4.6 Cierre: commit + PR → merge → [e2e-prod] criterio de 360 en `/`, `/explore` y `/analytics` (comparten `EventsTable`), chip visible con la hoja cerrada; re-medición; [qa-user].

Agregados por la revisión visual a 360 y la re-medición en prod después de F1 (2026-12-07, design D21-D25):

- [ ] 4.7 RED/GREEN KPIs (D21): test `components/KPICard.test.tsx`: con `compact` el título NO declara `truncate` base y sí `sm:truncate` y `max-sm:leading-tight`; sin `compact` sigue `truncate`. Mutación: volver a `truncate` base ⇒ rojo.
- [ ] 4.8 RED/GREEN leyenda (D22): `components/MapMagnitudeLegend.test.tsx`: la fila en línea declara `hidden md:flex`; el chip "Magnitud" declara `md:hidden` y abre una hoja con un toggle por categoría (`aria-pressed`, `min-h-12`); tocar uno llama `onToggle(id)`. `AdvancedSeismicMap` la usa. Mutación: no pasar `aria-pressed` en la hoja ⇒ rojo.
- [ ] 4.9 RED/GREEN `/` apilado (D23) en `app/(app)/page.test.tsx` (nuevo, mocks de SWR y del mapa): contenedor `flex-col lg:flex-row`; contenedor del toggle `hidden lg:flex` con `pointer-coarse:size-11` en el botón; el mapa con `h-[60dvh]` y `lg:h-[calc(100dvh-20rem)]`, sin `100vh`; panel con `max-lg:` forzando visibilidad; título del mapa + badge con `flex-wrap`. Cubre 4.1 y 4.5 (fila activada con `matchMedia` < lg ⇒ `scrollIntoView` del mapa; en escritorio no). Mutación: quitar la llamada a `scrollIntoView` ⇒ rojo.
- [ ] 4.10 Targets táctiles de `/` (D25): `Input` con `pointer-coarse:min-h-11` (caso en un test nuevo `components/ui/input.test.tsx`); `StationQuickSearch` trigger con `shrink-0` (caso en su test); botón "Colaborar" del banner con `pointer-coarse:min-h-11` vía `Button sm` (caso en `SupportBanner.test.tsx`); zoom de Leaflet a 44 px en `@media (pointer: coarse)` (caso [unit] que lee `globals.css`). Toggle de la leyenda desde `md` con `pointer-coarse:min-h-11`.
- [ ] 4.11 Ancho de documento en `/` (hoy 415 px a 360): listar en el PR qué más podría desbordar después del apilado; verificación real en [e2e-prod].

## F5: `/spectrograms` (tarjetas) — PR propio

- [ ] 5.1 `app/(app)/spectrograms/page.tsx:208-213`: `gridColsClass` mobile-first (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-{n}`), selector de columnas como `NativeSelect` con `aria-label` (`:235`) y opciones capadas a 1-2 en < sm. Test en `spectrograms/title.test.tsx` o nuevo `spectrograms/grid.test.tsx`.
- [ ] 5.2 RED/GREEN `components/SortableSpectrogramCard.tsx:164,180,190`: controles `opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100`, `<Button size="icon-sm">` con `aria-label` en asa y eliminar. Test en `SortableSpectrogramCard.test.tsx`: ambos por nombre accesible y con `[@media(hover:none)]:opacity-100`.
- [ ] 5.3 Buscadores del modal "agregar" (`components/SpectrogramModal.tsx` o donde vivan): `<label className="sr-only">` + `enterKeyHint="search"` + 16 px. Test en `SpectrogramModal.test.tsx`.
- [ ] 5.4 Cierre: commit + PR → merge → [e2e-prod] `/spectrograms` Tarjetas: una columna, controles con `opacity` 1, criterio de 360; Muro sin regresión; [qa-user].

## F6: `/globe` — PR propio

- [ ] 6.1 `components/GlobeBroadcastOverlay.tsx:709,795`: los dos `aside` `hidden md:block`; barra inferior `md:hidden` con pestañas "Eventos"/"Estaciones" (`role="tab"`, 44 px) que abren cada panel en `Sheet side="bottom"`, con el contenido montado en un solo lugar a la vez (truco de D13).
- [ ] 6.2 `GlobeBroadcastOverlay.tsx:947-1023`: opciones del broadcast dentro de `FilterSheet`; select con `NativeSelect`. Claves i18n nuevas.
- [ ] 6.3 Tests en `GlobeBroadcastOverlay.test.tsx` y `app/(app)/globe/broadcast-default.test.tsx`: pestañas con nombre, cada panel se monta una sola vez, contadores 24 h/HOY fuera de las hojas. Mutación: montar el panel en ambos lugares ⇒ rojo.
- [ ] 6.4 Cierre: commit + PR → merge → [e2e-prod] anónimo en `/globe`: paneles sin intersección, `elementFromPoint` en los contadores, criterio de 360; [qa-user].

## F7: `/feedback` — PR propio

- [ ] 7.1 `components/feedback/FeedbackBoard.tsx:78` y `FeedbackColumn.tsx`: `snap-x snap-mandatory overflow-x-auto`, columna `w-[85vw] snap-center md:w-72` (molde `WallBuilder.tsx:465`).
- [ ] 7.2 `components/feedback/FeedbackCard.tsx:89`: "Mover a" sobre `ResponsiveMenu`; asa con `pointer-coarse:size-11`. Test en `FeedbackBoard.test.tsx`: "Mover a" en modo hoja mueve la tarjeta; clases de snap declaradas.
- [ ] 7.3 Cierre: commit + PR → merge → [e2e-prod] (cuenta QA admin) `scroll-snap-type` en `x`, primera columna 80-90% del ancho, criterio de 360; [qa-user].

## F8: `/explore` — PR propio

- [ ] 8.1 RED test nuevo `components/FilterPanel.test.tsx`: los 7 controles se encuentran por el texto de su `<label>`; latitud mínima acepta `-33.5` y no declara `inputMode="decimal"`; `-95` no se aplica y marca `aria-invalid="true"`.
- [ ] 8.2 GREEN `components/FilterPanel.tsx`: `FilterSheet`, `id`/`htmlFor` en los 7 controles, lat/lon con `type="text" inputMode="text" pattern="-?\d*\.?\d*"` y validación de rango; `100vh` → `dvh` (`FilterPanel.tsx:90`, `app/(app)/explore/page.tsx:299,322`). Mutación: quitar la validación de rango ⇒ el caso `-95` rojo.
- [ ] 8.3 Cierre: commit + PR → merge → [e2e-prod] `/explore` con la hoja abierta cumple el criterio de 360; [qa-user].

## F9: Resto de pantallas — PR propio (puede partirse en 9a/9b si el diff supera ~400 líneas)

- [ ] 9.1 `components/analytics/TremorPanel.tsx:243`: tabla `hidden md:table` + lista `md:hidden` de `dl`. Test en `TremorPanel.test.tsx`: con dos episodios, tabla y lista contienen los mismos 7 valores. Mutación: omitir un campo en la lista ⇒ rojo.
- [ ] 9.2 `components/analytics/AnalyticsWindowSelector.tsx`: segmented 44 px con `overflow-x-auto snap-x`. `components/analytics/StationPicker.tsx` y `components/StationSearch.tsx`: 16 px + `enterKeyHint="search"`. Tests en `AnalyticsWindowSelector.test.tsx` y `StationPicker.test.tsx`.
- [ ] 9.3 `app/(app)/stations/[channel]/page.tsx:461,477,495,633,678`: ayudas de `title` a texto visible `text-xs text-muted-foreground` (o botón "?" con nombre); cabecera/pestañas sin desborde. `components/PickingOverlay.tsx:253` `w-64` → `w-full sm:w-64`; `components/WindowCommentsPanel.tsx` con `enterKeyHint="send"` y 16 px. Tests en `stations/station-page.test.tsx`, `PickingOverlay.test.tsx`, `WindowCommentsPanel.test.tsx`.
- [ ] 9.4 `components/settings/ProfileSection.tsx:159,174,189`: `autoComplete` (`given-name`/`family-name`, `tel` con `type="tel"`) y `NativeSelect` para idioma. Test nuevo `components/settings/ProfileSection.test.tsx`.
- [ ] 9.5 `components/admin/UsersPanel.tsx:444,448,487,518,534`: `NativeSelect` de rol, motivo de deshabilitado visible con `aria-describedby`, email de invitación `autoComplete="off"`, tarjetas apiladas a 360. Test en `UsersPanel.test.tsx`: motivo visible sin `sr-only`.
- [ ] 9.6 `components/landing/*` y `app/invite/[token]/page.tsx`: targets ≥ 44 con puntero grueso (selector de idioma y links). Test en `app/invite/[token]/page.test.tsx`. **`app/login/**` solo después del merge de #72**: si ya está mergeado, mismos targets en `/login`; si no, queda anotado como pendiente en el PR.
- [ ] 9.7 Transversal: barrer los 19 inputs con `text-sm`/`text-xs` de la exploración a `text-base pointer-fine:text-sm` o a `Input`/`NativeSelect`/`Textarea`. Verificar con `rg -n '<input|<select|<textarea' dashboard/components dashboard/app` que ninguno visible quede con fuente < 16 en táctil.
- [ ] 9.8 `messages/parity.test.ts`, suite completa y `tsc` verdes.
- [ ] 9.9 Cierre del change: commit + PR → merge → barrido final [e2e-prod] de todas las rutas (`scrollWidth === 360`, 0 targets < 44 fuera de excepciones, 0 fuentes < 16, 0 botones sin nombre) + `audit-desktop` contra la base; capturas adjuntas al PR; [qa-user] completo en el teléfono.
