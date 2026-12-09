# Tasks: /spectrograms como Muro + Editor (mobile-first) con importación de muros

> Un PR por fase (F1-F8), squash, en este orden. Merge = deploy a prod
> (https://geospectrum.org / https://api.geospectrum.org).
>
> Comandos: `./venv/bin/python -m pytest`, `cd dashboard && ./node_modules/.bin/vitest run`,
> `cd dashboard && ./node_modules/.bin/tsc --noEmit` (NUNCA `next build`).
>
> **Mutación** = romper el código a propósito, ver el test en rojo, revertir.
> Antes de correr: `git diff --stat` para confirmar que la mutación mutó (`sd -s` con
> `\n` no matchea y sale 0). En Python: `rm -rf **/__pycache__` entre corridas.
>
> **QA visual del usuario**: jsdom no hace layout; los unit tests NO prueban que algo
> se vea, entre en 360 px o no desborde. Ese paso lo hace el usuario en prod con la
> URL y la lista de qué mirar que figura en cada fase.

## Nota de reconciliación: un validador, dos modos

El spec (backend-api) dice que **import** quita y reporta canales fuera de catálogo o
duplicados, mientras **create/update** los rechazan con 422. El design describe una
sola ruta de validación (`validate_wall_layout`) y un import que responde 422. Se
resuelve con **un único validador estricto con dos modos**:

| Modo | Quién lo usa | Error estructural (clave extra, topes, textos, tipos) | Canal fuera de whitelist / duplicado |
|------|--------------|-------------------------------------------------------|--------------------------------------|
| `strict` | `POST /walls`, `PUT /walls/{id}`, copia desde enlace compartido (F8) | 422 | 422 con el canal identificado |
| `sanitize` | `POST /walls/import` (F7), "Usar plantilla" (F6) | 422 (documento entero) | se quita y se reporta en `rejected[]`; la UI muestra el reporte antes de confirmar |

Los errores estructurales son 422 en ambos modos: `sanitize` solo perdona canales.
Las tareas 1.3 (implementación) y 7.1 (cableado del import) materializan esto.

---

## F1: Validación estricta del layout + auditoría (backend)

- [x] 1.1 Crear `scripts/audit_wall_layouts.py` de SOLO LECTURA (`--dsn`; sin `UPDATE`/`DELETE`/`INSERT`, conexión con `default_transaction_read_only=on`): recorre `walls`, corre el validador en modo `strict` (1.3) y lista `id, user_id, regla, canal`; exit 0 sin rechazos, 1 con rechazos. Test `tests/unit/test_audit_wall_layouts.py`: fila válida → 0 rechazos; fila con canal fuera de whitelist → reportada con id/regla/canal; el script no emite sentencias de escritura (mock de conexión que falla ante cualquier write).
- [x] 1.2 Correr la auditoría contra prod (`railway ssh --service timescaledb` o `--dsn`) ANTES de activar la validación estricta y pegar el resultado en la descripción del PR. **Si hay filas inválidas**: agregar en este mismo PR `deploy/sql/migrations/022_sanitize_wall_layouts.sql` (saneo explícito, inversa documentada en comentario) y el token compartido de F8 pasa a ser **023**. Si hay 0 rechazos, 022 queda para el token.
  - Resultado (2026-12-09, prod, solo lectura): 3 muros, **0 rechazos** → no hay saneo; la **022** queda para el token de F8.
- [x] 1.3 En `src/models/wall.py`: `WallChannelModel`, `WallGroupModel`, `WallColumnModel`, `WallLayoutModel` con `ConfigDict(extra="forbid")`, `showMetrics: StrictBool`, topes actuales (≤ 8 columnas, ≤ 120 canales, textos 1..40 no solo espacios, regex SCNL). En `src/services/wall_service.py`: `ALLOWED_WALL_CHANNELS` (frozenset, unión de TODOS los candidatos de `LIVE_CANDIDATES_BY_CITY` y `LIVE_CANDIDATES_GEOFON_BY_CITY`) y `validate_wall_layout(layout, mode="strict"|"sanitize") -> (layout_limpio, rejected: list[{channel, reason: "notAllowed"|"duplicate"}])`. `strict` lanza `InvalidWallLayoutError` (→ 422 `{"detail": ...}`, mismo formato que hoy) al primer canal inválido; `sanitize` los quita y los devuelve en `rejected`. Errores estructurales lanzan en ambos modos. `WallCreate`/`WallUpdate.layout` siguen `dict` en el borde HTTP.
- [x] 1.4 Cablear `mode="strict"` en create/update de `wall_service.py` (sin cambios de router). Confirmar con `rg "validate_wall_layout"` que no queda otro llamador sin modo explícito.
- [x] 1.5 Tests unit en `tests/unit/test_wall_layout_validation.py`: clave extra en raíz/columna/grupo/canal → error; duplicado → error con el canal; canal fuera de whitelist → error; candidato GEOFON y candidato no primario → aceptados; `showMetrics: "true"` → error; topes; `sanitize` con 3 canales (1 fuera, 1 duplicado) → layout con 1 canal y `rejected` de 2; `sanitize` con clave extra → igual lanza.
- [x] 1.6 Tests de integración en `tests/integration/test_walls_api.py` (TestClient SIN `with`): `POST /walls` y `PUT /walls/{id}` con cada layout inválido → 422 y la fila no cambia en la base; layout solo-GEOFON → 201.
- [x] 1.7 Verificación por mutación (una por vez, ver rojo, revertir): quitar `extra="forbid"` de `WallGroupModel`; quitar el dedupe; whitelist = solo `LIVE_CANDIDATES_BY_CITY`; `sanitize` que no quita (deja pasar el canal). Luego `./venv/bin/python -m pytest` verde.

## F2: Montaje perezoso de tiras + tope móvil (frontend)

- [x] 2.1 Crear `dashboard/lib/live-strip-scheduler.ts` (puro): `scheduleLiveStrips({order, visibleSince, lastVisibleAt, current, now, cap?}) -> {live, nextWakeMs}` y constantes `ROOT_MARGIN='200px 0px'`, `ENTER_DWELL_MS=300`, `EXIT_GRACE_MS=5000`, `MOBILE_MAX_LIVE_STRIPS=12`.
- [x] 2.2 Test `dashboard/lib/live-strip-scheduler.test.ts`: dwell no cumplido → no viva; viva fuera < gracia → sigue viva; vencida la gracia → cae; con `cap` se priorizan las ya vivas y luego orden DOM; nunca `live.size > cap`; `nextWakeMs` = próximo vencimiento.
- [x] 2.3 Crear `dashboard/hooks/use-lazy-strips.ts`: UN `IntersectionObserver` por muro + un único `setTimeout` agendado con `nextWakeMs`; sin IO disponible marca todo visible (el cap sigue rigiendo). Test `dashboard/hooks/use-lazy-strips.test.ts` con IO falso (`vi.stubGlobal`) y `vi.useFakeTimers`.
- [x] 2.4 `dashboard/components/SpectronetStrip.tsx`: prop `live`; si `false` renderiza placeholder con la etiqueta, sin `LiveSpectrogramCanvas` (sin WS ni fetch).
- [x] 2.5 `dashboard/components/SpectronetWall.tsx`: prop `maxLiveStrips?`, registro de tiras en el hook; la cartelera (`GlobeBroadcastOverlay`) queda lazy sin cap. Test en `dashboard/components/SpectronetWall.test.tsx`: muro de 120 con mock de `LiveSpectrogramCanvas` que cuenta montajes, todas visibles, `maxLiveStrips=12` → nunca > 12; tira que sale y vence la gracia → se desmonta.
- [x] 2.6 Verificación por mutación: quitar el dwell; quitar la prioridad a vivas; `>=` → `>` en el chequeo del cap; romper el cap en `SpectronetWall`. Luego `vitest run` y `tsc --noEmit` verdes.
- [ ] 2.7 **QA visual del usuario** — `https://geospectrum.org/` (globo con cartelera abierta) y `https://geospectrum.org/spectrograms?tab=wall`: (a) la cartelera sigue mostrando TODAS sus tiras vivas, sin huecos; (b) en el muro actual, al scrollear rápido las tiras fuera de vista muestran placeholder con etiqueta y vuelven a pintar al volver sin quedarse en blanco; (c) en DevTools → Network → WS, al bajar y subir rápido no se abren conexiones nuevas antes de 5 s.

## F3: Pestañas Muro/Editor + `WallView` responsive (frontend)

- [x] 3.1 `dashboard/lib/wall-selection.ts`: clave propia `spectrograms.wall.v1` (la cartelera conserva la suya); `?wall=` tiene prioridad; id desconocido o borrado → Global. Test en `dashboard/lib/wall-selection.test.ts` (incluye: elegir B en la página no cambia la clave de la cartelera).
- [x] 3.2 Crear `dashboard/components/ColumnChips.tsx` (chips deslizables ≥ 44 px, solo < 640 px) y `dashboard/components/WallPicker.tsx` (móvil: botón ≥ 44 px → `Sheet` con `MOBILE_SHEET_CLASSES`; desktop: `Select`; secciones Global / Propios). Tests `ColumnChips.test.tsx`, `WallPicker.test.tsx` (selección emite id; Radix con `mouseDown`, no `click`).
- [x] 3.3 `SpectronetWall.tsx`: prop de columna activa (< 640 una columna a ancho completo; 640–1279 lado a lado con scroll X solo dentro del contenedor; ≥ 1280 todas sin scroll X), ancho de tira por `ResizeObserver` sobre el contenedor. Test: con columna activa 3, las tiras de la columna 1 no montan `LiveSpectrogramCanvas`.
- [x] 3.4 Crear `dashboard/components/WallView.tsx` (picker + chips + `SpectronetWall` con `maxLiveStrips = isMobile ? 12 : undefined`). Test `WallView.test.tsx`: persistencia, fallback a Global.
- [x] 3.5 `dashboard/app/(app)/spectrograms/page.tsx`: tabs `wall|editor|cards` (cards transitoria; Editor = `WallManager` actual envuelto), triggers ≥ 44 px, SIN `forceMount`/`keepMounted` (tab inactivo sin tiras vivas), `router.replace(..., {scroll:false})`; valor desconocido → `wall` preservando `?wall=`. Actualizar `dashboard/app/(app)/spectrograms/wall-tab.test.tsx` y `dashboard/app/(app)/spectrograms-live/redirect.test.tsx` (deep link `?tab=editor&wall=<id>`, `/spectrograms-live?wall=<id>` preserva params).
- [x] 3.6 Textos nuevos en `dashboard/messages/es.json` y `en.json`; test de paridad de claves existente en verde.
- [ ] 3.7 `dashboard/e2e/mobile/mobile-audit.spec.ts`: agregar `/spectrograms?tab=wall` (360 px: sin scroll X, objetivos ≥ 44 px, `page.on('websocket')` ≤ 12 con un muro de 120); actualizar `dashboard/e2e/mobile/baseline/`.
  - Hecho: paso `tope de WebSockets` en `mobile-audit.spec.ts` (`/spectrograms?tab=wall&wall=global`, máx. 12 simultáneos). **Pendiente**: correr la auditoría contra prod DESPUÉS del deploy y regenerar `baseline/` (se mide contra producción con login manual; antes del merge mediría la versión vieja).
- [x] 3.8 Verificación por mutación: quitar la prioridad de `?wall=` sobre `localStorage`; hacer que la página use la clave de la cartelera; pasar `maxLiveStrips` sin el `isMobile`. Luego `vitest run` y `tsc --noEmit` verdes.
- [ ] 3.9 **QA visual del usuario** — en el teléfono (o DevTools a 360 px) `https://geospectrum.org/spectrograms?tab=wall&wall=global`: (a) pestañas Muro/Editor/Tarjetas tocables y sin scroll horizontal de la página; (b) se ve UNA columna y chips para las demás; tocar un chip cambia de columna; (c) el selector de muro abre como hoja desde abajo; (d) recargar sin `?wall=` mantiene la elección; (e) en desktop ≥ 1280 px todas las columnas sin scroll horizontal; (f) la cartelera del globo sigue con su muro anterior.

## F4: Migración Tarjetas → "Mis estaciones" (frontend)

- [x] 4.1 Crear `dashboard/lib/cards-migration.ts` (puro): `planCardsMigration(cities, liveByCity)` → `{layout, migrated, skipped[{city, reason: 'noLiveChannel'|'customPlace'|'duplicateChannel'}]}`; label ≤ 40, columnas de ≤ 20 tiras, ≤ 8 columnas / ≤ 120. Test `dashboard/lib/cards-migration.test.ts`: lugar libre, ciudad sin vivo, duplicado, label > 40, > 120.
- [x] 4.2 Flujo en `WallView.tsx` (efecto único, solo con sesión): marca `spectrograms.cardsMigrated.v1`; sin tarjetas con canal → marca + aviso, sin POST; `createWall` con 409 → `(2)`, `(3)`… hasta 5; 422/error → aviso SIN marca; marca solo tras 201; selecciona el muro nuevo. `spectrograms.selectedCities.v1` nunca se escribe.
- [x] 4.3 Crear `dashboard/components/CardsMigrationNotice.tsx` (lista lo no migrado con motivo, descartable; texto, no HTML). Test con el escenario 3 con canal + 1 sin canal + 1 lugar libre.
- [x] 4.4 Test del flujo en `WallView.test.tsx`: dos montajes = un solo POST; 409 → sufijo sin pisar; POST fallido → sin marca y reintenta en el siguiente montaje; `selectedCities.v1` byte a byte igual al final.
- [x] 4.5 `page.tsx`: quitar la pestaña `cards` (`?tab=cards` → `?tab=wall`) y el estado de tarjetas; borrar `dashboard/components/SortableSpectrogramCard.tsx` y su test. Actualizar `wall-tab.test.tsx` y baseline de `e2e/mobile`. (Nota: el baseline de `e2e/mobile` es una medición contra prod; se regenera DESPUÉS del deploy de F3+F4, no desde la rama.)
- [x] 4.6 Textos en `es.json`/`en.json` con paridad.
- [x] 4.7 Verificación por mutación: escribir la marca ANTES del 201; borrar `selectedCities.v1` tras migrar; no reportar `customPlace`. Luego `vitest run` y `tsc --noEmit` verdes.
- [ ] 4.8 **QA visual del usuario** — en SU navegador con tarjetas reales guardadas, `https://geospectrum.org/spectrograms`: (a) aparece el muro "Mis estaciones" con un grupo por ciudad con canal vivo; (b) el aviso lista las ciudades sin canal y los lugares libres; (c) recargar no crea un segundo muro ni repite el aviso; (d) `https://geospectrum.org/spectrograms?tab=cards` termina en `?tab=wall`; (e) en DevTools → Application → Local Storage, `spectrograms.selectedCities.v1` sigue igual.

## F5: Editor mobile-first (frontend)

- [ ] 5.1 Partir `dashboard/components/WallManager.tsx` en `WallEditor.tsx` (estado + autoguardado con `hooks/use-wall-autosave`, sin cambios de lógica) y `WallActions.tsx` (móvil: `Sheet` con Nuevo/Renombrar/Duplicar/Eliminar; desktop: barra de botones; Eliminar pide confirmación). Mover/ajustar los tests de `WallManager` a `WallEditor.test.tsx` / `WallActions.test.tsx`.
- [ ] 5.2 `dashboard/components/WallBuilder.tsx`: < 640 px una columna por vez con `ColumnChips`; catálogo en hoja (ya existe); ≥ 1024 px catálogo lateral; todo control ≥ 44 px, sin acciones solo-hover. DnD táctil y "Mover a…" intactos (tests existentes en verde).
- [ ] 5.3 Preview `SpectronetWall` en el Editor solo ≥ 1024 px y lazy. Test: con `useIsMobile` → true no se monta la preview.
- [ ] 5.4 422 del autoguardado: mostrar el `detail` y conservar lo editado en pantalla. Test en `WallEditor.test.tsx` con mock 422.
- [ ] 5.5 `page.tsx`: tab `editor` usa `WallEditor` (deja de envolver `WallManager`). `e2e/mobile`: agregar `/spectrograms?tab=editor` (360 px, sin scroll X, ≥ 44 px); actualizar baseline. Textos con paridad.
- [ ] 5.6 Verificación por mutación: Eliminar sin confirmación; descartar el estado local ante 422; montar la preview en móvil. Luego `vitest run` y `tsc --noEmit` verdes.
- [ ] 5.7 **QA visual del usuario** — teléfono, `https://geospectrum.org/spectrograms?tab=editor&wall=<id de un muro propio>`: (a) sin scroll horizontal; (b) botón de acciones abre hoja y cada acción funciona con un toque; (c) una columna por vez con chips; (d) arrastre táctil (long-press) y "Mover a…" siguen funcionando y se autoguardan (recargar y ver el cambio); (e) eliminar pide confirmación; (f) en desktop aparece la preview en vivo, en el teléfono no.

## F6: Plantillas del sistema (back + front)

- [ ] 6.1 Mover `_strips`, `_layout`, `build_region_walls`, `REGION_WALL_NAMES` de `scripts/seed_thematic_walls.py` a `src/services/wall_service.py`; el script los importa. `tests/unit/test_seed_thematic_walls.py` sigue verde sin cambios de comportamiento.
- [ ] 6.2 `build_wall_templates()` en `wall_service.py` (memo de módulo): `[global] + regiones`, ids `"global"` y `"region-<slug>"`. Test de propiedad en `tests/unit/test_wall_service.py`: CADA plantilla pasa `validate_wall_layout(mode="strict")`; ids únicos y estables; Global idéntico a `build_global_wall()`.
- [ ] 6.3 `src/api/routers/walls.py`: `GET /walls/templates` público (declarado ANTES de `/{wall_id}`). `POST /walls/templates/{template_id}/use` (con sesión): construye el layout en el servidor desde `build_wall_templates()` (el cliente no envía layout), lo pasa por `validate_wall_layout(mode="sanitize")`, crea un muro propio (nombre tomado → sufijo) → 201 `WallPublic` + `rejected`; id inexistente → 404. Tests de integración en `tests/integration/test_walls_api.py`: listado; `PUT`/`DELETE` sobre `region-*` → 404 y la plantilla no cambia; usar plantilla crea muro del usuario y editarlo no altera la plantilla; filas sembradas no se tocan.
- [ ] 6.4 `dashboard/lib/walls.ts`: `getWallTemplates()`, `useWallTemplate(id)` (+ test en `dashboard/lib/walls.test.ts`). `dashboard/lib/wall-selection.ts`: resolver ids de plantilla como tercer origen (+ test).
- [ ] 6.5 `WallPicker.tsx` con sección Plantillas; `WallEditor.tsx` abre `?wall=global|region-*` en solo lectura (sin DnD ni renombrar) con CTA "Usar plantilla" que crea y abre el muro propio. `dashboard/components/GlobeBroadcastOverlay.tsx`: su selector lista Global, plantillas y propios. Tests en `WallPicker.test.tsx`, `WallEditor.test.tsx`, test existente de `GlobeBroadcastOverlay`. Textos con paridad.
- [ ] 6.6 Verificación por mutación: agregar a una región un canal fuera de whitelist (el test de propiedad debe ponerse rojo); permitir `PUT` sobre id de plantilla; dejar la plantilla editable en el Editor. Luego `pytest`, `vitest run`, `tsc --noEmit` verdes.
- [ ] 6.7 **QA visual del usuario** — `https://geospectrum.org/spectrograms?tab=wall`: (a) el selector muestra Global, las plantillas regionales y los propios, separados; (b) `https://geospectrum.org/spectrograms?tab=editor&wall=region-sudamerica` no deja arrastrar ni renombrar y ofrece "Usar plantilla"; (c) "Usar plantilla" crea un muro propio y lo abre editable; (d) en el globo `https://geospectrum.org/`, el selector de la cartelera lista las plantillas.

## F7: Export/Import JSON (back + front)

- [ ] 7.1 **Import en modo `sanitize`** (cierra la reconciliación): `WallImport` en `src/models/wall.py` (`extra="forbid"`, `format: Literal["geospectrum.wall"]`, `version: Literal[1]`, `name` 1..120, `layout: dict`). `POST /walls/import` en `src/api/routers/walls.py`: tope de body 64 KB (Content-Length + lectura acotada → 413 sin parsear); `validate_wall_layout(mode="sanitize")`; con `?dry_run=true` devuelve `{name, layout, rejected}` SIN crear (la preview de la UI); sin `dry_run` crea siempre un muro nuevo (nombre tomado → sufijo, nunca sobrescribe) → 201 `WallPublic` + `rejected`. Estructural inválido → 422; formato/versión → 422 explícito.
- [ ] 7.2 Tests de integración (TestClient SIN `with`, POST directo sin cliente): 65 KB → 413 y nada creado; `version: 2` → 422 y nada creado; clave extra → 422; 3 canales (1 fuera, 1 duplicado) con `dry_run` → `rejected` de 2 y 0 filas nuevas; sin `dry_run` → muro con 1 canal; import con nombre "Andes" existente → segundo muro, original intacto.
- [ ] 7.3 Crear `dashboard/lib/wall-file.ts`: `serializeWall` (sin ids ni datos del usuario) y `parseWallFile` → `ParseResult` (`tooLarge|notJson|badFormat|badVersion|badShape`), aplica `stripGroupKeys`. Test `dashboard/lib/wall-file.test.ts` (ida y vuelta, cada razón de rechazo).
- [ ] 7.4 `dashboard/lib/walls.ts`: `importWall(doc, {dryRun})` (+ test). Crear `dashboard/components/ImportDialog.tsx` (hoja en móvil): rechaza > 64 KB sin leer el archivo completo; preview con `SpectronetWall maxLiveStrips=0` + reporte de rechazados del `dry_run`; crea solo al confirmar; cancelar no crea. Exportar e Importar se suman a `WallActions.tsx`. Test `ImportDialog.test.tsx`: archivo grande, JSON roto (no lanza), preview con rechazos, cancelar sin POST, `name: "<img src=x onerror=alert(1)>"` renderizado como texto literal.
- [ ] 7.5 Textos con paridad en `es.json`/`en.json`.
- [ ] 7.6 Verificación por mutación: quitar el tope de body en el servidor; usar `mode="strict"` en import (el test de `rejected` debe ponerse rojo); crear en `dry_run`; quitar el chequeo de tamaño del cliente. Luego `pytest`, `vitest run`, `tsc --noEmit` verdes.
- [ ] 7.7 **QA visual del usuario** — teléfono y desktop, `https://geospectrum.org/spectrograms?tab=editor&wall=<id propio>`: (a) Exportar descarga un `.json` sin ids; (b) importarlo muestra la preview con nombre y reporte, y al confirmar crea un muro nuevo igual; (c) un JSON editado a mano con un canal inventado aparece como rechazado en la preview; (d) Cancelar no crea nada; (e) un archivo roto muestra error legible y la página sigue usable; (f) el diálogo abre como hoja desde abajo en el teléfono.

## F8: Enlace compartido (back + front)

- [ ] 8.1 **Decisión (bloquea el resto de F8)**: token en el path de la página (`/spectrograms/shared/<token>`, queda en logs de request de Vercel) vs. en el fragmento (`/spectrograms/shared#<token>`, no viaja al servidor ni en `Referer`; requiere probar que el redirect a login del middleware lo preserva). El usuario decide; registrar la decisión en `design.md` (Open Questions) antes de 8.7. La API (`/walls/shared/{token}`) lleva el token en el path en ambos casos.
- [ ] 8.2 Crear `deploy/sql/migrations/022_wall_share_token.sql` (o **023** si F1 usó la 022 para saneo): `ADD COLUMN IF NOT EXISTS share_token TEXT` + índice único parcial `WHERE share_token IS NOT NULL`; comentario con rollback (`DROP INDEX`, `DROP COLUMN IF EXISTS`) y corte de emergencia (`UPDATE walls SET share_token = NULL`). Test de integración: muros previos sin token; re-ejecutar sin error.
- [ ] 8.3 `src/models/wall.py`: `SharedWallPublic {name, layout}`, `WallShareToken {token}`, `is_shared: bool` en `WallPublic` (`_WALL_COLUMNS` NO incluye `share_token`). `src/services/wall_service.py`: `share_wall` (crea/rota con `secrets.token_urlsafe(16)`), `unshare_wall`, `get_shared_wall`, todos con ownership en el `WHERE`.
- [ ] 8.4 `src/api/routers/walls.py`: `POST /walls/{id}/share` (200 `{token}` / 404), `DELETE /walls/{id}/share` (204 / 404), `GET /walls/shared/{token}` (sesión obligatoria → 401; regex `^[A-Za-z0-9_-]{22}$` antes de la base; 404 idéntico para inválido/inexistente/revocado/rotado). `src/main.py`: `app.state.wall_share_limiter = Login2FAAttemptLimiter(redis, key_prefix="wall_share_misses", max_attempts=20, ttl_seconds=3600)`; `check(user_id)` antes de buscar (→ 429 sin tocar la base), `register_failure` solo en 404; Redis caído → permite (documentado en docstring). La copia desde enlace usa `POST /walls` (modo `strict`: 422 con canales identificados).
- [ ] 8.5 `src/observability/logging_config.py`: `TokenRedactFilter` en `uvicorn.access` y en el handler raíz. Test `tests/unit/test_logging_config.py`: un registro de access log con `/walls/shared/<token>` no contiene el token.
- [ ] 8.6 Tests de integración de share en `tests/integration/test_walls_api.py`: respuesta 200 con claves EXACTAS `{name, layout}`; sin sesión → 401; revocado/rotado/inexistente/formato inválido → mismo status y mismos bytes de cuerpo; rotar: A → 404, B → 200; X sobre muro de Y (POST/DELETE share) → 404 y token de Y intacto; muro nunca compartido inaccesible por todas las rutas de muros; ráfaga de fallos → 429, y ya limitado un token válido da 429 (no 200); importar desde enlace crea copia de X independiente de Y.
- [ ] 8.7 Frontend: `dashboard/lib/walls.ts` (`shareWall`, `unshareWall`, `getSharedWall` + tests); `dashboard/components/ShareDialog.tsx` (activar/copiar/rotar/revocar, estado visible; en `WallActions.tsx`); `dashboard/app/(app)/spectrograms/shared/[token]/page.tsx` (o la variante con fragmento según 8.1): preview + reporte + "Importar copia" que abre el Editor; mensaje genérico único para 404 y mensaje distinto "reintentá más tarde" para 429; sin sesión → login y vuelta al enlace. `dashboard/next.config.*`: `Referrer-Policy: no-referrer` en esa ruta. Tests `ShareDialog.test.tsx` y de la página (404 vs 429, copia solo al confirmar). Textos con paridad.
- [ ] 8.8 Verificación por mutación: quitar `user_id` del `WHERE` de share; devolver `WallPublic` en `/shared`; no registrar el fallo en el limiter; quitar el filtro de redacción del logger; distinguir el cuerpo del 404 por causa. Luego `pytest`, `vitest run`, `tsc --noEmit` verdes.
- [ ] 8.9 Tras el deploy: en Railway logs del servicio API, verificar que `/walls/shared/...` sale como `<redacted>`; `curl -I` a la página del enlace muestra `Referrer-Policy: no-referrer`.
- [ ] 8.10 **QA visual del usuario** — con dos cuentas: (a) en `https://geospectrum.org/spectrograms?tab=editor&wall=<id propio>` activar enlace, copiar, rotar y revocar, viendo el estado en cada paso; (b) abrir el enlace copiado en una ventana privada sin sesión → login → vuelve al enlace; (c) con la otra cuenta, la página muestra nombre y preview, e "Importar copia" crea un muro propio y abre el Editor; (d) el enlace viejo tras rotar, y tras revocar, muestra el mismo mensaje genérico; (e) en el teléfono la página y el diálogo de compartir no tienen scroll horizontal y los botones se tocan sin errar.
