-- Medround — Supabase (Postgres) schema
-- Run in the Supabase SQL editor, then set NEXT_PUBLIC_SUPABASE_URL and
-- SUPABASE_SERVICE_ROLE_KEY (server-only) in the app environment.
-- The app server uses the service role; RLS is enabled and no public
-- policies are granted except profile self-access.

create extension if not exists pgcrypto;

-- ── Questions + answer keys ─────────────────────────────────────────
create table if not exists public.questions (
  id             text primary key,
  prompt_text    text not null check (char_length(prompt_text) between 10 and 300),
  topic          text not null,
  subtopic       text,
  source         text not null check (source in ('pdf_doc_id','llm','web','manual')),
  source_ref     text,
  difficulty     text not null check (difficulty in ('student','foundation')),
  answer_key     jsonb not null check (jsonb_array_length(answer_key) >= 3),
  judge_rubric   text,
  status         text not null default 'draft' check (status in ('draft','reviewed','live','rejected')),
  evidence       text,
  critic_notes   jsonb,
  last_used_date date,
  created_at     timestamptz not null default now(),
  reviewed_at    timestamptz,
  reviewed_by    text
);
create index if not exists questions_status_idx on public.questions (status);
create index if not exists questions_topic_idx on public.questions (topic);

-- ── Daily sets (persisted; never change mid-day) ────────────────────
create table if not exists public.daily_sets (
  date         date primary key,
  question_ids text[] not null check (array_length(question_ids, 1) = 7),
  created_at   timestamptz not null default now()
);

-- ── Judge cache: unique (question_id, normalized_answer) ────────────
create table if not exists public.judge_cache (
  question_id       text not null references public.questions(id) on delete cascade,
  normalized_answer text not null,
  verdict           text not null check (verdict in ('match','novel','incorrect')),
  matched_key       text,
  weight            integer not null check (weight between 0 and 100),
  rationale         text,
  created_at        timestamptz not null default now(),
  primary key (question_id, normalized_answer)
);

-- ── Anonymous solve registry (prevents double awarding) ─────────────
create table if not exists public.game_solves (
  session_id  text not null,
  game_date   date not null,
  question_id text not null references public.questions(id) on delete cascade,
  weight      integer not null default 0,
  created_at  timestamptz not null default now(),
  primary key (session_id, game_date, question_id)
);

-- ── Profiles (optional sign-in sync; future paid 'unlimited' plan) ──
create table if not exists public.profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  email               text,
  streak              integer not null default 0,
  carrots_total       integer not null default 0,
  best_rank           text,
  rank_progress       jsonb not null default '{}'::jsonb,
  last_completed_date date,
  plan                text not null default 'free',  -- future: 'unlimited'
  updated_at          timestamptz not null default now()
);

-- ── Future live-rarity mode: player-consensus observations ──────────
-- Recorded now, consumed later. MVP scoring stays static-key based.
create table if not exists public.answer_observations (
  question_id       text not null references public.questions(id) on delete cascade,
  normalized_answer text not null,
  observed_count    bigint not null default 0,
  first_seen_at     timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  primary key (question_id, normalized_answer)
);

create or replace function public.record_answer_observation(p_question_id text, p_normalized text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.answer_observations (question_id, normalized_answer, observed_count)
  values (p_question_id, p_normalized, 1)
  on conflict (question_id, normalized_answer)
  do update set observed_count = answer_observations.observed_count + 1,
                last_seen_at = now();
$$;

-- ── Row-level security ──────────────────────────────────────────────
alter table public.questions          enable row level security;
alter table public.daily_sets         enable row level security;
alter table public.judge_cache        enable row level security;
alter table public.game_solves        enable row level security;
alter table public.profiles           enable row level security;
alter table public.answer_observations enable row level security;

-- Profiles: owners may read/update their own row (future sign-in sync).
drop policy if exists "profiles self select" on public.profiles;
create policy "profiles self select" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles
  for update using (auth.uid() = id);

-- All other tables are server-only (service role bypasses RLS).
-- No anon/authenticated policies are granted by default.
