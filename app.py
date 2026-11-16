#!/usr/bin/env python3
"""
1xAbbasia — a private, fake-points betting house.

Two kinds of people:
  * The House (admin) — posts announcements, opens markets, settles results.
  * Guests          — bet their fake points on the listed participants.

Payouts are parimutuel: every stake goes into one pot, and whoever backed the
winning participant splits the whole pot in proportion to their stake.
"""

from __future__ import annotations

import csv
import io
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import wraps
from html import escape
from pathlib import Path

from flask import Flask, Response, g, jsonify, request, send_file, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = Path(os.environ.get("DB_PATH", DATA_DIR / "abbasia.db"))
DATABASE_URL = os.environ.get("DATABASE_URL", "")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)
USE_PG = bool(DATABASE_URL)

STARTING_POINTS = int(os.environ.get("STARTING_POINTS", "1000"))
DAILY_BONUS = int(os.environ.get("DAILY_BONUS", "100"))
DAILY_COOLDOWN_HOURS = 20
MAX_STAKE = 1_000_000
SECRET_FILE = DATA_DIR / "secret_key"
BACKUP_DIR = DATA_DIR / "backups"

DEFAULT_SETTINGS = {
    "registration_mode": "open",  # open | invite | closed
    "auto_announce_close": "1",
    "chat_default": "1",
    "season_days": "7",
}

# Ordered catalogue; labels live in the frontend i18n dictionary.
ACHIEVEMENT_CODES = [
    "first_bet",
    "first_win",
    "win_streak_3",
    "win_streak_5",
    "big_win",
    "underdog",
    "ten_bets",
    "high_roller",
    "points_5k",
    "daily_7",
    "chatterbox",
    "comeback",
    "first_casino_win",
    "blackjack_natural",
    "slot_jackpot",
    "roulette_big_win",
]


def load_secret_key() -> str:
    env_key = os.environ.get("SECRET_KEY")
    if env_key:
        return env_key
    if SECRET_FILE.exists():
        return SECRET_FILE.read_text(encoding="utf-8").strip()
    key = secrets.token_hex(32)
    SECRET_FILE.write_text(key, encoding="utf-8")
    return key


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(
    SECRET_KEY=load_secret_key(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(days=60),
    JSON_SORT_KEYS=False,
)

SCHEMA = """
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'guest',
    points        INTEGER NOT NULL DEFAULT 0,
    last_bonus_at TEXT,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS markets (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    title             TEXT NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    category          TEXT NOT NULL DEFAULT 'other',
    status            TEXT NOT NULL DEFAULT 'open',
    closes_at         TEXT NOT NULL,
    created_by        INTEGER NOT NULL REFERENCES users(id),
    created_at        TEXT NOT NULL,
    settled_option_id INTEGER,
    settled_at        TEXT
);

CREATE TABLE IF NOT EXISTS options (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    market_id  INTEGER NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    market_id  INTEGER NOT NULL REFERENCES markets(id),
    option_id  INTEGER NOT NULL REFERENCES options(id),
    amount     INTEGER NOT NULL,
    payout     INTEGER,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL DEFAULT '',
    urgent     INTEGER NOT NULL DEFAULT 0,
    pinned     INTEGER NOT NULL DEFAULT 0,
    market_id  INTEGER REFERENCES markets(id) ON DELETE SET NULL,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    delta         INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reason        TEXT NOT NULL,
    market_id     INTEGER,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    market_id  INTEGER NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS achievements (
    user_id   INTEGER NOT NULL REFERENCES users(id),
    code      TEXT NOT NULL,
    earned_at TEXT NOT NULL,
    PRIMARY KEY (user_id, code)
);

CREATE TABLE IF NOT EXISTS seasons (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    ends_at   TEXT NOT NULL,
    closed_at TEXT
);

CREATE TABLE IF NOT EXISTS season_results (
    season_id INTEGER NOT NULL REFERENCES seasons(id),
    user_id   INTEGER NOT NULL REFERENCES users(id),
    rank      INTEGER NOT NULL,
    points    INTEGER NOT NULL,
    wins      INTEGER NOT NULL,
    PRIMARY KEY (season_id, user_id)
);

CREATE TABLE IF NOT EXISTS invites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE,
    note       TEXT NOT NULL DEFAULT '',
    max_uses   INTEGER NOT NULL DEFAULT 1,
    uses       INTEGER NOT NULL DEFAULT 0,
    revoked    INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id    INTEGER NOT NULL REFERENCES users(id),
    action      TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id   INTEGER,
    detail      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bets_market ON bets(market_id);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_option ON bets(option_id);
CREATE INDEX IF NOT EXISTS idx_options_market ON options(market_id);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_market ON messages(market_id, id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_log(id);
"""


# --------------------------------------------------------------------------- #
# Small helpers
# --------------------------------------------------------------------------- #

def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def now_iso() -> str:
    return iso(now_utc())


def parse_iso(value: str) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        clean = value.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(clean)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _pg_sql(sql: str) -> str:
    sql = sql.replace("BEGIN IMMEDIATE", "BEGIN")
    sql = sql.replace("COLLATE NOCASE", "")
    out = []
    in_single = in_double = False
    for ch in sql:
        if ch == "'" and not in_double:
            in_single = not in_single
            out.append(ch)
        elif ch == '"' and not in_single:
            in_double = not in_double
            out.append(ch)
        elif ch == "?" and not in_single and not in_double:
            out.append("%s")
        else:
            out.append(ch)
    sql = "".join(out)
    upper = sql.upper()
    if "INSERT OR IGNORE" in upper:
        sql = sql.replace("INSERT OR IGNORE INTO", "INSERT INTO")
        sql = sql.rstrip()
        if not sql.upper().endswith("NOTHING"):
            sql = sql.rstrip(";") + " ON CONFLICT DO NOTHING"
    return sql


def _pg_schema(sql: str) -> str:
    sql = sql.replace("PRAGMA journal_mode = WAL;\n", "")
    sql = sql.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
    sql = sql.replace("COLLATE NOCASE", "")
    return sql


class _PgConnection:
    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql, params=()):
        return self._conn.cursor().execute(_pg_sql(sql), params)

    def executescript(self, sql):
        sql = _pg_schema(sql)
        for stmt in sql.split(";"):
            stmt = stmt.strip()
            if stmt:
                self._conn.cursor().execute(_pg_sql(stmt))
        self._conn.commit()

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()

    def cursor(self):
        return self._conn.cursor()


def get_db():
    if "db" in g:
        return g.db
    if USE_PG:
        import psycopg

        conn = psycopg.connect(DATABASE_URL, row_factory=psycopg.rows.dict_row)
        g.db = _PgConnection(conn)
    else:
        conn = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_exc=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


@contextmanager
def write_tx():
    conn = get_db()
    if not USE_PG:
        conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    else:
        conn.commit()


def init_db() -> None:
    if USE_PG:
        import psycopg

        conn = _PgConnection(psycopg.connect(DATABASE_URL))
    else:
        conn = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
        conn.row_factory = sqlite3.Row
    try:
        if USE_PG:
            conn.executescript(_pg_schema(SCHEMA))
        else:
            conn.executescript(SCHEMA)
        ensure_column(conn, "markets", "chat_enabled", "INTEGER NOT NULL DEFAULT 1")
        ensure_column(conn, "markets", "closed_announced", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(conn, "users", "last_seen_at", "TEXT")
        ensure_column(conn, "users", "removed_at", "TEXT")
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (key, value))
        count = conn.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").fetchone()["n"]
        if count == 0:
            username = os.environ.get("ADMIN_USERNAME", "house")
            password = os.environ.get("ADMIN_PASSWORD", "house1234")
            conn.execute(
                """INSERT INTO users (username, display_name, password_hash, role, points, created_at)
                   VALUES (?, ?, ?, 'admin', ?, ?)""",
                (
                    username,
                    os.environ.get("ADMIN_NAME", "The House"),
                    generate_password_hash(password, method="pbkdf2:sha256"),
                    10_000,
                    now_iso(),
                ),
            )
            print("=" * 62)
            print("  The House account was created:")
            print(f"    username: {username}")
            print(f"    password: {password}")
            print("  Change the password from the admin panel after signing in.")
            print("=" * 62)
        ensure_season(conn)
    finally:
        conn.close()


def ensure_column(conn, table: str, column: str, ddl: str) -> None:
    if USE_PG:
        cols = {r["column_name"] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name = %s", (table,)
        ).fetchall()}
    else:
        cols = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def get_setting(key: str, default: str = "") -> str:
    row = get_db().execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def audit(conn: sqlite3.Connection, action: str, target_type: str, target_id: int | None, detail: str = "") -> None:
    uid = g.user["id"] if getattr(g, "user", None) else None
    if uid is None:
        return
    conn.execute(
        """INSERT INTO admin_log (actor_id, action, target_type, target_id, detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (uid, action, target_type, target_id, detail[:400], now_iso()),
    )



def current_user() -> sqlite3.Row | None:
    uid = session.get("uid")
    if not uid:
        return None
    row = get_db().execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if row is None or ("removed_at" in row.keys() and row["removed_at"]):
        session.clear()
        return None
    return row


def require_login(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None:
            return api_error("auth_required", 401)
        g.user = user
        return fn(*args, **kwargs)

    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None:
            return api_error("auth_required", 401)
        if user["role"] != "admin":
            return api_error("admin_only", 403)
        g.user = user
        return fn(*args, **kwargs)

    return wrapper


def api_error(code: str, status: int = 400, **extra):
    payload = {"error": code}
    payload.update(extra)
    return jsonify(payload), status


def json_body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def clean(value, max_len: int) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split()).strip()[:max_len]


def clean_multiline(value, max_len: int) -> str:
    if not isinstance(value, str):
        return ""
    text = value.replace("\r\n", "\n").strip()
    return text[:max_len]


def as_int(value) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    return None


# --------------------------------------------------------------------------- #
# Serialisers
# --------------------------------------------------------------------------- #

def user_payload(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "role": row["role"],
        "points": row["points"],
        "created_at": row["created_at"],
        "removed": bool(row["removed_at"]) if "removed_at" in row.keys() else False,
    }


def auto_lock_markets(conn: sqlite3.Connection) -> None:
    due = conn.execute(
        "SELECT * FROM markets WHERE status = 'open' AND closes_at <= ?", (now_iso(),)
    ).fetchall()
    if not due:
        return
    auto_post = get_setting("auto_announce_close", "1") == "1"
    for market in due:
        conn.execute("UPDATE markets SET status = 'locked' WHERE id = ?", (market["id"],))
        if auto_post and not market["closed_announced"]:
            conn.execute(
                """INSERT INTO announcements (title, body, urgent, pinned, market_id, created_by, created_at)
                   VALUES (?, ?, 0, 0, ?, ?, ?)""",
                (
                    f"Betting closed: {market['title']}"[:140],
                    "The board is locked. Waiting for the House to settle the result.",
                    market["id"],
                    market["created_by"],
                    now_iso(),
                ),
            )
        conn.execute("UPDATE markets SET closed_announced = 1 WHERE id = ?", (market["id"],))


def build_market(market: sqlite3.Row, options: list[sqlite3.Row], my_bets: list[sqlite3.Row]) -> dict:
    total = sum(o["pool"] for o in options)
    win_label = None
    opts = []
    for o in options:
        if o["pool"] > 0:
            multiplier = round(total / o["pool"], 2)
        else:
            multiplier = None
        opts.append(
            {
                "id": o["id"],
                "label": o["label"],
                "pool": o["pool"],
                "share": round(o["pool"] / total, 4) if total else 0,
                "multiplier": multiplier,
                "backers": o["backers"],
            }
        )
        if market["settled_option_id"] == o["id"]:
            win_label = o["label"]

    mine = [
        {
            "id": b["id"],
            "option_id": b["option_id"],
            "amount": b["amount"],
            "payout": b["payout"],
            "created_at": b["created_at"],
        }
        for b in my_bets
    ]

    return {
        "id": market["id"],
        "title": market["title"],
        "description": market["description"],
        "category": market["category"],
        "status": market["status"],
        "closes_at": market["closes_at"],
        "created_at": market["created_at"],
        "creator_id": market["created_by"] if "created_by" in market.keys() else None,
        "creator_name": market["creator_name"] if "creator_name" in market.keys() else "House",
        "settled_option_id": market["settled_option_id"],
        "settled_at": market["settled_at"],
        "settled_option_label": win_label,
        "total_pool": total,
        "bet_count": sum(o["bets"] for o in options),
        "chat_enabled": bool(market["chat_enabled"]) if "chat_enabled" in market.keys() else True,
        "options": opts,
        "my_stake": sum(b["amount"] for b in mine),
        "my_bets": mine,
    }


def market_bundle(conn: sqlite3.Connection, market_ids: list[int] | None = None,
                  user_id: int | None = None) -> dict[int, dict]:
    """Fetch markets + option pools + the viewer's bets, grouped by market id."""
    if market_ids is not None and not market_ids:
        return {}

    where = ""
    params: tuple = ()
    if market_ids is not None:
        where = f"WHERE m.id IN ({','.join('?' for _ in market_ids)})"
        params = tuple(market_ids)

    markets = {
        row["id"]: row
        for row in conn.execute(
            f"""SELECT m.*, u.display_name AS creator_name
                FROM markets m JOIN users u ON u.id = m.created_by
                {where}
                ORDER BY CASE m.status WHEN 'open' THEN 0 WHEN 'locked' THEN 1 ELSE 2 END,
                         m.closes_at ASC, m.id DESC""",
            params,
        ).fetchall()
    }
    if not markets:
        return {}

    ids = tuple(markets.keys())
    placeholders = ",".join("?" for _ in ids)
    option_rows = conn.execute(
        f"""SELECT o.id, o.market_id, o.label, o.sort_order,
                   COALESCE(SUM(b.amount), 0) AS pool,
                   COUNT(b.id) AS bets,
                   COUNT(DISTINCT b.user_id) AS backers
            FROM options o
            LEFT JOIN bets b ON b.option_id = o.id
            WHERE o.market_id IN ({placeholders})
            GROUP BY o.id
            ORDER BY o.sort_order ASC, o.id ASC""",
        ids,
    ).fetchall()

    my_bets: dict[int, list[sqlite3.Row]] = {}
    if user_id:
        rows = conn.execute(
            f"""SELECT * FROM bets
                WHERE user_id = ? AND market_id IN ({placeholders})
                ORDER BY id ASC""",
            (user_id, *ids),
        ).fetchall()
        for row in rows:
            my_bets.setdefault(row["market_id"], []).append(row)

    grouped: dict[int, list[sqlite3.Row]] = {}
    for row in option_rows:
        grouped.setdefault(row["market_id"], []).append(row)

    return {
        mid: build_market(m, grouped.get(mid, []), my_bets.get(mid, []))
        for mid, m in markets.items()
    }


def announcement_payload(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "body": row["body"],
        "urgent": bool(row["urgent"]),
        "pinned": bool(row["pinned"]),
        "market_id": row["market_id"],
        "author_name": row["author_name"],
        "created_at": row["created_at"],
    }


# --------------------------------------------------------------------------- #
# Achievements, profiles, seasons
# --------------------------------------------------------------------------- #

def achievement_rows(conn: sqlite3.Connection, uid: int) -> list[dict]:
    earned = {
        row["code"]: row["earned_at"]
        for row in conn.execute("SELECT code, earned_at FROM achievements WHERE user_id = ?", (uid,)).fetchall()
    }
    return [
        {"code": code, "earned_at": earned.get(code)}
        for code in ACHIEVEMENT_CODES
        if code in earned
    ]


def _streaks(settled: list[sqlite3.Row]) -> tuple[int, int]:
    current = best = 0
    for bet in settled:
        if bet["payout"] is None:
            continue
        if bet["payout"] > bet["amount"]:
            current += 1
            best = max(best, current)
        elif bet["payout"] < bet["amount"]:
            current = 0
    return current, best


def _daily_streak(conn: sqlite3.Connection, uid: int) -> int:
    rows = conn.execute(
        "SELECT created_at FROM ledger WHERE user_id = ? AND reason = 'daily_bonus' "
        "ORDER BY created_at ASC",
        (uid,),
    ).fetchall()
    days = sorted({parse_iso(r["created_at"]).date() for r in rows if parse_iso(r["created_at"])})
    best = run = 0
    previous = None
    for day in days:
        if previous is not None and (day - previous).days == 1:
            run += 1
        else:
            run = 1
        best = max(best, run)
        previous = day
    return best


def sync_achievements(conn: sqlite3.Connection, uid: int) -> list[str]:
    """Recompute the badge catalogue for one player; returns newly earned codes."""
    user = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if user is None:
        return []
    bets = conn.execute(
        "SELECT id, market_id, amount, payout FROM bets WHERE user_id = ? ORDER BY id ASC", (uid,)
    ).fetchall()
    settled = [b for b in bets if b["payout"] is not None]
    wins = [b for b in settled if b["payout"] > b["amount"]]
    losses = [b for b in settled if b["payout"] < b["amount"]]
    current_streak, best_streak = _streaks(settled)
    codes: set[str] = set()

    if bets:
        codes.add("first_bet")
    if wins:
        codes.add("first_win")
    if best_streak >= 3:
        codes.add("win_streak_3")
    if best_streak >= 5:
        codes.add("win_streak_5")
    if any(b["payout"] >= 500 for b in wins):
        codes.add("big_win")
    if len(bets) >= 10:
        codes.add("ten_bets")
    if any(b["amount"] >= 1000 for b in bets):
        codes.add("high_roller")
    if user["points"] >= 5000:
        codes.add("points_5k")
    if _daily_streak(conn, uid) >= 7:
        codes.add("daily_7")
    if conn.execute("SELECT COUNT(*) AS n FROM messages WHERE user_id = ?", (uid,)).fetchone()["n"] >= 50:
        codes.add("chatterbox")

    # Underdog: a winning bet on an option that carried at most a third of the pot.
    if wins:
        pools: dict[int, list[int]] = {}
        for row in conn.execute(
            """SELECT m.id AS market_id, m.settled_option_id, b.option_id, b.amount
               FROM markets m JOIN bets b ON b.market_id = m.id
               WHERE m.status = 'settled'"""
        ).fetchall():
            entry = pools.setdefault(row["market_id"], [0, 0, row["settled_option_id"]])
            entry[0] += row["amount"]
            if row["option_id"] == row["settled_option_id"]:
                entry[1] += row["amount"]
        for bet in wins:
            pool = pools.get(bet["market_id"])
            if pool and pool[1] and pool[0] / pool[1] >= 3:
                codes.add("underdog")
                break

    # Comeback: a win straight after three losses.
    run = 0
    for bet in settled:
        if bet["payout"] > bet["amount"]:
            if run >= 3:
                codes.add("comeback")
                break
            run = 0
        elif bet["payout"] < bet["amount"]:
            run += 1

    existing = {
        row["code"] for row in conn.execute("SELECT code FROM achievements WHERE user_id = ?", (uid,)).fetchall()
    }
    new_codes = sorted(codes - existing, key=ACHIEVEMENT_CODES.index)
    for code in new_codes:
        conn.execute(
            "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, ?, ?)",
            (uid, code, now_iso()),
        )
    return new_codes


def market_multipliers(conn: sqlite3.Connection) -> dict[int, dict]:
    """market_id -> {option_id: multiplier} for settled markets."""
    rows = conn.execute(
        """SELECT b.market_id, b.option_id, SUM(b.amount) AS pool
           FROM bets b JOIN markets m ON m.id = b.market_id
           WHERE m.status = 'settled'
           GROUP BY b.market_id, b.option_id"""
    ).fetchall()
    totals: dict[int, int] = {}
    per: dict[int, dict[int, int]] = {}
    for row in rows:
        totals[row["market_id"]] = totals.get(row["market_id"], 0) + row["pool"]
        per.setdefault(row["market_id"], {})[row["option_id"]] = row["pool"]
    result: dict[int, dict] = {}
    for mid, total in totals.items():
        result[mid] = {
            option: round(total / stake, 2) for option, stake in per[mid].items() if stake > 0
        }
    return result


def user_profile(conn: sqlite3.Connection, uid: int) -> dict | None:
    user = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if user is None or user["removed_at"]:
        return None

    bets = conn.execute(
        """SELECT b.*, m.title AS market_title, m.settled_at, o.label AS option_label
           FROM bets b JOIN markets m ON m.id = b.market_id
           JOIN options o ON o.id = b.option_id
           WHERE b.user_id = ? ORDER BY b.id ASC""",
        (uid,),
    ).fetchall()
    settled = [b for b in bets if b["payout"] is not None]
    wins = [b for b in settled if b["payout"] > b["amount"]]
    losses = [b for b in settled if b["payout"] < b["amount"]]
    staked = sum(b["amount"] for b in bets)
    returned = sum(b["payout"] for b in settled)
    current_streak, best_streak = _streaks(settled)
    multipliers = market_multipliers(conn)
    best_mult = 0.0
    for bet in wins:
        best_mult = max(best_mult, multipliers.get(bet["market_id"], {}).get(bet["option_id"], 0.0))

    rank_row = conn.execute(
        """SELECT COUNT(*) + 1 AS rank FROM (
               SELECT u.id, u.points,
                      COALESCE(SUM(CASE WHEN b.payout IS NOT NULL THEN b.payout - b.amount END), 0) AS net
               FROM users u LEFT JOIN bets b ON b.user_id = u.id
               WHERE u.removed_at IS NULL AND u.role = 'guest'
               GROUP BY u.id
           ) ranked
           WHERE ranked.points > ? OR (ranked.points = ? AND ranked.net > ?)""",
        (user["points"], user["points"], sum(b["payout"] - b["amount"] for b in settled)),
    ).fetchone()["rank"]

    recent = [
        {
            "id": b["id"],
            "market_id": b["market_id"],
            "market_title": b["market_title"],
            "option_label": b["option_label"],
            "amount": b["amount"],
            "payout": b["payout"],
            "won": b["payout"] > b["amount"],
            "settled_at": b["settled_at"],
        }
        for b in sorted(settled, key=lambda r: r["id"], reverse=True)[:10]
    ]

    # Rivalries: settled markets both players bet on.
    shared = conn.execute(
        """SELECT b.market_id, b.user_id, b.payout - b.amount AS net
           FROM bets b JOIN markets m ON m.id = b.market_id
           WHERE m.status = 'settled'
             AND b.market_id IN (SELECT market_id FROM bets WHERE user_id = ?)
             AND b.user_id != ?""",
        (uid, uid),
    ).fetchall()
    mine = {
        row["market_id"]: row["net"]
        for row in conn.execute(
            """SELECT b.market_id, b.payout - b.amount AS net
               FROM bets b JOIN markets m ON m.id = b.market_id
               WHERE m.status = 'settled' AND b.user_id = ?""",
            (uid,),
        ).fetchall()
    }
    rivals: dict[int, dict] = {}
    for row in shared:
        entry = rivals.setdefault(row["user_id"], {"id": row["user_id"], "wins": 0, "losses": 0, "net": 0})
        my_net = mine.get(row["market_id"], 0)
        if my_net > row["net"]:
            entry["wins"] += 1
        elif my_net < row["net"]:
            entry["losses"] += 1
        entry["net"] += my_net
    if rivals:
        names = {
            row["id"]: row
            for row in conn.execute(
                f"SELECT id, display_name, username, role FROM users WHERE id IN ({','.join('?' for _ in rivals)})",
                tuple(rivals.keys()),
            ).fetchall()
        }
        for rid, entry in rivals.items():
            info = names.get(rid)
            if info is None:
                entry["_gone"] = True
                continue
            entry["display_name"] = info["display_name"]
            entry["username"] = info["username"]
            entry["role"] = info["role"]
        rivals = {rid: entry for rid, entry in rivals.items() if not entry.get("_gone")}
    rival_list = sorted(rivals.values(), key=lambda r: (-(r["wins"] + r["losses"]), -r["net"]))[:3]

    return {
        "user": {
            **user_payload(user),
            "last_bonus_at": user["last_bonus_at"],
        },
        "stats": {
            "rank": rank_row,
            "bets": len(bets),
            "settled": len(settled),
            "wins": len(wins),
            "losses": len(losses),
            "win_rate": round(len(wins) / len(settled), 3) if settled else 0,
            "staked": staked,
            "returned": returned,
            "net": returned - sum(b["amount"] for b in settled),
            "biggest_win": max((b["payout"] for b in wins), default=0),
            "best_multiplier": best_mult,
            "streak": current_streak,
            "best_streak": best_streak,
        },
        "achievements": achievement_rows(conn, uid),
        "recent": recent,
        "rivals": rival_list,
    }


def season_start(now: datetime | None = None, days: int = 7) -> datetime:
    now = now or now_utc()
    days = max(1, int(days))
    anchor = datetime(2024, 1, 1, tzinfo=timezone.utc)  # a Monday
    elapsed = (now.date() - anchor.date()).days
    return anchor + timedelta(days=(elapsed // days) * days)


def _setting_from(conn: sqlite3.Connection, key: str, default: str) -> str:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def season_standings(conn: sqlite3.Connection, start: datetime, end: datetime, limit: int = 10) -> list[dict]:
    rows = conn.execute(
        """SELECT u.id, u.display_name, u.username, u.role,
                  COALESCE(SUM(b.payout - b.amount), 0) AS net,
                  SUM(CASE WHEN b.payout > b.amount THEN 1 ELSE 0 END) AS wins,
                  COUNT(b.id) AS bets
           FROM bets b
           JOIN markets m ON m.id = b.market_id
           JOIN users u ON u.id = b.user_id
           WHERE m.status = 'settled' AND m.settled_at >= ? AND m.settled_at < ?
             AND u.removed_at IS NULL AND u.role = 'guest'
           GROUP BY u.id
           ORDER BY net DESC, wins DESC, u.id ASC
           LIMIT ?""",
        (iso(start), iso(end), limit),
    ).fetchall()
    return [
        {
            "rank": i,
            "id": r["id"],
            "display_name": r["display_name"],
            "username": r["username"],
            "role": r["role"],
            "points": r["net"],
            "wins": r["wins"],
            "bets": r["bets"],
        }
        for i, r in enumerate(rows, start=1)
    ]


def ensure_season(conn: sqlite3.Connection) -> None:
    now = now_utc()
    latest = conn.execute("SELECT * FROM seasons ORDER BY starts_at DESC LIMIT 1").fetchone()
    if latest is None:
        days = max(1, int(_setting_from(conn, "season_days", "7")))
        start = season_start(now, days)
        conn.execute(
            "INSERT INTO seasons (name, starts_at, ends_at) VALUES (?, ?, ?)",
            (start.strftime("%d %b %Y"), iso(start), iso(start + timedelta(days=days))),
        )
        return
    for _ in range(60):
        latest = conn.execute("SELECT * FROM seasons ORDER BY starts_at DESC LIMIT 1").fetchone()
        end = parse_iso(latest["ends_at"])
        if end is None or end > now:
            break
        if latest["closed_at"] is None:
            standings = season_standings(conn, parse_iso(latest["starts_at"]), end, 20)
            for row in standings:
                if USE_PG:
                    conn.execute(
                        "INSERT INTO season_results (season_id, user_id, rank, points, wins) "
                        "VALUES (%s, %s, %s, %s, %s) "
                        "ON CONFLICT (season_id, user_id) DO UPDATE SET rank=EXCLUDED.rank, points=EXCLUDED.points, wins=EXCLUDED.wins",
                        (latest["id"], row["id"], row["rank"], row["points"], row["wins"]),
                    )
                else:
                    conn.execute(
                        "INSERT OR REPLACE INTO season_results (season_id, user_id, rank, points, wins) "
                        "VALUES (?, ?, ?, ?, ?)",
                        (latest["id"], row["id"], row["rank"], row["points"], row["wins"]),
                    )
            conn.execute("UPDATE seasons SET closed_at = ? WHERE id = ?", (iso(end), latest["id"]))
        days = max(1, int(_setting_from(conn, "season_days", "7")))
        conn.execute(
            "INSERT INTO seasons (name, starts_at, ends_at) VALUES (?, ?, ?)",
            (end.strftime("%d %b %Y"), iso(end), iso(end + timedelta(days=days))),
        )
    # Keep the table tidy over long breaks.
    conn.execute("DELETE FROM seasons WHERE closed_at IS NULL AND id NOT IN "
                 "(SELECT id FROM seasons ORDER BY starts_at DESC LIMIT 1)")


def hall_of_fame(conn: sqlite3.Connection) -> dict:
    ensure_season(conn)
    seasons = conn.execute(
        "SELECT * FROM seasons WHERE closed_at IS NOT NULL ORDER BY starts_at DESC LIMIT 12"
    ).fetchall()
    archives = []
    for season in seasons:
        rows = conn.execute(
            """SELECT r.rank, r.points, r.wins, u.id, u.display_name, u.username, u.role
               FROM season_results r JOIN users u ON u.id = r.user_id
               WHERE r.season_id = ? AND r.rank <= 3 AND u.removed_at IS NULL ORDER BY r.rank ASC""",
            (season["id"],),
        ).fetchall()
        archives.append(
            {
                "id": season["id"],
                "name": season["name"],
                "starts_at": season["starts_at"],
                "ends_at": season["ends_at"],
                "top": [
                    {
                        "rank": r["rank"],
                        "id": r["id"],
                        "display_name": r["display_name"],
                        "username": r["username"],
                        "role": r["role"],
                        "points": r["points"],
                        "wins": r["wins"],
                    }
                    for r in rows
                ],
            }
        )
    current = conn.execute("SELECT * FROM seasons WHERE closed_at IS NULL ORDER BY starts_at DESC LIMIT 1").fetchone()
    live = []
    if current:
        live = season_standings(conn, parse_iso(current["starts_at"]), parse_iso(current["ends_at"]), 10)
    return {
        "current": {
            "name": current["name"] if current else "",
            "starts_at": current["starts_at"] if current else None,
            "ends_at": current["ends_at"] if current else None,
            "standings": live,
        },
        "archive": archives,
    }


def market_history(conn: sqlite3.Connection, mid: int) -> list[dict]:
    rows = conn.execute(
        "SELECT amount, created_at FROM bets WHERE market_id = ? ORDER BY id ASC", (mid,)
    ).fetchall()
    total = 0
    points = []
    for row in rows:
        total += row["amount"]
        points.append({"t": row["created_at"], "pot": total})
    if len(points) > 60:
        step = len(points) / 60
        points = [points[min(len(points) - 1, int(i * step))] for i in range(60)] + [points[-1]]
        seen = set()
        unique = []
        for point in points:
            if point["t"] not in seen:
                seen.add(point["t"])
                unique.append(point)
        points = unique
    return points


def chat_payload(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "display_name": row["display_name"],
        "username": row["username"],
        "role": row["role"],
        "body": row["body"],
        "created_at": row["created_at"],
    }


# --------------------------------------------------------------------------- #
# Auth
# --------------------------------------------------------------------------- #

@app.post("/api/auth/register")
def register():
    data = json_body()
    username = clean(data.get("username"), 24)
    display_name = clean(data.get("display_name"), 32) or username
    password = data.get("password") if isinstance(data.get("password"), str) else ""

    if not username or not all(c.isalnum() or c in "._-" for c in username) or len(username) < 3:
        return api_error("username_invalid")
    if len(password) < 6:
        return api_error("password_short")
    if len(password) > 200:
        return api_error("password_short")

    mode = get_setting("registration_mode", "open")
    if mode == "closed":
        return api_error("registration_closed", 403)
    invite_code = clean(data.get("invite"), 32).upper()
    invite = None
    if mode == "invite":
        if not invite_code:
            return api_error("invite_required", 403)
        invite = get_db().execute(
            "SELECT * FROM invites WHERE code = ? AND revoked = 0", (invite_code,)
        ).fetchone()
        if invite is None:
            return api_error("invite_invalid", 403)
        if invite["uses"] >= invite["max_uses"]:
            return api_error("invite_used", 403)
        expires = parse_iso(invite["expires_at"]) if invite["expires_at"] else None
        if expires is not None and expires <= now_utc():
            return api_error("invite_expired", 403)

    try:
        with write_tx() as conn:
            exists = conn.execute(
                "SELECT 1 FROM users WHERE username = ? COLLATE NOCASE", (username,)
            ).fetchone()
            if exists:
                return api_error("username_taken", 409)
            cur = conn.execute(
                """INSERT INTO users (username, display_name, password_hash, role, points, created_at)
                   VALUES (?, ?, ?, 'guest', ?, ?)""",
                (
                    username,
                    display_name,
                    generate_password_hash(password, method="pbkdf2:sha256"),
                    STARTING_POINTS,
                    now_iso(),
                ),
            )
            uid = cur.lastrowid
            conn.execute(
                """INSERT INTO ledger (user_id, delta, balance_after, reason, created_at)
                   VALUES (?, ?, ?, 'signup_bonus', ?)""",
                (uid, STARTING_POINTS, STARTING_POINTS, now_iso()),
            )
            if invite is not None:
                conn.execute("UPDATE invites SET uses = uses + 1 WHERE id = ?", (invite["id"],))
    except sqlite3.IntegrityError:
        return api_error("username_taken", 409)

    session.clear()
    session.permanent = True
    session["uid"] = uid
    row = get_db().execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    return jsonify({"user": user_payload(row)})


@app.post("/api/auth/login")
def login():
    data = json_body()
    username = clean(data.get("username"), 64)
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    row = get_db().execute(
        "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,)
    ).fetchone()
    if row is None or row["removed_at"] or not check_password_hash(row["password_hash"], password):
        return api_error("invalid_credentials", 401)
    session.clear()
    session.permanent = True
    session["uid"] = row["id"]
    return jsonify({"user": user_payload(row)})


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/me")
def me():
    user = current_user()
    config = {
        "starting_points": STARTING_POINTS,
        "daily_bonus": DAILY_BONUS,
        "registration_mode": get_setting("registration_mode", "open"),
        "chat_default": get_setting("chat_default", "1") == "1",
    }
    if user is None:
        return jsonify({"user": None, "config": config})
    try:
        earned = sync_achievements(get_db(), user["id"])
    except sqlite3.OperationalError:
        earned = []
    return jsonify(
        {"user": user_payload(user), "config": config, "server_time": now_iso(), "earned": earned}
    )


# --------------------------------------------------------------------------- #
# Public reads
# --------------------------------------------------------------------------- #

@app.get("/api/health")
def health():
    return jsonify({"ok": True, "time": now_iso()})


@app.get("/api/markets")
def list_markets():
    conn = get_db()
    auto_lock_markets(conn)
    uid = (current_user() or {"id": None})["id"]
    bundle = market_bundle(conn, None, uid)
    markets = list(bundle.values())
    return jsonify({"markets": markets, "server_time": now_iso()})


@app.get("/api/markets/<int:mid>")
def market_detail(mid: int):
    conn = get_db()
    auto_lock_markets(conn)
    uid = (current_user() or {"id": None})["id"]
    bundle = market_bundle(conn, [mid], uid)
    if mid not in bundle:
        return api_error("not_found", 404)
    market = bundle[mid]

    feed = conn.execute(
        """SELECT b.amount, b.created_at, b.payout, u.display_name, o.label AS option_label
           FROM bets b
           JOIN users u ON u.id = b.user_id
           JOIN options o ON o.id = b.option_id
           WHERE b.market_id = ?
           ORDER BY b.id DESC LIMIT 30""",
        (mid,),
    ).fetchall()
    market["feed"] = [
        {
            "display_name": f["display_name"],
            "option_label": f["option_label"],
            "amount": f["amount"],
            "payout": f["payout"],
            "created_at": f["created_at"],
        }
        for f in feed
    ]
    market["history"] = market_history(conn, mid)

    messages = conn.execute(
        """SELECT msg.*, u.display_name, u.username, u.role
           FROM messages msg JOIN users u ON u.id = msg.user_id
           WHERE msg.market_id = ? ORDER BY msg.id DESC LIMIT 100""",
        (mid,),
    ).fetchall()
    market["messages"] = [chat_payload(m) for m in reversed(messages)]
    return jsonify({"market": market, "server_time": now_iso()})


@app.get("/api/markets/<int:mid>/messages")
def list_messages(mid: int):
    conn = get_db()
    market = conn.execute("SELECT id, chat_enabled FROM markets WHERE id = ?", (mid,)).fetchone()
    if market is None:
        return api_error("not_found", 404)
    rows = conn.execute(
        """SELECT msg.*, u.display_name, u.username, u.role
           FROM messages msg JOIN users u ON u.id = msg.user_id
           WHERE msg.market_id = ? ORDER BY msg.id DESC LIMIT 100""",
        (mid,),
    ).fetchall()
    return jsonify(
        {
            "messages": [chat_payload(m) for m in reversed(rows)],
            "chat_enabled": bool(market["chat_enabled"]),
            "server_time": now_iso(),
        }
    )


@app.post("/api/markets/<int:mid>/messages")
@require_login
def post_message(mid: int):
    data = json_body()
    body = clean_multiline(data.get("body"), 300)
    if not body:
        return api_error("message_empty")
    if len(body) > 300:
        return api_error("message_too_long")
    with write_tx() as conn:
        market = conn.execute("SELECT id, chat_enabled FROM markets WHERE id = ?", (mid,)).fetchone()
        if market is None:
            return api_error("not_found", 404)
        if not market["chat_enabled"]:
            return api_error("chat_disabled", 403)
        recent = conn.execute(
            "SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND created_at >= ?",
            (g.user["id"], iso(now_utc() - timedelta(seconds=10))),
        ).fetchone()["n"]
        if recent >= 5:
            return api_error("chat_rate_limited", 429)
        cur = conn.execute(
            "INSERT INTO messages (market_id, user_id, body, created_at) VALUES (?, ?, ?, ?)",
            (mid, g.user["id"], body, now_iso()),
        )
        message_id = cur.lastrowid
        earned = sync_achievements(conn, g.user["id"])
    row = get_db().execute(
        """SELECT msg.*, u.display_name, u.username, u.role
           FROM messages msg JOIN users u ON u.id = msg.user_id WHERE msg.id = ?""",
        (message_id,),
    ).fetchone()
    return jsonify({"ok": True, "message": chat_payload(row), "earned": earned})


@app.get("/api/markets/<int:mid>/history")
def market_pot_history(mid: int):
    conn = get_db()
    if conn.execute("SELECT 1 FROM markets WHERE id = ?", (mid,)).fetchone() is None:
        return api_error("not_found", 404)
    return jsonify({"history": market_history(conn, mid)})


@app.get("/api/users/<int:uid>")
@require_login
def player_profile(uid: int):
    conn = get_db()
    auto_lock_markets(conn)
    sync_achievements(conn, uid)
    profile = user_profile(conn, uid)
    if profile is None:
        return api_error("not_found", 404)
    return jsonify({"profile": profile})


@app.get("/api/hall-of-fame")
@require_login
def hall_of_fame_route():
    return jsonify(hall_of_fame(get_db()))


@app.get("/api/announcements")
def list_announcements():
    conn = get_db()
    rows = conn.execute(
        """SELECT a.*, u.display_name AS author_name
           FROM announcements a JOIN users u ON u.id = a.created_by
           ORDER BY a.pinned DESC, a.urgent DESC, a.id DESC LIMIT 60"""
    ).fetchall()
    return jsonify({"announcements": [announcement_payload(r) for r in rows]})


@app.get("/api/leaderboard")
def leaderboard():
    conn = get_db()
    rows = conn.execute(
        """SELECT u.id, u.username, u.display_name, u.points, u.role, u.created_at,
                  COUNT(b.id) AS bet_count,
                  COALESCE(SUM(CASE WHEN b.payout IS NOT NULL THEN b.payout - b.amount END), 0) AS net,
                  COALESCE(SUM(CASE WHEN b.payout > b.amount THEN 1 END), 0) AS wins
           FROM users u
           LEFT JOIN bets b ON b.user_id = u.id
           WHERE u.removed_at IS NULL AND u.role = 'guest'
           GROUP BY u.id
           ORDER BY u.points DESC, net DESC, u.id ASC
           LIMIT 100"""
    ).fetchall()
    board = []
    for i, r in enumerate(rows, start=1):
        board.append(
            {
                "rank": i,
                "id": r["id"],
                "display_name": r["display_name"],
                "username": r["username"],
                "points": r["points"],
                "role": r["role"],
                "bets": r["bet_count"],
                "net": r["net"],
                "wins": r["wins"],
            }
        )
    return jsonify({"leaderboard": board})


# --------------------------------------------------------------------------- #
# Guest actions
# --------------------------------------------------------------------------- #

@app.post("/api/markets/<int:mid>/bet")
@require_login
def place_bet(mid: int):
    data = json_body()
    option_id = as_int(data.get("option_id"))
    amount = as_int(data.get("amount"))
    user = g.user

    if option_id is None:
        return api_error("invalid_option")
    if amount is None or amount < 1:
        return api_error("amount_invalid")
    if amount > MAX_STAKE:
        return api_error("amount_too_large")
    if amount > user["points"]:
        return api_error("insufficient_points")

    try:
        with write_tx() as conn:
            market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
            if market is None:
                return api_error("not_found", 404)
            if market["status"] == "open" and market["closes_at"] <= now_iso():
                conn.execute("UPDATE markets SET status = 'locked' WHERE id = ?", (mid,))
            if market["status"] != "open":
                return api_error("market_closed", 409)

            option = conn.execute(
                "SELECT id FROM options WHERE id = ? AND market_id = ?", (option_id, mid)
            ).fetchone()
            if option is None:
                return api_error("invalid_option")

            # Atomic balance guard — no negative wallets even with double clicks.
            cur = conn.execute(
                "UPDATE users SET points = points - ? WHERE id = ? AND points >= ?",
                (amount, user["id"], amount),
            )
            if cur.rowcount == 0:
                return api_error("insufficient_points")

            new_balance = conn.execute(
                "SELECT points FROM users WHERE id = ?", (user["id"],)
            ).fetchone()["points"]
            conn.execute(
                """INSERT INTO bets (user_id, market_id, option_id, amount, payout, created_at)
                   VALUES (?, ?, ?, ?, NULL, ?)""",
                (user["id"], mid, option_id, amount, now_iso()),
            )
            conn.execute(
                """INSERT INTO ledger (user_id, delta, balance_after, reason, market_id, created_at)
                   VALUES (?, ?, ?, 'bet_placed', ?, ?)""",
                (user["id"], -amount, new_balance, mid, now_iso()),
            )
            earned = sync_achievements(conn, user["id"])
    except sqlite3.OperationalError:
        return api_error("busy", 503)

    bundle = market_bundle(get_db(), [mid], user["id"])
    return jsonify(
        {
            "ok": True,
            "balance": new_balance,
            "market": bundle.get(mid),
            "earned": earned,
            "server_time": now_iso(),
        }
    )


@app.get("/api/my/bets")
@require_login
def my_bets():
    conn = get_db()
    auto_lock_markets(conn)
    rows = conn.execute(
        """SELECT b.id, b.market_id, b.option_id, b.amount, b.payout, b.created_at,
                  m.title AS market_title, m.status AS market_status,
                  m.settled_option_id, o.label AS option_label
           FROM bets b
           JOIN markets m ON m.id = b.market_id
           JOIN options o ON o.id = b.option_id
           WHERE b.user_id = ?
           ORDER BY b.id DESC LIMIT 200""",
        (g.user["id"],),
    ).fetchall()
    return jsonify(
        {
            "bets": [
                {
                    "id": r["id"],
                    "market_id": r["market_id"],
                    "market_title": r["market_title"],
                    "market_status": r["market_status"],
                    "option_id": r["option_id"],
                    "option_label": r["option_label"],
                    "amount": r["amount"],
                    "payout": r["payout"],
                    "won": bool(r["payout"] is not None and r["settled_option_id"] == r["option_id"]),
                    "settled_option_id": r["settled_option_id"],
                    "created_at": r["created_at"],
                }
                for r in rows
            ]
        }
    )


@app.get("/api/wallet/history")
@require_login
def wallet_history():
    rows = get_db().execute(
        """SELECT l.*, m.title AS market_title
           FROM ledger l LEFT JOIN markets m ON m.id = l.market_id
           WHERE l.user_id = ? ORDER BY l.id DESC LIMIT 100""",
        (g.user["id"],),
    ).fetchall()
    return jsonify(
        {
            "entries": [
                {
                    "id": r["id"],
                    "delta": r["delta"],
                    "balance_after": r["balance_after"],
                    "reason": r["reason"],
                    "market_id": r["market_id"],
                    "market_title": r["market_title"],
                    "created_at": r["created_at"],
                }
                for r in rows
            ],
            "balance": g.user["points"],
            "daily": daily_status(g.user),
        }
    )


def daily_status(user: sqlite3.Row) -> dict:
    last = parse_iso(user["last_bonus_at"]) if user["last_bonus_at"] else None
    if last is None:
        return {"available": True, "next_at": None, "amount": DAILY_BONUS}
    next_at = last + timedelta(hours=DAILY_COOLDOWN_HOURS)
    return {
        "available": now_utc() >= next_at,
        "next_at": iso(next_at),
        "amount": DAILY_BONUS,
    }


@app.get("/api/wallet/daily")
@require_login
def daily_status_route():
    return jsonify({"daily": daily_status(g.user)})


@app.post("/api/wallet/daily")
@require_login
def claim_daily():
    with write_tx() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (g.user["id"],)).fetchone()
        status = daily_status(user)
        if not status["available"]:
            return api_error("daily_wait", 429, next_at=status["next_at"])
        new_balance = user["points"] + DAILY_BONUS
        conn.execute(
            "UPDATE users SET points = ?, last_bonus_at = ? WHERE id = ?",
            (new_balance, now_iso(), user["id"]),
        )
        conn.execute(
            """INSERT INTO ledger (user_id, delta, balance_after, reason, created_at)
               VALUES (?, ?, ?, 'daily_bonus', ?)""",
            (user["id"], DAILY_BONUS, new_balance, now_iso()),
        )
        earned = sync_achievements(conn, user["id"])
    fresh = get_db().execute("SELECT * FROM users WHERE id = ?", (g.user["id"],)).fetchone()
    return jsonify({"ok": True, "balance": new_balance, "daily": daily_status(fresh), "earned": earned})


# --------------------------------------------------------------------------- #
# Admin — markets
# --------------------------------------------------------------------------- #

@app.post("/api/admin/markets")
@require_login
def create_market():
    data = json_body()
    title = clean(data.get("title"), 140)
    description = clean_multiline(data.get("description"), 1000)
    category = data.get("category") if data.get("category") in {"football", "gaming", "other"} else "other"
    closes_at_raw = data.get("closes_at")
    closes_at = parse_iso(closes_at_raw)

    if len(title) < 3:
        return api_error("title_short")
    if closes_at is None:
        return api_error("date_invalid")
    if closes_at <= now_utc() + timedelta(seconds=20):
        return api_error("date_past")

    raw_options = data.get("options")
    if not isinstance(raw_options, list):
        return api_error("options_invalid")
    options: list[str] = []
    for item in raw_options:
        label = clean(item, 60)
        if label and label.casefold() not in {o.casefold() for o in options}:
            options.append(label)
    if len(options) < 2:
        return api_error("options_invalid")

    must_be_urgent = category == "football"
    urgent = must_be_urgent or bool(data.get("urgent"))
    announce = bool(data.get("announce", True)) or must_be_urgent

    with write_tx() as conn:
        cur = conn.execute(
            """INSERT INTO markets (title, description, category, status, closes_at, created_by, created_at)
               VALUES (?, ?, ?, 'open', ?, ?, ?)""",
            (title, description, category, iso(closes_at), g.user["id"], now_iso()),
        )
        mid = cur.lastrowid
        conn.executemany(
            "INSERT INTO options (market_id, label, sort_order) VALUES (?, ?, ?)",
            [(mid, label, i) for i, label in enumerate(options)],
        )
        if announce:
            body = clean_multiline(data.get("announcement_body"), 1000) or description or title
            conn.execute(
                """INSERT INTO announcements (title, body, urgent, pinned, market_id, created_by, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    clean(data.get("announcement_title"), 140) or title,
                    body,
                    1 if urgent else 0,
                    1 if (urgent or category == "football") else 0,
                    mid,
                    g.user["id"],
                    now_iso(),
                ),
            )
        audit(conn, "market_create", "market", mid, title)

    bundle = market_bundle(get_db(), [mid], g.user["id"])
    return jsonify({"ok": True, "market": bundle[mid], "market_id": mid})


@app.delete("/api/admin/markets/<int:mid>")
@require_login
def delete_market(mid: int):
    with write_tx() as conn:
        market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
        if market is None:
            return api_error("not_found", 404)
        if g.user["role"] != "admin" and market["created_by"] != g.user["id"]:
            return api_error("admin_only", 403)
        has_bets = conn.execute("SELECT 1 FROM bets WHERE market_id = ? LIMIT 1", (mid,)).fetchone()
        if has_bets:
            return api_error("has_bets", 409)
        conn.execute("DELETE FROM announcements WHERE market_id = ?", (mid,))
        conn.execute("DELETE FROM options WHERE market_id = ?", (mid,))
        conn.execute("DELETE FROM markets WHERE id = ?", (mid,))
        audit(conn, "market_delete", "market", mid, market["title"])
    return jsonify({"ok": True})


@app.post("/api/admin/markets/<int:mid>/lock")
@require_login
def lock_market(mid: int):
    with write_tx() as conn:
        market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
        if market is None:
            return api_error("not_found", 404)
        if g.user["role"] != "admin" and market["created_by"] != g.user["id"]:
            return api_error("admin_only", 403)
        if market["status"] != "open":
            return api_error("market_not_open", 409)
        conn.execute("UPDATE markets SET status = 'locked' WHERE id = ?", (mid,))
        if get_setting("auto_announce_close", "1") == "1" and not market["closed_announced"]:
            conn.execute(
                """INSERT INTO announcements (title, body, urgent, pinned, market_id, created_by, created_at)
                   VALUES (?, ?, 0, 0, ?, ?, ?)""",
                (
                    f"Betting closed: {market['title']}"[:140],
                    "The board is locked. Waiting for the House to settle the result.",
                    mid,
                    market["created_by"],
                    now_iso(),
                ),
            )
        conn.execute("UPDATE markets SET closed_announced = 1 WHERE id = ?", (mid,))
        audit(conn, "market_lock", "market", mid, market["title"])
    return jsonify({"ok": True})


@app.post("/api/admin/markets/<int:mid>/settle")
@require_login
def settle_market(mid: int):
    data = json_body()
    option_id = as_int(data.get("option_id"))
    if option_id is None:
        return api_error("invalid_option")

    try:
        with write_tx() as conn:
            market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
            if market is None:
                return api_error("not_found", 404)
            if g.user["role"] != "admin" and market["created_by"] != g.user["id"]:
                return api_error("admin_only", 403)
            if market["status"] == "settled":
                return api_error("already_settled", 409)
            if market["status"] == "void":
                return api_error("already_settled", 409)

            option = conn.execute(
                "SELECT * FROM options WHERE id = ? AND market_id = ?", (option_id, mid)
            ).fetchone()
            if option is None:
                return api_error("invalid_option")

            bets = conn.execute(
                "SELECT * FROM bets WHERE market_id = ? ORDER BY id ASC", (mid,)
            ).fetchall()
            total = sum(b["amount"] for b in bets)
            winners = [b for b in bets if b["option_id"] == option_id]
            winning_total = sum(b["amount"] for b in winners)
            payouts: dict[int, int] = {}
            paid_out = 0

            if winning_total == 0:
                # Nobody backed the winner — every stake is refunded.
                for b in bets:
                    payouts[b["id"]] = b["amount"]
                    paid_out += b["amount"]
                refunded = True
            else:
                refunded = False
                remainders = []
                for b in winners:
                    exact = total * b["amount"]
                    pay = exact // winning_total
                    payouts[b["id"]] = pay
                    paid_out += pay
                    remainders.append((exact % winning_total, b["id"]))
                remainder = total - paid_out
                remainders.sort(key=lambda x: (-x[0], x[1]))
                for i in range(remainder):
                    payouts[remainders[i % len(remainders)][1]] += 1
                    paid_out += 1

            for b in bets:
                pay = payouts.get(b["id"], 0)
                conn.execute("UPDATE bets SET payout = ? WHERE id = ?", (pay, b["id"]))
                if pay <= 0:
                    continue
                balance = conn.execute(
                    "UPDATE users SET points = points + ? WHERE id = ? RETURNING points",
                    (pay, b["user_id"]),
                ).fetchone()["points"]
                reason = "bet_refund" if refunded else "bet_won"
                conn.execute(
                    """INSERT INTO ledger (user_id, delta, balance_after, reason, market_id, created_at)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (b["user_id"], pay, balance, reason, mid, now_iso()),
                )

            conn.execute(
                "UPDATE markets SET status = 'settled', settled_option_id = ?, settled_at = ? WHERE id = ?",
                (option_id, now_iso(), mid),
            )
            for affected in {b["user_id"] for b in bets}:
                sync_achievements(conn, affected)
            audit(
                conn,
                "market_settle",
                "market",
                mid,
                f"{market['title']} -> {option['label']} ({paid_out} paid)",
            )
    except sqlite3.OperationalError:
        return api_error("busy", 503)

    return jsonify(
        {
            "ok": True,
            "summary": {
                "total_pool": total,
                "winning_pool": winning_total,
                "paid_out": paid_out,
                "winner_count": len(winners),
                "refunded": refunded,
                "winning_option": option["label"],
            },
        }
    )


@app.post("/api/admin/markets/<int:mid>/void")
@require_login
def void_market(mid: int):
    try:
        with write_tx() as conn:
            market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
            if market is None:
                return api_error("not_found", 404)
            if g.user["role"] != "admin" and market["created_by"] != g.user["id"]:
                return api_error("admin_only", 403)
            if market["status"] not in {"open", "locked"}:
                return api_error("market_not_open", 409)
            bets = conn.execute("SELECT * FROM bets WHERE market_id = ?", (mid,)).fetchall()
            refunded_total = 0
            for b in bets:
                conn.execute("UPDATE bets SET payout = ? WHERE id = ?", (b["amount"], b["id"]))
                balance = conn.execute(
                    "UPDATE users SET points = points + ? WHERE id = ? RETURNING points",
                    (b["amount"], b["user_id"]),
                ).fetchone()["points"]
                conn.execute(
                    """INSERT INTO ledger (user_id, delta, balance_after, reason, market_id, created_at)
                       VALUES (?, ?, ?, 'market_void', ?, ?)""",
                    (b["user_id"], b["amount"], balance, mid, now_iso()),
                )
                refunded_total += b["amount"]
            conn.execute("UPDATE markets SET status = 'void', settled_at = ? WHERE id = ?", (now_iso(), mid))
            for affected in {b["user_id"] for b in bets}:
                sync_achievements(conn, affected)
            audit(conn, "market_void", "market", mid, f"{market['title']} ({refunded_total} refunded)")
    except sqlite3.OperationalError:
        return api_error("busy", 503)
    return jsonify({"ok": True, "refunded": refunded_total, "bet_count": len(bets)})


# --------------------------------------------------------------------------- #
# Admin — announcements
# --------------------------------------------------------------------------- #

@app.post("/api/admin/announcements")
@require_admin
def create_announcement():
    data = json_body()
    title = clean(data.get("title"), 140)
    body = clean_multiline(data.get("body"), 1200)
    urgent = bool(data.get("urgent"))
    pinned = bool(data.get("pinned"))
    market_id = as_int(data.get("market_id"))
    if len(title) < 3:
        return api_error("title_short")
    if market_id is not None:
        exists = get_db().execute("SELECT 1 FROM markets WHERE id = ?", (market_id,)).fetchone()
        if not exists:
            return api_error("not_found", 404)
    with write_tx() as conn:
        cur = conn.execute(
            """INSERT INTO announcements (title, body, urgent, pinned, market_id, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (title, body, int(urgent), int(pinned), market_id, g.user["id"], now_iso()),
        )
        aid = cur.lastrowid
        audit(conn, "announce_create", "announcement", aid, title)
    row = get_db().execute(
        """SELECT a.*, u.display_name AS author_name
           FROM announcements a JOIN users u ON u.id = a.created_by WHERE a.id = ?""",
        (aid,),
    ).fetchone()
    return jsonify({"ok": True, "announcement": announcement_payload(row)})


@app.patch("/api/admin/announcements/<int:aid>")
@require_admin
def update_announcement(aid: int):
    data = json_body()
    fields = []
    params: list = []
    if "urgent" in data:
        fields.append("urgent = ?")
        params.append(int(bool(data["urgent"])))
    if "pinned" in data:
        fields.append("pinned = ?")
        params.append(int(bool(data["pinned"])))
    if not fields:
        return api_error("invalid_input")
    params.append(aid)
    with write_tx() as conn:
        cur = conn.execute(f"UPDATE announcements SET {', '.join(fields)} WHERE id = ?", params)
        if cur.rowcount == 0:
            return api_error("not_found", 404)
        audit(conn, "announce_update", "announcement", aid, ", ".join(data.keys()))
    return jsonify({"ok": True})


@app.delete("/api/admin/announcements/<int:aid>")
@require_admin
def delete_announcement(aid: int):
    with write_tx() as conn:
        row = conn.execute("SELECT title FROM announcements WHERE id = ?", (aid,)).fetchone()
        if row is None:
            return api_error("not_found", 404)
        conn.execute("DELETE FROM announcements WHERE id = ?", (aid,))
        audit(conn, "announce_delete", "announcement", aid, row["title"])
    return jsonify({"ok": True})


@app.delete("/api/admin/messages/<int:msg_id>")
@require_admin
def delete_message(msg_id: int):
    with write_tx() as conn:
        row = conn.execute(
            """SELECT msg.*, u.username FROM messages msg JOIN users u ON u.id = msg.user_id
               WHERE msg.id = ?""",
            (msg_id,),
        ).fetchone()
        if row is None:
            return api_error("not_found", 404)
        conn.execute("DELETE FROM messages WHERE id = ?", (msg_id,))
        audit(conn, "chat_delete", "message", msg_id, f"{row['username']}: {row['body'][:120]}")
    return jsonify({"ok": True})


# --------------------------------------------------------------------------- #
# Admin — guests & overview
# --------------------------------------------------------------------------- #

@app.get("/api/admin/users")
@require_admin
def admin_users():
    rows = get_db().execute(
        """SELECT u.*, COUNT(b.id) AS bet_count,
                  COALESCE(SUM(CASE WHEN b.payout IS NOT NULL THEN b.payout - b.amount END), 0) AS net
           FROM users u LEFT JOIN bets b ON b.user_id = u.id
           WHERE u.removed_at IS NULL
           GROUP BY u.id
           ORDER BY u.role = 'admin' DESC, u.points DESC, u.id ASC"""
    ).fetchall()
    return jsonify(
        {
            "users": [
                {
                    **user_payload(r),
                    "bets": r["bet_count"],
                    "net": r["net"],
                    "last_bonus_at": r["last_bonus_at"],
                }
                for r in rows
            ],
            "me": g.user["id"],
        }
    )


@app.post("/api/admin/users/<int:uid>/points")
@require_admin
def adjust_points(uid: int):
    data = json_body()
    delta = as_int(data.get("delta"))
    reason = clean(data.get("reason"), 120) or "admin adjustment"
    if delta is None or delta == 0 or abs(delta) > 1_000_000:
        return api_error("invalid_input")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        if target["points"] + delta < 0:
            return api_error("insufficient_points")
        balance = conn.execute(
            "UPDATE users SET points = points + ? WHERE id = ? RETURNING points", (delta, uid)
        ).fetchone()["points"]
        conn.execute(
            """INSERT INTO ledger (user_id, delta, balance_after, reason, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (uid, delta, balance, f"admin_grant: {reason}", now_iso()),
        )
        sync_achievements(conn, uid)
        audit(conn, "user_points", "user", uid, f"{delta:+d} ({reason})")
    return jsonify({"ok": True, "balance": balance})


@app.post("/api/admin/users/<int:uid>/password")
@require_admin
def reset_password(uid: int):
    data = json_body()
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    if len(password) < 6 or len(password) > 200:
        return api_error("password_short")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (generate_password_hash(password, method="pbkdf2:sha256"), uid),
        )
        audit(conn, "user_password", "user", uid, target["username"])
    return jsonify({"ok": True})


@app.post("/api/admin/users/<int:uid>/role")
@require_admin
def set_role(uid: int):
    data = json_body()
    role = data.get("role")
    if role not in {"guest", "admin"}:
        return api_error("invalid_input")
    if uid == g.user["id"] and role != "admin":
        return api_error("cannot_demote_self")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        if target["role"] == "admin" and role == "guest":
            admins = conn.execute(
                "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND removed_at IS NULL"
            ).fetchone()["n"]
            if admins <= 1:
                return api_error("last_admin")
        conn.execute("UPDATE users SET role = ? WHERE id = ?", (role, uid))
        audit(conn, "user_role", "user", uid, f"{target['username']} -> {role}")
    return jsonify({"ok": True})


@app.post("/api/admin/users/<int:uid>/remove")
@require_admin
def remove_user(uid: int):
    """Soft-delete a player: lock them out and zero their points without breaking FK history."""
    if uid == g.user["id"]:
        return api_error("cannot_remove_self")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        if target["role"] == "admin":
            admins = conn.execute(
                "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND removed_at IS NULL"
            ).fetchone()["n"]
            if admins <= 1:
                return api_error("last_admin")

        stamp = now_iso()
        old_username = target["username"]
        new_username = f"{old_username}_removed{uid}"[:64]
        new_name = f"{target['display_name']} (removed)"[:64]
        balance = target["points"]

        conn.execute(
            """UPDATE users
               SET username = ?, display_name = ?, password_hash = '!', role = 'guest',
                   points = 0, removed_at = ?, last_bonus_at = NULL
               WHERE id = ?""",
            (new_username, new_name, stamp, uid),
        )
        if balance:
            conn.execute(
                """INSERT INTO ledger (user_id, delta, balance_after, reason, created_at)
                   VALUES (?, ?, 0, 'admin_remove', ?)""",
                (uid, -balance, stamp),
            )
        audit(conn, "user_remove", "user", uid, f"{old_username} ({balance} pts)")
    return jsonify({"ok": True, "username": new_username})


@app.get("/api/admin/stats")
@require_admin
def admin_stats():
    conn = get_db()
    auto_lock_markets(conn)
    stats = {
        "guests": conn.execute(
            "SELECT COUNT(*) AS n FROM users WHERE role = 'guest' AND removed_at IS NULL"
        ).fetchone()["n"],
        "admins": conn.execute(
            "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND removed_at IS NULL"
        ).fetchone()["n"],
        "points_in_circulation": conn.execute(
            "SELECT COALESCE(SUM(points), 0) AS n FROM users WHERE removed_at IS NULL"
        ).fetchone()["n"],
        "open_markets": conn.execute("SELECT COUNT(*) AS n FROM markets WHERE status = 'open'").fetchone()["n"],
        "locked_markets": conn.execute("SELECT COUNT(*) AS n FROM markets WHERE status = 'locked'").fetchone()["n"],
        "settled_markets": conn.execute("SELECT COUNT(*) AS n FROM markets WHERE status = 'settled'").fetchone()["n"],
        "total_bets": conn.execute("SELECT COUNT(*) AS n FROM bets").fetchone()["n"],
        "total_volume": conn.execute("SELECT COALESCE(SUM(amount), 0) AS n FROM bets").fetchone()["n"],
        "paid_out": conn.execute("SELECT COALESCE(SUM(payout), 0) AS n FROM bets WHERE payout IS NOT NULL").fetchone()["n"],
    }
    recent_bets = conn.execute(
        """SELECT b.amount, b.created_at, b.payout, u.display_name, m.title, o.label
           FROM bets b JOIN users u ON u.id = b.user_id
           JOIN markets m ON m.id = b.market_id
           JOIN options o ON o.id = b.option_id
           ORDER BY b.id DESC LIMIT 12"""
    ).fetchall()
    recent_signups = conn.execute(
        "SELECT display_name, username, points, created_at FROM users "
        "WHERE removed_at IS NULL ORDER BY id DESC LIMIT 8"
    ).fetchall()
    return jsonify(
        {
            "stats": stats,
            "recent_bets": [dict(r) for r in recent_bets],
            "recent_signups": [dict(r) for r in recent_signups],
            "server_time": now_iso(),
        }
    )


# --------------------------------------------------------------------------- #
# Admin — bet editing
# --------------------------------------------------------------------------- #

@app.patch("/api/admin/markets/<int:mid>")
@require_login
def edit_market(mid: int):
    data = json_body()

    def fresh_market(conn, market_id):
        return market_bundle(conn, [market_id], g.user["id"]).get(market_id)

    with write_tx() as conn:
        market = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
        if market is None:
            return api_error("not_found", 404)
        if g.user["role"] != "admin" and market["created_by"] != g.user["id"]:
            return api_error("admin_only", 403)
        if market["status"] != "open":
            return api_error("market_not_open", 409)
        if conn.execute("SELECT 1 FROM bets WHERE market_id = ? LIMIT 1", (mid,)).fetchone():
            return api_error("market_has_bets", 409)

        title = clean(data.get("title"), 140) if "title" in data else market["title"]
        if len(title) < 3:
            return api_error("title_short")
        description = (
            clean_multiline(data.get("description"), 1000)
            if "description" in data
            else market["description"]
        )
        category = market["category"]
        if data.get("category") in {"football", "gaming", "other"}:
            category = data["category"]

        closes_at = market["closes_at"]
        if data.get("closes_at"):
            parsed = parse_iso(data["closes_at"])
            if parsed is None:
                return api_error("date_invalid")
            if parsed <= now_utc() + timedelta(seconds=20):
                return api_error("date_past")
            closes_at = iso(parsed)

        chat_enabled = market["chat_enabled"]
        if "chat_enabled" in data:
            chat_enabled = 1 if data["chat_enabled"] else 0

        new_options: list[str] | None = None
        if isinstance(data.get("options"), list):
            new_options = []
            for item in data["options"]:
                label = clean(item, 60)
                if label and label.casefold() not in {o.casefold() for o in new_options}:
                    new_options.append(label)
            if len(new_options) < 2:
                return api_error("options_invalid")

        conn.execute(
            """UPDATE markets SET title = ?, description = ?, category = ?, closes_at = ?,
                      chat_enabled = ? WHERE id = ?""",
            (title, description, category, closes_at, chat_enabled, mid),
        )
        if new_options is not None:
            conn.execute("DELETE FROM options WHERE market_id = ?", (mid,))
            conn.executemany(
                "INSERT INTO options (market_id, label, sort_order) VALUES (?, ?, ?)",
                [(mid, label, i) for i, label in enumerate(new_options)],
            )

        linked = conn.execute(
            "SELECT id FROM announcements WHERE market_id = ?", (mid,)
        ).fetchall()
        for row in linked:
            conn.execute(
                "UPDATE announcements SET title = ? WHERE id = ? AND title = ?",
                (title[:140], row["id"], market["title"]),
            )
        if category == "football":
            if linked:
                conn.executemany(
                    "UPDATE announcements SET urgent = 1, pinned = 1 WHERE market_id = ?", [(mid,)]
                )
            else:
                conn.execute(
                    """INSERT INTO announcements (title, body, urgent, pinned, market_id, created_by, created_at)
                       VALUES (?, ?, 1, 1, ?, ?, ?)""",
                    (title[:140], description or title, mid, g.user["id"], now_iso()),
                )
        audit(conn, "market_edit", "market", mid, title)

    return jsonify({"ok": True, "market": fresh_market(get_db(), mid)})


@app.post("/api/admin/markets/<int:mid>/duplicate")
@require_login
def duplicate_market(mid: int):
    with write_tx() as conn:
        source = conn.execute("SELECT * FROM markets WHERE id = ?", (mid,)).fetchone()
        if source is None:
            return api_error("not_found", 404)
        if g.user["role"] != "admin" and source["created_by"] != g.user["id"]:
            return api_error("admin_only", 403)
        labels = [
            row["label"]
            for row in conn.execute(
                "SELECT label FROM options WHERE market_id = ? ORDER BY sort_order ASC", (mid,)
            ).fetchall()
        ]
        title = clean(f"{source['title']} (copy)", 140)
        closes_at = iso(now_utc() + timedelta(days=7))
        cur = conn.execute(
            """INSERT INTO markets (title, description, category, status, closes_at, created_by,
                      created_at, chat_enabled)
               VALUES (?, ?, ?, 'open', ?, ?, ?, ?)""",
            (
                title,
                source["description"],
                source["category"],
                closes_at,
                g.user["id"],
                now_iso(),
                source["chat_enabled"],
            ),
        )
        new_id = cur.lastrowid
        conn.executemany(
            "INSERT INTO options (market_id, label, sort_order) VALUES (?, ?, ?)",
            [(new_id, label, i) for i, label in enumerate(labels)],
        )
        audit(conn, "market_duplicate", "market", new_id, f"from #{mid}: {title}")

    bundle = market_bundle(get_db(), [new_id], g.user["id"])
    return jsonify({"ok": True, "market_id": new_id, "market": bundle.get(new_id)})


# --------------------------------------------------------------------------- #
# Admin — audit, invites, settings, exports
# --------------------------------------------------------------------------- #

@app.get("/api/admin/audit")
@require_admin
def admin_audit():
    conn = get_db()
    action = clean(request.args.get("action"), 40)
    limit = min(max(as_int(request.args.get("limit")) or 200, 1), 500)
    where = "WHERE l.action = ?" if action else ""
    params: tuple = (action, limit) if action else (limit,)
    rows = conn.execute(
        f"""SELECT l.*, u.display_name, u.username
            FROM admin_log l JOIN users u ON u.id = l.actor_id
            {where} ORDER BY l.id DESC LIMIT ?""",
        params,
    ).fetchall()
    actions = [
        row["action"]
        for row in conn.execute("SELECT DISTINCT action FROM admin_log ORDER BY action").fetchall()
    ]
    return jsonify(
        {
            "entries": [
                {
                    "id": r["id"],
                    "actor_id": r["actor_id"],
                    "actor_name": r["display_name"],
                    "actor_username": r["username"],
                    "action": r["action"],
                    "target_type": r["target_type"],
                    "target_id": r["target_id"],
                    "detail": r["detail"],
                    "created_at": r["created_at"],
                }
                for r in rows
            ],
            "actions": actions,
        }
    )


def invite_payload(row: sqlite3.Row) -> dict:
    expires = parse_iso(row["expires_at"]) if row["expires_at"] else None
    return {
        "id": row["id"],
        "code": row["code"],
        "note": row["note"],
        "max_uses": row["max_uses"],
        "uses": row["uses"],
        "revoked": bool(row["revoked"]),
        "expires_at": row["expires_at"],
        "expired": bool(expires is not None and expires <= now_utc()),
        "created_at": row["created_at"],
        "created_by": row["created_by"],
    }


@app.get("/api/admin/invites")
@require_admin
def admin_invites():
    rows = get_db().execute(
        """SELECT i.*, u.display_name AS creator_name
           FROM invites i JOIN users u ON u.id = i.created_by
           ORDER BY i.id DESC LIMIT 100"""
    ).fetchall()
    return jsonify(
        {
            "invites": [
                {**invite_payload(r), "creator_name": r["creator_name"]} for r in rows
            ],
            "registration_mode": get_setting("registration_mode", "open"),
        }
    )


@app.post("/api/admin/invites")
@require_admin
def create_invite():
    data = json_body()
    note = clean(data.get("note"), 60)
    max_uses = as_int(data.get("max_uses")) or 1
    if max_uses < 1 or max_uses > 100:
        return api_error("invalid_input")
    expires_raw = data.get("expires_at")
    expires_at = None
    if expires_raw:
        parsed = parse_iso(expires_raw)
        if parsed is None:
            return api_error("date_invalid")
        if parsed <= now_utc():
            return api_error("date_past")
        expires_at = iso(parsed)

    with write_tx() as conn:
        code = ""
        for _ in range(6):
            candidate = secrets.token_hex(4).upper()
            if not conn.execute("SELECT 1 FROM invites WHERE code = ?", (candidate,)).fetchone():
                code = candidate
                break
        if not code:
            return api_error("busy", 503)
        cur = conn.execute(
            """INSERT INTO invites (code, note, max_uses, uses, revoked, expires_at, created_by, created_at)
               VALUES (?, ?, ?, 0, 0, ?, ?, ?)""",
            (code, note, max_uses, expires_at, g.user["id"], now_iso()),
        )
        invite_id = cur.lastrowid
        audit(conn, "invite_create", "invite", invite_id, f"{code} x{max_uses}")
    row = get_db().execute("SELECT * FROM invites WHERE id = ?", (invite_id,)).fetchone()
    return jsonify({"ok": True, "invite": invite_payload(row)})


@app.post("/api/admin/invites/<int:iid>/revoke")
@require_admin
def revoke_invite(iid: int):
    with write_tx() as conn:
        row = conn.execute("SELECT * FROM invites WHERE id = ?", (iid,)).fetchone()
        if row is None:
            return api_error("not_found", 404)
        conn.execute("UPDATE invites SET revoked = 1 WHERE id = ?", (iid,))
        audit(conn, "invite_revoke", "invite", iid, row["code"])
    return jsonify({"ok": True})


@app.get("/api/admin/settings")
@require_admin
def get_settings():
    return jsonify(
        {
            "settings": {key: get_setting(key, value) for key, value in DEFAULT_SETTINGS.items()},
            "defaults": DEFAULT_SETTINGS,
        }
    )


@app.post("/api/admin/settings")
@require_admin
def update_settings():
    data = json_body()
    updates: dict[str, str] = {}
    if "registration_mode" in data:
        mode = data["registration_mode"]
        if mode not in {"open", "invite", "closed"}:
            return api_error("invalid_input")
        updates["registration_mode"] = mode
    if "auto_announce_close" in data:
        updates["auto_announce_close"] = "1" if data["auto_announce_close"] else "0"
    if "chat_default" in data:
        updates["chat_default"] = "1" if data["chat_default"] else "0"
    if "season_days" in data:
        days = as_int(data["season_days"])
        if days is None or days < 1 or days > 90:
            return api_error("invalid_input")
        updates["season_days"] = str(days)
    if not updates:
        return api_error("invalid_input")

    with write_tx() as conn:
        for key, value in updates.items():
            set_setting(conn, key, value)
        audit(
            conn,
            "settings_update",
            "settings",
            None,
            ", ".join(f"{k}={v}" for k, v in updates.items()),
        )
    return jsonify(
        {"ok": True, "settings": {key: get_setting(key, value) for key, value in DEFAULT_SETTINGS.items()}}
    )


@app.get("/api/admin/export/<kind>.csv")
@require_admin
def export_csv(kind: str):
    if kind not in {"users", "bets", "ledger"}:
        return api_error("not_found", 404)
    conn = get_db()
    if kind == "users":
        headers = ["id", "username", "display_name", "role", "points", "created_at"]
        rows = conn.execute(
            "SELECT id, username, display_name, role, points, created_at FROM users ORDER BY id ASC"
        ).fetchall()
        data_rows = [[r[h] for h in headers] for r in rows]
    elif kind == "bets":
        headers = [
            "id", "market_id", "market_title", "user_id", "username",
            "display_name", "option", "amount", "payout", "created_at",
        ]
        rows = conn.execute(
            """SELECT b.id, b.market_id, m.title AS market_title, b.user_id, u.username,
                      u.display_name, o.label AS option, b.amount, b.payout, b.created_at
               FROM bets b JOIN markets m ON m.id = b.market_id
               JOIN users u ON u.id = b.user_id
               JOIN options o ON o.id = b.option_id
               ORDER BY b.id ASC"""
        ).fetchall()
        data_rows = [[r[h] for h in headers] for r in rows]
    else:
        headers = [
            "id", "user_id", "username", "display_name", "delta",
            "balance_after", "reason", "market_id", "created_at",
        ]
        rows = conn.execute(
            """SELECT l.id, l.user_id, u.username, u.display_name, l.delta,
                      l.balance_after, l.reason, l.market_id, l.created_at
               FROM ledger l JOIN users u ON u.id = l.user_id
               ORDER BY l.id ASC"""
        ).fetchall()
        data_rows = [[r[h] for h in headers] for r in rows]

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(headers)
    writer.writerows(data_rows)
    payload = "\ufeff" + buffer.getvalue()

    with write_tx() as conn:
        audit(conn, "export_csv", "db", None, f"{kind} ({len(data_rows)} rows)")
    filename = f"abbasia-{kind}-{now_utc().strftime('%Y%m%d-%H%M%S')}.csv"
    return Response(
        payload,
        content_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/admin/backup")
@require_admin
def download_backup():
    if USE_PG:
        return api_error("not_supported", 501)
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = now_utc().strftime("%Y%m%d-%H%M%S")
    name = f"abbasia-{stamp}.db"
    target = BACKUP_DIR / name
    source = sqlite3.connect(DB_PATH)
    destination = sqlite3.connect(target)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()

    with write_tx() as conn:
        audit(conn, "db_backup", "db", None, name)

    backups = sorted(BACKUP_DIR.glob("abbasia-*.db"), key=lambda p: p.name)
    for old in backups[:-10]:
        try:
            old.unlink()
        except OSError:
            pass

    return send_file(target, as_attachment=True, download_name=name, mimetype="application/octet-stream")


# --------------------------------------------------------------------------- #
# App shell
# --------------------------------------------------------------------------- #

# ---------------------------------------------------------------------------
# Casino helpers
# ---------------------------------------------------------------------------

CASINO_MIN_BET = 1
CASINO_MAX_BET = 10000

_CARDS = []
for _suit in ("♠", "♥", "♦", "♣"):
    for _rank in ("2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"):
        _value = 10 if _rank in ("J", "Q", "K") else 11 if _rank == "A" else int(_rank)
        _CARDS.append({"rank": _rank, "suit": _suit, "value": _value})


def _shuffle_deck():
    deck = [dict(c) for c in _CARDS]
    secrets.SystemRandom().shuffle(deck)
    return deck


def _hand_value(cards):
    total = sum(c["value"] for c in cards)
    aces = sum(1 for c in cards if c["rank"] == "A")
    while total > 21 and aces:
        total -= 10
        aces -= 1
    return total


def _bj_public(state):
    finished = state["status"] == "finished"
    dealer = state["dealer"] if finished else [state["dealer"][0], {"rank": "?", "suit": "", "value": 0}]
    return {
        "bet": state["bet"],
        "player": state["player"],
        "dealer": dealer,
        "player_value": _hand_value(state["player"]),
        "dealer_value": _hand_value(state["dealer"]) if finished else None,
        "status": state["status"],
        "result": state.get("result"),
        "payout": state.get("payout", 0),
    }


_SLOTS_SYMBOLS = ["🍒", "🍋", "🍊", "🍇", "🔔", "⭐", "7", "💎"]
_SLOTS_WEIGHTS = [30, 22, 16, 12, 8, 6, 5, 4]
_SLOTS_PAYOUTS = {
    ("💎", "💎", "💎"): 50,
    ("7", "7", "7"): 20,
    ("⭐", "⭐", "⭐"): 10,
    ("🔔", "🔔", "🔔"): 5,
    ("🍇", "🍇", "🍇"): 3,
    ("🍊", "🍊", "🍊"): 2,
    ("🍋", "🍋", "🍋"): 1.5,
    ("🍒", "🍒", "🍒"): 1,
}


def _weighted_choice(symbols, weights):
    return secrets.choice(
        [s for s, w in zip(symbols, weights) for _ in range(w)]
    )


_RED_NUMBERS = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}


def _roulette_color(n):
    if n == 0:
        return "green"
    return "red" if n in _RED_NUMBERS else "black"


def _roulette_win(bet, number):
    btype = bet["type"]
    val = bet.get("value")
    if btype == "number":
        return int(val) == number, 36
    if btype == "red":
        return _roulette_color(number) == "red", 2
    if btype == "black":
        return _roulette_color(number) == "black", 2
    if btype == "even":
        return number != 0 and number % 2 == 0, 2
    if btype == "odd":
        return number != 0 and number % 2 == 1, 2
    if btype == "low":
        return 1 <= number <= 18, 2
    if btype == "high":
        return 19 <= number <= 36, 2
    if btype == "dozen":
        d = int(val)
        if d == 1:
            return 1 <= number <= 12, 3
        if d == 2:
            return 13 <= number <= 24, 3
        if d == 3:
            return 25 <= number <= 36, 3
    if btype == "column":
        c = int(val)
        if c == 1:
            return number in {1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34}, 3
        if c == 2:
            return number in {2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35}, 3
        if c == 3:
            return number in {3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36}, 3
    return False, 0


# ---------------------------------------------------------------------------
# Casino routes
# ---------------------------------------------------------------------------

@app.post("/api/casino/blackjack/start")
@require_login
def casino_bj_start():
    data = json_body()
    bet = as_int(data.get("bet"))
    if bet is None or bet < CASINO_MIN_BET or bet > CASINO_MAX_BET:
        return api_error("amount_invalid")
    uid = g.user["id"]
    with write_tx() as conn:
        target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["points"] < bet:
            return api_error("insufficient_points")
        conn.execute("UPDATE users SET points = points - ? WHERE id = ?", (bet, uid))
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_bet', ?)",
            (uid, -bet, target["points"] - bet, now_iso()),
        )
        deck = _shuffle_deck()
        player = [deck.pop(), deck.pop()]
        dealer = [deck.pop(), deck.pop()]
        state = {"uid": uid, "bet": bet, "deck": deck, "player": player, "dealer": dealer, "status": "playing"}
        pv = _hand_value(player)
        dv = _hand_value(dealer)
        if pv == 21:
            if dv == 21:
                conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (bet, uid))
                conn.execute(
                    "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_push', ?)",
                    (uid, bet, target["points"], now_iso()),
                )
                state["status"] = "finished"
                state["result"] = "push"
                state["payout"] = bet
            else:
                payout = int(bet * 2.5)
                conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (payout, uid))
                conn.execute(
                    "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_win', ?)",
                    (uid, payout, target["points"] - bet + payout, now_iso()),
                )
                state["status"] = "finished"
                state["result"] = "blackjack"
                state["payout"] = payout
                conn.execute(
                    "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'first_casino_win', ?)",
                    (uid, now_iso()),
                )
                conn.execute(
                    "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'blackjack_natural', ?)",
                    (uid, now_iso()),
                )
            sync_achievements(conn, uid)
            audit(conn, "casino_blackjack", "casino", None, f"bet {bet} result {state['result']}")
        session["bj"] = state
    return jsonify({"ok": True, "state": _bj_public(state)})


@app.post("/api/casino/blackjack/action")
@require_login
def casino_bj_action():
    data = json_body()
    action = data.get("action")
    state = session.get("bj")
    if not state or state.get("uid") != g.user["id"] or state.get("status") != "playing":
        return api_error("invalid_input")
    uid = g.user["id"]
    with write_tx() as conn:
        if action == "hit":
            state["player"].append(state["deck"].pop())
            pv = _hand_value(state["player"])
            if pv > 21:
                state["status"] = "finished"
                state["result"] = "bust"
                state["payout"] = 0
                audit(conn, "casino_blackjack", "casino", None, f"bet {state['bet']} bust")
            elif pv == 21:
                # auto-stand
                action = "stand"
        if action == "double":
            extra = state["bet"]
            target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
            if target is None or target["points"] < extra:
                return api_error("insufficient_points")
            conn.execute("UPDATE users SET points = points - ? WHERE id = ?", (extra, uid))
            conn.execute(
                "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_bet', ?)",
                (uid, -extra, target["points"] - extra, now_iso()),
            )
            state["bet"] += extra
            state["player"].append(state["deck"].pop())
            pv = _hand_value(state["player"])
            if pv > 21:
                state["status"] = "finished"
                state["result"] = "bust"
                state["payout"] = 0
            else:
                action = "stand"
        if action == "stand" and state["status"] == "playing":
            # dealer play
            while _hand_value(state["dealer"]) < 17:
                state["dealer"].append(state["deck"].pop())
            pv = _hand_value(state["player"])
            dv = _hand_value(state["dealer"])
            if dv > 21 or pv > dv:
                payout = state["bet"] * 2
                conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (payout, uid))
                conn.execute(
                    "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_win', ?)",
                    (uid, payout, 0, now_iso()),
                )
                state["result"] = "win"
                state["payout"] = payout
                conn.execute(
                    "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'first_casino_win', ?)",
                    (uid, now_iso()),
                )
            elif pv == dv:
                conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (state["bet"], uid))
                conn.execute(
                    "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_push', ?)",
                    (uid, state["bet"], 0, now_iso()),
                )
                state["result"] = "push"
                state["payout"] = state["bet"]
            else:
                state["result"] = "lose"
                state["payout"] = 0
            state["status"] = "finished"
            sync_achievements(conn, uid)
            audit(conn, "casino_blackjack", "casino", None, f"bet {state['bet']} result {state['result']}")
        session["bj"] = state
    return jsonify({"ok": True, "state": _bj_public(state)})


@app.post("/api/casino/slots/spin")
@require_login
def casino_slots_spin():
    data = json_body()
    bet = as_int(data.get("bet"))
    if bet is None or bet < CASINO_MIN_BET or bet > CASINO_MAX_BET:
        return api_error("amount_invalid")
    uid = g.user["id"]
    with write_tx() as conn:
        target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["points"] < bet:
            return api_error("insufficient_points")
        conn.execute("UPDATE users SET points = points - ? WHERE id = ?", (bet, uid))
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_bet', ?)",
            (uid, -bet, target["points"] - bet, now_iso()),
        )
        reels = [_weighted_choice(_SLOTS_SYMBOLS, _SLOTS_WEIGHTS) for _ in range(3)]
        mult = _SLOTS_PAYOUTS.get(tuple(reels), 0)
        payout = int(bet * mult) if mult else 0
        if payout > 0:
            conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (payout, uid))
            conn.execute(
                "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_win', ?)",
                (uid, payout, target["points"] - bet + payout, now_iso()),
            )
            conn.execute(
                "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'first_casino_win', ?)",
                (uid, now_iso()),
            )
            if mult >= 50:
                conn.execute(
                    "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'slot_jackpot', ?)",
                    (uid, now_iso()),
                )
        sync_achievements(conn, uid)
        audit(conn, "casino_slots", "casino", None, f"bet {bet} mult {mult} payout {payout}")
    return jsonify({"ok": True, "reels": reels, "multiplier": mult, "payout": payout})


@app.post("/api/casino/roulette/spin")
@require_login
def casino_roulette_spin():
    data = json_body()
    bets = data.get("bets")
    if not isinstance(bets, list) or not bets:
        return api_error("invalid_input")
    total = 0
    clean_bets = []
    for b in bets:
        if not isinstance(b, dict):
            return api_error("invalid_input")
        btype = b.get("type")
        amount = as_int(b.get("amount"))
        if btype not in {"number", "red", "black", "even", "odd", "low", "high", "dozen", "column"}:
            return api_error("invalid_input")
        if amount is None or amount < CASINO_MIN_BET or amount > CASINO_MAX_BET:
            return api_error("amount_invalid")
        clean_bets.append({"type": btype, "value": b.get("value"), "amount": amount})
        total += amount
    if total > CASINO_MAX_BET * 5:
        return api_error("amount_too_large")
    uid = g.user["id"]
    with write_tx() as conn:
        target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["points"] < total:
            return api_error("insufficient_points")
        conn.execute("UPDATE users SET points = points - ? WHERE id = ?", (total, uid))
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_bet', ?)",
            (uid, -total, target["points"] - total, now_iso()),
        )
        number = secrets.randbelow(37)
        color = _roulette_color(number)
        winnings = 0
        results = []
        for b in clean_bets:
            won, mult = _roulette_win(b, number)
            payout = int(b["amount"] * mult) if won else 0
            winnings += payout
            results.append({"type": b["type"], "value": b["value"], "amount": b["amount"], "won": won, "multiplier": mult, "payout": payout})
        if winnings > 0:
            conn.execute("UPDATE users SET points = points + ? WHERE id = ?", (winnings, uid))
            conn.execute(
                "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'casino_win', ?)",
                (uid, winnings, target["points"] - total + winnings, now_iso()),
            )
            conn.execute(
                "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'first_casino_win', ?)",
                (uid, now_iso()),
            )
            if winnings >= 1000:
                conn.execute(
                    "INSERT OR IGNORE INTO achievements (user_id, code, earned_at) VALUES (?, 'roulette_big_win', ?)",
                    (uid, now_iso()),
                )
        sync_achievements(conn, uid)
        audit(conn, "casino_roulette", "casino", None, f"spin {number} winnings {winnings}")
    return jsonify({"ok": True, "number": number, "color": color, "winnings": winnings, "results": results})


# ---------------------------------------------------------------------------
# Loans (no schema changes; tracked via existing ledger reasons)
# ---------------------------------------------------------------------------

LOAN_INTEREST = 1.25
LOAN_MAX_TOTAL = 10000
LOAN_MAX_SINGLE = 5000


def _loan_totals(conn, uid):
    loans = conn.execute(
        "SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND reason = 'loan'",
        (uid,),
    ).fetchone()["n"]
    direct = conn.execute(
        "SELECT COALESCE(SUM(delta), 0) AS n FROM ledger WHERE user_id = ? AND reason = 'loan_direct'",
        (uid,),
    ).fetchone()["n"]
    repayments = conn.execute(
        "SELECT COALESCE(SUM(-delta), 0) AS n FROM ledger WHERE user_id = ? AND reason = 'loan_repayment'",
        (uid,),
    ).fetchone()["n"]
    waived = conn.execute(
        "SELECT COALESCE(SUM(-delta), 0) AS n FROM ledger WHERE user_id = ? AND reason = 'loan_waive'",
        (uid,),
    ).fetchone()["n"]
    debt = int(round(loans * LOAN_INTEREST)) + direct - repayments - waived
    if debt < 0:
        debt = 0
    return loans, direct, repayments, waived, debt


@app.get("/api/loan")
@require_login
def loan_status():
    uid = g.user["id"]
    conn = get_db()
    loans, direct, repayments, waived, debt = _loan_totals(conn, uid)
    return jsonify({"loans": loans, "direct": direct, "repayments": repayments, "waived": waived, "debt": debt, "interest": LOAN_INTEREST})


@app.post("/api/loan/take")
@require_login
def loan_take():
    data = json_body()
    amount = as_int(data.get("amount"))
    if amount is None or amount < 1 or amount > LOAN_MAX_SINGLE:
        return api_error("amount_invalid")
    uid = g.user["id"]
    with write_tx() as conn:
        target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None:
            return api_error("not_found", 404)
        _, _, _, _, debt = _loan_totals(conn, uid)
        if debt + int(round(amount * LOAN_INTEREST)) > LOAN_MAX_TOTAL:
            return api_error("loan_limit", 409)
        balance = conn.execute(
            "UPDATE users SET points = points + ? WHERE id = ? RETURNING points", (amount, uid)
        ).fetchone()["points"]
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'loan', ?)",
            (uid, amount, balance, now_iso()),
        )
        sync_achievements(conn, uid)
        audit(conn, "loan_take", "loan", None, f"{amount}")
    return jsonify({"ok": True, "amount": amount, "balance": balance})


@app.post("/api/loan/repay")
@require_login
def loan_repay():
    data = json_body()
    amount = as_int(data.get("amount"))
    if amount is None or amount < 1:
        return api_error("amount_invalid")
    uid = g.user["id"]
    with write_tx() as conn:
        target = conn.execute("SELECT points FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None:
            return api_error("not_found", 404)
        _, _, _, _, debt = _loan_totals(conn, uid)
        if debt <= 0:
            return api_error("no_debt", 409)
        amount = min(amount, debt, target["points"])
        if amount < 1:
            return api_error("insufficient_points")
        balance = conn.execute(
            "UPDATE users SET points = points - ? WHERE id = ? RETURNING points", (amount, uid)
        ).fetchone()["points"]
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'loan_repayment', ?)",
            (uid, -amount, balance, now_iso()),
        )
        sync_achievements(conn, uid)
        audit(conn, "loan_repay", "loan", None, f"{amount}")
    return jsonify({"ok": True, "amount": amount, "balance": balance})


@app.get("/api/admin/loans")
@require_admin
def admin_loans():
    conn = get_db()
    rows = conn.execute(
        """SELECT u.id, u.username, u.display_name, u.points, u.role
           FROM users u WHERE u.removed_at IS NULL ORDER BY u.id ASC"""
    ).fetchall()
    out = []
    for r in rows:
        loans, direct, repayments, waived, debt = _loan_totals(conn, r["id"])
        out.append({
            "id": r["id"],
            "username": r["username"],
            "display_name": r["display_name"],
            "points": r["points"],
            "role": r["role"],
            "loans": loans,
            "direct": direct,
            "repayments": repayments,
            "waived": waived,
            "debt": debt,
        })
    out.sort(key=lambda x: (-x["debt"], x["username"].lower()))
    return jsonify({"loans": out})


@app.post("/api/admin/loans/<int:uid>/waive")
@require_admin
def admin_loan_waive(uid):
    data = json_body()
    amount = as_int(data.get("amount"))
    if amount is None or amount < 1:
        return api_error("amount_invalid")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        _, _, _, _, debt = _loan_totals(conn, uid)
        if debt <= 0:
            return api_error("no_debt", 409)
        amount = min(amount, debt)
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'loan_waive', ?)",
            (uid, -amount, target["points"], now_iso()),
        )
        audit(conn, "loan_waive", "loan", uid, f"{target['username']} waived {amount}")
    return jsonify({"ok": True, "amount": amount})


@app.post("/api/admin/loans/<int:uid>/add")
@require_admin
def admin_loan_add(uid):
    """Record debt on behalf of the House. Does not move points: the House
    grants the credit from the Players page, then records it here as debt."""
    data = json_body()
    amount = as_int(data.get("amount"))
    if amount is None or amount < 1:
        return api_error("amount_invalid")
    with write_tx() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if target is None or target["removed_at"]:
            return api_error("not_found", 404)
        conn.execute(
            "INSERT INTO ledger (user_id, delta, balance_after, reason, created_at) VALUES (?, ?, ?, 'loan_direct', ?)",
            (uid, amount, target["points"], now_iso()),
        )
        audit(conn, "loan_add", "loan", uid, f"{target['username']} debt +{amount}")
    return jsonify({"ok": True, "amount": amount})


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/m/<int:mid>")
def share_market(mid: int):
    conn = get_db()
    market = conn.execute(
        """SELECT m.*, u.display_name AS creator_name,
                  (SELECT COALESCE(SUM(amount), 0) FROM bets WHERE market_id = m.id) AS pool,
                  (SELECT COUNT(*) FROM bets WHERE market_id = m.id) AS bet_count
           FROM markets m JOIN users u ON u.id = m.created_by WHERE m.id = ?""",
        (mid,),
    ).fetchone()
    if market is None:
        return send_from_directory(app.static_folder, "index.html")

    base = request.url_root.rstrip("/")
    title = market["title"]
    if market["status"] == "settled":
        status_line = "Settled"
    elif market["status"] == "locked":
        status_line = "Locked"
    elif market["status"] == "void":
        status_line = "Void"
    else:
        status_line = "Open for bets"
    description = (
        market["description"].strip()
        if market["description"] and market["description"].strip()
        else f"{status_line} · {market['pool']} pts in the pot · {market['bet_count']} bets"
    )
    page_title = f"{title} · 1xAbbasia"
    image = f"{base}/static/img/og-default.png"
    target = f"{base}/#/market/{mid}"
    safe_title = escape(title)
    safe_desc = escape(description[:200])
    safe_page_title = escape(page_title)

    return Response(
        f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{safe_page_title}</title>
<meta name="description" content="{safe_desc}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="1xAbbasia">
<meta property="og:title" content="{safe_title}">
<meta property="og:description" content="{safe_desc}">
<meta property="og:url" content="{escape(target)}">
<meta property="og:image" content="{escape(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{safe_title}">
<meta name="twitter:description" content="{safe_desc}">
<meta name="twitter:image" content="{escape(image)}">
<link rel="stylesheet" href="/static/css/style.css">
</head>
<body class="share-page">
<main class="share-card">
  <p class="share-brand">1xAbbasia</p>
  <h1>{safe_title}</h1>
  <p class="share-desc">{safe_desc}</p>
  <p class="share-meta">{escape(status_line)} · {market["pool"]} pts · {market["bet_count"]} bets</p>
  <p><a class="btn btn-primary" href="{escape(target)}">Open the bet</a></p>
</main>
<script>location.replace({target!r});</script>
</body>
</html>""",
        mimetype="text/html",
    )


@app.errorhandler(404)
def not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "not_found"}), 404
    return send_from_directory(app.static_folder, "index.html")


@app.after_request
def no_cache_api(resp):
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


init_db()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    host = os.environ.get("HOST", "0.0.0.0")
    print(f"\n  1xAbbasia running on http://localhost:{port}")
    print(f"  Guests on your network can join at http://<your-ip>:{port}\n")
    app.run(host=host, port=port, debug=os.environ.get("FLASK_DEBUG") == "1", threaded=True)
