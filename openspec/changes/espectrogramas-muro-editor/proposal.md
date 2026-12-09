# Proposal: /spectrograms como Muro + Editor (mobile-first) con importación de muros

## Intent

La sección `/spectrograms` hoy mezcla dos modelos que no se hablan: **Tarjetas** (ciudades en `localStorage`) y **Muro** (muros persistidos, editados en un armador con una preview chica). No hay dónde **mirar** un muro en esta página (solo en la cartelera del globo), el selector de muros son botones de 24 px, y nada está pensado para 360 px. Además un usuario no puede traer un muro de afuera: los temáticos sembrados son filas privadas de un solo dueño y no hay export/import ni enlace.

Este change deja **un solo modelo (muro)** y una página con dos pestañas: **Muro** (ver, con selector) y **Editor** (armar: columnas, grupos, estaciones, orden por DnD táctil), mobile-first y que escale a pantallas grandes, más **importación por tres vías**: archivo JSON, enlace compartido y duplicar plantillas del sistema.

## Hallazgos que condicionan el diseño

1. **Las tarjetas son ciudades, no canales.** Una tarjeta muestra el canal vivo ganador de la ciudad o, si no hay, el **PNG de 24 h**; y admite **lugares geocodificados libres** que no tienen canal (`page.tsx:183-205`). Un muro solo sabe pintar tiras vivas por SCNL. La migración es **con pérdida** (ver Open Questions 1 y 2).
2. **Las tarjetas viven en `localStorage`**, no en el backend: la migración es del lado del cliente, una vez por navegador.
3. **No existe infraestructura de enlace compartido.** El "share" del repo es estado en la URL (`lib/share-range.ts`). El enlace a un muro ajeno es modelo nuevo.
4. **Los temáticos no son plantillas**: son filas del `--owner` de `seed_thematic_walls.py`. El Global es virtual (`build_global_wall`). Las plantillas se sirven igual que el Global: generadas en código, sin filas.
5. **La validación del layout es laxa** (`wall_service.py:116-161`): acepta claves extra, canales duplicados y cualquier SCNL que matchee el regex. Con importación eso pasa a ser una frontera de confianza.
6. **Whitelist correcto = unión de catálogos.** `GET /spectrograms/station-catalog` solo expone `LIVE_CANDIDATES_BY_CITY`; los temáticos usan también `LIVE_CANDIDATES_GEOFON_BY_CITY`. Validar contra el endpoint rompería muros existentes.
7. **Canal fuera de catálogo = suscripción SeedLink efímera** (`ephemeral_channels.py`). Un JSON con 120 SCNL arbitrarios convierte a cualquier usuario en un amplificador de carga sobre el ingestor. El whitelist no es cosmético.
8. **Costo por tira**: cada `SpectronetStrip` = 1 WebSocket + 1 fetch de `/history`, y `SpectronetWall` monta **todas** (hasta 120).
9. Ya está hecho y se reusa: DnD multi-contenedor con long-press táctil, "Mover a…" en hoja inferior, autoguardado con coalescencia (`muro-dnd-autoguardado`).

## Scope

### In Scope

1. **Página con dos pestañas** `?tab=wall|editor` (+ `?wall=<id>`), tabs ≥ 44 px. Desde F4, `?tab=cards` (links viejos) redirige a `?tab=wall`. `spectrograms-live` sigue redirigiendo preservando params.
2. **Pestaña Muro**: selector de muros (hoja inferior en móvil, `Select` en desktop) con Global, plantillas y propios; persistencia de la elección con el mismo esquema que la cartelera (`lib/wall-selection.ts`, clave propia de esta página). Render responsive:
   - móvil (< 640 px): **una columna del muro por vez** con selector de columna (chips deslizables), tiras a ancho completo;
   - tablet/desktop: columnas lado a lado; pantallas grandes: todas las columnas sin scroll horizontal.
   - **Montaje perezoso**: una tira abre WS + history **solo si está en viewport** (IntersectionObserver con margen) y lo cierra al salir; tope duro de tiras vivas simultáneas en móvil (propuesto 12, ver OQ 5).
3. **Pestaña Editor**: `WallBuilder` + gestión (nuevo, renombrar, eliminar, duplicar, importar, exportar, compartir) reorganizada mobile-first: acciones en hoja inferior, catálogo en hoja (ya existe), una columna por vez en móvil, todos los objetivos ≥ 44 px, sin hover. Preview en vivo **solo en desktop** y con el mismo montaje perezoso.
4. **Migración Tarjetas → muro "Mis estaciones"**: al primer ingreso con sesión, si hay `spectrograms.selectedCities.v1`, se crea un muro con un grupo por ciudad mapeada a su canal primario; ciudades sin canal y lugares libres se **reportan** al usuario (no se descartan en silencio). Marca de migrado en `localStorage` para idempotencia; ante 409 (nombre tomado) se usa sufijo. Se retiran `SortableSpectrogramCard` y el estado de tarjetas de la página.
5. **Validación estricta del layout en backend** (aplica a create, update e import): modelo Pydantic con `extra="forbid"`, canales sin duplicar dentro del muro, SCNL ∈ unión de `LIVE_CANDIDATES_BY_CITY` y `LIVE_CANDIDATES_GEOFON_BY_CITY`. Antes de activar, script de auditoría de las filas existentes en prod.
6. **Plantillas del sistema**: `GET /walls/templates` (público, sin filas, como `/walls/global`): Global + temáticos por región, construidos con las mismas funciones que hoy usa `seed_thematic_walls.py` (se mueven a `wall_service`). "Usar plantilla" = crear un muro propio con ese layout.
7. **Export/Import JSON**: export client-side `{format: "geospectrum.wall", version: 1, name, layout}`. Import: límite de tamaño en el cliente (64 KB) **y** en el servidor (`POST /walls/import` con tope de body), parseo seguro, versión soportada, validación del punto 5; el cliente muestra **preview y reporte** (canales rechazados) antes de crear. Nunca se sobrescribe un muro existente: import siempre crea.
8. **Enlace compartido** (modelo de token, ver Approach): el dueño activa/rota/revoca; `GET /walls/shared/{token}` devuelve solo `{name, layout}`; "Importar" crea una copia propia. Migración `022_wall_share_token.sql`.

### Out of Scope

- Modo **24 h estático** dentro de una tira de muro (ver OQ 1). Si se quiere, es un change aparte sobre `SpectronetStrip`.
- **Lugares geocodificados libres** como tiras (no tienen canal).
- Muros **colaborativos** (dos dueños editando el mismo muro) o "suscripción" a un muro ajeno que se actualiza solo: importar siempre **copia**.
- Reordenar columnas entre sí, ampliar una tira (detalle), cambios a la cartelera del globo más allá de que consuma plantillas si se decide.
- Cambiar el catálogo de canales o el tope de suscripciones efímeras del ingestor.

## Approach

**Reescritura incremental sobre lo existente**, no página nueva: `WallManager` se parte en `WallView` (Muro) y `WallEditor` (Editor); DnD, "Mover a…" y autoguardado se reusan tal cual.

**Modelo de enlace compartido (seguridad):**
- Columna `walls.share_token TEXT NULL UNIQUE`, generada con `secrets.token_urlsafe(32)` (≥ 128 bits). `NULL` = no compartido (**default privado**).
- `POST /walls/{id}/share` (dueño) crea o **rota** el token; `DELETE /walls/{id}/share` revoca. Ambos con ownership en el `WHERE` (404 unificado, patrón actual).
- `GET /walls/shared/{token}`: devuelve **solo** `{name, layout}` — sin `id`, `user_id`, timestamps ni datos del dueño. Token inexistente o revocado → 404 idéntico. Requiere sesión (OQ 3). Rate limit por IP sobre Redis (ya hay limiter para login) contra enumeración.
- El token **nunca** se loguea (se redacta en logs de acceso) y va en el path, no en query, para no filtrarse por `Referer` (+ `Referrer-Policy: no-referrer` en la página de import).
- Importar = `POST /walls` con el layout recibido, revalidado como cualquier import: un muro compartido viejo con canales hoy fuera de catálogo se importa con reporte, no se acepta a ciegas.

**JSON como frontera de confianza:** tamaño acotado en cliente y servidor, `JSON.parse` en `try`, esquema versionado, `extra="forbid"`, whitelist de canales, textos ≤ 40 chars (ya existe) y renderizados como texto (React escapa; nada de `dangerouslySetInnerHTML`).

**Presupuesto de tiras:** montaje perezoso por viewport en todas las vistas + tope de tiras vivas en móvil; la tira fuera de viewport muestra placeholder con etiqueta (sin WS ni fetch).

### Fases (un PR cada una, en este orden)

| # | Fase | Capa |
|---|------|------|
| F1 | Validación estricta del layout + script de auditoría de filas existentes | backend |
| F2 | Montaje perezoso de tiras + tope móvil en `SpectronetWall` | frontend |
| F3 | Pestañas Muro/Editor, `WallView` responsive con selector, pestaña Tarjetas se conserva como tercera pestaña transitoria hasta F4 | frontend |
| F4 | Migración Tarjetas → "Mis estaciones" y retiro de `SortableSpectrogramCard` | frontend |
| F5 | Editor mobile-first (acciones en hoja, una columna por vez, ≥ 44 px) | frontend |
| F6 | Plantillas: `GET /walls/templates` + "Usar plantilla" | back + front |
| F7 | Export/Import JSON (`POST /walls/import`) | back + front |
| F8 | Enlace compartido (migración 022, endpoints, página de import) | back + front |

F1 va primero porque F6-F8 dependen de esa validación; F2 antes de F3 porque la pestaña Muro sin montaje perezoso abre hasta 120 WS en un teléfono.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `dashboard/app/(app)/spectrograms/page.tsx` | Modified | Pestañas Muro/Editor, sin estado de tarjetas |
| `dashboard/app/(app)/spectrograms/wall-tab.test.tsx`, `spectrograms-live/redirect.test.tsx` | Modified | Deep links `?tab=` |
| `dashboard/components/WallManager.tsx` | Modified/Split | → `WallView` + `WallEditor` |
| `dashboard/components/WallBuilder.tsx` | Modified | Layout mobile-first (una columna por vez) |
| `dashboard/components/SpectronetWall.tsx`, `SpectronetStrip.tsx` | Modified | Montaje perezoso, tope de tiras vivas, columnas responsive |
| `dashboard/components/SortableSpectrogramCard.tsx` (+ test) | Removed | Modelo de tarjetas retirado (F4) |
| `dashboard/lib/walls.ts`, `lib/types.ts`, `lib/wall-selection.ts` | Modified | Plantillas, import/export, share |
| `dashboard/lib/cards-migration.ts` | New | Mapeo ciudad → canal y reporte de pérdidas (puro, testeado) |
| `dashboard/messages/es.json`, `en.json` | Modified | Textos nuevos |
| `dashboard/e2e/mobile/*` | Modified | Baseline de auditoría móvil |
| `src/models/wall.py` | Modified | Modelo de layout estricto, `WallImport`, `SharedWallPublic` |
| `src/services/wall_service.py` | Modified | Whitelist, dedupe, plantillas, share token |
| `src/api/routers/walls.py` | Modified | `/templates`, `/import`, `/{id}/share`, `/shared/{token}` |
| `scripts/seed_thematic_walls.py` | Modified | Usa los constructores movidos a `wall_service` |
| `deploy/sql/migrations/022_wall_share_token.sql` | New | `share_token` nullable + índice único |
| `scripts/audit_wall_layouts.py` | New | Reporta filas que la validación estricta rechazaría |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| La validación estricta rechaza muros existentes y el autoguardado empieza a dar 422 | Med | F1 corre el script de auditoría en prod **antes** de activar; si hay filas inválidas, se sanean con una migración de datos explícita, no en silencio |
| Pérdida de tarjetas al migrar (lugares libres, ciudades sin canal, modo 24 h) | High (es seguro que pasa) | Reporte visible de lo no migrado; `localStorage` original **no se borra** en F4 (solo marca de migrado), así el rollback lo recupera |
| Token compartido filtrado (logs, Referer, captura) | Med | Opt-in, revocable/rotable, 128 bits, en path, redactado en logs, `no-referrer`, solo `{name, layout}` expuesto |
| Enumeración de tokens | Low | 128 bits + rate limit + 404 idéntico |
| JSON malicioso (tamaño, claves extra, canales arbitrarios → suscripciones efímeras) | Med | Tope de tamaño en cliente y servidor, `extra="forbid"`, whitelist de canales, validación en servidor aunque el cliente ya validó |
| 120 WS en móvil | High sin F2 | F2 antes de F3; tope duro; placeholders fuera de viewport |
| Reconexiones al hacer scroll rápido (monta/desmonta WS) | Med | Margen del IntersectionObserver + histéresis (cerrar tras unos segundos fuera de vista) |
| jsdom no ve layout ni IntersectionObserver real | Med | Lógica pura testeada; observer mockeado; QA visual del usuario en 360 px en prod |
| Deep links viejos `?tab=cards` | Low | Redirect a `?tab=wall` |

## Rollback Plan

- Cada fase es un PR independiente: revert del squash commit.
- F1: revertir vuelve a la validación laxa; no toca datos (salvo que se haya aplicado una migración de datos, que debe traer su inversa documentada).
- F4: el `localStorage` de tarjetas **se conserva**; revertir F3+F4 restaura la pestaña Tarjetas con los datos intactos. El muro "Mis estaciones" creado queda como un muro más (inocuo).
- F8: `share_token` es nullable; revertir el código deja la columna sin uso. Rollback de esquema: `ALTER TABLE walls DROP COLUMN IF EXISTS share_token;` (en el comentario de la migración, patrón 013). Para cortar enlaces ya emitidos sin revertir: `UPDATE walls SET share_token = NULL;`.
- F6/F7: endpoints nuevos sin estado; revertir los quita.

## Dependencies

- `muro-dnd-autoguardado` en main (DnD táctil, "Mover a…", autoguardado): **ya está**.
- Redis disponible para el rate limit del endpoint compartido (mismo que el limiter de login).

## Open Questions (necesitan respuesta del usuario)

1. **Modo 24 h**: al migrar, las ciudades sin canal vivo y el toggle Vivo/24h desaparecen. ¿Se acepta la pérdida (recomendado para este change) o se agrega modo 24 h a la tira como fase extra?
2. **Lugares geocodificados libres**: no tienen canal. ¿Se descartan con aviso (recomendado) o se mapean a la estación del catálogo más cercana (cambia lo que el usuario eligió)?
3. **Enlace compartido sin sesión**: ¿quien abre el enlace sin cuenta puede **ver** el muro (read-only, más viral, más superficie) o se exige login para ver e importar (recomendado, menor superficie)?
4. **Plantillas temáticas**: ¿se exponen todas las regiones del seed o solo un subconjunto curado? ¿Se borran las filas sembradas del `--owner` una vez que existan como plantillas?
5. **Tope de tiras vivas en móvil**: propuesta 12 simultáneas. ¿OK?
6. **Cartelera del globo**: ¿debe también listar plantillas en su selector, o queda igual (Global + propios)?

## Success Criteria

- [ ] A 360 px, `/spectrograms` no tiene scroll horizontal; todo objetivo táctil ≥ 44 px; ninguna acción depende de hover (baseline de `e2e/mobile` actualizado y verde).
- [ ] En la pestaña Muro en móvil, el número de WebSockets abiertos nunca supera el tope, medido con un muro de 120 canales.
- [ ] Un usuario con tarjetas guardadas ve, tras el primer ingreso, el muro "Mis estaciones" con sus ciudades con canal, y un reporte de las que no se migraron; recargar no duplica el muro.
- [ ] Un JSON con clave extra, canal duplicado, canal fuera de catálogo o tamaño sobre el tope es rechazado **por el servidor** aunque se saltee el cliente (test de integración con `curl`/TestClient directo).
- [ ] `GET /walls/shared/{token}` con token revocado, inexistente o de formato inválido devuelve el mismo 404; la respuesta válida no contiene `id`, `user_id` ni timestamps.
- [ ] Un muro sin compartir no es accesible por ninguna ruta a otro usuario (test de autorización por mutación).
- [ ] Usar una plantilla crea un muro propio editable; la plantilla misma no es editable.
- [ ] Muros existentes en prod pasan la validación estricta (auditoría F1 sin rechazos, o saneados explícitamente).
