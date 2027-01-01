"""Migración 023 contra Postgres REAL: los muros guardados con estaciones dadas
de baja pasan a las nuevas y vuelven a cumplir la whitelist."""

import re
from pathlib import Path

import psycopg2
from psycopg2.extras import Json

from src.services.wall_service import ALLOWED_WALL_CHANNELS, validate_wall_layout

SQL = (
    Path(__file__).resolve().parents[2]
    / "deploy/sql/migrations/023_replace_dead_wall_channels.sql"
).read_text(encoding="utf-8")
PAIRS = re.findall(r"\('([^']+)', '([^']+)'\)", SQL)


def _layout(strips):
    channels = [{"channel": c, "label": label} for c, label in strips]
    return {
        "columns": [{"groups": [{"title": "G", "channels": channels}]}],
        "showMetrics": False,
    }


def test_los_destinos_estan_en_el_catalogo_y_los_origenes_no():
    assert len(PAIRS) == 13
    assert {new for _, new in PAIRS} <= ALLOWED_WALL_CHANNELS
    assert not {old for old, _ in PAIRS} & ALLOWED_WALL_CHANNELS


def test_reemplaza_canal_y_etiqueta_sin_tocar_el_resto(_migrated, postgres_dsn):
    before = _layout(
        [
            ("PS.INU..BHZ", "Osaka · INU"),
            ("G.INU.00.BHZ", "Osaka · INU"),
            ("IU.SDV.00.BHZ", "Mérida"),
            ("WA.ZON..HHZ", 'Mi "casa" · ZON'),
            ("IU.MAJO.00.BHZ", "Tokyo · INU"),
        ]
    )
    expected = _layout(
        [
            ("JP.JGF..BHZ", "Osaka · JGF"),
            ("JP.JMN..BHZ", "Osaka · JMN"),
            ("CM.OCA.00.HHZ", "Mérida"),
            ("C1.CO03..BHZ", 'Mi "casa" · CO03'),
            ("IU.MAJO.00.BHZ", "Tokyo · INU"),
        ]
    )
    conn = psycopg2.connect(postgres_dsn)
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO users (email, password_hash, role) "
                "VALUES ('mig023@example.com', 'x', 'viewer') RETURNING id"
            )
            cur.execute(
                "INSERT INTO walls (user_id, name, layout) VALUES (%s, 'm', %s) RETURNING id",
                (cur.fetchone()[0], Json(before)),
            )
            wall_id = cur.fetchone()[0]
            for _ in range(2):  # la segunda pasada prueba la idempotencia
                cur.execute(SQL)
                cur.execute("SELECT layout FROM walls WHERE id = %s", (wall_id,))
                assert cur.fetchone()[0] == expected
        validate_wall_layout(expected)
    finally:
        conn.rollback()
        conn.close()
