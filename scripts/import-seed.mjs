#!/usr/bin/env node
/**
 * Import every data/questions/*.json file into Supabase as DRAFTS.
 * Usage: NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run import-seed
 * Nothing goes live until a human approves it at /review.
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.");
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "../data/questions");
const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort();
const bank = files.flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));

const sb = createClient(url, key, { auth: { persistSession: false } });

const rows = bank.map((q) => ({
  id: q.id,
  prompt_text: q.prompt_text,
  topic: q.topic,
  subtopic: q.subtopic ?? null,
  source: q.source,
  source_ref: q.source_ref ?? null,
  difficulty: q.difficulty,
  answer_key: q.answer_key,
  judge_rubric: q.judge_rubric ?? null,
  status: "draft", // always draft on import
  evidence: q.evidence ?? null,
  critic_notes: q.critic_notes ?? null,
  last_used_date: null,
}));

const { error } = await sb.from("questions").upsert(rows, { onConflict: "id" });
if (error) {
  console.error("Import failed:", error.message);
  process.exit(1);
}
console.log(`Imported ${rows.length} draft questions from ${files.length} topic file(s). Review at /review before going live.`);
