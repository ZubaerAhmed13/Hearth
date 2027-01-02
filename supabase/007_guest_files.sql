-- Links with which guests send files. Only what is needed to tell the member that something arrived: no names, no file, no code.
create table app.drops (id text primary key check (id ~ '^[A-Za-z0-9_-]{32}$'), owner uuid not null references app.members(id) on delete cascade, until timestamptz not null, told timestamptz);
create index on app.drops(owner);
alter table app.drops enable row level security;

create function public.drop_save(p_id text, p_until timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  if u is null then raise exception 'not_a_member'; end if;
  if p_until is null or p_until < now() or p_until > now() + interval '8 days' then raise exception 'bad_time'; end if;
  delete from app.drops where owner = u and until < now() - interval '2 days';
  if (select count(*) from app.drops where owner = u) >= 60 then raise exception 'slow_down'; end if;
  insert into app.drops(id, owner, until) values (p_id, u, p_until) on conflict do nothing;
end $$;

-- A file has arrived. At most one notification a minute for each link, so anyone who knows the id may ask.
create function public.svc_drop_due(p_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d app.drops; begin
  update app.drops set told = now() where id = p_id and until > now() - interval '1 hour' and (told is null or told < now() - interval '1 minute') returning * into d;
  if not found then
    select * into d from app.drops where id = p_id and until > now() - interval '1 hour'; if found then perform app.tell(array[d.owner], 'drop', '{}'::jsonb); end if; return null;
  end if;
  perform app.tell(array[d.owner], 'drop', '{}'::jsonb);
  return jsonb_build_object('list', coalesce((select jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth)) from app.push_subs s join app.members b on b.id = s.user_id and not b.disabled
    where s.user_id = d.owner and (s.session_id is null or exists (select 1 from auth.sessions where id = s.session_id))),'[]'::jsonb));
end $$;

create or replace function public.boot() returns jsonb language sql security definer set search_path = '' as $$ select app.boot4() || '{"v":7}'::jsonb $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.prosecdef and p.proname in ('drop_save','svc_drop_due','boot') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'svc\_%' then execute format('grant execute on function %s to service_role', f.sig); else execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
