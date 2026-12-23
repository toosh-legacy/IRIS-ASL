# Blind evaluation set

All text is fictional. The labels were written from `docs/CONTRACT.md` and handoff sections 5.3, 5.4
and 9 before the author opened the pipeline or its tests. `corpus.txt` and `retrieval.txt` are the
source; `split.py` assigns whole entries to `tune.json` and `locked.json` with a fixed seed,
stratified by category. Rules may be changed only in response to `tune.json`.

Sentence line: `category | topic | text | labels`

- Topic `-` means none should be offered; `?` means not scored.
- Label `F word@time` is a feeling the client states about themselves. `word` is copied from the
  text and must lie inside the predicted source span. Times are `now`, `past`, `today`, `future`;
  `a/b` accepts either. An `unknown` time is reported separately and is not a wrong time.
- `? word` is a borderline wording (physical state, attitude): scored neither way.
- `O word` belongs to someone else. Reporting it as the client's is a wrong-person error.
- `G`, `A`, `T` plus a phrase: a goal, action or thought whose span should overlap the phrase.
- `C` means the engine should ask for clarification.
- Any other client feeling that is predicted is a false feeling.

Retrieval block: `= name | kind`, `Q` query, `+` relevant record, `-` record that is not relevant.
"Relevant" means a therapist would see the same matter in it: same situation, or the same matter
with a different outcome. Sharing only a broad topic or a common word is not enough.

## Results

Rules engine and lexical ranking, no model. `locked` was run twice in total: once on the unchanged
engine (3fd2e3c) and once after the changes were finished (fff296a). Nothing was changed after it.

| Measure | tune before | tune after | locked before | locked after |
|---|---|---|---|---|
| Feeling precision | 40/44 | 48/48 | 41/43 | 44/46 |
| Feeling recall | 40/52 | 48/52 | 41/49 | 44/49 |
| False feelings / wrong person | 1 / 3 | 0 / 0 | 2 / 0 | 2 / 0 |
| Wrong time | 0/40 | 0/48 | 0/41 | 0/44 |
| Topic found | 59/98 | 72/98 | 64/97 | 70/97 |
| Retrieval precision@3 | 16/30 | 21/26 | 8/14 | 10/17 |
| Retrieval recall@3 | 16/27 | 21/27 | 8/20 | 10/20 |
| No match shows nothing | 1/4 | 4/4 | 5/5 | 5/5 |

One author wrote the sentences, the labels and the rules, and remembered the locked sentences while
writing word lists. Treat the locked numbers as optimistic. No signer has reviewed the text. The
locked mismatches have now been read, so the next honest measurement needs new sentences, ideally
from somebody else.
