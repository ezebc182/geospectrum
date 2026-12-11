"""TokenRedactFilter (F8): el token del enlace compartido no llega a los logs."""

import io
import logging

import pytest

from src.observability.logging_config import TokenRedactFilter, configure_logging

TOKEN = "AbCdEfGhIjKlMnOpQrStUv"


@pytest.fixture
def restore_logging():
    root = logging.getLogger()
    access = logging.getLogger("uvicorn.access")
    saved = (root.handlers[:], root.level, access.filters[:], access.handlers[:], access.propagate)
    yield
    root.handlers, root.level = saved[0], saved[1]
    access.filters, access.handlers, access.propagate = saved[2], saved[3], saved[4]


def _access_record() -> logging.LogRecord:
    # Misma forma que emite uvicorn: el path viaja en args, no en msg
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1,
        '%s - "%s %s HTTP/%s" %d',
        ("1.2.3.4:5", "GET", f"/walls/shared/{TOKEN}?x=1", "1.1", 404),
        None,
    )


def test_filtro_redacta_el_path_en_args():
    record = _access_record()
    TokenRedactFilter().filter(record)
    out = record.getMessage()
    assert TOKEN not in out
    assert "/walls/shared/<redacted>?x=1" in out


def test_access_log_de_uvicorn_sale_sin_token(restore_logging):
    configure_logging("INFO")
    access = logging.getLogger("uvicorn.access")
    buf = io.StringIO()
    access.handlers = [logging.StreamHandler(buf)]
    access.propagate = False  # como en la config por defecto de uvicorn

    access.handle(_access_record())

    assert "/walls/shared/<redacted>" in buf.getvalue()
    assert TOKEN not in buf.getvalue()


def test_handler_raiz_redacta(restore_logging):
    configure_logging("INFO")
    buf = io.StringIO()
    logging.getLogger().handlers[0].setStream(buf)
    logging.getLogger("cualquiera").warning("abrió /walls/shared/%s", TOKEN)
    out = buf.getvalue()
    assert "/walls/shared/<redacted>" in out
    assert TOKEN not in out


def test_formatter_real_de_uvicorn_sigue_funcionando():
    from uvicorn.logging import AccessFormatter

    record = _access_record()
    TokenRedactFilter().filter(record)
    out = AccessFormatter('%(client_addr)s - "%(request_line)s" %(status_code)s').format(record)
    assert "/walls/shared/<redacted>?x=1" in out
    assert TOKEN not in out


def test_path_en_el_msg_con_otros_args_no_rompe_el_formato():
    record = logging.LogRecord(
        "x", logging.INFO, __file__, 1, f"GET /walls/shared/{TOKEN} user=%s", ("u1",), None
    )
    TokenRedactFilter().filter(record)
    assert record.getMessage() == "GET /walls/shared/<redacted> user=u1"
