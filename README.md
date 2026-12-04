# 🥕 Medround

A free, browser-based **daily medical trivia game** for med students — a Zebra-style
loop with our own question pipeline. Seven open-ended prompts a day, shared by
everyone, deterministic per UTC date. Any valid answer scores; **rarer answers earn
more carrots**. Spend carrots to climb the medical ladder:

> 🩹 Bandage (30) → 💉 Injection (80) → 🩺 Stethoscope (160) → 🔪 Scalpel (250) → 🧑‍⚕️ Surgeon (340)

**⚕️ For education and entertainment. Not clinical advice.**

---

## Quickstart (zero setup)

```bash
npm install
npm run dev        # http://localhost:3000
```

That's it — the app runs in **demo mode** with 50 hand-curated cardiology questions,
the full daily loop, fuzzy spelling, carrots, ranks, streaks and share scores.
No account, no database, no API key required.

```bash
npm test           # 47 unit tests (scoring, daily selection, judge rules, streaks, seed)
npm run typecheck
npm run build
```

## Demo mode vs live mode

| | Demo (default) | Live (Supabase configured) |
|---|---|---|
| Questions | 50 cardiology **drafts** from `data/questions.cardiology.json` | Only `status='live'` (human-reviewed) questions |
| Daily set | Pure date-seeded selection (restart-proof) | Persisted in `daily_sets`, recently-used avoided |
| Judge cache | In-memory | `judge_cache` table, unique `(question_id, normalized_answer)` |
| Double-award guard | In-memory session registry | `game_solves` table |
| Review UI | Read-only notice | Full approve/edit/reject queue at `/review` |
| Banner | "Private demo · drafts pending human review" | None |

> ⚠️ The seed questions are **unreviewed drafts**. Demo mode is for private
> fun/testing. Do not publish it as a medical-education product until questions
> have passed human review.

## Environment

Copy `.env.example` → `.env.local`. Everything is optional; **no key ever reaches
the client** — all LLM calls go through server routes.

| Variable | Purpose |
|---|---|
| `OPENAI_API_KEY` | Enables the server-side answer judge (temperature 0, cached) |
| `OPENAI_JUDGE_MODEL` | Judge model, default `gpt-4o-mini` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** service role key |
| `REVIEW_TOKEN` | Bearer token for `/review` and `/api/review` |

### Supabase setup (live mode)

1. Create a free Supabase project; run `supabase/schema.sql` in the SQL editor.
2. Set the env vars, then `npm run import-seed` (imports the 50 drafts).
3. Open `/review`, enter `REVIEW_TOKEN`, approve/edit/reject drafts.
   Approving sets `status='live'`; only live questions enter daily rotation.

### Answer judge

Without `OPENAI_API_KEY`, scoring uses the answer key + aliases + fuzzy spelling
(build step 2) and off-key answers return an honest "judge offline" message.
With a key, off-key answers go to a temperature-0 judge with strict JSON output,
cross-field validation (a match always copies the **stored** weight), and a
deterministic cache keyed by `(question_id, normalized_answer)` — incorrect
verdicts are cached too. Judge failures are never silently scored wrong; the
player may retry. A per-session rate limit guards cost.

## PDF ingest CLI (offline, separate from the live app)

```bash
cd prototype
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export OPENAI_API_KEY=sk-...

python ingest.py lecture.pdf --max-chunks 2 --per-chunk 2 -o drafts.json
python ingest.py lecture.pdf --dry-run     # extract/chunk only, no API cost
```

Per chunk: extract text (pymupdf / python-docx) → generation (temp 0, strict JSON)
→ independent critic pass → verbatim evidence-quote verification → draft JSON
validated against `schemas/question.schema.json`. **Everything stays `draft`.**
Scanned PDFs need OCR first. Only process material you have permission to process,
and exclude identifiable patient data.

Import the drafts into Supabase (extend `scripts/import-seed.mjs` or insert the
`drafts` array into `questions`), then review at `/review`.

## Deliverables map

| Brief item | Where |
|---|---|
| 1. Exact LLM prompts (generation / critic / judge) | `prototype/prompts.py`, `docs/PROMPTS.md` |
| 2. PDF → draft questions CLI | `prototype/ingest.py` |
| 3. Formal JSON schemas | `schemas/*.json` |
| 4. Daily-selection + scoring pseudocode | `docs/PSEUDOCODE.md` |
| 5. Next.js MVP (build steps 1–4) | `src/` |
| Rank ladder config (single file) | `src/lib/constants.ts` |
| DB schema | `supabase/schema.sql` |
| Minimal review UI | `src/app/review/page.tsx` |

## Build order status

1. ✅ Data model + 50 cardiology seeds with answer keys/weights (`data/`, `supabase/schema.sql`)
2. ✅ Daily 7-prompt loop + key-only scoring with fuzzy spelling
3. ✅ Carrots + rank ladder UI (cumulative thresholds, claim highest reached)
4. ✅ LLM judge with deterministic cache (needs `OPENAI_API_KEY`)
5. ✅ Minimal review UI + offline ingest CLI (needs Supabase for the queue)
6. ✅ Streaks, share score, no-account play (localStorage)
7. ⏳ Live-rarity consensus — data model ready (`answer_observations`), not built
8. ⏳ Internet-sourced questions + moderation — not built

## Open decisions (defaults chosen)

- **No-account storage → localStorage.** Zero friction, zero cost, works offline.
  Trade-off: progress is per-browser and scores aren't trustworthy for competitive
  leaderboards. Optional Supabase auth sync is the upgrade path (`profiles` table
  is ready); the server-side solve registry already prevents double awarding.
- **LLM provider → OpenAI structured outputs.** Reliable strict-JSON mode, cheap
  small models (`gpt-4o-mini` default), one SDK for judge + ingest. Models are
  env-configurable; measure quality before upgrading.
- **Review UI scope → one queue.** Drafts first (flagged items surfaced via critic
  notes), inline edit of prompt/difficulty/key/weights/rubric, approve → live or
  reject. Every question needs a human; a critic pass is not approval. ~5–15 min/day.
- **Ranks → cumulative thresholds.** Carrots are never spent down; you claim the
  highest rank whose threshold your lifetime bank has reached, once per completed
  round. Swap the ladder in `src/lib/constants.ts`.

## Architecture

```
src/
  app/            Next.js App Router (game page, /review, /api/daily, /api/answer, /api/review)
  components/     Game, QuestionCard, RankLadder, Summary, Disclaimer
  lib/
    constants.ts  rank ladder + game config (single source of truth)
    normalize.ts  answer normalization + abbreviation expansion
    fuzzy.ts      bounded Levenshtein + hypo-/hyper- confusable guard
    scoring.ts    key/alias/fuzzy matching, reveal
    daily.ts      deterministic date-seeded selection (pure, tested)
    daily-service.ts  set persistence + orchestration
    judge.ts      temperature-0 judge, strict schema, cross-field validation
    store.ts      MemoryStore (demo) / SupabaseStore (live)
    player.ts     localStorage state, streaks, rank claims, share text
    session.ts    anonymous cookie + rate limit
data/             50 hand-curated cardiology drafts
schemas/          formal JSON Schemas (question, generation, critic, judge)
prototype/        offline Python ingest CLI + exact prompts
supabase/         schema.sql
scripts/          import-seed.mjs
tests/            vitest unit tests
docs/             PROMPTS.md, PSEUDOCODE.md
```

**Answer keys never leave the server before a question is resolved.** The daily
route sends prompts only; reveal happens after a correct answer or skip.

## Deploy (Vercel)

1. Push this repo to GitHub and import it in Vercel (framework: Next.js).
2. Add the env vars above in Project Settings → Environment Variables.
3. Deploy. For production integrity use live mode (Supabase) — serverless
   instances don't share in-memory state.

## Medical accuracy guardrails

- Every AI-generated question passes an automated critic and lands in `draft`.
- Only human-reviewed (`live`) questions enter production rotation.
- Judge: temperature 0, strict JSON, cross-field validation, deterministic cache.
- Fuzzy matching refuses clinically opposite pairs (hypo-/hyper-).
- Visible disclaimer on every page.

## Roadmap

- Live-rarity consensus mode (consume `answer_observations` when volume exists)
- Internet-sourced draft questions + moderation queue
- Optional sign-in to sync streak/rank across devices and play with friends
- Paid "unlimited mode" (`profiles.plan` column is ready; not built)
