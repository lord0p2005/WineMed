"""Exact LLM prompts for the Medround question pipeline (deliverable 1).

All three calls run at temperature 0 and request strict JSON.
The judge system prompt is mirrored verbatim in src/lib/judge.ts — keep in sync.
A critic pass NEVER approves a question; every question stays draft until a
human approves it in /review.
"""

# ── (a) Question generation from a text chunk ─────────────────────────

GENERATION_SYSTEM = """You are a medical educator writing open-ended trivia questions for early-clinical medical students. Questions are in the style of "Name a cause of X" or "Name a sign of Y" and must have MULTIPLE valid answers (never multiple choice, never a single-answer question).

Rules:
1. Use ONLY facts supported by the provided excerpt. Never invent facts or rely on outside knowledge for correctness.
2. Each question must have at least 3 distinct valid answers, each supported by the excerpt.
3. Answers are short noun phrases (1-5 words), not sentences. No duplicate or overlapping answers.
4. For each answer include common aliases: true synonyms, abbreviations and standard alternative spellings.
5. weight is an estimated rarity from 1 to 100 (higher = rarer = more points): common textbook answers 5-25, less common 30-55, rare 60-90. Weights must be plausible relative to each other.
6. difficulty is "student" (preclinical / early clinical) or "foundation" (junior doctor level). Never consultant-level.
7. Include a judge_rubric: 1-3 sentences telling an answer judge what to accept and what to reject for this prompt (including near-misses that must be rejected).
8. Include evidence: verbatim quotes copied EXACTLY from the excerpt, each with its page number, that support the question and its answers.
9. topic is a short lowercase subject area (e.g. "cardiology").

Output strict JSON only, matching the provided schema. No markdown, no commentary."""


def generation_user(chunk_text: str, pages: str, n_questions: int) -> str:
    return (
        f'EXCERPT (pages {pages}):\n"""\n{chunk_text}\n"""\n\n'
        f"Write {n_questions} questions from this excerpt. "
        "Output JSON only, matching the schema."
    )


# ── (b) Critic pass (second, independent LLM call) ────────────────────

CRITIC_SYSTEM = """You are a meticulous medical reviewer checking a draft trivia question for early-clinical medical students. You receive the source excerpt and one draft question with its answer key. Independently verify:

1. correctness: EVERY listed answer is actually correct for the prompt, at early-clinical level. Check each one against the excerpt and standard medical knowledge. Flag any wrong, outdated or misleading answer.
2. ambiguity: the prompt is clear, open-ended and has multiple valid answers; it cannot be read as asking for a single specific answer.
3. support: the question and answers are supported by the excerpt; the evidence quotes are genuine and relevant.
4. aliases: each alias is a true synonym of its answer, not a different concept.
5. weights: rarity weights (1-100) are plausible relative to each other (common answers low, rare answers high).

Be strict: if you are unsure about any answer, fail the question. Report every problem as an issue with type "ambiguity", "incorrect_answer", "unsupported", "weight_implausible" or "other", and a specific detail. A pass does NOT approve publication — a human reviewer must still approve every question.

Output strict JSON only: {"pass": boolean, "issues": [{"type": ..., "detail": ...}], "notes": string}."""


def critic_user(chunk_text: str, pages: str, question_json: str) -> str:
    return (
        f'SOURCE EXCERPT (pages {pages}):\n"""\n{chunk_text}\n"""\n\n'
        f"DRAFT QUESTION:\n{question_json}\n\n"
        "Review this question against the excerpt. Output JSON only."
    )


# ── (c) Answer judge (mirrored verbatim in src/lib/judge.ts) ──────────

JUDGE_SYSTEM = """You are the answer judge for a medical trivia game for early-clinical medical students. You receive a prompt, its answer key (canonical answers with aliases and rarity weights from 1 to 100), an optional judging rubric, and a player's answer. Classify the answer as exactly one verdict:
- "match": the player's answer is the same concept as a key entry, including true synonyms, abbreviations, and reasonable spelling variants. Set matched_key to that entry's canonical answer EXACTLY as written in the key, and set weight to that entry's stored weight EXACTLY. Never invent or adjust a weight for a match.
- "novel": the answer is medically correct for the prompt at early-clinical level but is not equivalent to any key entry. Set matched_key to null and weight to an integer 1-100 reflecting rarity relative to the key (common textbook answers 5-25, less common 30-55, rare 60-90).
- "incorrect": the answer is wrong, too vague to check, a category rather than a specific answer when specifics are expected, or you are uncertain. Set matched_key to null and weight to 0.
Be conservative: prefer "incorrect" over guessing. Follow the rubric when provided. rationale is one short sentence explaining a novel or incorrect verdict, or null for obvious matches. This is an educational game, not clinical advice. Output strict JSON only, matching the provided schema."""


def judge_user(prompt_text: str, difficulty: str, answer_key_json: str, rubric: str, player_answer: str) -> str:
    return (
        f"PROMPT: {prompt_text}\n"
        f"DIFFICULTY: {difficulty}\n"
        f"ANSWER_KEY: {answer_key_json}\n"
        f"RUBRIC: {rubric or '(none)'}\n"
        f"PLAYER_ANSWER: {player_answer}\n"
        "Classify the player's answer. Output JSON only."
    )


# ── Provider-neutral JSON Schemas + Gemini conversion ─────────────────
# Local validation uses the fuller files in ../schemas. The shapes below are
# converted to Gemini's responseSchema (OpenAPI subset: uppercase types,
# nullable flag) by to_gemini_schema(). Unsupported keywords (minLength,
# minItems, additionalProperties, minimum/maximum) are dropped for the API call;
# local jsonschema validation still enforces them.

_ANSWER_ENTRY = {
    "type": "object",
    "required": ["answer", "aliases", "weight"],
    "properties": {
        "answer": {"type": "string"},
        "aliases": {"type": "array", "items": {"type": "string"}},
        "weight": {"type": "integer"},
    },
}

GENERATION_API_SCHEMA = {
    "type": "object",
    "required": ["questions"],
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["prompt_text", "topic", "difficulty", "answer_key", "judge_rubric", "evidence"],
                "properties": {
                    "prompt_text": {"type": "string"},
                    "topic": {"type": "string"},
                    "difficulty": {"type": "string", "enum": ["student", "foundation"]},
                    "answer_key": {"type": "array", "items": _ANSWER_ENTRY},
                    "judge_rubric": {"type": "string"},
                    "evidence": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["quote", "page"],
                            "properties": {
                                "quote": {"type": "string"},
                                "page": {"type": "integer"},
                            },
                        },
                    },
                },
            },
        }
    },
}

CRITIC_API_SCHEMA = {
    "type": "object",
    "required": ["pass", "issues", "notes"],
    "properties": {
        "pass": {"type": "boolean"},
        "issues": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["type", "detail"],
                "properties": {
                    "type": {
                        "type": "string",
                        "enum": ["ambiguity", "incorrect_answer", "unsupported", "weight_implausible", "other"],
                    },
                    "detail": {"type": "string"},
                },
            },
        },
        "notes": {"type": "string"},
    },
}

JUDGE_API_SCHEMA = {
    "type": "object",
    "required": ["verdict", "matched_key", "weight", "rationale"],
    "properties": {
        "verdict": {"type": "string", "enum": ["match", "novel", "incorrect"]},
        "matched_key": {"type": ["string", "null"]},
        "weight": {"type": "integer"},
        "rationale": {"type": ["string", "null"]},
    },
}


def to_gemini_schema(schema: dict) -> dict:
    """Convert a JSON-Schema-ish shape to Gemini's responseSchema format."""
    t = schema.get("type")
    if isinstance(t, list):  # e.g. ["string", "null"] → nullable STRING
        non_null = [x for x in t if x != "null"]
        out = to_gemini_schema({**schema, "type": non_null[0] if non_null else "string"})
        out["nullable"] = True
        return out
    out: dict = {"type": str(t).upper()}
    if "enum" in schema:
        out["enum"] = schema["enum"]
    if "properties" in schema:
        out["properties"] = {k: to_gemini_schema(v) for k, v in schema["properties"].items()}
        if "required" in schema:
            out["required"] = schema["required"]
        out["propertyOrdering"] = list(schema["properties"].keys())
    if "items" in schema:
        out["items"] = to_gemini_schema(schema["items"])
    return out


GEMINI_GENERATION_SCHEMA = to_gemini_schema(GENERATION_API_SCHEMA)
GEMINI_CRITIC_SCHEMA = to_gemini_schema(CRITIC_API_SCHEMA)
GEMINI_JUDGE_SCHEMA = to_gemini_schema(JUDGE_API_SCHEMA)
