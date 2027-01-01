-- Calls that ring, polls, events, places, contacts, and deleting an account.

alter table app.messages drop constraint messages_kind_check;
alter table app.messages add constraint messages_kind_check check (kind in ('text','image','video','audio','file','system','call','location','contact','poll','event'));

create index messages_calls on app.messages(chat_id, id desc) where kind = 'call';

-- Poll votes, and answers to events (0 going, 1 maybe, 2 can't).
create table app.votes (
  message_id bigint not null references app.messages(id) on delete cascade,
  user_id uuid not null references app.members(id) on delete cascade,
  choice smallint[] not null,
  primary key (message_id, user_id)
);
create index on app.votes(user_id);
alter table app.votes enable row level security;

create or replace function app.msg_json(m app.messages) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',m.id,'chat',m.chat_id,'sender',coalesce(m.sender::text,''),'cid',m.client_id,'kind',m.kind,
    'body',case when m.deleted_at is null then m.body else '' end,
    'file',case when m.deleted_at is null then m.file end,
    'reply',(select jsonb_build_object('id',r.id,'sender',coalesce(r.sender::text,''),'kind',r.kind,
        'body',case when r.deleted_at is null then left(r.body,160) else '' end,
        'deleted',r.deleted_at is not null,
        'fname',case when r.deleted_at is null then r.file->>'name' end,
        'dur',case when r.deleted_at is null and r.kind = 'audio' then r.file->'dur' end)
      from app.messages r where r.id = m.reply_to),
    'fwd',m.forwarded,'at',app.ms(m.created_at),'edited',m.edited_at is not null,
    'deleted',m.deleted_at is not null,'rev',m.rev,
    'votes',case when m.kind in ('poll','event') and m.deleted_at is null then coalesce((select jsonb_agg(jsonb_build_object('u',v.user_id,'c',to_jsonb(v.choice)) order by v.user_id)
      from app.votes v where v.message_id = m.id),'[]'::jsonb) else '[]'::jsonb end,
    'reactions',case when m.deleted_at is null then coalesce((select jsonb_agg(jsonb_build_object('u',x.user_id,'e',x.emoji) order by x.user_id)
      from app.reactions x where x.message_id = m.id),'[]'::jsonb) else '[]'::jsonb end) $$;

-- "self" marks the notes to yourself. A call only counts as unread when it was missed.
create or replace function app.chat_json(c app.chats, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',c.id,'kind',c.kind,'name',c.name,'avatar',c.avatar,'created',app.ms(c.created_at),
    'self',coalesce(c.direct_key = u::text || ':' || u::text, false),
    'muted',me.muted,'pinned',me.pinned,
    'members',(select jsonb_agg(jsonb_build_object('u',x.user_id,'role',x.role,'read',x.read_id,'got',x.delivered_id) order by x.joined_at, x.user_id)
       from app.chat_members x where x.chat_id = c.id),
    'last',(select app.msg_json(m) from app.messages m where m.chat_id = c.id and m.id > me.from_id
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)
       order by m.id desc limit 1),
    'unread',(select count(*) from app.messages m where m.chat_id = c.id and m.id > greatest(me.read_id, me.from_id)
       and m.sender is distinct from u and m.kind <> 'system' and m.deleted_at is null and (m.kind <> 'call' or m.file->>'state' = 'missed')
       and not exists (select 1 from app.hidden h where h.message_id = m.id and h.user_id = u)))
  from app.chat_members me where me.chat_id = c.id and me.user_id = u $$;

-- The rules for the new kinds of message.
create function app.good_card(k text, b text, f jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if f is null or jsonb_typeof(f) <> 'object' then return false; end if;
  if k = 'location' then
    return jsonb_typeof(f->'lat') = 'number' and jsonb_typeof(f->'lng') = 'number' and abs((f->>'lat')::numeric) <= 90 and abs((f->>'lng')::numeric) <= 180;
  elsif k = 'contact' then
    return btrim(b) <> '' and char_length(b) <= 100 and (coalesce(f->>'user','') ~ '^[0-9a-f-]{36}$' or
      (jsonb_typeof(f->'tel') = 'array' and jsonb_array_length(f->'tel') between 1 and 6 and not exists (select 1 from jsonb_array_elements(f->'tel') t where jsonb_typeof(t) <> 'string' or t #>> '{}' !~ '^[0-9+*#() ./-]{2,40}$')));
  elsif k = 'poll' then
    return btrim(b) <> '' and char_length(b) <= 300 and jsonb_typeof(f->'opts') = 'array' and jsonb_array_length(f->'opts') between 2 and 12
      and not exists (select 1 from jsonb_array_elements(f->'opts') t where jsonb_typeof(t) <> 'string' or char_length(btrim(t #>> '{}')) not between 1 and 100);
  elsif k = 'event' then
    return btrim(b) <> '' and char_length(b) <= 100 and jsonb_typeof(f->'start') = 'number' and (f->>'start')::numeric between 0 and 9999999999999
      and char_length(coalesce(f->>'place','')) <= 200 and char_length(coalesce(f->>'note','')) <= 1000;
  end if;
  return false;
end $$;

create or replace function public.send_message(p_chat uuid, p_client uuid, p_kind text, p_body text default '', p_file jsonb default null,
  p_reply bigint default null, p_fwd boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; j jsonb; begin
  perform app.need_member(p_chat,u);
  if p_kind not in ('text','image','video','audio','file','location','contact','poll','event') then raise exception 'bad_kind'; end if;
  if p_kind = 'text' and btrim(coalesce(p_body,'')) = '' then raise exception 'empty'; end if;
  if p_kind in ('image','video','audio','file') and coalesce(p_file->>'id','') !~ '^[A-Za-z0-9_-]{20,64}$' then raise exception 'bad_file'; end if;
  if p_kind in ('location','contact','poll','event') and not coalesce(app.good_card(p_kind,coalesce(p_body,''),p_file - 'id'),false) then raise exception 'bad_card'; end if;
  if (select count(*) from app.messages where sender = u and created_at > now() - interval '10 seconds') > 40 then
    raise exception 'slow_down'; end if;
  if p_reply is not null and not exists (select 1 from app.messages where id = p_reply and chat_id = p_chat) then p_reply := null; end if;
  insert into app.messages(chat_id,sender,client_id,kind,body,file,reply_to,forwarded)
    values (p_chat,u,p_client,p_kind,coalesce(p_body,''),case when p_kind='text' then null when p_kind in ('location','contact','poll','event') then p_file - 'id' else p_file end,p_reply,coalesce(p_fwd,false))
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

create or replace function public.edit_message(p_id bigint, p_body text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; begin
  select * into m from app.messages where id = p_id and sender = u and deleted_at is null and kind in ('text','image','video','audio','file');
  if not found then raise exception 'not_yours' using errcode='42501'; end if;
  perform app.need_member(m.chat_id,u);
  if m.created_at < now() - interval '1 hour' then raise exception 'too_late'; end if;
  if m.kind = 'text' and btrim(coalesce(p_body,'')) = '' then raise exception 'empty'; end if;
  update app.messages set body = coalesce(p_body,''), edited_at = now() where id = p_id;
  return app.touch(p_id);
end $$;

-- An empty list takes the vote back.
create function public.vote(p_id bigint, p_choice int[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; n int; c int[]; begin
  select * into m from app.messages where id = p_id and deleted_at is null and kind in ('poll','event');
  if not found then raise exception 'gone'; end if;
  if m.id <= (app.need_member(m.chat_id,u)).from_id then raise exception 'gone'; end if;
  n := case when m.kind = 'poll' then jsonb_array_length(m.file->'opts') else 3 end;
  select coalesce(array_agg(distinct x order by x),'{}') into c from unnest(p_choice) x where x >= 0 and x < n;
  if cardinality(c) > 1 and not (m.kind = 'poll' and coalesce((m.file->>'multi')::boolean,false)) then c := c[1:1]; end if;
  if cardinality(c) = 0 then delete from app.votes where message_id = p_id and user_id = u;
  else insert into app.votes values (p_id,u,c) on conflict (message_id,user_id) do update set choice = excluded.choice; end if;
  return app.touch(p_id);
end $$;

-- ---------------------------------------------------------------- calls
-- A call is a message whose state changes: ringing, live, ended, missed or declined.
create function app.call_set(mid bigint, patch jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare j jsonb; c uuid; begin
  update app.messages set file = file || patch where id = mid returning chat_id into c;
  j := app.touch(mid);
  perform app.tell_chat(c);
  return j;
end $$;

-- Calls nobody picked up, for example because the caller's phone went off.
create function app.call_tidy(c uuid) returns void language plpgsql set search_path = '' as $$
declare r record; begin
  for r in select id from app.messages where chat_id = c and kind = 'call' and deleted_at is null and file->>'state' = 'ringing' and created_at < now() - interval '60 seconds' and created_at > now() - interval '30 days' for update skip locked
  loop perform app.call_set(r.id,'{"state":"missed"}'); end loop;
  for r in select id from app.messages where chat_id = c and kind = 'call' and deleted_at is null and file->>'state' = 'live' and created_at < now() - interval '12 hours' for update skip locked
  loop perform app.call_set(r.id,'{"state":"ended"}'); end loop;
end $$;

-- Starts ringing. If the other side is already calling, you get their call instead.
create function public.call_start(p_chat uuid, p_client uuid, p_room text, p_video boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages; j jsonb; begin
  perform app.need_member(p_chat,u);
  if p_room !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'bad_card'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_chat::text,7));
  perform app.call_tidy(p_chat);
  if (select count(*) from app.chat_members where chat_id = p_chat) < 2 then raise exception 'nobody'; end if;
  select * into m from app.messages where chat_id = p_chat and kind = 'call' and deleted_at is null and file->>'state' in ('ringing','live') and created_at > now() - interval '12 hours' order by id desc limit 1;
  if found then return app.msg_json(m); end if;
  if (select count(*) from app.messages where sender = u and kind = 'call' and created_at > now() - interval '1 minute') > 8 then raise exception 'slow_down'; end if;
  insert into app.messages(chat_id,sender,client_id,kind,file) values (p_chat,u,p_client,'call',
    jsonb_build_object('room',p_room,'video',coalesce(p_video,false),'state','ringing','in',jsonb_build_array(u),'no','[]'::jsonb)) returning * into m;
  update app.chat_members set read_id = greatest(read_id,m.id), delivered_id = greatest(delivered_id,m.id) where chat_id = p_chat and user_id = u;
  j := app.msg_json(m);
  perform app.tell(app.people(p_chat),'msg',j);
  return j;
end $$;

create function app.call_get(mid bigint, u uuid) returns app.messages language plpgsql set search_path = '' as $$
declare m app.messages; begin
  select * into m from app.messages where id = mid and kind = 'call' and deleted_at is null for update;
  if not found then raise exception 'gone'; end if;
  if m.id <= (app.need_member(m.chat_id,u)).from_id then raise exception 'gone'; end if;
  return m;
end $$;

create function public.call_answer(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages := app.call_get(p_id,u); begin
  if m.file->>'state' not in ('ringing','live') then raise exception 'call_over'; end if;
  if m.file->'in' ? u::text then return app.msg_json(m); end if;
  return app.call_set(p_id, jsonb_build_object('state','live','in',(m.file->'in') || to_jsonb(u),'t0',coalesce(m.file->'t0',to_jsonb(app.ms(now())))));
end $$;

create function public.call_decline(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages := app.call_get(p_id,u); x jsonb; begin
  if m.file->>'state' <> 'ringing' or m.file->'in' ? u::text or m.file->'no' ? u::text then return app.msg_json(m); end if;
  x := (m.file->'no') || to_jsonb(u);
  return app.call_set(p_id, jsonb_build_object('no',x,'state',
    case when jsonb_array_length(x) >= (select count(*) from app.chat_members where chat_id = m.chat_id) - 1 then 'declined' else 'ringing' end));
end $$;

-- The last person hangs up, or the caller stops ringing.
create function public.call_end(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.messages := app.call_get(p_id,u); begin
  if not (m.file->'in' ? u::text) and m.created_at > now() - interval '60 seconds' then return app.msg_json(m); end if;
  if m.file->>'state' = 'ringing' then return app.call_set(p_id,'{"state":"missed"}'); end if;
  if m.file->>'state' <> 'live' then return app.msg_json(m); end if;
  return app.call_set(p_id, jsonb_build_object('state','ended','dur',greatest(0,round((app.ms(now()) - (m.file->>'t0')::bigint) / 1000.0))));
end $$;

create or replace function public.boot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  update app.members set last_seen = now() where id = u;
  perform app.call_tidy(x.chat_id) from app.chat_members x where x.user_id = u;
  return jsonb_build_object(
    'me',u,'now',app.ms(now()),
    'rev',(select last_value from app.rev_seq),
    'vapid',(select v from app.config where k='vapid_public'),
    'members',(select jsonb_agg(app.member_json(m) order by m.name) from app.members m),
    'ringing',(select app.msg_json(m) from app.messages m join app.chat_members x on x.chat_id = m.chat_id and x.user_id = u
      where m.kind = 'call' and m.deleted_at is null and m.id > x.from_id and m.created_at > now() - interval '50 seconds' and m.file->>'state' = 'ringing'
        and not (m.file->'in' ? u::text) and not (m.file->'no' ? u::text) order by m.id desc limit 1),
    'chats',coalesce((select jsonb_agg(app.chat_json(c,u)) from app.chats c join app.chat_members x on x.chat_id=c.id where x.user_id=u),'[]'::jsonb));
end $$;

-- Calls ring even in muted chats. Everything else stays quiet there.
create or replace function public.svc_push(p_message bigint, p_caller uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chat',m.chat_id,'title',case when c.kind='group' then c.name else s.name end,
    'from',case when c.kind='group' then s.name end,'kind',m.kind,'body',left(m.body,180),'fname',m.file->>'name',
    'state',case when m.kind='call' then m.file->>'state' end,'video',case when m.kind='call' then (m.file->>'video')::boolean end,
    'subs',coalesce((select jsonb_agg(jsonb_build_object('endpoint',p.endpoint,'p256dh',p.p256dh,'auth',p.auth))
       from app.push_subs p join app.chat_members x on x.user_id = p.user_id and x.chat_id = m.chat_id
       where p.user_id <> p_caller and (not x.muted or m.kind = 'call') and x.read_id < m.id
         and not (m.kind = 'call' and ((m.file->'in') ? p.user_id::text or (m.file->'no') ? p.user_id::text))),'[]'::jsonb))
  from app.messages m join app.chats c on c.id = m.chat_id join app.members s on s.id = m.sender
  where m.id = p_message and m.sender = p_caller and m.deleted_at is null and m.created_at > now() - interval '5 minutes' $$;

-- ---------------------------------------------------- deleting an account
-- p_wipe also removes everything they wrote. Returns the files that must stay, because someone still uses them.
create function public.delete_member(p_user uuid, p_wipe boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); m app.members; c uuid; g uuid[]; keep jsonb; begin
  if p_user = u then raise exception 'not_yourself'; end if;
  select * into m from app.members where id = p_user;
  if not found then raise exception 'no_such_person'; end if;
  perform app.tell(array[p_user],'kicked','{}'::jsonb);
  select coalesce(array_agg(x.chat_id),'{}') into g from app.chat_members x join app.chats k on k.id = x.chat_id where x.user_id = p_user and k.kind = 'group';
  if p_wipe then
    delete from app.reactions where message_id in (select id from app.messages where sender = p_user);
    delete from app.messages where sender = p_user;
  end if;
  delete from auth.users where id = p_user;   -- takes the member, sign-ins, votes and reactions with it
  delete from app.chats k where not exists (select 1 from app.chat_members x where x.chat_id = k.id);
  if p_wipe then delete from app.chats k where k.kind = 'direct' and k.direct_key like '%' || p_user::text || '%' and not exists (select 1 from app.messages x where x.chat_id = k.id); end if;
  foreach c in array g loop
    if not exists (select 1 from app.chats where id = c) then continue; end if;
    if not exists (select 1 from app.chat_members where chat_id = c and role = 'admin') then
      update app.chat_members set role = 'admin' where chat_id = c and user_id = (select user_id from app.chat_members where chat_id = c order by joined_at, user_id limit 1);
    end if;
    perform app.sys(c,null,'deleted:' || m.name);
  end loop;
  perform app.tell(array(select id from app.members where not disabled),'refresh',jsonb_build_object('wipe',p_wipe));
  select coalesce(jsonb_agg(distinct x.f),'[]'::jsonb) into keep from (
    select file->>'id' f from app.messages where file ? 'id'
    union select avatar from app.chats where avatar is not null
    union select avatar from app.members where avatar is not null) x;
  return jsonb_build_object('keep',keep);
end $$;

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
