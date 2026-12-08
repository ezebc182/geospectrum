# Delta for backend-api — Muros: validación estricta, plantillas, import y enlace compartido

> Change: `espectrogramas-muro-editor`. Fases backend: F1, F6, F7, F8.
> El spec principal no tiene requisitos de muros (CRUD de `013_walls.sql`): todo lo de acá es ADDED.
>
> **Discrepancias con el proposal resueltas por decisión del usuario (2026-12-07):**
> - OQ3: el enlace compartido exige sesión para VER y para IMPORTAR (el proposal lo dejaba abierto).
> - OQ4: se exponen TODAS las regiones temáticas como plantillas; las filas sembradas en prod NO se borran en este change.
> - El rate limit del enlace se especifica por IP **y** por usuario (el proposal decía solo "por IP"); con sesión obligatoria, el usuario es la clave más estable.

## ADDED Requirements

### Requirement: Validación estricta del layout de un muro (F1)

El sistema MUST validar el `layout` de un muro en **create, update, import y usar plantilla** con estas reglas, todas en el servidor e independientes de lo que haya validado el cliente:

- Esquema cerrado: cualquier clave no declarada, en cualquier nivel (raíz, columna, grupo, tira), MUST rechazarse.
- Topes existentes se mantienen: ≤ 8 columnas, ≤ 120 canales, textos (títulos de grupo, labels) no vacíos y ≤ 40 caracteres.
- Un mismo canal (SCNL) MUST NOT aparecer más de una vez en el muro.
- Todo canal MUST pertenecer al whitelist = **unión** de `LIVE_CANDIDATES_BY_CITY` y `LIVE_CANDIDATES_GEOFON_BY_CITY`. El whitelist MUST NOT derivarse solo de `GET /spectrograms/station-catalog` (que expone únicamente el primero).
- En create/update, una violación MUST responder 422 sin persistir nada.

#### Scenario: Layout válido con canal GEOFON

- GIVEN un usuario autenticado
- WHEN hace `POST /walls` con un layout cuyos canales están todos en `LIVE_CANDIDATES_GEOFON_BY_CITY`
- THEN el muro se crea (201)

#### Scenario: Clave extra rechazada

- GIVEN un layout válido al que se agrega `"foo": 1` dentro de un grupo
- WHEN se envía en `POST /walls` o `PUT /walls/{id}`
- THEN la respuesta es 422 y el muro no cambia en la base

#### Scenario: Canal duplicado rechazado

- GIVEN un layout donde el mismo SCNL aparece en dos columnas
- WHEN se envía en create o update
- THEN la respuesta es 422 e identifica el canal duplicado

#### Scenario: Canal fuera del whitelist rechazado

- GIVEN un layout con un SCNL que matchea el regex pero no está en ninguno de los dos catálogos
- WHEN se envía en create o update
- THEN la respuesta es 422 e identifica el canal
- AND no se dispara ninguna suscripción SeedLink efímera por ese canal

#### Scenario: Validación aplicada aunque el cliente se saltee

- GIVEN un cliente HTTP directo (sin el dashboard)
- WHEN envía cualquiera de los layouts inválidos anteriores
- THEN el servidor los rechaza igual

### Requirement: Auditoría de muros existentes antes de activar la validación estricta (F1)

Antes de desplegar la validación estricta, el sistema MUST proveer un script de solo lectura que recorra todas las filas de `walls` y reporte, por muro, qué regla de la validación estricta violaría. El script MUST NOT modificar datos. Si hay filas inválidas, su saneamiento MUST hacerse con una migración de datos explícita y con inversa documentada, nunca en silencio por el autoguardado.

#### Scenario: Base sin muros inválidos

- GIVEN que todas las filas cumplen la validación estricta
- WHEN se corre el script de auditoría
- THEN reporta cero rechazos y sale con código 0

#### Scenario: Fila con canal fuera del whitelist

- GIVEN una fila cuyo layout tiene un canal fuera de la unión de catálogos
- WHEN se corre el script
- THEN reporta el id del muro, la regla violada y el canal
- AND la fila queda intacta

### Requirement: Plantillas del sistema (F6)

El sistema MUST exponer `GET /walls/templates` que devuelva la lista de plantillas: el muro **Global** más **una plantilla por cada región temática** que hoy define el seed. Las plantillas MUST generarse en código (sin filas en `walls`), con los mismos constructores que usa el seed, y MUST cumplir la validación estricta. Cada plantilla MUST tener un identificador estable y no editable.

Las filas temáticas ya sembradas en prod MUST NOT borrarse en este change.

#### Scenario: Listado de plantillas

- GIVEN el servidor desplegado
- WHEN se pide `GET /walls/templates`
- THEN la respuesta incluye el Global y cada región temática del seed, con `id`, `name` y `layout`

#### Scenario: Las plantillas son de solo lectura

- GIVEN el id de una plantilla
- WHEN un usuario intenta `PUT` o `DELETE` sobre ese id
- THEN la respuesta es 404 y la plantilla sigue igual en el siguiente `GET /walls/templates`

#### Scenario: Usar plantilla crea un muro propio

- GIVEN un usuario autenticado
- WHEN usa una plantilla
- THEN se crea un muro nuevo cuyo dueño es ese usuario, con el layout de la plantilla
- AND editarlo luego no altera la plantilla

#### Scenario: Filas sembradas intactas

- GIVEN las filas temáticas del `--owner` en prod
- WHEN se despliega F6
- THEN siguen existiendo y siguen siendo visibles solo para su dueño

### Requirement: Importación de muro desde JSON (F7)

El sistema MUST aceptar `POST /walls/import` (con sesión) con un documento `{format: "geospectrum.wall", version: 1, name, layout}`.

- El cuerpo MUST tener un tope de tamaño en el servidor (64 KB); por encima, MUST rechazarse sin parsear el contenido.
- `format` distinto o `version` no soportada MUST rechazarse.
- Errores estructurales (JSON inválido, claves extra, topes excedidos, textos inválidos) MUST rechazar el documento entero.
- Canales fuera del whitelist y duplicados MUST quitarse del layout resultante y **reportarse** en la respuesta; nunca aceptarse.
- La importación MUST crear siempre un muro nuevo del usuario; MUST NOT sobrescribir un muro existente aunque el nombre o un id coincidan. Ante nombre tomado, MUST resolverse sin pisar (p. ej. sufijo).
- El sistema MUST permitir obtener el reporte (canales aceptados/rechazados) **sin crear** el muro, para que el cliente muestre la preview antes de confirmar.

#### Scenario: Import válido

- GIVEN un JSON exportado por la app, con canales del whitelist
- WHEN el usuario lo importa y confirma
- THEN se crea un muro nuevo propio con ese layout y un reporte sin rechazos

#### Scenario: Cuerpo sobre el tope

- GIVEN un cuerpo de 65 KB o más
- WHEN se envía a `POST /walls/import` directo (sin el cliente)
- THEN la respuesta es 413 y no se crea nada

#### Scenario: Versión no soportada

- GIVEN un documento con `version: 2`
- WHEN se importa
- THEN se rechaza con error explícito de versión y no se crea nada

#### Scenario: Canales fuera de catálogo en el import

- GIVEN un documento estructuralmente válido con 3 canales, uno fuera del whitelist y uno duplicado
- WHEN se pide el reporte
- THEN el reporte lista el canal fuera de catálogo y el duplicado como rechazados
- AND el muro creado al confirmar contiene solo el canal aceptado

#### Scenario: Import nunca sobrescribe

- GIVEN un muro propio llamado "Andes"
- WHEN se importa un documento con `name: "Andes"`
- THEN se crea un segundo muro con nombre distinto y el original queda intacto

### Requirement: Enlace compartido de un muro por token (F8)

El sistema MUST permitir al dueño compartir un muro mediante un token opaco:

- El token MUST ser aleatorio con ≥ 128 bits de entropía, opt-in (por defecto un muro no está compartido), **rotable** y **revocable** solo por el dueño. Rotar invalida el token anterior.
- Crear/rotar/revocar MUST aplicar ownership: sobre un muro ajeno o inexistente, 404 (mismo 404 que el CRUD actual).
- `GET /walls/shared/{token}` MUST exigir sesión (sin sesión: 401). Con sesión, MUST devolver solo `{name, layout}`; MUST NOT incluir `id`, `user_id`, timestamps ni datos del dueño.
- Token inexistente, revocado, rotado o de formato inválido MUST devolver **el mismo 404** (mismo status y mismo cuerpo).
- El token MUST viajar en el path, MUST NOT escribirse en logs (redactado) y la página de importación MUST servir `Referrer-Policy: no-referrer`.
- Importar desde el enlace MUST exigir sesión y crear siempre una **copia propia**, revalidada con las reglas de importación (canales hoy fuera de catálogo se reportan, no se aceptan).
- Un muro sin token MUST NOT ser accesible a otro usuario por ninguna ruta.

#### Scenario: Activar y leer un enlace

- GIVEN el dueño de un muro activa el enlace
- WHEN otro usuario con sesión pide `GET /walls/shared/{token}`
- THEN recibe 200 con exactamente las claves `name` y `layout`

#### Scenario: Sin sesión no se ve ni se importa

- GIVEN un token válido
- WHEN se pide `GET /walls/shared/{token}` o se intenta importar sin sesión
- THEN la respuesta es 401 y no se revela si el token existe

#### Scenario: 404 idéntico

- GIVEN un token revocado, uno rotado, uno inexistente y uno con caracteres inválidos
- WHEN un usuario con sesión pide cada uno
- THEN las cuatro respuestas tienen el mismo status 404 y el mismo cuerpo

#### Scenario: Rotar invalida el anterior

- GIVEN un muro compartido con token A
- WHEN el dueño rota y obtiene token B
- THEN A devuelve 404 y B devuelve 200

#### Scenario: Compartir un muro ajeno

- GIVEN el usuario X y un muro del usuario Y
- WHEN X intenta activar, rotar o revocar el enlace de ese muro
- THEN la respuesta es 404 y el token de Y no cambia

#### Scenario: Importar desde el enlace crea copia

- GIVEN un muro compartido de Y
- WHEN X importa desde el enlace
- THEN se crea un muro nuevo con dueño X
- AND cambios posteriores de Y no afectan la copia de X, ni viceversa

#### Scenario: Muro no compartido inaccesible

- GIVEN un muro de Y que nunca se compartió
- WHEN X prueba todas las rutas de muros con el id de ese muro
- THEN ninguna devuelve su contenido

#### Scenario: Token fuera de los logs

- GIVEN un acceso a `GET /walls/shared/{token}`
- WHEN se inspeccionan los logs de acceso de la aplicación
- THEN el token no aparece en claro

### Requirement: Rate limit del endpoint de enlace compartido (F8)

`GET /walls/shared/{token}` y la importación desde enlace MUST estar limitados por IP y por usuario sobre Redis (la misma infraestructura del limiter de login). Al superar el límite, MUST responder 429 sin consultar la base ni revelar si el token existe. La política ante Redis caído MUST ser la misma que la del limiter de login existente, y MUST quedar documentada.

#### Scenario: Enumeración frenada

- GIVEN un usuario que pide tokens aleatorios en ráfaga
- WHEN supera el límite configurado
- THEN las peticiones siguientes reciben 429 hasta que venza la ventana

#### Scenario: El 429 no filtra existencia

- GIVEN un usuario ya limitado
- WHEN pide un token válido
- THEN recibe 429, no 200

### Requirement: Migración del token compartido (F8)

El esquema MUST agregar a `walls` una columna de token nullable y única, sin valor por defecto (todo muro existente queda no compartido). La migración MUST ser idempotente y documentar su rollback (`DROP COLUMN IF EXISTS`) y el corte masivo de enlaces (`SET share_token = NULL`), siguiendo el patrón de `013_walls.sql`.

#### Scenario: Muros existentes no compartidos tras migrar

- GIVEN la base con muros previos
- WHEN se aplica la migración
- THEN ningún muro tiene token y ningún `GET /walls/shared/*` devuelve 200

#### Scenario: Migración re-ejecutable

- GIVEN la migración ya aplicada
- WHEN se aplica de nuevo
- THEN termina sin error y sin cambios
