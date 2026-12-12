"""Lightweight dbt-style SQL model runner executing ./models/*.sql in order."""

from __future__ import annotations

import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import MODELS_DIR
from app.db import Database, db as default_db


def run_sql_models(database: Database | None = None, models_dir: Path | None = None) -> list[dict[str, Any]]:
    """Execute all numbered SQL models in ./models/*.sql in lexical order."""
    target_db = database or default_db
    directory = models_dir or MODELS_DIR
    sql_files = sorted(directory.glob("*.sql"))

    results: list[dict[str, Any]] = []
    with target_db.connection() as conn:
        for sql_file in sql_files:
            start = time.perf_counter()
            sql_text = sql_file.read_text(encoding="utf-8")
            conn.execute(sql_text)
            elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
            results.append({"model": sql_file.name, "elapsed_ms": elapsed_ms, "status": "ok"})

    target_db.set_meta("last_model_run", datetime.now(timezone.utc).isoformat())
    return results


if __name__ == "__main__":
    default_db.init_schema()
    res = run_sql_models()
    for r in res:
        print(f"[models] {r['model']} ({r['elapsed_ms']} ms)")
