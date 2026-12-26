begin;
create table public.match_days(id bigint generated always as identity primary key,date date unique not null,title text check(length(title)<=100));
create table public.matches(
 match_number int generated always as identity primary key, source_key text unique not null,
 status text not null default 'committed' check(status in ('committed','voided','needs_names','failed')),
 lines jsonb, card jsonb not null check(jsonb_array_length(card->'innings')=2),
 match_day_id bigint references public.match_days on delete set null, played_on date, day_order int,
 updated_at timestamptz not null default now());
create table public.day_audit(id bigint generated always as identity primary key, actor uuid default auth.uid(),at timestamptz default now(),number int,old_date date,new_date date,detail jsonb);
create table public.card_config(singleton boolean primary key default true check(singleton),allow_audience_download boolean not null default true, formats text[] not null default '{PDF,Excel,PNG,Print}' check(formats <@ array['PDF','Excel','PNG','Print']),changed timestamptz default now());
insert into public.card_config default values;
create table public.card_limits(ip text primary key, since timestamptz, hits int);
do $$ declare t text; begin foreach t in array array['matches','match_days','day_audit','card_config','card_limits'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
end loop; end $$;
-- Send a revision signal only, never a row or an admin payload.
create function public.card_signal() returns trigger language plpgsql set search_path=public as $$
begin
 if to_regnamespace('realtime') is not null and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
 perform realtime.send('{}'::jsonb,'changed','scorecards',false);
 end if;
 return null;
end $$;
create trigger card_signal after update on public.card_config for each statement execute function public.card_signal();
create function public.card_change() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_op='UPDATE' and (new.match_number<>old.match_number or new.source_key<>old.source_key) then raise exception 'Permanent match';end if;
 new.played_on:=(select date from match_days where id=new.match_day_id);
 if new.played_on is null then new.day_order:=null;end if;
 if new.played_on is distinct from old.played_on or new.day_order is distinct from old.day_order then
 insert into day_audit(number,old_date,new_date,detail) values(new.match_number,old.played_on,new.played_on,jsonb_build_array(old.day_order,new.day_order));end if;
 new.updated_at:=clock_timestamp();
 update card_config set changed=new.updated_at;
 return new;
end $$;
create trigger card_changed before insert or update on public.matches for each row execute function public.card_change();
create function public.day_change() returns trigger language plpgsql set search_path=public as $$
begin
 insert into day_audit(old_date,new_date,detail) values(old.date,new.date,jsonb_build_array(old.title,new.title));
 if tg_op='UPDATE' and old.date<>new.date then update matches set match_day_id=new.id where match_day_id=new.id;end if;
 update card_config set changed=clock_timestamp();return null;
end $$;
create trigger day_changed after insert or update or delete on public.match_days for each row execute function public.day_change();
-- Only display fields may cross the audience boundary, including nested players.
create function public.card_display(c jsonb) returns jsonb language sql immutable set search_path='' as $$
select jsonb_build_object('result',c->>'result','innings',(select jsonb_agg(jsonb_build_object(
 'team',i.team,'runs',i.runs,'wickets',i.wickets,'overs',i.overs,
 'extras',(select to_jsonb(e) from jsonb_to_record(i.extras) e(total int,byes int,lb int,wd int,nb int,p int)),
 'batting',coalesce((select jsonb_agg(to_jsonb(b)) from jsonb_to_recordset(i.batting) b(id text,name text,how text,runs int,balls int,fours int,sixes int,sr numeric,"bowlerId" text,"fielderId" text,"bowlerName" text,"fielderName" text)),'[]'),
 'bowling',coalesce((select jsonb_agg(to_jsonb(b)) from jsonb_to_recordset(i.bowling) b(id text,name text,overs text,maidens int,runs int,wickets int,er numeric)),'[]'),
 'falls',coalesce((select jsonb_agg(to_jsonb(f)) from jsonb_to_recordset(i.falls) f(id text,name text,score text,"over" text)),'[]')
 )) from jsonb_to_recordset(c->'innings') i(team text,runs int,wickets int,overs text,extras jsonb,batting jsonb,bowling jsonb,falls jsonb)))
$$;
create function public.scorecards(n int default null,stamp text default null,brief boolean default false) returns jsonb language sql stable security definer set search_path=public as $$
select jsonb_build_object('updated',changed,'formats',case when allow_audience_download or auth.jwt()->'app_metadata'->>'ratings_admin'='true' then formats else '{}'::text[] end,
 'cards',case when stamp is distinct from (to_jsonb(changed)#>>'{}') then
 (select coalesce(jsonb_agg(jsonb_build_object('matchNumber',m.match_number,'playedOn',m.played_on,'title',d.title,'dayOrder',m.day_order)||
 case when not brief then card_display(m.card) when m.lines is null then '{}'::jsonb else jsonb_build_object(
 'players',(select jsonb_agg(jsonb_build_object('id',p->>'id','name',p->>'name','line',p#>'{log,0}')) from jsonb_array_elements(m.lines) p),
 'totals',(select jsonb_agg(jsonb_build_object('team',i->>'team','runs',i->'runs','wickets',i->'wickets','overs',i->>'overs','extras',i#>'{extras,total}','side',pos-1)) from jsonb_array_elements(m.card->'innings') with ordinality x(i,pos))) end order by m.match_number),'[]') from matches m left join match_days d on d.id=m.match_day_id where m.status='committed' and (n is null or m.match_number=n)) end)
 from card_config where n is null or exists(select 1 from matches where match_number=n and status='committed')
$$;
create function public.download_card(n int,fmt text) returns jsonb language plpgsql security definer set search_path=public as $$
declare addr text:=coalesce(split_part(current_setting('request.headers',true)::jsonb->>'x-forwarded-for',',',1),'local'); amount int;
begin
 if n is null or fmt is null or not exists(select from matches where match_number=n and status='committed') then return null;end if;
 if coalesce(auth.jwt()->'app_metadata'->>'ratings_admin','false')<>'true' then
 if not exists(select from card_config where allow_audience_download and fmt=any(formats)) then raise insufficient_privilege;end if;
 insert into card_limits values(md5(addr),now(),1) on conflict(ip) do update set hits=case when card_limits.since<now()-interval '1 minute' then 1 else card_limits.hits+1 end,since=case when card_limits.since<now()-interval '1 minute' then now() else card_limits.since end returning hits into amount;
 if amount>20 then raise exception 'Download limit reached. Try again in a minute.';end if;
 end if;
 if fmt not in ('PDF','Excel','PNG','Print') then return null;end if;
 return scorecards(n)->'cards'->0;
end $$;
create function public.manage_days(op text default 'list',p jsonb default '{}') returns jsonb language plpgsql security definer set search_path=public as $$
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
 elsif op='settings' then update card_config set allow_audience_download=(p->>'allow')::boolean,formats=array(select jsonb_array_elements_text(p->'formats')),changed=clock_timestamp();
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
revoke all on function public.card_display(jsonb), public.card_signal(),public.card_change(),public.day_change() from public,anon,authenticated;
revoke all on function public.manage_days(text,jsonb) from public,anon;
grant execute on function public.manage_days(text,jsonb) to authenticated;
revoke all on function public.scorecards(int,text,boolean),public.download_card(int,text) from public;
grant execute on function public.scorecards(int,text,boolean),public.download_card(int,text) to anon,authenticated;
commit;
