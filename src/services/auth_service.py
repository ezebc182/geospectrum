"""
Servicio de autenticación multi-usuario con roles.

Persiste usuarios en TimescaleDB/Postgres vía asyncpg puro (SQL parametrizado,
sin ORM) — mismo patrón que TimescaleColumnWriter en timescale_service.py
(pool propio, connect()/close() idempotentes, conectado/cerrado desde el
lifespan() de main.py). Hashing de passwords vía bcrypt (passlib.CryptContext),
JWT firmado HS256 vía python-jose.

Ver openspec/changes/multi-user-auth/design.md para las decisiones de diseño.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

import asyncpg
import pyotp
from jose import JWTError, jwt
from jose.exceptions import ExpiredSignatureError
from passlib.context import CryptContext

from src.models.user import (
    AccountExport,
    CurrentUser,
    UserInDB,
    UserListItem,
    UserProfile,
    UserProfileUpdate,
    UserPublic,
    UserRole,
    role_level,
)

# InvitationRequiredError se define en invitation_service (Fase 2 de
# email-invitations: la excepción es del dominio de invitaciones y ese módulo
# no puede importar de éste — sin ciclo). Se RE-EXPORTA acá porque quien la
# levanta es create_user()/resolve_or_create_google_user() y sus callers
# (main.py, tests) ya la importan de auth_service.
from src.services.invitation_service import (  # noqa: F401  (re-export)
    PENDING_PREDICATE_SQL,
    InvalidInvitationError,
    InvitationEmailMismatchError,
    InvitationRequiredError,
)

JWT_ALGORITHM = "HS256"

# Vida del JWT de "pre-auth" (login de 2 pasos con 2FA — design.md Decision 1).
# Deliberadamente corto y fijo (no configurable vía Settings): un token
# `pending_2fa` NUNCA debe vivir más que el tiempo estrictamente necesario
# para que el cliente muestre el input de código y lo envíe.
PENDING_2FA_TOKEN_EXPIRE_MINUTES = 2

# Cantidad de backup codes generados por cada enable_totp() (design.md
# Decision 6) — estándar de facto de la industria (Google/GitHub/GitLab).
BACKUP_CODES_COUNT = 10

_pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class EmailAlreadyRegisteredError(Exception):
    """Se intentó crear un usuario con un email que ya existe en `users`."""


class InvalidTokenError(Exception):
    """El JWT recibido no es válido: firma incorrecta o payload corrupto."""


class TokenExpiredError(Exception):
    """El JWT recibido tiene firma válida pero su claim `exp` ya pasó.

    Se distingue de InvalidTokenError a propósito — ver
    [Requirement: Expiración de sesión / Scenario: Token expirado es
    rechazado]: la causa debe ser distinguible internamente (para tests)
    aunque el mensaje público en deps.py sea el mismo 401 genérico.
    """


# --- account-settings (migración 005) — excepciones nuevas -----------------
#
# Mismo patrón que EmailAlreadyRegisteredError: clases simples, sin lógica
# propia, traducidas a códigos HTTP explícitos por el endpoint (Phase 3).


class TotpAlreadyEnabledError(Exception):
    """El usuario ya tiene 2FA habilitado; debe deshabilitarlo antes de un re-setup."""


class TotpNotAvailableForGoogleOnlyUserError(Exception):
    """password_hash IS NULL — Decisión Cerrada #1 del proposal, rechazo explícito."""


class InvalidTotpCodeError(Exception):
    """Código TOTP (o backup code) inválido/expirado durante verify o login."""


class TotpNotEnabledError(Exception):
    """Se intentó verify/disable/consume sobre un usuario sin 2FA habilitado."""


class LastSuperadminError(Exception):
    """El usuario es el único superadmin del sistema; no puede auto-eliminarse."""


# --- user-management (migración 012) — desactivación de cuentas ------------
#
# Mismo patrón que el resto del módulo: clases simples, sin lógica propia,
# traducidas a códigos HTTP explícitos por el endpoint (src/main.py). La
# matriz completa vive en openspec/changes/user-management/design.md
# (§ Interfaces / Contracts).


class AccountDeactivatedError(Exception):
    """La cuenta tiene `deactivated_at IS NOT NULL`: no puede iniciar sesión.

    La levanta `resolve_or_create_google_user()` (camino Google, mapeada a
    `_google_error_redirect("account_deactivated")`). El camino password no la
    usa: ahí el guard vive en el endpoint, que necesita distinguir el 403
    explícito del 401 no-enumerante según si la password verificó o no.
    """


class UserNotFoundError(Exception):
    """No existe ninguna fila en `users` con el id objetivo — 404."""


class CannotManageSelfError(Exception):
    """Un actor intentó gestionarse a sí mismo (desactivar / reactivar /
    cambiar de rol) — 409, no 403.

    409 y no 403 a propósito: no es una falta de permisos. Un superadmin tiene
    TODO el permiso del mundo y aun así no puede hacerlo — es un conflicto con
    el estado (te estarías dejando afuera del sistema, o cambiándote tus
    propios permisos), no una autorización faltante.

    Aplica también a la REACTIVACIÓN, aunque ahí sea inalcanzable en la
    práctica (un actor autenticado tiene su cuenta activa por definición): se
    valida igual por simetría, para no depender de una invariante que vive en
    otra capa.

    [role-management] Renombrada desde `CannotDeactivateSelfError`: con un
    tercer caller que ni desactiva ni reactiva, el nombre viejo obligaba a
    leer `_load_manageable_target()` para entender que no había ninguna
    desactivación involucrada.
    """


class CannotManageHigherOrEqualRoleError(Exception):
    """El rol del objetivo es de nivel IGUAL O SUPERIOR al del actor — 403.

    Misma regla que ya aplica `CannotInviteHigherRoleError` en las
    invitaciones y que documenta `ROLE_LEVEL` en src/models/user.py: se
    gestionan sólo niveles ESTRICTAMENTE menores. Consecuencia deliberada:
    nadie puede desactivar a un superadmin (ni siquiera otro superadmin), lo
    que hace innecesario un guard de "último superadmin" acá.
    """


class UserAlreadyDeactivatedError(Exception):
    """Se intentó desactivar una cuenta que ya estaba desactivada — 409.

    Rechazo explícito y no un no-op silencioso, con el mismo criterio que la
    revocación de una invitación ya aceptada: además, evita pisar el
    `deactivated_at` original con un timestamp nuevo.
    """


class UserNotDeactivatedError(Exception):
    """Se intentó reactivar una cuenta que ya estaba activa — 409 (simetría)."""


# --- role-management — guards propios del cambio de rol --------------------


class CannotChangeSuperadminRoleError(Exception):
    """El rol ACTUAL del objetivo es `superadmin`: nadie le cambia el rol — 403.

    Guard DEDICADO y no emergente, a propósito (design.md Decision 3). Hoy
    `CannotManageHigherOrEqualRoleError` ya rechaza a cualquier actor contra un
    superadmin, pero SÓLO por aritmética: `role_level(SUPERADMIN) = 3` es el
    máximo de `ROLE_LEVEL` (src/models/user.py), así que el `>=` se cumple
    siempre. La regla "a un superadmin no se le cambia el rol" no está escrita
    en ningún lado: es un teorema que depende de que nadie agregue nunca un
    `OWNER: 4` a ese dict — y agregar una línea a un diccionario de constantes
    es exactamente el tipo de refactor que se hace sin pensar. El día que
    pasara, un `OWNER` podría degradar superadmins y NINGÚN test fallaría,
    porque los que hay expresan la aritmética, no la regla.

    Con esta excepción la invariante deja de depender de una propiedad
    numérica accidental y pasa a ser código que se puede leer, testear y
    romper ruidosamente.

    Va ANTES del guard general de jerarquía en `change_user_role()` porque el
    error tiene que nombrar la causa REAL: si un superadmin intenta cambiarle
    el rol a otro superadmin, no es que "su jerarquía no alcance" (le alcanza
    todo lo que existe), es que a un superadmin no se le cambia el rol.
    """


class CannotAssignHigherOrEqualRoleError(Exception):
    """El rol SOLICITADO es de nivel igual o superior al del actor — 403.

    Guard sobre el rol PEDIDO, distinto del de
    `CannotManageHigherOrEqualRoleError`, que mira el rol ACTUAL del objetivo:
    uno controla a quién se toca, el otro en qué se lo convierte. Los dos se
    evalúan. Es la regla que `ROLE_LEVEL` documenta desde multi-user-auth
    ("solo se asigna rol a niveles ESTRICTAMENTE menores") y que hasta este
    change no tenía ningún enforcement, porque el rol de un usuario ya creado
    era inmutable por API.
    """


class UserAlreadyHasRoleError(Exception):
    """El objetivo ya tiene exactamente el rol solicitado — 409, no un 204.

    Rechazo explícito y no un no-op silencioso, con el mismo criterio que
    `UserAlreadyDeactivatedError` y que la revocación de una invitación ya
    aceptada. Argumento propio de este endpoint: la UI confirma "vas a cambiar
    el rol de X de viewer a moderador"; si entre que se abrió el diálogo y se
    confirmó otro admin ya lo hizo, un 204 le estaría confirmando una acción
    que no ocurrió. El 409 dice la verdad: el estado cambió abajo tuyo.

    Se evalúa ÚLTIMO, después de los guards de autorización: si fuera antes,
    un actor sin jerarquía podría distinguir "ese usuario ya es moderador" de
    "no lo es" comparando 409 contra 403, y eso es un oráculo del estado del
    objetivo.
    """


# --- role-management — estado de autorización leído en el camino caliente --


@dataclass(frozen=True)
class UserAuthState:
    """Estado de autorización de una cuenta, leído de la base en el camino
    caliente (`get_current_user()`, un lookup por PK en CADA request).

    `role` es `None` SI Y SÓLO SI la fila no existe en `users`. No hay default:
    un `UserRole.VIEWER` de relleno sería un rol REAL inventado por el lector
    para una cuenta que no existe, y el tipo tiene que ser incapaz de mentir.
    El caso es inalcanzable en la práctica (`is_active=False` produce 401 antes
    de que nadie mire el rol), pero `Optional[UserRole]` obliga a
    `get_current_user()` a manejarlo explícitamente en vez de propagar un rol
    fantasma.

    `frozen=True` porque nadie tiene por qué mutar esto en el camino caliente.
    """

    is_active: bool
    role: Optional[UserRole]


# --- account-settings (fix post-verify) — rate-limiting de login-verify ----


class TooManyTotpAttemptsError(Exception):
    """Se superó MAX_TOTP_LOGIN_ATTEMPTS de códigos fallidos para el mismo
    pre-auth (mismo `sub`) dentro de la ventana TTL — ver
    `Login2FAAttemptLimiter` abajo. El caller (endpoint) debe traducir esto a
    401 sin distinguirlo del resto de los rechazos de login-verify (mismo
    criterio de no filtrar información que ya aplica en el resto del flujo)."""


# Máximo de intentos fallidos de código TOTP/backup code tolerados por
# pre-auth (identificado por `sub`, el user_id del JWT `pending_2fa=true`)
# antes de bloquear el resto de los intentos para ESE login — el usuario
# debe reiniciar desde POST /auth/login (que emite un pre-auth nuevo y
# resetea el contador). 5 es el mismo orden de magnitud que otros
# proveedores (GitHub/Google bloquean o exigen backoff progresivo alrededor
# de 5-10 intentos de TOTP).
MAX_TOTP_LOGIN_ATTEMPTS = 5

# TTL del contador en Redis. Coincide con la ventana de vida del pre-auth
# token (PENDING_2FA_TOKEN_EXPIRE_MINUTES, 2 minutos) MÁS margen: aunque el
# JWT ya haya expirado y decode_token_payload() lo rechace primero, no hay
# necesidad de que el contador de intentos sobreviva más que eso — se limpia
# solo, sin requerir un job de limpieza aparte.
TOTP_LOGIN_ATTEMPT_TTL_SECONDS = PENDING_2FA_TOKEN_EXPIRE_MINUTES * 60 + 30

# Fuerza bruta sobre POST /auth/login (password). Se cuenta por email
# normalizado, exista o no la cuenta: así el 429 no sirve para enumerar.
# Costo aceptado: quien conozca un email puede bloquearlo 15 min.
MAX_PASSWORD_LOGIN_ATTEMPTS = 10
PASSWORD_LOGIN_ATTEMPT_TTL_SECONDS = 15 * 60


class Login2FAAttemptLimiter:
    """Rate-limiting de fuerza bruta sobre `POST /auth/2fa/login-verify`.

    DECISIÓN DE MECANISMO (ver design.md de account-settings, Decision 1 y
    Open Questions): Redis, no in-memory. El proyecto YA depende de Redis
    como infraestructura real de producción (`RedisPubSubBus`/`event_bus` en
    src/main.py, `redis==5.0.4` en requirements.txt, tests de integración
    contra un Redis real vía testcontainers) — introducir un contador
    in-memory habría sido estrictamente peor acá: este proceso puede correr
    con múltiples workers (uvicorn --workers N / múltiples réplicas detrás
    de un load balancer), y un contador en memoria de proceso NO se comparte
    entre workers, permitiendo a un atacante multiplicar su presupuesto de
    intentos por N con solo repartir requests entre workers. Redis synchroniza
    el contador entre cualquier cantidad de procesos/instancias sin ese hueco.

    Clave: `2fa_login_attempts:{sub}` — `sub` es el user_id del pre-auth
    token (no hay `jti` en el JWT emitido por create_access_token(),
    ver arriba). Esto es intencional y suficiente para el requisito pedido
    ("bloquear el resto de los intentos para ESE token/login"): un pre-auth
    token nuevo (emitido por un nuevo POST /auth/login) para el MISMO
    usuario resetea explícitamente el contador (ver reset() invocado desde
    el endpoint /auth/login) en vez de depender solo del TTL, así que dos
    logins secuenciales del mismo usuario no comparten presupuesto de
    intentos aunque compartan `sub`.
    """

    def __init__(
        self,
        redis_client: Any,
        key_prefix: str = "2fa_login_attempts",
        max_attempts: int = MAX_TOTP_LOGIN_ATTEMPTS,
        ttl_seconds: int = TOTP_LOGIN_ATTEMPT_TTL_SECONDS,
    ) -> None:
        # Any a propósito: redis.asyncio no expone un tipo estable para el
        # cliente y el proyecto lo inyecta ya construido desde el lifespan.
        # Los parámetros permiten reusar la clase para el login por password
        # (prefijo "password_login_attempts", clave = email normalizado).
        self._redis = redis_client
        self._key_prefix = key_prefix
        self._max_attempts = max_attempts
        self._ttl_seconds = ttl_seconds

    def _key(self, subject: UUID | str) -> str:
        return f"{self._key_prefix}:{subject}"

    async def check_not_locked(self, user_id: UUID | str) -> None:
        """Lanza TooManyTotpAttemptsError si el contador ya alcanzó el máximo.

        Se llama ANTES de verificar el código — así ni siquiera un código
        CORRECTO es aceptado una vez superado el límite, forzando reiniciar
        el login desde POST /auth/login (Requirement pedido por el usuario)."""
        raw = await self._redis.get(self._key(user_id))
        attempts = int(raw) if raw is not None else 0
        if attempts >= self._max_attempts:
            raise TooManyTotpAttemptsError()

    async def register_failure(self, user_id: UUID | str) -> int:
        """Incrementa el contador de intentos fallidos y (re)fija su TTL.

        `NX` no aplica acá a propósito: EXPIRE se refresca en cada fallo con
        `INCR` + `EXPIRE` (no `SET NX`) porque queremos que la ventana de
        bloqueo se cuente desde el ÚLTIMO intento fallido, no desde el
        primero — mismo criterio conservador que un lockout de contraseña
        tradicional."""
        key = self._key(user_id)
        attempts: int = await self._redis.incr(key)
        await self._redis.expire(key, self._ttl_seconds)
        return attempts

    async def reset(self, user_id: UUID | str) -> None:
        """Limpia el contador — invocado en: (a) login-verify exitoso, y
        (b) un nuevo POST /auth/login para el mismo usuario (nuevo pre-auth
        token = nuevo intento de login, presupuesto de intentos limpio)."""
        await self._redis.delete(self._key(user_id))


class AuthService:
    """Acceso a datos y operaciones de autenticación (usuarios + JWT)."""

    def __init__(
        self,
        dsn: str,
        secret_key: str,
        token_expire_minutes: int,
        pool: Optional[asyncpg.Pool] = None,
    ) -> None:
        """
        Args:
            dsn: DSN de Postgres/TimescaleDB
            secret_key: clave de firma de los JWT
            token_expire_minutes: vigencia del access token
            pool: pool YA creado y de ciclo de vida ajeno (areas-of-interest /
                AOI-1). Cuando se pasa, este servicio deja de ser dueño del
                pool: `connect()` y `close()` se vuelven no-ops y el que lo
                creó es responsable de cerrarlo. Cuando es None se conserva el
                comportamiento original — el servicio crea y cierra su propio
                pool — para no romper a los callers existentes ni a los tests
                que instancian AuthService directamente.
        """
        self._dsn = dsn
        self._secret_key = secret_key
        self._token_expire_minutes = token_expire_minutes
        self._pool: Optional[asyncpg.Pool] = pool
        # Distingue "pool propio" de "pool prestado". Sin esta bandera, un
        # close() cerraría un pool compartido que otros servicios siguen
        # usando: el bug clásico del recurso inyectado.
        self._owns_pool = pool is None

    async def connect(self) -> None:
        if self._pool is not None:
            return  # idempotente; también cubre el caso de pool inyectado
        self._pool = await asyncpg.create_pool(self._dsn, min_size=1, max_size=5)

    async def close(self) -> None:
        if not self._owns_pool:
            return  # el pool es prestado: lo cierra quien lo creó
        if self._pool is not None:
            await self._pool.close()
            self._pool = None

    def _require_pool(self) -> asyncpg.Pool:
        """El pool ya conectado, o un error explícito.

        `_pool` es Optional porque close() lo anula; sin este guard, usar el
        servicio desconectado explota con un AttributeError sobre None a
        varios frames de distancia del error real.
        """
        if self._pool is None:
            raise RuntimeError("AuthService sin pool: falta await connect()")
        return self._pool

    # -------------------------------------------------------------------
    # Hashing
    # -------------------------------------------------------------------

    def hash_password(self, password: str) -> str:
        # passlib no trae stubs: hash() es Any para mypy, pero devuelve str.
        hashed: str = _pwd_context.hash(password)
        return hashed

    def verify_password(self, password: str, password_hash: Optional[str]) -> bool:
        # Guard (ver openspec/changes/google-oauth/design.md, Interfaces /
        # Contracts -> AuthService.verify_password): un usuario que se
        # registró exclusivamente vía Google tiene password_hash=None (ver
        # migración 003). Pasarle None a passlib levanta una excepción no
        # controlada (TypeError) — se retorna False explícitamente antes.
        if password_hash is None:
            return False
        matches: bool = _pwd_context.verify(password, password_hash)
        return matches

    # -------------------------------------------------------------------
    # Persistencia (SQL parametrizado, nunca f-strings — ver Risk de
    # proposal.md sobre SQL injection sin ORM)
    # -------------------------------------------------------------------

    @staticmethod
    async def _determine_bootstrap_role(conn: asyncpg.Connection) -> UserRole:
        """Decide el rol de bootstrap según el estado de la tabla `users`.

        Extraído de `create_user()` (ver openspec/changes/google-oauth/design.md,
        Decision 3) para que `resolve_or_create_google_user()` reutilice la
        MISMA regla sin duplicar lógica en un branch paralelo:
          - tabla vacía (COUNT = 0)  -> role = superadmin
          - tabla no vacía (COUNT > 0) -> role = viewer

        El caller es responsable de invocar este método DENTRO de la misma
        `conn.transaction()` que hace el INSERT posterior — el COUNT y el
        INSERT deben ver el mismo snapshot transaccional para evitar el
        race condition de "doble bootstrap de superadmin" bajo concurrencia
        (ver docstring histórico de `create_user()`).
        """
        existing_count = await conn.fetchval("SELECT COUNT(*) FROM users")
        return UserRole.SUPERADMIN if existing_count == 0 else UserRole.VIEWER

    @staticmethod
    async def _consume_pending_invitation(
        conn: asyncpg.Connection,
        *,
        email: Optional[str] = None,
        token: Optional[str] = None,
    ) -> Optional[asyncpg.Record]:
        """Consume (marca accepted_at) UNA invitación pendiente y vigente.

        Dos modos, según el camino de registro (design.md Decision 5):
        - `token`: camino password. Sólo el portador del link puede consumir
          — el email del form NO alcanza porque no está verificado (un
          atacante que conozca un email invitado se registraría antes que
          el invitado real).
        - `email`: camino Google. El email YA viene verificado por Google
          (email_verified chequeado en el callback), así que el match por
          email es seguro y elimina el plumbing de pasar el token por el
          redirect de OAuth.

        DEBE invocarse dentro de la transacción del caller: el consumo y el
        INSERT del usuario son atómicos — si el INSERT falla, la invitación
        no queda quemada. Retorna la fila consumida (id, email, role) o None.
        """
        if token is not None:
            token_hash = hashlib.sha256(token.encode()).hexdigest()
            return await conn.fetchrow(
                f"""
                UPDATE invitations SET accepted_at = now()
                WHERE token_hash = $1 AND {PENDING_PREDICATE_SQL}
                RETURNING id, email, role
                """,
                token_hash,
            )
        return await conn.fetchrow(
            f"""
            UPDATE invitations SET accepted_at = now()
            WHERE lower(email) = lower($1) AND {PENDING_PREDICATE_SQL}
            RETURNING id, email, role
            """,
            email,
        )

    async def create_user(
        self,
        email: str,
        password: str,
        role: UserRole,
        invitation_token: Optional[str] = None,
    ) -> UserPublic:
        """Crea un usuario respetando la regla de bootstrap (design.md Decision 6).

        El `role` recibido se IGNORA deliberadamente — nunca se persiste el
        rol pedido por el caller de POST /auth/register (endpoint público,
        sin control de quién puede pedir un rol superior). El rol real se
        decide server-side vía `_determine_bootstrap_role()` según el estado
        de la tabla en el momento del registro.

        El COUNT (dentro de `_determine_bootstrap_role`) y el INSERT corren
        dentro de la MISMA transacción (conn.transaction()) para que sean
        atómicos: si dos registros concurrentes llegaran a la vez con la
        tabla vacía, la transacción serializa el acceso y solo uno puede
        observar COUNT = 0 (el otro ve la fila recién commiteada y cae en la
        rama `viewer`) — evita el race condition de "dos superadmin de
        bootstrap" bajo concurrencia.
        """
        password_hash = self.hash_password(password)
        try:
            async with self._require_pool().acquire() as conn:
                async with conn.transaction():
                    actual_role = await self._determine_bootstrap_role(conn)

                    # Cierre invitation-only (email-invitations, Decision 5):
                    # con la tabla NO vacía (no aplica bootstrap), registrarse
                    # exige consumir una invitación por TOKEN. El rol pasa a
                    # ser el de la invitación, no el viewer de bootstrap.
                    # Las tres causas de rechazo son excepciones DISTINTAS
                    # (tarea 3.2 / Decision 3): sin token -> 403, token que no
                    # matchea ninguna pendiente vigente -> 410, email del
                    # payload != email invitado -> 422.
                    invitation = None
                    if actual_role is not UserRole.SUPERADMIN:
                        if not invitation_token:
                            raise InvitationRequiredError(email)
                        invitation = await self._consume_pending_invitation(
                            conn, token=invitation_token
                        )
                        if invitation is None:
                            raise InvalidInvitationError(email)
                        # El mismatch se detecta DESPUÉS del UPDATE de consumo,
                        # pero la invitación NO queda quemada: la excepción
                        # aborta esta transacción y el UPDATE revierte con el
                        # rollback (escenario "Fallo posterior en la
                        # transacción no quema la invitación").
                        if invitation["email"].lower() != email.lower():
                            raise InvitationEmailMismatchError(email)
                        actual_role = UserRole(invitation["role"])

                    row = await conn.fetchrow(
                        """
                        INSERT INTO users (email, password_hash, role)
                        VALUES ($1, $2, $3)
                        RETURNING id, email, role
                        """,
                        email,
                        password_hash,
                        actual_role.value,
                    )

                    if invitation is not None:
                        await conn.execute(
                            "UPDATE invitations SET accepted_by = $1 WHERE id = $2",
                            row["id"],
                            invitation["id"],
                        )
        except asyncpg.UniqueViolationError as exc:
            raise EmailAlreadyRegisteredError(email) from exc

        return UserPublic(id=row["id"], email=row["email"], role=UserRole(row["role"]))

    async def get_user_by_email(self, email: str) -> Optional[UserInDB]:
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(
                "SELECT id, email, password_hash, role, google_id, name, "
                "avatar_url, totp_enabled, deactivated_at "
                "FROM users WHERE email = $1",
                email,
            )
        if row is None:
            return None
        return UserInDB(
            id=row["id"],
            email=row["email"],
            password_hash=row["password_hash"],
            role=UserRole(row["role"]),
            google_id=row["google_id"],
            name=row["name"],
            avatar_url=row["avatar_url"],
            # totp_enabled (migración 005, account-settings, tarea 3.3):
            # POST /auth/login lo consulta para decidir si el login requiere
            # segundo factor (design.md Decision 1).
            totp_enabled=row["totp_enabled"],
            # deactivated_at (migración 012, user-management): POST /auth/login
            # lo lee para rechazar con 403 a una cuenta desactivada, DESPUÉS de
            # verificar la password (rechazo no-enumerante, design.md Decision 3).
            deactivated_at=row["deactivated_at"],
        )

    async def get_user_by_id(self, user_id: UUID) -> Optional[UserInDB]:
        """[account-settings, tarea 3.4] Usado por POST /auth/2fa/login-verify
        para resolver el usuario a partir del `sub` del pre-auth token (que
        solo tiene el `user_id`, no email) y así poder emitir el JWT de
        sesión completa (`create_access_token()` requiere email/role/name/
        avatar_url, no solo el id). Mismo shape/columnas que
        get_user_by_email(), buscando por `id` en vez de `email`.
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(
                "SELECT id, email, password_hash, role, google_id, name, "
                "avatar_url, totp_enabled, deactivated_at "
                "FROM users WHERE id = $1",
                user_id,
            )
        if row is None:
            return None
        return UserInDB(
            id=row["id"],
            email=row["email"],
            password_hash=row["password_hash"],
            role=UserRole(row["role"]),
            google_id=row["google_id"],
            name=row["name"],
            avatar_url=row["avatar_url"],
            totp_enabled=row["totp_enabled"],
            deactivated_at=row["deactivated_at"],
        )

    async def resolve_or_create_google_user(
        self,
        google_id: str,
        email: str,
        name: Optional[str] = None,
        avatar_url: Optional[str] = None,
    ) -> UserPublic:
        """Resuelve un usuario a partir de un login de Google, dentro de UNA
        transacción atómica (mismo patrón que create_user(), líneas 82-120):
          1. UPDATE (name/avatar_url) WHERE google_id -> si matchea una fila,
             YA está vinculado: refresca perfil y retorna.
          2. Si no existe por google_id, SELECT por email:
             a. Si existe una fila con password_hash IS NOT NULL y google_id
                IS NULL -> auto-link: UPDATE users SET google_id = $1
                WHERE email = $2, retornar esa fila (Risk #1 del proposal,
                RESUELTO: opción auto-link por email, ya con email_verified
                validado por el caller ANTES de invocar este método — ver
                endpoint /auth/google/callback).
             b. Si no existe ninguna fila con ese email -> crear usuario nuevo,
                reutilizando la MISMA regla de bootstrap que create_user():
                COUNT(*) FROM users dentro de la misma transacción decide
                superadmin (tabla vacía) o viewer (no vacía). password_hash
                se inserta NULL.
          Todo el bloque corre en un único conn.transaction() — el COUNT, el
          SELECT por google_id, el SELECT por email y el INSERT/UPDATE final
          ven el mismo snapshot transaccional, evitando el mismo race
          condition de "doble bootstrap de superadmin" que ya documenta
          create_user().

        Precondición: el caller (endpoint) YA validó email_verified=true del
        ID token de Google antes de invocar este método (design.md Decision 4).

        (user-management, Decision 5) Si el usuario resuelto — por `google_id`
        o por email — tiene `deactivated_at IS NOT NULL`, se levanta
        `AccountDeactivatedError` ANTES de cualquier UPDATE. El guard vive
        ADENTRO de este método y no en el endpoint precisamente porque este
        método ESCRIBE (refresco de name/avatar_url y auto-link de google_id):
        chequear afuera significaría que el intento de login de una cuenta
        desactivada igual le modifica filas. Contraste con
        `InvitationRequiredError`: aquella se levanta cuando NO hay usuario,
        ésta cuando SÍ hay usuario pero está desactivado.

        `name`/`avatar_url` (extensión migración 004): claims OpenID Connect
        `name`/`picture` del ID token de Google, extraídos por el caller
        (src/main.py google_callback()). Se persisten y REFRESCAN en las 3
        ramas — incluida la de "ya vinculado" (rama 1) — porque Google es la
        fuente de verdad de estos datos de perfil en CADA login, no solo en
        la vinculación inicial: si el usuario cambia su foto/nombre en
        Google, o si (caso real detectado en verificación manual) la fila ya
        existía con estos campos en NULL por haberse vinculado antes de que
        esta migración existiera, el próximo login por Google los sincroniza
        sin requerir intervención manual en la base.
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                # (user-management, tarea 1.9) La rama "ya vinculado" pasó de
                # ser un `UPDATE ... RETURNING` a un `SELECT` + `UPDATE`
                # separados. Motivo: el guard de cuenta desactivada DEBE correr
                # entre la RESOLUCIÓN del usuario y cualquier ESCRITURA sobre
                # su fila — con el UPDATE-RETURNING original, el refresco de
                # name/avatar_url ya había ocurrido para cuando podíamos mirar
                # `deactivated_at`, y el requirement es explícito: "la fila de
                # `users` no se modifica". Sigue siendo una sola transacción,
                # así que el snapshot es el mismo y no se abre ningún race.
                linked = await conn.fetchrow(
                    "SELECT id, email, role, deactivated_at FROM users WHERE google_id = $1",
                    google_id,
                )
                if linked is not None:
                    if linked["deactivated_at"] is not None:
                        raise AccountDeactivatedError(email)
                    row = await conn.fetchrow(
                        """
                        UPDATE users SET name = $1, avatar_url = $2
                        WHERE google_id = $3
                        RETURNING id, email, role
                        """,
                        name,
                        avatar_url,
                        google_id,
                    )
                    return UserPublic(
                        id=row["id"],
                        email=row["email"],
                        role=UserRole(row["role"]),
                        google_id=google_id,
                        name=name,
                        avatar_url=avatar_url,
                    )

                existing = await conn.fetchrow(
                    "SELECT id, email, role, password_hash, google_id, deactivated_at "
                    "FROM users WHERE email = $1",
                    email,
                )
                # Guard del auto-link: una cuenta desactivada creada por
                # password NO se vincula con Google. Sin este chequeo, el
                # intento de login de un desactivado le escribiría `google_id`
                # (escenario "Auto-link no se aplica a cuentas desactivadas").
                if existing is not None and existing["deactivated_at"] is not None:
                    raise AccountDeactivatedError(email)
                if (
                    existing is not None
                    and existing["password_hash"] is not None
                    and existing["google_id"] is None
                ):
                    row = await conn.fetchrow(
                        """
                        UPDATE users SET google_id = $1, name = $2, avatar_url = $3
                        WHERE email = $4
                        RETURNING id, email, role
                        """,
                        google_id,
                        name,
                        avatar_url,
                        email,
                    )
                    return UserPublic(
                        id=row["id"],
                        email=row["email"],
                        role=UserRole(row["role"]),
                        google_id=google_id,
                        name=name,
                        avatar_url=avatar_url,
                    )

                actual_role = await self._determine_bootstrap_role(conn)

                # Cierre invitation-only (email-invitations, Decision 5):
                # SOLO esta rama de usuario nuevo se gatea — "ya vinculado" y
                # "auto-link" quedan intactas arriba. El match es por email
                # porque el caller ya validó email_verified del ID token de
                # Google. Sin invitación y sin bootstrap: no se crea nada
                # (era el agujero por el que entraba cualquier cuenta Google).
                invitation = None
                if actual_role is not UserRole.SUPERADMIN:
                    invitation = await self._consume_pending_invitation(conn, email=email)
                    if invitation is None:
                        raise InvitationRequiredError(email)
                    actual_role = UserRole(invitation["role"])

                row = await conn.fetchrow(
                    """
                    INSERT INTO users (email, password_hash, role, google_id, name, avatar_url)
                    VALUES ($1, NULL, $2, $3, $4, $5)
                    RETURNING id, email, role
                    """,
                    email,
                    actual_role.value,
                    google_id,
                    name,
                    avatar_url,
                )

                if invitation is not None:
                    await conn.execute(
                        "UPDATE invitations SET accepted_by = $1 WHERE id = $2",
                        row["id"],
                        invitation["id"],
                    )
                return UserPublic(
                    id=row["id"],
                    email=row["email"],
                    role=UserRole(row["role"]),
                    google_id=google_id,
                    name=name,
                    avatar_url=avatar_url,
                )

    # -------------------------------------------------------------------
    # email-invitations — onboarding (design.md Decision 6)
    # -------------------------------------------------------------------

    async def get_onboarding_status(self, user_id: UUID) -> Optional[datetime]:
        """Timestamp de onboarding completado, leído de la BASE en cada
        request (no del JWT — un dato mutable no va en un token inmutable,
        Decision 6). None = onboarding pendiente: el frontend monta el
        wizard. Lookup por PK, costo despreciable."""
        async with self._require_pool().acquire() as conn:
            # asyncpg no trae stubs: fetchval() es Any y mypy no puede
            # estrechar el retorno solo. La columna es timestamptz NULL.
            completed_at: Optional[datetime] = await conn.fetchval(
                "SELECT onboarding_completed_at FROM users WHERE id = $1", user_id
            )
            return completed_at

    async def complete_onboarding(self, user_id: UUID) -> None:
        """Marca el onboarding como completado. Idempotente por el predicado
        del UPDATE: la segunda llamada no matchea ninguna fila y el timestamp
        de la PRIMERA no se pisa (escenario "Completar onboarding persiste y
        es idempotente")."""
        async with self._require_pool().acquire() as conn:
            await conn.execute(
                "UPDATE users SET onboarding_completed_at = now() "
                "WHERE id = $1 AND onboarding_completed_at IS NULL",
                user_id,
            )

    # -------------------------------------------------------------------
    # JWT
    # -------------------------------------------------------------------

    def create_access_token(self, user: UserInDB | UserPublic, pending_2fa: bool = False) -> str:
        """Emite el JWT de sesión.

        `pending_2fa=False` (default): comportamiento IDÉNTICO al pre-existente
        — ningún claim nuevo, misma expiración estándar
        (`self._token_expire_minutes`). No debe alterar el shape del token
        para logins sin 2FA (design.md Decision 1).

        `pending_2fa=True`: emite un JWT de "pre-auth" (login de 2 pasos con
        2FA) con claims adicionales `{"pending_2fa": true, "typ": "pre_auth"}`
        y expiración corta propia (`PENDING_2FA_TOKEN_EXPIRE_MINUTES`, 2
        minutos) — NO la expiración estándar de la sesión completa. Este
        token viaja en la cookie separada `pending_2fa_session` (Phase 3),
        nunca en la cookie `session`; `get_current_user()` (deps.py, Phase 3)
        lo rechaza explícitamente con 401 si igualmente llegara ahí.
        """
        now = datetime.now(timezone.utc)
        if pending_2fa:
            expire = now + timedelta(minutes=PENDING_2FA_TOKEN_EXPIRE_MINUTES)
            claims = {
                "sub": str(user.id),
                "pending_2fa": True,
                "typ": "pre_auth",
                "iat": now,
                "exp": expire,
            }
            # jose no trae stubs: encode() es Any para mypy, devuelve str.
            pre_auth_token: str = jwt.encode(claims, self._secret_key, algorithm=JWT_ALGORITHM)
            return pre_auth_token

        expire = now + timedelta(minutes=self._token_expire_minutes)
        claims = {
            "sub": str(user.id),
            "email": user.email,
            "role": user.role.value,
            # name/avatar_url (migración 004): claims opcionales, ausentes
            # (None) en usuarios de password. Se incluyen en el JWT para que
            # get_current_user()/CurrentUser no dependan de un round-trip
            # extra a Postgres solo para pintar el avatar/nombre en el
            # dropdown del frontend.
            "name": user.name,
            "avatar_url": user.avatar_url,
            "iat": now,
            "exp": expire,
        }
        session_token: str = jwt.encode(claims, self._secret_key, algorithm=JWT_ALGORITHM)
        return session_token

    def decode_token_payload(self, token: str) -> dict:
        """Decodifica un JWT (sesión completa O pre-auth) y devuelve el
        payload crudo, sin intentar construir un `CurrentUser`.

        Tarea 2.10 (design.md Decision 1): un token `pending_2fa=true` NO
        tiene `email`/`role` (ver `create_access_token(pending_2fa=True)`) —
        `CurrentUser` los exige no-opcionales, así que este método existe
        para que el caller (ej. `POST /auth/2fa/login-verify`, Phase 3) pueda
        leer `sub`/`pending_2fa`/`typ` de un pre-auth token sin forzar ese
        shape. El rechazo de un token `pending_2fa=true` como sesión completa
        vive en `get_current_user()` (src/api/deps.py, Phase 3), no acá.
        """
        try:
            payload: dict = jwt.decode(token, self._secret_key, algorithms=[JWT_ALGORITHM])
            return payload
        except ExpiredSignatureError as exc:
            raise TokenExpiredError() from exc
        except JWTError as exc:
            raise InvalidTokenError() from exc

    def decode_access_token(self, token: str) -> CurrentUser:
        """Decodifica un JWT de SESIÓN COMPLETA a `CurrentUser`.

        Sin cambios de contrato respecto al comportamiento pre-existente
        (design.md Decision 1 / tarea 2.10: "no debe alterar el shape del
        token para logins sin 2FA"). Para leer el payload de un token de
        pre-auth (`pending_2fa=true`, sin `email`/`role`) usar
        `decode_token_payload()` en su lugar — este método seguiría fallando
        con `InvalidTokenError` si se le pasa un pre-auth token, porque a
        ese token le faltan los claims `email`/`role` que `CurrentUser`
        exige; ese es el comportamiento correcto y deseado (un pre-auth
        token nunca debe resolver una identidad completa).
        """
        payload = self.decode_token_payload(token)

        try:
            return CurrentUser(
                id=UUID(payload["sub"]),
                email=payload["email"],
                role=UserRole(payload["role"]),
                # .get(...): tokens emitidos ANTES de esta extensión (o
                # firmados por otro path) no tienen estos claims — se tratan
                # como None, no como error de token inválido.
                name=payload.get("name"),
                avatar_url=payload.get("avatar_url"),
            )
        except (KeyError, ValueError) as exc:
            raise InvalidTokenError() from exc

    # -------------------------------------------------------------------
    # account-settings (migración 005) — Perfil extendido
    # -------------------------------------------------------------------

    async def get_profile(self, user_id: UUID) -> UserProfile:
        """[Requirement: Consulta del perfil extendido propio]

        Devuelve el perfil extendido (`full_name`/`address`/`phone`) del
        usuario. Si nunca completó ningún campo, los tres son `None` — no es
        un error, es el estado inicial esperado de todo usuario nuevo.

        `totp_enabled` (fix puntual post-Phase 4): se agrega al SELECT solo
        para poblar el booleano de `UserProfile.totp_enabled` — jamás se lee
        ni se expone `totp_secret` acá. Esto reemplaza el uso lateral que
        hacía el frontend de GET /account/export solo para leer ese flag.

        `locale` (i18n-dashboard, migración 011): None = "sin preferencia
        guardada" — estado inicial de toda cuenta preexistente. Se expone
        SOLO acá, nunca en /auth/me ni en el JWT.
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(
                "SELECT full_name, address, phone, totp_enabled, locale "
                "FROM users WHERE id = $1",
                user_id,
            )
        if row is None:
            return UserProfile()
        return UserProfile(
            full_name=row["full_name"],
            address=row["address"],
            phone=row["phone"],
            totp_enabled=row["totp_enabled"],
            locale=row["locale"],
        )

    async def update_profile(self, user_id: UUID, update: UserProfileUpdate) -> UserProfile:
        """[Requirement: Edición del perfil extendido propio]

        UPDATE parcial: solo los campos presentes en `update`
        (`model_dump(exclude_unset=True)`) se escriben; el resto queda
        intacto. `updated_at` se refresca en cada escritura.

        Este método NO acepta ni puede tocar `role`, `email`, ni
        `password_hash` bajo ninguna circunstancia — la firma del método
        recibe `UserProfileUpdate` (no un dict arbitrario), y ese tipo no
        declara esos campos (ver src/models/user.py); no hay forma de que un
        caller cuele esos valores a través de este método, la garantía es de
        diseño de tipos, no de un chequeo en runtime.
        """
        fields = update.model_dump(exclude_unset=True)
        if not fields:
            # Body vacío / sin campos enviados: no-op observable, sin error
            # (Scenario: Perfil se puede dejar completamente vacío sin error).
            return await self.get_profile(user_id)

        set_clauses = []
        values: list = []
        for i, (column, value) in enumerate(fields.items(), start=1):
            set_clauses.append(f"{column} = ${i}")
            values.append(value)
        set_clauses.append("updated_at = now()")
        values.append(user_id)

        # RETURNING incluye `locale` (i18n-dashboard): el response del PATCH
        # debe reflejar la preferencia recién escrita, no un None fantasma.
        query = (
            f"UPDATE users SET {', '.join(set_clauses)} "
            f"WHERE id = ${len(values)} "
            "RETURNING full_name, address, phone, totp_enabled, locale"
        )
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(query, *values)

        if row is None:
            return UserProfile()
        return UserProfile(
            full_name=row["full_name"],
            address=row["address"],
            phone=row["phone"],
            totp_enabled=row["totp_enabled"],
            locale=row["locale"],
        )

    # -------------------------------------------------------------------
    # account-settings (migración 005) — 2FA TOTP + backup codes
    # -------------------------------------------------------------------

    async def enable_totp(self, user_id: UUID) -> tuple[str, list[str]]:
        """[Requirement: Activación de 2FA TOTP restringida a usuarios con
        password propio] — design.md Decision 3.

        Genera un `totp_secret` nuevo + `BACKUP_CODES_COUNT` backup codes
        nuevos, dentro de una única transacción:
          1. `SELECT password_hash, totp_enabled ... FOR UPDATE` — rechaza
             si `password_hash IS NULL` (Google-only) o si ya está habilitado.
          2. `UPDATE users SET totp_secret = ...` (`totp_enabled` permanece
             `false` hasta `verify_totp_setup()`).
          3. `DELETE FROM user_backup_codes` (invalida restos de un setup
             anterior no completado).
          4. Genera e inserta los backup codes nuevos, hasheados con
             `_pwd_context` (bcrypt) — nunca en claro en la base.

        Retorna `(otpauth_uri, backup_codes_en_claro)`. Los backup codes en
        claro se retornan UNA vez — el caller (endpoint, Phase 3) los expone
        en el response body y nunca más (Decisión Cerrada #2 del proposal).
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow(
                    "SELECT password_hash, totp_enabled, email FROM users "
                    "WHERE id = $1 FOR UPDATE",
                    user_id,
                )
                if row is None or row["password_hash"] is None:
                    raise TotpNotAvailableForGoogleOnlyUserError()
                if row["totp_enabled"]:
                    raise TotpAlreadyEnabledError()

                secret = pyotp.random_base32()
                await conn.execute(
                    "UPDATE users SET totp_secret = $1 WHERE id = $2", secret, user_id
                )
                await conn.execute("DELETE FROM user_backup_codes WHERE user_id = $1", user_id)

                backup_codes = [self._generate_backup_code() for _ in range(BACKUP_CODES_COUNT)]
                for code in backup_codes:
                    code_hash = _pwd_context.hash(code)
                    await conn.execute(
                        "INSERT INTO user_backup_codes (user_id, code_hash) " "VALUES ($1, $2)",
                        user_id,
                        code_hash,
                    )

                otpauth_uri = pyotp.totp.TOTP(secret).provisioning_uri(
                    name=row["email"], issuer_name="GeoSpectrum"
                )
                return otpauth_uri, backup_codes

    @staticmethod
    def _generate_backup_code() -> str:
        """Un backup code: 8 hex chars (32 bits de entropía) formateados
        "XXXX-XXXX" (design.md Decision 6) — legible para transcripción
        manual, sin ambigüedad `l`/`1`/`O`/`0` propia de base64/base62."""
        raw = secrets.token_hex(4).upper()
        return f"{raw[:4]}-{raw[4:]}"

    async def verify_totp_setup(self, user_id: UUID, code: str) -> None:
        """[Requirement: Verificación del código TOTP en el setup]

        Verifica `code` contra el `totp_secret` ya guardado por
        `enable_totp()`. Válido -> marca `totp_enabled = true`. Inválido ->
        `InvalidTotpCodeError`, sin modificar `totp_enabled`.
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow("SELECT totp_secret FROM users WHERE id = $1", user_id)
        if row is None or row["totp_secret"] is None:
            raise InvalidTotpCodeError()

        if not pyotp.TOTP(row["totp_secret"]).verify(code):
            raise InvalidTotpCodeError()

        async with self._require_pool().acquire() as conn:
            await conn.execute("UPDATE users SET totp_enabled = true WHERE id = $1", user_id)

    async def disable_totp(self, user_id: UUID) -> None:
        """[Requirement: Deshabilitación de 2FA]

        Requiere sesión COMPLETA — garantizado por el endpoint vía
        `Depends(get_current_user)`, que ya rechaza tokens `pending_2fa=true`
        (Phase 3), no por este método.

        Idempotente: si `totp_enabled` ya era `false`, no falla (no-op
        observable) — el `UPDATE`/`DELETE` corren igual mismo si no había
        nada que cambiar, sin necesidad de un chequeo previo.
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "UPDATE users SET totp_secret = NULL, totp_enabled = false " "WHERE id = $1",
                    user_id,
                )
                await conn.execute("DELETE FROM user_backup_codes WHERE user_id = $1", user_id)

    async def consume_backup_code(self, user_id: UUID, code: str) -> bool:
        """[Requirement: Uso de backup codes como alternativa al código TOTP]
        — design.md Decision 3.

        Dentro de una transacción (evita doble-uso concurrente del mismo
        code): busca entre los backup codes no usados del usuario (`FOR
        UPDATE`, volumen máx. `BACKUP_CODES_COUNT` filas) el que matchea por
        `_pwd_context.verify()` (bcrypt no es indexable/determinístico, no
        se puede buscar por igualdad de hash). Si matchea, lo marca usado
        (`used_at = now()`) y retorna `True`; si ninguno matchea, retorna
        `False` SIN lanzar excepción — el caller decide el 401 genérico, sin
        distinguir "código inválido" de "ya usado" (mismo criterio de no
        filtrar información que ya aplica a errores de login por password).
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                rows = await conn.fetch(
                    "SELECT id, code_hash FROM user_backup_codes "
                    "WHERE user_id = $1 AND used_at IS NULL FOR UPDATE",
                    user_id,
                )
                for row in rows:
                    if _pwd_context.verify(code, row["code_hash"]):
                        await conn.execute(
                            "UPDATE user_backup_codes SET used_at = now() " "WHERE id = $1",
                            row["id"],
                        )
                        return True
                return False

    async def verify_totp_or_backup_code(self, user_id: UUID, code: str) -> bool:
        """[Requirement: Uso de backup codes como alternativa al código TOTP]

        Usado en el paso de LOGIN (`POST /auth/2fa/login-verify`, Phase 3),
        no en el setup. Intenta primero como código TOTP vigente
        (`valid_window=1`, tolera desfasaje de reloj de ±1 step); si no
        matchea, intenta como backup code (`consume_backup_code`). Retorna
        `True`/`False` combinado, sin distinguir en ningún mensaje de error
        cuál de los dos métodos falló.
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow("SELECT totp_secret FROM users WHERE id = $1", user_id)
        if row is not None and row["totp_secret"] is not None:
            if pyotp.TOTP(row["totp_secret"]).verify(code, valid_window=1):
                return True

        return await self.consume_backup_code(user_id, code)

    # -------------------------------------------------------------------
    # account-settings (migración 005) — Exportación y borrado de cuenta
    # -------------------------------------------------------------------

    async def export_user_data(self, user_id: UUID) -> AccountExport:
        """[Requirement: Exportación de los propios datos de cuenta] —
        design.md Decision 5.

        El `SELECT` de este método NUNCA incluye `password_hash`,
        `totp_secret` ni `code_hash` — el shape de `AccountExport` los
        excluye por construcción (no se leen de la base para este método en
        absoluto, no es solo "se leen pero no se exponen").
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT id, email, role, google_id, name, avatar_url,
                       created_at, updated_at, full_name, address, phone,
                       password_hash IS NOT NULL AS has_password,
                       totp_enabled, google_id IS NOT NULL AS linked_google_account
                FROM users WHERE id = $1
                """,
                user_id,
            )

        return AccountExport(
            account={
                "id": str(row["id"]),
                "email": row["email"],
                "role": row["role"],
                "google_id": row["google_id"],
                "name": row["name"],
                "avatar_url": row["avatar_url"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
            },
            profile=UserProfile(
                full_name=row["full_name"],
                address=row["address"],
                phone=row["phone"],
                # totp_enabled (fix puntual, ver get_profile()/update_profile()
                # arriba, que ya propagan este mismo valor): antes quedaba en
                # el default False de UserProfile aunque el usuario tuviera
                # 2FA activo (inconsistencia con security["totp_enabled"] más
                # abajo, que sí usa row["totp_enabled"]). Mismo dato, mismo
                # row, se propaga a ambos lugares del export.
                totp_enabled=row["totp_enabled"],
            ),
            security={
                "has_password": row["has_password"],
                "totp_enabled": row["totp_enabled"],
                "linked_google_account": row["linked_google_account"],
            },
            exported_at=datetime.now(timezone.utc),
        )

    async def delete_account(self, user_id: UUID) -> None:
        """[Requirement: Eliminación de la propia cuenta] — design.md
        Decision 4, versión CORREGIDA respecto de AMBOS pseudo-códigos
        documentados ahí (el original sin `FOR UPDATE` en el COUNT, Y el
        "fix" propuesto en la sección "Riesgo residual y mitigación").

        Dos problemas encontrados y corregidos durante esta implementación
        (confirmados contra el Postgres real del proyecto, no solo por
        inspección):

        1. `SELECT COUNT(*) ... FOR UPDATE` es SQL inválido en Postgres:
           "FOR UPDATE is not allowed with aggregate functions". Se
           reemplaza por `SELECT id FROM users WHERE role='superadmin'
           FOR UPDATE` (sin agregado) y se cuenta con `len(rows)` en Python.

        2. El "fix" de design.md (lockear primero la fila propia con
           `SELECT role FROM users WHERE id=$1 FOR UPDATE`, y DESPUÉS
           lockear todas las filas de superadmin con una query separada)
           produce un DEADLOCK real bajo concurrencia: si dos superadmins
           distintos ejecutan `delete_account()` al mismo tiempo, cada
           transacción ya tiene el lock de SU PROPIA fila (paso 1) cuando
           ambas intentan lockear el conjunto completo de superadmins (paso
           2, que incluye la fila del otro) — cada una espera un lock que
           la otra ya tiene: deadlock clásico de lock ordering cruzado.
           Confirmado experimentalmente (psql con dos sesiones concurrentes)
           y por el test de la tarea 2.39
           (`test_delete_account_concurrent_last_two_superadmins_exactly_one_succeeds`),
           que con la implementación ingenua deja el sistema en 0
           superadmins (el bug que Decision 4 buscaba evitar).

        Fix: un ÚNICO `SELECT ... FOR UPDATE` que cubre exactamente las
        filas necesarias, con un orden determinístico (`ORDER BY id`) para
        que TODAS las transacciones concurrentes adquieran los locks en el
        mismo orden — condición estándar para evitar deadlock circular.
        Si el usuario es superadmin, ese único SELECT ya lockea su propia
        fila (está incluida en el resultado), no hace falta un lock previo
        separado.

        Dentro de una única transacción:
          1. `SELECT role FROM users WHERE id = $1` (sin lock) — si no
             existe (`row is None`), no-op idempotente.
          2. Si el rol NO es `superadmin`: `DELETE` directo, sin más chequeo.
          3. Si el rol ES `superadmin`: `SELECT id FROM users WHERE
             role='superadmin' ORDER BY id FOR UPDATE` — lockea TODAS las
             filas de superadmin en orden determinístico. Si `len(rows) ==
             1` (solo la propia), `LastSuperadminError` sin DELETE. Si no,
             `DELETE FROM users WHERE id = $1` — `ON DELETE CASCADE` en
             `user_backup_codes` limpia esas filas automáticamente.
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow("SELECT role FROM users WHERE id = $1", user_id)
                if row is None:
                    return  # ya no existe -- no-op, idempotente

                if row["role"] == UserRole.SUPERADMIN.value:
                    superadmin_rows = await conn.fetch(
                        "SELECT id FROM users WHERE role = $1 ORDER BY id FOR UPDATE",
                        UserRole.SUPERADMIN.value,
                    )
                    if len(superadmin_rows) == 1:
                        raise LastSuperadminError()

                await conn.execute("DELETE FROM users WHERE id = $1", user_id)

    # -------------------------------------------------------------------
    # user-management (migración 012) — desactivación/reactivación de cuentas
    # -------------------------------------------------------------------

    async def get_user_auth_state(self, user_id: UUID) -> UserAuthState:
        """Estado de la cuenta MÁS su rol vigente, en UNA sola query.

        [role-management, design.md Decision 1] Lo consulta
        `get_current_user()` (src/api/deps.py) en CADA request autenticado.
        Reemplaza a `is_user_active()` en ese camino: es la MISMA query de
        antes con una columna más (`role`), no una query nueva — el costo por
        request no cambia, sigue siendo un lookup por PK.

        Deliberadamente NO se usa `get_user_by_id()`: ese es un SELECT gordo
        que arrastraría `password_hash` y `totp_secret` a memoria en cada
        request autenticado para leer un enum. Es lo contrario de lo que hace
        `list_users()`, que deriva `has_google`/`has_password` en la query
        justamente para que los secretos ni salgan de la base.

        Fila inexistente ⇒ `UserAuthState(is_active=False, role=None)`. Ver el
        docstring de `UserAuthState` sobre por qué el rol es `Optional` y no
        tiene default.
        """
        async with self._require_pool().acquire() as conn:
            row = await conn.fetchrow(
                "SELECT role, deactivated_at FROM users WHERE id = $1",
                user_id,
            )
        if row is None:
            return UserAuthState(is_active=False, role=None)
        return UserAuthState(
            is_active=row["deactivated_at"] is None,
            role=UserRole(row["role"]),
        )

    async def is_user_active(self, user_id: UUID) -> bool:
        """¿La cuenta existe Y no está desactivada?

        Devuelve False tanto para una cuenta desactivada como para una fila
        inexistente: los dos casos producen el mismo 401 genérico, y el segundo
        cierra de regalo un agujero preexistente (el JWT de una cuenta borrada
        con `DELETE /account` seguía siendo válido hasta 24 h).

        [role-management] Reimplementado sobre `get_user_auth_state()`, con la
        FIRMA INTACTA a propósito (decisión 7 del usuario): el método nuevo es
        ADITIVO. Hay al menos tres fakes en la suite que DEFINEN este método
        (`tests/unit/test_deps.py`, `tests/integration/test_auth_api.py`,
        `tests/integration/test_invitations_api.py`); cambiarle la firma los
        rompería a todos a la vez sin ganar nada.
        """
        return (await self.get_user_auth_state(user_id)).is_active

    async def list_users(self) -> list[UserListItem]:
        """[Requirement: Listado de usuarios para administración]

        Devuelve TODOS los usuarios (activos y desactivados, incluido el
        propio actor y los superadmins) ordenados por fecha de alta
        descendente. Sin paginación: la beta tiene decenas de filas, no miles
        (declarado out of scope en el proposal).

        `has_google`/`has_password` se derivan EN LA QUERY: ni `google_id` ni
        `password_hash` salen de la base para este método — la garantía de que
        no se filtra un secreto es doble (el SELECT no los lee, y
        `UserListItem` no puede expresarlos).
        """
        async with self._require_pool().acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT id, email, role, name, avatar_url, created_at, deactivated_at,
                       google_id IS NOT NULL AS has_google,
                       password_hash IS NOT NULL AS has_password
                FROM users
                ORDER BY created_at DESC
                """
            )
        return [
            UserListItem(
                id=row["id"],
                email=row["email"],
                role=UserRole(row["role"]),
                name=row["name"],
                avatar_url=row["avatar_url"],
                has_google=row["has_google"],
                has_password=row["has_password"],
                created_at=row["created_at"],
                deactivated_at=row["deactivated_at"],
            )
            for row in rows
        ]

    @staticmethod
    async def _load_manageable_target(
        conn: asyncpg.Connection, actor: CurrentUser, target_id: UUID
    ) -> asyncpg.Record:
        """Los guards COMPARTIDOS por deactivate_user()/reactivate_user().

        Corre DENTRO de la transacción del caller y devuelve la fila objetivo
        ya lockeada con `FOR UPDATE`, para que el chequeo de estado y el
        UPDATE posterior sean atómicos (dos desactivaciones concurrentes se
        serializan: la segunda ve el timestamp que escribió la primera y sale
        por `UserAlreadyDeactivatedError`, en vez de pisarlo).

        Orden de los guards (design.md Decision 6, NO reordenar):

        1. self → `CannotManageSelfError`. Va PRIMERO, antes del 404,
           porque un actor autenticado siempre existe: si el id coincide con
           el suyo, la causa real es "te estás gestionando a vos mismo", no
           "no existe".
        2. inexistente → `UserNotFoundError`.
        3. jerarquía → `CannotManageHigherOrEqualRoleError` (nivel del target
           >= nivel del actor).

        El guard de estado (ya desactivado / ya activo) lo aplica cada caller,
        porque es lo único que difiere entre ambas operaciones.
        """
        if target_id == actor.id:
            raise CannotManageSelfError(str(target_id))

        row = await conn.fetchrow(
            "SELECT id, role, deactivated_at FROM users WHERE id = $1 FOR UPDATE",
            target_id,
        )
        if row is None:
            raise UserNotFoundError(str(target_id))

        if role_level(UserRole(row["role"])) >= role_level(actor.role):
            raise CannotManageHigherOrEqualRoleError(str(target_id))

        return row

    async def deactivate_user(self, actor: CurrentUser, target_id: UUID) -> None:
        """[Requirement: Desactivación de cuenta (soft-delete)]

        Setea `deactivated_at = now()` sin tocar ninguna otra columna: email,
        rol, password_hash y google_id quedan intactos — es un soft-delete,
        no un borrado.

        Guards en orden: self (409) → inexistente (404) → jerarquía (403) →
        ya desactivada (409). Ver `_load_manageable_target()`.
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                row = await self._load_manageable_target(conn, actor, target_id)
                if row["deactivated_at"] is not None:
                    # Rechazo explícito, no un no-op: además de ser honesto con
                    # el caller, preserva el timestamp ORIGINAL de la primera
                    # desactivación (no se pisa con un now() nuevo).
                    raise UserAlreadyDeactivatedError(str(target_id))

                await conn.execute(
                    "UPDATE users SET deactivated_at = now() WHERE id = $1",
                    target_id,
                )

    async def reactivate_user(self, actor: CurrentUser, target_id: UUID) -> None:
        """[Requirement: Reactivación de cuenta]

        Vuelve `deactivated_at` a NULL, restaurando el acceso completo por
        ambos caminos de login. 409 si la cuenta ya estaba activa (simetría
        con el 409 de desactivar dos veces).

        Aplica los mismos guards que `deactivate_user()`, incluido el de self
        (`CannotManageSelfError`, cuyo docstring explica por qué se valida acá
        aunque sea inalcanzable en la práctica).
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                row = await self._load_manageable_target(conn, actor, target_id)
                if row["deactivated_at"] is None:
                    raise UserNotDeactivatedError(str(target_id))

                await conn.execute(
                    "UPDATE users SET deactivated_at = NULL WHERE id = $1",
                    target_id,
                )

    async def change_user_role(
        self, actor: CurrentUser, target_id: UUID, new_role: UserRole
    ) -> None:
        """[role-management] Cambia `users.role` del objetivo — 204 en el
        endpoint, `None` acá.

        Misma forma que `deactivate_user()`: `acquire` → `transaction` →
        `_load_manageable_target()` (que trae la fila con `FOR UPDATE`) →
        guards propios → UPDATE. El lock es lo que hace que el guard de no-op
        se evalúe sobre el rol REAL: dos cambios concurrentes al mismo objetivo
        se serializan y el segundo lee lo que escribió el primero.

        Los SEIS guards, en este orden y NO reordenables (design.md Decision 4):

        1. self → `CannotManageSelfError` (409)                 ┐ de
        2. inexistente → `UserNotFoundError` (404)              ├ _load_manageable
        3. nivel(target.role) >= nivel(actor) → `CannotManage-  ┘ _target()
           HigherOrEqualRoleError` (403)
        4. target.role == SUPERADMIN → `CannotChangeSuperadminRoleError` (403)
        5. nivel(new_role) >= nivel(actor) → `CannotAssignHigherOrEqualRoleError` (403)
        6. target.role == new_role → `UserAlreadyHasRoleError` (409)

        El guard 5 NO se sube al principio aunque sea gratis y no necesite la
        base: cambiaría la respuesta de un target INEXISTENTE de 404 a 403, y
        con suficientes intentos la diferencia entre uno y otro se vuelve un
        oráculo de existencia. Primero se resuelve TODO lo que depende del
        objetivo, después lo que depende del rol pedido.

        El UPDATE no toca NINGUNA otra columna: `deactivated_at`, `email`,
        `password_hash`, `google_id` y el resto quedan intactos — por eso
        cambiarle el rol a una cuenta desactivada es válido y la deja
        desactivada.
        """
        async with self._require_pool().acquire() as conn:
            async with conn.transaction():
                row = await self._load_manageable_target(conn, actor, target_id)
                target_role = UserRole(row["role"])

                if target_role is UserRole.SUPERADMIN:
                    # Guard 4, DEDICADO: ver el docstring de la excepción sobre
                    # por qué no se deja emergente del guard 3.
                    raise CannotChangeSuperadminRoleError(str(target_id))

                if role_level(new_role) >= role_level(actor.role):
                    raise CannotAssignHigherOrEqualRoleError(new_role.value)

                if target_role is new_role:
                    raise UserAlreadyHasRoleError(str(target_id))

                await conn.execute(
                    "UPDATE users SET role = $2 WHERE id = $1",
                    target_id,
                    new_role.value,
                )
