# Daily selection & scoring pseudocode (deliverable 4)

Implemented in `src/lib/daily.ts`, `src/lib/daily-service.ts`, `src/lib/scoring.ts`,
`src/app/api/answer/route.ts`. Game-day boundary is **UTC**.

## Daily selection

```text
get_daily_set(date):
    if persisted set exists: return it            # never change mid-day

    candidates = eligible questions
        live mode:  status = 'live' (human-reviewed only)
        demo mode:  seed bank, status != 'rejected' (labeled private demo)

    if len(candidates) < 7:
        fail visibly; do NOT publish a partial set

    # Deterministic order seeded by the date — same set for everyone.
    order candidates by (is_recently_used, hash32(date + ":" + question_id), id)
        live mode:  recently-used (last 14 days) sort after fresh ones;
                    if < 7 fresh, least-recently-used fill the remainder
        demo mode:  pure hash order (no mutable inputs → restart-proof)

    pick 7 following the difficulty pattern
        [student, foundation, student, student, foundation, student, foundation]
        falling back to the other bucket when one runs out,
        preferring the least-represented topic (topic mix scales with content)

    atomically persist the ordered ids (insert-if-absent; on conflict re-read)
    live mode: update last_used_date for the chosen ids
    return persisted set
```

Properties: deterministic per date, persisted, never partial, difficulty-mixed,
topic-mixed once more topics exist, recently-used avoided when alternatives exist.

## Scoring

```text
submit(question, answer):
    require question ∈ today's set
    rate-limit the anonymous session (judge cost guard)

    if question already resolved for this session today:
        return already-resolved (0 carrots)        # no double awarding

    normalized = normalize(answer)
        lowercase, trim, unify punctuation, strip possessives/articles,
        expand curated abbreviations (mi → myocardial infarction, …)

    match = key_match(normalized, question.answer_key)
        1. exact canonical / alias (whitespace-insensitive)
        2. fuzzy spelling: bounded Levenshtein, length-scaled budget
           (≤4 chars: exact only; ≤8: 1 edit; longer: 2 edits)
           NEVER fuzzy-match clinically opposite hypo-/hyper- pairs
        3. containment: short filler around a specific canonical answer
    if match:
        award the STORED weight; resolve question; reveal top answers
        record observation (future live-rarity mode)
        return

    if cached verdict exists for (question_id, normalized):
        use it                                   # deterministic + cheap
    else if judge enabled:
        verdict = LLM judge(prompt, answer_key, rubric, answer)   # temperature 0
        validate strict JSON + cross-field rules:
            match     → must name an existing canonical key; copy stored weight
            novel     → weight integer 1–100
            incorrect → weight 0, matched_key null
        on validation/API failure:
            return 'unavailable' — allow retry; NEVER silently score wrong
            do NOT cache failures
        cache insert-if-absent; on conflict use the EXISTING entry
    else:
        return 'unavailable' (demo without API key) — allow retry

    if verdict == incorrect:
        award 0; question stays open; retries allowed; clock keeps running
        (incorrect verdicts ARE cached)
    else:  # match or novel
        award verdict.weight; resolve question; reveal top answers
        record observation
```

The client mirrors this once-per-question rule in localStorage; the server
enforces it via the session solve registry (in-memory in demo, `game_solves`
table in live mode). The elapsed clock is never reset by retries.
