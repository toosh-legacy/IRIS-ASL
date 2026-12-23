"""Sentence embeddings on this machine: no key, no cost, and no words leave the server.

all-MiniLM-L12-v2 (Sentence-Transformers, Apache-2.0) through FastEmbed and ONNX Runtime. It was the
best of eight models and rerankers we compared; see tests/eval/README.md. `python -m
app.providers.meaning` downloads it once. Without it everything still works, ranked by shared words.
"""

import asyncio
import hashlib
import logging
import os
import sys
import threading
from collections import OrderedDict
from collections.abc import Sequence
from typing import Any

import numpy as np

from app.config import ROOT, get_settings

log = logging.getLogger(__name__)

MODEL = "sentence-transformers/all-MiniLM-L12-v2"
FOLDER = ROOT / ".local" / "models"
MAX_CACHED = 20_000  # about 30 MB
MAX_CHARS = 1000

_lock = threading.Lock()  # one model, one request at a time: captions must never starve the API
_model: Any = None
_failed = False
_cache: OrderedDict[bytes, np.ndarray] = OrderedDict()


def _load(download: bool = False) -> Any:
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType

    if MODEL not in {m["model"] for m in TextEmbedding.list_supported_models()}:
        TextEmbedding.add_custom_model(
            model=MODEL,
            pooling=PoolingType.MEAN,
            normalization=True,
            sources=ModelSource(hf=MODEL),
            dim=384,
            model_file="onnx/model.onnx",
        )
    folder = os.environ.get("MODEL_DIR", str(FOLDER))
    return TextEmbedding(MODEL, cache_dir=folder, threads=2, local_files_only=not download)


def enabled() -> bool:
    return get_settings().embedding_provider == "local" and not _failed


def vectors(texts: Sequence[str]) -> np.ndarray | None:
    """One unit vector per text, or None when the model is off or missing. Blocking."""
    global _model, _failed
    if not enabled():
        return None
    # The cache holds hashes, never words, so a deleted line leaves nothing readable behind.
    keys = [hashlib.sha256(t.encode()).digest() for t in texts]
    with _lock:
        try:
            if _model is None:
                _model = _load()
            new = {k: t[:MAX_CHARS] for k, t in zip(keys, texts, strict=True) if k not in _cache}
            if new:
                for key, vector in zip(new, _model.embed(list(new.values())), strict=True):
                    _cache[key] = np.asarray(vector, dtype=np.float32)
        except Exception as exc:
            _failed = True
            log.warning("local language model unavailable (%s); using words", type(exc).__name__)
            return None
        for key in keys:
            _cache.move_to_end(key)
        found = np.stack([_cache[k] for k in keys]) if keys else np.zeros((0, 384), np.float32)
        while len(_cache) > MAX_CACHED:
            _cache.popitem(last=False)
        return found


async def compare(text: str, others: Sequence[str]) -> list[float] | None:
    """How close each text is in meaning, from about 0 to 1."""
    if not others or not enabled():
        return None
    found = await asyncio.to_thread(vectors, [text, *others])
    return None if found is None else [float(x) for x in found[1:] @ found[0]]


if __name__ == "__main__":
    try:
        _load(download=True)
    except Exception as problem:
        print(f"The language model could not be downloaded ({type(problem).__name__}).")
        print("SignMind still works: it connects lines by shared words until the next start.")
        sys.exit(0)
