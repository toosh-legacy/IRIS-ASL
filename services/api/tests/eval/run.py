"""python -m tests.eval.run [-v]: rules engine and lexical ranking on fictional labelled cases."""

import asyncio
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from app.pipeline.extract import extract_with_rules
from app.pipeline.retrieve import Record, rank, with_closeness

CASES = json.loads((Path(__file__).parent / "cases.json").read_text(encoding="utf-8"))
Result = tuple[dict[str, str], list[str]]


def ratio(top: int, bottom: int) -> str:
    return f"{top}/{bottom} ({top / bottom:.0%})" if bottom else "n/a"


def score_extraction(cases: list[dict[str, Any]]) -> Result:
    supported = spans = hit = found = expected = topics = clarify = clarify_total = 0
    misses = []
    for case in cases:
        context = extract_with_rules(case["text"], case["id"], 1, [])
        spans += len(context.items)
        supported += sum(item.source_span in case["text"] for item in context.items)
        got = {
            (i.value.lower(), i.time_context)
            for i in context.items
            if i.kind == "reported_feeling" and i.subject == "client"
        }
        want = {(label, when) for label, when in case["feelings"]}
        hit += len(got & want)
        found += len(got)
        expected += len(want)
        topics += context.topic == case["topic"]
        asked = "clarify" not in case or context.needs_clarification == case["clarify"]
        if "clarify" in case:
            clarify_total += 1
            clarify += asked
        if got != want or context.topic != case["topic"] or not asked:
            misses.append(
                f"    {case['id']}: got {sorted(got)}, {context.topic};"
                f" want {sorted(want)}, {case['topic']}"
            )
    return {
        "supported spans": ratio(supported, spans),
        "explicit feeling precision": ratio(hit, found),
        "explicit feeling recall": ratio(hit, expected),
        "topic accuracy": ratio(topics, len(cases)),
        "clarification as labelled": ratio(clarify, clarify_total),
    }, misses


def score_retrieval(cases: list[dict[str, Any]]) -> Result:
    now = datetime(2026, 12, 1, tzinfo=UTC)
    corpus = [
        Record(r["id"], r["text"], r["topic"], now - timedelta(days=r["days_ago"]))
        for r in CASES["retrieval"]["corpus"]
    ]
    hit = shown = relevant = empty = empty_total = 0
    misses = []
    for case in cases:
        related = case["mode"] == "related"
        topic = extract_with_rules(case["text"], case["id"], 1, []).topic if related else None
        near = asyncio.run(with_closeness(case["text"], corpus))
        got = [m.record.id for m in rank(case["text"], topic, near, search=not related)[:3]]
        want = set(case["relevant"])
        hit += len(want & set(got))
        shown += len(got)
        relevant += min(3, len(want))
        if not want:
            empty_total += 1
            empty += not got
        if set(got) != want:
            misses.append(f"    {case['id']}: got {got}, want {sorted(want)}")
    return {
        "precision@3 (of records shown)": ratio(hit, shown),
        "recall@3": ratio(hit, relevant),
        "shows nothing when nothing fits": ratio(empty, empty_total),
    }, misses


def main() -> None:
    for title, score in (("extraction", score_extraction), ("retrieval", score_retrieval)):
        groups = {k: v for k, v in CASES[title].items() if k != "corpus"}
        for group, cases in groups.items():
            results, misses = score(cases)
            print(f"{title} / {group} ({len(cases)} cases)")
            for name, value in results.items():
                print(f"  {name}: {value}")
            if "-v" in sys.argv and misses:
                print("  mismatches:", *misses, sep="\n")


if __name__ == "__main__":
    main()
