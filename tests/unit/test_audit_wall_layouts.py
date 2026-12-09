"""Auditoría de solo lectura de layouts de muros (F1 de espectrogramas-muro-editor)."""

import json
from uuid import uuid4

import pytest

from scripts.audit_wall_layouts import audit_walls

pytestmark = pytest.mark.asyncio

VALID = {
    "columns": [{"groups": [{"title": "A", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "a"}]}]}],
    "showMetrics": False,
}


class _ReadOnlyConn:
    """Conexión falsa: devuelve filas a un SELECT y revienta ante cualquier escritura."""

    def __init__(self, rows):
        self._rows = rows
        self.queries: list[str] = []

    async def fetch(self, query, *args):
        self.queries.append(query)
        if not query.lstrip().upper().startswith("SELECT"):
            raise AssertionError(f"escritura prohibida: {query}")
        return self._rows

    async def execute(self, query, *args):
        raise AssertionError(f"escritura prohibida: {query}")

    executemany = execute
    fetchrow = fetch
    fetchval = fetch


def _row(layout):
    # asyncpg devuelve el JSONB como string
    return {"id": uuid4(), "user_id": uuid4(), "layout": json.dumps(layout)}


async def test_fila_valida_no_reporta_nada():
    conn = _ReadOnlyConn([_row(VALID)])
    assert await audit_walls(conn) == []


async def test_canal_fuera_de_whitelist_reportado_con_id_regla_y_canal():
    bad = json.loads(json.dumps(VALID))
    bad["columns"][0]["groups"][0]["channels"].append({"channel": "XX.NADA..BHZ", "label": "b"})
    row = _row(bad)
    conn = _ReadOnlyConn([_row(VALID), row])

    report = await audit_walls(conn)

    assert report == [
        {"id": row["id"], "user_id": row["user_id"], "rule": "notAllowed", "channel": "XX.NADA..BHZ"}
    ]


async def test_error_estructural_reportado_sin_canal():
    bad = {**VALID, "foo": 1}
    row = _row(bad)

    report = await audit_walls(_ReadOnlyConn([row]))

    assert len(report) == 1
    assert report[0]["id"] == row["id"]
    assert report[0]["rule"].startswith("structure:")
    assert report[0]["channel"] is None


async def test_solo_emite_select():
    conn = _ReadOnlyConn([_row(VALID)])
    await audit_walls(conn)
    assert conn.queries and all(q.lstrip().upper().startswith("SELECT") for q in conn.queries)
