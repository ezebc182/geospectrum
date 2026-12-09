# Design: /spectrograms como Muro + Editor (mobile-first) con importación de muros

> Decisiones del usuario ya cerradas (2026-12-07) e incorporadas acá: (1) migración
> solo de tarjetas con canal vivo, sin 24 h ni lugares libres, reporte visible y
> `localStorage` original intacto; (2) enlace compartido con sesión para ver e
> importar, token 128 bits opt-in/rotable/revocable, 404 idéntico, respuesta
> `{name, layout}`, rate limit en Redis, token en el path y redactado en logs,
> importar = copia; (3) montaje perezoso por viewport con histéresis y tope de 12
> tiras vivas en móvil; (4) plantillas Global + todas las regiones generadas en
> código (`GET /walls/templates`), listadas también en la cartelera del globo; las
> filas sembradas NO se borran.

## Technical Approach

Reescritura incremental (Approach 1 del exploration): `WallManager` se parte en
`WallView` (pestaña Muro) y `WallEditor` (pestaña Editor); `WallBuilder`, "Mover
a…" y `useWallAutosave` se reusan tal cual. El backend gana un módulo de
validación estricta (Pydantic, `extra="forbid"`, whitelist = unión de catálogos)
que pasa a ser la ÚNICA puerta de entrada de layouts (create, update, import,
copia de plantilla, copia de enlace). Plantillas y Global se sirven como hoy
`/walls/global`: generadas en código, sin filas. El enlace compartido es una
columna nullable `walls.share_token` (migración 022, verificado: la última es
`021_station_uptime_hourly.sql`).

Ningún componente nuevo de infraestructura: rate limit reusa
`Login2FAAttemptLimiter` (Redis INCR+EXPIRE, `src/services/auth_service.py`),
hojas inferiores reusan `MOBILE_SHEET_CLASSES` (`components/ui/dialog.tsx`),
breakpoint móvil reusa `useIsMobile` (`hooks/use-mobile.ts`, < 768 px), DnD
reusa los sensores de `WallBuilder` (Mouse + Touch delay 250 / tolerance 5 +
Keyboard).

## Architecture Decisions

### Decision: Validación estricta como modelo Pydantic + chequeo de whitelist en el service

**Choice**: `src/models/wall.py` define `WallLayoutModel` / `WallColumnModel` /
`WallGroupModel` / `WallChannelModel` con `model_config = ConfigDict(extra="forbid")`
y los límites actuales (8 columnas, 120 canales, 40 chars, regex SCNL). La
whitelist y el dedupe viven en `wall_service.validate_wall_layout()`, que pasa a
recibir el dict, lo parsea con el modelo y además verifica (a) canal único en
todo el muro y (b) `channel ∈ ALLOWED_WALL_CHANNELS`, un `frozenset` calculado al
importar el módulo como la unión de TODOS los candidatos (no solo el `[0]`) de
`LIVE_CANDIDATES_BY_CITY` y `LIVE_CANDIDATES_GEOFON_BY_CITY`.
`WallCreate.layout` / `WallUpdate.layout` siguen tipados `dict` en el borde HTTP y
la validación sigue disparando `InvalidWallLayoutError` → 422 con el mismo
formato `{"detail": "..."}` que hoy consume `lib/walls.ts`.
**Alternatives considered**: tipar `layout: WallLayoutModel` directo en
`WallCreate` (el 422 de FastAPI cambia de forma —lista de errores— y rompe el
manejo del cliente; ver memoria "dos formatos de body de error"); validar contra
`GET /spectrograms/station-catalog` (solo rtserve: rechazaría los muros
temáticos existentes).
**Rationale**: un solo punto de validación, mismo contrato de error, y la
whitelist es la defensa real contra el amplificador de suscripciones efímeras
(`ephemeral_channels.py`). Todos los candidatos y no solo el primario porque el
`WallBuilder` ya ofrece subestaciones (PR-W3) y el failover de live-channels
puede devolver un no-primario (lo usa la migración de tarjetas).

**Nota `key`**: el cliente ya quita `group.key` con `stripGroupKeys` antes de
persistir; con `extra="forbid"` cualquier camino que se olvide de hacerlo da 422.
El import JSON del cliente pasa por `stripGroupKeys` antes de enviar.

### Decision: Auditoría ANTES de activar la validación (F1 en dos commits)

**Choice**: `scripts/audit_wall_layouts.py` (solo lectura, `--dsn` o
`railway ssh`) recorre `walls`, corre la validación nueva y lista
`id, user_id, motivo`. F1 se mergea con la validación estricta solo si la
auditoría en prod da 0 rechazos; si hay rechazos, se agrega en el mismo PR una
migración de datos explícita (`022` pasa a ser el saneo y el token toma `023`) —
nunca saneo silencioso en runtime.
**Alternatives considered**: modo "warn" en runtime (loguea y acepta) — deja la
frontera abierta justo cuando se abre el import.
**Rationale**: el autoguardado hace PUT en cada cambio; un muro existente
inválido empezaría a dar 422 en la cara del usuario.

### Decision: Plantillas generadas en código, ids estables

**Choice**: se mueven `_strips`, `_layout`, `build_region_walls` y
`REGION_WALL_NAMES` de `scripts/seed_thematic_walls.py` a `wall_service.py`
(el script los importa). `build_wall_templates() -> list[dict]` devuelve
`[global] + regiones`, cada una `{id, name, layout}` con id
`"global"` y `"region-<slug>"` (slug ASCII de la región: `region-sudamerica`).
`GET /walls/templates` es público (como `/global`), se calcula una vez (memo de
módulo: los catálogos son constantes de proceso). `/walls/global` se conserva
(lo consume la cartelera y `WallManager`). Un test de propiedad corre
`validate_wall_layout` sobre CADA plantilla: si una región pasa de 120 o trae un
canal fuera de whitelist, el test se pone rojo antes del deploy.
**Alternatives considered**: filas del sistema con `user_id NULL` (migración,
permisos especiales en el CRUD, y desincronización con el catálogo).
**Rationale**: mismo patrón probado que el Global; cero estado.

### Decision: Enlace compartido = token opaco en columna nullable

**Choice**: `walls.share_token TEXT NULL UNIQUE` (índice único parcial
`WHERE share_token IS NOT NULL`). Generación `secrets.token_urlsafe(16)`
(16 bytes = 128 bits, 22 chars; el proposal decía 32 — 16 cumple lo decidido y
acorta la URL; cualquiera ≥ 16 es válido). Validación de formato en el router
(`^[A-Za-z0-9_-]{22}$`) ANTES de tocar la base: formato inválido devuelve el
MISMO 404. Comparación por igualdad en SQL sobre índice (el token es aleatorio,
no derivado de un secreto: un timing attack sobre un B-tree no es explotable con
128 bits).
**Alternatives considered**: layout en la URL (no revocable, ~120 canales);
exponer `GET /walls/{id}` (convierte el UUID en credencial).
**Rationale**: decisión 2 del usuario.

### Decision: Rate limit del enlace por usuario, contando solo fallos

**Choice**: `app.state.wall_share_limiter = Login2FAAttemptLimiter(redis,
key_prefix="wall_share_misses", max_attempts=20, ttl_seconds=3600)`. El endpoint
llama `check(user_id)` antes de buscar (→ 429 si excede) y `register_failure`
solo cuando responde 404. Clave por `user_id` (el endpoint exige sesión) — más
fuerte que por IP, que en Railway depende de `X-Forwarded-For`. Si Redis cae se
degrada a permitir (patrón `/beta-signups`): la defensa real es la entropía.
**Alternatives considered**: limiter nuevo por IP; contar todos los accesos
(penaliza al que abre su propio enlace varias veces).
**Rationale**: cero código de infraestructura nuevo; contar fallos es lo que
mide enumeración.

### Decision: Redacción del token en logs

**Choice**: `TokenRedactFilter(logging.Filter)` en
`src/observability/logging_config.py` que reescribe `record.args` / `msg` con
`re.sub(r"/walls/shared/[^/\s?\"]+", "/walls/shared/<redacted>")`, agregado al
logger `uvicorn.access` (el Dockerfile corre `python -m uvicorn` con access log
por defecto) y al handler raíz. Del lado del frontend la ruta
`/spectrograms/shared/[token]` declara `Referrer-Policy: no-referrer` vía
`headers()` en `next.config` (o `metadata.referrer`).
**Alternatives considered**: desactivar el access log (perdemos observabilidad
de todo lo demás).
**Rationale**: el token es credencial portadora; no debe quedar en Railway logs.
**Límite conocido**: los logs de Vercel registran el path de la página del
frontend; ver Open Questions.

### Decision: URL como fuente de verdad de pestaña y muro

**Choice**: `?tab=wall|editor` y `?wall=<id>`; `router.replace` con
`scroll:false` (patrón actual de `page.tsx`). `?tab=cards` (y cualquier valor
desconocido) → `wall`, conservando `?wall=`. Ids válidos de `?wall=`: UUID
propio, `global`, `region-*`. Persistencia de la última elección en
`localStorage` con clave propia `spectrograms.wall.v1` reusando
`readWallSelection` / `resolveWall` de `lib/wall-selection.ts`, que se extiende
para resolver ids de plantilla (`templates` como tercer origen). Un id
desconocido cae al Global (la vista nunca en blanco, mismo contrato que la
cartelera). En la pestaña Editor, `?wall=global|region-*` abre la plantilla en
solo lectura con CTA "Usar plantilla".
**Rationale**: deep links y botón atrás funcionan; mismo esquema que el globo.

### Decision: Montaje perezoso con UN IntersectionObserver por muro y planificador puro

**Choice**: ver sección "Montaje perezoso". Lógica de decisión en una función
pura (`lib/live-strip-scheduler.ts`), el hook solo cablea el observer y timers.
**Alternatives considered**: un observer por tira (120 observers, cada uno con
su propio estado); virtualización (`react-window`: dependencia nueva y pelea con
grupos de altura variable).
**Rationale**: testeable sin layout (jsdom no hace layout — memoria del
proyecto), cero dependencias.

### Decision: Migración de tarjetas en el cliente, idempotente por marca

**Choice**: `lib/cards-migration.ts` puro + efecto único en `WallView`. Ver
sección "Flujo de migración".
**Rationale**: las tarjetas solo existen en `localStorage`; el backend no puede
migrarlas.

## Arquitectura de componentes

```
app/(app)/spectrograms/page.tsx            (Suspense + lectura de ?tab / ?wall)
 ├─ SpectrogramsTabs (Radix Tabs, triggers ≥44 px, keepMounted NO: un tab
 │   inactivo NO debe tener tiras vivas)
 ├─ tab=wall  → WallView
 │    ├─ WallPicker          móvil: botón ≥44 px → Sheet (MOBILE_SHEET_CLASSES)
 │    │                      desktop: Select; secciones Propios / Plantillas
 │    ├─ CardsMigrationNotice (reporte de lo no migrado, descartable)
 │    ├─ ColumnChips (solo < 640 px; chips deslizables, una columna por vez)
 │    └─ SpectronetWall (lazy, maxLiveStrips = isMobile ? 12 : undefined)
 │         └─ SpectronetStrip (live ? LiveSpectrogramCanvas : StripPlaceholder)
 └─ tab=editor → WallEditor
      ├─ WallPicker (misma pieza) + "Nuevo"
      ├─ WallActions  móvil: Sheet con Renombrar/Duplicar/Eliminar/Exportar/
      │               Importar/Compartir; desktop: barra de botones
      ├─ WallBuilder (DnD existente; móvil: una columna por vez con ColumnChips,
      │               catálogo en hoja — ya existe; desktop: catálogo lateral)
      ├─ ImportDialog (archivo JSON → preview + reporte → crear)
      ├─ ShareDialog  (activar / copiar / rotar / revocar)
      └─ Preview SpectronetWall (solo ≥ 1024 px, lazy)
app/(app)/spectrograms/shared/[token]/page.tsx   (requiere sesión por (app))
      └─ SharedWallImport: GET /walls/shared/{token} → preview → "Importar copia"
```

Responsive de `SpectronetWall`: `< 640` una columna (la elegida en chips) a
ancho completo; `640–1279` columnas lado a lado con scroll horizontal SOLO
dentro del contenedor del muro (la página no scrollea en X); `≥ 1280` todas las
columnas sin scroll horizontal. El ancho de tira sale de un `ResizeObserver`
sobre el contenedor (`stripWidth = colWidth - SPECTRONET_LABEL_WIDTH`), no de
constantes. La cartelera del globo no cambia de layout (sigue pasando
`stripWidth`/`stripHeight` fijos).

## Data Flow

### Pestaña Muro

```
?wall / localStorage ─→ readWallSelection ─→ selectedId
SWR: listWalls(), getWallTemplates() ─→ resolveWall(selectedId, propios, plantillas)
                                         │
                                         ▼
                        SpectronetWall(layout, maxLiveStrips)
                                         │ registra cada tira
                                         ▼
                      useLazyStrips ── IntersectionObserver (1 por muro)
                                         │ visibleSince por canal
                                         ▼
                      scheduleLiveStrips(...) ─→ Set<channel> vivos
                                         │
                 live ─→ LiveSpectrogramCanvas (fetch /history + WS)
                 no   ─→ StripPlaceholder (etiqueta, sin red)
```

### Montaje perezoso (decisión 3)

Constantes en `lib/live-strip-scheduler.ts`:
`ROOT_MARGIN = '200px 0px'`, `ENTER_DWELL_MS = 300`, `EXIT_GRACE_MS = 5000`,
`MOBILE_MAX_LIVE_STRIPS = 12`.

```
scheduleLiveStrips({
  order: string[],              // canales en orden de DOM
  visibleSince: Map<ch, t|null>,// t = entró al viewport ampliado; null = afuera
  lastVisibleAt: Map<ch, t>,    // última vez visto (para la gracia de salida)
  current: Set<ch>,             // vivos ahora
  now: number, cap?: number,
}) -> { live: Set<ch>, nextWakeMs: number | null }
```

Reglas (todas puras, todas con test):
1. Candidata = visible hace ≥ `ENTER_DWELL_MS` (scroll rápido que pasa de largo
   NO abre WS) **o** ya viva y fuera hace < `EXIT_GRACE_MS` (volver a subir no
   reconecta).
2. Con `cap`: primero se conservan las ya vivas que siguen siendo candidatas
   (estabilidad: no se corta una tira para abrir otra), después se completan en
   orden de DOM. Nunca `live.size > cap`.
3. `nextWakeMs` = el próximo vencimiento de dwell o gracia; el hook agenda UN
   `setTimeout` (no polling).

Secuencia (scroll rápido sobre 3 tiras y vuelta):

```
IO        hook                   scheduler          Strip A          Strip B
 │ A in    │ visibleSince[A]=t0   │                   │                │
 │────────▶│ schedule ───────────▶│ A dwell pendiente │ placeholder    │
 │ A out   │ (t0+120ms)           │ A no candidata    │ placeholder    │
 │ B in    │ visibleSince[B]=t1   │                   │                │
 │         │ timer t1+300 ───────▶│ B viva            │                │ WS abre
 │ B out   │ lastVisible[B]=t2    │ B en gracia       │                │ WS sigue
 │ B in    │ (t2+2s)              │ B viva, sin cambio│                │ sin reconexión
 │ B out   │ timer t3+5000 ──────▶│ B cae             │                │ WS cierra (unmount)
```

El cierre de WS es el `ws?.close()` del cleanup de `LiveSpectrogramCanvas`
(línea ~166): desmontar el componente alcanza, no se toca su ciclo de vida.
Sin `IntersectionObserver` (navegador viejo / SSR) el hook marca todo visible y
el `cap` sigue protegiendo.

### Flujo de migración Tarjetas → "Mis estaciones" (decisión 1)

```
WallView monta (con sesión: listWalls() != null)
 │
 ├─ localStorage['spectrograms.cardsMigrated.v1'] existe? ── sí ─▶ fin
 ├─ loadStoredCities() vacío/nulo? ── sí ─▶ escribe marca, fin
 │
 ├─ getLiveChannels()  →  Map city_id → channel (ganador del failover)
 ├─ planCardsMigration(cities, liveMap) [PURO]
 │     → { layout, migrated: City[], skipped: {city, reason:
 │         'noLiveChannel' | 'customPlace' | 'duplicateChannel'}[] }
 │     · customPlace = id generado por createCustomLocation
 │     · un grupo "MIS ESTACIONES" por columna, label = city.name ≤ 40 chars
 │     · columnas empaquetadas de a ≤ 20 tiras (≤ 8 columnas, ≤ 120)
 ├─ migrated vacío? → marca + reporte "nada para migrar", fin (no crea muro vacío)
 ├─ createWall({name: 'Mis estaciones', layout})
 │     409 → reintenta 'Mis estaciones (2)', '(3)'… hasta 5; luego reporta error
 │     422 → reporte de error, SIN marca (reintenta en el próximo ingreso)
 ├─ escribe marca {wallId, at}   ← solo tras 201
 ├─ selecciona el muro nuevo (?wall=<id>)
 └─ CardsMigrationNotice: "Se migraron N. No se migraron: … (motivo)"
```

`spectrograms.selectedCities.v1` NUNCA se borra ni se modifica (rollback de
F3+F4 recupera las tarjetas). La marca va en `localStorage` del navegador: otro
navegador con sus propias tarjetas migra las suyas a "Mis estaciones (2)" —
comportamiento aceptado, es el mismo modelo por navegador que tenían las
tarjetas. Sin sesión no se migra (no hay dónde crear el muro).

### Import JSON

```
<input type=file accept=application/json>
 → file.size > 64 KB? rechazo local
 → parseWallFile(text) [PURO]: JSON.parse en try, format === 'geospectrum.wall',
   version === 1, forma mínima, stripGroupKeys
 → preview (SpectronetWall sin tiras vivas: maxLiveStrips=0) + nombre editable
 → POST /walls/import {format, version, name, layout}
      servidor: tope de body 64 KB (Content-Length + lectura acotada → 413),
      mismo validate_wall_layout → 201 | 409 | 422 {detail}
 → 422: el detail lista los canales rechazados; el cliente lo muestra
```

El cliente pre-filtra contra la whitelist que ya conoce (`station-catalog` +
plantillas) solo para el REPORTE; la autoridad es el servidor.

### Enlace compartido (decisión 2)

```
Dueño (Editor)                     API                                DB
 │ POST /walls/{id}/share  ───────▶│ UPDATE walls SET share_token=$3  │
 │                                 │ WHERE id=$1 AND user_id=$2       │
 │◀── {token} ─────────────────────│ RETURNING share_token (404 si no)│
 │ copia URL /spectrograms/shared/<token>
 │ DELETE /walls/{id}/share ──────▶│ SET share_token=NULL (mismo WHERE)

Destinatario (con sesión)
 │ GET /walls/shared/{token} ─────▶│ limiter.check(user)  → 429
 │                                 │ formato inválido     → 404 + register_failure
 │                                 │ SELECT name, layout WHERE share_token=$1
 │                                 │ sin fila             → 404 + register_failure
 │◀── {name, layout} ──────────────│ (nada de id, user_id, timestamps)
 │ "Importar copia" → POST /walls {name, layout}  (revalida; 422 con reporte
 │   si el muro ajeno tiene canales que hoy no están en whitelist)
```

POST sobre un muro ya compartido ROTA el token (el anterior deja de servir).
El dueño nunca puede importar por esta vía algo que no podría crear a mano.

## File Changes

| File | Action | Fase | Description |
|------|--------|------|-------------|
| `src/models/wall.py` | Modify | F1/F7/F8 | Modelos estrictos del layout; `WallImport`; `SharedWallPublic {name, layout}`; `WallShareToken {token}` |
| `src/services/wall_service.py` | Modify | F1/F6/F8 | `ALLOWED_WALL_CHANNELS`, dedupe, validación vía modelo; constructores de plantillas; `share/unshare/get_shared` |
| `scripts/audit_wall_layouts.py` | Create | F1 | Auditoría de solo lectura de filas existentes |
| `scripts/seed_thematic_walls.py` | Modify | F6 | Importa constructores movidos |
| `src/api/routers/walls.py` | Modify | F6/F7/F8 | `/templates`, `/import`, `/{id}/share` (POST/DELETE), `/shared/{token}` — estáticas ANTES de `/{wall_id}` |
| `src/main.py` | Modify | F8 | `app.state.wall_share_limiter` |
| `src/observability/logging_config.py` | Modify | F8 | `TokenRedactFilter` en `uvicorn.access` y raíz |
| `deploy/sql/migrations/022_wall_share_token.sql` | Create | F8 | `ADD COLUMN share_token TEXT` + índice único parcial; rollback en comentario |
| `dashboard/lib/live-strip-scheduler.ts` (+ test) | Create | F2 | Planificador puro |
| `dashboard/hooks/use-lazy-strips.ts` (+ test) | Create | F2 | IO único + timers |
| `dashboard/components/SpectronetWall.tsx` | Modify | F2/F3 | `maxLiveStrips`, registro de tiras, columna activa, ancho por ResizeObserver |
| `dashboard/components/SpectronetStrip.tsx` | Modify | F2 | Prop `live`, placeholder |
| `dashboard/app/(app)/spectrograms/page.tsx` | Modify | F3/F4 | Tabs `wall|editor` (+ `cards` transitoria en F3), sin estado de tarjetas en F4 |
| `dashboard/components/WallView.tsx`, `WallPicker.tsx`, `ColumnChips.tsx` | Create | F3 | Vista Muro |
| `dashboard/lib/wall-selection.ts` | Modify | F3/F6 | Clave propia de página; resolver plantillas |
| `dashboard/lib/cards-migration.ts` (+ test), `CardsMigrationNotice.tsx` | Create | F4 | Migración |
| `dashboard/components/SortableSpectrogramCard.tsx` (+ test) | Delete | F4 | Modelo de tarjetas retirado |
| `dashboard/components/WallManager.tsx` → `WallEditor.tsx`, `WallActions.tsx` | Modify/Split | F5 | Editor mobile-first |
| `dashboard/components/WallBuilder.tsx` | Modify | F5 | Una columna por vez < 640 px; catálogo lateral ≥ 1024 px |
| `dashboard/lib/walls.ts` (+ test) | Modify | F6/F7/F8 | `getWallTemplates`, `importWall`, `shareWall`, `unshareWall`, `getSharedWall` |
| `dashboard/lib/wall-file.ts` (+ test) | Create | F7 | `serializeWall` / `parseWallFile` |
| `dashboard/components/ImportDialog.tsx`, `ShareDialog.tsx` | Create | F7/F8 | Diálogos (hoja en móvil) |
| `dashboard/app/(app)/spectrograms/shared/[token]/page.tsx` | Create | F8 | Import desde enlace |
| `dashboard/components/GlobeBroadcastOverlay.tsx` | Modify | F6 | Selector lista plantillas |
| `dashboard/next.config.*` | Modify | F8 | `Referrer-Policy: no-referrer` en `/spectrograms/shared/:token` |
| `dashboard/messages/es.json`, `en.json` | Modify | todas | Textos |
| `dashboard/app/(app)/spectrograms/wall-tab.test.tsx`, `spectrograms-live/redirect.test.tsx` | Modify | F3 | Deep links |
| `dashboard/e2e/mobile/*` (baseline) | Modify | F3/F5 | Auditoría 360 px |

## Interfaces / Contracts

```python
# src/models/wall.py
class WallChannelModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: str  # regex SCNL
    label: str    # 1..40, no solo espacios

class WallGroupModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    channels: list[WallChannelModel]

class WallColumnModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    groups: list[WallGroupModel]

class WallLayoutModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    columns: list[WallColumnModel]  # 1..8
    showMetrics: bool                # StrictBool: "true" string NO pasa

class WallImport(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["geospectrum.wall"]
    version: Literal[1]
    name: str = Field(..., min_length=1, max_length=120)
    layout: dict  # validado por validate_wall_layout → 422 con formato {detail}

class SharedWallPublic(BaseModel):
    name: str
    layout: dict

class WallShareToken(BaseModel):
    token: str
```

Endpoints (todos con sesión salvo `/templates` y `/global`):

| Método | Ruta | Respuestas |
|--------|------|-----------|
| GET | `/walls/templates` | 200 `[{id, name, layout}]` |
| POST | `/walls/import` | 201 `WallPublic` · 409 · 413 · 422 |
| POST | `/walls/{id}/share` | 200 `{token}` · 404 |
| DELETE | `/walls/{id}/share` | 204 · 404 |
| GET | `/walls/shared/{token}` | 200 `{name, layout}` · 404 idéntico · 429 |

```ts
// dashboard/lib/wall-file.ts
export interface WallFileV1 { format: 'geospectrum.wall'; version: 1; name: string; layout: WallLayout }
export type ParseResult = { ok: true; file: WallFileV1 } | { ok: false; reason: 'tooLarge' | 'notJson' | 'badFormat' | 'badVersion' | 'badShape' };

// dashboard/lib/cards-migration.ts
export type SkipReason = 'noLiveChannel' | 'customPlace' | 'duplicateChannel';
export function planCardsMigration(cities: SeismicCity[], liveByCity: Map<string, string>):
  { layout: WallLayout; migrated: SeismicCity[]; skipped: { city: SeismicCity; reason: SkipReason }[] };
```

```sql
-- 022_wall_share_token.sql
ALTER TABLE walls ADD COLUMN IF NOT EXISTS share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS walls_share_token_uq
  ON walls (share_token) WHERE share_token IS NOT NULL;
-- Rollback: DROP INDEX IF EXISTS walls_share_token_uq;
--           ALTER TABLE walls DROP COLUMN IF EXISTS share_token;
-- Corte de emergencia sin revert: UPDATE walls SET share_token = NULL;
```

`_WALL_COLUMNS` NO incluye `share_token`: `WallPublic` no lo expone en el CRUD;
el Editor sabe si un muro está compartido por un campo booleano
`is_shared` agregado a `WallPublic` (el token solo se devuelve en el POST que lo
crea/rota). Consecuencia: si el dueño pierde el enlace, rota.

## Testing Strategy

Regla del proyecto: **cada test nuevo de comportamiento crítico se verifica por
mutación** (romper el código a propósito, ver el rojo, revertir; `git diff
--stat` antes de correr para confirmar que la mutación mutó; `rm -rf
__pycache__` entre corridas en Python). jsdom no hace layout: ningún unit test
afirma "está visible" o "no desborda"; eso es Playwright móvil + QA visual del
usuario en prod.

| Capa | Qué | Cómo | Mutaciones obligatorias |
|------|-----|------|------------------------|
| Unit py | `validate_wall_layout` | casos: clave extra (raíz/columna/grupo/canal), duplicado, fuera de whitelist, candidato no primario aceptado, `showMetrics:"true"`, límites | quitar `extra="forbid"`; quitar dedupe; whitelist = solo rtserve |
| Unit py | Plantillas | cada plantilla pasa la validación; ids únicos y estables; Global idéntico a `build_global_wall()` | — |
| Integración py (testcontainer) | CRUD + import | TestClient **sin** `with` (memoria: lifespan real); POST directo con JSON malicioso → 422/413 aunque el cliente no exista | quitar tope de body |
| Integración py | Share | revocado / inexistente / formato inválido → body y status idénticos (comparar bytes); respuesta sin `id`/`user_id`/timestamps (assert de claves exactas); otro usuario no puede POST/DELETE share de muro ajeno; muro no compartido inaccesible por `/shared` | quitar `user_id` del WHERE; devolver `WallPublic` en `/shared`; no registrar fallo en limiter |
| Unit py | `TokenRedactFilter` | registro de access log con el path → no contiene el token | quitar el filtro del logger |
| Unit py | Auditoría | fila inválida reportada con motivo; nunca escribe | — |
| Unit ts | `scheduleLiveStrips` | dwell, gracia, cap estable, orden DOM, `nextWakeMs` | quitar dwell; quitar prioridad a vivas; `>=` → `>` en cap |
| Unit ts | `useLazyStrips` / `SpectronetWall` | IO falso (`vi.stubGlobal`) + `vi.useFakeTimers`; cuenta de `LiveSpectrogramCanvas` montados (mock que cuenta) con muro de 120 → nunca > 12 | romper el cap |
| Unit ts | `planCardsMigration` | lugar libre, sin vivo, duplicado, label > 40, > 120 | — |
| Unit ts | Flujo migración | marca idempotente (dos montajes = un POST), 409 → sufijo, 422 sin marca, `selectedCities.v1` intacto | escribir marca antes del 201 |
| Unit ts | `parseWallFile` | tamaño, JSON roto, formato, versión, `key` eliminada | — |
| Unit ts | Página | `?tab=cards`/desconocido → `wall`; `?wall=` preservado; Radix Tabs con `mouseDown` (memoria: `click` da verde falso) | — |
| E2E móvil | `e2e/mobile` a 360 px | sin scroll X, objetivos ≥ 44 px, conteo de WebSockets por `page.on('websocket')` ≤ 12 con muro de 120 | — |
| QA visual | usuario en prod | URL exacta + qué mirar por fase (memoria: el QA visual lo hace el usuario) | — |

Comandos: `./venv/bin/python -m pytest`, `cd dashboard && ./node_modules/.bin/vitest run`,
tipos con `./node_modules/.bin/tsc --noEmit` (nunca `next build`).

## Migration / Rollout — límites de PR por fase

Un PR por fase, squash, merge = deploy a prod. Cada PR deja main desplegable.

| PR | Contenido EXACTO | Fuera del PR | Gate antes del merge |
|----|------------------|--------------|----------------------|
| F1 | Modelos estrictos, whitelist, dedupe, `audit_wall_layouts.py`, tests | Cualquier endpoint nuevo | Auditoría corrida en prod con 0 rechazos (o saneo explícito en el mismo PR) |
| F2 | Scheduler + hook + `SpectronetWall`/`Strip` lazy; la cartelera pasa a lazy sin cap | Cambios de layout responsive | Cartelera del globo sigue mostrando todo (QA usuario) |
| F3 | Tabs `wall|editor|cards` (cards transitoria), `WallView`, `WallPicker`, chips, responsive, redirect de `spectrograms-live` | Migración, borrado de tarjetas, Editor nuevo (Editor = `WallManager` actual envuelto) | e2e móvil Muro verde |
| F4 | `cards-migration`, aviso, retiro de tab `cards` (→ `wall`) y de `SortableSpectrogramCard` | Tocar `selectedCities.v1` | Prueba manual con tarjetas reales en el navegador del usuario |
| F5 | `WallEditor`, `WallActions`, `WallBuilder` mobile-first, preview solo ≥ 1024 | Import/export/share (botones ausentes) | e2e móvil Editor verde |
| F6 | `/walls/templates`, constructores movidos, "Usar plantilla", picker y cartelera con plantillas | Borrar filas sembradas (decisión: NO se borran) | Test de propiedad de plantillas |
| F7 | `/walls/import`, `wall-file.ts`, export, `ImportDialog` | Share | Test de integración con JSON malicioso directo al servidor |
| F8 | Migración 022, share endpoints, limiter, redact filter, página `/shared/[token]`, `ShareDialog`, `Referrer-Policy` | — | Tests de autorización por mutación; verificar en logs de Railway que el path sale redactado |

Rollback: revert del squash de la fase. F4 es reversible porque el
`localStorage` de tarjetas queda intacto. F8: columna nullable; rollback de
esquema en el comentario de la migración.

## Open Questions

- [x] **Logs de Vercel**: la página `/spectrograms/shared/<token>` deja el token en
  los logs de request de Vercel (la API sí se redacta). Alternativa: enlace
  `/spectrograms/shared#<token>` (el fragmento no viaja al servidor ni en
  `Referer`) y el cliente lo pasa al path de la API. Costo: el redirect a login
  debe preservar el fragmento (los navegadores lo conservan en redirecciones
  sin fragmento propio, pero hay que probarlo con el middleware). No bloquea:
  se decide al arrancar F8.
  **Decisión del usuario (2026-12-09, tarea 8.1): FRAGMENTO.** La página del
  enlace es `/spectrograms/shared#<token>`, no `/spectrograms/shared/<token>`;
  la API sigue con el token en el path (`/walls/shared/{token}`). Consecuencia
  obligatoria para F8: el redirect a login (middleware) y la vuelta post-login
  MUST preservar el fragmento — el servidor nunca lo ve, así que el `next=`
  que arma el middleware no lo incluye (el navegador lo arrastra a la URL de
  `/login`, pero la vuelta a `next` lo pierde); el login (o la página) debe
  reenganchar `location.hash` en el regreso, y 8.7/8.10 lo prueban de punta a punta.
- [ ] **Tope en desktop**: hoy sin cap (solo lazy). Si la cartelera o un muro de
  120 en desktop satura el ingestor, se agrega un cap alto (p. ej. 80); se mide
  después de F2.
