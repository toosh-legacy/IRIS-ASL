"""A hard stop on what the event-naming model may cost, kept on this machine.

Every request first sets aside the most it could cost. If that would pass the limit, it is not sent.
The unused part is returned once the provider reports what was used, so the total is never too low.
A file, not the app's database: every copy of the app on this machine shares one limit, and a new
demo database does not reset it.
"""

import contextlib
import sqlite3
from collections.abc import Iterator
from pathlib import Path

from app.config import ROOT

LEDGER = ROOT / ".local" / "ai_spend.sqlite"

# US dollars per million tokens, input and output (list prices, December 2026).
PRICES = {
    "gpt-6-luna": (0.10, 0.50),
    "gpt-6.1-terra": (1.00, 5.00),
    "gpt-6.2-sol": (2.00, 10.00),
    "gpt-6.3-astra": (8.00, 40.00),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-sonnet-5-6": (2.00, 10.00),
    "claude-opus-5-6": (5.00, 25.00),  # list 4 and 20; a fallback model may cost this much
}
UNKNOWN = (30.00, 180.00)  # a model not listed counts as the dearest one on sale


class OverBudget(Exception):
    pass


def cost(model: str, input_tokens: int, output_tokens: int) -> float:
    into, out = PRICES.get(model, UNKNOWN)
    return (input_tokens * into + output_tokens * out) / 1_000_000


@contextlib.contextmanager
def _ledger(path: Path) -> Iterator[sqlite3.Connection]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with contextlib.closing(sqlite3.connect(path, timeout=2)) as conn, conn:
        conn.execute("CREATE TABLE IF NOT EXISTS spend (id INTEGER PRIMARY KEY, usd REAL NOT NULL)")
        conn.execute("INSERT OR IGNORE INTO spend VALUES (1, 0)")
        yield conn


def spent() -> float:
    with _ledger(LEDGER) as conn:
        return float(conn.execute("SELECT usd FROM spend").fetchone()[0])


def reserve(usd: float, limit: float) -> None:
    """One statement, so two requests at once cannot both take the last of the money."""
    with _ledger(LEDGER) as conn:
        done = conn.execute("UPDATE spend SET usd = usd + ? WHERE usd + ? <= ?", (usd, usd, limit))
        if done.rowcount != 1:
            raise OverBudget


def give_back(usd: float) -> None:
    with _ledger(LEDGER) as conn:
        conn.execute("UPDATE spend SET usd = max(0, usd - ?)", (usd,))
