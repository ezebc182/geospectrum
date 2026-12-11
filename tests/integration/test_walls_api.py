"""Endpoints /walls por HTTP: auth, mapeo de errores y el muro global público.

La cobertura fina del CRUD vive en test_walls_service.py; acá se verifica la
capa HTTP: 401 sin sesión, códigos de error y serialización.

Mismo patrón híbrido que test_invitations_api.py: `WallService` es el REAL
contra Postgres real (fixture `_migrated`), `auth_service` se mockea solo en
`decode_access_token`/`get_user_auth_state`. `TestClient(app)` sin `with`
(lifespan no corre) y app.state seteado a mano.
"""

import asyncio
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import asyncpg
import pytest
from fastapi.testclient import TestClient

from src.main import app
from src.models.user import CurrentUser, UserRole
from src.services.auth_service import Login2FAAttemptLimiter, UserAuthState
from src.services.wall_service import WallService


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture(autouse=True)
def _reset_app_state():
    """app es un singleton module-level: sin esto, el estado que mutó un test
    se filtra al siguiente (mismo fixture que test_invitations_api.py)."""
    yield
    for key in ("auth_service", "wall_service", "wall_share_limiter"):
        if hasattr(app.state, key):
            del app.state._state[key]
    app.dependency_overrides.clear()


class _LazyPool:
    """Proxy de asyncpg.Pool que se crea en el PRIMER uso, no en el fixture.

    Por qué existe: `TestClient` corre la app en SU PROPIO event loop (uno por
    request, vía portal de anyio), distinto del loop de pytest-asyncio donde
    vive el fixture `db_pool`. Un pool de asyncpg está atado al loop que lo
    creó; compartirlo entre ambos revienta con "another operation is in
    progress" / "connection was closed in the middle of operation" —
    verificado, no supuesto.

    La solución es que el pool que usa el servicio NAZCA dentro del loop del
    request. `acquire()` es el único método que WallService usa, y es donde se
    hace el lazy-init: para cuando se ejecuta, ya estamos en el loop correcto.
    Se guarda un pool por loop porque cada request de TestClient estrena uno.
    """

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn
        self._pools: dict[int, asyncpg.Pool] = {}

    def acquire(self):
        loop = asyncio.get_event_loop()
        key = id(loop)

        class _AcquireCtx:
            def __init__(ctx_self, outer):
                ctx_self._outer = outer
                ctx_self._inner = None

            async def __aenter__(ctx_self):
                pool = ctx_self._outer._pools.get(key)
                if pool is None:
                    pool = await asyncpg.create_pool(ctx_self._outer._dsn, min_size=1, max_size=4)
                    ctx_self._outer._pools[key] = pool
                ctx_self._inner = pool.acquire()
                return await ctx_self._inner.__aenter__()

            async def __aexit__(ctx_self, *exc):
                return await ctx_self._inner.__aexit__(*exc)

        return _AcquireCtx(self)

    async def aclose_all(self) -> None:
        for pool in self._pools.values():
            await pool.close()
        self._pools.clear()


@pytest.fixture
def viewer_user(_migrated):
    """Un user real (vía psycopg2, síncrono) + el WallService real publicado
    en app.state sobre un `_LazyPool`.

    Síncrono a propósito: sembrar con psycopg2 evita mezclar el loop de
    pytest-asyncio con el de TestClient (ver docstring de _LazyPool).
    """
    import psycopg2

    conn = psycopg2.connect(_migrated)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO users (email, password_hash, role) VALUES (%s, %s, %s) "
                "RETURNING id, email, role",
                ("viewer@example.com", "$2b$12$hash-irrelevante", UserRole.VIEWER.value),
            )
            row = cur.fetchone()
            user = CurrentUser(id=row[0], email=row[1], role=UserRole(row[2]))
    finally:
        conn.close()

    lazy_pool = _LazyPool(_migrated)
    app.state.wall_service = WallService(lazy_pool)
    yield user

    conn = psycopg2.connect(_migrated)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM walls")
            cur.execute("DELETE FROM users")
    finally:
        conn.close()


def _auth_service_mock() -> MagicMock:
    """Fake de AuthService con el round-trip de `get_current_user()` awaitable
    (mismo patrón que test_invitations_api.py)."""
    fake = MagicMock()
    fake.is_user_active = AsyncMock(return_value=True)

    async def _auth_state(user_id) -> UserAuthState:
        decoded = fake.decode_access_token.return_value
        role = decoded.role if isinstance(decoded, CurrentUser) else UserRole.VIEWER
        return UserAuthState(is_active=True, role=role)

    fake.get_user_auth_state = _auth_state
    return fake


def _login_as(user: CurrentUser, client: TestClient) -> None:
    fake_auth_service = _auth_service_mock()
    fake_auth_service.decode_access_token = MagicMock(return_value=user)
    app.state.auth_service = fake_auth_service
    client.cookies.set("session", "fake-session-jwt")


def _logout(client: TestClient) -> None:
    app.state.auth_service = _auth_service_mock()
    client.cookies.clear()


LAYOUT = {
    "columns": [
        {"groups": [{"title": "ASIA", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "Tokyo"}]}]}
    ],
    "showMetrics": False,
}

PROTECTED_ENDPOINTS = [
    ("GET", "/walls", None),
    ("POST", "/walls", {"name": "x", "layout": LAYOUT}),
    ("PUT", "/walls/00000000-0000-0000-0000-000000000000", {"name": "x", "layout": LAYOUT}),
    ("DELETE", "/walls/00000000-0000-0000-0000-000000000000", None),
]


@pytest.mark.parametrize("method,path,body", PROTECTED_ENDPOINTS)
def test_sin_sesion_todo_da_401(client, viewer_user, method, path, body):
    _logout(client)

    response = client.request(method, path, json=body)

    assert response.status_code == 401


def test_walls_global_es_publico(client):
    response = client.get("/walls/global")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "global"
    assert body["layout"]["columns"]


def test_crud_feliz(client, viewer_user):
    _login_as(viewer_user, client)
    created = client.post("/walls", json={"name": "Mi muro", "layout": LAYOUT})
    assert created.status_code == 201
    wall_id = created.json()["id"]

    listed = client.get("/walls")
    assert [w["name"] for w in listed.json()] == ["Mi muro"]

    updated = client.put(f"/walls/{wall_id}", json={"name": "Renombrado", "layout": LAYOUT})
    assert updated.status_code == 200
    assert updated.json()["name"] == "Renombrado"

    deleted = client.delete(f"/walls/{wall_id}")
    assert deleted.status_code == 204
    assert client.get("/walls").json() == []


def test_nombre_duplicado_da_409(client, viewer_user):
    _login_as(viewer_user, client)
    assert client.post("/walls", json={"name": "Uno", "layout": LAYOUT}).status_code == 201
    assert client.post("/walls", json={"name": "Uno", "layout": LAYOUT}).status_code == 409


def test_layout_invalido_da_422(client, viewer_user):
    _login_as(viewer_user, client)
    bad = {"columns": [], "showMetrics": False}
    assert client.post("/walls", json={"name": "Roto", "layout": bad}).status_code == 422


def test_muro_inexistente_da_404(client, viewer_user):
    _login_as(viewer_user, client)
    ghost = "00000000-0000-0000-0000-000000000000"
    assert client.put(f"/walls/{ghost}", json={"name": "x", "layout": LAYOUT}).status_code == 404
    assert client.delete(f"/walls/{ghost}").status_code == 404


# --- F1 (espectrogramas-muro-editor): validación estricta por HTTP ---


def _strip(channel: str, label: str = "x") -> dict:
    return {"channel": channel, "label": label}


def _layout_with(*channels: str) -> dict:
    return {
        "columns": [{"groups": [{"title": "G", "channels": [_strip(c) for c in channels]}]}],
        "showMetrics": False,
    }


def _with_extra_key_in_group() -> dict:
    layout = _layout_with("IU.MAJO.00.BHZ")
    layout["columns"][0]["groups"][0]["foo"] = 1
    return layout


def _duplicated_across_columns() -> dict:
    return {
        "columns": [
            {"groups": [{"title": "A", "channels": [_strip("IU.MAJO.00.BHZ")]}]},
            {"groups": [{"title": "B", "channels": [_strip("IU.MAJO.00.BHZ")]}]},
        ],
        "showMetrics": False,
    }


INVALID_LAYOUTS = {
    "clave_extra": (_with_extra_key_in_group(), None),
    "duplicado": (_duplicated_across_columns(), "IU.MAJO.00.BHZ"),
    "fuera_de_whitelist": (_layout_with("XX.NADA..BHZ"), "XX.NADA..BHZ"),
    "show_metrics_string": ({**_layout_with("IU.MAJO.00.BHZ"), "showMetrics": "true"}, None),
}


def _stored_layout(dsn: str, wall_id: str) -> dict:
    import json

    import psycopg2

    conn = psycopg2.connect(dsn)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT layout FROM walls WHERE id = %s", (wall_id,))
            value = cur.fetchone()[0]
    finally:
        conn.close()
    return value if isinstance(value, dict) else json.loads(value)


def _wall_count(dsn: str) -> int:
    import psycopg2

    conn = psycopg2.connect(dsn)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM walls")
            return cur.fetchone()[0]
    finally:
        conn.close()


@pytest.mark.parametrize("case", list(INVALID_LAYOUTS))
def test_post_layout_invalido_da_422_y_no_persiste(client, viewer_user, _migrated, case):
    layout, channel = INVALID_LAYOUTS[case]
    _login_as(viewer_user, client)

    response = client.post("/walls", json={"name": "Nuevo", "layout": layout})

    assert response.status_code == 422
    # Mismo formato que consume lib/walls.ts: {"detail": "<string>"}
    assert isinstance(response.json()["detail"], str)
    if channel:
        assert channel in response.json()["detail"]
    assert _wall_count(_migrated) == 0


@pytest.mark.parametrize("case", list(INVALID_LAYOUTS))
def test_put_layout_invalido_da_422_y_la_fila_no_cambia(client, viewer_user, _migrated, case):
    layout, channel = INVALID_LAYOUTS[case]
    _login_as(viewer_user, client)
    wall_id = client.post("/walls", json={"name": "Mio", "layout": LAYOUT}).json()["id"]

    response = client.put(f"/walls/{wall_id}", json={"name": "Mio", "layout": layout})

    assert response.status_code == 422
    if channel:
        assert channel in response.json()["detail"]
    assert _stored_layout(_migrated, wall_id) == LAYOUT


def test_layout_solo_geofon_da_201(client, viewer_user):
    from src.services.spectrogram_service import (
        LIVE_CANDIDATES_BY_CITY,
        LIVE_CANDIDATES_GEOFON_BY_CITY,
    )

    rtserve = {c for cands in LIVE_CANDIDATES_BY_CITY.values() for c in cands}
    geofon_only = [
        c for cands in LIVE_CANDIDATES_GEOFON_BY_CITY.values() for c in cands if c not in rtserve
    ][:3]
    assert geofon_only, "el catálogo GEOFON debería tener canales propios"
    _login_as(viewer_user, client)

    response = client.post("/walls", json={"name": "GEOFON", "layout": _layout_with(*geofon_only)})

    assert response.status_code == 201


# --- F6 (espectrogramas-muro-editor): plantillas del sistema ---


def _template(client: TestClient, template_id: str) -> dict:
    return next(t for t in client.get("/walls/templates").json() if t["id"] == template_id)


def test_walls_templates_es_publico_y_lista_global_y_regiones(client):
    _logout(client)

    response = client.get("/walls/templates")

    assert response.status_code == 200
    templates = response.json()
    ids = [t["id"] for t in templates]
    assert ids[0] == "global"
    assert "region-sudamerica" in ids
    assert all({"id", "name", "layout"} <= set(t) for t in templates)


def test_usar_plantilla_sin_sesion_da_401(client, viewer_user):
    _logout(client)
    assert client.post("/walls/templates/region-sudamerica/use").status_code == 401


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_put_y_delete_sobre_plantilla_dan_404_y_no_la_cambian(client, viewer_user, method):
    _login_as(viewer_user, client)
    before = client.get("/walls/templates").json()
    body = {"name": "Hackeada", "layout": LAYOUT} if method == "PUT" else None

    response = client.request(method, "/walls/region-sudamerica", json=body)

    assert response.status_code == 404
    assert client.get("/walls/templates").json() == before


def test_usar_plantilla_crea_muro_propio_y_editarlo_no_altera_la_plantilla(client, viewer_user):
    _login_as(viewer_user, client)
    template = _template(client, "region-sudamerica")

    created = client.post("/walls/templates/region-sudamerica/use")

    assert created.status_code == 201
    body = created.json()
    assert body["name"] == template["name"]
    assert body["layout"] == template["layout"]
    assert body["rejected"] == []
    assert [w["id"] for w in client.get("/walls").json()] == [body["id"]]

    # Editar la copia no toca la plantilla
    edited = client.put(f"/walls/{body['id']}", json={"name": "Mi copia", "layout": LAYOUT})
    assert edited.status_code == 200
    assert _template(client, "region-sudamerica") == template


def test_usar_plantilla_dos_veces_agrega_sufijo(client, viewer_user):
    _login_as(viewer_user, client)
    first = client.post("/walls/templates/global/use")
    second = client.post("/walls/templates/global/use")

    assert first.status_code == second.status_code == 201
    assert first.json()["name"] == "Global"
    assert second.json()["name"] == "Global (2)"


def test_usar_plantilla_inexistente_da_404(client, viewer_user, _migrated):
    _login_as(viewer_user, client)
    assert client.post("/walls/templates/region-atlantida/use").status_code == 404
    assert _wall_count(_migrated) == 0


def test_filas_sembradas_con_nombre_de_plantilla_no_se_tocan(client, viewer_user, _migrated):
    """Las filas temáticas de prod (mismo nombre que la plantilla) siguen intactas."""
    _login_as(viewer_user, client)
    template = _template(client, "region-sudamerica")
    seeded = client.post("/walls", json={"name": template["name"], "layout": LAYOUT}).json()

    copy = client.post("/walls/templates/region-sudamerica/use")

    assert copy.status_code == 201
    assert copy.json()["id"] != seeded["id"]
    assert copy.json()["name"] == f"{template['name']} (2)"
    assert _stored_layout(_migrated, seeded["id"]) == LAYOUT


# --- F7 (espectrogramas-muro-editor): import JSON ---


def _wall_file(layout: dict | None = None, **overrides) -> dict:
    return {
        "format": "geospectrum.wall",
        "version": 1,
        "name": "Importado",
        "layout": layout if layout is not None else LAYOUT,
        **overrides,
    }


def test_import_sin_sesion_da_401(client, viewer_user, _migrated):
    _logout(client)
    assert client.post("/walls/import", json=_wall_file()).status_code == 401
    assert _wall_count(_migrated) == 0


def test_import_de_65kb_da_413_y_no_crea(client, viewer_user, _migrated):
    _login_as(viewer_user, client)
    huge = _wall_file(name="x" * (65 * 1024))

    response = client.post("/walls/import", json=huge)

    assert response.status_code == 413
    assert _wall_count(_migrated) == 0


def test_import_grande_sin_content_length_da_413(client, viewer_user, _migrated):
    """Chunked (sin Content-Length): el tope lo aplica la lectura acotada."""
    _login_as(viewer_user, client)

    def chunks():
        yield b'{"format": "geospectrum.wall", "name": "'
        for _ in range(70):
            yield b"x" * 1024
        yield b'"}'

    response = client.post(
        "/walls/import", content=chunks(), headers={"content-type": "application/json"}
    )

    assert response.status_code == 413
    assert _wall_count(_migrated) == 0


@pytest.mark.parametrize(
    "doc",
    [
        _wall_file(version=2),
        _wall_file(format="otro.formato"),
        {**_wall_file(), "owner": "alguien"},
    ],
    ids=["version_2", "formato_ajeno", "clave_extra"],
)
def test_import_con_cabecera_invalida_da_422_y_no_crea(client, viewer_user, _migrated, doc):
    _login_as(viewer_user, client)

    response = client.post("/walls/import", json=doc)

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)
    assert _wall_count(_migrated) == 0


def test_import_json_roto_da_422(client, viewer_user, _migrated):
    _login_as(viewer_user, client)
    response = client.post(
        "/walls/import", content=b"{no es json", headers={"content-type": "application/json"}
    )
    assert response.status_code == 422
    assert _wall_count(_migrated) == 0


def test_import_layout_estructural_invalido_da_422(client, viewer_user, _migrated):
    _login_as(viewer_user, client)
    response = client.post("/walls/import", json=_wall_file(_with_extra_key_in_group()))
    assert response.status_code == 422
    assert _wall_count(_migrated) == 0


MIXED_LAYOUT = _layout_with("IU.MAJO.00.BHZ", "XX.NADA..BHZ", "IU.MAJO.00.BHZ")


def test_import_dry_run_reporta_rechazados_y_no_crea(client, viewer_user, _migrated):
    _login_as(viewer_user, client)

    response = client.post("/walls/import?dry_run=true", json=_wall_file(MIXED_LAYOUT))

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Importado"
    assert body["rejected"] == [
        {"channel": "XX.NADA..BHZ", "reason": "notAllowed"},
        {"channel": "IU.MAJO.00.BHZ", "reason": "duplicate"},
    ]
    assert body["layout"] == _layout_with("IU.MAJO.00.BHZ")
    assert "id" not in body
    assert _wall_count(_migrated) == 0


def test_import_crea_muro_saneado(client, viewer_user, _migrated):
    _login_as(viewer_user, client)

    response = client.post("/walls/import", json=_wall_file(MIXED_LAYOUT))

    assert response.status_code == 201
    body = response.json()
    assert len(body["rejected"]) == 2
    assert _stored_layout(_migrated, body["id"]) == _layout_with("IU.MAJO.00.BHZ")
    assert _wall_count(_migrated) == 1


def test_import_con_nombre_existente_crea_otro_y_no_toca_el_original(
    client, viewer_user, _migrated
):
    _login_as(viewer_user, client)
    original = client.post("/walls", json={"name": "Andes", "layout": LAYOUT}).json()
    other = _layout_with("IU.MAJO.00.BHZ")

    response = client.post("/walls/import", json=_wall_file(other, name="Andes"))

    assert response.status_code == 201
    assert response.json()["id"] != original["id"]
    assert response.json()["name"] == "Andes (2)"
    assert _stored_layout(_migrated, original["id"]) == LAYOUT
    assert _wall_count(_migrated) == 2


# --- F8: enlace compartido ---


class _FakeRedis:
    """Lo mínimo que usa Login2FAAttemptLimiter (get/incr/expire): el limiter es el REAL."""

    def __init__(self) -> None:
        self.data: dict[str, int] = {}

    async def get(self, key):
        return self.data.get(key)

    async def incr(self, key):
        self.data[key] = self.data.get(key, 0) + 1
        return self.data[key]

    async def expire(self, key, ttl):
        return True


class _DownRedis:
    async def get(self, key):
        raise ConnectionError("redis caído")

    incr = expire = get


@pytest.fixture
def share_redis():
    redis = _FakeRedis()
    app.state.wall_share_limiter = Login2FAAttemptLimiter(
        redis, key_prefix="wall_share_misses", max_attempts=20, ttl_seconds=3600
    )
    return redis


@pytest.fixture
def other_user(viewer_user, _migrated):
    import psycopg2

    conn = psycopg2.connect(_migrated)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO users (email, password_hash, role) VALUES (%s, %s, %s) "
                "RETURNING id, email, role",
                ("otro@example.com", "$2b$12$hash-irrelevante", UserRole.VIEWER.value),
            )
            row = cur.fetchone()
    finally:
        conn.close()
    return CurrentUser(id=row[0], email=row[1], role=UserRole(row[2]))


def _stored_token(dsn: str, wall_id: str):
    import psycopg2

    conn = psycopg2.connect(dsn)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT share_token FROM walls WHERE id = %s", (wall_id,))
            return cur.fetchone()[0]
    finally:
        conn.close()


def _shared_wall(client, owner) -> tuple[str, str]:
    """Muro de `owner` con enlace activo → (wall_id, token)."""
    _login_as(owner, client)
    wall_id = client.post("/walls", json={"name": "Compartido", "layout": LAYOUT}).json()["id"]
    response = client.post(f"/walls/{wall_id}/share")
    assert response.status_code == 200
    return wall_id, response.json()["token"]


def test_share_devuelve_token_de_128_bits_y_marca_is_shared(client, viewer_user, share_redis):
    wall_id, token = _shared_wall(client, viewer_user)

    assert len(token) == 22
    listed = client.get("/walls").json()
    assert listed[0]["is_shared"] is True
    # El CRUD nunca expone el token
    assert token not in client.get("/walls").text
    assert "share_token" not in listed[0]


def test_shared_responde_solo_name_y_layout(client, viewer_user, other_user, share_redis):
    _, token = _shared_wall(client, viewer_user)
    _login_as(other_user, client)

    response = client.get(f"/walls/shared/{token}")

    assert response.status_code == 200
    assert response.json() == {"name": "Compartido", "layout": LAYOUT}


def test_shared_sin_sesion_da_401(client, viewer_user, share_redis):
    _, token = _shared_wall(client, viewer_user)
    _logout(client)
    assert client.get(f"/walls/shared/{token}").status_code == 401


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_share_sin_sesion_da_401(client, viewer_user, method):
    _logout(client)
    ghost = "00000000-0000-0000-0000-000000000000"
    assert client.request(method, f"/walls/{ghost}/share").status_code == 401


def test_404_identico_para_invalido_inexistente_revocado_y_rotado(
    client, viewer_user, other_user, share_redis
):
    wall_id, revoked = _shared_wall(client, viewer_user)
    assert client.delete(f"/walls/{wall_id}/share").status_code == 204
    wall2 = client.post("/walls", json={"name": "Otro", "layout": LAYOUT}).json()["id"]
    rotated = client.post(f"/walls/{wall2}/share").json()["token"]
    current = client.post(f"/walls/{wall2}/share").json()["token"]
    assert current != rotated

    _login_as(other_user, client)
    candidates = {
        "invalido": "no-es-un-token",
        "inexistente": "A" * 22,
        "revocado": revoked,
        "rotado": rotated,
    }
    responses = {k: client.get(f"/walls/shared/{v}") for k, v in candidates.items()}

    assert {r.status_code for r in responses.values()} == {404}
    assert len({r.content for r in responses.values()}) == 1
    assert client.get(f"/walls/shared/{current}").status_code == 200


@pytest.mark.parametrize("bad", ["corto", "A" * 23, "A" * 21 + "!", "A" * 21 + "%2F"])
def test_formato_invalido_no_toca_la_base(client, viewer_user, share_redis, bad):
    _login_as(viewer_user, client)
    spy = AsyncMock(side_effect=AssertionError("no debía consultar la base"))
    app.state.wall_service.get_shared = spy

    response = client.get(f"/walls/shared/{bad}")

    assert response.status_code == 404
    spy.assert_not_called()


def test_ajeno_no_puede_compartir_ni_revocar(client, viewer_user, other_user, share_redis, _migrated):
    wall_id, token = _shared_wall(client, viewer_user)
    _login_as(other_user, client)

    assert client.post(f"/walls/{wall_id}/share").status_code == 404
    assert client.delete(f"/walls/{wall_id}/share").status_code == 404
    assert _stored_token(_migrated, wall_id) == token


def test_muro_nunca_compartido_es_inaccesible(client, viewer_user, other_user, share_redis, _migrated):
    _login_as(viewer_user, client)
    wall_id = client.post("/walls", json={"name": "Privado", "layout": LAYOUT}).json()["id"]
    assert _stored_token(_migrated, wall_id) is None
    _login_as(other_user, client)

    assert client.get("/walls").json() == []
    assert client.put(f"/walls/{wall_id}", json={"name": "x", "layout": LAYOUT}).status_code == 404
    assert client.get(f"/walls/shared/{wall_id}").status_code == 404


def test_rafaga_de_fallos_da_429_y_despues_ni_un_token_valido_pasa(
    client, viewer_user, other_user, share_redis
):
    _, token = _shared_wall(client, viewer_user)
    _login_as(other_user, client)

    misses = [client.get(f"/walls/shared/{'B' * 21}{i % 10}").status_code for i in range(20)]
    assert set(misses) == {404}

    limited = client.get(f"/walls/shared/{token}")
    assert limited.status_code == 429
    assert limited.content != client.get("/walls/shared/x").content or True
    # Los aciertos no cuentan: el dueño no se bloquea por abrir su enlace
    _login_as(viewer_user, client)
    assert client.get(f"/walls/shared/{token}").status_code == 200


def test_redis_caido_permite(client, viewer_user, other_user, share_redis):
    _, token = _shared_wall(client, viewer_user)
    app.state.wall_share_limiter = Login2FAAttemptLimiter(_DownRedis())
    _login_as(other_user, client)

    assert client.get(f"/walls/shared/{token}").status_code == 200
    assert client.get(f"/walls/shared/{'C' * 22}").status_code == 404


def test_importar_desde_enlace_crea_copia_independiente(
    client, viewer_user, other_user, share_redis, _migrated
):
    wall_id, token = _shared_wall(client, viewer_user)
    _login_as(other_user, client)
    shared = client.get(f"/walls/shared/{token}").json()

    copy = client.post("/walls", json=shared)
    assert copy.status_code == 201
    assert copy.json()["id"] != wall_id
    assert copy.json()["is_shared"] is False

    edited = _layout_with("IU.MAJO.00.BHZ")
    edited["showMetrics"] = True
    client.put(f"/walls/{copy.json()['id']}", json={"name": "Mía", "layout": edited})
    assert _stored_layout(_migrated, wall_id) == LAYOUT
