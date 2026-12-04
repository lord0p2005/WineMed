#!/usr/bin/env python3
"""Medround ingest CLI (deliverable 2): one PDF/doc → draft questions JSON.

Pipeline per chunk: extract text → LLM generation (temp 0, strict JSON) →
independent critic pass (temp 0) → evidence-quote verification → draft JSON.
EVERY output question is status="draft"; a critic pass is not approval.

Usage:
    export GEMINI_API_KEY=...
    python ingest.py lecture.pdf --max-chunks 2 --per-chunk 2 -o drafts.json
    python ingest.py lecture.pdf --dry-run        # extract/chunk only, no API calls

Only process material you have permission to process. Exclude identifiable
patient data. Scanned PDFs need OCR first (this tool extracts text layers only).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

import jsonschema

from prompts import (
    CRITIC_SYSTEM,
    GEMINI_CRITIC_SCHEMA,
    GEMINI_GENERATION_SCHEMA,
    GENERATION_SYSTEM,
    critic_user,
    generation_user,
)

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "schemas"


def load_schema(name: str) -> dict:
    return json.loads((SCHEMA_DIR / name).read_text(encoding="utf-8"))


# ── Extraction ────────────────────────────────────────────────────────

def extract_pages(path: Path) -> list[tuple[int, str]]:
    """Return (1-based page number, text) pairs."""
    if path.suffix.lower() == ".pdf":
        try:
            import pymupdf as fitz  # pymupdf ≥ 1.24
        except ImportError:
            import fitz  # older pymupdf

        pages: list[tuple[int, str]] = []
        with fitz.open(path) as doc:
            for i, page in enumerate(doc, start=1):
                pages.append((i, page.get_text("text")))
        return pages
    if path.suffix.lower() == ".docx":
        import docx  # python-docx

        document = docx.Document(str(path))
        text = "\n".join(p.text for p in document.paragraphs)
        return [(1, text)]
    raise SystemExit(f"Unsupported file type: {path.suffix} (use .pdf or .docx)")


def chunk_pages(pages: list[tuple[int, str]], max_chars: int) -> list[dict]:
    """Group page text into chunks of ≤max_chars, tracking source pages."""
    chunks: list[dict] = []
    buf: list[str] = []
    buf_pages: list[int] = []
    size = 0
    for page_no, text in pages:
        text = text.strip()
        if not text:
            continue
        if size + len(text) > max_chars and buf:
            chunks.append({"text": "\n".join(buf), "pages": sorted(set(buf_pages))})
            buf, buf_pages, size = [], [], 0
        buf.append(text)
        buf_pages.append(page_no)
        size += len(text)
    if buf:
        chunks.append({"text": "\n".join(buf), "pages": sorted(set(buf_pages))})
    return chunks


def pages_label(pages: list[int]) -> str:
    return str(pages[0]) if len(pages) == 1 else f"{pages[0]}-{pages[-1]}"


def squash_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


# ── LLM calls ─────────────────────────────────────────────────────────

def call_json(model: str, system: str, user: str, gemini_schema: dict, api_key: str) -> dict:
    """One Gemini generateContent call: temperature 0, structured JSON output."""
    url = f"{GEMINI_BASE}/{model}:generateContent"
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "temperature": 0,
            "responseMimeType": "application/json",
            "responseSchema": gemini_schema,
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"Gemini HTTP {e.code}: {detail}") from e
    candidates = data.get("candidates") or [{}]
    parts = candidates[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts)
    if not text:
        raise RuntimeError("Gemini returned empty content")
    return json.loads(text)


def verify_evidence(question: dict, chunk_text: str) -> list[str]:
    """Each evidence quote must appear verbatim (whitespace-normalized) in the chunk."""
    problems = []
    haystack = squash_ws(chunk_text)
    for ev in question.get("evidence", []):
        if squash_ws(ev.get("quote", "")) not in haystack:
            problems.append(f"Evidence quote not found in excerpt: {ev.get('quote', '')[:80]!r}")
    return problems


def make_draft_id(source: Path, chunk_idx: int, q_idx: int, prompt: str) -> str:
    digest = hashlib.sha1(f"{source.name}:{chunk_idx}:{q_idx}:{prompt}".encode()).hexdigest()[:8]
    slug = re.sub(r"[^a-z0-9]+", "-", source.stem.lower()).strip("-")[:24] or "doc"
    return f"{slug}-{digest}"


# ── Main ────────────────────────────────────────────────────────────

def main() -> int:
    ap = argparse.ArgumentParser(description="PDF/doc → draft trivia questions (generation + critic).")
    ap.add_argument("file", type=Path, help="Input .pdf or .docx")
    ap.add_argument("-o", "--output", type=Path, default=Path("drafts.json"))
    ap.add_argument("--max-chunks", type=int, default=2, help="Cost guard: process at most N chunks (default 2)")
    ap.add_argument("--per-chunk", type=int, default=2, help="Questions requested per chunk (default 2)")
    ap.add_argument("--max-chars", type=int, default=3500, help="Chunk size in characters (default 3500)")
    ap.add_argument("--model", default="gemini-2.5-flash", help="Generation model (Gemini)")
    ap.add_argument("--critic-model", default=None, help="Critic model (defaults to --model)")
    ap.add_argument("--dry-run", action="store_true", help="Extract and chunk only; no API calls")
    args = ap.parse_args()

    if not args.file.exists():
        print(f"error: file not found: {args.file}", file=sys.stderr)
        return 1

    pages = extract_pages(args.file)
    total_chars = sum(len(t) for _, t in pages)
    if total_chars < 200:
        print(
            "error: almost no text extracted. If this is a scanned PDF, run OCR first "
            "(e.g. ocrmypdf) and retry.",
            file=sys.stderr,
        )
        return 1

    chunks = chunk_pages(pages, args.max_chars)[: args.max_chunks]
    print(f"{args.file.name}: {len(pages)} pages, {total_chars} chars → {len(chunks)} chunk(s) selected")
    for i, c in enumerate(chunks):
        print(f"  chunk {i}: pages {pages_label(c['pages'])}, {len(c['text'])} chars")

    if args.dry_run:
        print("dry run: no API calls made.")
        return 0

    import os

    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("error: GEMINI_API_KEY is not set (or use --dry-run).", file=sys.stderr)
        return 1
    critic_model = args.critic_model or args.model
    gen_schema = load_schema("generation-response.schema.json")
    critic_schema = load_schema("critic-response.schema.json")
    question_schema = load_schema("question.schema.json")

    drafts: list[dict] = []
    n_calls = 0
    for ci, chunk in enumerate(chunks):
        label = pages_label(chunk["pages"])
        print(f"chunk {ci} (pages {label}): generating {args.per_chunk} questions…")
        gen = call_json(
            args.model, GENERATION_SYSTEM,
            generation_user(chunk["text"], label, args.per_chunk), GEMINI_GENERATION_SCHEMA, api_key,
        )
        n_calls += 1
        jsonschema.validate(gen, gen_schema)

        for qi, q in enumerate(gen["questions"][: args.per_chunk]):
            print(f"  question {qi}: critic pass…")
            critic = call_json(
                critic_model, CRITIC_SYSTEM,
                critic_user(chunk["text"], label, json.dumps(q, ensure_ascii=False)), GEMINI_CRITIC_SCHEMA, api_key,
            )
            n_calls += 1
            jsonschema.validate(critic, critic_schema)

            evidence_problems = verify_evidence(q, chunk["text"])
            if evidence_problems:
                critic["pass"] = False
                critic["issues"].extend({"type": "unsupported", "detail": p} for p in evidence_problems)

            draft = {
                "id": make_draft_id(args.file, ci, qi, q["prompt_text"]),
                "prompt_text": q["prompt_text"],
                "topic": q["topic"].lower(),
                "source": "pdf_doc_id",
                "source_ref": f"{args.file.name}#p{label}",
                "difficulty": q["difficulty"],
                "answer_key": q["answer_key"],
                "judge_rubric": q["judge_rubric"],
                "status": "draft",  # ALWAYS draft — human review is mandatory
                "evidence": " | ".join(f"p{e['page']}: {e['quote']}" for e in q["evidence"]),
                "critic_notes": critic,
                "last_used_date": None,
            }
            jsonschema.validate(draft, question_schema)
            drafts.append(draft)
            flag = "pass" if critic["pass"] else "FLAGGED"
            print(f"    → {draft['id']} [{flag}] {q['prompt_text'][:70]}")

    out = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "model": args.model,
        "critic_model": critic_model,
        "source_file": args.file.name,
        "note": "All questions are drafts. Human approval via /review is required before going live.",
        "drafts": drafts,
    }
    args.output.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    flagged = sum(1 for d in drafts if not d["critic_notes"]["pass"])
    print(f"\nWrote {len(drafts)} drafts ({flagged} flagged) to {args.output} using {n_calls} LLM calls.")
    print("Next: import into Supabase and review at /review. Nothing goes live without human approval.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
