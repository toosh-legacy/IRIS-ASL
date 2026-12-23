"""python -m tests.eval.blind tune|locked [-v]: scores the rules engine on the blind set.

See README.md for the labels. `locked` prints counts only unless -v is given, so that running it
for a number does not reveal what to fix.
"""

import asyncio
import json
import sys
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from app.pipeline.extract import client_feelings, extract_with_rules
from app.pipeline.retrieve import Record, rank, with_closeness
from tests.eval.run import ratio

TOPIC = {
    "Workplace communication": "work",
    "School": "school",
    "Family": "family",
    "Friendships": "friends",
    "Health appointments": "health",
    "Travel": "travel",
    "Housing": "housing",
    None: "-",
}
WHEN = {"current": "now"}
KINDS = {"goal": "patient_goal", "action": "reported_action", "thought": "reported_thought"}


def same(value: str, word: str) -> bool:
    a, b = f" {value.lower()} ", f" {word.lower()} "
    return a in b or b in a


def score_sentences(rows: list[dict[str, Any]]) -> tuple[Counter[str], list[str]]:
    n: Counter[str] = Counter()
    notes: list[str] = []
    for row in rows:
        context = extract_with_rules(row["text"], row["id"], 1, [])
        problems = []
        n["spans"] += len(context.items)
        n["spans_ok"] += sum(i.source_span in row["text"] for i in context.items)
        left = list(row["feelings"])
        got = client_feelings(context.items)
        for item in got:
            label = next((f for f in left if same(item.value, f["word"])), None)
            if label:
                left.remove(label)
                n["right"] += 1
                when = WHEN.get(item.time_context, item.time_context)
                if when == "unknown":
                    n["time_unknown"] += 1
                elif when not in label["times"]:
                    n["wrong_time"] += 1
                    problems.append(f"time {item.value}={when}")
            elif any(same(item.value, w) for w in row["optional"]):
                n["borderline"] += 1
            else:
                wrong = any(same(item.value, w) for w in row["others"])
                n["wrong_person" if wrong else "false"] += 1
                problems.append(f"{'PERSON' if wrong else 'FALSE'} {item.value}")
        n["wanted"] += len(row["feelings"])
        problems += [f"missed {f['word']}" for f in left]
        if not row["feelings"] and not row["optional"]:
            n["silent_cases"] += 1
            n["silent"] += not got
        if row["topic"] != "?":
            topic = TOPIC[context.topic]
            group = "no_topic" if row["topic"] == "-" else "topic"
            n[f"{group}_cases"] += 1
            n[group] += topic == row["topic"]
            n["topic_wrong"] += topic not in ("-", row["topic"])
            if topic != row["topic"]:
                problems.append(f"topic {topic}!={row['topic']}")
        if row["clarify"]:
            n["clarify_cases"] += 1
            n["clarify"] += context.needs_clarification
            if not context.needs_clarification:
                problems.append("did not ask")
        for key, kind in KINDS.items():
            for phrase in row[key]:
                hit = any(
                    i.kind == kind and phrase.lower() in i.source_span.lower()
                    for i in context.items
                )
                n[f"{key}_cases"] += 1
                n[key] += hit
                if not hit:
                    problems.append(f"no {key}: {phrase}")
        if problems:
            notes.append(
                f"{row['id']} {row['category']}: {row['text']}\n      {'; '.join(problems)}"
            )
    return n, notes


def score_retrieval(cases: list[dict[str, Any]]) -> tuple[Counter[str], list[str]]:
    n: Counter[str] = Counter()
    notes = []
    now = datetime(2026, 12, 1, tzinfo=UTC)

    def topic(text: str) -> str | None:
        return extract_with_rules(text, "u", 1, []).topic

    for case in cases:
        records = [
            # Relevant records are listed first, so make them oldest: recency must not help.
            Record(str(i), r["text"], topic(r["text"]), now - timedelta(days=90 - 7 * i))
            for i, r in enumerate(case["records"])
        ]
        want = {str(i) for i, r in enumerate(case["records"]) if r["relevant"]}
        records = asyncio.run(with_closeness(case["query"], records))
        got = [m.record.id for m in rank(case["query"], topic(case["query"]), records)[:3]]
        n["hit"] += len(want & set(got))
        n["shown"] += len(got)
        n["relevant"] += min(3, len(want))
        if not want:
            n["empty_cases"] += 1
            n["empty"] += not got
        if set(got) != want:
            text = [r["text"] for r in case["records"]]
            notes.append(
                f"{case['id']}: {case['query']}"
                + "".join(f"\n      extra: {text[int(i)]}" for i in got if i not in want)
                + "".join(f"\n      missed: {text[int(i)]}" for i in sorted(want - set(got)))
            )
    return n, notes


def main() -> None:
    half = sys.argv[1]
    data = json.loads((Path(__file__).parent / f"{half}.json").read_text(encoding="utf-8"))
    n, notes = score_sentences(data["sentences"])
    r, found = score_retrieval(data["retrieval"])
    claimed = n["right"] + n["false"] + n["wrong_person"]
    results = {
        "feeling precision": ratio(n["right"], claimed),
        "feeling recall": ratio(n["right"], n["wanted"]),
        "false feelings": n["false"],
        "wrong person": n["wrong_person"],
        "wrong time": ratio(n["wrong_time"], n["right"]),
        "time left unknown": ratio(n["time_unknown"], n["right"]),
        "borderline wording reported": n["borderline"],
        "stays silent when no feeling is stated": ratio(n["silent"], n["silent_cases"]),
        "asks when labelled unclear": ratio(n["clarify"], n["clarify_cases"]),
        "supported spans": ratio(n["spans_ok"], n["spans"]),
        "topic found": ratio(n["topic"], n["topic_cases"]),
        "no topic offered when none fits": ratio(n["no_topic"], n["no_topic_cases"]),
        "wrong topic offered": n["topic_wrong"],
        **{f"{k}s found": ratio(n[k], n[f"{k}_cases"]) for k in KINDS},
        "retrieval precision@3 (of shown)": ratio(r["hit"], r["shown"]),
        "retrieval recall@3": ratio(r["hit"], r["relevant"]),
        "no-match shows nothing": ratio(r["empty"], r["empty_cases"]),
    }
    print(f"{half}: {len(data['sentences'])} sentences, {len(data['retrieval'])} retrieval cases")
    for name, value in results.items():
        print(f"  {name}: {value}")
    if "-v" in sys.argv:
        print(*notes, *found, sep="\n")


if __name__ == "__main__":
    main()
