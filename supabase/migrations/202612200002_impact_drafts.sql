-- Phase 3 impact drafts. Existing ratings and settings snapshots are immutable.
begin;
insert into public.settings(key,value)
select key,value from jsonb_each('{
  "ball_tolerance": 1,
  "min_bat": 12,
  "min_bowl": 12,
  "min_field": 5,
  "cap_bat": 120,
  "cap_bowl": 72,
  "cap_field": 15,
  "k_bat": 40,
  "k_bowl": 24,
  "k_field": 8,
  "k_impact": 5,
  "min_impact": 4,
  "cap_impact": 15,
  "floor": 2,
  "neutral": 3,
  "full_bat": 12,
  "full_bowl": 12,
  "full_field": 3,
  "blend_power": 2,
  "blend_weight": 0.9,
  "field_weight": 0.1,
  "impact_weight": 0.7,
  "skill_weight": 0.3,
  "quality_slope": 0.5,
  "quality_center": 3,
  "q_min": 0.5,
  "q_max": 2,
  "wicket_value": 6,
  "catch_value": 4,
  "runout_value": 5,
  "stumping_value": 4,
  "dismissal_cost": 4,
  "win_factor": 1.15,
  "hero_bonus": 5,
  "tie_margin": 0.05,
  "median_low": 2.8,
  "median_high": 3.2,
  "elite_share": 0.05,
  "elite_rating": 4.5,
  "correlation_limit": 0.5,
  "coverage_gap": 0.3,
  "bucket_width": 0.5,
  "six_factor": 1.5,
  "strike": 0.35,
  "power": 0.25,
  "output": 0.25,
  "safety": 0.15,
  "economy": 0.6,
  "wickets": 0.4,
  "catching": 0.6,
  "runouts_stumpings": 0.4,
  "anchors": [
    [
      0,
      1
    ],
    [
      10,
      2
    ],
    [
      25,
      2.5
    ],
    [
      50,
      3
    ],
    [
      75,
      3.6
    ],
    [
      90,
      4.1
    ],
    [
      97,
      4.6
    ],
    [
      100,
      5
    ]
  ]
}'::jsonb)
on conflict(key) do nothing;
-- Replace the old fielding default only, keeping custom values.
update public.settings set value='8'::jsonb where key='k_field' and value='4'::jsonb;
alter table public.rating_runs
 add column engine_version text not null default 'legacy',
 add column pool_constants jsonb,
 add column health_summary jsonb;
alter table public.player_ratings
 add column skill_bb numeric,
 add column skill_score numeric,
 add column bat_weight numeric,
 add column bowl_weight numeric,
 add column impact numeric,
 add column average_impact numeric,
 add column impact_totals jsonb,
 add column coverage text,
 add column hero_awards integer,
 add column rating_rank integer,
 add column unrated_skills jsonb;
-- Derived values only. No PDF, page text, or source statistics.
create table public.rating_match_impacts (
 rating_run_id uuid not null,
 player_id text not null,
 match_key text not null,
 opponent text not null,
 bat_impact numeric not null, bowl_impact numeric not null, field_impact numeric not null,
 result_factor numeric not null, hero_bonus numeric not null, is_hero boolean not null,
 opposition_by_innings jsonb,
 opp_bowl_quality numeric not null, opp_bat_quality numeric not null, total_impact numeric not null,
 primary key(rating_run_id,player_id,match_key),
 foreign key(rating_run_id,player_id) references public.player_ratings
);
create table public.rating_wicket_log (
 rating_run_id uuid not null, player_id text not null, match_key text not null,
 innings integer not null, position integer not null,
 event_type text not null, dismissal_type text not null,
 batter_id text not null, batting_rating numeric not null,
 multiplier numeric not null, impact_earned numeric not null,
 primary key(rating_run_id,match_key,innings,position,event_type),
 foreign key(rating_run_id,player_id,match_key) references public.rating_match_impacts,
 foreign key(rating_run_id,batter_id) references public.player_ratings
);
alter table public.rating_match_impacts enable row level security;
alter table public.rating_wicket_log enable row level security;
revoke all on public.rating_match_impacts, public.rating_wicket_log from public,anon,authenticated;
grant select on public.rating_match_impacts, public.rating_wicket_log to authenticated;
create policy rating_impact_admin on public.rating_match_impacts for select to authenticated
 using ((auth.jwt()->'app_metadata'->>'ratings_admin')='true');
create policy rating_wicket_admin on public.rating_wicket_log for select to authenticated
 using ((auth.jwt()->'app_metadata'->>'ratings_admin')='true');
commit;