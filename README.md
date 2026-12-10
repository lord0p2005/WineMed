# 🥕 Medround

A free, browser-based **daily medical trivia game** for med students — a Zebra-style
loop with our own question pipeline. Seven open-ended prompts a day, shared by
everyone, deterministic per UTC date. Any valid answer scores; **rarer answers earn
more carrots**. Climb the medical ladder:

> 🩹 Bandage (30) → 💉 Injection (80) → 🩺 Stethoscope (160) → 🔪 Scalpel (250) → 🧑‍⚕️ Surgeon (340)

**⚕️ For education and entertainment. Not clinical advice.**

---

## Quickstart (zero setup)

```bash
npm install
npm run dev        # http://localhost:3000
```

Runs in **demo mode** with **100 hand-curated questions across 6 topics**
(cardiology, pharmacology, respiratory, gastroenterology, neurology, endocrinology),
the full daily loop, fuzzy spelling, carrots, ranks, streaks and share scores.
No account, no database, no API key required.

```bash
npm test                 # 52 unit tests
npm run typecheck
npm run build
npm run questions:check  # validate the question database
```

## ➕ Add your own questions (the repo IS the database)

The question database is **`data/questions/`** — one JSON file per topic. The app
auto-loads every `*.json` file there. **Paste questions straight into these files,
even via the GitHub web editor**, and they enter rotation on the next build.

1. Open/create `data/questions/<topic>.json` (copy `_template.json`).
2. Paste question objects (format + rules in **[`docs/ADDING_QUESTIONS.md`](docs/ADDING_QUESTIONS.md)**).
3. `npm run questions:check` — validates syntax, ids, ≥3 answers, weights 1–100.
4. Commit & push. CI re-checks on every push/PR touching `data/questions/`.

No code changes needed to add a topic. See the full guide for the field rules,
weight guidance and tips. AI-generated questions must be pasted as `draft` and
pass human review before going live.

## Demo mode vs live mode

| | Demo (default) | Live (Supabase configured) |
|---|---|---|
| Questions | 100 **drafts** across 6 topics from `data/questions/` | Only `status='live'` (human-reviewed) questions |
| Daily set | Pure date-seeded selection (restart-proof), topic + difficulty mix | Persisted in `daily_sets`, recently-used avoided |
| Judge cache | In-memory | `judge_cache` table, unique `(question_id, normalized_answer)` |
| Double-award guard | In-memory session registry | `game_solves` table |
| Review UI | Read-only notice | Full approve/edit/reject queue at `/review` (needs a Node host) |
| Banner | "Private demo · drafts pending human review" | None |

> ⚠️ The seed questions are **unreviewed drafts**. Demo mode is for private
> fun/testing. Do not publish as a medical-education product until questions
> have passed human review.

## Environment

Copy `.env.example` → `.env.local`. Everything is optional; **no key ever reaches
the client** — all LLM calls go through server routes.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Enables the server-side answer judge (Gemini, temperature 0, cached). `GOOGLE_API_KEY` also accepted. |
| `GEMINI_JUDGE_MODEL` | Judge model, default `gemini-2.5-flash` (also `gemini-2.0-flash`, `gemini-2.5-pro`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** service role key |
| `REVIEW_TOKEN` | Bearer token for `/review` and `/api/review` |

These apply only to the **server** build (Vercel). The GitHub Pages build ignores
them — it has no server code.

### Supabase setup (live mode)

1. Create a free Supabase project; run `supabase/schema.sql` in the SQL editor.
2. Set the env vars, then `npm run import-seed` (imports every topic file as drafts).
3. Open `/review`, enter `REVIEW_TOKEN`, approve/edit/reject drafts.
   Approving sets `status='live'`; only live questions enter daily rotation.

### Answer judge (Gemini)

Without `GEMINI_API_KEY`, scoring uses the answer key + aliases + fuzzy spelling
(build step 2) and off-key answers return an honest "judge offline" message.
With a key, off-key answers go to a **Gemini** judge (`generateContent`,
temperature 0, structured JSON via `responseSchema`) with cross-field validation
(a match always copies the **stored** weight) and a deterministic cache keyed by
`(question_id, normalized_answer)` — incorrect verdicts are cached too. Judge
failures are never silently scored wrong; the player may retry. A per-session
rate limit guards cost.

## PDF ingest CLI (offline, separate from the live app)

```bash
cd prototype
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export GEMINI_API_KEY=...

python ingest.py lecture.pdf --max-chunks 2 --per-chunk 2 -o drafts.json
python ingest.py lecture.pdf --dry-run     # extract/chunk only, no API cost
```

Per chunk: extract text (pymupdf / python-docx) → Gemini generation (temp 0,
structured JSON) → independent critic pass → verbatim evidence-quote verification
→ draft JSON validated against `schemas/question.schema.json`. **Everything stays
`draft`.** Scanned PDFs need OCR first. Only process material you have permission
to process, and exclude identifiable patient data.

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
| Add-your-own question database | `data/questions/`, `docs/ADDING_QUESTIONS.md`, `scripts/check-questions.mjs` |
| Rank ladder config (single file) | `src/lib/constants.ts` |
| DB schema | `supabase/schema.sql` |
| Minimal review UI | needs a Node host (`src/app/review` is not in the Pages build) |

## Build order status

1. ✅ Data model + **100 questions across 6 topics** with answer keys/weights (`data/questions/`, `supabase/schema.sql`)
2. ✅ Daily 7-prompt loop + key-only scoring with fuzzy spelling
3. ✅ Carrots + rank ladder UI (cumulative thresholds, claim highest reached)
4. ✅ Gemini judge with deterministic cache (needs `GEMINI_API_KEY`, server build only)
5. ✅ Minimal review UI + offline ingest CLI (needs Supabase + a Node host)
6. ✅ Streaks, share score, no-account play (localStorage)
7. ⏳ Live-rarity consensus — data model ready (`answer_observations`), not built
8. ⏳ Internet-sourced questions + moderation — not built

## Open decisions (defaults chosen)

- **No-account storage → localStorage.** Zero friction, zero cost, works offline.
  Trade-off: progress is per-browser and scores aren't trustworthy for competitive
  leaderboards. Optional Supabase auth sync is the upgrade path (`profiles` table
  is ready); the server-side solve registry already prevents double awarding.
- **LLM provider → Google Gemini.** Structured JSON via `responseSchema`,
  temperature 0, cheap/fast flash models, called server-side with `fetch` (no SDK
  dependency). Model is env-configurable; measure quality before upgrading.
- **Question storage → the repo itself.** `data/questions/*.json` is the database
  in demo mode: paste-friendly, version-controlled, CI-validated, zero infra.
  Supabase is the production store with the human review gate.
- **Review UI scope → one queue.** Drafts first (flagged items surfaced via critic
  notes), inline edit of prompt/difficulty/key/weights/rubric, approve → live or
  reject. Every question needs a human; a critic pass is not approval. ~5–15 min/day.
- **Ranks → cumulative thresholds.** Carrots are never spent down; you claim the
  highest rank whose threshold your lifetime bank has reached, once per completed
  round. Swap the ladder in `src/lib/constants.ts`.

## Architecture

```
data/questions/   the question database — one JSON file per topic (paste here!)
src/
  app/            Next.js App Router (game page; no server routes in the Pages build)
  components/     Game, QuestionCard, RankLadder, Summary, Disclaimer
  lib/
    constants.ts  rank ladder + game config (single source of truth)
    questions.ts  loads the auto-generated bank manifest
    question-bank.generated.ts  AUTO-GENERATED import manifest (do not edit)
    normalize.ts  answer normalization + abbreviation expansion
    fuzzy.ts      bounded Levenshtein + hypo-/hyper- confusable guard
    scoring.ts    key/alias/fuzzy matching, reveal, negation guard
    daily.ts      deterministic date-seeded selection (pure, tested)
    static-game.ts  browser-side daily set + answer checking (GitHub Pages)
    daily-service.ts  set persistence + orchestration (server build)
    judge.ts      Gemini judge, temperature 0, responseSchema, cross-field validation
    store.ts      MemoryStore (demo) / SupabaseStore (live)
    player.ts     localStorage state, streaks, rank claims, share text
    session.ts    anonymous cookie + rate limit
schemas/          formal JSON Schemas (question, generation, critic, judge)
prototype/        offline Python ingest CLI + exact prompts (Gemini)
supabase/         schema.sql
scripts/          build-question-bank.mjs, check-questions.mjs, import-seed.mjs
tests/            vitest unit tests
docs/             PROMPTS.md, PSEUDOCODE.md, ADDING_QUESTIONS.md
.github/workflows/  ci.yml (tests + typecheck), pages.yml (deploy), questions.yml
```

In the server build, answer keys never leave the server before a question is
resolved. In the static build the keys ship in the bundle (see below).

## Hosting on GitHub Pages (current setup)

The site is a **static export**. GitHub Pages serves files only, so the API
routes are gone and the game runs fully in the browser: the question bank, the
daily set and answer checking are all bundled. That has two consequences:

- **Answer keys are in the public JavaScript.** Fine for friends, not for a
  ranked contest with prizes.
- **No AI judge.** Scoring is key + alias + fuzzy spelling only. Off-key answers
  get an honest "not in the answer key" message and can be retried.
- **Progress is per browser** (localStorage). No accounts, no database.

Enable it once: **Settings → Pages → Source: GitHub Actions**. Every push to
`main` then runs the checks, builds `out/`, and deploys. The URL is
`https://<user>.github.io/<repo>/`. The workflow sets
`NEXT_PUBLIC_BASE_PATH=/<repo>` because a project page lives under the repo
name. If you rename the repo, nothing changes — the path is read from the repo
name at build time.

Run it locally at the root path:

```bash
npm run dev        # no base path
npm run build      # static export into out/
```

## Deploy with a server (Vercel — optional, for hidden keys + AI judge)

Use this only if you later want server-side scoring. GitHub Pages cannot run
the API routes.

1. Push this repo to GitHub and import it in Vercel (framework: Next.js).
2. Remove `output: "export"` from `next.config.ts` and restore the `src/app/api`
   routes and the `src/app/review` page (they are in git history before this change).
3. Add the env vars above in Project Settings → Environment Variables.

## Medical accuracy guardrails

- Every AI-generated question passes an automated critic and lands in `draft`.
- Only human-reviewed (`live`) questions enter production rotation.
- Judge: temperature 0, structured JSON, cross-field validation, deterministic cache.
- Fuzzy matching refuses clinically opposite pairs (hypo-/hyper-).
- Negated answers ("not hypertension") never match the key.
- CI validates every pasted question (ids, ≥3 answers, weights, draft status).
- Visible disclaimer on every page.

## Roadmap

- More topics (paste into `data/questions/` — renal, hematology, infectious disease, …)
- Live-rarity consensus mode (consume `answer_observations` when volume exists)
- Internet-sourced draft questions + moderation queue
- Optional sign-in to sync streak/rank across devices and play with friends
- Paid "unlimited mode" (`profiles.plan` column is ready; not built)
