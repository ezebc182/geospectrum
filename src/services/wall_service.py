"""Muro default "Global" estilo SPECTRONET.

El agrupamiento por región no existe como dato en los catálogos (solo como
comentarios en spectrogram_service.py): acá se materializa. Una tira por
ciudad = su canal primario (LIVE_CANDIDATES_BY_CITY[city][0]); el failover
en vivo lo sigue resolviendo live-channels por debajo.
"""

import json
from typing import Literal
from uuid import UUID

import asyncpg
from pydantic import ValidationError

# Los topes se re-exportan: el seed y los tests los importan desde acá
from src.models.wall import (  # noqa: F401
    MAX_WALL_CHANNELS,
    MAX_WALL_COLUMNS,
    MAX_WALL_TEXT_LEN,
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


_WALL_COLUMNS = "id, name, layout, created_at, updated_at"


def _row_to_public(row: asyncpg.Record) -> WallPublic:
    layout = row["layout"]
    # asyncpg no decodifica JSONB a dict (a diferencia de psycopg)
    if isinstance(layout, str):
        layout = json.loads(layout)
    return WallPublic(
        id=row["id"],
        name=row["name"],
        layout=layout,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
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
