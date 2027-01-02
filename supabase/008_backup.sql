-- Backups. The file server on Cloudflare fetches everything once a night, encrypts it and keeps it away from this database.
-- It proves who it is with a long random word. Only the mark of that word is stored here, and only the manager can set it.
-- Never in a backup: passwords, two-step secrets, recovery codes, sign-ins, invitations, and messages that are meant to go away.

create table app.backup (one boolean primary key default true check (one), mark text not null check (mark ~ '^[0-9a-f]{64}$'), since timestamptz not null default now());
-- Open for an hour after the manager has chosen what comes back.
create table app.restore (one boolean primary key default true check (one), until timestamptz not null, everything boolean not null, people uuid[] not null default '{}', chats uuid[] not null default '{}', circles uuid[] not null default '{}', who uuid);
alter table app.backup enable row level security; alter table app.restore enable row level security;

create function public.backup_on(p_mark text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.need_owner(); insert into app.backup(mark) values (p_mark) on conflict (one) do update set mark = excluded.mark, since = now(); perform app.note('backup',null,'on');
end $$;
create function public.backup_off() returns void language plpgsql security definer set search_path = '' as $$
begin perform app.need_owner(); delete from app.backup where one; delete from app.restore where one; perform app.note('backup',null,'off'); end $$;
create function app.backup_ok(t text) returns void language plpgsql stable set search_path = '' as $$
begin if t is null or not exists (select 1 from app.backup where mark = encode(sha256(convert_to(t,'UTF8')),'hex')) then raise exception 'not_allowed' using errcode = '42501'; end if; end $$;

-- One page of one table, at most about 2 MB. "next" is where the following page begins.
create function public.backup_page(p_token text, p_table text, p_after text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text; r jsonb; begin
  perform app.backup_ok(p_token);
  q := case
    when p_table = 'messages' then 'select lpad(id::text,20,''0'') k, to_jsonb(t) - ''rev'' j from app.messages t where id > coalesce($1,''0'')::bigint and deleted_at is null and expires_at is null and not app.once(file) order by id limit 2000'
    when p_table = 'pins' then 'select lpad(message_id::text,20,''0'') k, to_jsonb(t) j from app.pins t where message_id > coalesce($1,''0'')::bigint order by message_id limit 2000'
    when p_table in ('reactions','votes','hidden','stars','opened') then format('select message_id::text || '':'' || user_id::text k, to_jsonb(t) j from app.%I t where (message_id,user_id) > (coalesce(split_part($1,'':'',1),''0'')::bigint, coalesce(split_part($1,'':'',2),''00000000-0000-0000-0000-000000000000'')::uuid) order by message_id, user_id limit 2000',p_table)
    when p_table = 'chats' then 'select id::text k, to_jsonb(t) || jsonb_build_object(''_people'',(select coalesce(jsonb_agg(user_id),''[]'') from app.chat_members where chat_id = t.id)) j from app.chats t where id::text > coalesce($1,'''') order by id::text limit 2000'
    when p_table in ('members','circles') then format('select id::text k, to_jsonb(t) - ''last_seen'' j from app.%I t where id::text > coalesce($1,'''') order by id::text limit 2000',p_table)
    when p_table = 'circle_members' then 'select circle_id::text || user_id::text k, to_jsonb(t) j from app.circle_members t where circle_id::text || user_id::text > coalesce($1,'''') order by 1 limit 2000'
    when p_table = 'chat_members' then 'select chat_id::text || user_id::text k, to_jsonb(t) j from app.chat_members t where chat_id::text || user_id::text > coalesce($1,'''') order by 1 limit 2000'
    when p_table = 'meetings' then 'select room k, to_jsonb(t) j from app.meetings t where cancelled is null and room > coalesce($1,'''') order by room limit 2000'
    when p_table = 'meeting_people' then 'select room || user_id::text k, to_jsonb(t) j from app.meeting_people t where room || user_id::text > coalesce($1,'''') order by 1 limit 2000'
  end;
  if q is null then raise exception 'bad_request'; end if;
  execute format('with a as materialized (select row_number() over () n, x.k, x.j from (%s) x), b as (select n, k, j, sum(octet_length(j::text)) over (order by n) s from a), c as (select * from b where s <= 2000000 or n = 1)
    select jsonb_build_object(''rows'',coalesce((select jsonb_agg(j order by n) from c),''[]''), ''next'',case when (select count(*) from c) < (select count(*) from a) or (select count(*) from a) = 2000 then (select k from c order by n desc limit 1) end)',q) into r using p_after;
  return r;
end $$;

-- Who of these people is not here any more? For the list the manager chooses from.
create function public.backup_missing(p_token text, p_ids uuid[]) returns uuid[] language plpgsql stable security definer set search_path = '' as $$
begin perform app.backup_ok(p_token); return array(select x from unnest(p_ids) x where not exists (select 1 from app.members where id = x)); end $$;

create function public.restore_open(p_people uuid[], p_everything boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin
  if not exists (select 1 from app.backup) or (not p_everything and coalesce(cardinality(p_people),0) = 0) then raise exception 'bad_request'; end if;
  insert into app.restore(until,everything,people,who) values (now() + interval '1 hour',p_everything,case when p_everything then '{}' else p_people end,u)
    on conflict (one) do update set until = excluded.until, everything = excluded.everything, people = excluded.people, chats = '{}', circles = '{}', who = excluded.who;
end $$;
-- Only by hand in the database itself, when Hearth has to be built again from nothing.
create function app.restore_by_hand(p_mark text) returns void language sql set search_path = '' as $$
  insert into app.backup(mark) values (p_mark) on conflict (one) do update set mark = excluded.mark;
  insert into app.restore(until,everything) values (now() + interval '6 hours',true) on conflict (one) do update set until = excluded.until, everything = true, people = '{}', chats = '{}', circles = '{}', who = null $$;

-- Is somebody rebuilding Hearth by hand? Then the file server may begin without a manager, because there is none yet.
create function public.restore_waiting(p_token text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin perform app.backup_ok(p_token); return exists (select 1 from app.restore where until > now() and everything and who is null); end $$;

-- While something comes back, old chats are allowed to look the way they did. Nobody can set this from outside.
create function app.restoring() returns boolean language sql stable set search_path = '' as $$ select coalesce(current_setting('app.restoring',true),'') = 'yes' $$;
create or replace function app.guard_chat() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.restoring() then return new; end if;
  if exists (select 1 from app.chat_members x where x.chat_id = new.chat_id and x.user_id <> new.user_id and not app.sees(x.user_id,new.user_id)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;
create or replace function app.guard_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.restoring() or new.kind = 'system' or new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.body = old.body then return new; end if;
  if not app.chat_open(new.chat_id) then raise exception 'other_circle' using errcode = '42501'; end if;
  -- A contact card must not introduce people to each other who are kept apart.
  if new.kind = 'contact' and new.file ? 'user' and exists (select 1 from app.chat_members x where x.chat_id = new.chat_id and not app.sees(x.user_id,(new.file->>'user')::uuid)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;
create or replace function app.guard_answer() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.restoring() then return new; end if;
  if not app.chat_open((select chat_id from app.messages where id = new.message_id)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;

-- An account without a password. The manager sends a link with which the person chooses a new one.
create function app.make_account(p_id uuid, p_email text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users where id = p_id) then return; end if;
  insert into app.tickets values (lower(p_email), now() + interval '1 minute') on conflict (email) do update set expires_at = excluded.expires_at;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password') then
    execute 'insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,confirmation_token,recovery_token,email_change_token_new,email_change,email_change_token_current,phone_change,phone_change_token,reauthentication_token,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values (''00000000-0000-0000-0000-000000000000'',$1,''authenticated'',''authenticated'',$2,'''',now(),'''','''','''','''','''','''','''','''',''{"provider":"email","providers":["email"]}'',''{"email_verified":true}'',now(),now())' using p_id, lower(p_email);
    execute 'insert into auth.identities(id,provider_id,user_id,identity_data,provider,created_at,updated_at) values (gen_random_uuid(),$1::text,$1,jsonb_build_object(''sub'',$1::text,''email'',$2,''email_verified'',false,''phone_verified'',false),''email'',now(),now())' using p_id, lower(p_email);
  else insert into auth.users(id,email) values (p_id, lower(p_email)); end if;
end $$;

-- Puts back what is missing. Nothing that is here is changed or removed, and messages that were deleted on purpose stay deleted.
create function public.restore_put(p_token text, p_table text, p_rows jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare o app.restore; x jsonb; n int := 0; k int; nm text; i int; m app.members; c app.circles; h app.chats; begin
  perform app.backup_ok(p_token); select * into o from app.restore where until > now() for update; if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform set_config('app.restoring','yes',true);
  if p_table = 'members' then
    for x in select value from jsonb_array_elements(p_rows) loop
      m := jsonb_populate_record(null::app.members, x); if exists (select 1 from app.members where id = m.id) or not (o.everything or m.id = any(o.people)) then continue; end if;
      nm := m.username; i := 1; while exists (select 1 from app.members where username = nm) loop i := i + 1; nm := left(m.username,21) || i; end loop;
      perform app.make_account(m.id, nm || '@hearth.invalid'); m.username := nm; m.last_seen := now(); m.is_owner := m.is_owner and not exists (select 1 from app.members where is_owner); if not o.everything then m.perms := '{}'; end if;
      insert into app.members select m.*; n := n + 1; update app.restore set people = array_append(array_remove(people,m.id),m.id) where one;
    end loop;
  elsif p_table = 'circles' then
    for x in select value from jsonb_array_elements(p_rows) loop
      c := jsonb_populate_record(null::app.circles, x); if not o.everything or exists (select 1 from app.circles where id = c.id) then continue; end if;
      -- A new Hearth begins with empty circles of the same names.
      delete from app.circles z where lower(z.name) = lower(c.name) and not exists (select 1 from app.circle_members where circle_id = z.id);
      insert into app.circles select c.* on conflict do nothing; get diagnostics k = row_count; n := n + k; if k > 0 then update app.restore set circles = array_append(circles,c.id) where one; end if;
    end loop;
  elsif p_table = 'circle_members' then
    insert into app.circle_members select r.* from jsonb_populate_recordset(null::app.circle_members,p_rows) r where (r.user_id = any(o.people) or r.circle_id = any(o.circles)) and exists (select 1 from app.members where id = r.user_id) and exists (select 1 from app.circles where id = r.circle_id) on conflict do nothing; get diagnostics n = row_count;
  elsif p_table = 'chats' then
    for x in select value from jsonb_array_elements(p_rows) loop
      h := jsonb_populate_record(null::app.chats, x); if exists (select 1 from app.chats where id = h.id or direct_key = h.direct_key) or not (o.everything or exists (select 1 from jsonb_array_elements_text(x->'_people') p where p::uuid = any(o.people))) then continue; end if;
      if not exists (select 1 from app.members where id = h.created_by) then h.created_by := null; end if;
      insert into app.chats select h.*; n := n + 1; update app.restore set chats = array_append(chats,h.id) where one;
    end loop;
  elsif p_table = 'chat_members' then
    insert into app.chat_members select r.* from jsonb_populate_recordset(null::app.chat_members,p_rows) r where (r.user_id = any(o.people) or r.chat_id = any(o.chats)) and exists (select 1 from app.members where id = r.user_id) and exists (select 1 from app.chats where id = r.chat_id) on conflict do nothing; get diagnostics n = row_count;
  elsif p_table = 'messages' then
    insert into app.messages(id,chat_id,sender,client_id,kind,body,file,forwarded,created_at,edited_at) overriding system value
      select r.id,r.chat_id,(select id from app.members where id = r.sender),r.client_id,r.kind,r.body,r.file,r.forwarded,r.created_at,r.edited_at from jsonb_populate_recordset(null::app.messages,p_rows) r
      where (o.everything or r.chat_id = any(o.chats) or r.sender = any(o.people)) and exists (select 1 from app.chats where id = r.chat_id) order by r.id on conflict do nothing; get diagnostics n = row_count;
    -- The messages of somebody who was deleted had lost their name.
    update app.messages z set sender = r.sender, rev = nextval('app.rev_seq') from jsonb_populate_recordset(null::app.messages,p_rows) r where z.id = r.id and z.client_id = r.client_id and z.sender is null and r.sender = any(o.people) and exists (select 1 from app.members where id = r.sender)
      and not exists (select 1 from app.messages y where y.sender = r.sender and y.client_id = r.client_id);
    update app.messages z set reply_to = r.reply_to from jsonb_populate_recordset(null::app.messages,p_rows) r where z.id = r.id and z.client_id = r.client_id and z.reply_to is null and r.reply_to is not null and exists (select 1 from app.messages where id = r.reply_to);
  elsif p_table in ('reactions','votes','hidden','stars','opened') then
    execute format('insert into app.%1$I select r.* from jsonb_populate_recordset(null::app.%1$I,$1) r join app.messages z on z.id = r.message_id where (r.user_id = any($2) or z.chat_id = any($3)) and exists (select 1 from app.members where id = r.user_id) on conflict do nothing',p_table) using p_rows, o.people, o.chats; get diagnostics n = row_count;
  elsif p_table = 'pins' then
    insert into app.pins(message_id,chat_id,by_user,at) select r.message_id,r.chat_id,(select id from app.members where id = r.by_user),r.at from jsonb_populate_recordset(null::app.pins,p_rows) r join app.messages z on z.id = r.message_id where z.chat_id = any(o.chats) on conflict do nothing; get diagnostics n = row_count;
  elsif p_table = 'meetings' then
    insert into app.meetings select r.* from jsonb_populate_recordset(null::app.meetings,p_rows) r where (o.everything or r.host = any(o.people)) and exists (select 1 from app.members where id = r.host) on conflict do nothing; get diagnostics n = row_count;
  elsif p_table = 'meeting_people' then
    insert into app.meeting_people(room,user_id,role,answer,told) select r.room,r.user_id,r.role,r.answer,'' from jsonb_populate_recordset(null::app.meeting_people,p_rows) r where exists (select 1 from app.meetings where room = r.room) and exists (select 1 from app.members where id = r.user_id) and (o.everything or r.user_id = any(o.people)) on conflict do nothing; get diagnostics n = row_count;
  else raise exception 'bad_request'; end if;
  perform set_config('app.restoring','',true); return n;
end $$;
create function public.restore_end(p_token text) returns void language plpgsql security definer set search_path = '' as $$
declare o app.restore; begin
  perform app.backup_ok(p_token); delete from app.restore where one returning * into o; if not found then return; end if;
  perform setval(pg_get_serial_sequence('app.messages','id'),greatest((select coalesce(max(id),1) from app.messages),(select last_value from app.messages_id_seq)));
  insert into app.log(who,act,note) values (o.who,'restored',cardinality(o.people) || ' people, ' || cardinality(o.chats) || ' chats');
  perform app.tell(array(select id from app.members where not disabled),'refresh',jsonb_build_object('wipe',true));
end $$;

create or replace function public.boot() returns jsonb language sql security definer set search_path = '' as $$ select app.boot4() || '{"v":8}'::jsonb $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' or (n.nspname = 'public' and p.proname in ('backup_on','backup_off','backup_page','backup_missing','restore_waiting','restore_open','restore_put','restore_end'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('backup_on','backup_off','restore_open') then execute format('grant execute on function %s to authenticated', f.sig); end if;
    -- These ask for the word of the file server, which has no account.
    if f.nspname = 'public' and f.proname in ('backup_page','backup_missing','restore_waiting','restore_put','restore_end') then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
