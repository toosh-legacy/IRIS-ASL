"""Embedded PostgreSQL 18 + pgvector for local development. No Docker and no system install.

Usage (from services/api):  .venv/Scripts/python ../../scripts/localdb.py start|stop|url|status
Data lives in <repo>/.local/pg. SIGNMIND_PG_DIR moves it, so parallel test runs can be isolated.
"""

from __future__ import annotations

import os
import socket
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = Path(os.environ.get("SIGNMIND_PG_DIR", ROOT / ".local" / "pg"))
DATA, LOG, PORT_FILE = BASE / "data", BASE / "postgres.log", BASE / "port"
EXE = ".exe" if os.name == "nt" else ""
QUIET = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}


def bin_dir() -> Path:
    import pixeltable_pgserver

    return Path(pixeltable_pgserver.__file__).parent / "pginstall18" / "bin"


def tool(name: str) -> str:
    return str(bin_dir() / f"{name}{EXE}")


def free_port() -> int:
    """Prefer a stable port, but Windows reserves ranges, so prove each one by binding."""
    for port in (5433, 5543, 5643, 15432, 25432, 0):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
                return int(sock.getsockname()[1])
            except OSError:
                continue
    raise RuntimeError("no free local port")


def running() -> bool:
    if not (DATA / "PG_VERSION").exists():
        return False
    return subprocess.run([tool("pg_ctl"), "-D", str(DATA), "status"], **QUIET).returncode == 0


def url(database: str = "postgres") -> str:
    return f"postgresql://postgres@127.0.0.1:{PORT_FILE.read_text().strip()}/{database}"


def start() -> str:
    BASE.mkdir(parents=True, exist_ok=True)
    if not (DATA / "PG_VERSION").exists():
        args = ["-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale"]
        subprocess.run([tool("initdb"), "-D", str(DATA), *args], check=True, **QUIET)
    if not running():
        port = free_port()
        PORT_FILE.write_text(str(port))
        opts = f"-p {port} -c listen_addresses=127.0.0.1"
        cmd = [tool("pg_ctl"), "-D", str(DATA), "-l", str(LOG), "-o", opts, "-w", "start"]
        if subprocess.run(cmd, **QUIET).returncode != 0:
            raise SystemExit(f"PostgreSQL failed to start; see {LOG}")
    return url()


def stop() -> None:
    if running():
        subprocess.run([tool("pg_ctl"), "-D", str(DATA), "-m", "fast", "-w", "stop"], **QUIET)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else "status"
    if action == "start":
        print(start())
    elif action == "stop":
        stop()
        print("stopped")
    elif action == "url":
        print(url())
    else:
        print("running" if running() else "stopped")
