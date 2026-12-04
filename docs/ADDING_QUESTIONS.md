# Adding questions — the repo is the database

The question database lives in **`data/questions/`**, one JSON file per topic.
The app auto-loads every `*.json` file there (files starting with `_`, like
`_template.json`, are ignored). You can edit these files **directly on GitHub**
(pencil icon → commit) or locally. No code changes are needed to add a topic.

## Workflow

1. **Pick or create a topic file.** e.g. `data/questions/renal.json`.
   Copy `data/questions/_template.json` as a starting point.
2. **Paste question objects** into the JSON array (see format below).
3. **Validate:**
   ```bash
   npm run questions:check
   ```
   This checks JSON syntax, required fields, unique ids, ≥3 answers, weights
   1–100, and that nothing is pasted as `live`. CI runs the same check on every
   push/PR that touches `data/questions/` (`.github/workflows/questions.yml`),
   so a bad paste is caught even if you edit via the GitHub web UI.
4. **Commit & push.** The next `npm run dev` / `npm run build` regenerates the
   import manifest (`src/lib/question-bank.generated.ts`) automatically and the
   new questions enter daily rotation.

> In **demo mode** the app plays these files directly (labeled "private demo").
> In **live mode** (Supabase), run `npm run import-seed` to load them as drafts,
> then approve at `/review`. Only `live` (human-approved) questions rotate.

## Question format

```json
{
  "id": "renal-001",
  "prompt_text": "Name a cause of acute kidney injury.",
  "topic": "renal",
  "subtopic": "aki",
  "source": "manual",
  "difficulty": "student",
  "judge_rubric": "Accept pre-renal, intrinsic and post-renal causes. Reject 'dehydration' only if framed as a synonym of hypovolemia (accept). Reject unrelated causes.",
  "status": "draft",
  "answer_key": [
    { "answer": "hypovolemia", "aliases": ["dehydration", "volume depletion", "haemorrhage"], "weight": 12 },
    { "answer": "sepsis", "aliases": ["septic shock", "severe infection"], "weight": 15 },
    { "answer": "nephrotoxic drugs", "aliases": ["nsaids", "gentamicin", "contrast", "aminoglycosides"], "weight": 20 },
    { "answer": "urinary obstruction", "aliases": ["post renal", "bph", "ureteric stone", "obstructive uropathy"], "weight": 25 }
  ]
}
```

### Field rules

| Field | Rule |
|---|---|
| `id` | Unique lowercase slug across **all** files, e.g. `renal-001`. |
| `prompt_text` | 10–300 chars. Open-ended ("Name a cause/sign/feature of…"), **multiple** valid answers. |
| `topic` | Short lowercase subject. Drives topic mixing in the daily set. |
| `subtopic` | Optional. |
| `source` | `manual` \| `pdf_doc_id` \| `llm` \| `web`. Pasted-by-hand = `manual`. |
| `difficulty` | `student` (preclinical/early clinical) or `foundation` (junior doctor). |
| `answer_key` | **≥3 entries.** Each: `answer` (canonical), `aliases` (synonyms/abbreviations/spellings), `weight` (integer 1–100). |
| `weight` | Rarity = carrots awarded. Common textbook answers **5–25**, less common **30–55**, rare **60–90**. Higher = rarer. |
| `judge_rubric` | Recommended. Tells the AI judge what to accept/reject (incl. near-misses to reject). |
| `status` | Always paste as **`draft`**. Humans approve to `live` via `/review`. |

### Tips for good questions

- Aim for **6–12** valid answers so there's room for rare, high-carrot answers.
- Add generous **aliases** (abbreviations, UK/US spellings, eponyms) — the matcher
  normalizes case/punctuation and expands common abbreviations, and fuzzy spelling
  is tolerated, but aliases make matching reliable.
- Keep answers **short noun phrases** (1–5 words), not sentences.
- Avoid clinically opposite confusables as the *only* distinction (the matcher
  already refuses hypo-/hyper- fuzzy matches, but write a clear rubric).
- One concept per answer; don't list two answers in one entry.

## Bulk paste from an LLM

If you generate questions with an LLM, ask it to output a JSON array matching the
format above (you can paste `schemas/question.schema.json` as the spec), then run
`npm run questions:check`. Remember: **AI-generated questions are drafts** and must
pass human review before going live. The offline `prototype/ingest.py` CLI does
generation + an automated critic pass for PDF/doc sources.
