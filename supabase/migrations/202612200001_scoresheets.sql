-- Apply once after supabase-setup.sql. No existing auction rows are rewritten.
begin;
alter table public.master_players
  add column scouting_prior_bat numeric check (scouting_prior_bat between 0 and 5),
  add column scouting_prior_bowl numeric check (scouting_prior_bowl between 0 and 5),
  add column scouting_prior_field numeric check (scouting_prior_field between 0 and 5),
  add column rating_override numeric check (rating_override between 0 and 5),
  add column base_price_override_lakh integer check (base_price_override_lakh >= 0 and base_price_override_lakh % 50 = 0),
  add column is_active boolean not null default true,
  add column from_scoresheet boolean not null default false;

create table public.player_aliases (
  alias_text text not null, player_id text references public.master_players not null,
  ambiguous boolean not null default false, created_at timestamptz default now(),
  primary key(alias_text,player_id)
);
create table public.ratings_audit (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  actor uuid default auth.uid(), action text not null, details jsonb not null
);
-- Scorecards stay in local CSV files. No raw match data in Supabase.
create table public.rating_runs (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  status text not null check(status in ('draft','published','archived')), published_at timestamptz,
  settings_snapshot jsonb not null, matches_included jsonb not null
);
create unique index one_published on public.rating_runs(status) where status='published';
create table public.player_ratings (
  rating_run_id uuid references public.rating_runs, player_id text references public.master_players,
  primary key(rating_run_id,player_id), batting numeric check(batting between 0 and 100),
  bowling numeric check(bowling between 0 and 100), fielding numeric check(fielding between 0 and 100),
  overall numeric check(overall between 0 and 100), sub_attributes jsonb not null,
  sample_counts jsonb not null, is_provisional boolean not null, is_manual boolean not null,
  prev_overall numeric, base_price_lakh integer check(base_price_lakh >= 0)
);
create table public.settings (key text primary key, value jsonb not null);
insert into public.settings select * from jsonb_each('{
  "ball_tolerance":1, "short_sample":2, "min_bat":12, "min_bowl":12, "min_field":5,
  "cap_bat":120, "cap_bowl":72, "cap_field":15, "k_bat":40, "k_bowl":24, "k_field":4,
  "prior":3, "six_factor":1.5, "strike":0.35, "power":0.25, "output":0.25, "safety":0.15,
  "economy":0.6, "wickets":0.4, "catching":0.6, "runouts_stumpings":0.4,
  "best":0.55, "other":0.30, "field":0.15,
  "anchors":[[0,1],[10,2],[25,2.5],[50,3],[75,3.6],[90,4.1],[97,4.6],[100,5]],
  "min_lakh":50, "max_lakh":500, "step_lakh":50, "rating_lo":2, "rating_hi":4.8,
  "silver":2.5, "gold":3.5, "special":4.5
}'::jsonb);
alter table public.auctions
  add column purse_lakh integer not null default 10000,
  add column squad_size integer check(squad_size>0),
  add column published_rating_run_id uuid references public.rating_runs,
  add column captains_locked boolean not null default false;
create table public.team_captains (
  auction_id text references public.auctions, team_id text check(team_id in ('A','B')),
  player_id text not null references public.master_players, price_lakh integer not null check(price_lakh>=0),
  primary key(auction_id,team_id), unique(auction_id,player_id)
);
create table public.purse_ledger (
  id uuid primary key default gen_random_uuid(), auction_id text not null references public.auctions,
  team_id text not null check(team_id in ('A','B')), player_id text references public.master_players,
  entry_type text not null, amount_lakh integer not null, reverses uuid unique references public.purse_ledger,
  created_at timestamptz default now()
);

-- No access based on browser flags or client-editable admin_profiles.
do $$
declare t text;
begin
  foreach t in array array['player_aliases','ratings_audit','rating_runs','player_ratings','settings','team_captains','purse_ledger'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy ratings_admin_read on public.%I for select to authenticated using
      ((auth.jwt()->''app_metadata''->>''ratings_admin'') = ''true'')',t);
  end loop;
end $$;
grant update(value) on public.settings to authenticated;
create policy ratings_admin_settings on public.settings for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'ratings_admin')='true');

commit;