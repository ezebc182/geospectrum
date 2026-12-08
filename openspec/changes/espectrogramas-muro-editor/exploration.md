## Exploration: /spectrograms como Muro + Editor (mobile-first) con importación de muros

### Current State

- `dashboard/app/(app)/spectrograms/page.tsx` tiene dos pestañas en `?tab=cards|wall`:
  - **Tarjetas** (default): lista de **ciudades** (`SeismicCity`), NO de canales, guardada **solo en `localStorage`** (`spectrograms.selectedCities.v1`). Cada `SortableSpectrogramCard` muestra el canal vivo de la ciudad (vía `GET /spectrograms/live-channels`, ganadora del failover) o, si no hay vivo, el **PNG estático de 24 h** (FDSN + matplotlib), con toggle Vivo/24h y fila de métricas. Admite **lugares geocodificados libres** (`createCustomLocation`) que no tienen canal: solo pueden mostrar 24 h.
  - **Muro**: `WallManager` = selector de muros (botones `text-xs`, < 44 px), nombre + Guardar/Eliminar/Duplicar, `WallBuilder` (DnD multi-contenedor, teclado, "Mover a…" en `Sheet`, catálogo en hoja inferior en móvil — ya hecho por `muro-dnd-autoguardado`), autoguardado (`hooks/use-wall-autosave`) y una **preview** `SpectronetWall` a 240×28.
  - No existe una vista "ver el muro" en `/spectrograms`: el muro solo se **mira** en la cartelera del globo (`GlobeBroadcastOverlay`, `?wall=` + `localStorage`, `lib/wall-selection.ts`, recorta a `SPECTRO_STRIPS`).
- `SpectronetWall` renderiza **todas** las tiras del layout sin virtualizar; cada `SpectronetStrip` monta un `LiveSpectrogramCanvas` = **1 WebSocket** (`/ws/spectrogram/{channel}`) + **1 fetch** de `/history`. Un muro admite hasta 120 canales (`MAX_WALL_CHANNELS`): 120 WS en un teléfono.
- Backend (`src/api/routers/walls.py`, `src/services/wall_service.py`, migración `013_walls.sql`): CRUD por dueño (404 unificado), `GET /walls/global` público y virtual. `layout` es `dict` opaco validado a mano: máx. 8 columnas / 120 canales / 40 chars, SCNL por regex. **No** rechaza claves extra, **no** deduplica canales, **no** valida contra catálogo.
- Los muros temáticos (`scripts/seed_thematic_walls.py`) son **filas de un `--owner`**: ningún otro usuario los ve. No hay concepto de "plantilla del sistema" salvo el Global virtual.
- "Share" en el repo (`lib/share-range.ts`, `lib/share-event.ts`) es **estado en la URL**, sin tokens en backend. No hay infraestructura de enlaces compartidos con autorización.
- `GET /spectrograms/station-catalog` solo expone `LIVE_CANDIDATES_BY_CITY` (rtserve, ~75). Los muros temáticos/mega wall también usan `LIVE_CANDIDATES_GEOFON_BY_CITY`: un whitelist basado solo en ese endpoint **rechazaría muros que hoy existen**.
- `ephemeral_channels.py`: abrir un WS sobre un canal fuera del catálogo dispara una **suscripción SeedLink efímera** en el ingestor, sin tope visible. Un muro importado con canales arbitrarios es un amplificador de carga sobre el ingestor.

### Affected Areas

- `dashboard/app/(app)/spectrograms/page.tsx` — pestañas pasan a Muro/Editor; sale el modelo Tarjetas.
- `dashboard/components/WallManager.tsx`, `WallBuilder.tsx` — se parten en vista "Muro" y "Editor"; layout mobile-first.
- `dashboard/components/SpectronetWall.tsx`, `SpectronetStrip.tsx` — montaje perezoso / tope de tiras vivas.
- `dashboard/components/SortableSpectrogramCard.tsx` (+ test), `lib/seismic-cities.ts` (uso en tarjetas) — se retiran del flujo.
- `dashboard/app/(app)/spectrograms/wall-tab.test.tsx`, `spectrograms-live/redirect.test.tsx`, `e2e/mobile/*` — deep links `?tab=`.
- `dashboard/lib/walls.ts`, `lib/types.ts`, `lib/wall-selection.ts` — import/export, plantillas, enlace.
- `src/api/routers/walls.py`, `src/services/wall_service.py`, `src/models/wall.py` — plantillas, import, enlace compartido, validación estricta.
- `scripts/seed_thematic_walls.py` — sus constructores de layout pasan a ser la fuente de las plantillas.
- `deploy/sql/migrations/022_*.sql` — columna de token de enlace.

### Approaches

1. **Reescritura incremental sobre `WallManager`/`SpectronetWall` (recomendada)** — partir el componente actual en `WallView` (Muro) y `WallEditor` (Editor), reusar DnD/autoguardado ya hechos, agregar importación como acciones del Editor.
   - Pros: reusa `muro-dnd-autoguardado` entero; fases chicas; sin dependencias nuevas.
   - Cons: `WallManager` arrastra estado de "duplicar pendiente" frágil que hay que mover con cuidado.
   - Effort: Medium.
2. **Página nueva desde cero** con su propio store.
   - Pros: diseño limpio.
   - Cons: tira trabajo probado (DnD táctil, autoguardado, fix del pisado SWR); PRs grandes.
   - Effort: High.

Enlace compartido:
- **A. Token opaco por muro, opt-in y revocable** (`share_token` 128 bits aleatorio, nullable). Recomendado.
- B. Layout serializado en la URL (patrón share-range): sin backend, pero URL de hasta ~120 canales, no revocable y sin "muro de otro usuario" vivo.
- C. Exponer `GET /walls/{id}` a cualquiera: **rechazado**, convierte el UUID en credencial y filtra muros privados.

### Recommendation

Approach 1 + enlace A + plantillas servidas por backend (como `/walls/global`, generadas en código, sin filas) + validación estricta en el servidor con whitelist = unión de los dos catálogos.

### Risks

- Migrar Tarjetas → muro es **con pérdida**: lugares geocodificados sin canal y el modo 24 h estático no existen en un muro.
- 120 WS en móvil si no se limita el montaje.
- Endurecer la validación puede invalidar muros existentes (PUT de autoguardado empezaría a dar 422).
- El token compartido es una credencial portadora: debe ser revocable y no enumerable.

### Ready for Proposal

Sí, con las preguntas abiertas del proposal (24 h, lugares libres, vista pública del enlace).
