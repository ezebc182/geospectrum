"""Migración 022 (`walls.share_token`), contra Postgres REAL.

Molde: test_station_uptime_migration.py. `_migrated` aplica el glob completo
de deploy/sql/migrations/, así que la columna entra por el camino de prod.
"""

from pathlib import Path

import psycopg2
import pytest

from scripts import apply_migrations as applier

REPO_ROOT = Path(__file__).resolve().parents[2]
DEPLOY_MIGRATIONS_DIR = REPO_ROOT / "deploy" / "sql" / "migrations"


def _run(dsn: str, sql: str, params=()):
    conn = psycopg2.connect(dsn)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall() if cur.description else None
    finally:
        conn.close()


@pytest.fixture
def seeded_wall(_migrated):
    """Un muro creado SIN token (como los previos a la 022)."""
    user_id = _run(
        _migrated,
        "INSERT INTO users (email, password_hash, role) VALUES ('m22@example.com', 'x', 'viewer') "
        "RETURNING id",
    )[0][0]
    _run(
        _migrated,
        "INSERT INTO walls (user_id, name, layout) VALUES (%s, 'Previo', '{}'::jsonb)",
        (user_id,),
    )
    yield _migrated
    _run(_migrated, "DELETE FROM walls")
    _run(_migrated, "DELETE FROM users")


def test_muros_previos_quedan_sin_token(seeded_wall):
    assert _run(seeded_wall, "SELECT share_token FROM walls") == [(None,)]


async def test_segunda_aplicacion_de_la_022_es_no_op(seeded_wall, monkeypatch):
    monkeypatch.setattr(applier, "MIGRATION_DIRS", (DEPLOY_MIGRATIONS_DIR,))
    assert any(p.name.startswith("022_") for p in applier.collect_migration_files())

    await applier.apply_migrations(seeded_wall)

    assert _run(seeded_wall, "SELECT name, share_token FROM walls") == [("Previo", None)]
    assert _run(
        seeded_wall,
        "SELECT count(*) FROM pg_indexes WHERE indexname = 'walls_share_token_uq'",
    ) == [(1,)]


def test_token_unico_pero_muchos_null(seeded_wall):
    user_id = _run(seeded_wall, "SELECT user_id FROM walls")[0][0]
    for name in ("B", "C"):
        _run(
            seeded_wall,
            "INSERT INTO walls (user_id, name, layout) VALUES (%s, %s, '{}'::jsonb)",
            (user_id, name),
        )
    _run(seeded_wall, "UPDATE walls SET share_token = 'tok' WHERE name = 'B'")
    with pytest.raises(psycopg2.errors.UniqueViolation):
        _run(seeded_wall, "UPDATE walls SET share_token = 'tok' WHERE name = 'C'")
