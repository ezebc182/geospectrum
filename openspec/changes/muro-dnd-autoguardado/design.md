# Design: Muro con drag & drop entre columnas y autoguardado

> Las decisiones del usuario del 2026-12-06 **pisan** a la propuesta donde difieren:
> (1) last-write-wins, sin backend; (2) se autoguarda TODO el layout de muros ya creados, crear y renombrar siguen con botón;
> (3) el armador entra **mobile-first completo** en este change; (4) ids de grupo efímeros del cliente;
> (5) estado de guardado inline con `aria-live` y "Reintentar".
>
> Ajustes posteriores del usuario (2026-12-06, segunda ronda):
> (6) **errores simples**: 401 → aviso de sesión; 404 → "Este muro ya no existe"; cualquier otro → "No se guardó" + Reintentar. Nunca se revierte lo local; NO hay "Guardar como nuevo" ni "Volver a lo último guardado".
> (7) **armador espacioso y con DnD evidente** ("necesito que sea super UI/UX con más espacio y que se entienda que se hace dnd"): el asa siempre visible es la affordance principal, NO un menú `⋯`; "Mover a…" es una acción visible en la fila; Subir/Bajar/Quitar quedan en `⋯` como secundarias.

## Technical Approach

Cambio 100 % frontend, en tres capas que se prueban por separado:

1. **Lógica pura** (`dashboard/lib/wall-editor.ts`): `moveGroupTo`, `moveChannelTo`, `resolveWallDrop`, `withGroupKeys`, `stripGroupKeys`. DnD, "Mover a…" y Subir/Bajar pasan TODOS por acá. Es lo único con lógica no trivial del lado de la edición y es 100 % testeable en jsdom.
2. **Autoguardado** (`dashboard/hooks/use-wall-autosave.ts`): debounce 800 ms, un solo PUT en vuelo, coalescencia del último layout, flush en desmontaje / `visibilitychange:hidden` / `pagehide` con `fetch(..., { keepalive: true })`. Testeable con fake timers.
3. **UI** (`WallBuilder.tsx`, `WallManager.tsx`): cableado de dnd-kit (molde del kanban de feedback), armador mobile-first (catálogo en `Sheet` inferior, columnas en carrusel `scroll-snap`), indicador de estado inline, y el fix del efecto que pisa el layout con cada revalidación de SWR.

Backend: **sin cambios**. `PUT /walls/{id}` (reemplazo completo name+layout, `wall_service.py:221-238`) alcanza.

## Architecture Decisions

### Decision: El editor se siembra SOLO al cambiar de muro (fix de `WallManager.tsx:103-115`)

**Choice**: un `loadedIdRef` recuerda qué muro está sembrado en el editor. El efecto sigue dependiendo de `[selectedId, walls]` (necesita `walls` para la primera carga, que llega async), pero solo hace `setName/setLayout` cuando `loadedIdRef.current !== selectedId` y el muro existe en la lista. Tras un PUT exitoso se actualiza el cache con la respuesta **sin revalidar**: `mutate(list => list?.map(w => w.id === saved.id ? saved : w), { revalidate: false })`. Al crear (`handleSave` en "nuevo"), se setea `loadedIdRef.current = saved.id` ANTES de `setSelectedId(saved.id)` para que el editor conserve su layout local (con sus keys) en vez de re-sembrarse del servidor.
**Alternatives considered**: (a) depender solo de `[selectedId]` — rompe la primera carga, porque `walls` todavía es `undefined` cuando se elige el muro por defecto; (b) `revalidateOnMount:false`/desactivar revalidación global — tapa el síntoma y sigue rompiéndose con cualquier `mutate()` futuro.
**Rationale**: es la causa raíz: el efecto confunde "llegó data nueva de la lista" con "el usuario eligió otro muro". Con autoguardado, la versión actual borra cambios hechos durante un PUT en vuelo. El ref separa las dos cosas con 3 líneas y sin tocar el flujo de duplicar (`pendingDuplicate`), que sigue igual.

### Decision: Hook `useWallAutosave` dentro de `WallManager`, sobre `updateWall` existente

**Choice**:

```
useWallAutosave({ wallId, savedName, layout, onSaved }) → { status, retry }
```

- `wallId === null` (muro "nuevo") ⇒ inerte.
- **Baseline**: al cambiar `wallId` se toma el `layout` actual como "ya guardado" (comparación por referencia — las operaciones puras devuelven el MISMO objeto en no-op, así que no hay PUT al cargar ni al hacer un no-op).
- Cambio de `layout` ⇒ `pending = { wallId, name: savedName, layout }` y (re)arranca un `setTimeout(800)`.
- Al vencer: si hay PUT en vuelo, no hace nada (lo retoma el `finally` del PUT); si no, envía `pending` y lo limpia.
- `finally` del PUT: si quedó un `pending` y el timer no está corriendo, lo envía (coalescencia: como máximo uno en vuelo y uno pendiente, siempre el último).
- **Flush** (envío inmediato del `pending`, sin esperar el debounce, con `keepalive: true`): en el cleanup del efecto de `wallId` (cambio de muro y desmontaje — p. ej. pasar a la pestaña Tarjetas), en `visibilitychange` → `hidden` y en `pagehide`.
- Estados: `idle | saving | saved | error | needSession | notFound`. `null` de `updateWall` (401) ⇒ `needSession`; `ApiStatusError` 404 ⇒ `notFound`; cualquier otro error (red, 5xx, 422) ⇒ `error`. **Nunca se revierte el layout local.** `retry()` reenvía el último layout no confirmado.
- El nombre que viaja es **`savedName`** (el último nombre confirmado por el servidor), NO el borrador del input: si no, el autoguardado renombraría en silencio, que es justo lo que la decisión 2 excluye. Renombrar sigue siendo el botón Guardar.

**Alternatives considered**: (a) `sendBeacon` para el flush — **descartado con evidencia**: solo hace POST y el endpoint es `PUT /walls/{id}`; además manda `Content-Type` limitado. La auth NO es obstáculo: el dashboard usa cookie de sesión (`credentials: 'include'`, `lib/walls.ts:16`; cookie `samesite="lax"` con `auth_cookie_domain`, `src/main.py:1394-1406`), no header `Authorization`, así que `fetch` con `keepalive` lleva la cookie igual que hoy. (b) Autoguardado con `useSWRMutation` — no aporta coalescencia ni flush, habría que construirlos igual. (c) Guardar en `localStorage` como respaldo — almacenamiento extra que nadie pidió.
**Rationale**: reusa `updateWall` (se le agrega un `init?: RequestInit` opcional para pasar `keepalive`), y toda la complejidad temporal queda en un hook chico testeable con fake timers. Un PUT a la vez evita que una respuesta vieja llegue después de una nueva y deje el servidor con el layout viejo (last-write-wins entre requests del mismo cliente sería un bug, no una decisión).

`keepalive` limita el body a 64 KiB: 120 canales × ~70 bytes ≈ 9 KiB, sobra. PUT + JSON cross-origin exige preflight CORS; los navegadores actuales soportan `keepalive` con preflight, pero es best-effort: el flush por `visibilitychange` (que dispara ANTES de que la página muera) es el que de verdad cubre móvil.

### Decision: Ids de grupo efímeros como campo `key?` opcional en `WallGroup`, quitado antes de persistir

**Choice**: `WallGroup` gana `key?: string` (documentado como "solo cliente, NO se persiste"). `withGroupKeys(layout)` asigna `g1`, `g2`… (contador de módulo) a los grupos que no la tienen y devuelve el MISMO objeto si ya todos tienen. `WallManager` lo aplica en un solo lugar: el `onChange` que le pasa a `WallBuilder` y al sembrar el editor. `stripGroupKeys(layout)` se aplica en el payload de `createWall`/`updateWall` (dentro del hook y de `handleSave`).
**Alternatives considered**: (a) array paralelo `groupIds[][]` sincronizado por cada operación — duplica TODAS las operaciones puras y es fácil desincronizar; (b) `WeakMap` por identidad del objeto grupo — `mapGroup` crea un grupo nuevo en cada rename/addChannel y la identidad se pierde; (c) persistir el id (Open Question 4-B) — descartado por el usuario.
**Rationale**: como todas las operaciones existentes hacen `{ ...g, ... }`, la key sobrevive sola a renombrar, agregar canales y mover, sin tocar ninguna operación. Costo: un campo opcional en un tipo compartido y la obligación de quitarlo antes del PUT — cubierta por un test que verifica que el payload enviado no tiene `key` (el backend la aceptaría en silencio, `wall_service.py:132-161`, así que el test es la única red).

### Decision: Operaciones `moveGroupTo` / `moveChannelTo` con semántica de índice final

**Choice**: `to.index` es la **posición final** en el contenedor destino después de quitar el item del origen (semántica de `arrayMove` de dnd-kit), clampeada a `[0, length]`. Origen inexistente, destino inexistente o mismo lugar ⇒ devuelve el MISMO `layout`. `moveGroup`/`moveChannel` (±1) quedan y se reimplementan sobre las nuevas para tener una sola lógica.
**Alternatives considered**: índice de inserción "antes de X" (pre-remoción) — en el mismo contenedor obliga a corregir ±1 según la dirección, fuente clásica de off-by-one.
**Rationale**: es lo que ya devuelve dnd-kit en `over`, así `resolveWallDrop` no traduce índices.

### Decision: `resolveWallDrop` pura con `data` tipada en cada draggable/droppable (molde `resolveDrop`)

**Choice**: cada nodo dnd-kit lleva `data` con su posición actual:

| id | Hook | `data` |
|----|------|--------|
| `grp:<key>` | `useSortable` (en `SortableContext` de la columna) | `{ type: 'group', col, group }` |
| `ch:<SCNL>` | `useSortable` (en `SortableContext` del grupo) | `{ type: 'channel', col, group, index }` |
| `col:<ci>` | `useDroppable` (cuerpo de columna) | `{ type: 'column', col }` |
| `body:<key>` | `useDroppable` (lista de canales del grupo, incluye vacío) | `{ type: 'groupBody', col, group }` |

`resolveWallDrop({ active, over })` → `WallMove | null`:
- grupo sobre grupo `(c,g)` ⇒ `moveGroupTo` a `{col:c, index:g}`; sobre canal o cuerpo de grupo `(c,g)` ⇒ igual; sobre columna `c` ⇒ al final.
- canal sobre canal `(c,g,i)` ⇒ `moveChannelTo` a `{c,g,i}`; sobre grupo o cuerpo `(c,g)` ⇒ al final de ese grupo; sobre columna ⇒ `null` (un canal no vive suelto en una columna).
- `over === null` o datos inválidos ⇒ `null`.

Solo `onDragEnd` (sin `onDragOver`): no hay reacomodo en vivo entre contenedores; el `DragOverlay` muestra el título/label mientras se arrastra y al soltar se aplica la operación.
**Alternatives considered**: reacomodo en vivo con `onDragOver` (el ejemplo multi-container de dnd-kit) — más código, estado temporal duplicado y más superficie para bugs con autoguardado disparándose a mitad del arrastre.
**Rationale**: mismo patrón probado del kanban (`FeedbackBoard.tsx:43-53`): la decisión se testea sin puntero; el cableado queda tonto.

### Decision: Sensores `MouseSensor` + `TouchSensor` + `KeyboardSensor`, arrastre solo desde el asa

**Choice**:
- `MouseSensor { activationConstraint: { distance: 5 } }`
- `TouchSensor { activationConstraint: { delay: 250, tolerance: 5 } }`
- `KeyboardSensor { coordinateGetter: sortableKeyboardCoordinates }`
- `collisionDetection: closestCorners`.
- Asa dedicada (`setActivatorNodeRef` + `listeners`/`attributes` SOLO en el asa), con `touch-action: none` (`touch-none`) **solo en el asa**: el resto de la fila y la columna conservan el scroll nativo.
- `accessibility.announcements` y `screenReaderInstructions` en español vía i18n.

**Alternatives considered**: `PointerSensor` (lo que usan Tarjetas y el kanban) — **no sirve acá**: los eventos de puntero cubren también el táctil, así que convivir con `TouchSensor` dispara los dos; y un solo `PointerSensor` no permite distintas restricciones para mouse y dedo. La doc de dnd-kit recomienda `MouseSensor`+`TouchSensor` justamente para esto.
**Rationale**: long-press solo en el asa ⇒ el scroll del carrusel y de la columna no dispara arrastres; teclado obligatorio por accesibilidad.

### Decision: Armador mobile-first con CSS, `useIsMobile` solo para el menú de acciones

**Choice**:
- Contenedor: `flex flex-col md:flex-row`.
- **Catálogo**: el mismo panel se renderiza inline en `md+` (`hidden md:block`) y, en móvil, detrás de un botón "Agregar canales (a: <grupo activo>)" (`md:hidden`) que abre `Sheet side="bottom"` (`components/ui/sheet.tsx`) con `max-h-[80dvh]` y lista con scroll propio. Se extrae un subcomponente interno `CatalogPanel` para no duplicar markup.
- **Columnas**: `flex snap-x snap-mandatory overflow-x-auto` con columnas `w-[85vw] max-w-xs shrink-0 snap-start md:w-64`: a 360 px se ve una columna y el borde de la siguiente (pista de que hay más).
- **Áreas táctiles**: todo botón del armador `min-h-11 min-w-11` (44 px) por defecto, achicado solo con puntero fino: `[@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8` (Tailwind 3.4 no trae la variante `pointer-fine`, va como variante arbitraria). Default grande = mobile-first; una tablet táctil de 1024 px también recibe 44 px, cosa que un breakpoint por ancho no garantiza.
- **Filas** (el asa va PRIMERO, a la izquierda, que es donde el ojo busca "esto se agarra"):
  - canal = `asa · label (truncate, flex-1) · ⇄ Mover a… · ⋯` — "Mover a…" es botón de ícono `ArrowRightLeft` con `aria-label`, siempre visible.
  - grupo = cabecera `asa · título editable (flex-1) · ⋯` + pie del grupo con el botón de texto **"Mover grupo a…"** (visible, no escondido en el menú).
  - El menú `⋯` ("Más acciones") reúne SOLO lo secundario: **Subir / Bajar / Quitar**. Es `DropdownMenu` en escritorio y `Sheet side="bottom"` en móvil (`useIsMobile`, `hooks/use-mobile.ts`). "Mover a…" usa el mismo par Dropdown/Sheet y lista columnas (grupo) o `Columna N · TÍTULO` (canal), con el destino actual deshabilitado (molde `FeedbackCard.tsx:83-108`).
  - Cuenta a 360 px (columna ~306 px, padding `px-3`): asa 44 + Mover 44 + ⋯ 44 + gaps ≈ 150 px ⇒ ~150 px para el label del canal. Alcanza para un SCNL (`C1.STA.00.HHZ`) o una etiqueta corta; lo que no entra trunca con `title`.
- Sin affordances solo-hover: se elimina el `hover:text-destructive` como única señal; los íconos tienen `aria-label` y el asa siempre visible.

**Alternatives considered**: (a) mantener ↑/↓/🗑 inline además del asa y "Mover a…" — a 360 px son 6 × 44 px = 264 px por fila en una columna de ~306 px: inusable; (b) `useIsMobile` para todo el layout — flash de layout en hidratación (el hook arranca en `false`) y ramas duplicadas en tests; (c) todo (incluido "Mover a…") dentro de `⋯` — era la versión anterior de este design; el usuario la descartó porque esconde el reordenamiento y no comunica que se puede arrastrar.
**Rationale**: CSS resuelve el layout sin JS ni flash; el único lugar donde la diferencia es de comportamiento (menú vs hoja) usa el hook que ya existe. Un solo diseño de fila para todos los tamaños = menos código y un solo camino que testear. Costo: en escritorio, Subir/Bajar pasa de un click a dos (abrir menú); el DnD con mouse y "Mover a…" visible lo compensan.

### Decision: Armador espacioso y arrastre que se entiende sin explicación

**Choice** (todo con tokens del tema — `primary`, `muted`, `border`, `ring`, `background` — y utilidades de Tailwind 3.4; CERO hex, regla de `chart-chrome`; sin dependencias nuevas):

- **Espacio**: filas de canal `min-h-11` (44 px) con `px-3 py-2` y `gap-2`; separación entre canales `space-y-1.5`; grupos como tarjeta `rounded-lg border bg-card p-3` con `space-y-4` entre grupos; columnas `p-3` con `gap-4` (móvil) / `md:gap-6` entre columnas. Cabecera de columna con su nombre ("Columna 2") y conteo de canales.
- **Asa siempre visible**: `GripVertical` (lucide, ya usado en `SortableSpectrogramCard.tsx` y `FeedbackCard.tsx`) en botón de 44×44, `text-muted-foreground`, `cursor-grab active:cursor-grabbing` (solo cambia el cursor en desktop; en táctil no aplica), `touch-none`, `aria-label` "Arrastrar <label/título>" y `aria-roledescription` de dnd-kit. Nunca `opacity-0 group-hover:opacity-100`.
- **Pista de primer uso**: banda arriba de las columnas, `rounded-md border bg-muted/50 p-3 text-sm` con ícono `GripVertical` y el texto "Arrastre los grupos y canales desde el asa para reordenarlos o moverlos de columna. También puede usar «Mover a…»." + botón "Entendido" (44 px). Al descartarla se guarda `localStorage['wall-builder:dnd-hint-dismissed'] = '1'`; lectura/escritura en `try/catch` (Safari privado y cuota tiran) con fallback a mostrarla, mismo criterio tolerante que `lib/helicorder-settings.ts`. Se lee en un `useEffect` (no en el render) para no romper la hidratación.
- **Durante el arrastre** (estado de `useDndContext().active` / `isOver` / `isDragging`, sin `onDragOver` ni estado propio):
  - `DragOverlay` con el mismo chip de texto de la fila, `shadow-lg ring-1 ring-border bg-background` y `motion-safe:scale-[1.03] motion-safe:rotate-[0.5deg]` (alzado).
  - Origen atenuado: `isDragging` ⇒ `opacity-40` + borde punteado (la fila queda como "hueco").
  - Destinos válidos resaltados mientras hay un `active`: los contenedores compatibles (cuerpos de grupo si se arrastra un canal; columnas si se arrastra un grupo) reciben `outline-dashed outline-2 outline-primary/40 bg-primary/5`; el que está bajo el puntero (`isOver`) sube a `outline-primary bg-primary/10`. La compatibilidad NO es lógica nueva: es `resolveWallDrop({ active, over: { data: { current: containerData } } }) !== null` — misma función que decide el drop, así resaltado y resultado no pueden divergir.
  - Línea de inserción: el ítem `isOver` (canal o grupo) dibuja una barra `h-0.5 rounded-full bg-primary` en su borde superior (posición final = índice del `over`, coherente con la semántica de índice final). Dentro del mismo contenedor además se desplazan los hermanos (`verticalListSortingStrategy`).
  - Contenedor vacío (grupo sin canales, columna sin grupos): siempre muestra una zona `min-h-16 rounded-md border-2 border-dashed border-muted-foreground/30 text-muted-foreground` con "Suelte acá" (mismo molde que `FeedbackColumn.tsx:43`); con arrastre compatible encima se resalta como cualquier destino.
- **`prefers-reduced-motion`**: transiciones con `motion-safe:` (`transition-transform`, escala del overlay); `DragOverlay dropAnimation={null}` y `transition: null`/`undefined` en `useSortable` cuando `matchMedia('(prefers-reduced-motion: reduce)')` coincide (mismo patrón de `LandingHero.tsx:103-105`). El resaltado de destinos y la línea de inserción NO son animación: se mantienen.

**Alternatives considered**: (a) reacomodo en vivo entre contenedores con `onDragOver` para que "se vea" dónde cae — la línea de inserción + resaltado comunica lo mismo sin estado temporal duplicado (ver decisión de `resolveWallDrop`); (b) pista como tooltip/coachmark flotante — depende de hover o de posicionamiento, frágil a 360 px; una banda en el flujo es más simple y accesible; (c) guardar el "visto" de la pista en el backend — almacenamiento de servidor para una preferencia cosmética, no.
**Rationale**: decisión 7 del usuario. El asa visible + "Suelte acá" en vacíos + destinos resaltados son las tres señales que hacen evidente que se arrastra; todo sale de estado que dnd-kit ya expone, sin lógica nueva salvo la lectura/escritura de la pista.

### Decision: Indicador de guardado inline con `aria-live`

**Choice**: junto al input de nombre, un `<span role="status" aria-live="polite">` con: "Guardando…", "Guardado", "No se guardó" + botón **Reintentar** (≥44 px), "Iniciá sesión para guardar" (`needSession`), "Este muro ya no existe". El `outcome` del botón Guardar (crear/renombrar: `nameTaken`, `invalidLayout`…) se mantiene como está, en el mismo lugar. El botón Guardar en un muro existente queda habilitado solo si `name.trim() !== savedName` (renombrar); en "nuevo", como hoy.
**Alternatives considered**: toast — se pierde para lector de pantalla si se cierra solo y no ofrece Reintentar persistente.
**Rationale**: decisión 5 del usuario; patrón del `outcome` existente.

### Decision: Efectos colaterales mínimos fuera del armador

**Choice**: tras cada autoguardado OK, `mutate('broadcast-user-walls')` (SWR global) para que la cartelera del globo (`GlobeBroadcastOverlay.tsx:243`, `revalidateOnFocus:false`) no muestre el layout viejo. En `SpectronetWall.tsx:33` la key del grupo pasa de `group.title` a `group.key ?? group.title`: hoy renombrar un grupo remonta TODAS sus tiras en la preview (WS + historial) en cada tecla, y dos grupos con el mismo título colisionan.
**Alternatives considered**: dejarlos para otro corte.
**Rationale**: una línea cada uno; el segundo empeora con autoguardado porque se edita más en vivo. Mover entre contenedores sigue remontando (otro padre), aceptado en la propuesta.

## Data Flow

```
 catálogo / asa DnD / ⋯ Acciones
              │  (WallBuilder, controlado)
              ▼
   op pura (wall-editor.ts) ──► onChange(next)
                                    │
                    WallManager: setLayout(withGroupKeys(next))
                     │                         │
                     ▼                         ▼
     preview SpectronetWall        useWallAutosave(wallId, savedName, layout)
                                               │ debounce 800 ms
                                               ▼
                           updateWall(id, { name: savedName,
                                            layout: stripGroupKeys(layout) })
                                               │
                     ok ──► mutate('walls-list', map(saved), {revalidate:false})
                     │      mutate('broadcast-user-walls')
                     │      (el editor NO se re-siembra: loadedIdRef === selectedId)
                     └ err ─► status = error | needSession | notFound  (layout local intacto)
```

Secuencia del caso crítico (cambio durante un PUT en vuelo):

```
user      WallManager         hook                    API
 │ mueve A ─► layout=L1 ─────► timer 800ms
 │                              └─► PUT(L1) ──────────►
 │ mueve B ─► layout=L2 ─────► pending=L2, timer
 │                              timer vence: en vuelo ⇒ espera
 │                              ◄────────── 200(L1) ───┤
 │                              mutate(sin revalidar)   │
 │                              finally: pending ⇒ PUT(L2) ─►
 │  (editor sigue mostrando L2: el efecto de carga NO corre de nuevo)
```

Flush:

```
cambio de pestaña Tarjetas / cambio de muro ─► cleanup del efecto ─► PUT(pending, keepalive)
pestaña oculta / app a segundo plano (móvil) ─► visibilitychange:hidden ─► PUT(pending, keepalive)
cierre / navegación ─► pagehide ─► PUT(pending, keepalive)
```

## File Changes

| File | Action | Description |
|------|--------|-------------|
| `dashboard/lib/types.ts` | Modify | `WallGroup.key?: string` documentado como solo-cliente |
| `dashboard/lib/wall-editor.ts` | Modify | `moveGroupTo`, `moveChannelTo`, `resolveWallDrop`, `withGroupKeys`, `stripGroupKeys`, tipos `WallDragData`/`WallMove`; `moveGroup`/`moveChannel` reimplementadas sobre las nuevas |
| `dashboard/lib/wall-editor.test.ts` | Modify | Casos de las funciones nuevas |
| `dashboard/lib/walls.ts` | Modify | `updateWall(id, payload, init?)` para pasar `keepalive` |
| `dashboard/hooks/use-wall-autosave.ts` | Create | Hook de autoguardado |
| `dashboard/hooks/use-wall-autosave.test.ts` | Create | Fake timers: debounce, coalescencia, un PUT en vuelo, errores, flush |
| `dashboard/components/WallBuilder.tsx` | Modify | `DndContext`/`SortableContext`/`DragOverlay`, asa visible, "Mover a…" visible, menú `⋯` secundario (Dropdown/Sheet), `CatalogPanel` inline/Sheet, carrusel, layout espacioso, zonas "Suelte acá", resaltado de destinos, línea de inserción, pista de primer uso, reduced-motion |
| `dashboard/components/WallBuilder.test.tsx` | Modify | Subir/Bajar/Quitar por el menú `⋯`; "Mover a…" visible; catálogo en Sheet; pista (se muestra, se descarta, se recuerda, localStorage que tira); "Suelte acá" en vacíos |
| `dashboard/components/WallManager.tsx` | Modify | `loadedIdRef`, `withGroupKeys`/`stripGroupKeys`, hook, indicador `aria-live`, Guardar solo crear/renombrar |
| `dashboard/components/WallManager.test.tsx` | Modify | Test anti-pisado por revalidación; payload sin `key`; nombre del autoguardado = `savedName` |
| `dashboard/components/SpectronetWall.tsx` | Modify | Key de grupo `group.key ?? group.title` |
| `dashboard/messages/es.json`, `en.json` | Modify | `charts.spectrogramsPage.wall.*`: asa, acciones, mover a, agregar canales, estados de autoguardado (guardando, guardado, no se guardó, sesión, muro inexistente), reintentar, anuncios DnD, pista de primer uso + "Entendido", "Suelte acá" |

Sin cambios en `src/` ni en SQL.

## Interfaces / Contracts

```ts
// lib/types.ts
export interface WallGroup {
  title: string;
  channels: WallChannel[];
  /** Id efímero SOLO del cliente (dnd-kit). stripGroupKeys lo quita antes de persistir. */
  key?: string;
}

// lib/wall-editor.ts
export function moveGroupTo(
  layout: WallLayout,
  from: { col: number; group: number },
  to: { col: number; index: number },
): WallLayout;

export function moveChannelTo(
  layout: WallLayout,
  from: { col: number; group: number; index: number },
  to: { col: number; group: number; index: number },
): WallLayout;

export type WallDragData =
  | { type: 'group'; col: number; group: number }
  | { type: 'channel'; col: number; group: number; index: number }
  | { type: 'column'; col: number }
  | { type: 'groupBody'; col: number; group: number };

export type WallMove =
  | { kind: 'group'; from: { col: number; group: number }; to: { col: number; index: number } }
  | { kind: 'channel'; from: { col: number; group: number; index: number }; to: { col: number; group: number; index: number } };

/** Tipado laxo, como DropLike del kanban: testeable sin fabricar el DragEndEvent. */
export interface WallDropLike {
  active: { data: { current?: unknown } };
  over: { data: { current?: unknown } } | null;
}
export function resolveWallDrop(event: WallDropLike): WallMove | null;
export function applyWallMove(layout: WallLayout, move: WallMove): WallLayout;

export function withGroupKeys(layout: WallLayout): WallLayout; // mismo objeto si ya están todas
export function stripGroupKeys(layout: WallLayout): WallLayout;

// lib/walls.ts
export function updateWall(id: string, payload: WallPayload, init?: RequestInit): Promise<Wall | null>;

// hooks/use-wall-autosave.ts
export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'needSession' | 'notFound';
export function useWallAutosave(args: {
  wallId: string | null;          // null ⇒ inerte (muro "nuevo")
  savedName: string;              // último nombre confirmado; el autoguardado NO renombra
  layout: WallLayout;
  onSaved: (wall: Wall) => void;  // WallManager actualiza el cache SWR sin revalidar
  debounceMs?: number;            // default 800
}): { status: AutosaveStatus; retry: () => void };
```

## Testing Strategy

jsdom no hace layout ni simula arrastre por puntero/táctil (lección ya registrada: `jsdom-no-hace-layout-tests-ciegos-a-recortes`). Por eso la lógica se empuja a funciones puras y al hook.

| Layer | What to Test | Approach |
|-------|-------------|----------|
| Unit (puro) | `moveGroupTo`/`moveChannelTo`: entre columnas, a columna vacía, a grupo vacío de otra columna, mismo contenedor ↑ y ↓ (semántica de índice final), índice fuera de rango clampeado, origen/destino inválido y mismo lugar ⇒ **misma referencia**; conservan `key` | vitest, `wall-editor.test.ts` |
| Unit (puro) | `resolveWallDrop`: cada combinación de la tabla (grupo/canal × grupo/canal/columna/cuerpo), canal sobre columna ⇒ null, `over` null ⇒ null, data inválida ⇒ null | vitest |
| Unit (puro) | `withGroupKeys` idempotente y misma referencia si ya hay keys; `stripGroupKeys` no deja `key` en ningún grupo | vitest |
| Unit (hook) | debounce (nada antes de 800 ms); coalescencia (3 cambios ⇒ 1 PUT con el último); un PUT en vuelo + cambio ⇒ segundo PUT al resolver el primero, nunca dos simultáneos; sin PUT al cargar ni ante no-op; 401 ⇒ `needSession`, 404 ⇒ `notFound`, 500/red ⇒ `error` sin tocar el layout; `retry` reenvía; desmontaje con pendiente ⇒ PUT con `keepalive: true`; `visibilitychange` hidden ⇒ flush; `wallId` null ⇒ inerte; el `name` enviado es `savedName` | `renderHook` + `vi.useFakeTimers()` + `updateWall` mockeado con promesas controladas a mano |
| Integración (componente) | **Anti-pisado**: con un PUT en vuelo, hacer un cambio, resolver el PUT y forzar `mutate()` ⇒ el editor conserva el cambio. Payload sin `key`. Crear muro ⇒ no re-siembra | `WallManager.test.tsx` con `lib/walls` mockeado |
| Integración (componente) | "Mover a…" (botón visible, no dentro de `⋯`) mueve grupo/canal entre columnas; menú `⋯` Subir/Bajar/Quitar; catálogo accesible desde el botón móvil; asa con `aria-label` presente en cada fila sin hover; "Suelte acá" en grupo y columna vacíos; pista de primer uso: visible sin flag, "Entendido" la oculta y escribe la flag, con flag no aparece, `localStorage` que tira ⇒ se muestra y no rompe | `WallBuilder.test.tsx`; Radix: abrir con teclado/`pointerDown`, no `fireEvent.click` (lección `radix-tabs-forcemount…`) |
| Mutación | Reintroducir el efecto viejo (re-sembrar en cada revalidación) ⇒ el test anti-pisado TIENE que fallar; quitar `stripGroupKeys` del hook ⇒ falla el test de payload; quitar el guard de "en vuelo" ⇒ falla el de un-solo-PUT | Mutar, correr, revertir (`git diff --stat` antes de correr, por la lección de `sd -s`) |
| QA manual (usuario, en prod) | A 360 px: carrusel, catálogo en hoja, long-press en el asa sin robar el scroll, "Mover a…" en hoja, áreas de 44 px, aire entre filas/grupos/columnas; durante el arrastre: overlay alzado, origen atenuado, destinos resaltados, línea de inserción, "Suelte acá"; con "reducir movimiento" del SO activo: sin escala ni animación de soltado; teclado (Espacio/flechas/Espacio) en escritorio; recargar tras mover; pasar a Tarjetas inmediatamente después de mover y volver; tema claro y oscuro | URL exacta y checklist en el PR (lección `qa-visual-lo-hace-el-usuario`) |

`tsc --noEmit` limpio. Tests con `./node_modules/.bin/vitest` (no `npx`).

## Migration / Rollout

No migration required. Sin cambio de contrato ni de formato JSON (la `key` se quita antes de persistir). Rollback = `git revert` del PR + redeploy de Vercel. Los muros guardados por autoguardado son indistinguibles de los guardados a mano.

## Open Questions

- [x] Subir/Bajar en el menú `⋯`: resuelto por la decisión 7 del usuario (secundarias en `⋯`; lo principal es el asa y "Mover a…" visibles).
- [ ] Ninguna bloqueante.
