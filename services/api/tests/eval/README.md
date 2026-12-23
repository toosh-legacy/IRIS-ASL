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
