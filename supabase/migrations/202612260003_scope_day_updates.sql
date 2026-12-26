-- PostgREST runs with safeupdate. Limit revision and format changes to the singleton.
begin;
create or replace function public.card_change() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_op='UPDATE' and (new.match_number<>old.match_number or new.source_key<>old.source_key) then raise exception 'Permanent match';end if;
 new.played_on:=(select date from match_days where id=new.match_day_id);
 if new.played_on is null then new.day_order:=null;end if;
 if new.played_on is distinct from old.played_on or new.day_order is distinct from old.day_order then
 insert into day_audit(number,old_date,new_date,detail) values(new.match_number,old.played_on,new.played_on,jsonb_build_array(old.day_order,new.day_order));end if;
 new.updated_at:=clock_timestamp();
 update card_config set changed=new.updated_at where singleton = true;
 return new;
end $$;

create or replace function public.day_change() returns trigger language plpgsql set search_path=public as $$
begin
 insert into day_audit(old_date,new_date,detail) values(old.date,new.date,jsonb_build_array(old.title,new.title));
 if tg_op='UPDATE' and old.date<>new.date then update matches set match_day_id=new.id where match_day_id=new.id;end if;
 update card_config set changed=clock_timestamp() where singleton = true;return null;
end $$;

create or replace function public.manage_days(op text default 'list',p jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public as $$
declare target bigint; src bigint; item jsonb; dt date:=nullif(p->>'date','')::date; ids int[]:=array(select jsonb_array_elements_text(p->'numbers')::int); existing int;
begin
 if auth.jwt()->'app_metadata'->>'ratings_admin' is distinct from 'true' then raise insufficient_privilege;end if;
 if op<>'list' then
 perform pg_advisory_xact_lock(621308);
 if p?'stamp' and (p->>'stamp')::timestamptz is distinct from (select changed from card_config) then raise exception 'Matches changed. Refresh first.';end if;
 end if;
 select id into src from match_days where date=(p->>'from')::date;
 if op in ('assign','day') then
 if dt is null then raise exception 'Choose a date';end if;
 select id into target from match_days where date=dt;
 if op='day' and p?'from' and src is null then raise exception 'Day no longer exists';end if;
 if target is null and src is not null and op='day' then
 update match_days set date=dt,title=p->>'title' where id=src;
 else
 if target is null then insert into match_days(date,title) values(dt,p->>'title') returning id into target;end if;
 if op='assign' then update matches set match_day_id=target,day_order=null where match_number=any(ids) and status='committed' and match_day_id is distinct from target;
 elsif src is not null and src<>target then
 if (p->>'merge') is distinct from 'true' then raise exception 'Confirm merge';end if;
 update matches set match_day_id=target,day_order=null where match_day_id=src;
 delete from match_days where id=src;
 else update match_days set title=p->>'title' where id=target;end if;
 end if;
 elsif op='remove' then update matches set match_day_id=null where match_number=any(ids) and status='committed';
 elsif op='delete' then delete from match_days where id=src;
 elsif op='order' then
 update matches set day_order=array_position(ids,match_number) where match_number=any(ids) and played_on=dt;
 elsif op='settings' then update card_config set allow_audience_download=(p->>'allow')::boolean,formats=array(select jsonb_array_elements_text(p->'formats')),changed=clock_timestamp() where singleton = true;
 elsif op='import' then
 for item in select * from jsonb_array_elements(p->'rows') loop
 dt:=nullif(item->>'date','')::date;target:=null;
 if dt is not null then insert into match_days(date,title) values(dt,item->>'title') on conflict(date) do update set title=excluded.title returning id into target;end if;
 update matches set match_day_id=target,day_order=null where match_number=(item->>'match_number')::int and status='committed' and (card#>>'{innings,0,team}')||' v '||(card#>>'{innings,1,team}')=item->>'teams';
 if not found then raise exception 'Match number or teams do not match';end if;
 end loop;
 elsif op='sync' then
 for item in select * from jsonb_array_elements(p->'rows') loop
 select match_number into existing from matches where source_key=item->>'hash';
 if existing is null then
 if item->>'status'='committed' then
 dt:=(item->>'date')::date;
 if dt is null then raise exception 'Match date required';end if;
 insert into match_days(date) values(dt) on conflict(date) do nothing;
 insert into matches(source_key,match_day_id,card,lines) values(item->>'hash',(select id from match_days where date=dt),card_display(item->'card'),case when item#>'{card,lines}' is not null then stats_projection(item#>'{card,lines}') end);
 end if;
 else
 update matches set status=item->>'status',lines=case when item#>'{card,lines}' is not null then stats_projection(item#>'{card,lines}') else lines end,card=case when item->>'card' is null then card else card_display(item->'card') end where match_number=existing and (item#>'{card,lines}' is not null or status<>item->>'status' or (item->'card' is not null and card is distinct from card_display(item->'card')));
 end if;
 end loop;
 elsif op<>'list' then raise exception 'Unknown action';end if;
 return scorecards()||jsonb_build_object('days',(select coalesce(jsonb_agg(jsonb_build_object('date',date,'title',title,'count',(select count(*) from matches where match_day_id=d.id)) order by date desc),'[]') from match_days d),
 'registry',(select coalesce(jsonb_object_agg(source_key,jsonb_build_object('matchNumber',match_number,'playedOn',played_on,'dayOrder',day_order,'status',status)),'{}') from matches),
 'allow',(select allow_audience_download from card_config),'audit',(select jsonb_agg(a) from (select * from day_audit order by id desc limit 200) a));
end $$;
commit;
