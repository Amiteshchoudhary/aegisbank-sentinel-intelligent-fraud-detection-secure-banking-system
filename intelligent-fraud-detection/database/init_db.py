#!/usr/bin/env python3
"""Initialize the SQLite database for AegisBank Sentinel."""
from pathlib import Path
import sqlite3


def main() -> None:
    base_dir = Path(__file__).resolve().parent
    schema_path = base_dir / "schema.sql"
    db_path = base_dir / "aegisbank.sqlite"

    schema_sql = schema_path.read_text(encoding="utf-8")
    with sqlite3.connect(db_path) as conn:
        conn.executescript(schema_sql)
        conn.commit()
    print(f"Initialized SQLite database at {db_path}")


if __name__ == "__main__":
    main()
