# Design: Toda la app mobile-first y con UX nativa en 360 px

> Diseño técnico de `proposal.md`. F1 y F2 van en detalle a nivel archivo:línea, y F3-F9 a nivel de enfoque y archivos. Las afirmaciones marcadas **[medido]** salen de comandos corridos el 2026-12-07 sobre el repo (Tailwind CLI 3.4.18 local, ImageMagick 7.1.2), no de leer el código.

## Correcciones a premisas de la propuesta (con evidencia)

1. **El ícono del kit YA entra en la zona segura de maskable** [medido]. La propuesta dice que "el globo ocupa ~88% del lienzo". Con `magick icon-512.png -fuzz 8% -format %@` el bounding box del globo da `340x344+87+72`, o sea ~67% del lienzo. Al superponerle el círculo del 80% (radio 204,8 px), el globo queda adentro con margen (radio ~172 px, centro desplazado unos 12 px). **No hace falta generar íconos con padding.** Lo que sí hay que corregir es el `"purpose": "any maskable"` combinado, que se reemplaza por dos entradas por archivo (ver D7). Si igual se quieren archivos `icon-maskable-*` dedicados (por ejemplo, con fondo `#0A2540` en vez de blanco), el comando queda documentado en D7.
2. **`tw-animate-css` es inerte ENTERO, no solo los `data-open:`** [medido]. `dist/tw-animate.css` está escrito con 54 `@utility` y un `@theme`, que son at-rules de v4. En 3.4 no generan ninguna clase: el CSS compilado con el CLI local no tiene `.animate-in` en absoluto. Por eso pasar `data-open:animate-in` a `data-[state=open]:animate-in` **no alcanza**, porque `animate-in` tampoco existe. Hoy no anima nada en la app, tampoco `spotlight-card.ts:30`.
3. **El banner "Colaborar" ya es descartable, persistido y seguro para SSR**. `SupportBanner.tsx:28` usa la clave `geospectrum:support-banner-dismissed`, arranca en `false` y la prende un efecto, así que no hay mismatch de hidratación. F1 solo lo compacta. **Se reutiliza la misma clave**: con una nueva, a quien ya lo cerró le volvería a aparecer.
4. **Hay más clases v4 inertes que las que listó la exploración** [medido]. También caen `aria-invalid:*` (3.4 no trae la variante `aria-invalid`; sí `aria-expanded`/`aria-disabled`), `data-active:*` del sidebar (el ítem activo del menú lateral **no se resalta en prod**), `rounded-[min(var(--radius-md),…)]` (la var `--radius-md` no existe, así que el radio da 0) y el hover de `secondary` (`color-mix(in_oklch,var(--secondary),…)` con `--secondary` en formato de componentes HSL `210 20% 93%`, que es inválido y deja el hover transparente).
5. **El header a 360 px no entra solo con `min-w-0` una vez que los botones miden 44 px** (cuentas en D2). Hace falta además sacar algo del header en mobile. Ver la pregunta abierta Q1.

## Technical Approach

Cambio solo de frontend (`dashboard/`), en fases verticales, una por PR (Approach 1 de la exploración). Hay tres reglas que gobiernan todas las fases:

1. **CSS antes que JS.** Las variantes `max-md:`, `pointer-coarse:` y `[@media(hover:none)]:` resuelven todo lo que comparte DOM. JS (`matchMedia`) solo se usa para elegir qué componente Radix abrir, y **se evalúa en el momento de abrir** (dentro del handler), nunca en el render. Así el SSR y el primer render del cliente son idénticos por construcción.
2. **Solo sintaxis Tailwind 3.4, verificada contra CSS compilado.** Un test de vitest compila con el `tailwindcss` local (sin `next build`) y además corre un lint que rechaza la sintaxis v4 (D4).
3. **Tamaño táctil por tipo de puntero, no por ancho.** `pointer-coarse:` agrega los 44 px. El escritorio con mouse no cambia por construcción, y si la variante fallara el resultado sería el estado actual, no un escritorio inflado. Con el mismo criterio, la fuente de 16 px de los inputs se ata al puntero y no al breakpoint, porque un iPad (≥ md, táctil) también hace zoom con menos de 16 px.

## Architecture Decisions

### D1: Variantes `pointer-coarse` / `pointer-fine` en `tailwind.config.ts`

**Choice**: un plugin inline de dos líneas en `plugins: []`:
```ts
import plugin from 'tailwindcss/plugin';
plugins: [plugin(({ addVariant }) => {
  addVariant('pointer-coarse', '@media (pointer: coarse)');
  addVariant('pointer-fine', '@media (pointer: fine)');
})],
```
**Alternatives considered**: (a) la variante arbitraria `[@media(pointer:coarse)]:` en cada uso, que es el precedente `WallBuilder.tsx:91` (`TAP`): compila en 3.4, pero `Button` la repetiría unas 10 veces y es fácil de tipear mal sin que nada avise. (b) Nombres cortos `coarse:`/`fine:`.
**Rationale**: se usan **los mismos nombres que trae v4 de fábrica** (`pointer-coarse:`, `pointer-fine:`), así que una migración futura a v4 no tiene que tocar estas clases. `TAP` de `WallBuilder` queda como está, porque funciona y migrarlo sería churn sin beneficio. Este cambio entra en **F1** porque el header ya lo necesita.

### D2: Presupuesto del header a 360 px

Cuentas con targets de 44 px, `px-2` y `gap-1` en mobile:
- Fijos: padding 16 + `SidebarTrigger` 44 + `StationQuickSearch` 44 + `NotificationBell` 44 + `UserMenu` 48 (avatar 32 + `px-2`; ya mide 44 de alto con `py-1.5`) + 5 gaps de 4 = **216**.
- Con `LocaleSwitcher` (44 + 4): **264**, y al trigger del área le quedan **96 px**. Su parte fija (borde 4 + `px-2` 16 + globo 16 + gap 8 + chevron 16) es 60, así que quedan **36 px de texto**: unas 4 letras.
- Sin `LocaleSwitcher` en < sm y sin el ícono de globo del trigger en < sm: quedan **~120 px de texto** ("Papúa Nueva Gu…").

**Choice**: en < 640 px, `Separator` oculto, ícono de globo del trigger oculto y `LocaleSwitcher` oculto en el header (`hidden sm:flex`). El idioma sigue accesible en `/settings` y en F3 se suma un ítem "Idioma" dentro de `UserMenu` (ya como `ResponsiveMenu`).
**Alternatives considered**: (a) dejar `LocaleSwitcher` y aceptar el área en ~4 letras: el selector de área es la acción principal del header y quedaría ilegible. (b) Sacar `StationQuickSearch` del header en mobile: es la navegación más usada después del área. (c) Un header de dos filas en mobile: gasta 56 px más de alto en todas las pantallas.
**Rationale**: el idioma se cambia una vez; el área, todo el tiempo. **Esto modifica la spec "Selector de idioma en el header y en Settings"** (Q1): hace falta la confirmación del usuario y un MODIFIED en la spec de `dashboard-ui`.

### D3: Banner "Colaborar" compacto reutilizando el componente existente

**Choice**: no se cambia la lógica de `SupportBanner.tsx`. Se agrega la clave i18n `supportBanner.textShort` ("Colabore con GeoSpectrum" / "Support GeoSpectrum"), visible con `sm:hidden`, y el texto largo pasa a `hidden sm:block`. El `<p>` recibe `truncate`. El botón de cerrar adopta el molde táctil (`inline-flex size-11 items-center justify-center pointer-fine:size-7`). La fila queda en `py-1` en mobile, con lo que el alto total es de 44 px más 1 px de borde.
**Alternatives considered**: (a) `truncate` sobre el texto largo: corta un pedido de plata a la mitad y se lee mal. (b) Una clave de `localStorage` nueva o en `sessionStorage`: rompe el descarte de quien ya lo cerró.
**Rationale**: la hidratación ya está bien resuelta (estado inicial `false` + efecto) y la clave ya existe. Un texto corto dedicado es una línea de i18n, no lógica nueva.

### D4: Verificación de Tailwind 3.4 sin `next build`: lint de sintaxis + compilación real en vitest

**Choice**: un solo archivo, `dashboard/components/ui/tailwind-v3.test.ts` (con `// @vitest-environment node`), que hace dos cosas:
1. **Lint por descubrimiento**: recorre con `fs.readdirSync` recursivo **todos** los `.ts`/`.tsx` de `components/`, `app/` y `lib/` (sin `*.test.*`; nada de lista blanca de archivos, por la lección de `chart-chrome.test.ts`) y aplica el regex `V4_ONLY`:
   ```
   \bdata-(open|closed|active|inactive|checked|unchecked|disabled|horizontal|vertical|inset|placeholder|highlighted|selected):
   | \bin-data- | \b(group-)?has-data- | \bnot-(aria|data)- | \bring-3\b | \boutline-hidden\b
   | \bbackdrop-blur-xs\b | \bshadow-xs\b | \brounded-xs\b | supports-backdrop-filter | \baria-invalid:
   | :[\w\-\[\]=]+!(?=[\s"'`]) | var\(--radius-(sm|md|lg|xl)\) | in_oklch,var\(--
   | \b(animate-in|animate-out|fade-in-0|fade-out-0|zoom-in-95|zoom-out-95|slide-(in-from|out-to)-[a-z]+-\d+)\b
   ```
   Falla con la lista `archivo:línea: clase`. El sufijo `!` solo se busca después de una variante (`:…!`), para no confundirlo con el non-null de TS (`ev.prof_km!`, falso positivo medido).
2. **Compilación real**: `postcss([tailwindcss(config)]).process('@tailwind utilities; @tailwind components;')` con el `tailwind.config.ts` real, y por lo tanto el `content` real. Después afirma que el CSS contiene los **selectores críticos** escapados: `focus-visible\:ring-\[3px\]`, `aria-\[invalid\=true\]\:ring-\[3px\]`, `pointer-coarse\:min-h-11`, `pointer-coarse\:size-11`, `max-md\:bottom-0`, `max-md\:pb-safe`, `data-\[state\=open\]\:animate-sheet-in`, `data-\[active\=true\]\:bg-sidebar-accent`, `.pb-safe`. El escapado lo hace una función de una línea (`[^\w-]` → `\\$&`, `,` → `\\2c `) y el propio test la verifica contra un selector conocido.
**Alternatives considered**: (a) `next build` + grep de `.next/static/css`: tarda minutos, rompe el server de dev (memoria "next build rompe el server de dev") y el usuario pidió no buildear. (b) El CLI `./node_modules/.bin/tailwindcss -i app/globals.css -o out.css`: funciona [medido: ~2 s, 95 KB, tamaño comparable a los 98 KB de prod], pero es un comando suelto que nadie corre. (c) Solo el lint: no prueba que la clase v3 nueva genere CSS, que fue justamente el error original.
**Rationale**: corre en `vitest run` como cualquier test, tarda pocos segundos y verifica las dos mitades del problema: que no entre sintaxis muerta y que la sintaxis nueva genere CSS. Se verifica por mutación: sacar el plugin de D1 tiene que poner en rojo `pointer-coarse\:size-11`, y escribir `ring-3` en un archivo tiene que poner en rojo el lint. El CLI (b) queda como comando de diagnóstico manual en los comentarios del test.

**Evidencia de la tabla de D5** [medido con el CLI local, probe en el scratchpad]: generan CSS `focus-visible:ring-[3px]`, `aria-[invalid=true]:ring-[3px]`, `data-[state=open]:*`, `data-[state=closed]:*`, `data-[active=true]:*`, `data-[highlighted]:*`, `has-[[data-icon=inline-end]]:pr-2`, `[[data-slot=button-group]_&]:rounded-lg`, `[[data-side=left]_&]:cursor-w-resize`, `active:[&:not([aria-haspopup])]:translate-y-px`, `data-[orientation=vertical]:w-px`, `group-data-[collapsible=icon]:!p-0`, `group-has-[[data-sidebar=menu-action]]/menu-item:pr-8`, `supports-[backdrop-filter]:backdrop-blur-sm`, `[@media(pointer:coarse)]:*`, `[@media(hover:none)]:*`, `max-md:*`, `max-h-[90dvh]`, `h-dvh`, `pb-[max(1rem,env(safe-area-inset-bottom))]`, `[&_svg:not([class*='size-'])]:size-4`, `aria-expanded:*` y `motion-reduce:animate-none`. **No** generan CSS: `ring-3`, `data-open:`, `in-data-`, `not-aria-`, `outline-hidden`, `backdrop-blur-xs`, `aria-invalid:` ni `coarse:` (sin plugin).

### D5: Tabla de reemplazo v4 → v3 (F2, todo `components/ui` más 3 archivos afuera)

Conteo de ocurrencias por archivo [medido]: `sheet` 34, `alert-dialog` 26, `dialog` 22, `button` 20, `tooltip` 20, `sidebar` 19, `dropdown-menu` 11, `separator` 4, `badge` 3, `input` 2, `toast` 2. Afuera de `ui/`: `FeedbackWidget.tsx:72`, `FeedbackCardDetail.tsx:43,177` y `spotlight-card.ts:30`.

| v4 (inerte en 3.4) | v3 equivalente | Dónde |
|---|---|---|
| `focus-visible:ring-3` | `focus-visible:ring-[3px]` | button, input, FeedbackWidget/CardDetail |
| `aria-invalid:ring-3` / `aria-invalid:border-destructive` / `dark:aria-invalid:*` | `aria-[invalid=true]:ring-[3px]` / `aria-[invalid=true]:border-destructive` / `dark:aria-[invalid=true]:*` | button, input |
| `active:not-aria-[haspopup]:translate-y-px` | `active:[&:not([aria-haspopup])]:translate-y-px` | button |
| `has-data-[icon=inline-end]:pr-2` (y `-start`, `slot=kbd`, `slot=alert-dialog-media`, `variant=inset`) | `has-[[data-icon=inline-end]]:pr-2` (mismo molde `has-[[data-…]]`) | button, tooltip, alert-dialog, sidebar |
| `group-has-data-[sidebar=menu-action]/menu-item:pr-8` | `group-has-[[data-sidebar=menu-action]]/menu-item:pr-8` | sidebar |
| `in-data-[slot=button-group]:rounded-lg` | `[[data-slot=button-group]_&]:rounded-lg` | button |
| `in-data-[side=left]:cursor-w-resize` | `[[data-side=left]_&]:cursor-w-resize` | sidebar |
| `data-open:X` / `data-closed:X` | `data-[state=open]:X` / `data-[state=closed]:X` | sheet, dialog, alert-dialog, tooltip, dropdown, sidebar |
| `data-active:X` | `data-[active=true]:X` (el sidebar renderiza `data-active={isActive}`) | sidebar |
| `data-vertical:` / `data-horizontal:` | `data-[orientation=vertical]:` / `data-[orientation=horizontal]:` | separator |
| `X!` (important como sufijo) | `!X` (prefijo): `group-data-[collapsible=icon]:!p-0`, `[&>svg]:!size-3` | sidebar, badge |
| `outline-hidden` | `outline-none` | dropdown, sidebar |
| `shadow-xs` / `rounded-xs` | `shadow-sm` / `rounded-sm` | donde aparezcan |
| `supports-backdrop-filter:backdrop-blur-xs` | `supports-[backdrop-filter]:backdrop-blur-sm` | overlays de dialog/alert-dialog/sheet |
| `rounded-[min(var(--radius-md),10px\|12px)]` | `rounded-md` (v3: `calc(var(--radius) - 2px)`) | button `xs`/`sm`/`icon-xs`/`icon-sm` |
| `hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]` | `hover:bg-secondary/80` | button `secondary` |
| `animate-in fade-in-0 zoom-in-95 slide-in-from-*` (tw-animate) | Ver D6: `data-[state=open]:animate-fade-in` / `animate-sheet-in`, y el resto se **borra** | sheet, dialog, alert-dialog, tooltip, dropdown, spotlight-card |

Además, en `app/globals.css:4` se borra la línea `@import "tw-animate-css";`, que es v4 y no hace nada, y se saca `tw-animate-css` de `package.json`.

### D6: Animaciones mínimas definidas en `tailwind.config.ts`, no una dependencia

**Choice**: 4 keyframes en `theme.extend.keyframes`/`animation`: `fade-in`, `fade-out` (150 ms), `sheet-in` y `sheet-out` (`translateY(100%)` ↔ `0`, 200 ms, `cubic-bezier(0.32,0.72,0,1)`, la curva de las hojas de iOS). Se usan así: overlays con `data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out`; `Sheet side="bottom"` y `DialogContent` en `max-md:` con `animate-sheet-*`; el resto (zoom, slides laterales, tooltip) queda **sin animación**, igual que hoy. Todas llevan `motion-reduce:animate-none`. Radix `Presence` espera el `animationend` del `data-[state=closed]`, así que la salida funciona sin JS.
**Alternatives considered**: (a) `tailwindcss-animate`, el plugin v3 de shadcn: es una dependencia nueva para 4 keyframes. (b) Ninguna animación (el estado actual): una hoja inferior que aparece de golpe no se siente nativa, y "UX nativa" es el requisito.
**Rationale**: son 4 keyframes y unas 12 líneas de config contra una dependencia. Solo se anima lo que mobile percibe como nativo (la hoja que sube).

### D7: Kit PWA: assets estáticos en `public/`, dos manifests estáticos y la elección en `generateMetadata`

**Choice**:
- Destino en `dashboard/public/` (sin copiar el `.zip` ni el `manifest.json` del kit): `favicon.ico`, `favicons/favicon-{16,32,48}.png`, `icons/icon-{72,96,144,192,384,512}.png`, `icons/apple-touch-icon.png` (180×180) y `lockups/logo-horizontal.png` (1200×675, sin consumidor hoy; queda para OG/landing).
- `public/manifest.es.webmanifest` y `public/manifest.en.webmanifest`, con `id: "/"`, `name`/`short_name` `GeoSpectrum`, `description` traducida, `lang` (`es`/`en`), `dir: "ltr"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color: "#ffffff"` y `theme_color: "#0A2540"`. Los `icons` (rutas absolutas `/icons/...`) llevan `purpose: "any"` para todos los tamaños, más **dos entradas extra `purpose: "maskable"` que apuntan a los mismos `icon-192.png` e `icon-512.png`** (ver la Corrección 1).
- Si el usuario prefiere maskable con fondo de marca en vez de blanco, **ImageMagick 7 está instalado** (`/opt/homebrew/bin/magick`) y alcanza con un comando que se corre una vez y cuyo resultado se commitea:
  `magick icons/icon-512.png -fuzz 8% -fill '#0A2540' -draw 'color 0,0 floodfill' icons/icon-maskable-512.png` (y `-resize 192x192` para el de 192). Alternativas que también están: `sips` (macOS, sin flood fill) y `sharp` 0.34.4, que viene transitivo con Next (`node -e` con `sharp(...).flatten`). **No se agrega script ni dependencia.**

**Alternatives considered**: (a) `app/manifest.ts` (la convención de Next): sirve **una** ruta `/manifest.webmanifest`, y para que siga el locale tendría que leer cookies, lo que la hace dinámica y cacheable mal por CDN. (b) Un route handler `/manifest/[locale]`: más código para servir JSON fijo. (c) Generar maskable con padding: innecesario según la medición.
**Rationale**: dos archivos estáticos con URL distinta por idioma no tienen problema de caché, y el HTML, que ya es dinámico por locale (`getLocale()` en `app/layout.tsx:37`), elige cuál linkear.

### D8: `viewport` y `metadata` en `app/layout.tsx`

**Choice**:
```ts
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',   // sin esto, env(safe-area-inset-*) vale 0
  themeColor: '#0A2540',
};   // SIN maximumScale/userScalable: bloquear el zoom falla WCAG 1.4.4

export async function generateMetadata(): Promise<Metadata> {
  const appLocale = toAppLocale(await getLocale());          // lib/locale.ts:38
  const t = await getTranslations('metadata');
  return {
    applicationName: 'GeoSpectrum',
    title: t('title'),
    description: t('description'),
    manifest: `/manifest.${appLocale}.webmanifest`,
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: 'any' },
        { url: '/favicons/favicon-16.png', sizes: '16x16', type: 'image/png' },
        { url: '/favicons/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicons/favicon-48.png', sizes: '48x48', type: 'image/png' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
    appleWebApp: { capable: true, title: 'GeoSpectrum', statusBarStyle: 'default' },
  };
}
```
Reemplaza `export const metadata` (`app/layout.tsx:25-28`). Las claves nuevas `metadata.title`/`metadata.description` van en `messages/{es,en}.json`. Español: "GeoSpectrum — Monitoreo sísmico en tiempo real" / "Monitoreo sísmico global en tiempo real: eventos, espectrogramas y estaciones." Inglés: "GeoSpectrum — Real-time seismic monitoring" / "Global real-time seismic monitoring: events, spectrograms and stations.". Las páginas que ya fijan título (`landing/page.tsx:21`) lo siguen pisando. **No se agrega `title.template`**, porque cambiaría títulos existentes fuera de alcance.
**Safe-area**: con `statusBarStyle: 'default'`, iOS no dibuja contenido debajo de la barra de estado, así que el header no necesita `env(safe-area-inset-top)`. Los insets laterales (muesca en horizontal) se resuelven con una sola regla en `globals.css` `@layer base`: `body { padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right); }`. El inferior lo resuelve `pb-safe` (D11) en cada hoja.
**Alternatives considered**: `statusBarStyle: 'black-translucent'` (pantalla completa bajo la barra) obliga a meter `pt-[env(safe-area-inset-top)]` en el header y en todo overlay `fixed top-0`, y no aporta nada a este change.

### D9: `matcher` del middleware

**Choice** (`middleware.ts:92`):
```ts
matcher: ['/((?!api|_next/static|_next/image|favicon.ico|favicons|icons|lockups|manifest\\.(?:es|en)\\.webmanifest|textures|geo).*)'],
```
Hay que actualizar también el comentario de `:80-91`. Ojo: el lookahead es por **prefijo**, así que una ruta futura `/icons-algo` también quedaría fuera del guard. Se documenta en el comentario.
**Content-Type**: Vercel sirve `public/*.webmanifest` con el tipo de su tabla MIME (`application/manifest+json`). **No se agregan `headers()` a `next.config.ts` por adelantado.** Se verifica en prod después del merge con `curl -sD- -o body /manifest.es.webmanifest` sin cookie, mirando el status, el `content-type` y que el body sea JSON (`jq .lang`), no el HTML de `/login` (lección de CARTO: el status solo no prueba nada). Si el tipo viene mal, el fallback es un `async headers()` en `next.config.ts` con `source: '/manifest.:locale.webmanifest'` → `Content-Type: application/manifest+json`. Igual Chrome parsea el manifest aunque el MIME no coincida, así que el riesgo es bajo.

### D10: `Button` táctil aditivo por puntero (F2)

**Choice** en `components/ui/button.tsx`:
- Tamaños de texto (`default`, `xs`, `sm`, `lg`): se agrega `pointer-coarse:min-h-11`. El `h-*` queda, pero `min-height` le gana a `height`, así que mide 44 en táctil y lo mismo que hoy con mouse.
- Tamaños de ícono (`icon`, `icon-xs`, `icon-sm`, `icon-lg`): se agrega `pointer-coarse:size-11`.
- Si un call site pasa `size-7` o `h-6`, twMerge **no** lo pisa contra `pointer-coarse:size-11`, porque son grupos de variante distintos. El override denso del call site aplica solo con mouse, que es lo que se busca.
- F1 ya pone `pointer-coarse:size-11` en el `SidebarTrigger` del layout. En F2 se borra de ahí porque pasa a ser redundante.

**Alternatives considered**: la tabla A-D de la exploración (B, área invisible con pseudo-elemento; C, por call site; D, tamaños nuevos). Dentro de A: mobile-first (`min-h-11 pointer-fine:min-h-0`, como `TAP`) contra aditivo (`pointer-coarse:min-h-11`).
**Rationale**: con aditivo, el modo de falla es el estado actual. Con mobile-first, si `pointer-fine:` no compila, todo el escritorio crece a 44. La cobertura es la misma porque todos los navegadores modernos reportan `pointer`. Las laptops táctiles reportan puntero primario `fine` y quedan densas, que es lo correcto.

### D11: `DialogContent`/`AlertDialogContent` como hoja inferior en `max-md:` solo con CSS

**Choice**: se agregan a la clase base: `max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:max-w-none max-md:rounded-b-none max-md:rounded-t-2xl max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:pb-safe max-md:data-[state=open]:animate-sheet-in max-md:data-[state=closed]:animate-sheet-out`, y `sm:max-w-sm` pasa a `md:max-w-sm` para que no se superponga con `max-md:` entre 640 y 767 px. Hay un prop nuevo, `mobileSheet?: boolean` (default `true`), que excluye el lightbox de `FeedbackCardDetail.tsx:95`. En `AlertDialogFooter`: `max-md:flex-col-reverse max-md:[&>*]:w-full`.
**Utilidad `pb-safe`** en `app/globals.css`:
```css
@layer utilities {
  .pb-safe { padding-bottom: max(1rem, env(safe-area-inset-bottom)); }
}
```
Al estar dentro de `@layer utilities`, la clase admite variantes (`max-md:pb-safe`). Reemplaza los strings copiados en `GlobeEventPanel.tsx:148` y `WallBuilder.tsx:746`.
**Alternatives considered**: un wrapper JS Dialog↔Sheet, que obliga a re-montar y trae riesgo de hidratación.
**Rationale**: es un solo root de Radix y la geometría la decide CSS. Los 7 call sites cambian sin tocarlos.

### D12: `ResponsiveMenu`: un único trigger de `DropdownMenu` y la decisión al abrir

**Choice**: `components/ui/responsive-menu.tsx`. El root es **siempre** un `DropdownMenu` controlado, así que el trigger es idéntico en el SSR y en el cliente. En `onOpenChange(true)` se lee `window.matchMedia?.('(max-width: 767px)').matches`. Si es mobile, el dropdown queda cerrado y se abre un `Sheet side="bottom"` controlado. Si no, se abre el dropdown. Un contexto (`mode: 'menu' | 'sheet'`) hace que `ResponsiveMenuItem`/`Label`/`Separator` rendericen la pieza Radix de `DropdownMenu` o un `<button>` simple de 48 px que llama a `onSelect` y cierra la hoja. Al cerrar la hoja, `onCloseAutoFocus` devuelve el foco al trigger por `ref`, porque el `Sheet` no tiene trigger propio.
**Alternatives considered**: (a) `useIsMobile()` en el render para elegir entre `DropdownMenu` y `Sheet`: arranca `false`, re-monta el trigger después de hidratar y en mobile hace un parpadeo de un frame. (b) Dos triggers (`md:hidden` / `hidden md:flex`): duplica las anclas `data-tour-id` y los `aria-label`, y el tour de onboarding apunta a uno solo. (c) Que siempre sea `Sheet`: en escritorio un menú de 5 opciones como modal es peor UX.
**Rationale**: no hay estado dependiente del viewport en el render, así que el riesgo de hidratación es cero. En jsdom no hay `matchMedia`, cae al modo escritorio, y los tests existentes que abren con `mouseDown` siguen valiendo. **Costo aceptado**: en mobile, el trigger anuncia `aria-haspopup="menu"` y lo que abre es un diálogo. Es una inconsistencia menor que no se puede evitar sin conocer el viewport en el SSR.

### D13: `FilterSheet`: búsqueda siempre visible, controles en línea (md+) o en hoja (mobile)

**Choice**: `components/ui/filter-sheet.tsx`. En mobile: la búsqueda, el botón "Filtros (n)" (`md:hidden`, 44 px) y los chips de filtros activos (removibles), más la hoja inferior con los `children` y un pie `sticky bottom-0 pb-safe` con "Ver resultados (N)" y "Limpiar". En md+: los `children` en línea. Para no montar los controles dos veces (ids duplicados para `htmlFor`, efectos dobles), el bloque en línea se renderiza como `{!open && <div className="hidden md:block">{children}</div>}`. El estado de los filtros vive en el padre, que ya lo tiene. Los filtros se siguen aplicando en vivo, sin estado borrador.
**Rationale**: tiene 4 consumidores confirmados (`EventFiltersBar`, `FilterPanel`, el broadcast del globo y los controles de estación). El contador y los chips son **obligatorios en la API** (`activeCount` requerido) para que un filtro escondido no parezca falta de datos.

### D14: `Textarea` y `NativeSelect`

**Choice**: `components/ui/textarea.tsx`, que es el `TEXTAREA_CLASS` de `FeedbackWidget.tsx:71` convertido a v3 y hecho primitiva. `components/ui/native-select.tsx`, un `<select>` nativo con `appearance-none` y un `ChevronDown` absoluto. Los dos con `text-base pointer-fine:text-sm` y `pointer-coarse:min-h-11`, el mismo `focus-visible:ring-[3px]` y `aria-[invalid=true]`. `ui/input.tsx` pasa de `md:text-sm` a `pointer-fine:text-sm` (Rationale de la regla 3). Las dos copias de `TEXTAREA_CLASS` (`FeedbackWidget.tsx:71`, `FeedbackCardDetail.tsx:42`) se reemplazan por `<Textarea>`.
**Alternatives considered**: un Radix `Select`: en mobile, el selector del sistema operativo **es** el patrón nativo.

## Data Flow

Elección del manifest por request:

    request ──→ i18n/request.ts (cookie NEXT_LOCALE → Accept-Language → 'es')
                    │ locale 'es-AR'|'en-US'
                    ▼
    app/layout.tsx generateMetadata ── toAppLocale() ──→ <link rel="manifest" href="/manifest.es.webmanifest">
                                                                  │ (sin sesión: el matcher lo excluye)
                                                                  ▼
                                                    Vercel static (public/) → application/manifest+json

Apertura de `ResponsiveMenu`:

    tap trigger (DropdownMenu.Trigger, siempre igual en SSR/CSR)
       └─ onOpenChange(true) ── matchMedia(max-width:767px)?
             ├─ no → DropdownMenu open=true  (Radix Popper, ítems = DropdownMenuItem)
             └─ sí → DropdownMenu open=false + Sheet open=true (ítems = <button> 48 px)
                       └─ cierre → onCloseAutoFocus → triggerRef.focus()

## F1: cambios exactos (shell + kit PWA)

| Archivo:línea | Cambio |
|---|---|
| `app/(app)/layout.tsx:31` header | `px-4` → `px-2 sm:px-4`; `gap-2` → `gap-1 sm:gap-2` |
| `app/(app)/layout.tsx:32` grupo izq. | `flex items-center gap-2` → `flex min-w-0 flex-1 items-center gap-1 sm:gap-2` |
| `app/(app)/layout.tsx:33` | `<SidebarTrigger className="pointer-coarse:size-11" />` |
| `app/(app)/layout.tsx:34` | `Separator` con `className="hidden h-5 sm:block"` |
| `app/(app)/layout.tsx:41` grupo der. | `flex shrink-0 items-center gap-1 sm:gap-2` |
| `app/(app)/layout.tsx:44` | `LocaleSwitcher` envuelto, o con `className` en la raíz, `hidden sm:flex` (D2, sujeto a Q1) |
| `components/AreaHeader.tsx:37` | `flex min-w-0 items-center gap-2` |
| `components/AreaHeader.tsx:38` | rótulo con `hidden sm:inline` (decisión del usuario) |
| `components/AreaSelector.tsx:140` trigger | se agregan `min-w-0` y `pointer-coarse:min-h-11`; `px-3` → `px-2 sm:px-3` |
| `components/AreaSelector.tsx:142` | ícono del globo con `hidden sm:block` |
| `components/StationQuickSearch.tsx:71` trigger | `h-8` → `h-8 pointer-coarse:size-11 justify-center sm:pointer-coarse:w-auto` |
| `components/LocaleSwitcher.tsx:~62` / `NotificationBell.tsx:114` triggers | `pointer-coarse:size-11 inline-flex items-center justify-center` |
| `components/UserMenu.tsx:105` | ya mide 44 de alto; se agrega `pointer-coarse:min-h-11` por robustez |
| `components/SupportBanner.tsx:58-71` | D3: `py-1 sm:py-2`, texto corto/largo, `truncate`, cierre `size-11 pointer-fine:size-7` |
| `app/layout.tsx:1,25-28` | `Viewport`, `generateMetadata` (D8) |
| `app/globals.css` | `body` con insets laterales (D8) |
| `tailwind.config.ts:136` | plugin `pointer-coarse`/`pointer-fine` (D1) |
| `middleware.ts:80-92` | matcher + comentario (D9) |
| `messages/{es,en}.json` | `metadata.{title,description}`, `supportBanner.textShort` |
| `public/**` | assets + 2 manifests (D7) |

## F2: primitivas (sin tocar pantallas)

Archivos: `components/ui/{button,input,dialog,alert-dialog,sheet,dropdown-menu,tooltip,sidebar,separator,badge,toast}.tsx` (D5, D10, D11), nuevos `components/ui/{textarea,native-select,responsive-menu,filter-sheet}.tsx` (D12-D14), `app/globals.css` (`pb-safe`, se borra el `@import`), `tailwind.config.ts` (keyframes D6), `components/spotlight-card.ts:30`, `components/feedback/{FeedbackWidget,FeedbackCardDetail}.tsx` (Textarea, `ring-[3px]`), `components/GlobeEventPanel.tsx:148` y `components/WallBuilder.tsx:746` (`pb-safe`), y `package.json` (sale `tw-animate-css`).

`Sheet side="bottom"`: además del reemplazo v4→v3, se agregan `max-h-[90dvh] rounded-t-2xl pb-safe overflow-y-auto` como default del lado `bottom`, para que las hojas nuevas no tengan que repetir el string.

## F2b: barra de navegación inferior (decisión del usuario, 2026-12-07)

Pisa el "fuera de alcance" de la propuesta. Por debajo de `md` (768 px, el mismo corte que `useSidebar().isMobile`) la app deja de tener sidebar y ☰; escritorio queda igual.

- **D15 — Una sola fuente de rutas**: `components/nav-routes.ts` exporta `useNavRoutes()` (rutas, rutas de admin con la MISMA condición `ADMIN_ROLES`, `isRouteActive`). `AppSidebar` y `MobileTabBar` la consumen; nada de listas duplicadas. Las pestañas fijas son `/`, `/spectrograms`, `/globe`, `/explore` (`PRIMARY_TAB_HREFS`); el resto de las rutas (y las de admin) va a la hoja "Más".
- **D16 — Barra solo con CSS**: `<nav className="fixed inset-x-0 bottom-0 md:hidden pb-safe-inset">`, siempre en el HTML del SSR (sin flash ni riesgo de hidratación). `z-[1050]`: por encima de los controles de Leaflet (`z-[1000]`) y del globo a pantalla completa (`z-[100]`), por debajo de las hojas (`z-[1100]`). Pestaña activa con `aria-current="page"`; "Más" queda marcado (`data-active`) si la ruta actual es una de las suyas. Etiqueta corta nueva `nav.spectrogramsShort` ("Espectros"): "Espectrogramas" no entra en 72 px (360/5) ni a 11 px.
- **D17 — Hoja "Más"**: `Sheet side="bottom"` con Estaciones, Análisis, Feedback, Accesos (solo admin), "Enviar feedback" (abre el `FeedbackWidget`, que en mobile ya no tiene sidebar donde vivir), el `LocaleSwitcher` (sale del pie del sidebar: 1.13 queda superada) y "Configuración de cuenta". Los enlaces van envueltos en `SheetClose` para cerrar al navegar.
- **D18 — Sin sidebar en mobile**: `AppSidebar` devuelve `null` con `isMobile` (también corta el atajo Ctrl+B a la hoja lateral) y `SidebarTrigger` declara `hidden md:inline-flex`. El ancla del tour `nav-globe` pasa a la pestaña Globo solo con `isMobile` (en escritorio sigue siendo única en el sidebar).
- **D19 — Espacio para la barra**: `--tabbar-h: 4rem` en `:root`; utilidades `.pb-tabbar` (`calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 1.5rem)`) para `<main>` y el viewport de toasts (`max-md:`), y `.pb-safe-inset` (`env(safe-area-inset-bottom)` sin mínimo) para la barra. Viven en `globals.css` (el chequeo de 2.11 prohíbe `env()` en componentes).
- **D20 — UserWay**: el script de terceros posiciona `.uwy .userway_buttons_wrapper` con `bottom: 13px` sin `!important` en las posiciones de abajo (`userway_p3/p4/p5`, leído del `widget_base.css` servido por su CDN el 2026-12-07). Una regla en `globals.css` dentro de `@media (max-width: 767px)` sube ese `bottom` por encima de la barra con `!important`. Límite: si alguien configura un "nudge" en el panel de UserWay, el script escribe estilos en línea con `!important` y le gana; se documenta en el comentario.

## F3-F9: enfoque por pantalla

| Fase | Enfoque | Archivos principales |
|---|---|---|
| **F3 header** | `AreaSelector`, `StationQuickSearch`, `LocaleSwitcher`, `NotificationBell` y `UserMenu` sobre `ResponsiveMenu` (D12). Los buscadores internos pasan a `text-base pointer-fine:text-sm` con `type="search"` y `enterKeyHint="search"`. `data-tour-id` queda en el elemento trigger. `UserMenu` suma el ítem "Idioma" (D2). En la hoja, el `stopPropagation` contra el typeahead de Radix ya no hace falta, pero en escritorio se conserva | `components/{AreaSelector,StationQuickSearch,LocaleSwitcher,NotificationBell,UserMenu}.tsx` y sus tests |
| **F4 `/` + eventos** | `(app)/page.tsx:260`: `flex-col lg:flex-row`, panel `w-full lg:max-w-sm`. `h-[calc(100vh-20rem)] min-h-[500px]` pasa a `h-[60dvh] lg:h-[calc(100dvh-20rem)]`. `EventFiltersBar` sobre `FilterSheet`. Filas de `EventsTable.tsx:296-305` como `<button>` a ancho completo; el estado revisado/sentido como ícono + `sr-only` y texto en el detalle; paginación con `<Button>` (44 en táctil); menú de columnas (`:202-237`) sobre `ResponsiveMenu` | `app/(app)/page.tsx`, `components/{EventsTable,EventFiltersBar}.tsx` |
| **F5 `/spectrograms`** | `gridColsClass` (`page.tsx:208-213`) mobile-first: `grid-cols-1 sm:grid-cols-2 lg:grid-cols-{n}`, con el selector capado a 1-2 en < sm; `NativeSelect` con `aria-label` (`:235`). Controles de la tarjeta: `opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100`, botones `<Button size="icon-sm">` con `aria-label` en asa y eliminar (`SortableSpectrogramCard.tsx:164,180,190`). Buscadores del modal con `<label className="sr-only">` | `app/(app)/spectrograms/page.tsx`, `components/SortableSpectrogramCard.tsx` |
| **F6 `/globe`** | Los dos `aside` absolutos (`GlobeBroadcastOverlay.tsx:709,795`) quedan `hidden md:block`; en mobile, una barra inferior con 2 pestañas ("Eventos" / "Estaciones") que abre cada panel en `Sheet side="bottom"` (mismo contenido; se renderiza en un solo lugar a la vez, con el mismo truco de D13). Opciones del broadcast (`:947-1023`) dentro de `FilterSheet`; select con `NativeSelect` | `components/GlobeBroadcastOverlay.tsx` |
| **F7 `/feedback`** | `FeedbackBoard.tsx:78`: `snap-x snap-mandatory`, columna `w-[85vw] snap-center md:w-72` (molde `WallBuilder.tsx:465`). "Mover a" (`FeedbackCard.tsx:89`) sobre `ResponsiveMenu`; asa a 44 en táctil | `components/feedback/{FeedbackBoard,FeedbackColumn,FeedbackCard}.tsx` |
| **F8 `/explore`** | `FilterPanel` sobre `FilterSheet`; `id`/`htmlFor` en los 7 controles; lat/lon con `type="text" inputMode="text" pattern="-?\d*\.?\d*"` (con `inputMode="decimal"`, iOS no muestra el signo menos); `100vh` → `dvh` (`explore/page.tsx:299,322`, `FilterPanel.tsx:90`) | `components/FilterPanel.tsx`, `app/(app)/explore/page.tsx` |
| **F9 resto** | `TremorPanel.tsx:243`: tabla `hidden md:table` + lista `md:hidden` de `dl` (sin primitiva). `AnalyticsWindowSelector` en segmented de 44 con `overflow-x-auto snap-x`. `StationPicker`/`StationSearch` a 16 px + `enterKeyHint`. `/stations/[channel]`: hints de `title` (`page.tsx:461,477,495,633,678`) a texto visible `text-xs text-muted-foreground`; `PickingOverlay.tsx:253` `w-64` → `w-full sm:w-64`. `/settings`: `autoComplete` (`ProfileSection.tsx:159,174,189`) y `NativeSelect`. `/admin`: motivo del deshabilitado (`UsersPanel.tsx:448,487,518,534`) visible bajo el control, y `NativeSelect` en `:444`. `/landing` e `/invite`: targets. **`/login` solo después del merge de Turnstile** | `components/analytics/*`, `app/(app)/stations/[channel]/page.tsx`, `components/{PickingOverlay,WindowCommentsPanel}.tsx`, `components/settings/*`, `components/admin/*`, `components/landing/*`, `app/invite/*` |

**F4, agregados por la revisión visual a 360 (2026-12-07)**:
- **D21 — KPIs en 2×2 con rótulo que envuelve**, no una fila de píldoras con scroll horizontal: los 4 números son el vistazo de la pantalla y una fila deslizable esconde 2 de 4 sin aviso. Debajo de `sm` el título del `KPICard compacto` envuelve (`sm:truncate`, `max-sm:leading-tight`); desde `sm` queda idéntico.
- **D22 — Leyenda de magnitud compartida** (`components/MapMagnitudeLegend.tsx`), usada por `AdvancedSeismicMap` (o sea `/` y `/explore` a la vez): desde `md` la fila de toggles de siempre; debajo, un chip "Magnitud" en la esquina del mapa que abre una hoja inferior con los mismos toggles a 48 px. El estado de categorías ocultas sigue en el mapa.
- **D23 — `/` apilado debajo de `lg`**: el toggle "Ocultar panel" solo existe desde `lg`; debajo de `lg` el panel se fuerza visible (`max-lg:`) aunque el estado diga cerrado, y la lista pierde su scroll interno (scroll de página). Activar una fila debajo de `lg` desplaza hasta el mapa (`scrollIntoView`), escenario "En mobile, activar una fila muestra el mapa".
- **D24 — `EventFiltersBar` sobre `FilterSheet` sin cambiar escritorio**: la fila actual entera (búsqueda, "Más filtros", "Limpiar", conteo) va en el slot `search`; "Más filtros" y "Limpiar" quedan `hidden md:inline-flex` (en mobile los dan el botón "Filtros" y el pie de la hoja). El bloque expandido se monta en la hoja siempre y en línea solo si "Más filtros" está abierto; para saberlo, `FilterSheet` expone `useFilterSheetSurface()`.
- **D25 — Targets de `/` en táctil**: `Input` suma `pointer-coarse:min-h-11` (primitiva, alcanza a toda la app); zoom de Leaflet a 44 px con `@media (pointer: coarse)` en `globals.css`; `StationQuickSearch` suma `shrink-0` (el grupo izquierdo del header lo encogía a 34 px).

Transversal de F3-F9: los 19 inputs con `text-sm`/`text-xs` de la exploración pasan a `text-base pointer-fine:text-sm`, o directamente a `Input`/`NativeSelect`/`Textarea` cuando el estilo coincide.

## File Changes

| File | Action | Description |
|------|--------|-------------|
| `dashboard/tailwind.config.ts` | Modify | F1: variantes `pointer-*`; F2: keyframes `fade-*`/`sheet-*` |
| `dashboard/app/layout.tsx` | Modify | F1: `viewport`, `generateMetadata` (manifest por locale, íconos, `appleWebApp`) |
| `dashboard/app/(app)/layout.tsx` | Modify | F1: `min-w-0`, gaps, separador, `LocaleSwitcher` oculto en < sm, trigger 44 |
| `dashboard/app/globals.css` | Modify | F1: insets laterales en `body`; F2: `pb-safe`, se borra `@import "tw-animate-css"` |
| `dashboard/middleware.ts` | Modify | F1: matcher (D9) |
| `dashboard/components/{AreaHeader,AreaSelector,StationQuickSearch,LocaleSwitcher,NotificationBell,UserMenu,SupportBanner}.tsx` | Modify | F1 (clases), F3 (`ResponsiveMenu`) |
| `dashboard/messages/{es,en}.json` | Modify | `metadata.*`, `supportBanner.textShort`, claves de F2-F9 |
| `dashboard/public/{favicon.ico,favicons/*,icons/*,lockups/logo-horizontal.png}` | Create | F1: assets del kit |
| `dashboard/public/manifest.{es,en}.webmanifest` | Create | F1 |
| `dashboard/components/ui/{button,input,dialog,alert-dialog,sheet,dropdown-menu,tooltip,sidebar,separator,badge,toast}.tsx` | Modify | F2: v4→v3, táctil, hoja |
| `dashboard/components/ui/{textarea,native-select,responsive-menu,filter-sheet}.tsx` | Create | F2 |
| `dashboard/components/ui/tailwind-v3.test.ts` | Create | F2: lint + compilación (D4) |
| `dashboard/components/{spotlight-card.ts,GlobeEventPanel.tsx,WallBuilder.tsx}`, `components/feedback/{FeedbackWidget,FeedbackCardDetail}.tsx` | Modify | F2: sintaxis/`pb-safe`/`Textarea` |
| `dashboard/package.json` | Modify | F2: sale `tw-animate-css` |
| `dashboard/e2e/mobile/{playwright.mobile.config.ts,auth.setup.ts,mobile-audit.spec.ts}` | Create | F1: auditoría 360 contra prod |
| `dashboard/.gitignore` | Modify | F1: `/e2e/.auth/`, `/test-results/` |
| Pantallas F3-F9 | Modify | Ver la tabla de fases |

## Interfaces / Contracts

```tsx
// components/ui/responsive-menu.tsx
export function ResponsiveMenu(props: {
  title: string;                         // DialogTitle de la hoja (a11y); no se ve en md+
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;             // Trigger + Content
}): JSX.Element;
export const ResponsiveMenuTrigger: typeof DropdownMenuTrigger;   // asChild soportado
export function ResponsiveMenuContent(props: {
  align?: 'start' | 'center' | 'end';    // solo md+
  collisionPadding?: number;             // solo md+
  className?: string;                    // aplica al panel en md+
  sheetClassName?: string;               // aplica a la hoja en mobile
  children: React.ReactNode;
}): JSX.Element;
export function ResponsiveMenuItem(props: {
  onSelect?: () => void; disabled?: boolean; className?: string; children: React.ReactNode;
}): JSX.Element;                          // menú: DropdownMenuItem · hoja: <button className="min-h-12 w-full …">
export function ResponsiveMenuLabel(p: { children: React.ReactNode; className?: string }): JSX.Element;
export function ResponsiveMenuSeparator(): JSX.Element;

// components/ui/filter-sheet.tsx
export function FilterSheet(props: {
  title: string;                 // "Filtros"
  search?: React.ReactNode;      // siempre visible en línea
  activeCount: number;           // OBLIGATORIO: rótulo "Filtros (n)"
  chips?: React.ReactNode;       // filtros activos removibles, visibles en línea
  resultCount?: number;          // pie: "Ver resultados (N)"
  onClear: () => void;
  children: React.ReactNode;     // controles: en línea en md+, en la hoja en mobile
}): JSX.Element;

// components/ui/native-select.tsx / textarea.tsx
export function NativeSelect(p: React.ComponentProps<'select'>): JSX.Element;
export function Textarea(p: React.ComponentProps<'textarea'>): JSX.Element;

// components/ui/dialog.tsx (prop nuevo)
DialogContent: { showCloseButton?: boolean; mobileSheet?: boolean /* default true */ }
```

Manifest (es; en es igual con `lang: "en"` y la `description` en inglés):
```json
{ "id": "/", "name": "GeoSpectrum", "short_name": "GeoSpectrum",
  "description": "Monitoreo sísmico global en tiempo real", "lang": "es", "dir": "ltr",
  "start_url": "/", "scope": "/", "display": "standalone",
  "background_color": "#ffffff", "theme_color": "#0A2540",
  "icons": [
    { "src": "/icons/icon-72.png",  "sizes": "72x72",   "type": "image/png", "purpose": "any" },
    "… 96, 144, 192, 384, 512 con purpose any …",
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" } ] }
```

## Testing Strategy

| Layer | What to Test | Approach |
|-------|-------------|----------|
| Unit (F1) | `SupportBanner`: arranca oculto (sin flash de SSR), se muestra sin clave, "cerrar" escribe `geospectrum:support-banner-dismissed` y no vuelve al re-montar; el texto corto tiene `sm:hidden` | vitest + RTL; mutación: borrar el `setItem` tiene que poner en rojo |
| Unit (F1) | `AreaHeader`: el contenedor tiene `min-w-0` y el rótulo `hidden sm:inline`; el trigger de `AreaSelector` tiene `min-w-0` | clases declaradas (jsdom no hace layout) |
| Unit (F1) | `generateMetadata` con `getLocale` mockeado a `en-US`/`es-AR` → `manifest` `/manifest.en.webmanifest`/`.es.` y título traducido | vitest, mock de `next-intl/server` |
| Unit (F1) | Manifests: los dos parsean, `lang` correcto, cada `icons[].src` existe en `public/` (`fs.existsSync`), ninguna entrada `"any maskable"`, `theme_color` `#0A2540` | test node que lee archivos |
| Unit (F1) | Matcher: `new RegExp('^' + config.matcher[0] + '$')` **no** matchea `/manifest.es.webmanifest`, `/icons/icon-192.png`, `/favicons/favicon-32.png`, `/lockups/logo-horizontal.png`, y **sí** matchea `/spectrograms` y `/` | se suma a `middleware.test.ts` (hoy testea solo la función); es una aproximación de `path-to-regexp`, y la prueba real es el `curl` en prod |
| Unit (F2) | `tailwind-v3.test.ts` (D4): lint por descubrimiento + selectores críticos en el CSS compilado | node + `postcss`/`tailwindcss` locales; mutación: sacar el plugin de D1, escribir `ring-3` |
| Unit (F2) | `ResponsiveMenu`: sin `matchMedia` (jsdom) abre el dropdown con `mouseDown` (memoria de Radix: `fireEvent.click` no abre); con `matchMedia` mockeado a `true` abre la hoja (`role="dialog"` con `title`), el ítem llama a `onSelect` y cierra, y el foco vuelve al trigger | RTL |
| Unit (F2) | `FilterSheet`: `Filtros (n)` refleja `activeCount`; con la hoja abierta los controles se montan **una sola vez** (un id único) | RTL |
| Unit (F2) | `Button`: cada `size` incluye su clase `pointer-coarse:*`; `DialogContent` incluye `max-md:bottom-0` salvo con `mobileSheet={false}` | clases declaradas |
| E2E (todas las fases) | Auditoría 360 contra prod | ver abajo |

### Script Playwright reutilizable: `dashboard/e2e/mobile/`

- **Config propia** `e2e/mobile/playwright.mobile.config.ts`: `testDir: '.'`, **sin `webServer`**, `baseURL: process.env.AUDIT_BASE_URL` (obligatoria; el test falla con un mensaje si falta, sin URL hardcodeada), `use: { viewport: {width:360,height:780}, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale: 'es-AR', channel: process.env.AUDIT_CHANNEL }` (`'chrome'` si el chromium de Playwright no está instalado, como en la exploración), y `projects: [{name:'setup', testMatch:/auth\.setup\.ts/}, {name:'audit', dependencies:['setup'], use:{storageState:'e2e/.auth/qa.json'}}]`. Se corre con `npx playwright test -c e2e/mobile/playwright.mobile.config.ts`. La config de `e2e/` existente (local, con `webServer`) no se toca, y su `testDir: './e2e'` no levanta `e2e/mobile/` porque se excluye con `testIgnore: 'mobile/**'` (una línea en `playwright.config.ts`).
- **Sesión sin commitear credenciales** (`auth.setup.ts`): si `e2e/.auth/qa.json` existe y `/auth/me` responde 200, se reutiliza. Si no, con `QA_EMAIL`/`QA_PASSWORD` del entorno completa el formulario de `/login` (habilitado en #71). **Si Turnstile bloquea el login automatizado** (el trabajo del otro agente), se corre una vez `--headed` con `--project setup`, la persona resuelve el desafío y se guarda el `storageState`. `e2e/.auth/` va al `.gitignore`. Nunca se firma una cookie con el secreto de prod (el patrón de `onboarding.spec.ts` es solo para local).
- **Área de nombre más largo**: en `beforeAll`, abre `[data-tour-id="area-selector"]`, lee todos los `[role=menuitem]`, **mide en el DOM** (`scrollWidth` del texto, no la cantidad de caracteres, que con el locale cambia) y elige el más ancho. Guarda el área original y la restaura en `afterAll`, porque `setActiveArea` persiste en el servidor, en la cuenta QA.
- **Por ruta** (lista de la propuesta; `/stations/[channel]` toma el canal de `AUDIT_CHANNEL` o el primer link de `/stations`; `/invite/[token]` usa un token inválido y mide la vista de error): `scrollWidth` del documento `=== 360`; elementos interactivos visibles (`a,button,input,select,textarea,[role=button],[role=menuitem],[role=tab],[tabindex]:not([tabindex="-1"])`) con caja < 44 en algún lado, excluyendo los que tienen `data-touch-exempt` y el widget de UserWay; inputs/select/textarea con `font-size` calculado < 16; captura en `test-results/mobile-audit/<ruta>.png` y un `summary.json`. Con `expect.soft`, una corrida reporta todas las rutas.
- Antes de que exista la cuenta QA, el script corre en modo anónimo (`AUDIT_ANON=1`): `/globe`, `/landing`, `/login` e `/invite`.

## Migration / Rollout

No hay migración de datos ni cambio de API. Cada fase es un PR squash y mergear despliega a prod (Vercel). Orden obligatorio: **F1 → re-medir todas las rutas con el script → F2 → re-medir → F3…F9**. Después de F1, con `curl` sin cookie: manifest es/en, un ícono y el favicon, mirando status, `content-type` y body.

**Rollback por fase** (`git revert <squash>` + redeploy automático):
- **F1**: se va el manifest/íconos. Un acceso directo ya instalado sigue apuntando a `/` y funciona, y no hay service worker que desregistrar. La clave del banner es la de siempre, sin datos huérfanos. Revertir el matcher solo vuelve a proteger rutas que dejan de existir.
- **F2**: se revierte entero si rompe muchas pantallas. Para escapes finos, sin revertir: sacar `pointer-coarse:*` de un `size` de `Button`; `mobileSheet={false}` en un diálogo puntual. Si ya hay F3+ mergeadas que consumen `ResponsiveMenu`/`FilterSheet`, se revierten en orden inverso.
- **F3-F9**: independientes entre sí. Cada una se revierte sola.

## Open Questions

- [ ] **Q1 (bloquea F1 tal como está diseñada)**: ¿se acepta ocultar `LocaleSwitcher` del header en < 640 px (idioma en `/settings` y, desde F3, en el menú de usuario)? Sin eso, el área activa entra en ~4 letras a 360 px (D2). Implica un MODIFIED de la spec "Selector de idioma en el header y en Settings".
- [ ] **Q2**: maskable sobre los mismos íconos del kit (recomendado, ya entran en la zona segura) o archivos dedicados con fondo `#0A2540` (un comando de `magick`, D7). Si la spec en paralelo exige `icon-maskable-*.png`, hay que alinearla.
- [ ] **Q3**: `background_color: "#ffffff"` del kit contra el tema oscuro de la app: la splash de Android sale blanca y la app arranca oscura. ¿Se deja como en el kit o se usa el fondo oscuro de la paleta?
- [ ] **Q4**: URL de prod para `AUDIT_BASE_URL` y la cuenta QA (backlog): ¿el login automatizado va a pasar Turnstile en esa cuenta, o el setup queda como paso manual `--headed`?
- [ ] **Q5**: ¿el sidebar entra en F2? Recomendado: sí, porque el ítem activo hoy no se resalta (`data-active:` inerte) y el lint de D4 lo marcaría igual.
