"""Manage the project-local Windows PostgreSQL development cluster."""
import argparse
from pathlib import Path
import secrets
import subprocess

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / ".cache/pgsql18/bin"
BASE = ROOT / "data/local-db"
CLUSTER = BASE / "cluster"
PORT = 55432


def password(name):
    path = BASE / (name + ".key")
    if not path.exists():
        with path.open("x", encoding="ascii") as output:
            output.write(secrets.token_hex(32))
    return path.read_text(encoding="ascii").strip()


def manage(action):
    BASE.mkdir(parents=True, exist_ok=True)
    account = subprocess.check_output(["whoami"], text=True).strip()
    subprocess.run(["icacls", BASE, "/inheritance:r", "/grant:r",
                    account + ":(OI)(CI)F", "*S-1-5-18:(OI)(CI)F",
                    "*S-1-5-32-544:(OI)(CI)F"], check=True)
    ctl = [BIN / "pg_ctl.exe", "-D", CLUSTER]
    if action == "stop":
        subprocess.run([*ctl, "stop", "-m", "fast"], check=True)
        return
    if not (CLUSTER / "PG_VERSION").exists():
        password("admin")
        subprocess.run([BIN / "initdb.exe", "-D", CLUSTER, "-U", "postgres",
                        "--auth=scram-sha-256", "--encoding=UTF8", "--locale=C",
                        "--pwfile", BASE / "admin.key"], check=True)
    if subprocess.run([*ctl, "status"], stdout=subprocess.DEVNULL).returncode:
        subprocess.run([*ctl, "start", "-l", BASE / "postgres.log",
                        "-o", f"-h 127.0.0.1 -p {PORT}"], check=True)
    with psycopg.connect(host="127.0.0.1", port=PORT, dbname="postgres",
                         user="postgres", password=password("admin"), autocommit=True) as db:
        if not db.execute("SELECT 1 FROM pg_roles WHERE rolname='satquery'").fetchone():
            db.execute(sql.SQL("CREATE ROLE satquery LOGIN PASSWORD {}").format(
                sql.Literal(password("app"))))
        if not db.execute("SELECT 1 FROM pg_database WHERE datname='satquery'").fetchone():
            db.execute("CREATE DATABASE satquery OWNER satquery")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["start", "stop"])
    manage(parser.parse_args().action)
