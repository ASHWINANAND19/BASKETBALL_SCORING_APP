"""Apply backend/schema.sql to the database configured by the DB_* environment variables.

    cd backend
    export DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... DB_SSL_CA=ca.pem
    python apply_schema.py

If DB_PASSWORD is not set you are prompted for it (hidden input).
Reads the same variables as main.py (see .env.example). Idempotent.
"""
import getpass
import os
import ssl
import sys
from pathlib import Path

import pymysql

try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass

BASE = Path(__file__).resolve().parent


def statements(sql: str):
    lines = [l for l in sql.splitlines() if not l.strip().startswith("--")]
    for stmt in "\n".join(lines).split(";"):
        if stmt.strip():
            yield stmt.strip()


def main() -> int:
    ca = os.getenv("DB_SSL_CA", "")
    password = os.getenv("DB_PASSWORD")
    if password is None:  # not set: ask (input is hidden, nothing is stored)
        password = getpass.getpass("DB password: ")
    kwargs = dict(
        host=os.getenv("DB_HOST", "127.0.0.1"),
        port=int(os.getenv("DB_PORT", "3306")),
        user=os.getenv("DB_USER", "root"),
        password=password,
        autocommit=True,
    )
    if ca:
        p = Path(ca)
        kwargs["ssl"] = ssl.create_default_context(cafile=str(p if p.is_absolute() else BASE / p))

    conn = pymysql.connect(**kwargs)
    try:
        with conn.cursor() as cur:
            for stmt in statements((BASE / "schema.sql").read_text()):
                cur.execute(stmt)
                print("ok:", stmt.split("(")[0].strip()[:80])
    finally:
        conn.close()
    print("schema applied")
    return 0


if __name__ == "__main__":
    sys.exit(main())
