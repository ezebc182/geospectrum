"""CRUD de muros SPECTRONET (PR-W2).

Autorización por ownership (no por rol): el service filtra por user_id en el
WHERE; acá solo se exige sesión y se mapean excepciones a HTTP. El 404 de un
muro ajeno es idéntico al de uno inexistente a propósito.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import ValidationError

from src.api.deps import get_current_user
from src.models.user import CurrentUser
from src.models.wall import (
    MAX_WALL_IMPORT_BYTES,
    WallCreate,
    WallImport,
    WallImportPreview,
    WallPublic,
    WallPublicWithReport,
    WallUpdate,
)
from src.services.wall_service import (
    InvalidWallLayoutError,
    WallNameConflictError,
    WallNotFoundError,
    WallService,
    build_global_wall,
    build_wall_templates,
    validate_wall_layout,
)

router = APIRouter(prefix="/walls", tags=["walls"])


def _get_wall_service(request: Request) -> WallService:
    return request.app.state.wall_service


def _parse_wall_id(wall_id: str) -> UUID:
    """Un id que no es UUID (p. ej. una plantilla `region-*`) es un muro inexistente: 404, no 422."""
    try:
        return UUID(wall_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=f"Wall {wall_id} not found") from exc


# Estáticas ANTES que la paramétrica /{wall_id} (gotcha documentado en areas.py)
@router.get("/global")
async def get_global_wall() -> dict:
    """Muro default "Global" (público: la cartelera funciona sin login)."""
    return build_global_wall()


@router.get("/templates")
async def get_wall_templates() -> list[dict]:
    """Plantillas del sistema: Global + regiones temáticas (públicas, de solo lectura)."""
    return build_wall_templates()


@router.post(
    "/templates/{template_id}/use", response_model=WallPublicWithReport, status_code=201
)
async def use_wall_template(
    template_id: str,
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
) -> WallPublicWithReport:
    try:
        wall, rejected = await wall_service.use_template(current_user.id, template_id)
    except WallNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except WallNameConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return WallPublicWithReport(**wall.model_dump(), rejected=rejected)


async def _read_bounded_body(request: Request) -> bytes:
    """Lee el body con tope: 413 por Content-Length o al pasarse, sin leerlo entero antes."""
    declared = request.headers.get("content-length")
    if declared is not None and (not declared.isdigit() or int(declared) > MAX_WALL_IMPORT_BYTES):
        raise HTTPException(status_code=413, detail="El archivo supera 64 KB")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > MAX_WALL_IMPORT_BYTES:
            raise HTTPException(status_code=413, detail="El archivo supera 64 KB")
    return bytes(body)


@router.post("/import", status_code=201)
async def import_wall(
    request: Request,
    response: Response,
    dry_run: bool = False,
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
) -> WallPublicWithReport | WallImportPreview:
    """Importa un archivo de muro: siempre crea uno NUEVO; `dry_run` solo previsualiza.

    El body se lee a mano (no como parámetro pydantic) para poder acotarlo ANTES
    de parsear. Canales fuera de catálogo o duplicados se quitan y se reportan.
    """
    body = await _read_bounded_body(request)
    try:
        payload = WallImport.model_validate_json(body)
    except ValidationError as exc:
        # Sin el valor recibido: el detail no refleja input
        err = exc.errors(include_input=False, include_url=False)[0]
        where = ".".join(str(part) for part in err["loc"]) or "body"
        raise HTTPException(
            status_code=422, detail=f"archivo inválido en {where}: {err['msg']}"
        ) from exc
    try:
        layout, rejected = validate_wall_layout(payload.layout, mode="sanitize")
    except InvalidWallLayoutError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if dry_run:
        response.status_code = 200
        return WallImportPreview(name=payload.name, layout=layout, rejected=rejected)
    try:
        wall = await wall_service.create_with_free_name(current_user.id, payload.name, layout)
    except WallNameConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return WallPublicWithReport(**wall.model_dump(), rejected=rejected)


@router.get("", response_model=list[WallPublic])
async def list_walls(
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
) -> list[WallPublic]:
    return await wall_service.list_for_user(current_user.id)


@router.post("", response_model=WallPublic, status_code=201)
async def create_wall(
    payload: WallCreate,
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
) -> WallPublic:
    try:
        return await wall_service.create(current_user.id, payload.name, payload.layout)
    except WallNameConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except InvalidWallLayoutError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.put("/{wall_id}", response_model=WallPublic)
async def update_wall(
    wall_id: str,
    payload: WallUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
) -> WallPublic:
    try:
        return await wall_service.update(
            _parse_wall_id(wall_id), current_user.id, payload.name, payload.layout
        )
    except WallNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except WallNameConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except InvalidWallLayoutError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# OJO: sin anotación de retorno — un `-> None` con 204 aborta el arranque
@router.delete("/{wall_id}", status_code=204)
async def delete_wall(
    wall_id: str,
    current_user: CurrentUser = Depends(get_current_user),
    wall_service: WallService = Depends(_get_wall_service),
):
    try:
        await wall_service.delete(_parse_wall_id(wall_id), current_user.id)
    except WallNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
