"""Checks the key that lets Claude name events, with one made-up sentence.

  python scripts/ai_check.py

Put LLM_API_KEY in .env first. Without a key the built-in keywords do the naming. This sends one
fictional line to the Claude API, which costs well under a cent. The key is never printed.
"""

from __future__ import annotations

import asyncio
import logging
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sm

LINE = "I felt unhappy after my office presentation for the symposium."


async def main() -> int:
    from app.config import Settings
    from app.pipeline.extract import Candidate, validate
    from app.providers.llm import LlmUnavailable, client_for, extract_with_model

    settings = Settings(app_mode="fixture", auth_mode="demo")
    if settings.llm_provider != "anthropic" or not settings.llm_api_key:
        print("FAIL  LLM_API_KEY is empty (or LLM_PROVIDER=off). Keywords name the events.")
        return 1
    try:
        async with client_for(settings) as client:
            found = await extract_with_model(client, settings.llm_model, LINE, "check", [])
    except LlmUnavailable:
        print("FAIL  Claude did not answer. The line above says why: 401 is a wrong key,")
        print("      400 often an account without credits, 429 too many requests.")
        return 1
    context = validate(
        [Candidate(i.kind, i.value, i.subject, i.time_context, i.source_span) for i in found.items],
        text=LINE,
        utterance_id="check",
        revision=1,
        origin="model",
        topic=found.topic,
        reason=None,
    )
    print(f"OK    {settings.llm_model} answered.\n      Line:  {LINE}")
    for item in context.items:
        print(f"      {item.kind}: {item.value}")
    return 0


if __name__ == "__main__":
    if not sm.PY.exists():
        sys.exit("Run this first: python scripts/sm.py bootstrap")
    if Path(sys.prefix).resolve() != sm.PY.parent.parent.resolve():
        sys.exit(subprocess.run([str(sm.PY), __file__]).returncode)
    logging.basicConfig(level=logging.WARNING, format="      %(message)s")
    sys.path.insert(0, str(sm.API))
    sys.exit(asyncio.run(main()))
