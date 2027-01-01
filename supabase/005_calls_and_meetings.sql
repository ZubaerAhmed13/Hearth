-- The list of calls, and planned meetings with invited people, roles, answers and reminders.

create index messages_call_room on app.messages((file->>'room')) where kind = 'call';

create table app.meetings (
  room text primary key check (room ~ '^[A-Za-z0-9_-]{16,40}$'), title text not null check (char_length(title) between 1 and 80),
  host uuid not null references app.members(id) on delete cascade, note text not null default '' check (char_length(note) <= 500),
  starts_at timestamptz, mins int not null default 60 check (mins between 5 and 720), tz text not null default 'UTC',
  rep text not null default '' check (rep in ('','day','weekday','week','month')), until date,
  reminded timestamptz, created_at timestamptz not null default now(), cancelled timestamptz);
create index on app.meetings(host);
create table app.meeting_people (
  room text not null references app.meetings(room) on delete cascade, user_id uuid not null references app.members(id) on delete cascade,
  role text not null default 'participant' check (role in ('cohost','presenter','participant')),
  answer text not null default '' check (answer in ('','yes','no','maybe')),
  told text not null default 'invite' check (told in ('','invite','changed','cancelled','now')), told_at timestamptz not null default now(),
  primary key (room, user_id));
create index on app.meeting_people(user_id);
alter table app.meetings enable row level security; alter table app.meeting_people enable row level security;

-- The next time a meeting takes place, or the one that is going on. The clock time stays the same when summer time starts.
create function app.next_at(m app.meetings, t timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select case when m.starts_at is null then null when m.rep = '' then m.starts_at else (
    select min(x.w at time zone m.tz) from (
      select (m.starts_at at time zone m.tz) + n * (case m.rep when 'week' then interval '7 days' when 'month' then interval '1 month' else interval '1 day' end) w from generate_series(0,370) n) x
    where (m.rep <> 'weekday' or extract(isodow from x.w) < 6) and x.w::date <= coalesce(m.until,((m.starts_at at time zone m.tz) + interval '1 year')::date)
      and (x.w at time zone m.tz) + m.mins * interval '1 minute' > t) end $$;

create function app.meet_json(m app.meetings, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('room',m.room,'title',m.title,'note',m.note,'host',m.host,'from',(select name from app.members where id = m.host),'start',app.ms(m.starts_at),'next',app.ms(app.next_at(m,now())),
    'mins',m.mins,'tz',m.tz,'rep',m.rep,'until',m.until,'made',app.ms(m.created_at),'answer',(select answer from app.meeting_people where room = m.room and user_id = u),
    'people',coalesce((select jsonb_agg(jsonb_build_object('u',p.user_id,'name',x.name,'role',p.role,'answer',p.answer) order by x.name) from app.meeting_people p join app.members x on x.id = p.user_id
      where p.room = m.room and app.sees(u,p.user_id)),'[]'::jsonb)) $$;
create function app.meet_tell(m app.meetings, us uuid[], k text) returns void language sql set search_path = '' as $$
  select app.tell(us,'meet',jsonb_build_object('kind',k,'room',m.room,'title',m.title,'from',(select name from app.members where id = m.host),'next',app.ms(app.next_at(m,now())))) $$;

create function app.my_meeting(p_room text, u uuid) returns app.meetings language plpgsql set search_path = '' as $$
declare m app.meetings; begin
  select * into m from app.meetings where room = p_room and cancelled is null for update;
  if not found then raise exception 'gone'; end if;
  if m.host <> u then raise exception 'not_owner'; end if;
  return m;
end $$;

-- Sets the invited people. The rule for groups holds here too: people who are kept apart can't be invited together.
create function app.meet_people(m app.meetings, ps jsonb, k text, only_add boolean) returns void language plpgsql set search_path = '' as $$
declare r record; gone uuid[]; begin
  if jsonb_typeof(ps) <> 'array' or jsonb_array_length(ps) > 60 then raise exception 'bad_card'; end if;
  if not only_add then
    delete from app.meeting_people p where p.room = m.room and not exists (select 1 from jsonb_array_elements(ps) x where x->>'u' = p.user_id::text);
  end if;
  for r in select distinct on (b.id) b.id, coalesce(x->>'role','participant') role from jsonb_array_elements(ps) x join app.members b on b.id::text = x->>'u' where not b.disabled and b.id <> m.host and app.sees(m.host,b.id) loop
    insert into app.meeting_people(room,user_id,role,told) values (m.room,r.id,r.role,case when k = 'now' then 'now' else 'invite' end)
      on conflict (room,user_id) do update set role = case when only_add then app.meeting_people.role else excluded.role end, told = case when k = '' then app.meeting_people.told else k end, told_at = now(),
        answer = case when k = 'changed' then '' else app.meeting_people.answer end;
  end loop;
  if exists (select 1 from app.meeting_people a join app.meeting_people b on b.room = a.room and b.user_id > a.user_id where a.room = m.room and not app.sees(a.user_id,b.user_id)) then raise exception 'other_circle'; end if;
end $$;

-- Makes a meeting, or changes one. The website's server calls this for the person, after it made the room.
create function public.meet_save(p_room text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.meetings; old app.meetings; s timestamptz := to_timestamp((p->>'start')::float8 / 1000); z text := coalesce(nullif(p->>'tz',''),'UTC'); k text := ''; gone uuid[]; begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = z) then z := 'UTC'; end if;
  select * into old from app.meetings where room = p_room;
  if found then old := app.my_meeting(p_room,u);
  else
    delete from app.meetings x where (x.starts_at is null and x.created_at < now() - interval '8 days') or x.cancelled < now() - interval '2 days' or (x.starts_at is not null and x.starts_at < now() - interval '2 days' and (x.rep = '' or app.next_at(x,now() - interval '2 days') is null));
    if (select count(*) from app.meetings where host = u and cancelled is null) >= 40 then raise exception 'too_many'; end if;
  end if;
  if s is not null and (old.starts_at is distinct from s) and (s < now() - interval '1 hour' or s > now() + interval '2 years') then raise exception 'bad_time'; end if;
  insert into app.meetings(room,title,host,note,starts_at,mins,tz,rep,until) values (p_room,left(trim(p->>'title'),80),u,left(coalesce(p->>'note',''),500),s,coalesce((p->>'mins')::int,60),z,case when s is null then '' else coalesce(p->>'rep','') end,nullif(p->>'until','')::date)
    on conflict (room) do update set title = excluded.title, note = excluded.note, starts_at = excluded.starts_at, mins = excluded.mins, tz = excluded.tz, rep = excluded.rep, until = excluded.until returning * into m;
  if old.room is not null and (old.starts_at is distinct from m.starts_at or old.mins <> m.mins or old.rep <> m.rep or old.until is distinct from m.until) then k := 'changed'; update app.meetings set reminded = null where room = p_room; end if;
  select coalesce(array_agg(user_id),'{}') into gone from app.meeting_people where room = p_room;
  perform app.meet_people(m,coalesce(p->'people','[]'::jsonb),k,false);
  select coalesce(array_agg(x),'{}') into gone from unnest(gone) x where not exists (select 1 from app.meeting_people where room = p_room and user_id = x);
  perform app.meet_tell(m,gone,'gone');
  perform app.meet_tell(m,coalesce((select array_agg(user_id) from app.meeting_people where room = p_room and not (user_id = any(gone)) and told <> ''),'{}'),case when k = 'changed' then 'changed' else 'invite' end);
  perform app.meet_tell(m,coalesce((select array_agg(user_id) from app.meeting_people where room = p_room and told = ''),'{}') || u,'');
  return app.meet_json(m,u);
end $$;

-- Asks people to come in right now.
create function public.meet_call(p_room text, p_users uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.meetings; us uuid[]; begin
  select * into m from app.meetings where room = p_room and cancelled is null for update;
  if not found then raise exception 'gone'; end if;
  if m.host <> u and not exists (select 1 from app.meeting_people where room = p_room and user_id = u and role = 'cohost') then raise exception 'not_owner'; end if;
  if exists (select 1 from unnest(p_users) x where not app.sees(u,x)) then raise exception 'no_such_person'; end if;
  -- Nobody is called twice within 20 seconds.
  select coalesce(array_agg(x),'{}') into us from unnest(p_users) x where x <> m.host and not exists (select 1 from app.meeting_people where room = p_room and user_id = x and told in ('','now') and told_at > now() - interval '20 seconds');
  perform app.meet_people(m,(select coalesce(jsonb_agg(jsonb_build_object('u',x)),'[]'::jsonb) from unnest(us) x),'now',true);
  perform app.meet_tell(m,us,'now');
end $$;

create function public.meet_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.meet_json(m,app.me()) order by app.next_at(m,now()) nulls last, m.created_at desc),'[]'::jsonb) from app.meetings m
  where m.cancelled is null and (m.host = app.me() or exists (select 1 from app.meeting_people p where p.room = m.room and p.user_id = app.me() and (m.starts_at is not null or p.told_at > now() - interval '12 hours')))
    and (m.starts_at is null or app.next_at(m,now()) + (m.mins + 60) * interval '1 minute' > now()) $$;

create function public.meet_answer(p_room text, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.meetings; begin
  update app.meeting_people set answer = p_answer where room = p_room and user_id = u;
  if not found then raise exception 'gone'; end if;
  select * into m from app.meetings where room = p_room;
  perform app.meet_tell(m,(select array_agg(user_id) from app.meeting_people where room = p_room) || m.host,'');
end $$;

-- Calls a planned meeting off. Everyone who was invited hears about it.
create function public.meet_cancel(p_room text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.meetings := app.my_meeting(p_room,u); us uuid[]; begin
  select coalesce(array_agg(user_id),'{}') into us from app.meeting_people where room = p_room;
  if app.next_at(m,now()) + m.mins * interval '1 minute' > now() and m.starts_at is not null and us <> '{}' then
    perform app.meet_tell(m,us || u,'cancelled');
    update app.meeting_people set told = 'cancelled', told_at = now() where room = p_room;
    update app.meetings set cancelled = now() where room = p_room;
  else
    perform app.meet_tell(m,us || u,'gone'); delete from app.meetings where room = p_room;
  end if;
end $$;

-- Who is at the door of a room, asked by the server with that person's own sign-in.
-- `near` is false when this person may not know somebody who is invited: then they are treated like a guest.
create function public.room_pass(p_room text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',b.id,'name',b.name,'avatar',b.avatar,
    'call',exists (select 1 from app.messages c join app.chat_members x on x.chat_id = c.chat_id and x.user_id = b.id where c.kind = 'call' and c.file->>'room' = p_room and c.deleted_at is null and c.id > x.from_id),
    'role',(select role from app.meeting_people where room = p_room and user_id = b.id),
    'near',coalesce((select app.sees(b.id,m.host) and not exists (select 1 from app.meeting_people p where p.room = m.room and not app.sees(b.id,p.user_id)) from app.meetings m where m.room = p_room),false))
  from app.members b where b.id = app.me() $$;

-- What has to be said about a meeting now: invitations, changes, and a reminder ten minutes before.
-- Anyone may ask for it to be sent, because each thing is sent once and only when it is due.
create function public.svc_meet_due(p_room text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m app.meetings; a timestamptz; r jsonb; soon uuid[] := '{}'; begin
  select * into m from app.meetings where room = p_room for update;
  if not found then return null; end if;
  a := app.next_at(m,now());
  if m.cancelled is null and a is not null and now() between a - interval '11 minutes' and a + interval '5 minutes' and m.reminded is distinct from a then
    update app.meetings set reminded = a where room = p_room;
    select coalesce(array_agg(user_id),'{}') || m.host into soon from app.meeting_people where room = p_room and answer <> 'no' and told <> 'now';
    perform app.meet_tell(m,soon,'soon');
  end if;
  select jsonb_build_object('room',m.room,'title',m.title,'from',(select name from app.members where id = m.host),'at',app.ms(a),'tz',m.tz,'rep',m.rep,
    'list',coalesce((select jsonb_agg(jsonb_build_object('kind',x.kind,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth)) from (
        select user_id, told kind from app.meeting_people where room = p_room and told <> '' and not (user_id = any(soon) and told <> 'cancelled')
        union all select u, 'soon' from unnest(soon) u) x
      join app.push_subs s on s.user_id = x.user_id join app.members b on b.id = x.user_id and not b.disabled
      where s.session_id is null or exists (select 1 from auth.sessions where id = s.session_id)),'[]'::jsonb)) into r;
  update app.meeting_people set told = '' where room = p_room and told <> '';
  if m.cancelled is not null then delete from app.meetings where room = p_room; end if;
  return r;
end $$;

-- Every call in my chats, newest first.
create function public.list_calls(p_before bigint default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.msg_json(m) order by m.id desc),'[]'::jsonb) from (
    select c.* from app.messages c join app.chat_members x on x.chat_id = c.chat_id and x.user_id = app.me()
    where c.kind = 'call' and c.deleted_at is null and c.id > x.from_id and (p_before is null or c.id < p_before)
      and not exists (select 1 from app.hidden h where h.user_id = x.user_id and h.message_id = c.id)
    order by c.id desc limit 40) m $$;

-- The app learns from the number that all of this is here.
alter function public.boot() rename to boot4; alter function public.boot4() set schema app;
create function public.boot() returns jsonb language sql security definer set search_path = '' as $$ select app.boot4() || '{"v":5}'::jsonb $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' or (n.nspname='public' and p.prosecdef and p.proname not in ('rls_auto_enable','may_listen'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then
      if f.proname like 'svc\_%' then execute format('grant execute on function %s to service_role', f.sig);
      else execute format('grant execute on function %s to authenticated', f.sig); end if;
    end if;
  end loop;
end $$;
