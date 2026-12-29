"""Checks the key that lets a model name events, with one made-up sentence.

  python scripts/ai_check.py

Put LLM_API_KEY in .env first: an OpenAI key (sk-...) or a Claude key (sk-ant-...). Without a key
the built-in keywords do the naming. This sends one fictional line, which costs well under a cent,
and shows what has been spent of LLM_BUDGET_USD. The key is never printed.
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
    from app.config import LLM_MODELS, Settings
    from app.pipeline.extract import Candidate, validate
    from app.providers import budget
    from app.providers.llm import LlmUnavailable, read_line

    settings = Settings(app_mode="fixture", auth_mode="demo")
    if settings.llm_provider not in LLM_MODELS or not settings.llm_api_key:
        print("FAIL  LLM_API_KEY is empty (or LLM_PROVIDER=off). Keywords name the events.")
        return 1
    try:
        found = await read_line(settings, LINE, "check", [])
    except LlmUnavailable:
        print(f"FAIL  {settings.llm_model} did not answer. The line above says why: 401 is a wrong")
        print("      key, 404 a model this key cannot use, 429 or 400 often no credit left.")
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
    print(f"Spent ${budget.spent():.4f} of ${settings.llm_budget_usd:.2f} (LLM_BUDGET_USD).")
    return 0


if __name__ == "__main__":
    if not sm.PY.exists():
        sys.exit("Run this first: python scripts/sm.py bootstrap")
    if Path(sys.prefix).resolve() != sm.PY.parent.parent.resolve():
        sys.exit(subprocess.run([str(sm.PY), __file__]).returncode)
    logging.basicConfig(level=logging.WARNING, format="      %(message)s")
    sys.path.insert(0, str(sm.API))
    sys.exit(asyncio.run(main()))
