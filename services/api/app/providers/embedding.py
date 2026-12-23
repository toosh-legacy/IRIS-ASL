"""Optional OpenAI-compatible embeddings. Without them ranking is lexical."""

import logging
import math
from typing import Protocol

import httpx

from app.config import get_settings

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


def get_embedder() -> Embedder | None:
    settings = get_settings()
    if settings.embedding_provider != "openai-compatible":
        return None
    if not (settings.embedding_base_url and settings.embedding_model):
        log.warning("embeddings need EMBEDDING_BASE_URL and EMBEDDING_MODEL; ranking is lexical")
        return None
    return OpenAICompatible(
        settings.embedding_base_url, settings.embedding_api_key, settings.embedding_model
    )
