"""Auditoría de SOLO LECTURA de los layouts de `walls` contra la validación estricta.

Se corre ANTES de activar la validación estricta (F1 de
espectrogramas-muro-editor): el autoguardado hace PUT en cada cambio, así que
un muro guardado que hoy no cumpla empezaría a dar 422 en la cara del usuario.

Lista `id, user_id, regla, canal` por cada violación. Exit 0 sin rechazos,
1 con rechazos. Nunca escribe: solo emite un SELECT y además la sesión se
abre con `default_transaction_read_only=on`.

Uso: ./venv/bin/python -m scripts.audit_wall_layouts --dsn postgresql://...
"""

import argparse
import asyncio
import json
import sys

from src.services.wall_service import InvalidWallLayoutError, validate_wall_layout


async def audit_walls(conn) -> list[dict]:
    """Devuelve una entrada por violación: {id, user_id, rule, channel}."""
    rows = await conn.fetch("SELECT id, user_id, layout FROM walls ORDER BY id")
    report: list[dict] = []
    for row in rows:
        layout = row["layout"]
        if isinstance(layout, str):  # asyncpg no decodifica JSONB
            layout = json.loads(layout)
        # `sanitize` en vez de `strict`: misma aceptación (strict pasa sii
        # sanitize no rechaza nada), pero lista TODOS los canales y no solo el primero
        try:
            _, rejected = validate_wall_layout(layout, mode="sanitize")
        except InvalidWallLayoutError as exc:
            report.append(
                {"id": row["id"], "user_id": row["user_id"], "rule": f"structure: {exc}", "channel": None}
            )
            continue
        report.extend(
            {"id": row["id"], "user_id": row["user_id"], "rule": r["reason"], "channel": r["channel"]}
            for r in rejected
        )
    return report


async def _run(dsn: str) -> list[dict]:
    import asyncpg

    conn = await asyncpg.connect(dsn, server_settings={"default_transaction_read_only": "on"})
    try:
        return await audit_walls(conn)
    finally:
        await conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dsn", required=True, help="DSN de Postgres (se abre en solo lectura)")
    args = parser.parse_args(argv)

    report = asyncio.run(_run(args.dsn))
    for entry in report:
        print(f"{entry['id']}\t{entry['user_id']}\t{entry['rule']}\t{entry['channel'] or '-'}")
    print(f"\n{len(report)} rechazo(s)")
    return 1 if report else 0


if __name__ == "__main__":
    sys.exit(main())
