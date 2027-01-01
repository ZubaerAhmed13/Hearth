-- Invitations to games: now, or for a time that was agreed on.
create table app.game_calls (
  id text not null check (id ~ '^[A-Za-z0-9_-]{16,40}$'), user_id uuid not null references app.members(id) on delete cascade, by_user uuid not null references app.members(id) on delete cascade,
  game text not null check (game ~ '^[a-z0-9]{2,20}$'), at timestamptz, told text not null default 'call' check (told in ('','call')), told_at timestamptz not null default now(), reminded boolean not null default false, primary key (id, user_id));
create index on app.game_calls(user_id); create index on app.game_calls(by_user);
alter table app.game_calls enable row level security;

-- Who is playing, and whom they may know. The games server asks this with the person's own sign-in.
create function public.game_pass() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',b.id,'name',b.name,'avatar',b.avatar,'sees',(select coalesce(jsonb_agg(o.id),'[]'::jsonb) from app.members o where o.id <> b.id and not o.disabled and app.sees(b.id,o.id))) from app.members b where b.id = app.me() $$;

create function public.game_call(p_id text, p_game text, p_users uuid[], p_at timestamptz default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); us uuid[]; begin
  if cardinality(p_users) > 30 then raise exception 'bad_card'; end if;
  if exists (select 1 from unnest(p_users) x where x = u or not app.sees(u,x)) then raise exception 'no_such_person'; end if;
  if exists (select 1 from app.game_calls where id = p_id and by_user <> u and user_id <> u) and not exists (select 1 from app.game_calls where id = p_id and user_id = u) then raise exception 'not_owner'; end if;
  if exists (select 1 from (select unnest(p_users) a union select user_id from app.game_calls where id = p_id union select by_user from app.game_calls where id = p_id) x, unnest(p_users) y where not app.sees(x.a,y)) then raise exception 'other_circle'; end if;
  if (select count(*) from app.game_calls where by_user = u and told_at > now() - interval '1 minute') > 20 then raise exception 'slow_down'; end if;
  select coalesce(array_agg(x),'{}') into us from unnest(p_users) x where not exists (select 1 from app.game_calls where id = p_id and user_id = x and told_at > now() - interval '20 seconds');
  insert into app.game_calls(id,user_id,by_user,game,at) select p_id,x,u,p_game,p_at from unnest(us) x
    on conflict (id,user_id) do update set told = 'call', told_at = now(), at = excluded.at, game = excluded.game, reminded = false;
  perform app.tell(us,'game',jsonb_build_object('kind','call','id',p_id,'game',p_game,'from',(select name from app.members where id = u),'at',app.ms(p_at)));
  delete from app.game_calls where coalesce(at,told_at) < now() - interval '3 days';
end $$;

-- What is due for a game. Each thing is given out once, so anyone may ask.
create function public.svc_game_due(p_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; c app.game_calls; soon uuid[] := '{}'; begin
  select * into c from app.game_calls where id = p_id order by told_at desc limit 1; if not found then return null; end if;
  if c.at is not null and now() between c.at - interval '11 minutes' and c.at + interval '5 minutes' then
    with x as (update app.game_calls set reminded = true where id = p_id and not reminded returning user_id) select coalesce(array_agg(user_id),'{}') into soon from x;
    if soon <> '{}' then soon := soon || c.by_user; perform app.tell(soon,'game',jsonb_build_object('kind','soon','id',p_id,'game',c.game,'from',(select name from app.members where id = c.by_user),'at',app.ms(c.at))); end if;
  end if;
  select jsonb_build_object('id',p_id,'game',c.game,'from',(select name from app.members where id = c.by_user),'at',app.ms(c.at),'list',coalesce((select jsonb_agg(jsonb_build_object('kind',x.kind,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth)) from (
      select user_id, 'call' kind from app.game_calls where id = p_id and told = 'call' and not (user_id = any(soon)) union all select u, 'soon' from unnest(soon) u) x
    join app.push_subs s on s.user_id = x.user_id join app.members b on b.id = x.user_id and not b.disabled where s.session_id is null or exists (select 1 from auth.sessions where id = s.session_id)),'[]'::jsonb)) into r;
  update app.game_calls set told = '' where id = p_id; return r;
end $$;

create or replace function public.boot() returns jsonb language sql security definer set search_path = '' as $$ select app.boot4() || '{"v":6}'::jsonb $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.prosecdef and p.proname in ('game_pass','game_call','svc_game_due','boot') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'svc\_%' then execute format('grant execute on function %s to service_role', f.sig); else execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
