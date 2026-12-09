-- Derby Star FC: player match statistics
-- Run this once in the SQL Editor of your EXISTING Supabase project.
-- Each row represents one player's record in one match.

create table if not exists public.player_match_stats (
  id uuid primary key default gen_random_uuid(),
  player_application_id uuid not null
    references public.player_applications(id) on delete cascade,
  match_date date not null,
  opponent text not null,
  appearance boolean not null default false,
  goals integer not null default 0 check (goals >= 0),
  assists integer not null default 0 check (assists >= 0),
  clean_sheets integer not null default 0 check (clean_sheets >= 0),
  yellow_cards integer not null default 0 check (yellow_cards >= 0),
  red_cards integer not null default 0 check (red_cards >= 0),
  created_at timestamptz not null default now(),
  constraint player_match_stats_one_record_per_match
    unique (player_application_id, match_date, opponent)
);

create index if not exists player_match_stats_player_date_idx
  on public.player_match_stats (player_application_id, match_date desc);

alter table public.player_match_stats enable row level security;

drop policy if exists "Public can read player match statistics"
  on public.player_match_stats;

create policy "Public can read player match statistics"
  on public.player_match_stats
  for select
  to anon, authenticated
  using (true);

-- No public INSERT, UPDATE, or DELETE policy is created.
-- Add/edit match records from Supabase Table Editor as the project owner.
