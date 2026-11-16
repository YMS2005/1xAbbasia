"""One-time migration from SQLite to Postgres.

Usage:
  set DATABASE_URL=postgresql://user:pass@host:port/dbname
  python scripts/migrate_sqlite_to_postgres.py
"""
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

os.environ.setdefault("DATABASE_URL", os.environ.get("DATABASE_URL", ""))
if not os.environ["DATABASE_URL"]:
    print("Set DATABASE_URL first.")
    sys.exit(1)

import app as A

# init schema on Postgres
A.init_db()

import psycopg

sqlite_path = os.environ.get("SQLITE_PATH", "data/abbasia.db")
src = sqlite3.connect(sqlite_path)
src.row_factory = sqlite3.Row
dst = psycopg.connect(A.DATABASE_URL)
dst.row_factory = psycopg.rows.dict_row

tables = [
    "users", "markets", "options", "bets", "announcements", "ledger", "messages",
    "achievements", "seasons", "season_results", "invites", "admin_log", "settings",
]

for table in tables:
    rows = src.execute(f"SELECT * FROM {table}").fetchall()
    if not rows:
        print(f"{table}: 0 rows")
        continue
    cols = [d[0] for d in src.execute(f"SELECT * FROM {table} LIMIT 1").description]
    placeholders = ", ".join(["%s"] * len(cols))
    colnames = ", ".join(cols)
    inserted = 0
    for r in rows:
        vals = [r[c] for c in cols]
        try:
            dst.execute(
                f"INSERT INTO {table} ({colnames}) VALUES ({placeholders}) ON CONFLICT DO NOTHING",
                vals,
            )
            inserted += 1
        except Exception as e:
            print(f"  skip {table} row {vals[:2]}: {e}")
    dst.commit()
    print(f"{table}: {inserted}/{len(rows)} rows")

# reset sequences
for table in ["users", "markets", "options", "bets", "announcements", "ledger", "messages", "seasons", "invites", "admin_log"]:
    try:
        dst.execute(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), COALESCE((SELECT MAX(id) FROM {table}), 1))")
    except Exception as e:
        print(f"  seq {table}: {e}")
dst.commit()
dst.close()
src.close()
print("Migration complete.")
