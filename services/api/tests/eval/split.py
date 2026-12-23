"""Build tune.json and locked.json from the labelled sources. Fixed seed, stratified by category."""

import json
import random
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).parent


def sentences():
    out = []
    for n, line in enumerate((HERE / "corpus.txt").read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        category, topic, text, labels = (
            (part.strip() for part in line.split(" | ", 3))
            if (line.count(" | ") >= 3)
            else [part.strip() for part in line.rstrip("| ").split(" | ", 2)] + [""]
        )
        row = {
            "id": f"s{n:03}",
            "category": category,
            "topic": topic,
            "text": text,
            "feelings": [],
            "optional": [],
            "others": [],
            "goal": [],
            "action": [],
            "thought": [],
            "clarify": False,
        }
        for label in filter(None, (part.strip() for part in labels.split(";"))):
            code, _, value = label.partition(" ")
            if code == "C":
                row["clarify"] = True
                continue
            word, _, times = value.partition("@")
            assert word.lower() in text.lower(), (n, word)
            if code == "F":
                row["feelings"].append({"word": word, "times": times.split("/")})
            else:
                key = {"?": "optional", "O": "others", "G": "goal", "A": "action", "T": "thought"}
                row[key[code]].append(word)
        out.append(row)
    return out


def cases(source="retrieval.txt"):
    out = []
    for line in (HERE / source).read_text(encoding="utf-8").splitlines():
        code, _, value = line.partition(" ")
        if code == "=":
            name, kind = value.split(" | ")
            out.append({"id": name, "category": kind, "query": "", "records": []})
        elif code == "Q":
            out[-1]["query"] = value
        elif code in "+-" and value:
            out[-1]["records"].append({"text": value, "relevant": code == "+"})
    return out


def halves(rows, rng):
    groups = defaultdict(list)
    for row in rows:
        groups[row["category"]].append(row)
    result = ([], [])
    turn = 0
    for name in sorted(groups):
        rng.shuffle(groups[name])
        for row in groups[name]:
            result[turn].append(row)
            turn ^= 1
    return [sorted(half, key=lambda r: r["id"]) for half in result]


if __name__ == "__main__":
    rng = random.Random(20261222)  # noqa: S311 - a fixed split, not a secret
    text, found = halves(sentences(), rng), halves(cases(), rng)
    for i, name in enumerate(("tune", "locked")):
        data = {"sentences": text[i], "retrieval": found[i]}
        (HERE / f"{name}.json").write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
        print(name, len(text[i]), len(found[i]))
    # Written later, before the semantic matcher existed, and never used to tune anything.
    data = {"sentences": [], "retrieval": cases("fresh.txt")}
    (HERE / "fresh.json").write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
