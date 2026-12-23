"""Optional OpenAI-compatible embeddings. Without them ranking is lexical."""

import logging
import math
import os
from pathlib import Path
from typing import Protocol
from urllib.parse import urlsplit

import httpx

from app.config import ROOT, get_settings

log = logging.getLogger(__name__)

TIMEOUT_S = 5.0


class EmbeddingUnavailable(Exception):
    pass


class Embedder(Protocol):
    model: str

    async def embed(self, text: str) -> list[float]: ...


class OpenAICompatible:
    def __init__(self, base_url: str, api_key: str, model: str) -> None:
        self.model = model
        self._url = f"{base_url.rstrip('/')}/embeddings"
        self._headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}

    async def embed(self, text: str) -> list[float]:
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT_S) as http:
                res = await http.post(
                    self._url, headers=self._headers, json={"model": self.model, "input": text}
                )
            res.raise_for_status()
            vector = [float(x) for x in res.json()["data"][0]["embedding"]]
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
            log.warning("embedding request failed: %s", type(exc).__name__)
            raise EmbeddingUnavailable from None
        if not vector or not all(map(math.isfinite, vector)):
            raise EmbeddingUnavailable
        return vector


def can_compare(cpu: Path = Path("/proc/cpuinfo")) -> bool:
    """Whether the database can compare vectors on this machine without crashing.

    The embedded PostgreSQL for Linux ships a pgvector built with AVX-512. On a processor without
    it, one comparison kills the whole server, so ranking must stay lexical there. Any other
    database, such as Supabase, picks its own build.
    """
    if not cpu.exists():  # not Linux
        return True
    port = Path(os.environ.get("SIGNMIND_PG_DIR", ROOT / ".local" / "pg")) / "port"
    try:
        database = urlsplit(get_settings().database_url)
        embedded = not database.hostname or (
            database.hostname == "127.0.0.1" and port.read_text().strip() == str(database.port)
        )
        return not embedded or "avx512f" in cpu.read_text()
    except (OSError, ValueError):
        return True


def get_embedder() -> Embedder | None:
    settings = get_settings()
    if settings.embedding_provider != "openai-compatible":
        return None
    if not can_compare():
        log.warning("the embedded database cannot compare vectors on this processor")
        return None
    if not (settings.embedding_base_url and settings.embedding_model):
        log.warning("embeddings need EMBEDDING_BASE_URL and EMBEDDING_MODEL; ranking is lexical")
        return None
    return OpenAICompatible(
        settings.embedding_base_url, settings.embedding_api_key, settings.embedding_model
    )
