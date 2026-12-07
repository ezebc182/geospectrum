## Exploration: drag & drop de grupos y canales en el muro + autoguardado

### Current State

- **Modelo**: `WallLayout → columns[] → groups[] {title, channels[{channel, label}]}` + `showMetrics` (`dashboard/lib/types.ts:343-364`). Los grupos NO tienen id; los canales son únicos por muro solo por convención del cliente (`hasChannel` en `dashboard/lib/wall-editor.ts:27`); el backend no valida duplicados ni rechaza claves extra (`src/services/wall_service.py:132-161`).
- **Persistencia**: tabla `walls` (`deploy/sql/migrations/013_walls.sql`), una fila por muro con `user_id NOT NULL`, layout JSONB opaco, `UNIQUE(user_id, name)`. CRUD en `src/api/routers/walls.py`: `GET /walls`, `POST /walls`, `PUT /walls/{id}` (reemplazo completo name+layout), `DELETE /walls/{id}`, `GET /walls/global` (público, virtual). No hay `PATCH` ni control de versión: `UPDATE ... WHERE id=$1 AND user_id=$2` es last-write-wins (`wall_service.py:221-238`).
- **Autorización**: por ownership en el WHERE; un muro ajeno da 404 indistinguible de inexistente (`walls.py:1-6`). `list_for_user` solo devuelve los muros propios. **No existen muros compartidos**: los temáticos/mega wall que siembra `scripts/seed_thematic_walls.py` son filas con `--owner <uuid>`, o sea, privados de ese usuario. El "Global" no es una fila y no es editable (solo se duplica, `WallManager.tsx:6,178-185`).
- **Cliente**: `dashboard/lib/walls.ts` (401 ⇒ null, resto ⇒ `ApiStatusError`).
- **Editor actual**: la pestaña Muro (`app/(app)/spectrograms/page.tsx:304`) monta `WallManager` (`components/WallManager.tsx`): selector de muros, nombre, botón **Guardar explícito** (`handleSave`, líneas 128-150), `WallBuilder` (catálogo + estructura) y una **preview en vivo** con `SpectronetWall`. `WallBuilder` (`components/WallBuilder.tsx`) ya reordena con flechas ↑/↓ **solo dentro de la misma columna/grupo** (`moveGroup`, `moveChannel` en `wall-editor.ts:76-98`). No hay forma de mover entre columnas ni entre grupos.
- **DnD instalado**: `@dnd-kit/core ^6.3.1`, `@dnd-kit/sortable ^10`, `@dnd-kit/utilities` (`dashboard/package.json:15-17`). Dos usos:
  - Tarjetas: `SortableContext` + `PointerSensor{distance:5}` sin `KeyboardSensor` ni `TouchSensor` (`spectrograms/page.tsx:141,402`).
  - Kanban de feedback: multi-contenedor con `useDraggable`/`useDroppable`, `PointerSensor + KeyboardSensor`, asa de arrastre dedicada y menú **"Mover a…"** (Radix DropdownMenu) como alternativa sin arrastre, con la decisión del drop extraída a función pura testeable `resolveDrop` (`components/feedback/FeedbackBoard.tsx:36-50,120-131`, `FeedbackCard.tsx:54-120`). Es el precedente directo. Ojo: su asa es `size-7` (28 px), NO cumple el mínimo táctil de 44 px.
- **Costo de las tiras**: cada `SpectronetStrip` monta un `LiveSpectrogramCanvas` que pide historial y abre **un WebSocket propio** (`LiveSpectrogramCanvas.tsx:94-117`). En `SpectronetWall` los grupos tienen `key={group.title}` y las columnas `key={index}` (`SpectronetWall.tsx:31-43`): mover un grupo o canal a OTRA columna/grupo desmonta y remonta sus tiras ⇒ reconexión WS + refetch de historial. Títulos de grupo duplicados además colisionan como key.

### Hallazgos que condicionan el diseño

1. **El efecto de carga pisa la edición local**: `WallManager.tsx:103-115` corre con `[selectedId, walls]` y hace `setLayout(wall.layout)`. Hoy `handleSave` llama `mutate()` después de guardar; con autoguardado, cada revalidación de la lista reemplazaría el layout del editor por el del servidor, **borrando cambios hechos mientras el PUT estaba en vuelo**. Hay que dejar de recargar el editor en cada revalidación (cargar solo al cambiar `selectedId`, o `mutate(data, {revalidate:false})` con la respuesta del PUT).
2. **Desmontaje con guardado pendiente**: `WallManager` se desmonta al cambiar a la pestaña Tarjetas o al navegar; un debounce pendiente se pierde si no se hace flush en el cleanup / `pagehide`.
3. **Los grupos necesitan id estable para dnd-kit** (ids únicos por item). Canal sí es único (`channel`). Para grupos: id efímero del cliente (no persistido) vs. persistir `id` en el JSONB (el backend lo aceptaría en silencio, pero el Global y los muros viejos no lo tienen).
4. **El muro "nuevo" no tiene id**: autoguardar exige un `PUT /walls/{id}`; un muro sin crear (sin nombre) no puede autoguardarse.
5. **`WallBuilder` no es mobile-first**: catálogo `w-64` fijo al lado de columnas `w-64` en fila (`WallBuilder.tsx:68-127`); botones de ícono `h-3 w-3` sin área táctil. A 360 px es inusable.

### Approaches

1. **DnD en el armador (`WallBuilder`), preview solo de lectura** — filas livianas (texto), sin canvases durante el drag.
   - Pros: el drag no toca WebSockets; 120 filas de texto arrastran fluido; reusa el molde del kanban (asa + "Mover a…" + función pura de drop).
   - Cons: el usuario arrastra una representación, no la tira real; la preview remonta tiras al soltar.
   - Effort: Medio.
2. **DnD directo sobre el muro en vivo (`SpectronetWall`)** — arrastrar las tiras reales.
   - Pros: WYSIWYG, más cercano al "como cards".
   - Cons: hasta 120 canvases con WS reacomodándose durante el drag; cada cruce de contenedor remonta ⇒ tormenta de reconexiones; el muro está dimensionado sin gap ni asas (estética SPECTRONET), meter asas de 44 px lo rompe; mezcla cartelera de lectura con edición.
   - Effort: Alto.
3. **Solo "Mover a…" sin arrastre** — menú por item para elegir columna/grupo destino.
   - Pros: mínimo código, accesible y táctil por diseño.
   - Cons: no cumple el pedido explícito de dnd.
   - Effort: Bajo. (Igual se necesita como fallback móvil en 1.)

### Recommendation

Approach 1 + el menú de approach 3 como fallback móvil/teclado. Operaciones puras nuevas en `wall-editor.ts` (mover grupo a columna/posición, mover canal a grupo/posición) para que DnD, menú y flechas compartan la misma lógica testeable. Autoguardado con debounce, un solo PUT en vuelo y coalescencia del último estado, sin rollback destructivo.

### Risks

- Pisado de la edición local por la revalidación de SWR (hallazgo 1) — bloqueante si no se corrige.
- Last-write-wins entre dos pestañas del mismo usuario (no hay versión en `walls`).
- Pérdida del último cambio al desmontar con debounce pendiente.
- Drag táctil dentro de una columna con scroll: conflicto con el scroll nativo.
- Remontaje de tiras (WS) en la preview tras cada movimiento entre contenedores.

### Ready for Proposal

Sí. Hay decisiones de producto para el usuario (ver Open Questions de la propuesta).
