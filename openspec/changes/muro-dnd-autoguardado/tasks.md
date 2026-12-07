# Tasks: Muro con drag & drop entre columnas y autoguardado

Fuentes: `proposal.md`, `specs/dashboard-ui/spec.md`, `design.md` (decisiones 1-7 del usuario).

Convenciones para todo el change:
- Tests con `cd dashboard && ./node_modules/.bin/vitest run <archivo>` (NUNCA `npx`). Tipos con `cd dashboard && ./node_modules/.bin/tsc --noEmit`. NUNCA `next build`.
- TDD donde se puede: tarea RED (test que falla) → GREEN (mínimo para pasar). El RED se corre y se confirma rojo ANTES de escribir el código.
- Mutación: mutar, `git diff --stat` para confirmar que la mutación se aplicó (lección `sd -s`), `rm -rf` de cachés si hace falta, correr, ver rojo, revertir, ver verde.
- Identificadores en inglés, comentarios y textos en español (usted). Colores SOLO con tokens del tema, cero hex.
- Radix en tests: abrir menús/hojas con `pointerDown`/teclado, no `fireEvent.click` (lección `radix-tabs-forcemount…`).

## Fase 1: Lógica pura (`dashboard/lib/wall-editor.ts`)

- [x] 1.1 `dashboard/lib/types.ts`: agregar `key?: string` a `WallGroup` con JSDoc "Id efímero SOLO del cliente (dnd-kit). stripGroupKeys lo quita antes de persistir."
- [x] 1.2 RED `dashboard/lib/wall-editor.test.ts`: casos de `moveGroupTo` — a otra columna (escenario ANDES/CENTRO/PACÍFICO de la spec), a columna vacía, mismo contenedor hacia arriba y hacia abajo (semántica de índice final), índice > length clampeado, origen inexistente, destino inexistente y mismo lugar ⇒ `toBe(layout)`; el original no se muta; conserva `key`.
- [x] 1.3 RED `wall-editor.test.ts`: casos de `moveChannelTo` — a grupo de otra columna con `label` intacto, a grupo vacío, `[A,B,C]` A→2 ⇒ `[B,C,A]`, no-op ⇒ misma referencia, y el multiconjunto de SCNL del muro es idéntico antes y después.
- [x] 1.4 GREEN `wall-editor.ts`: implementar `moveGroupTo` y `moveChannelTo`; reimplementar `moveGroup`/`moveChannel` (±1) sobre ellas. Los tests existentes de ±1 siguen verdes.
- [x] 1.5 RED `wall-editor.test.ts`: `withGroupKeys` (asigna keys únicas a los que no tienen; misma referencia si ya todas tienen; idempotente) y `stripGroupKeys` (ningún grupo conserva `key`; los grupos solo tienen `title` y `channels`; `showMetrics` se preserva).
- [x] 1.6 GREEN `wall-editor.ts`: `withGroupKeys` (contador de módulo `g1`, `g2`…) y `stripGroupKeys`.
- [x] 1.7 RED `wall-editor.test.ts`: `resolveWallDrop` para cada fila de la tabla del design (grupo sobre grupo / canal / cuerpo de grupo / columna; canal sobre canal / grupo / cuerpo / columna ⇒ `null`); `over === null` ⇒ `null`; `data` inválida o ausente ⇒ `null`; escenario "títulos duplicados" (mover el primer ANDES no toca el segundo); `applyWallMove` delega en la operación correcta.
- [x] 1.8 GREEN `wall-editor.ts`: tipos `WallDragData`, `WallMove`, `WallDropLike`; `resolveWallDrop` y `applyWallMove` (molde `resolveDrop` de `FeedbackBoard.tsx:43-53`).
- [x] 1.9 Mutación: (a) en `moveChannelTo` dejar de quitar el canal del origen ⇒ debe fallar el test de multiconjunto; (b) en `resolveWallDrop` devolver un move para canal-sobre-columna ⇒ debe fallar su caso. Revertir y confirmar verde. `tsc --noEmit` limpio.

## Fase 2: Autoguardado + fix del pisado en `WallManager`

- [x] 2.1 `dashboard/lib/walls.ts`: `updateWall(id, payload, init?: RequestInit)` mezcla `init` en el `fetch` (para `keepalive`). Ajustar el test existente de `walls` si lo hay; sin cambios de comportamiento por defecto.
- [x] 2.2 RED `dashboard/hooks/use-wall-autosave.test.ts` (`renderHook` + `vi.useFakeTimers()` + `updateWall` mockeado con promesas resueltas a mano): sin PUT al montar ni ante no-op (misma referencia); debounce (nada a 799 ms, uno a 800 ms; tres cambios a 300 ms ⇒ un PUT con el último); `wallId === null` ⇒ inerte; `name` enviado = `savedName`, no el borrador.
- [x] 2.3 RED `use-wall-autosave.test.ts`: un PUT en vuelo + dos cambios + debounce vencido ⇒ cero PUT concurrentes; al resolver el primero sale exactamente uno más con el último layout; `onSaved` recibe la respuesta.
- [x] 2.4 RED `use-wall-autosave.test.ts`: errores — `updateWall` devuelve `null` (401) ⇒ `needSession`; `ApiStatusError` 404 ⇒ `notFound`; 422, 500 y error de red ⇒ `error`; en ningún caso el hook toca el layout; `retry()` reenvía el último layout no confirmado y pasa a `saved`.
- [x] 2.5 RED `use-wall-autosave.test.ts`: flush — desmontaje con pendiente ⇒ PUT inmediato con `{ keepalive: true }`; cambio de `wallId` con pendiente ⇒ PUT con el layout y el id de A (nunca de B); `visibilitychange` a `hidden` y `pagehide` ⇒ flush; sin pendiente ⇒ ninguna petición. El payload enviado pasa por `stripGroupKeys` (ningún grupo con `key`).
- [x] 2.6 GREEN `dashboard/hooks/use-wall-autosave.ts`: implementar según la interfaz del design (`status`, `retry`, `debounceMs` default 800), con `stripGroupKeys` en el payload.
- [x] 2.7 Mutación del hook: (a) quitar el guard de "en vuelo" ⇒ debe fallar el test de un-solo-PUT; (b) quitar `stripGroupKeys` del payload ⇒ debe fallar el test de payload sin `key`; (c) enviar `name` del borrador ⇒ debe fallar el de `savedName`. Revertir, verde.
- [x] 2.8 RED `dashboard/components/WallManager.test.tsx` (con `lib/walls` mockeado): **anti-pisado** — con un PUT en vuelo, hacer un cambio, resolver el PUT y forzar revalidación de la lista (`mutate()`) ⇒ el editor conserva el cambio y el PUT siguiente lleva L2; revalidación por foco con layout viejo no pisa lo local; cambiar de muro SÍ carga el layout del servidor; crear un muro nuevo no re-siembra el editor.
- [x] 2.9 GREEN `dashboard/components/WallManager.tsx`: `loadedIdRef` en el efecto de carga (`WallManager.tsx:103-115`); `withGroupKeys` al sembrar y en el `onChange` de `WallBuilder`; `stripGroupKeys` en `handleSave`; montar `useWallAutosave` con `savedName`; `onSaved` hace `mutate(list => list?.map(...), { revalidate: false })` + `mutate('broadcast-user-walls')`; Guardar habilitado en muro existente solo si `name.trim() !== savedName`.
- [x] 2.10 `WallManager.tsx`: indicador `<span role="status" aria-live="polite">` junto al nombre con "Guardando…", "Guardado", "No se guardó" + botón "Reintentar" (≥ 44 px), aviso de sesión (`needSession` existente), "Este muro ya no existe". Test en `WallManager.test.tsx`: secuencia Guardando→Guardado; 500 ⇒ "No se guardó" y el layout sigue en pantalla; Reintentar ⇒ Guardado; 404 ⇒ "Este muro ya no existe" sin ningún `createWall`; "Guardado" desaparece ante un cambio nuevo. (Textos provisorios con claves i18n; las traducciones finales en Fase 5.)
- [x] 2.11 Mutación del fix: reintroducir el efecto viejo (re-sembrar en cada cambio de `walls`) ⇒ el test anti-pisado de 2.8 TIENE que fallar. Revertir, verde. `tsc --noEmit` limpio.
- [x] 2.12 `dashboard/components/SpectronetWall.tsx:33`: key del grupo `group.key ?? group.title`. Correr los tests existentes de `SpectronetWall` (si los hay) y `tsc`.

## Fase 3: DnD + UI espaciosa en `WallBuilder` (escritorio primero, mismo markup que móvil)

- [x] 3.1 `dashboard/components/WallBuilder.tsx`: layout espacioso — grupos como tarjeta `rounded-lg border bg-card p-3`, `space-y-4` entre grupos, filas de canal `min-h-11 px-3 py-2 gap-2`, `space-y-1.5` entre canales, columnas `p-3` con `gap-4 md:gap-6`, cabecera de columna "Columna N" + conteo de canales. Solo tokens del tema.
- [x] 3.2 RED `dashboard/components/WallBuilder.test.tsx`: cada grupo y cada canal muestran un asa con nombre accesible "Arrastrar …" sin hover; "Mover a…" es un botón visible en cada canal y "Mover grupo a…" en cada grupo (no dentro del menú); Subir/Bajar/Quitar están en "Más acciones"; grupo vacío y columna vacía muestran "Suelte acá". Migrar los tests de flechas existentes al menú "Más acciones".
- [x] 3.3 GREEN `WallBuilder.tsx`: fila de canal `asa · label (truncate, title) · ⇄ Mover a… · ⋯`; cabecera de grupo `asa · título · ⋯` + pie "Mover grupo a…"; menú "Más acciones" (`DropdownMenu`) con Subir/Bajar/Quitar; "Mover a…" (`DropdownMenu`) con destino actual deshabilitado (molde `FeedbackCard.tsx:83-108`); zonas "Suelte acá" (`border-2 border-dashed border-muted-foreground/30`, molde `FeedbackColumn.tsx:43`). Todos los botones `min-h-11 min-w-11 [@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8` salvo el asa, que queda 44 px siempre.
- [x] 3.4 RED `WallBuilder.test.tsx`: "Mover a…" mueve un grupo a "Columna 3" (queda último) y un canal a "Columna 3 · PACÍFICO" (queda último); destino actual con `aria-disabled`; muro de una sola columna ⇒ única opción deshabilitada y ningún `onChange`.
- [x] 3.5 GREEN `WallBuilder.tsx`: cablear "Mover a…" a `moveGroupTo`/`moveChannelTo` con índice final = length del destino.
- [x] 3.6 `WallBuilder.tsx`: `DndContext` (`closestCorners`) con `MouseSensor {distance:5}`, `TouchSensor {delay:250, tolerance:5}`, `KeyboardSensor {sortableKeyboardCoordinates}`; `SortableContext` por columna (`grp:<key>`) y por grupo (`ch:<SCNL>`) con `verticalListSortingStrategy`; `useDroppable` para `col:<ci>` y `body:<key>`; `data` según la tabla del design; `setActivatorNodeRef` + `listeners`/`attributes` SOLO en el asa con `touch-none cursor-grab active:cursor-grabbing`; `onDragEnd` ⇒ `resolveWallDrop` ⇒ `applyWallMove` ⇒ `onChange` (no-op ⇒ no se llama).
- [x] 3.7 `WallBuilder.tsx`: feedback de arrastre — `DragOverlay` con chip de texto `shadow-lg ring-1 ring-border bg-background motion-safe:scale-[1.03]`; origen `isDragging ⇒ opacity-40 border-dashed`; contenedores compatibles (`resolveWallDrop({active, over:{data:{current: containerData}}}) !== null`) con `outline-dashed outline-2 outline-primary/40 bg-primary/5` y el `isOver` con `outline-primary bg-primary/10`; línea de inserción `h-0.5 rounded-full bg-primary` en el borde superior del ítem `isOver`.
- [x] 3.8 `WallBuilder.tsx`: reduced-motion — `matchMedia('(prefers-reduced-motion: reduce)')` (patrón `LandingHero.tsx:103-105`) ⇒ `DragOverlay dropAnimation={null}` y sin `transition` en `useSortable`; escalas/transiciones solo con `motion-safe:`.
- [x] 3.9 `WallBuilder.tsx`: `accessibility.announcements` y `screenReaderInstructions` de dnd-kit en español vía `useTranslations` (claves en Fase 5).
- [x] 3.10 RED/GREEN `WallBuilder.test.tsx`: teclado — foco en el asa de un canal de ANDES, Espacio, flechas, Espacio ⇒ `onChange` con el canal en otro grupo; Escape a mitad ⇒ ningún `onChange`. Si jsdom no permite medir la navegación por flechas de `sortableKeyboardCoordinates` (todo mide 0×0), dejar documentado en el test y cubrir solo Escape + que el asa tiene los `attributes` de dnd-kit (`aria-roledescription`); el resto va al QA.
- [x] 3.11 RED `WallBuilder.test.tsx`: pista de primer uso — sin flag se muestra; "Entendido" la oculta y escribe `localStorage['wall-builder:dnd-hint-dismissed']='1'`; con flag no aparece; `localStorage.getItem/setItem` que tiran ⇒ se muestra, se oculta al descartar y no rompe.
- [x] 3.12 GREEN `WallBuilder.tsx`: banda de pista (`rounded-md border bg-muted/50 p-3 text-sm`, ícono `GripVertical`, botón "Entendido" 44 px), lectura en `useEffect` con `try/catch`.
- [x] 3.13 Mutación de UI: mover `listeners` del asa a la fila entera ⇒ algún test (asa con `attributes`, o fila sin `aria-roledescription`) debe fallar; si ninguno falla, agregar el assert que lo detecte. `tsc --noEmit` limpio.

## Fase 4: Mobile-first (hojas + carrusel)

- [x] 4.1 `WallBuilder.tsx`: extraer `CatalogPanel` interno; render inline `hidden md:block` y, en móvil, botón "Agregar canales (a: <grupo activo>)" `md:hidden` que abre `Sheet side="bottom"` con `max-h-[80dvh]` y scroll propio.
- [x] 4.2 `WallBuilder.tsx`: contenedor `flex flex-col md:flex-row`; columnas en carrusel `flex snap-x snap-mandatory overflow-x-auto` con columnas `w-[85vw] max-w-xs shrink-0 snap-start md:w-64`; sin scroll horizontal de la página fuera del carrusel.
- [x] 4.3 `WallBuilder.tsx`: con `useIsMobile` (`hooks/use-mobile.ts`), "Mover a…" y "Más acciones" se abren como `Sheet side="bottom"` con opciones `min-h-11`, cerrables con botón y Escape; en escritorio siguen como `DropdownMenu`.
- [x] 4.4 `WallBuilder.test.tsx`: con `useIsMobile` mockeado en `true` — el botón "Agregar canales" abre el catálogo en hoja y agregar un canal lo incorpora al grupo activo; "Mover a…" abre hoja y mueve; el asa y "Mover a…" siguen visibles. Clases `min-h-11` presentes en asa, "Mover a…", "Más acciones", agregar y descartar pista (lo que jsdom sí puede afirmar).
- [x] 4.5 Correr la suite de `WallBuilder`, `WallManager`, `wall-editor`, `use-wall-autosave`, `SpectronetWall` juntas y `tsc --noEmit`.

## Fase 5: i18n + QA del usuario

- [x] 5.1 `dashboard/messages/es.json` y `en.json`: claves `charts.spectrogramsPage.wall.*` — asa ("Arrastrar {name}"), "Mover a…", "Mover grupo a…", "Más acciones", Subir/Bajar/Quitar, "Agregar canales (a: {group})", "Columna {n}", estados (guardando, guardado, no se guardó, reintentar, sesión, "Este muro ya no existe"), pista de primer uso + "Entendido", "Suelte acá", anuncios dnd-kit (inicio, sobre, fin, cancelado) e instrucciones de lector. Español en usted.
- [x] 5.2 Reemplazar textos provisorios de las fases 2-4 por las claves; correr `dashboard/messages/parity.test.ts` y los tests de componentes (que deben buscar por el texto en español real).
- [x] 5.3 Auditoría de hex: `rg -n "#[0-9a-fA-F]{3,8}\b" dashboard/components/WallBuilder.tsx dashboard/components/WallManager.tsx` sin resultados; correr el test anti-hex del repo (`chart-chrome.test.ts`) por las dudas.
- [x] 5.4 Verificación final: suite completa de vitest del dashboard + `tsc --noEmit`; anotar en el PR las mutaciones hechas (1.9, 2.7, 2.11, 3.13) y su resultado rojo→verde.
- [x] 5.5 Checklist de QA para el usuario en el PR (prod, URL exacta de `/spectrograms` pestaña Muros, a 360 px y en escritorio, tema claro y oscuro):
  - Carrusel de columnas con snap, una por vista; la página no scrollea en horizontal.
  - "Agregar canales" abre la hoja; agregar y cerrar.
  - Aire entre filas, grupos y columnas; filas cómodas para el dedo (≥ 44 px).
  - La pista aparece la primera vez; "Entendido" la oculta y no vuelve al recargar.
  - Asa visible sin hover; deslizar el dedo fuera del asa scrollea sin arrastrar; long-press en el asa arrastra.
  - Durante el arrastre: chip elevado, origen atenuado, destinos válidos resaltados (columnas NO al arrastrar un canal), línea de inserción, "Suelte acá" en vacíos.
  - Con "reducir movimiento" del SO: sin escala ni animación al soltar; resaltado y línea siguen.
  - "Mover a…" en hoja mueve grupo y canal; Subir/Bajar/Quitar desde "Más acciones".
  - Teclado en escritorio: Tab al asa, Espacio, flechas, Espacio; Escape cancela.
  - Indicador: Guardando… → Guardado; recargar muestra el cambio; pasar a Tarjetas justo después de mover y volver conserva el cambio.
  - Cortar la red (DevTools offline) ⇒ "No se guardó" + Reintentar, el cambio sigue en pantalla; volver la red y Reintentar ⇒ Guardado.
  - Cada grupo tiene en el encabezado un botón "Elegir grupo" (tilde, ≥ 44 px): el activo se ve resaltado y "Agregar canales (a: …)" cae en ese grupo; tocar el cuerpo de la tarjeta también lo elige. Con lector de pantalla (VoiceOver), la tarjeta NO se anuncia como botón y el selector se anuncia como "Elegir grupo, seleccionado/no seleccionado".
  - Textos del armador en usted: sin sesión dice "Inicie sesión para guardar muros"; nombre repetido dice "Ya tiene un muro con ese nombre".

**Notas de cierre de Fase 5** (2026-12-06):
- 5.1/5.2: las claves ya existían desde las fases 2-4 (ningún texto quedó fijo en `WallBuilder`/`WallManager`; el escaneo solo encontró comentarios). Se pasaron a usted las 4 claves con voseo de `charts.spectrogramsPage.wall` (`emptyGroup`, `nameTaken`, `invalidLayout`, `needSession`; esta última es exclusiva del muro). Tests de `WallManager` actualizados al texto nuevo.
- Extra a11y: la tarjeta de grupo dejó de ser `role="button"` con controles anidados; el selector es un `<button aria-pressed>` explícito en el encabezado. Mutaciones: quitar su `onClick` ⇒ rojo (`aria-pressed` no cambia); reponer `role="button"` en la tarjeta ⇒ rojo. Ambas revertidas.
- 5.3: `rg` de hex sin resultados; `chart-chrome.test.ts` verde dentro de la suite.
- 5.4: suite completa 129 archivos / 1501 tests verdes; `tsc --noEmit` limpio. Las mutaciones 1.9, 2.7, 2.11 y 3.13 están registradas en sus tareas de fase.
