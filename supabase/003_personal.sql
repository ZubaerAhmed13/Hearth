-- Personal settings, lists, archive and lock, stars, pins, disappearing and view-once messages, and privacy.

alter table app.members add column prefs jsonb not null default '{}' check (jsonb_typeof(prefs) = 'object' and pg_column_size(prefs) <= 16000),
  add column hide_seen boolean not null default false, add column hide_read boolean not null default false;
alter table app.chats add column ttl int not null default 0 check (ttl in (0,86400,604800,7776000)),
  add column about text not null default '' check (char_length(about) <= 500), add column announce boolean not null default false;
alter table app.chat_members add column archived boolean not null default false, add column fav boolean not null default false,
  add column marked boolean not null default false, add column locked boolean not null default false,
  add column look jsonb not null default '{}' check (jsonb_typeof(look) = 'object' and pg_column_size(look) <= 1000);
alter table app.messages add column expires_at timestamptz;
create index messages_expire on app.messages(expires_at) where expires_at is not null;

create table app.stars (user_id uuid not null references app.members(id) on delete cascade, message_id bigint not null references app.messages(id) on delete cascade, at timestamptz not null default now(), primary key (user_id, message_id));
create index on app.stars(message_id);
create table app.pins (message_id bigint primary key references app.messages(id) on delete cascade, chat_id uuid not null references app.chats(id) on delete cascade, by_user uuid references app.members(id) on delete set null, at timestamptz not null default now());
create index on app.pins(chat_id, at desc); create index on app.pins(by_user);
create table app.opened (message_id bigint not null references app.messages(id) on delete cascade, user_id uuid not null references app.members(id) on delete cascade, primary key (message_id, user_id));
create index on app.opened(user_id);
alter table app.stars enable row level security; alter table app.pins enable row level security; alter table app.opened enable row level security;

create function app.once(f jsonb) returns boolean language sql immutable set search_path = '' as $$ select coalesce(f->>'once' = 'true', false) $$;
-- A text may carry a preview of one link that is in it. Anything else is dropped.
create function app.good_link(b text, f jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare l jsonb := f->'link'; u text := l->>'u'; begin
  if u is null or u !~ '^https?://' or char_length(u) > 1000 or position(u in b) = 0 or btrim(coalesce(l->>'t','')) = '' then return null; end if;
  return jsonb_build_object('link',jsonb_strip_nulls(jsonb_build_object('u',u,'t',left(l->>'t',160),'d',left(l->>'d',240),'s',left(l->>'s',60),
    'th',case when l->>'th' ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and char_length(l->>'th') <= 12000 then l->>'th' end)));
end $$;
create function app.alive(t timestamptz) returns boolean language sql stable set search_path = '' as $$ select t is null or t > now() $$;
-- Messages whose time is over are really deleted, not only hidden.
create function app.purge() returns void language sql set search_path = '' as $$ delete from app.messages where expires_at < now() $$;

-- A view-once file never carries its address here. Only open_once gives it, one time per person.
create or replace function app.msg_json(m app.messages) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',m.id,'chat',m.chat_id,'sender',coalesce(m.sender::text,''),'cid',m.client_id,'kind',m.kind,
    'body',case when m.deleted_at is null then m.body else '' end,
    'file',case when m.deleted_at is null then case when app.once(m.file) then m.file - 'id' - 'thumb' - 'name' else m.file end end,
    'reply',(select jsonb_build_object('id',r.id,'sender',coalesce(r.sender::text,''),'kind',r.kind,
        'body',case when r.deleted_at is null then left(r.body,160) else '' end,
        'deleted',r.deleted_at is not null,
        'fname',case when r.deleted_at is null and not app.once(r.file) then r.file->>'name' end,
        'dur',case when r.deleted_at is null and r.kind = 'audio' then r.file->'dur' end)
      from app.messages r where r.id = m.reply_to and app.alive(r.expires_at)),
    'fwd',m.forwarded,'at',app.ms(m.created_at),'edited',m.edited_at is not null,
    'deleted',m.deleted_at is not null,'rev',m.rev,'exp',app.ms(m.expires_at),
    'opened',case when app.once(m.file) then coalesce((select jsonb_agg(o.user_id) from app.opened o where o.message_id = m.id),'[]'::jsonb) end,
    'votes',case when m.kind in ('poll','event') and m.deleted_at is null then coalesce((select jsonb_agg(jsonb_build_object('u',v.user_id,'c',to_jsonb(v.choice)) order by v.user_id)
      from app.votes v where v.message_id = m.id),'[]'::jsonb) else '[]'::jsonb end,
    'reactions',case when m.deleted_at is null then coalesce((select jsonb_agg(jsonb_build_object('u',x.user_id,'e',x.emoji) order by x.user_id)
      from app.reactions x where x.message_id = m.id),'[]'::jsonb) else '[]'::jsonb end) $$;

-- Who switched read receipts off does not show them, and does not see them either.
create function app.no_read(a uuid, b uuid) returns boolean language sql stable set search_path = '' as $$
  select a <> b and exists (select 1 from app.members where id in (a,b) and hide_read) $$;

create or replace function app.chat_json(c app.chats, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',c.id,'kind',c.kind,'name',c.name,'avatar',c.avatar,'created',app.ms(c.created_at),
    'self',coalesce(c.direct_key = u::text || ':' || u::text, false),
    'muted',me.muted,'pinned',me.pinned,'archived',me.archived,'fav',me.fav,'marked',me.marked,'locked',me.locked,'look',me.look,
    'ttl',c.ttl,'about',c.about,'announce',c.announce,
    'pins',coalesce((select jsonb_agg(app.msg_json(m) order by p.at desc) from app.pins p join app.messages m on m.id = p.message_id
       where p.chat_id = c.id and m.id > me.from_id and m.deleted_at is null and app.alive(m.expires_at)
         and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)),'[]'::jsonb),
    'members',(select jsonb_agg(jsonb_build_object('u',x.user_id,'role',x.role,'read',case when app.no_read(x.user_id,u) then 0 else x.read_id end,'got',x.delivered_id) order by x.joined_at, x.user_id)
       from app.chat_members x where x.chat_id = c.id),
    'last',(select app.msg_json(m) from app.messages m where m.chat_id = c.id and m.id > me.from_id and app.alive(m.expires_at)
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)
       order by m.id desc limit 1),
    'unread',(select count(*) from app.messages m where m.chat_id = c.id and m.id > greatest(me.read_id, me.from_id) and app.alive(m.expires_at)
       and m.sender is distinct from u and m.kind <> 'system' and m.deleted_at is null and (m.kind <> 'call' or m.file->>'state' = 'missed')
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)))
  from app.chat_members me where me.chat_id = c.id and me.user_id = u $$;

create or replace function public.list_messages(p_chat uuid, p_before bigint default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); cm app.chat_members := app.need_member(p_chat,u); begin
  return coalesce((select jsonb_agg(app.msg_json(m) order by m.id) from (
    select * from app.messages x where x.chat_id = p_chat and x.id > cm.from_id and app.alive(x.expires_at)
      and (p_before is null or x.id < p_before)
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.id desc limit least(greatest(p_limit,1),200)) m),'[]'::jsonb);
end $$;

create or replace function public.sync(p_rev bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); r jsonb; begin
  select coalesce(jsonb_agg(app.msg_json(m) order by m.rev),'[]'::jsonb) into r from (
    select x.* from app.messages x join app.chat_members cm on cm.chat_id = x.chat_id and cm.user_id = u
    where x.rev > p_rev and x.id > cm.from_id and app.alive(x.expires_at)
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.rev limit 501) m;
  return jsonb_build_object('messages',r,'more',jsonb_array_length(r) > 500);
end $$;

-- Searching everywhere leaves locked chats out.
create or replace function public.search_messages(p_q text, p_chat uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); q text := '%' || replace(replace(replace(btrim(p_q),'\','\\'),'%','\%'),'_','\_') || '%'; begin
  if char_length(btrim(p_q)) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(app.msg_json(m) order by m.id desc) from (
    select x.* from app.messages x join app.chat_members cm on cm.chat_id = x.chat_id and cm.user_id = u
    where x.id > cm.from_id and x.deleted_at is null and app.alive(x.expires_at) and x.kind <> 'system' and case when p_chat is null then not cm.locked else x.chat_id = p_chat end
      and (x.body ilike q or (x.file->>'name' ilike q and not app.once(x.file)))
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u)
    order by x.id desc limit 60) m),'[]'::jsonb);
end $$;

create or replace function public.send_message(p_chat uuid, p_client uuid, p_kind text, p_body text default '', p_file jsonb default null,
  p_reply bigint default null, p_fwd boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); cm app.chat_members := app.need_member(p_chat,u); c app.chats; m app.messages; j jsonb; begin
  select * into c from app.chats where id = p_chat;
  if c.announce and cm.role <> 'admin' then raise exception 'admins_only' using errcode = '42501'; end if;
  if p_kind not in ('text','image','video','audio','file','location','contact','poll','event') then raise exception 'bad_kind'; end if;
  if p_kind = 'text' and btrim(coalesce(p_body,'')) = '' then raise exception 'empty'; end if;
  if p_kind in ('image','video','audio','file') and coalesce(p_file->>'id','') !~ '^[A-Za-z0-9_-]{20,64}$' then raise exception 'bad_file'; end if;
  if p_kind not in ('image','video','audio') or (select count(*) from app.chat_members where chat_id = p_chat) < 2 then p_file := p_file - 'once'; end if;
  if p_kind in ('location','contact','poll','event') and not coalesce(app.good_card(p_kind,coalesce(p_body,''),p_file - 'id'),false) then raise exception 'bad_card'; end if;
  if (select count(*) from app.messages where sender = u and created_at > now() - interval '10 seconds') > 40 then
    raise exception 'slow_down'; end if;
  if p_reply is not null and not exists (select 1 from app.messages where id = p_reply and chat_id = p_chat) then p_reply := null; end if;
  insert into app.messages(chat_id,sender,client_id,kind,body,file,reply_to,forwarded,expires_at)
    values (p_chat,u,p_client,p_kind,coalesce(p_body,''),case when p_kind='text' then app.good_link(p_body,p_file) when p_kind in ('location','contact','poll','event') then p_file - 'id' else p_file end,p_reply,coalesce(p_fwd,false),
      case when c.ttl > 0 then now() + make_interval(secs => c.ttl) when app.once(p_file) then now() + interval '14 days' end)
    on conflict (sender,client_id) do nothing returning * into m;
  if m.id is null then   -- a retry of something that already arrived
    select * into m from app.messages where sender = u and client_id = p_client;
    return app.msg_json(m);
  end if;
  update app.chat_members set read_id = greatest(read_id,m.id), delivered_id = greatest(delivered_id,m.id), marked = false where chat_id = p_chat and user_id = u;
  j := app.msg_json(m);
  perform app.tell(app.people(p_chat),'msg',j);
  return j;
end $$;

-- Opens a view-once photo, video or voice message. After the last person has opened it, its address is gone for good.
create function public.open_once(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; done boolean; begin
  select * into m from app.messages where id = p_id and deleted_at is null and app.once(file) and app.alive(expires_at) for update;
  if not found or m.sender = u or m.id <= (app.need_member(m.chat_id,u)).from_id then raise exception 'gone'; end if;
  insert into app.opened values (p_id,u) on conflict do nothing;
  if not found or not (m.file ? 'id') then raise exception 'already_opened'; end if;
  done := not exists (select 1 from app.chat_members x where x.chat_id = m.chat_id and x.user_id is distinct from m.sender and not exists (select 1 from app.opened o where o.message_id = p_id and o.user_id = x.user_id));
  if done then update app.messages set file = file - 'id' where id = p_id; end if;
  perform app.touch(p_id);
  return jsonb_build_object('file',m.file,'last',done);
end $$;

create or replace function public.mark(p_chat uuid default null, p_read bigint default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); r record; top bigint; p uuid; v bigint; c app.chats; begin
  for r in select cm.chat_id, cm.read_id, cm.delivered_id, cm.marked,
      coalesce((select max(id) from app.messages where chat_id = cm.chat_id),0) as last_id
    from app.chat_members cm where cm.user_id = u and (p_chat is null or cm.chat_id = p_chat)
  loop
    top := least(coalesce(p_read,0), r.last_id);
    if r.last_id > r.delivered_id or (p_chat is not null and top > r.read_id) then
      v := case when p_chat is null then r.read_id else greatest(r.read_id, top) end;
      update app.chat_members set delivered_id = greatest(delivered_id, r.last_id), read_id = greatest(read_id, v) where chat_id = r.chat_id and user_id = u;
      foreach p in array app.people(r.chat_id) loop
        perform app.tell(array[p],'tick',jsonb_build_object('chat',r.chat_id,'u',u,'got',greatest(r.delivered_id,r.last_id),'read',case when app.no_read(u,p) then 0 else v end));
      end loop;
    end if;
    if p_chat is not null and r.marked then
      update app.chat_members set marked = false where chat_id = r.chat_id and user_id = u;
      select * into c from app.chats where id = r.chat_id; perform app.tell(array[u],'chat',app.chat_json(c,u));
    end if;
  end loop;
end $$;

-- "Last seen" works both ways: who hides it can't see it.
create or replace function public.presence(p_chat uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); hid boolean; begin
  update app.members set last_seen = now() where id = u returning hide_seen into hid;
  if p_chat is null then return '{}'::jsonb; end if;
  perform app.need_member(p_chat,u);
  return coalesce((select jsonb_object_agg(m.id, app.ms(m.last_seen)) from app.chat_members c join app.members m on m.id = c.user_id
    where c.chat_id = p_chat and m.id <> u and not m.hide_seen and not hid),'{}'::jsonb) || jsonb_build_object('now',app.ms(now()));
end $$;

-- ------------------------------------------------------- your own settings
create function app.tell_self(c uuid, u uuid) returns void language plpgsql set search_path = '' as $$
declare r app.chats; begin select * into r from app.chats where id = c; perform app.tell(array[u],'chat',app.chat_json(r,u)); end $$;

create function public.chat_set(p_chats uuid[], p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c uuid; begin
  if jsonb_typeof(p) <> 'object' or coalesce(array_length(p_chats,1),0) > 200 then raise exception 'bad_request'; end if;
  foreach c in array p_chats loop
    perform app.need_member(c,u);
    update app.chat_members set muted = coalesce((p->>'muted')::boolean,muted), pinned = coalesce((p->>'pinned')::boolean,pinned), archived = coalesce((p->>'archived')::boolean,archived),
      fav = coalesce((p->>'fav')::boolean,fav), marked = coalesce((p->>'marked')::boolean,marked), locked = coalesce((p->>'locked')::boolean,locked),
      look = case when jsonb_typeof(p->'look') = 'object' then p->'look' else look end where chat_id = c and user_id = u;
    perform app.tell_self(c,u);
  end loop;
end $$;

create function public.save_prefs(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); r jsonb; begin
  if jsonb_typeof(p) <> 'object' then raise exception 'bad_request'; end if;
  update app.members set prefs = jsonb_strip_nulls(prefs || p) where id = u returning prefs into r;
  perform app.tell(array[u],'prefs',r);
  return r;
end $$;

create function public.save_privacy(p_seen boolean, p_read boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.members set hide_seen = not p_seen, hide_read = not p_read where id = u;
  perform app.tell(array[u],'privacy',jsonb_build_object('seen',p_seen,'read',p_read));
end $$;

create function public.star(p_ids bigint[], p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  if coalesce(array_length(p_ids,1),0) > 200 then raise exception 'too_many'; end if;
  if p_on then
    insert into app.stars(user_id,message_id) select u, m.id from app.messages m join app.chat_members cm on cm.chat_id = m.chat_id and cm.user_id = u
      where m.id = any(p_ids) and m.id > cm.from_id and m.deleted_at is null and m.kind <> 'system' on conflict do nothing;
  else delete from app.stars where user_id = u and message_id = any(p_ids); end if;
  perform app.tell(array[u],'stars',jsonb_build_object('ids',to_jsonb(p_ids),'on',p_on));
end $$;

create function public.list_stars() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  return coalesce((select jsonb_agg(app.msg_json(m) order by m.id desc) from (select x.* from app.stars s join app.messages x on x.id = s.message_id
    join app.chat_members cm on cm.chat_id = x.chat_id and cm.user_id = u
    where s.user_id = u and not cm.locked and x.id > cm.from_id and x.deleted_at is null and app.alive(x.expires_at)
      and not exists (select 1 from app.hidden h where h.message_id = x.id and h.user_id = u) order by x.id desc limit 300) m),'[]'::jsonb);
end $$;

-- ------------------------------------------------------ for the whole chat
create function public.pin_message(p_id bigint, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; cm app.chat_members; begin
  select * into m from app.messages where id = p_id and deleted_at is null and kind <> 'system' and app.alive(expires_at);
  if not found then raise exception 'gone'; end if;
  cm := app.need_member(m.chat_id,u);
  if m.id <= cm.from_id then raise exception 'gone'; end if;
  if cm.role <> 'admin' and (select announce from app.chats where id = m.chat_id) then raise exception 'admins_only' using errcode = '42501'; end if;
  if p_on then
    insert into app.pins(message_id,chat_id,by_user) values (p_id,m.chat_id,u) on conflict do nothing;
    if found then perform app.sys(m.chat_id,u,'pinned'); end if;
    delete from app.pins where chat_id = m.chat_id and message_id in (select message_id from app.pins where chat_id = m.chat_id order by at desc offset 3);
  else delete from app.pins where message_id = p_id; end if;
  perform app.tell_chat(m.chat_id);
end $$;

create function public.set_ttl(p_chat uuid, p_secs int) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  select * into c from app.chats where id = p_chat;
  if c.kind = 'group' then perform app.need_admin(p_chat,u); else perform app.need_member(p_chat,u); end if;
  if c.ttl = p_secs then return; end if;
  update app.chats set ttl = p_secs where id = p_chat;
  perform app.sys(p_chat,u,'ttl:' || p_secs);
  perform app.tell_chat(p_chat);
end $$;

create function public.group_set(p_chat uuid, p_about text, p_announce boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  perform app.need_admin(p_chat,u);
  select * into c from app.chats where id = p_chat;
  update app.chats set about = btrim(coalesce(p_about,'')), announce = coalesce(p_announce,false) where id = p_chat;
  if c.announce is distinct from coalesce(p_announce,false) then perform app.sys(p_chat,u,case when p_announce then 'announce' else 'open' end); end if;
  if c.about <> btrim(coalesce(p_about,'')) then perform app.sys(p_chat,u,'about'); end if;
  perform app.tell_chat(p_chat);
end $$;

create or replace function public.boot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.members set last_seen = now() where id = u;
  perform app.purge();
  perform app.call_tidy(x.chat_id) from app.chat_members x where x.user_id = u;
  return jsonb_build_object(
    'me',u,'now',app.ms(now()),'v',3,
    'rev',(select last_value from app.rev_seq),
    'vapid',(select v from app.config where k='vapid_public'),
    'prefs',(select prefs from app.members where id = u),
    'privacy',(select jsonb_build_object('seen',not hide_seen,'read',not hide_read) from app.members where id = u),
    'stars',coalesce((select jsonb_agg(s.message_id) from app.stars s where s.user_id = u),'[]'::jsonb),
    'members',(select jsonb_agg(app.member_json(m) order by m.name) from app.members m),
    'ringing',(select app.msg_json(m) from app.messages m join app.chat_members x on x.chat_id = m.chat_id and x.user_id = u
      where m.kind = 'call' and m.deleted_at is null and m.id > x.from_id and m.created_at > now() - interval '50 seconds' and m.file->>'state' = 'ringing'
        and not (m.file->'in' ? u::text) and not (m.file->'no' ? u::text) order by m.id desc limit 1),
    'chats',coalesce((select jsonb_agg(app.chat_json(c,u)) from app.chats c join app.chat_members x on x.chat_id=c.id where x.user_id=u),'[]'::jsonb));
end $$;

-- "quiet" devices belong to people who locked this chat: their notification says nothing about it.
create or replace function public.svc_push(p_message bigint, p_caller uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chat',m.chat_id,'title',case when c.kind='group' then c.name else s.name end,
    'from',case when c.kind='group' then s.name end,'kind',m.kind,'body',left(m.body,180),'fname',case when not app.once(m.file) then m.file->>'name' end,
    'state',case when m.kind='call' then m.file->>'state' end,'video',case when m.kind='call' then (m.file->>'video')::boolean end,
    'subs',coalesce((select jsonb_agg(jsonb_build_object('endpoint',p.endpoint,'p256dh',p.p256dh,'auth',p.auth,'quiet',x.locked))
       from app.push_subs p join app.chat_members x on x.user_id = p.user_id and x.chat_id = m.chat_id
       where p.user_id <> p_caller and ((not x.muted and not x.archived) or m.kind = 'call') and x.read_id < m.id
         and not (m.kind = 'call' and ((m.file->'in') ? p.user_id::text or (m.file->'no') ? p.user_id::text))),'[]'::jsonb))
  from app.messages m join app.chats c on c.id = m.chat_id join app.members s on s.id = m.sender
  where m.id = p_message and m.sender = p_caller and m.deleted_at is null and m.created_at > now() - interval '5 minutes' $$;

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
