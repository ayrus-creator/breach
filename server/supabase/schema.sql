-- BREACH tables for Supabase Postgres. Paste this whole file into Supabase -> SQL Editor -> Run.
-- Safe to run again (everything is "if not exists" / "or replace").
--
-- Security: the server talks to these tables with the secret (service role) key, which bypasses
-- row level security. RLS is switched ON with no policies, so the public anon key can read NOTHING:
-- runs hold the vault layout and days hold the secret seed.

create table if not exists days (
  day        integer primary key,          -- e.g. 20261128 (UTC date)
  seed       text    not null,             -- secret until revealed
  seed_hash  text    not null,
  revealed   boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists runs (
  run_id     text    primary key,
  day        integer not null,
  player     text    not null,
  mode       text    not null,
  status     text    not null,
  turn       integer not null,             -- copied out of `run` so saves can compare-and-set on it
  score      integer not null default 0,
  token_hash text    not null,             -- sha256 of the play token (never the token itself)
  run        jsonb   not null,             -- the full Run object from engine.ts
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists runs_day_score on runs (day, score desc);

-- Byte marathon sessions: one row per Byte stream. Each run inside it is a normal row in `runs`.
create table if not exists sessions (
  session_id text    primary key,
  player     text    not null,
  status     text    not null,             -- playing | intermission | session_over
  version    integer not null,             -- copied out of `session` so saves can compare-and-set on it
  token_hash text    not null,             -- sha256 of the session's play token
  session    jsonb   not null,             -- the full Session object from engine/session.ts
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists votes (
  run_id text    not null,
  floor  integer not null,
  voter  text    not null,
  door   text    not null check (door in ('left', 'middle', 'right')),
  primary key (run_id, floor, voter)       -- one vote per voter per floor; a new vote replaces the old
);

create table if not exists voter_stats (
  voter       text    primary key,
  right_count integer not null default 0,
  total       integer not null default 0
);

alter table days        enable row level security;
alter table runs        enable row level security;
alter table sessions    enable row level security;
alter table votes       enable row level security;
alter table voter_stats enable row level security;

-- Add judged vote results in one atomic step: {"alice": true, "bob": false}
create or replace function add_voter_results(results jsonb) returns void
language sql as $$
  insert into voter_stats (voter, right_count, total)
  select key, case when value::boolean then 1 else 0 end, 1 from jsonb_each(results)
  on conflict (voter) do update
    set right_count = voter_stats.right_count + excluded.right_count,
        total       = voter_stats.total + 1;
$$;
revoke execute on function add_voter_results(jsonb) from public, anon, authenticated;
