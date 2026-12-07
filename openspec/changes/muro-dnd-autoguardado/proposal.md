# Proposal: Muro con drag & drop entre columnas y autoguardado

## Intent

Paso 5 del backlog beta (dic-2026) y primer corte del pedido del 2026-09-01 ("unificar cards/walls: poder armar un wall con dnd como tiene cards … mover en columnas").

Hoy el armador de muros (`WallBuilder`) solo reordena con flechas ↑/↓ **dentro** de la misma columna o grupo (`moveGroup`/`moveChannel`, `dashboard/lib/wall-editor.ts:76-98`). Para pasar un grupo de la columna 1 a la 3, o un canal de "ANDES" a "PACÍFICO", el usuario tiene que borrarlo y volver a agregarlo desde el catálogo. Encima, cada cambio exige apretar **Guardar** (`WallManager.tsx:128-150`): si cambia de pestaña o cierra, pierde el trabajo.

Este change permite mover grupos entre columnas y canales entre grupos (de cualquier columna) por arrastre —con mouse, táctil y teclado— y con una acción "Mover a…" sin arrastre, y guarda solo.

## Scope

### In Scope

1. **Operaciones puras nuevas** en `dashboard/lib/wall-editor.ts` (inmutables, no-op devuelve el mismo objeto, como las existentes):
   - `moveGroupTo(layout, from: {col, group}, to: {col, index})`
   - `moveChannelTo(layout, from: {col, group, index}, to: {col, group, index})`
   Las flechas actuales, el DnD y el menú pasan todos por acá.
2. **DnD en el armador** (`WallBuilder`), con `@dnd-kit` ya instalado (sin dependencias nuevas): grupos arrastrables entre columnas; canales arrastrables entre grupos de cualquier columna; drop en grupo/columna vacía. Sensores: `PointerSensor` (mouse) + `TouchSensor` con `delay`/`tolerance` (long-press, para no robarle el scroll) + `KeyboardSensor` con `sortableKeyboardCoordinates`. Arrastre **solo desde un asa dedicada** (`setActivatorNodeRef`), con `touch-action: none` solo en el asa. Anuncios de lector de pantalla en español (`accessibility.announcements` de dnd-kit).
3. **Fallback sin arrastre "Mover a…"** por grupo y por canal, en hoja inferior (`components/ui/sheet.tsx`) en móvil: elegir columna (para grupos) o grupo destino (para canales). Mismo molde que el kanban de feedback (`FeedbackCard.tsx:83-108`).
4. **Áreas táctiles ≥ 44 px** en todo lo que este change agrega o toca dentro del armador (asa, "Mover a…", flechas, borrar). Sin affordances que dependan de hover.
5. **Autoguardado** de muros ya creados (`selectedId !== 'new'`): debounce (~800 ms) del layout, **un solo PUT en vuelo** y coalescencia del último estado; flush en desmontaje y en `pagehide`. Indicador de estado accesible (`aria-live="polite"`): "Guardando…" / "Guardado" / "No se guardó — Reintentar".
6. **Corregir el pisado de la edición local**: el efecto de `WallManager.tsx:103-115` recarga `layout` en cada revalidación de `walls`. Con autoguardado eso borraría cambios hechos durante un PUT en vuelo. El editor debe cargar desde el servidor **solo al cambiar de muro**, y tras cada PUT actualizar el cache de SWR con la respuesta sin re-sembrar el editor.
7. **Ids de grupo efímeros del cliente** para dnd-kit (no se persisten): los grupos no tienen id y los títulos pueden repetirse. Los canales usan su SCNL (único por muro).
8. Tests unitarios de las operaciones puras, de la función pura que resuelve el drop (patrón `resolveDrop`, `FeedbackBoard.tsx:43-50`) y del autoguardado (debounce, coalescencia, fallo sin rollback, flush al desmontar).

### Out of Scope

- **Detalle/ampliar una tira del muro** (la otra mitad del pedido de 2026-09-01). Es un flujo distinto (modal/hoja con el espectrograma grande, toggle vivo/24h, métricas) que no comparte código con el reordenamiento; meterlo acá duplica el riesgo y la superficie de QA. Va como corte siguiente.
- **DnD sobre el muro en vivo** (`SpectronetWall`, la preview y la cartelera del globo). Cada tira abre un WebSocket propio (`LiveSpectrogramCanvas.tsx:94-117`); arrastrar hasta 120 canvases y remontarlos al cruzar contenedores es una tormenta de reconexiones, y la estética SPECTRONET sin gaps no admite asas de 44 px. La preview sigue reflejando el resultado al soltar.
- **Reordenar columnas** entre sí (no está en el pedido; se puede agregar después con el mismo molde).
- **Rediseño mobile-first completo del armador** (catálogo `w-64` al lado de columnas en fila, `WallBuilder.tsx:68-127`). Ver Open Question 3: si no se incluye, el DnD queda accesible en móvil pero el armador entero sigue siendo apretado a 360 px.
- **Autoguardado del muro "nuevo"** (sin id) y del **nombre** del muro: siguen con el botón (ver Open Question 2).
- Control de concurrencia optimista en backend (ver Open Question 1).
- Muros compartidos/colaborativos: no existen (ver Hallazgos).
- Cambios de esquema SQL o de contrato de `/walls`.

## Hallazgos que corrigen premisas del pedido

- **No hay "muros ajenos" editables**: los muros son privados por `user_id` (`013_walls.sql:17`, `wall_service.py:198-249`). Los temáticos y el mega wall de `seed_thematic_walls.py` son filas del `--owner` que se pasó al sembrarlos; ningún otro usuario los ve. El "Global" es virtual y no editable (solo duplicar). El riesgo "editar un muro que no es mío" no aplica; el backend ya lo impide con 404.
- **El DnD de Tarjetas no es el molde**: usa solo `PointerSensor` sin teclado ni táctil configurado (`spectrograms/page.tsx:141`). El molde correcto es el kanban de feedback (multi-contenedor, teclado, asa, "Mover a…").
- El backend **no valida duplicados de canal** ni rechaza claves extra en el layout (`wall_service.py:132-161`); la unicidad la garantiza el cliente. Las operaciones de mover no agregan canales, así que no la rompen, pero queda anotado.

## Approach

1. **Lógica pura primero** (`wall-editor.ts`): `moveGroupTo`/`moveChannelTo` + una función `resolveWallDrop(active, over)` que traduce el evento de dnd-kit a una de esas operaciones. Todo lo demás es cableado.
2. **`WallBuilder`**: un `DndContext` (`closestCorners`, apto para listas verticales multi-contenedor) que envuelve las columnas; `SortableContext` por columna (grupos) y por grupo (canales), `verticalListSortingStrategy`. `DragOverlay` liviano (título/label en texto) para que la fila original no se deforme. Ids: canal → `ch:<SCNL>`; grupo → `grp:<id efímero>`; contenedores vacíos con `useDroppable`. Los ids efímeros de grupo se mantienen en un array paralelo en el estado del armador, sincronizado por las mismas operaciones puras (no se tocan `WallGroup` ni el JSON persistido).
3. **"Mover a…"**: `DropdownMenu` en escritorio, `Sheet` desde abajo en móvil; llama a las mismas operaciones con `index = final`.
4. **Autoguardado** en un hook `useWallAutosave(wallId, name, layout)` dentro de `WallManager`: `setTimeout` de debounce, ref con el último layout pendiente, un PUT a la vez (`updateWall`, que ya existe); al terminar, si hubo cambios mientras volaba, dispara otro. Errores:
   - **401** → estado "Iniciá sesión" (patrón `needSession` existente), conserva lo local.
   - **422** → layout inválido: se avisa y se ofrece "Volver a lo último guardado" (rollback explícito, no automático).
   - **404** → el muro fue borrado (p. ej. en otra pestaña): se avisa y se ofrece "Guardar como nuevo".
   - **red/5xx** → "No se guardó — Reintentar", conserva lo local, reintenta en el próximo cambio.
   Nunca se revierte en silencio: revertir destruye trabajo del usuario.
5. El botón **Guardar** queda solo para crear un muro nuevo y para renombrar (según Open Question 2).

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `dashboard/lib/wall-editor.ts` | Modified | `moveGroupTo`, `moveChannelTo`, `resolveWallDrop` (puras) |
| `dashboard/lib/wall-editor.test.ts` | Modified | Casos de mover entre columnas/grupos, bordes, no-op por referencia |
| `dashboard/components/WallBuilder.tsx` | Modified | `DndContext` multi-contenedor, asas, "Mover a…", áreas táctiles ≥ 44 px |
| `dashboard/components/WallBuilder.test.tsx` | Modified | "Mover a…" y teclado (el arrastre por puntero no es testeable en jsdom) |
| `dashboard/components/WallManager.tsx` | Modified | Hook de autoguardado, indicador de estado, fix del efecto que pisa el layout |
| `dashboard/components/WallManager.test.tsx` | Modified | Debounce, coalescencia, errores 401/404/422/red, flush al desmontar |
| `dashboard/messages/es.json`, `en.json` | Modified | Claves `charts.spectrogramsPage.wall.*` nuevas (asa, mover a, estados de guardado, anuncios DnD) |
| `src/` (backend) | Sin cambios | `PUT /walls/{id}` existente alcanza (salvo que se elija Open Question 1-B) |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Revalidación de SWR pisa la edición local durante un PUT en vuelo (`WallManager.tsx:103-115`) | **High** si no se corrige | In Scope #6: cargar solo al cambiar `selectedId`; actualizar el cache con la respuesta sin re-sembrar el editor; test que lo demuestre por mutación |
| Last-write-wins entre dos pestañas del mismo usuario | Med | Muros de un solo dueño; documentarlo. Si molesta, Open Question 1-B |
| Se pierde el último cambio al cambiar de pestaña/cerrar con debounce pendiente | Med | Flush en cleanup del hook y en `pagehide` (`fetch` con `keepalive: true`) |
| Long-press táctil peleando con el scroll de la columna | Med | Arrastre solo desde el asa con `touch-action:none` solo ahí; `TouchSensor` con delay; "Mover a…" como camino principal en móvil |
| Autoguardar en cada tecla del título de grupo genera muchos PUT | Low | Debounce + coalescencia: como máximo un PUT en vuelo y uno pendiente |
| Preview remonta tiras (WS + historial) al mover entre contenedores | Low | Esperado y acotado a lo movido; no se arrastran canvases. Corte posterior: keys estables en `SpectronetWall` |
| jsdom no simula arrastre por puntero ni layout | Med | Probar la lógica pura y el camino de teclado/"Mover a…" en unit; el arrastre táctil lo valida el usuario en QA visual en prod (360 px) |
| La cartelera del globo (SWR `broadcast-user-walls`, `revalidateOnFocus:false`) muestra el layout viejo hasta recargar | Low | Aceptado: ya pasaba con el guardado manual. Opcional: `mutate('broadcast-user-walls')` tras guardar |

## Rollback Plan

Cambio solo de frontend, sin migraciones ni cambio de contrato. Rollback = revertir el commit/PR del change (`git revert <sha>`) y redeploy de Vercel. Los muros guardados por autoguardado tienen el mismo formato JSON que los guardados a mano, así que no queda nada que limpiar en la base. Si solo el autoguardado diera problemas, se puede desactivar dejando el DnD (el hook se desmonta y vuelve el botón Guardar) sin tocar el resto.

## Dependencies

- `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` (ya instalados). Sin dependencias nuevas.
- `components/ui/sheet.tsx` y `dropdown-menu.tsx` existentes.
- Ninguna en backend (salvo Open Question 1-B).

## Success Criteria

- [ ] Un grupo se mueve de una columna a otra (y a una columna vacía) por arrastre con mouse, por teclado y por "Mover a…".
- [ ] Un canal se mueve a otro grupo de otra columna (y a un grupo vacío) por los tres caminos.
- [ ] En 360 px de ancho, el usuario puede mover grupos y canales sin arrastrar, con áreas táctiles ≥ 44 px, y el scroll de la columna no dispara arrastres accidentales.
- [ ] Tras un cambio en un muro existente, se guarda solo sin apretar nada; recargar la página muestra el cambio.
- [ ] Un cambio hecho mientras un PUT está en vuelo NO se pierde (test que falla si se reintroduce el efecto que pisa el layout).
- [ ] Con el backend caído, el cambio queda en pantalla con "No se guardó — Reintentar"; nunca se revierte en silencio.
- [ ] Cambiar a la pestaña Tarjetas inmediatamente después de mover dispara el guardado pendiente.
- [ ] Tests verdes y verificados por mutación sobre las operaciones puras y el hook de autoguardado; `tsc --noEmit` limpio.

## Open Questions (decide el usuario)

1. **Concurrencia entre pestañas**. (A) Last-write-wins, como hoy — cero backend, los muros son de un solo dueño. (B) Concurrencia optimista: el cliente manda el `updated_at` que conoce y el backend devuelve 409 si cambió (ojo: 409 ya significa "nombre duplicado", habría que distinguirlos). Recomendación: **A** en este corte.
2. **¿Qué se autoguarda?** (A) Todo el layout (mover, agregar/quitar canales y grupos, renombrar grupos, métricas) de muros ya creados; nombre del muro y creación siguen con botón. (B) Solo los movimientos por DnD/"Mover a…"; el resto sigue con Guardar. (C) Todo, incluido el nombre (con 409 inline). Recomendación: **A** — dos modelos de guardado en la misma pantalla confunden.
3. **¿Entra el armador mobile-first en este corte?** El armador a 360 px hoy es inusable (catálogo y columnas de `w-64` lado a lado). (A) Solo lo que este change toca cumple mobile (asas, menú, áreas táctiles); la reorganización del armador va en un change aparte de auditoría mobile. (B) Incluir acá: catálogo en hoja inferior, columnas en carrusel/scroll-snap horizontal. Recomendación: **A** para mantener el corte chico, pero B es lo que hace usable el DnD en celular de verdad.
4. **Ids de grupo**: (A) efímeros del cliente (sin cambio de formato). (B) persistir `id` en cada grupo del JSONB (el backend ya lo acepta en silencio; habría que generarlo para muros viejos y el Global al cargarlos). Recomendación: **A**.
5. **Indicador de guardado**: ¿texto inline junto al nombre del muro (como el `outcome` actual) o toast? Recomendación: inline + `aria-live`; toast solo para errores.
