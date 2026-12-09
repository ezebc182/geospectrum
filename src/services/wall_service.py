"""Muro default "Global" estilo SPECTRONET.

El agrupamiento por región no existe como dato en los catálogos (solo como
comentarios en spectrogram_service.py): acá se materializa. Una tira por
ciudad = su canal primario (LIVE_CANDIDATES_BY_CITY[city][0]); el failover
en vivo lo sigue resolviendo live-channels por debajo.
"""

import json
import re
import secrets
import unicodedata
from functools import cache
from typing import Literal
from uuid import UUID

import asyncpg
from pydantic import ValidationError

# Los topes se re-exportan: el seed y los tests los importan desde acá
from src.models.wall import (  # noqa: F401
    MAX_WALL_CHANNELS,
    MAX_WALL_COLUMNS,
    MAX_WALL_TEXT_LEN,
    SharedWallPublic,
    WallLayoutModel,
    WallPublic,
)
from src.services.spectrogram_service import (
    LIVE_CANDIDATES_BY_CITY,
    LIVE_CANDIDATES_GEOFON_BY_CITY,
)

# city_id -> región (títulos en mayúsculas, como las etiquetas de SPECTRONET)
CITY_REGIONS: dict[str, str] = {
    "tokyo": "ASIA-PACÍFICO", "osaka": "ASIA-PACÍFICO", "taipei": "ASIA-PACÍFICO",
    "guam": "ASIA-PACÍFICO", "kathmandu": "ASIA-PACÍFICO",
    "lima": "SUDAMÉRICA", "arequipa": "SUDAMÉRICA", "santiago": "SUDAMÉRICA",
    "valparaiso": "SUDAMÉRICA", "antofagasta": "SUDAMÉRICA",
    "quito": "SUDAMÉRICA", "bogota": "SUDAMÉRICA",
    "mexicocity": "CENTROAMÉRICA Y CARIBE", "sanjose": "CENTROAMÉRICA Y CARIBE",
    "managua": "CENTROAMÉRICA Y CARIBE", "portauprince": "CENTROAMÉRICA Y CARIBE",
    "losangeles": "NORTEAMÉRICA", "sandiego": "NORTEAMÉRICA",
    "sanfrancisco": "NORTEAMÉRICA", "portland": "NORTEAMÉRICA",
    "seattle": "NORTEAMÉRICA", "vancouver": "NORTEAMÉRICA", "anchorage": "NORTEAMÉRICA",
    "istanbul": "EUROPA-MEDITERRÁNEO",
    "wellington": "OCEANÍA", "auckland": "OCEANÍA", "christchurch": "OCEANÍA",
    # Mega wall (Fase 4, 2026-09-01): las tres zonas GEOFON ya deployadas más
    # el subconjunto de prueba de humo. santaelena y madagascar van a "OTROS"
    # EXPLÍCITO: no hay región que les quepa y dejarlas caer al fallback
    # escondería la decisión.
    "salta": "SUDAMÉRICA", "sanjuan": "SUDAMÉRICA", "ushuaia": "SUDAMÉRICA",
    "merida": "SUDAMÉRICA",
    "aguadilla": "CENTROAMÉRICA Y CARIBE", "santarosalia": "CENTROAMÉRICA Y CARIBE",
    "tuxtla": "CENTROAMÉRICA Y CARIBE",
    "mountshasta": "NORTEAMÉRICA", "longvalley": "NORTEAMÉRICA",
    "mountrainier": "NORTEAMÉRICA", "sthelens": "NORTEAMÉRICA",
    "yellowstone": "NORTEAMÉRICA", "texas": "NORTEAMÉRICA",
    "redoubt": "NORTEAMÉRICA", "maunaloa": "NORTEAMÉRICA", "kilauea": "NORTEAMÉRICA",
    "trieste": "EUROPA-MEDITERRÁNEO", "cartagena": "EUROPA-MEDITERRÁNEO",
    "naxos": "EUROPA-MEDITERRÁNEO", "casablanca": "EUROPA-MEDITERRÁNEO",
    "kabul": "ASIA-PACÍFICO", "sharjah": "ASIA-PACÍFICO",
    "magadan": "ASIA-PACÍFICO", "davao": "ASIA-PACÍFICO", "palembang": "ASIA-PACÍFICO",
    "santaelena": "OTROS", "madagascar": "OTROS",
}

# Nombres de ciudad para la etiqueta (el frontend tiene su catálogo, pero el
# muro default se sirve completo para no acoplar el render al city_id)
CITY_LABELS: dict[str, str] = {
    "tokyo": "Tokyo", "osaka": "Osaka", "taipei": "Taipei", "guam": "Guam",
    "kathmandu": "Kathmandu", "lima": "Lima", "arequipa": "Arequipa",
    "santiago": "Santiago", "valparaiso": "Valparaíso", "antofagasta": "Antofagasta",
    "quito": "Quito", "bogota": "Bogotá", "mexicocity": "México DF",
    "sanjose": "San José", "managua": "Managua", "portauprince": "Port-au-Prince",
    "losangeles": "Los Angeles", "sandiego": "San Diego", "sanfrancisco": "San Francisco",
    "portland": "Portland", "seattle": "Seattle", "vancouver": "Vancouver",
    "anchorage": "Anchorage", "istanbul": "Istanbul", "wellington": "Wellington",
    "auckland": "Auckland", "christchurch": "Christchurch",
    # Mega wall (Fase 4, 2026-09-01)
    "salta": "Salta", "sanjuan": "San Juan", "ushuaia": "Ushuaia",
    "merida": "Mérida", "aguadilla": "Aguadilla", "santarosalia": "Santa Rosalía",
    "tuxtla": "Tuxtla Gutiérrez", "mountshasta": "Mount Shasta",
    "longvalley": "Long Valley", "mountrainier": "Mount Rainier",
    "sthelens": "St. Helens", "yellowstone": "Yellowstone", "texas": "Texas",
    "redoubt": "Volcán Redoubt", "maunaloa": "Mauna Loa", "kilauea": "Kilauea",
    "trieste": "Trieste", "cartagena": "Cartagena", "naxos": "Naxos",
    "casablanca": "Casablanca", "kabul": "Kabul", "sharjah": "Sharjah",
    "magadan": "Magadán", "davao": "Davao", "palembang": "Palembang",
    "santaelena": "Santa Elena", "madagascar": "Madagascar",
}

GLOBAL_WALL_COLUMNS = 5  # como el muro de SPECTRONET: columnas verticales densas


def pack_groups_into_columns(groups: list[dict], n_columns: int) -> list[list[dict]]:
    """Greedy: cada grupo (entero, nunca partido) va a la columna más liviana."""
    ordered = sorted(groups, key=lambda g: len(g["channels"]), reverse=True)
    columns: list[list[dict]] = [[] for _ in range(n_columns)]
    sizes = [0] * n_columns
    for group in ordered:
        target = sizes.index(min(sizes))
        columns[target].append(group)
        sizes[target] += len(group["channels"])
    return [col for col in columns if col]


def build_global_wall() -> dict:
    by_region: dict[str, list[dict]] = {}
    for city_id, candidates in LIVE_CANDIDATES_BY_CITY.items():
        region = CITY_REGIONS.get(city_id, "OTROS")
        by_region.setdefault(region, []).append(
            {"channel": candidates[0], "label": CITY_LABELS.get(city_id, city_id)}
        )
    groups = [
        {"title": region, "channels": sorted(chs, key=lambda c: c["label"])}
        for region, chs in sorted(by_region.items())
    ]
    return {
        "id": "global",
        "name": "Global",
        "layout": {
            "columns": [
                {"groups": col} for col in pack_groups_into_columns(groups, GLOBAL_WALL_COLUMNS)
            ],
            "showMetrics": False,
        },
    }


# Región (la de CITY_REGIONS) -> nombre del wall temático que la contiene.
#
# Arranca desglosado por continente en vez de agrupar "América" entera: las
# regiones de CITY_REGIONS ya vienen separadas en NORTEAMÉRICA /
# CENTROAMÉRICA Y CARIBE / SUDAMÉRICA, y unificarlas obligaría a volver a
# partirlas apenas el catálogo crezca (MAX_WALL_CHANNELS = 120). La Open
# Question del design.md se resuelve con el conteo real, y el conteo lo
# verifica `test_el_catalogo_real_produce_walls_validos`: si una agrupación
# se pasa de 120, ese test se pone rojo antes del deploy.
REGION_WALL_NAMES: dict[str, str] = {
    "NORTEAMÉRICA": "Mega Wall — Norteamérica",
    "CENTROAMÉRICA Y CARIBE": "Mega Wall — Centroamérica y Caribe",
    "SUDAMÉRICA": "Mega Wall — Sudamérica",
    "EUROPA-MEDITERRÁNEO": "Mega Wall — Europa y Mediterráneo",
    "ASIA-PACÍFICO": "Mega Wall — Asia-Pacífico",
    "OCEANÍA": "Mega Wall — Oceanía",
    "ÁFRICA Y MEDIO ORIENTE": "Mega Wall — África y Medio Oriente",
    # Toda ciudad sin región mapeada cae acá en vez de descartarse en
    # silencio: un wall visiblemente raro se arregla, una tira que nunca
    # aparece no se nota.
    "OTROS": "Mega Wall — Otros",
}

WALL_COLUMNS = 5  # mismo criterio denso que GLOBAL_WALL_COLUMNS


def _strips(catalogs: tuple[dict[str, list[str]], ...]) -> dict[str, list[dict]]:
    """Agrupa las ciudades de todos los catálogos por región.

    Una tira por ciudad = su canal PRIMARIO (candidates[0]), igual que
    `build_global_wall()`: el failover en vivo lo resuelve live-channels por
    debajo, no el layout guardado.
    """
    by_region: dict[str, list[dict]] = {}
    for catalog in catalogs:
        for city_id, candidates in catalog.items():
            if not candidates:
                continue
            region = CITY_REGIONS.get(city_id, "OTROS")
            by_region.setdefault(region, []).append(
                {"channel": candidates[0], "label": CITY_LABELS.get(city_id, city_id)}
            )
    return by_region


def _layout(groups: list[dict]) -> dict:
    return {
        "columns": [
            {"groups": col} for col in pack_groups_into_columns(groups, WALL_COLUMNS)
        ],
        "showMetrics": False,
    }


def build_region_walls(
    rtserve_catalog: dict[str, list[str]],
    geofon_catalog: dict[str, list[str]],
) -> list[dict]:
    """Un wall por región según REGION_WALL_NAMES (Fase 5)."""
    by_region = _strips((rtserve_catalog, geofon_catalog))

    by_wall: dict[str, list[dict]] = {}
    for region, chs in by_region.items():
        wall_name = REGION_WALL_NAMES.get(region, REGION_WALL_NAMES["OTROS"])
        by_wall.setdefault(wall_name, []).append(
            {"title": region, "channels": sorted(chs, key=lambda c: c["label"])}
        )

    walls = []
    for wall_name, groups in sorted(by_wall.items()):
        total = sum(len(g["channels"]) for g in groups)
        if total > MAX_WALL_CHANNELS:
            raise ValueError(
                f"{wall_name} tiene {total} canales y el máximo es "
                f"{MAX_WALL_CHANNELS}: desglosar REGION_WALL_NAMES antes de sembrar"
            )
        walls.append({"name": wall_name, "layout": _layout(sorted(groups, key=lambda g: g["title"]))})
    return walls


def _slug(text: str) -> str:
    """ASCII en minúsculas con guiones: "CENTROAMÉRICA Y CARIBE" -> "centroamerica-y-caribe"."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")


@cache
def build_wall_templates() -> list[dict]:
    """Plantillas del sistema: Global + una por región temática, `{id, name, layout}`.

    Memo de módulo: los catálogos son constantes de proceso. Los ids son
    estables porque salen de la CLAVE de región, no del nombre visible.
    OJO: la lista es compartida; quien la quiera mutar hace deepcopy.
    """
    region_by_name = {name: region for region, name in REGION_WALL_NAMES.items()}
    regions = build_region_walls(LIVE_CANDIDATES_BY_CITY, LIVE_CANDIDATES_GEOFON_BY_CITY)
    return [build_global_wall()] + [
        {"id": f"region-{_slug(region_by_name[w['name']])}", **w} for w in regions
    ]


# --- Validación de layouts de muros guardados (PR-W2 + F1 de muro-editor) ---

# Whitelist = TODOS los candidatos (no solo el primario) de ambos servidores:
# el WallBuilder ofrece subestaciones y el failover puede devolver un no
# primario. Es la defensa contra el amplificador de suscripciones efímeras.
ALLOWED_WALL_CHANNELS: frozenset[str] = frozenset(
    channel
    for catalog in (LIVE_CANDIDATES_BY_CITY, LIVE_CANDIDATES_GEOFON_BY_CITY)
    for candidates in catalog.values()
    for channel in candidates
)

WallValidationMode = Literal["strict", "sanitize"]


class InvalidWallLayoutError(ValueError):
    """Layout que no cumple el contrato: forma, límites, whitelist o duplicados."""


def _describe(exc: ValidationError) -> str:
    # Solo el primer error y sin el valor recibido: el detail no debe reflejar input
    err = exc.errors(include_input=False, include_url=False)[0]
    where = ".".join(str(part) for part in err["loc"]) or "layout"
    return f"layout inválido en {where}: {err['msg']}"


def validate_wall_layout(
    layout: object, mode: WallValidationMode = "strict"
) -> tuple[dict, list[dict]]:
    """Valida un layout y devuelve (layout_limpio, rejected).

    Errores estructurales (forma, claves extra, topes, textos) lanzan en ambos
    modos. Canal fuera de whitelist o duplicado: `strict` lanza al primero;
    `sanitize` lo quita y lo reporta como {channel, reason}.
    """
    if mode not in ("strict", "sanitize"):
        raise ValueError(f"modo de validación desconocido: {mode!r}")
    try:
        model = WallLayoutModel.model_validate(layout)
    except ValidationError as exc:
        raise InvalidWallLayoutError(_describe(exc)) from exc

    seen: set[str] = set()
    rejected: list[dict] = []
    for column in model.columns:
        for group in column.groups:
            kept = []
            for strip in group.channels:
                if strip.channel not in ALLOWED_WALL_CHANNELS:
                    reason = "notAllowed"
                elif strip.channel in seen:
                    reason = "duplicate"
                else:
                    seen.add(strip.channel)
                    kept.append(strip)
                    continue
                if mode == "strict":
                    label = "fuera del catálogo" if reason == "notAllowed" else "duplicado"
                    raise InvalidWallLayoutError(f"canal {label}: {strip.channel}")
                rejected.append({"channel": strip.channel, "reason": reason})
            group.channels = kept
    return model.model_dump(), rejected


# --- CRUD de muros guardados por usuario (PR-W2) ---


class WallNotFoundError(Exception):
    """El muro no existe o pertenece a otro usuario (404 unificado, patrón AOI)."""


class WallNameConflictError(Exception):
    """Ya existe un muro con ese nombre para este usuario (UNIQUE user_id+name)."""


_MAX_NAME_SUFFIX = 50

# Sin la columna del token a propósito: solo se expone si está seteado
_WALL_COLUMNS = (
    "id, name, layout, created_at, updated_at, (share_token IS NOT NULL) AS is_shared"
)


def _decode_layout(layout):
    # asyncpg no decodifica JSONB a dict (a diferencia de psycopg)
    return json.loads(layout) if isinstance(layout, str) else layout


def _row_to_public(row: asyncpg.Record) -> WallPublic:
    return WallPublic(
        id=row["id"],
        name=row["name"],
        layout=_decode_layout(row["layout"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        is_shared=row["is_shared"],
    )


class WallService:
    """CRUD de muros. El pool es prestado: lo abre y cierra el lifespan."""

    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def list_for_user(self, user_id: UUID) -> list[WallPublic]:
        async with self._pool.acquire() as conn:
            rows = await conn.fetch(
                f"SELECT {_WALL_COLUMNS} FROM walls WHERE user_id = $1 ORDER BY name",
                user_id,
            )
        return [_row_to_public(row) for row in rows]

    async def create(self, user_id: UUID, name: str, layout: dict) -> WallPublic:
        layout, _ = validate_wall_layout(layout, mode="strict")
        try:
            async with self._pool.acquire() as conn:
                row = await conn.fetchrow(
                    f"INSERT INTO walls (user_id, name, layout) VALUES ($1, $2, $3::jsonb) "
                    f"RETURNING {_WALL_COLUMNS}",
                    user_id,
                    name,
                    json.dumps(layout),
                )
        except asyncpg.UniqueViolationError as exc:
            raise WallNameConflictError(f"Wall '{name}' already exists") from exc
        return _row_to_public(row)

    async def use_template(
        self, user_id: UUID, template_id: str
    ) -> tuple[WallPublic, list[dict]]:
        """Copia una plantilla como muro propio. El layout sale del servidor, nunca del cliente."""
        template = next((t for t in build_wall_templates() if t["id"] == template_id), None)
        if template is None:
            raise WallNotFoundError(f"Template {template_id} not found")
        layout, rejected = validate_wall_layout(template["layout"], mode="sanitize")
        return await self.create_with_free_name(user_id, template["name"], layout), rejected

    async def create_with_free_name(self, user_id: UUID, name: str, layout: dict) -> WallPublic:
        """Crea SIEMPRE un muro nuevo: nombre tomado → sufijo " (2)", " (3)"…; nunca sobrescribe."""
        # El tope evita un bucle sin fin
        for n in range(1, _MAX_NAME_SUFFIX + 1):
            try:
                return await self.create(user_id, name if n == 1 else f"{name} ({n})", layout)
            except WallNameConflictError:
                continue
        raise WallNameConflictError(f"Wall '{name}' already exists")

    async def update(self, wall_id: UUID, user_id: UUID, name: str, layout: dict) -> WallPublic:
        layout, _ = validate_wall_layout(layout, mode="strict")
        try:
            async with self._pool.acquire() as conn:
                # Ownership en el WHERE: un muro ajeno devuelve row None → 404,
                # indistinguible de inexistente a propósito.
                row = await conn.fetchrow(
                    f"UPDATE walls SET name = $3, layout = $4::jsonb, updated_at = now() "
                    f"WHERE id = $1 AND user_id = $2 RETURNING {_WALL_COLUMNS}",
                    wall_id,
                    user_id,
                    name,
                    json.dumps(layout),
                )
        except asyncpg.UniqueViolationError as exc:
            raise WallNameConflictError(f"Wall '{name}' already exists") from exc
        if row is None:
            raise WallNotFoundError(f"Wall {wall_id} not found")
        return _row_to_public(row)

    async def delete(self, wall_id: UUID, user_id: UUID) -> None:
        async with self._pool.acquire() as conn:
            result = await conn.execute(
                "DELETE FROM walls WHERE id = $1 AND user_id = $2",
                wall_id,
                user_id,
            )
        if result == "DELETE 0":
            raise WallNotFoundError(f"Wall {wall_id} not found")

    async def share(self, wall_id: UUID, user_id: UUID) -> str:
        """Crea o ROTA el token del enlace (el anterior deja de servir). Ownership en el WHERE."""
        token = secrets.token_urlsafe(16)  # 128 bits, 22 chars
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                "UPDATE walls SET share_token = $3 WHERE id = $1 AND user_id = $2 "
                "RETURNING share_token",
                wall_id,
                user_id,
                token,
            )
        if row is None:
            raise WallNotFoundError(f"Wall {wall_id} not found")
        return row["share_token"]

    async def unshare(self, wall_id: UUID, user_id: UUID) -> None:
        """Revoca el enlace. Idempotente para el dueño; muro ajeno o inexistente → 404."""
        async with self._pool.acquire() as conn:
            result = await conn.execute(
                "UPDATE walls SET share_token = NULL WHERE id = $1 AND user_id = $2",
                wall_id,
                user_id,
            )
        if result == "UPDATE 0":
            raise WallNotFoundError(f"Wall {wall_id} not found")

    async def get_shared(self, token: str) -> SharedWallPublic | None:
        """Busca por token; el WHERE es el token mismo (posesión = autorización)."""
        async with self._pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT name, layout FROM walls WHERE share_token = $1", token
            )
        if row is None:
            return None
        return SharedWallPublic(name=row["name"], layout=_decode_layout(row["layout"]))
