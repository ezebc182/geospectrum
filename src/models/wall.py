"""Modelos de la API de muros SPECTRONET (PR-W2).

WallCreate/WallUpdate NO exponen user_id: el dueño sale de la sesión
(seguridad por diseño de tipos, patrón AreaCreate). PUT es reemplazo total,
por eso WallUpdate tiene los mismos campos obligatorios que WallCreate.
"""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictStr,
    model_validator,
)

# Topes del layout (PR-W2, spec §2). Viven acá porque los aplica el modelo.
MAX_WALL_COLUMNS = 8
MAX_WALL_CHANNELS = 120
MAX_WALL_TEXT_LEN = 40  # títulos de grupo y labels de tira

# SCNL del catálogo real: NET 1-2, STA 1-5, LOC 0-2 (frecuentemente vacío), CHA 3
SCNL_PATTERN = r"^[A-Z0-9]{1,2}\.[A-Z0-9]{1,5}\.[A-Z0-9]{0,2}\.[A-Z0-9]{3}$"


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("no puede ser solo espacios")
    return value


WallText = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_WALL_TEXT_LEN), AfterValidator(_not_blank)
]


# Esquema CERRADO (extra="forbid" en todos los niveles): una clave no declarada
# es 422, no se ignora en silencio. Validan SOLO forma y topes; whitelist y
# dedupe viven en wall_service.validate_wall_layout().
class WallChannelModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: Annotated[StrictStr, Field(pattern=SCNL_PATTERN)]
    label: WallText


class WallGroupModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: WallText
    channels: list[WallChannelModel]


class WallColumnModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    groups: list[WallGroupModel]


class WallLayoutModel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    columns: list[WallColumnModel] = Field(min_length=1, max_length=MAX_WALL_COLUMNS)
    showMetrics: StrictBool  # "true" (string) NO pasa

    @model_validator(mode="after")
    def _max_channels(self) -> "WallLayoutModel":
        total = sum(len(g.channels) for col in self.columns for g in col.groups)
        if total > MAX_WALL_CHANNELS:
            raise ValueError(f"máximo {MAX_WALL_CHANNELS} canales por muro")
        return self


class WallCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    layout: dict


class WallUpdate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    layout: dict


class WallPublic(BaseModel):
    id: UUID
    name: str
    layout: dict
    created_at: datetime
    updated_at: datetime
    # El token NUNCA viaja en el CRUD: solo si existe (lo devuelve únicamente POST /share)
    is_shared: bool = False


class WallPublicWithReport(WallPublic):
    """Muro creado desde un layout ajeno (plantilla, import): canales quitados al sanear."""

    rejected: list[dict]


# Tope del archivo de import: un muro de 120 canales serializado ronda los 10 KB
MAX_WALL_IMPORT_BYTES = 64 * 1024


class WallImport(BaseModel):
    """Archivo de muro exportado (`geospectrum.wall` v1). Esquema cerrado."""

    model_config = ConfigDict(extra="forbid")
    format: Literal["geospectrum.wall"]
    version: Literal[1]
    name: str = Field(..., min_length=1, max_length=120)
    layout: dict


class WallImportPreview(BaseModel):
    """Respuesta de `dry_run`: lo que se crearía, sin crearlo."""

    name: str
    layout: dict
    rejected: list[dict]


class WallShareToken(BaseModel):
    """Respuesta de POST /walls/{id}/share: el único lugar donde sale el token."""

    token: str


class SharedWallPublic(BaseModel):
    """GET /walls/shared/{token}: SOLO nombre y layout (sin id, dueño ni fechas)."""

    name: str
    layout: dict
