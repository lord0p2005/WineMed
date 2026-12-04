#!/usr/bin/env node
/**
 * Friendly validator for the GitHub question database (data/questions/*.json).
 * Run after pasting questions:  npm run questions:check
 * Also runs in CI on every push/PR that touches data/questions/.
 * Pure Node — no dependencies, so it works straight from a GitHub Actions runner.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "..", "data", "questions");

const SOURCES = ["pdf_doc_id", "llm", "web", "manual"];
const DIFFICULTIES = ["student", "foundation"];
const STATUSES = ["draft", "reviewed", "live", "rejected"];

const errors = [];
const seenIds = new Map(); // id -> file
let total = 0;
const perTopic = new Map();

const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort();
if (files.length === 0) {
  console.error("No question files in data/questions/. Copy _template.json to <topic>.json to start.");
  process.exit(1);
}

function err(file, where, msg) {
  errors.push(`${file} → ${where}: ${msg}`);
}

for (const file of files) {
  let bank;
  try {
    bank = JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch (e) {
    err(file, "(root)", `invalid JSON: ${e.message}`);
    continue;
  }
  if (!Array.isArray(bank)) {
    err(file, "(root)", "must be a JSON array of question objects");
    continue;
  }
  bank.forEach((q, i) => {
    const where = `question[${i}]${q && q.id ? ` (${q.id})` : ""}`;
    total++;
    if (typeof q !== "object" || q === null) return err(file, where, "must be an object");

    if (typeof q.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(q.id)) {
      err(file, where, "id must be a lowercase slug like 'cardio-051'");
    } else if (seenIds.has(q.id)) {
      err(file, where, `duplicate id (also in ${seenIds.get(q.id)})`);
    } else {
      seenIds.set(q.id, file);
    }

    if (typeof q.prompt_text !== "string" || q.prompt_text.trim().length < 10 || q.prompt_text.length > 300) {
      err(file, where, "prompt_text must be 10–300 characters");
    }
    if (typeof q.topic !== "string" || !q.topic.trim()) err(file, where, "topic is required");
    else perTopic.set(q.topic, (perTopic.get(q.topic) ?? 0) + 1);

    if (!SOURCES.includes(q.source)) err(file, where, `source must be one of ${SOURCES.join(", ")}`);
    if (!DIFFICULTIES.includes(q.difficulty)) err(file, where, "difficulty must be 'student' or 'foundation'");
    if (!STATUSES.includes(q.status)) err(file, where, `status must be one of ${STATUSES.join(", ")}`);
    if (q.status === "live") err(file, where, "do not paste questions as 'live' — use 'draft'; humans approve via /review");

    if (!Array.isArray(q.answer_key) || q.answer_key.length < 3) {
      err(file, where, "answer_key needs at least 3 entries (open-ended, multiple valid answers)");
    } else {
      const canonical = new Set();
      q.answer_key.forEach((e, j) => {
        const ew = `${where}.answer_key[${j}]`;
        if (typeof e !== "object" || e === null) return err(file, ew, "must be an object");
        if (typeof e.answer !== "string" || e.answer.trim().length < 2) err(file, ew, "answer must be ≥2 characters");
        else {
          const c = e.answer.trim().toLowerCase();
          if (canonical.has(c)) err(file, ew, `duplicate canonical answer '${e.answer}'`);
          canonical.add(c);
        }
        if (!Array.isArray(e.aliases) || e.aliases.some((a) => typeof a !== "string")) {
          err(file, ew, "aliases must be an array of strings");
        }
        if (!Number.isInteger(e.weight) || e.weight < 1 || e.weight > 100) {
          err(file, ew, "weight must be an integer 1–100 (higher = rarer = more carrots)");
        }
      });
    }
    if (q.judge_rubric != null && typeof q.judge_rubric !== "string") {
      err(file, where, "judge_rubric must be a string (recommended: what to accept/reject)");
    }
  });
}

console.log(`Question database: ${files.length} file(s), ${total} questions`);
for (const [topic, n] of [...perTopic.entries()].sort()) console.log(`  ${topic}: ${n}`);

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s) found:`);
  for (const e of errors) console.error(`  - ${e}`);
  console.error("\nFix these and re-run: npm run questions:check");
  process.exit(1);
}
console.log("\n✓ All questions valid. Commit & push — the app loads them automatically.");
