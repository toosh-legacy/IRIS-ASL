"""SignMind runner. Standard library only; works the same on Windows, macOS and Linux.

python scripts/sm.py demo         install if needed, start everything, print the URL
python scripts/sm.py dev          hot-reloading API and web in this terminal, Ctrl+C stops both
python scripts/sm.py test         every suite; `test pytest e2e` runs only those
python scripts/sm.py create-user --role client --email a@b.org --name "Alex" --therapist t@b.org
python scripts/sm.py set-password --email a@b.org    for someone who forgot theirs
python scripts/sm.py bootstrap | seed | reset-demo | status | stop

No Docker, make or bash needed. Runtime state and logs live in .local/run.
"""

from __future__ import annotations

import argparse
import concurrent.futures as futures
import hashlib
import json
import os
import re
import secrets
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from collections.abc import Callable
from pathlib import Path

if sys.version_info < (3, 12):  # noqa: UP036 - an older one would stop below with a riddle
    sys.exit(f"SignMind needs Python 3.12 or newer. This is {sys.version.split()[0]}.")

ROOT = Path(__file__).resolve().parents[1]
API, WEB = ROOT / "services" / "api", ROOT / "apps" / "web"
RUN = ROOT / ".local" / "run"
STATE = RUN / "state.json"
WIN = os.name == "nt"
PY = API / ".venv" / ("Scripts/python.exe" if WIN else "bin/python")
NEXT = WEB / "node_modules" / "next" / "dist" / "bin" / "next"
WORKERS = "4"
SUITES = ("python-lint", "web-lint", "pytest", "vitest", "build", "e2e")
Command = list[str | Path]


class Failed(Exception):
    """A step failed; the message is all the user needs."""


# --- processes ------------------------------------------------------------------------------


def tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise Failed(f"{name} was not found. Install Node.js 22+ from https://nodejs.org first.")
    return path


def check_node() -> None:
    found = subprocess.run([tool("node"), "--version"], capture_output=True, text=True).stdout
    if int(found.strip().lstrip("v").split(".")[0] or 0) < 22:
        raise Failed(
            f"SignMind needs Node.js 22 or newer. This is {found.strip()}. See https://nodejs.org"
        )


def call(cmd: Command, cwd: Path = ROOT, env: dict[str, str] | None = None) -> None:
    code = subprocess.run([str(c) for c in cmd], cwd=cwd, env=env).returncode
    if code:
        raise Failed(f"{Path(cmd[0]).name} exited with {code}")


def birth(pid: int) -> str | None:
    """A start-time fingerprint, so a recycled PID is never mistaken for our process."""
    if WIN:
        import ctypes
        from ctypes import wintypes

        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        handle = wintypes.HANDLE(k32.OpenProcess(0x1000, False, pid))  # QUERY_LIMITED_INFORMATION
        if not handle:
            return None
        try:
            code, times = wintypes.DWORD(), [wintypes.FILETIME() for _ in range(4)]
            k32.GetExitCodeProcess(handle, ctypes.byref(code))
            if code.value != 259:  # STILL_ACTIVE
                return None
            k32.GetProcessTimes(handle, *(ctypes.byref(t) for t in times))
            return f"{times[0].dwHighDateTime}:{times[0].dwLowDateTime}"
        finally:
            k32.CloseHandle(handle)
    cmd = ["ps", "-o", "lstart=", "-o", "stat=", "-p", str(pid)]
    out = subprocess.run(cmd, capture_output=True, text=True).stdout.split()
    return " ".join(out[:-1]) if out and not out[-1].startswith("Z") else None


def spawn(cmd: Command, cwd: Path, env: dict[str, str], log: Path | None) -> dict:
    """Starts a detached service, or an attached one when there is no log file."""
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if WIN else 0
    options: dict = {}
    if log:
        log.parent.mkdir(parents=True, exist_ok=True)
        flags |= subprocess.CREATE_NO_WINDOW if WIN else 0
        options = {"stdout": log.open("wb"), "stderr": subprocess.STDOUT}
    proc = subprocess.Popen(
        [str(c) for c in cmd],
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        creationflags=flags,
        start_new_session=not WIN,
        **options,
    )
    if log:
        options["stdout"].close()
    return {"pid": proc.pid, "birth": birth(proc.pid), "log": str(log or "")}


def ours(proc: dict) -> bool:
    return bool(proc.get("birth")) and birth(proc["pid"]) == proc["birth"]


def kill(proc: dict) -> bool:
    """Stops a recorded process and its children, only if it is still the one we started."""
    if not ours(proc):
        return False
    pid = proc["pid"]
    if WIN:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
        return True
    os.killpg(pid, signal.SIGTERM)
    for _ in range(50):
        if not ours(proc):
            return True
        time.sleep(0.1)
    os.killpg(pid, signal.SIGKILL)
    return True


# --- configuration --------------------------------------------------------------------------


def dotenv() -> dict[str, str]:
    path, values = ROOT / ".env", {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.lstrip().startswith("#"):
                value = value.strip()
                if value[:1] in ("'", '"'):
                    value = value[1:].partition(value[0])[0]
                else:
                    value = "" if value.startswith("#") else value.partition(" #")[0].strip()
                values[key.strip()] = value
    return values


def setting(name: str) -> str:
    return os.environ.get(name) or dotenv().get(name, "")


def save_key(key: str) -> None:
    """Puts a Sign-Speak key in .env, which is created from the example if it is missing."""
    if not re.fullmatch(r"s8k_sk_[A-Za-z0-9_-]+", key):
        raise Failed("That is not a Sign-Speak secret key. It starts with s8k_sk_")
    path = ROOT / ".env"
    source = path if path.exists() else ROOT / ".env.example"
    lines = source.read_text(encoding="utf-8").splitlines()
    lines = [line for line in lines if not line.startswith("SIGN_SPEAK_API_KEY=")]
    path.write_text("\n".join([*lines, f"SIGN_SPEAK_API_KEY={key}"]) + "\n", encoding="utf-8")


def listening(port: int) -> bool:
    """Checks both loopback families: a server on ::1 alone would still answer for localhost."""
    for family, host in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")):
        try:
            with socket.socket(family) as sock:
                sock.settimeout(0.3)
                if sock.connect_ex((host, port)) == 0:
                    return True
        except OSError:
            continue
    return False


def free_port(preferred: int = 0) -> int:
    for port in [*range(preferred, preferred + 20), 0] if preferred else [0]:
        if port and listening(port):
            continue
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
                return int(sock.getsockname()[1])
            except OSError:
                continue  # Windows also reserves ranges
    raise Failed("no free port")


def get(url: str) -> dict | None:
    try:
        with urllib.request.urlopen(url, timeout=3) as response:
            body = response.read()
            return json.loads(body) if "json" in response.headers.get("content-type", "") else {}
    except (OSError, ValueError):
        return None


def wait(name: str, url: str, proc: dict, ready: Callable[[dict], bool], seconds: int = 60) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        body = get(url)
        if body is not None and ready(body):
            return
        if not ours(proc):
            break
        time.sleep(0.25)
    tail = Path(proc["log"]).read_text(encoding="utf-8", errors="replace").splitlines()[-25:]
    raise Failed(f"{name} did not become ready. Last lines of {proc['log']}:\n" + "\n".join(tail))


# --- installation ---------------------------------------------------------------------------


def uv() -> str:
    found = shutil.which("uv")
    if found:
        return found
    venv = ROOT / ".local" / "uv"
    exe = venv / ("Scripts/uv.exe" if WIN else "bin/uv")
    if not exe.exists():
        print("Installing uv into .local/uv")
        call([sys.executable, "-m", "venv", venv])
        python = venv / ("Scripts/python.exe" if WIN else "bin/python")
        call([python, "-m", "pip", "install", "--quiet", "uv"])
    return str(exe)


def web_installed() -> bool:
    """Compares the lockfile with what npm recorded, so a good install is never torn down."""
    try:
        want = json.loads((WEB / "package-lock.json").read_text(encoding="utf-8"))["packages"]
        recorded = WEB / "node_modules" / ".package-lock.json"
        have = json.loads(recorded.read_text(encoding="utf-8"))["packages"]
    except (OSError, ValueError, KeyError):
        return False
    return all(
        have.get(name, {}).get("version") == package.get("version")
        for name, package in want.items()
        if name and not package.get("optional") and not package.get("peer")
    )


def bootstrap(browsers: bool = False) -> None:
    check_node()  # before the long downloads
    call([uv(), "sync", "--frozen", "--quiet"], API)
    if not any((ROOT / ".local" / "models").glob("models--*/snapshots/*/onnx/*.onnx")):
        print("Downloading the language model (130 MB, once)")
        call([PY, "-m", "app.providers.meaning"], API)
    if not web_installed():
        print("Installing web dependencies")
        call([tool("npm"), "ci", "--no-audit", "--no-fund"], WEB)
    if browsers:
        deps = ["--with-deps"] if os.environ.get("CI") and sys.platform == "linux" else []
        cli = WEB / "node_modules" / "@playwright" / "test" / "cli.js"
        call([tool("node"), cli, "install", *deps, "chromium"], WEB)


# --- database -------------------------------------------------------------------------------

DB_TASK = """
import asyncio, os, sys
import asyncpg

async def main(action, name):
    conn = await asyncpg.connect(os.environ["SM_DB"])
    if action == "ensure":
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname=$1", name):
            await conn.execute(f'CREATE DATABASE "{name}"')
    else:
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    await conn.close()

asyncio.run(main(sys.argv[1], sys.argv[2]))
"""


def db_task(url: str, action: str, name: str) -> str:
    env = {**os.environ, "SM_DB": url}
    cmd = [str(PY), "-c", DB_TASK, action, name]
    done = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if done.returncode:
        raise Failed(f"database {action} failed: {done.stderr.strip().splitlines()[-1]}")
    return done.stdout.strip()


def localdb(action: str) -> str:
    cmd = [str(PY), str(ROOT / "scripts" / "localdb.py"), action]
    done = subprocess.run(cmd, capture_output=True, text=True)
    if done.returncode:
        raise Failed(f"local PostgreSQL {action} failed: {done.stderr.strip()[-400:]}")
    return done.stdout.strip()


def database(state: dict) -> str:
    """The configured database, or the embedded one, started here if it is not running."""
    return setting("DATABASE_URL") or embedded(state)


def embedded(state: dict) -> str:
    """The local one. Tests create and drop databases, so they never touch a configured server."""
    if localdb("status") != "running":
        localdb("start")
        state["started_postgres"] = True
        save(state)
    admin = localdb("url")
    db_task(admin, "ensure", "signmind")
    return sibling(admin, "signmind")


def sibling(url: str, name: str) -> str:
    head, _, query = url.partition("?")
    return head.rsplit("/", 1)[0] + f"/{name}" + (f"?{query}" if query else "")


# --- services -------------------------------------------------------------------------------


def load() -> dict:
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(state: dict) -> None:
    RUN.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, indent=2), encoding="utf-8")


def live_demo_env(recorded: bool) -> dict[str, str]:
    """Real captions behind the two demo buttons, on this computer only. The patient is a second
    person, or a recording until one joins."""
    if not setting("SIGN_SPEAK_API_KEY"):
        raise Failed("Live captions need SIGN_SPEAK_API_KEY in .env. Without a key: demo")
    return {
        "APP_MODE": "live",
        "AUTH_MODE": "demo",
        "ALLOW_DEMO_AUTH_IN_LIVE": "true",
        "SECRET_KEY": setting("SECRET_KEY") or secrets.token_hex(32),
        "STT_PROVIDER": "",
        "RECORDED_PATIENT": "true" if recorded else "false",
    }


def mode_env(live: bool) -> dict[str, str]:
    """`demo` is always the labelled fixture. Live is opt-in and takes the rest from .env."""
    return {"APP_MODE": "live"} if live else {"APP_MODE": "fixture", "AUTH_MODE": "demo"}


def api_env(db: str, web_port: int, api_port: int, **extra: str) -> dict[str, str]:
    return {
        **os.environ,
        "DATABASE_URL": db,
        "FRONTEND_ORIGIN": f"http://localhost:{web_port}",
        "API_BASE_URL": f"http://127.0.0.1:{api_port}",
        "PYTHONUNBUFFERED": "1",
        **extra,
    }


def start_api(env: dict[str, str], port: int, log: Path) -> dict:
    # One worker on purpose: live captions and sockets are held in this process's memory.
    cmd = [PY, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)]
    return spawn([*cmd, "--workers", "1", "--no-access-log"], API, env, log)


def source_hash(api_url: str) -> str:
    digest = hashlib.sha256(api_url.encode())
    paths = [WEB / n for n in ("package-lock.json", "next.config.ts", "tsconfig.json")]
    for folder in ("app", "components", "lib", "public"):
        paths += sorted(p for p in (WEB / folder).rglob("*") if p.is_file())
    for path in paths:
        if path.exists() and ".test." not in path.name:
            digest.update(path.relative_to(WEB).as_posix().encode() + path.read_bytes())
    return digest.hexdigest()


def build_web(api_url: str, target: Path) -> Path:
    """Production build copied out of .next, so a running demo survives later builds."""
    stamp, pointer, wanted = target / "stamp", target / "server-path", source_hash(api_url)
    if stamp.exists() and stamp.read_text() == wanted:
        return Path(pointer.read_text())
    env = {**os.environ, "NEXT_PUBLIC_API_BASE_URL": api_url, "NEXT_TELEMETRY_DISABLED": "1"}
    call([tool("node"), NEXT, "build"], WEB, env)
    standalone = WEB / ".next" / "standalone"
    servers = [p for p in standalone.rglob("server.js") if "node_modules" not in p.parts]
    if not servers:
        raise Failed("the web build produced no standalone server")
    relative = min(servers, key=lambda p: len(p.parts)).relative_to(standalone)
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(standalone, target / "app", symlinks=True)
    server = target / "app" / relative
    static = server.parent / ".next" / "static"
    shutil.copytree(WEB / ".next" / "static", static, dirs_exist_ok=True)
    if (WEB / "public").exists():
        shutil.copytree(WEB / "public", server.parent / "public", dirs_exist_ok=True)
    scan_bundle(static)
    pointer.write_text(str(server))
    stamp.write_text(wanted)
    return server


def scan_bundle(static: Path) -> None:
    """The browser bundle must not name or contain any server secret."""
    keys = "SIGN_SPEAK_API_KEY LLM_API_KEY OPENAI_API_KEY EMBEDDING_API_KEY"
    names = [*keys.split(), "TURN_PASSWORD", "SECRET_KEY"]
    values = [v for v in map(setting, (*names, "DATABASE_URL")) if len(v) >= 8]
    for path in static.rglob("*"):
        if path.suffix in (".js", ".css", ".map", ".json"):
            text = path.read_text(encoding="utf-8", errors="replace")
            if any(needle in text for needle in (*names, *values)):
                raise Failed(f"a server secret or its name is in the browser bundle: {path}")


def start_web(server: Path, port: int, log: Path) -> dict:
    env = {**os.environ, "PORT": str(port), "HOSTNAME": "127.0.0.1", "NODE_ENV": "production"}
    return spawn([tool("node"), server], server.parent, env, log)


def healthy(body: dict) -> bool:
    return body.get("status") == "ok" and body.get("database") is True


# --- commands -------------------------------------------------------------------------------


def demo(live: bool | str = False) -> None:
    if live in ("recorded", "people"):
        mode = live_demo_env(live == "recorded")
    else:
        mode = mode_env(bool(live))
    state = load()
    services = state.get("services", {})
    if services and state.get("live") == live and all(ours(p) for p in services.values()):
        if healthy(get(state["api"] + "/api/health") or {}):
            print(f"SignMind is already running at {state['url']}")
            return
    if services:
        stop_services(state)
    bootstrap()
    db = database(state)
    api_port, web_port = free_port(8000), free_port(3000)
    api_url, url = f"http://127.0.0.1:{api_port}", f"http://localhost:{web_port}"
    state |= {"api": api_url, "url": url, "live": live, "services": {}}
    try:
        env = api_env(db, web_port, api_port, **mode)
        state["services"]["api"] = start_api(env, api_port, RUN / "api.log")
        save(state)
        server = build_web(api_url, RUN / "web")
        state["services"]["web"] = start_web(server, web_port, RUN / "web.log")
        save(state)
        wait("The API", api_url + "/api/health", state["services"]["api"], healthy)
        wait("The web server", url, state["services"]["web"], lambda _: True)
    except (Failed, KeyboardInterrupt):
        stop_services(state)
        raise
    kind = "live mode" if live else "fixture mode: simulated captions, fictional records"
    print(f"\nSignMind is running ({kind})\n  {url}\n\nStop it with: python scripts/sm.py stop")


def dev() -> None:
    bootstrap()
    state = load()
    stop_services(state)
    db = database(state)
    api_port, web_port = free_port(8000), free_port(3000)
    web_env = {**os.environ, "NEXT_PUBLIC_API_BASE_URL": f"http://127.0.0.1:{api_port}"}
    uvicorn: Command = [PY, "-m", "uvicorn", "app.main:app", "--reload", "--reload-dir", "app"]
    # Recorded like the demo, so `stop` can clean up after a terminal that was closed.
    running: dict[str, dict] = {}
    url = f"http://localhost:{web_port}"
    state |= {"api": f"http://127.0.0.1:{api_port}", "url": url, "live": "dev", "services": running}
    try:
        api = [*uvicorn, "--port", str(api_port)]
        running["api"] = spawn(api, API, api_env(db, web_port, api_port), None)
        save(state)
        web: Command = [tool("node"), NEXT, "dev", "--port", str(web_port), "-H", "localhost"]
        running["web"] = spawn(web, WEB, web_env, None)
        save(state)
        print(f"\nSignMind dev: {url}  (Ctrl+C stops it)\n", flush=True)
        while all(map(ours, running.values())):
            time.sleep(0.5)
        raise Failed("a dev server exited; see the output above")
    except KeyboardInterrupt:
        print("Stopping")
    finally:
        stop_services(state)


def cli(command: str, *extra: str) -> None:
    """The API's own maintenance commands. `reset-demo` deletes demo organisations only."""
    bootstrap()
    env = api_env(database(load()), 3000, 8000, **mode_env(False))
    call([PY, "-m", "app.cli", command, *extra], API, env)


def simulate() -> None:
    """Replay fixtures/mock_sessions.txt through the app. Uses its own local database."""
    bootstrap()
    call([PY, "-m", "app.simulate"], API, None)


def stop_services(state: dict) -> list[str]:
    stopped = [name for name, proc in state.pop("services", {}).items() if kill(proc)]
    save(state)
    return stopped


def stop() -> None:
    state = load()
    stopped = stop_services(state)
    if state.pop("started_postgres", False) and PY.exists():
        localdb("stop")
        stopped.append("postgres")
        save(state)
    print("Stopped " + ", ".join(stopped) if stopped else "Nothing we started is running")


def status() -> None:
    services = load().get("services", {})
    for name, proc in services.items():
        print(f"{name}: {'running' if ours(proc) else 'stopped'}, pid {proc['pid']}, {proc['log']}")
    print(load().get("url", "") if services else "Not running")


# --- tests ----------------------------------------------------------------------------------


class Suite:
    """Runs commands in order, logging to a file so parallel suites do not interleave."""

    def __init__(self, name: str) -> None:
        self.log = RUN / "test" / f"{name}.log"
        self.log.parent.mkdir(parents=True, exist_ok=True)
        self.log.write_bytes(b"")

    def run(self, label: str, cmd: Command, cwd: Path, env: dict[str, str] | None = None) -> None:
        with self.log.open("ab") as out:
            args = [str(c) for c in cmd]
            code = subprocess.run(
                args,
                cwd=cwd,
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=out,
                stderr=subprocess.STDOUT,
            ).returncode
        if code:
            raise Failed(f"{label} exited with {code}")


def test(names: list[str], extra: list[str]) -> int:
    wanted = list(dict.fromkeys(names or SUITES))
    if "e2e" in wanted and "build" not in wanted:
        wanted.append("build")
    bootstrap(browsers="e2e" in wanted)
    server_db = embedded(load()) if {"pytest", "e2e"} & set(wanted) else ""
    api_port, web_port = free_port(), free_port()
    api_url, url = f"http://127.0.0.1:{api_port}", f"http://localhost:{web_port}"
    node, bins, built_web = tool("node"), WEB / "node_modules", RUN / "web-test"
    built: futures.Future[Path] = futures.Future()
    results: dict[str, bool] = {}
    lock = threading.Lock()

    def python_lint(s: Suite) -> None:
        s.run("ruff", [PY, "-m", "ruff", "check", "app", "tests"], API)
        rules = ["--config", "pyproject.toml", "--ignore", "S"]  # it exists to start processes
        s.run("ruff", [PY, "-m", "ruff", "check", *rules, ROOT / "scripts"], API)
        s.run("mypy", [PY, "-m", "mypy", "app"], API)

    def web_lint(s: Suite) -> None:
        s.run("eslint", [node, bins / "eslint" / "bin" / "eslint.js", "."], WEB)
        s.run("next typegen", [node, NEXT, "typegen"], WEB)  # tsc needs the generated route types
        s.run("tsc", [node, bins / "typescript" / "bin" / "tsc", "--noEmit"], WEB)

    def pytest(s: Suite) -> None:
        # The tests make their own throwaway databases on the embedded server.
        env = {k: v for k, v in os.environ.items() if k != "DATABASE_URL"}
        s.run("pytest", [PY, "-m", "pytest", "-q", "-n", WORKERS, *extra], API, env)

    def vitest(s: Suite) -> None:
        cmd: Command = [node, bins / "vitest" / "vitest.mjs", "run", "--maxWorkers", WORKERS]
        s.run("vitest", [*cmd, "--exclude", "e2e/**", "--exclude", "node_modules/**"], WEB)

    def build(s: Suite) -> None:
        try:
            s.run("build", [sys.executable, __file__, "build", api_url, "--out", built_web], ROOT)
            built.set_result(Path((built_web / "server-path").read_text()))
        except BaseException:
            built.set_exception(Failed("not run because the build failed"))
            raise

    def e2e(s: Suite) -> None:
        name, started = f"signmind_e2e_{secrets.token_hex(4)}", []
        db, logs = sibling(server_db, name), RUN / "test"
        db_task(server_db, "ensure", name)
        try:
            fast = {**mode_env(False), "FIXTURE_SPEED": "5", "DEMO_LAUNCH_PER_MINUTE": "1000"}
            fast["LLM_PROVIDER"] = "off"  # a key in .env must never be spent by a test
            fast["DEMO_DATA"] = "small"
            started.append(
                start_api(api_env(db, web_port, api_port, **fast), api_port, logs / "e2e-api.log")
            )
            started.append(start_web(built.result(), web_port, logs / "e2e-web.log"))
            wait("The API", api_url + "/api/health", started[0], healthy)
            wait("The web server", url, started[1], lambda _: True)
            env = {**os.environ, "E2E_BASE_URL": url, "E2E_API_URL": api_url}
            env |= {"E2E_DATABASE_URL": db, "E2E_API_LOG": str(logs / "e2e-api.log")}
            cli = bins / "@playwright" / "test" / "cli.js"
            s.run("playwright", [node, cli, "test", "--workers", WORKERS, *extra], WEB, env)
        finally:
            for proc in started:
                kill(proc)
            db_task(server_db, "drop", name)

    jobs = dict(zip(SUITES, (python_lint, web_lint, pytest, vitest, build, e2e), strict=True))

    def go(name: str) -> None:
        suite, began, note = Suite(name), time.monotonic(), ""
        try:
            jobs[name](suite)
        except Exception as error:  # every suite must report, whatever broke
            note = str(error) or type(error).__name__
        with lock:
            results[name] = not note
            took = time.monotonic() - began
            print(f"{'FAIL' if note else 'PASS'}  {name:<12}{took:6.1f}s  {note}", flush=True)
            if note:
                lines = suite.log.read_text(encoding="utf-8", errors="replace").splitlines()
                print("\n".join(f"      {line}" for line in lines[-40:]), flush=True)

    with futures.ThreadPoolExecutor(len(wanted)) as pool:
        list(pool.map(go, wanted))
    print(f"\n{sum(results.values())} of {len(results)} suites passed. Logs: {RUN / 'test'}")
    return 0 if all(results.values()) else 1


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):  # Windows pipes default to a legacy code page
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(
        prog="sm.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")
    run_demo = sub.add_parser("demo", help="start everything in the background, print the URL")
    run_demo.add_argument("--live", action="store_true", help="use the real provider set in .env")
    run_demo.add_argument(
        "--recorded", action="store_true", help="you are the therapist, a recording is the patient"
    )
    run_demo.add_argument(
        "--key", help="save this Sign-Speak key in .env, then start a live call for two people"
    )
    run_build = sub.add_parser("build", help="production web build for a given API address")
    run_build.add_argument("api_url", help="for example https://signmind.example.org")
    run_build.add_argument("--out", type=Path, default=ROOT / ".local" / "release")
    run_test = sub.add_parser("test", help="run the test suites, in parallel")
    run_test.add_argument("suites", nargs="*", metavar="suite", help=", ".join(SUITES))
    run_test.add_argument("--args", default="", help="extra arguments for pytest or e2e")
    run_bootstrap = sub.add_parser("bootstrap", help="install dependencies only")
    run_bootstrap.add_argument("--no-browsers", action="store_true", help="for a server")
    run_user = sub.add_parser("create-user", help="add a password account; asks for the password")
    run_user.add_argument("--role", required=True, choices=["therapist", "client"])
    run_user.add_argument("--email", required=True)
    run_user.add_argument("--name", required=True)
    run_user.add_argument(
        "--therapist", action="append", default=[], help="their therapist's email"
    )
    run_user.add_argument("--org", default="org_live", help="accounts only see their own org")
    run_password = sub.add_parser("set-password", help="replace a forgotten password")
    run_password.add_argument("--email", required=True)
    simple: dict[str, Callable[[], None]] = {
        "dev": dev,
        "seed": lambda: cli("seed"),
        "reset-demo": lambda: cli("reset-demo"),
        "database": lambda: cli("database"),
        "simulate": simulate,
        "status": status,
        "stop": stop,
    }
    for name in simple:
        sub.add_parser(name)
    args = parser.parse_args()
    try:
        if args.command == "demo":
            if args.key:
                save_key(args.key)
            if args.recorded:
                demo("recorded")
            else:
                demo("people" if args.key and not args.live else args.live)
        elif args.command == "bootstrap":
            bootstrap(browsers=not args.no_browsers)
        elif args.command == "create-user":
            pairs = [f"--{name}={getattr(args, name)}" for name in ("org", "role", "email", "name")]
            cli("create-user", *pairs, *(f"--therapist={email}" for email in args.therapist))
        elif args.command == "set-password":
            cli("set-password", f"--email={args.email}")
        elif args.command == "build":
            if not web_installed():
                bootstrap()
            print(f"Run it with: node {build_web(args.api_url.rstrip('/'), args.out.resolve())}")
        elif args.command == "test":
            if unknown := set(args.suites) - set(SUITES):
                parser.error(f"unknown suite {', '.join(unknown)}; choose from {', '.join(SUITES)}")
            return test(args.suites, shlex.split(args.args))
        else:
            simple[args.command]()
    except Failed as error:
        print(f"\n{error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
