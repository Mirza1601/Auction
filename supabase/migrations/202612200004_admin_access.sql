-- Supabase Auth owns the admin claim. Profiles and browser state cannot grant it.
begin;
revoke all on public.admin_profiles from public, anon, authenticated;
grant select on public.admin_profiles to authenticated;
drop policy if exists admin_profiles_read_all on public.admin_profiles;
drop policy if exists admin_profiles_write_all on public.admin_profiles;
drop policy if exists admin_profiles_update_own on public.admin_profiles;
create policy verified_admin_profile on public.admin_profiles for select to authenticated
  using (id = (select auth.uid()) and (select auth.jwt()->'app_metadata'->>'ratings_admin') = 'true');

-- Keep audience reads. Authenticated auctioneers can still operate unpinned auctions.
-- Pinned writes continue through commit_rated_auction under the previous migration.
drop policy if exists auction_state_admin_write on public.auction_state;
do $$
declare t text;
begin
  foreach t in array array['auction_state','master_players','auctions','auction_participants'] loop
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on public.%I to authenticated',t);
    if t = 'auction_state' then
      grant select on public.auction_state to anon;
    else
      execute format('drop policy if exists %I on public.%I', t || '_read', t);
    end if;
    execute format('create policy verified_auction_admin on public.%I for all to authenticated
      using ((select auth.jwt()->''app_metadata''->>''ratings_admin'') = ''true'')
      with check ((select auth.jwt()->''app_metadata''->>''ratings_admin'') = ''true'')',t);
  end loop;
end $$;
commit;