-- Hearth: private chat for family and friends.
-- All tables live in schema "app", which the API does not expose. The website can
-- only call the functions in "public", and each of those checks who is calling.

create schema if not exists app;
revoke all on schema app from public, anon, authenticated;

create sequence app.rev_seq;

create table app.members (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  name text not null check (char_length(name) between 1 and 40),
  about text not null default '' check (char_length(about) <= 140),
  avatar text check (char_length(avatar) <= 80),
  is_owner boolean not null default false,
  disabled boolean not null default false,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table app.invites (
  code_hash text primary key,
  kind text not null check (kind in ('join','reset')),
  user_id uuid references app.members(id) on delete cascade,
  created_by uuid references app.members(id) on delete cascade,
  note text not null default '',
  max_uses int not null default 1 check (max_uses between 1 and 50),
  uses int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on app.invites(user_id);
create index on app.invites(created_by);

create table app.chats (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group')),
  name text check (char_length(name) between 1 and 60),
  avatar text check (char_length(avatar) <= 80),
  direct_key text unique,
  created_by uuid references app.members(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on app.chats(created_by);

create table app.chat_members (
  chat_id uuid not null references app.chats(id) on delete cascade,
  user_id uuid not null references app.members(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  from_id bigint not null default 0,      -- sees messages after this one
  read_id bigint not null default 0,
  delivered_id bigint not null default 0,
  muted boolean not null default false,
  pinned boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index on app.chat_members(user_id);

create table app.messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references app.chats(id) on delete cascade,
  sender uuid references app.members(id) on delete set null,
  client_id uuid not null,
  kind text not null check (kind in ('text','image','video','audio','file','system')),
  body text not null default '' check (char_length(body) <= 8000),
  file jsonb check (pg_column_size(file) <= 16000),
  reply_to bigint references app.messages(id) on delete set null,
  forwarded boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  rev bigint not null default nextval('app.rev_seq'),
  unique (sender, client_id)
);
create index on app.messages(chat_id, id desc);
create index on app.messages(rev);
create index on app.messages(reply_to);
create index on app.messages((file->>'id')) where file is not null;

create table app.reactions (
  message_id bigint not null references app.messages(id) on delete cascade,
  user_id uuid not null references app.members(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  primary key (message_id, user_id)
);
create index on app.reactions(user_id);

create table app.hidden (
  message_id bigint not null references app.messages(id) on delete cascade,
  user_id uuid not null references app.members(id) on delete cascade,
  primary key (message_id, user_id)
);
create index on app.hidden(user_id);

create table app.push_subs (
  endpoint text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  user_id uuid not null references app.members(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index on app.push_subs(user_id);

create table app.device_links (
  code_hash text primary key,
  secret_hash text not null,
  device text not null default '',
  user_id uuid references app.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on app.device_links(user_id);

create table app.config (k text primary key, v text not null);

-- Accounts can only be opened with a ticket, and only a valid invite gives one.
create table app.tickets (email text primary key, expires_at timestamptz not null);

-- Defence in depth: no direct access even if the schema were exposed by mistake.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- helpers

create function app.hash(t text) returns text language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(t,'UTF8')),'hex') $$;

create function app.me() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); begin
  if u is null or not exists (select 1 from app.members where id = u and not disabled) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return u;
end $$;

create function app.need_member(c uuid, u uuid) returns app.chat_members language plpgsql stable set search_path = '' as $$
declare r app.chat_members; begin
  select * into r from app.chat_members where chat_id = c and user_id = u;
  if not found then raise exception 'not_in_chat' using errcode = '42501'; end if;
  return r;
end $$;

create function app.need_admin(c uuid, u uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if (app.need_member(c,u)).role <> 'admin' or (select kind from app.chats where id = c) <> 'group' then
    raise exception 'not_admin' using errcode = '42501';
  end if;
end $$;

create function app.ms(t timestamptz) returns bigint language sql immutable set search_path = '' as
$$ select (extract(epoch from t) * 1000)::bigint $$;

create function app.member_json(m app.members) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',m.id,'username',m.username,'name',m.name,'about',m.about,
    'avatar',m.avatar,'owner',m.is_owner,'disabled',m.disabled) $$;

create function app.msg_json(m app.messages) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',m.id,'chat',m.chat_id,'sender',m.sender,'cid',m.client_id,'kind',m.kind,
    'body',case when m.deleted_at is null then m.body else '' end,
    'file',case when m.deleted_at is null then m.file end,
    'reply',(select jsonb_build_object('id',r.id,'sender',r.sender,'kind',r.kind,
        'body',case when r.deleted_at is null then left(r.body,160) else '' end,
        'deleted',r.deleted_at is not null,
        'fname',case when r.deleted_at is null then r.file->>'name' end)
      from app.messages r where r.id = m.reply_to),
    'fwd',m.forwarded,'at',app.ms(m.created_at),'edited',m.edited_at is not null,
    'deleted',m.deleted_at is not null,'rev',m.rev,
    'reactions',case when m.deleted_at is null then coalesce((select jsonb_agg(jsonb_build_object('u',x.user_id,'e',x.emoji) order by x.user_id)
      from app.reactions x where x.message_id = m.id),'[]'::jsonb) else '[]'::jsonb end) $$;

create function app.chat_json(c app.chats, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',c.id,'kind',c.kind,'name',c.name,'avatar',c.avatar,'created',app.ms(c.created_at),
    'muted',me.muted,'pinned',me.pinned,
    'members',(select jsonb_agg(jsonb_build_object('u',x.user_id,'role',x.role,'read',x.read_id,'got',x.delivered_id) order by x.joined_at, x.user_id)
       from app.chat_members x where x.chat_id = c.id),
    'last',(select app.msg_json(m) from app.messages m where m.chat_id = c.id and m.id > me.from_id
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)
       order by m.id desc limit 1),
    'unread',(select count(*) from app.messages m where m.chat_id = c.id and m.id > greatest(me.read_id, me.from_id)
       and m.sender is distinct from u and m.kind <> 'system' and m.deleted_at is null
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)))
  from app.chat_members me where me.chat_id = c.id and me.user_id = u $$;

create function app.tell(us uuid[], ev text, p jsonb) returns void language plpgsql set search_path = '' as $$
declare u uuid; begin
  foreach u in array us loop perform realtime.send(p, ev, 'user:' || u::text, true); end loop;
end $$;

create function app.people(c uuid) returns uuid[] language sql stable set search_path = '' as
$$ select coalesce(array_agg(user_id),'{}') from app.chat_members where chat_id = c $$;

create function app.tell_chat(c uuid) returns void language plpgsql set search_path = '' as $$
declare r app.chats; u uuid; begin
  select * into r from app.chats where id = c;
  foreach u in array app.people(c) loop perform app.tell(array[u],'chat',app.chat_json(r,u)); end loop;
end $$;

create function app.sys(c uuid, u uuid, t text) returns void language plpgsql set search_path = '' as $$
declare m app.messages; begin
  insert into app.messages(chat_id,sender,client_id,kind,body) values (c,u,gen_random_uuid(),'system',t) returning * into m;
  perform app.tell(app.people(c),'msg',app.msg_json(m));
end $$;

create function app.touch(mid bigint) returns jsonb language plpgsql set search_path = '' as $$
declare m app.messages; j jsonb; begin
  update app.messages set rev = nextval('app.rev_seq') where id = mid returning * into m;
  j := app.msg_json(m);
  perform app.tell(app.people(m.chat_id),'msg',j);
  return j;
end $$;

-- ------------------------------------------------------------- public API

create function public.whoami() returns jsonb language sql stable security definer set search_path = '' as $$
  select app.member_json(m) from app.members m where m.id = app.me() $$;

create function public.boot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.members set last_seen = now() where id = u;
  return jsonb_build_object(
    'me',u,
    'rev',(select last_value from app.rev_seq),
    'vapid',(select v from app.config where k='vapid_public'),
    'members',(select jsonb_agg(app.member_json(m) order by m.name) from app.members m),
    'chats',coalesce((select jsonb_agg(app.chat_json(c,u)) from app.chats c join app.chat_members x on x.chat_id=c.id where x.user_id=u),'[]'::jsonb));
end $$;

create function public.list_messages(p_chat uuid, p_before bigint default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); cm app.chat_members := app.need_member(p_chat,u); begin
  return coalesce((select jsonb_agg(app.msg_json(m) order by m.id) from (
    select * from app.messages x where x.chat_id = p_chat and x.id > cm.from_id
      and (p_before is null or x.id < p_before)
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.id desc limit least(greatest(p_limit,1),200)) m),'[]'::jsonb);
end $$;

-- Everything that changed since the client was last connected.
create function public.sync(p_rev bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); r jsonb; begin
  select coalesce(jsonb_agg(app.msg_json(m) order by m.rev),'[]'::jsonb) into r from (
    select x.* from app.messages x join app.chat_members cm on cm.chat_id = x.chat_id and cm.user_id = u
    where x.rev > p_rev and x.id > cm.from_id
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.rev limit 501) m;
  return jsonb_build_object('messages',r,'more',jsonb_array_length(r) > 500);
end $$;

create function public.send_message(p_chat uuid, p_client uuid, p_kind text, p_body text default '', p_file jsonb default null,
  p_reply bigint default null, p_fwd boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; j jsonb; begin
  perform app.need_member(p_chat,u);
  if p_kind not in ('text','image','video','audio','file') then raise exception 'bad_kind'; end if;
  if p_kind = 'text' and btrim(coalesce(p_body,'')) = '' then raise exception 'empty'; end if;
  if p_kind <> 'text' and coalesce(p_file->>'id','') !~ '^[A-Za-z0-9_-]{20,64}$' then raise exception 'bad_file'; end if;
  if (select count(*) from app.messages where sender = u and created_at > now() - interval '10 seconds') > 40 then
    raise exception 'slow_down'; end if;
  if p_reply is not null and not exists (select 1 from app.messages where id = p_reply and chat_id = p_chat) then p_reply := null; end if;
  insert into app.messages(chat_id,sender,client_id,kind,body,file,reply_to,forwarded)
    values (p_chat,u,p_client,p_kind,coalesce(p_body,''),case when p_kind='text' then null else p_file end,p_reply,coalesce(p_fwd,false))
    on conflict (sender,client_id) do nothing returning * into m;
  if m.id is null then   -- a retry of something that already arrived
    select * into m from app.messages where sender = u and client_id = p_client;
    return app.msg_json(m);
  end if;
  update app.chat_members set read_id = greatest(read_id,m.id), delivered_id = greatest(delivered_id,m.id) where chat_id = p_chat and user_id = u;
  j := app.msg_json(m);
  perform app.tell(app.people(p_chat),'msg',j);
  return j;
end $$;

create function public.edit_message(p_id bigint, p_body text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; begin
  select * into m from app.messages where id = p_id and sender = u and deleted_at is null and kind <> 'system';
  if not found then raise exception 'not_yours' using errcode='42501'; end if;
  perform app.need_member(m.chat_id,u);
  if m.created_at < now() - interval '1 hour' then raise exception 'too_late'; end if;
  if m.kind = 'text' and btrim(coalesce(p_body,'')) = '' then raise exception 'empty'; end if;
  update app.messages set body = coalesce(p_body,''), edited_at = now() where id = p_id;
  return app.touch(p_id);
end $$;

create function public.delete_message(p_id bigint, p_all boolean) returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; cm app.chat_members; begin  -- returns a file id when nothing uses that file any more
  select * into m from app.messages where id = p_id;
  if not found then return null; end if;
  cm := app.need_member(m.chat_id,u);
  if p_all then
    if m.kind = 'system' or (m.sender is distinct from u and not (cm.role = 'admin' and (select kind from app.chats where id = m.chat_id) = 'group')) then
      raise exception 'not_yours' using errcode='42501'; end if;
    update app.messages set body = '', file = null, deleted_at = now() where id = p_id;
    delete from app.reactions where message_id = p_id;
    perform app.touch(p_id);
    if m.file is not null and not exists (select 1 from app.messages where file->>'id' = m.file->>'id') then return m.file->>'id'; end if;
  else
    insert into app.hidden values (p_id,u) on conflict do nothing;
    perform app.tell(array[u],'hide',jsonb_build_object('chat',m.chat_id,'id',p_id));
  end if;
  return null;
end $$;

create function public.react(p_id bigint, p_emoji text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; begin
  select * into m from app.messages where id = p_id and deleted_at is null and kind <> 'system';
  if not found then raise exception 'gone'; end if;
  if m.id <= (app.need_member(m.chat_id,u)).from_id then raise exception 'gone'; end if;
  if coalesce(p_emoji,'') = '' then delete from app.reactions where message_id = p_id and user_id = u;
  else insert into app.reactions values (p_id,u,p_emoji) on conflict (message_id,user_id) do update set emoji = excluded.emoji; end if;
  return app.touch(p_id);
end $$;

-- Read ticks. p_read null means "delivered only", for every chat.
create function public.mark(p_chat uuid default null, p_read bigint default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); r record; top bigint; begin
  for r in select cm.chat_id, cm.read_id, cm.delivered_id,
      coalesce((select max(id) from app.messages where chat_id = cm.chat_id),0) as last_id
    from app.chat_members cm where cm.user_id = u and (p_chat is null or cm.chat_id = p_chat)
  loop
    top := least(coalesce(p_read,0), r.last_id);
    if r.last_id > r.delivered_id or (p_chat is not null and top > r.read_id) then
      update app.chat_members set delivered_id = greatest(delivered_id, r.last_id),
        read_id = case when p_chat is null then read_id else greatest(read_id, top) end
        where chat_id = r.chat_id and user_id = u;
      perform app.tell(app.people(r.chat_id),'tick',jsonb_build_object('chat',r.chat_id,'u',u,
        'got',greatest(r.delivered_id,r.last_id),'read',case when p_chat is null then r.read_id else greatest(r.read_id,top) end));
    end if;
  end loop;
end $$;

create function public.typing(p_chat uuid, p_what text default 'typing') returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  perform app.need_member(p_chat,u);
  perform app.tell(array_remove(app.people(p_chat),u),'typing',jsonb_build_object('chat',p_chat,'u',u,'what',case when p_what='voice' then 'voice' else 'typing' end));
end $$;

create function public.presence(p_chat uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.members set last_seen = now() where id = u;
  if p_chat is null then return '{}'::jsonb; end if;
  perform app.need_member(p_chat,u);
  return coalesce((select jsonb_object_agg(m.id, app.ms(m.last_seen)) from app.chat_members c join app.members m on m.id = c.user_id
    where c.chat_id = p_chat and m.id <> u),'{}'::jsonb) || jsonb_build_object('now',app.ms(now()));
end $$;

create function public.start_direct(p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); k text; c app.chats; begin
  if not exists (select 1 from app.members where id = p_user and not disabled) then raise exception 'no_such_person'; end if;
  k := least(u::text,p_user::text) || ':' || greatest(u::text,p_user::text);
  insert into app.chats(kind,direct_key,created_by) values ('direct',k,u) on conflict (direct_key) do nothing;
  select * into c from app.chats where direct_key = k;
  insert into app.chat_members(chat_id,user_id) select c.id, x from unnest(array[u,p_user]) x group by x on conflict do nothing;
  if found then perform app.tell_chat(c.id); end if;
  return app.chat_json(c,u);
end $$;

create function public.create_group(p_name text, p_users uuid[], p_avatar text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  if coalesce(array_length(p_users,1),0) > 200 then raise exception 'too_many'; end if;
  insert into app.chats(kind,name,avatar,created_by) values ('group',btrim(p_name),p_avatar,u) returning * into c;
  insert into app.chat_members(chat_id,user_id,role) values (c.id,u,'admin');
  insert into app.chat_members(chat_id,user_id) select c.id,id from app.members where id = any(p_users) and id <> u and not disabled;
  perform app.sys(c.id,u,'created');
  perform app.tell_chat(c.id);
  return app.chat_json(c,u);
end $$;

create function public.update_group(p_chat uuid, p_name text, p_avatar text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); o app.chats; begin
  perform app.need_admin(p_chat,u);
  select * into o from app.chats where id = p_chat;
  update app.chats set name = btrim(p_name), avatar = p_avatar where id = p_chat;
  if o.name is distinct from btrim(p_name) then perform app.sys(p_chat,u,'renamed:' || btrim(p_name)); end if;
  if o.avatar is distinct from p_avatar then perform app.sys(p_chat,u,'photo'); end if;
  perform app.tell_chat(p_chat);
end $$;

create function public.add_members(p_chat uuid, p_users uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); top bigint; x uuid; begin
  perform app.need_admin(p_chat,u);
  select coalesce(max(id),0) into top from app.messages where chat_id = p_chat;
  for x in insert into app.chat_members(chat_id,user_id,from_id,read_id,delivered_id)
      select p_chat,id,top,top,top from app.members where id = any(p_users) and not disabled on conflict do nothing returning user_id
  loop perform app.sys(p_chat,u,'added:' || x::text); end loop;
  perform app.tell_chat(p_chat);
end $$;

-- Remove someone, or leave when p_user is yourself.
create function public.remove_member(p_chat uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  if (select kind from app.chats where id = p_chat) <> 'group' then raise exception 'not_a_group'; end if;
  if p_user = u then perform app.need_member(p_chat,u); else perform app.need_admin(p_chat,u); end if;
  delete from app.chat_members where chat_id = p_chat and user_id = p_user;
  if not found then return; end if;
  perform app.tell(array[p_user],'gone',jsonb_build_object('chat',p_chat));
  if not exists (select 1 from app.chat_members where chat_id = p_chat) then delete from app.chats where id = p_chat; return; end if;
  if not exists (select 1 from app.chat_members where chat_id = p_chat and role='admin') then
    update app.chat_members set role='admin' where chat_id = p_chat and user_id = (select user_id from app.chat_members where chat_id = p_chat order by joined_at, user_id limit 1);
  end if;
  perform app.sys(p_chat,u,case when p_user = u then 'left' else 'removed:' || p_user::text end);
  perform app.tell_chat(p_chat);
end $$;

create function public.set_admin(p_chat uuid, p_user uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  perform app.need_admin(p_chat,u);
  if not p_on and (select count(*) from app.chat_members where chat_id = p_chat and role='admin' and user_id <> p_user) = 0 then
    raise exception 'last_admin'; end if;
  update app.chat_members set role = case when p_on then 'admin' else 'member' end where chat_id = p_chat and user_id = p_user;
  perform app.tell_chat(p_chat);
end $$;

create function public.chat_prefs(p_chat uuid, p_muted boolean, p_pinned boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  perform app.need_member(p_chat,u);
  update app.chat_members set muted = p_muted, pinned = p_pinned where chat_id = p_chat and user_id = u;
  select * into c from app.chats where id = p_chat;
  perform app.tell(array[u],'chat',app.chat_json(c,u));
end $$;

create function public.clear_chat(p_chat uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  perform app.need_member(p_chat,u);
  update app.chat_members set from_id = coalesce((select max(id) from app.messages where chat_id = p_chat),0) where chat_id = p_chat and user_id = u;
  select * into c from app.chats where id = p_chat;
  perform app.tell(array[u],'cleared',jsonb_build_object('chat',p_chat));
  perform app.tell(array[u],'chat',app.chat_json(c,u));
end $$;

create function public.update_profile(p_name text, p_about text, p_avatar text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.members; begin
  update app.members set name = btrim(p_name), about = btrim(coalesce(p_about,'')), avatar = p_avatar where id = u returning * into m;
  perform app.tell(array(select id from app.members where not disabled),'member',app.member_json(m));
  return app.member_json(m);
end $$;

create function public.search_messages(p_q text, p_chat uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); q text := '%' || replace(replace(replace(btrim(p_q),'\','\\'),'%','\%'),'_','\_') || '%'; begin
  if char_length(btrim(p_q)) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(app.msg_json(m) order by m.id desc) from (
    select x.* from app.messages x join app.chat_members cm on cm.chat_id = x.chat_id and cm.user_id = u
    where x.id > cm.from_id and x.deleted_at is null and x.kind <> 'system' and (p_chat is null or x.chat_id = p_chat)
      and (x.body ilike q or x.file->>'name' ilike q)
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.id desc limit 60) m),'[]'::jsonb);
end $$;

create function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void language sql security definer set search_path = '' as $$
  insert into app.push_subs(endpoint,user_id,p256dh,auth) values (p_endpoint,app.me(),p_p256dh,p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth $$;

create function public.drop_push(p_endpoint text) returns void language sql security definer set search_path = '' as $$
  delete from app.push_subs where endpoint = p_endpoint and user_id = app.me() $$;

-- ---- owner tools
create function app.need_owner() returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := app.me(); begin
  if not (select is_owner from app.members where id = u) then raise exception 'not_owner' using errcode='42501'; end if;
  return u;
end $$;

create function public.create_invite(p_uses int, p_days int, p_note text default '') returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); code text := replace(gen_random_uuid()::text,'-',''); begin
  insert into app.invites(code_hash,kind,created_by,note,max_uses,expires_at)
    values (app.hash(code),'join',u,left(coalesce(p_note,''),40),p_uses,now() + make_interval(days => least(greatest(p_days,1),30)));
  return code;
end $$;

create function public.create_reset(p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); code text := replace(gen_random_uuid()::text,'-',''); begin
  delete from app.invites where kind='reset' and user_id = p_user;
  insert into app.invites(code_hash,kind,user_id,created_by,expires_at) values (app.hash(code),'reset',p_user,u,now() + interval '1 day');
  return code;
end $$;

create function public.list_invites() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform app.need_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('id',code_hash,'note',note,'uses',uses,'max',max_uses,'expires',app.ms(expires_at)) order by created_at desc)
    from app.invites where kind='join' and expires_at > now() and uses < max_uses),'[]'::jsonb);
end $$;

create function public.revoke_invite(p_id text) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.need_owner(); delete from app.invites where code_hash = p_id; end $$;

create function public.set_disabled(p_user uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); m app.members; begin
  if p_user = u then raise exception 'not_yourself'; end if;
  update app.members set disabled = p_on where id = p_user returning * into m;
  if p_on then
    delete from app.push_subs where user_id = p_user;
    delete from auth.sessions where user_id = p_user;
    perform app.tell(array[p_user],'kicked','{}'::jsonb);
  end if;
  perform app.tell(array(select id from app.members where not disabled),'member',app.member_json(m));
end $$;

-- ---- QR sign-in: a signed-in phone approves the new screen
create function public.link_info(p_code text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform app.me();
  return (select jsonb_build_object('device',device) from app.device_links where code_hash = app.hash(p_code) and user_id is null and expires_at > now());
end $$;
create function public.link_approve(p_code text) returns boolean language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.device_links set user_id = u where code_hash = app.hash(p_code) and user_id is null and expires_at > now();
  return found;
end $$;

-- ------------------------------------- only for the "gate" edge function
create function public.svc_invite(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind',i.kind,'user',i.user_id,'name',m.name,'username',m.username,
    'from',(select name from app.members where id = i.created_by),'first',not exists (select 1 from app.members))
  from app.invites i left join app.members m on m.id = i.user_id
  where i.code_hash = app.hash(p_code) and i.expires_at > now() and i.uses < i.max_uses $$;

create function public.svc_ticket(p_code text, p_email text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.invites where code_hash = app.hash(p_code) and kind='join' and expires_at > now() and uses < max_uses) then raise exception 'bad_invite'; end if;
  delete from app.tickets where expires_at < now();
  insert into app.tickets values (lower(p_email), now() + interval '1 minute') on conflict (email) do update set expires_at = excluded.expires_at;
end $$;

create function app.only_invited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from app.tickets where email = lower(new.email) and expires_at > now();
  if not found then raise exception 'invite_only' using errcode = '42501'; end if;
  return new;
end $$;
create trigger only_invited before insert on auth.users for each row execute function app.only_invited();

create function public.svc_taken(p_username text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from app.members where username = p_username) $$;

create function public.svc_join(p_code text, p_user uuid, p_username text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare m app.members; begin
  perform pg_advisory_xact_lock(7411);
  update app.invites set uses = uses + 1 where code_hash = app.hash(p_code) and kind='join' and expires_at > now() and uses < max_uses;
  if not found then raise exception 'bad_invite'; end if;
  insert into app.members(id,username,name,is_owner) values (p_user,p_username,btrim(p_name),not exists (select 1 from app.members)) returning * into m;
  perform app.tell(array(select id from app.members where not disabled),'member',app.member_json(m));
end $$;

create function public.svc_use_reset(p_code text) returns uuid language plpgsql security definer set search_path = '' as $$
declare x uuid; begin
  update app.invites set uses = uses + 1 where code_hash = app.hash(p_code) and kind='reset' and expires_at > now() and uses < max_uses returning user_id into x;
  if x is not null then delete from auth.sessions where user_id = x; end if;
  return x;
end $$;

create function public.svc_link_start(p_code text, p_secret text, p_device text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from app.device_links where expires_at < now();
  if (select count(*) from app.device_links) > 200 then raise exception 'busy'; end if;
  insert into app.device_links(code_hash,secret_hash,device,expires_at) values (app.hash(p_code),app.hash(p_secret),left(p_device,60),now() + interval '3 minutes');
end $$;

create function public.svc_link_claim(p_code text, p_secret text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r app.device_links; begin
  select * into r from app.device_links where code_hash = app.hash(p_code) and secret_hash = app.hash(p_secret) and expires_at > now() for update;
  if not found then return jsonb_build_object('state','expired'); end if;
  if r.user_id is null then return jsonb_build_object('state','waiting'); end if;
  delete from app.device_links where code_hash = r.code_hash;
  return (select jsonb_build_object('state','ok','username',username) from app.members where id = r.user_id and not disabled);
end $$;

create function public.svc_push(p_message bigint, p_caller uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chat',m.chat_id,'title',case when c.kind='group' then c.name else s.name end,
    'from',case when c.kind='group' then s.name end,'kind',m.kind,'body',left(m.body,180),'fname',m.file->>'name',
    'subs',coalesce((select jsonb_agg(jsonb_build_object('endpoint',p.endpoint,'p256dh',p.p256dh,'auth',p.auth))
       from app.push_subs p join app.chat_members x on x.user_id = p.user_id and x.chat_id = m.chat_id
       where p.user_id <> p_caller and not x.muted and x.read_id < m.id),'[]'::jsonb))
  from app.messages m join app.chats c on c.id = m.chat_id join app.members s on s.id = m.sender
  where m.id = p_message and m.sender = p_caller and m.deleted_at is null and m.created_at > now() - interval '5 minutes' $$;

create function public.svc_push_gone(p_endpoints text[]) returns void language sql security definer set search_path = '' as
$$ delete from app.push_subs where endpoint = any(p_endpoints) $$;

create function public.svc_config(p_k text, p_v text default null) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_v is not null then insert into app.config values (p_k,p_v) on conflict do nothing; end if;
  return (select v from app.config where k = p_k);
end $$;

-- ------------------------------------------------------------- permissions
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' or (n.nspname='public' and p.prosecdef and p.proname <> 'rls_auto_enable')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then
      if f.proname like 'svc\_%' then execute format('grant execute on function %s to service_role', f.sig);
      else execute format('grant execute on function %s to authenticated', f.sig); end if;
    end if;
  end loop;
end $$;

-- Live updates: each person may listen only to their own channel, and nobody can post to one.
create policy "own channel only" on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text);
