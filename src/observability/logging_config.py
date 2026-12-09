"""
Configuración de logging estructurado JSON para el servicio.

Usa python-json-logger para emitir cada línea de log como un objeto JSON
parseable por Loki, Elasticsearch, o cualquier stack de log aggregation.

Campos siempre presentes en cada línea:
- asctime, name, levelname, message  (formato base)
- service="geospectrum"              (campo fijo)
- request_id                         (inyectado por RequestIdFilter cuando disponible)
"""

import logging
import re
import sys

# El token del enlace compartido es credencial portadora: no debe quedar en logs
_SHARED_WALL_PATH_RE = re.compile(r"/walls/shared/[^/\s?\"]+")
_REDACTED = "/walls/shared/<redacted>"


def _redact(value):
    return _SHARED_WALL_PATH_RE.sub(_REDACTED, value) if isinstance(value, str) else value


class TokenRedactFilter(logging.Filter):
    """Reescribe `/walls/shared/<token>` en msg y args. Nunca descarta el registro.

    El access log de uvicorn trae el path en `args` y su AccessFormatter
    desempaqueta esa tupla: se redacta elemento a elemento, sin cambiar la forma.
    Si el path está en el `msg` (p. ej. un f-string), se aplana el mensaje
    formateado: redactar el `msg` solo podría comerse un `%s` y romper el formato.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(_redact(a) for a in record.args)
        elif isinstance(record.args, dict):
            record.args = {k: _redact(v) for k, v in record.args.items()}
        if isinstance(record.msg, str) and _SHARED_WALL_PATH_RE.search(record.msg):
            try:
                record.msg, record.args = _redact(record.getMessage()), None
            except Exception:
                record.msg = _redact(record.msg)
        return True


def install_token_redaction() -> None:
    """Filtro en el logger `uvicorn.access` (no propaga a la raíz: tiene handler
    propio). Idempotente. Los filtros de logger sobreviven al dictConfig de uvicorn."""
    access = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, TokenRedactFilter) for f in access.filters):
        access.addFilter(TokenRedactFilter())


def configure_logging(level: str = "INFO") -> None:
    """Configura el root logger con output JSON estructurado.

    Debe llamarse ANTES de crear la app FastAPI para que todos los loggers
    del proceso hereden la configuración.

    Args:
        level: Nivel de logging (DEBUG, INFO, WARNING, ERROR, CRITICAL).
               Corresponde a la env var LOG_LEVEL.
    """
    install_token_redaction()
    try:
        from pythonjsonlogger import jsonlogger
    except ImportError as exc:  # pragma: no cover
        logging.basicConfig(level=level.upper())
        logging.getLogger(__name__).warning(
            "python-json-logger not installed, falling back to plain text logging: %s", exc
        )
        return

    # Formato base: los campos que queremos en cada línea JSON.
    # pythonjsonlogger serializa los campos del LogRecord cuyos nombres
    # aparecen en el format string, más cualquier extra={} que pase el caller.
    fmt = "%(asctime)s %(name)s %(levelname)s %(message)s"

    class _SeismicJsonFormatter(jsonlogger.JsonFormatter):
        """Extiende JsonFormatter añadiendo campos fijos del servicio."""

        def add_fields(
            self,
            log_record: dict,
            record: logging.LogRecord,
            message_dict: dict,
        ) -> None:
            super().add_fields(log_record, record, message_dict)
            # Campo fijo: identifica el proceso en entornos multi-servicio
            log_record.setdefault("service", "geospectrum")
            # request_id es inyectado por RequestIdFilter; si no está presente
            # (e.g. logs de startup antes del primer request) ponemos "-".
            log_record.setdefault("request_id", "-")

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(_SeismicJsonFormatter(fmt))
    handler.addFilter(TokenRedactFilter())

    # Importar el filter aquí para evitar import circular en startup.
    # request_context importa a logging, pero logging_config no importa
    # a request_context en module-level — solo lo hace aquí, en tiempo de
    # ejecución de configure_logging().
    try:
        from src.observability.request_context import RequestIdFilter

        handler.addFilter(RequestIdFilter())
    except ImportError:
        # Durante tests unitarios de logging_config sin el módulo completo
        pass

    numeric_level = getattr(logging, level.upper(), logging.INFO)

    root = logging.getLogger()
    root.setLevel(numeric_level)
    # Reemplazar handlers existentes (evita duplicación si se llama dos veces)
    root.handlers = [handler]
