-- Private circles (who can see whom), two-step verification, devices and an activity log.

-- ------------------------------------------------------------- who is asking
create function app.claims() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function app.sid() returns uuid language sql stable set search_path = '' as $$ select nullif(app.claims()->>'session_id','')::uuid $$;
create function app.has_factor(u uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors where user_id = u and status = 'verified') $$;
-- When the code was typed in this session, if it was.
create function app.code_at() returns timestamptz language sql stable set search_path = '' as $$
  select case when app.claims()->>'aal' = 'aal2' then (select to_timestamp(max((x->>'timestamp')::bigint))
    from jsonb_array_elements(case when jsonb_typeof(app.claims()->'amr') = 'array' then app.claims()->'amr' else '[]'::jsonb end) x where x->>'method' = 'totp') end $$;
-- The same question for live updates: a signed-out device or a missing code hears nothing.
create function app.ok(u uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select u is not null and exists (select 1 from app.members where id = u and not disabled)
    and (app.sid() is null or exists (select 1 from auth.sessions where id = app.sid() and user_id = u))
    and (app.claims()->>'aal' = 'aal2' or not app.has_factor(u)) $$;

create or replace function app.me() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); begin
  if u is null or not exists (select 1 from app.members where id = u and not disabled) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if app.sid() is not null and not exists (select 1 from auth.sessions where id = app.sid() and user_id = u) then raise exception 'signed_out' using errcode = '42501'; end if;
  if coalesce(app.claims()->>'aal','') <> 'aal2' and app.has_factor(u) then raise exception 'need_code' using errcode = '42501'; end if;
  return u;
end $$;

-- ------------------------------------------------------------------ circles
create table app.circles (id uuid primary key default gen_random_uuid(), name text not null check (char_length(name) between 1 and 30), created_at timestamptz not null default now());
create unique index circles_name on app.circles(lower(name));
create table app.circle_members (circle_id uuid not null references app.circles(id) on delete cascade, user_id uuid not null references app.members(id) on delete cascade, primary key (circle_id, user_id));
create index on app.circle_members(user_id);
alter table app.members add column perms text[] not null default '{}' check (perms <@ array['invite','pause']);
alter table app.invites add column circles uuid[] not null default '{}';

create table app.log (id bigint generated always as identity primary key, at timestamptz not null default now(), who uuid references app.members(id) on delete set null, act text not null, about uuid, note text not null default '' check (char_length(note) <= 200));
create index on app.log(who);
create table app.signins (session_id uuid primary key, user_id uuid not null references app.members(id) on delete cascade, agent text not null default '', at timestamptz not null default now(), told boolean not null default false);
create index on app.signins(user_id, at desc);
create table app.recovery (user_id uuid not null references app.members(id) on delete cascade, code_hash text not null, primary key (user_id, code_hash));
create table app.tries (user_id uuid not null references app.members(id) on delete cascade, at timestamptz not null default now());
create index on app.tries(user_id, at);
alter table app.push_subs add column session_id uuid;
alter table app.circles enable row level security; alter table app.circle_members enable row level security; alter table app.log enable row level security;
alter table app.signins enable row level security; alter table app.recovery enable row level security; alter table app.tries enable row level security;

-- Everyone who is here already starts in Family. Nobody is announced as a new sign-in because of this update.
insert into app.circles(name, created_at) values ('Family',now()), ('Friends',now() + interval '1 second'), ('Colleagues',now() + interval '2 seconds'), ('Business',now() + interval '3 seconds');
insert into app.circle_members select (select id from app.circles where name = 'Family'), id from app.members where not is_owner;
insert into app.signins(session_id,user_id,agent,at,told) select s.id, s.user_id, left(coalesce(s.user_agent,''),300), coalesce(s.created_at,now()), true from auth.sessions s join app.members m on m.id = s.user_id;

-- The one rule everything below is built on. The person who manages Hearth knows everyone, and everyone knows them.
create function app.sees(a uuid, b uuid) returns boolean language sql stable set search_path = '' as $$
  select a = b or exists (select 1 from app.members where id in (a,b) and is_owner)
    or exists (select 1 from app.circle_members x join app.circle_members y on y.circle_id = x.circle_id where x.user_id = a and y.user_id = b) $$;
-- A chat is open when everybody in it may see everybody else.
create function app.chat_open(c uuid) returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from app.chat_members x join app.chat_members y on y.chat_id = x.chat_id and y.user_id > x.user_id where x.chat_id = c and not app.sees(x.user_id,y.user_id)) $$;
create function app.note(a text, about uuid default null, n text default '') returns void language sql set search_path = '' as $$
  insert into app.log(who,act,about,note) values (auth.uid(),a,about,left(coalesce(n,''),200)) $$;

-- What u may know about m: everything, or only the name if they still share an old chat.
create function app.member_for(m app.members, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select case when app.sees(u,m.id) then app.member_json(m)
      || case when (select is_owner from app.members where id = u) then jsonb_build_object('circles',(select coalesce(jsonb_agg(circle_id),'[]'::jsonb) from app.circle_members where user_id = m.id),'perms',to_jsonb(m.perms),'code',app.has_factor(m.id))
              when m.id = u then jsonb_build_object('perms',to_jsonb(m.perms),'code',app.has_factor(u)) else '{}'::jsonb end
    else jsonb_build_object('id',m.id,'username','','name',m.name,'about','','avatar',null,'owner',false,'disabled',false,'out',true) end $$;
create function app.tell_member(who uuid) returns void language plpgsql set search_path = '' as $$
declare m app.members; x uuid; begin
  select * into m from app.members where id = who;
  for x in select id from app.members where not disabled and app.sees(id,who) loop perform app.tell(array[x],'member',app.member_for(m,x)); end loop;
end $$;

-- These sit on the tables, so no function can forget them.
create function app.guard_chat() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.chat_members x where x.chat_id = new.chat_id and x.user_id <> new.user_id and not app.sees(x.user_id,new.user_id)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;
create trigger guard_chat after insert on app.chat_members for each row execute function app.guard_chat();

create function app.guard_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'system' or new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.body = old.body then return new; end if;
  if not app.chat_open(new.chat_id) then raise exception 'other_circle' using errcode = '42501'; end if;
  -- A contact card must not introduce people to each other who are kept apart.
  if new.kind = 'contact' and new.file ? 'user' and exists (select 1 from app.chat_members x where x.chat_id = new.chat_id and not app.sees(x.user_id,(new.file->>'user')::uuid)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;
create trigger guard_message before insert or update of body on app.messages for each row execute function app.guard_message();

create function app.guard_answer() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.chat_open((select chat_id from app.messages where id = new.message_id)) then raise exception 'other_circle' using errcode = '42501'; end if;
  return new;
end $$;
create trigger guard_reaction before insert or update on app.reactions for each row execute function app.guard_answer();
create trigger guard_vote before insert or update on app.votes for each row execute function app.guard_answer();
create trigger guard_pin before insert on app.pins for each row execute function app.guard_answer();

create or replace function public.typing(p_chat uuid, p_what text default 'typing') returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  perform app.need_member(p_chat,u);
  if not app.chat_open(p_chat) then return; end if;
  perform app.tell(array_remove(app.people(p_chat),u),'typing',jsonb_build_object('chat',p_chat,'u',u,'what',case when p_what='voice' then 'voice' else 'typing' end));
end $$;

create or replace function public.presence(p_chat uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); hid boolean; begin
  update app.members set last_seen = now() where id = u returning hide_seen into hid;
  if p_chat is null then return '{}'::jsonb; end if;
  perform app.need_member(p_chat,u);
  return coalesce((select jsonb_object_agg(m.id, app.ms(m.last_seen)) from app.chat_members c join app.members m on m.id = c.user_id
    where c.chat_id = p_chat and m.id <> u and not m.hide_seen and not hid and app.sees(u,m.id)),'{}'::jsonb) || jsonb_build_object('now',app.ms(now()));
end $$;

-- Someone from another circle does not exist, as far as anybody can tell.
create or replace function public.start_direct(p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); k text; c app.chats; begin
  if not exists (select 1 from app.members where id = p_user and not disabled) or not app.sees(u,p_user) then raise exception 'no_such_person'; end if;
  k := least(u::text,p_user::text) || ':' || greatest(u::text,p_user::text);
  insert into app.chats(kind,direct_key,created_by) values ('direct',k,u) on conflict (direct_key) do nothing;
  select * into c from app.chats where direct_key = k;
  insert into app.chat_members(chat_id,user_id) select c.id, x from unnest(array[u,p_user]) x group by x on conflict do nothing;
  if found then perform app.tell_chat(c.id); end if;
  return app.chat_json(c,u);
end $$;
create or replace function public.create_group(p_name text, p_users uuid[], p_avatar text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c app.chats; begin
  if coalesce(array_length(p_users,1),0) > 200 then raise exception 'too_many'; end if;
  insert into app.chats(kind,name,avatar,created_by) values ('group',btrim(p_name),p_avatar,u) returning * into c;
  insert into app.chat_members(chat_id,user_id,role) values (c.id,u,'admin');
  insert into app.chat_members(chat_id,user_id) select c.id,id from app.members where id = any(p_users) and id <> u and not disabled and app.sees(u,id);
  perform app.sys(c.id,u,'created');
  perform app.tell_chat(c.id);
  return app.chat_json(c,u);
end $$;
create or replace function public.add_members(p_chat uuid, p_users uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); top bigint; x uuid; begin
  perform app.need_admin(p_chat,u);
  select coalesce(max(id),0) into top from app.messages where chat_id = p_chat;
  for x in insert into app.chat_members(chat_id,user_id,from_id,read_id,delivered_id)
      select p_chat,id,top,top,top from app.members where id = any(p_users) and not disabled and app.sees(u,id) on conflict do nothing returning user_id
  loop perform app.sys(p_chat,u,'added:' || x::text); end loop;
  perform app.tell_chat(p_chat);
end $$;
create or replace function public.update_profile(p_name text, p_about text, p_avatar text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); m app.members; begin
  update app.members set name = btrim(p_name), about = btrim(coalesce(p_about,'')), avatar = p_avatar where id = u returning * into m;
  perform app.tell_member(u);
  return app.member_for(m,u);
end $$;

-- Files: the address alone is not enough. May this person open it?
create function public.file_ok(p_id text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  return exists (select 1 from app.messages m join app.chat_members c on c.chat_id = m.chat_id and c.user_id = u
      where m.file->>'id' = p_id and m.file is not null and m.deleted_at is null and app.alive(m.expires_at) and not app.once(m.file) and m.id > c.from_id)
    or exists (select 1 from app.members where avatar = p_id and app.sees(u,id))
    or exists (select 1 from app.chats c join app.chat_members x on x.chat_id = c.id and x.user_id = u where c.avatar = p_id)
    or exists (select 1 from app.members where id = u and prefs->>'wall' = 'own/' || p_id)
    or exists (select 1 from app.chat_members where user_id = u and look->>'w' = 'own/' || p_id);
end $$;

-- ------------------------------------------------------- the manager's tools
-- Every tool asks for two things: the right, and a code that was typed in the last 30 minutes.
create function app.need_code() returns void language plpgsql stable set search_path = '' as $$
begin
  if not app.has_factor(auth.uid()) then raise exception 'need_setup' using errcode = '42501'; end if;
  if app.code_at() is null or app.code_at() < now() - interval '30 minutes' then raise exception 'need_code_now' using errcode = '42501'; end if;
end $$;
create or replace function app.need_owner() returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := app.me(); begin
  if not (select is_owner from app.members where id = u) then raise exception 'not_owner' using errcode='42501'; end if;
  perform app.need_code(); return u;
end $$;
create function app.need_right(r text) returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := app.me(); begin
  if not (select is_owner or r = any(perms) from app.members where id = u) then raise exception 'not_owner' using errcode='42501'; end if;
  perform app.need_code(); return u;
end $$;
-- The file server asks this. "owner" is only true while the code is fresh.
create or replace function public.whoami() returns jsonb language sql stable security definer set search_path = '' as $$
  select app.member_json(m) || jsonb_build_object('owner', m.is_owner and coalesce(app.code_at() > now() - interval '30 minutes', false)) from app.members m where m.id = app.me() $$;
create function public.manage_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); m app.members; begin
  select * into m from app.members where id = u;
  return jsonb_build_object('can',m.is_owner or cardinality(m.perms) > 0,'setup',app.has_factor(u),'until',case when app.code_at() > now() - interval '30 minutes' then app.ms(app.code_at() + interval '30 minutes') end,
    'codes',(select count(*) from app.recovery where user_id = u));
end $$;

create function public.list_circles() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.need_right('invite'); begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'n',(select count(*) from app.circle_members where circle_id = c.id)) order by c.created_at)
    from app.circles c where (select is_owner from app.members where id = u) or exists (select 1 from app.circle_members where circle_id = c.id and user_id = u)),'[]'::jsonb);
end $$;
create function public.save_circle(p_id uuid, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin
  if exists (select 1 from app.circles where lower(name) = lower(btrim(p_name)) and id is distinct from p_id) then raise exception 'name_taken'; end if;
  if p_id is null then
    if (select count(*) from app.circles) >= 20 then raise exception 'too_many'; end if;
    insert into app.circles(name) values (btrim(p_name)); perform app.note('circle_new',null,p_name);
  else update app.circles set name = btrim(p_name) where id = p_id; perform app.note('circle_name',null,p_name); end if;
end $$;
create function public.delete_circle(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); n text; begin
  if exists (select 1 from app.circle_members where circle_id = p_id) then raise exception 'circle_not_empty'; end if;
  delete from app.circles where id = p_id returning name into n; perform app.note('circle_gone',null,n);
end $$;

create function app.sees_if(a uuid, b uuid, cs uuid[]) returns boolean language sql stable set search_path = '' as $$   -- a would be in the circles cs
  select exists (select 1 from app.members where id in (a,b) and is_owner) or exists (select 1 from app.circle_members where user_id = b and circle_id = any(cs)) $$;
-- What would happen, in numbers only: groups may be none of the manager's business.
create function public.circle_effect(p_user uuid, p_circles uuid[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin
  return jsonb_build_object(
    'groups',(select count(*) from app.chat_members x join app.chats c on c.id = x.chat_id and c.kind = 'group' where x.user_id = p_user and exists (select 1 from app.chat_members y where y.chat_id = c.id and y.user_id <> p_user and not app.sees_if(p_user,y.user_id,p_circles))),
    'chats',(select count(*) from app.chat_members x join app.chats c on c.id = x.chat_id and c.kind = 'direct' where x.user_id = p_user and exists (select 1 from app.chat_members y where y.chat_id = c.id and y.user_id <> p_user and app.sees(p_user,y.user_id) and not app.sees_if(p_user,y.user_id,p_circles))));
end $$;
-- Takes someone out of every group where they no longer know everybody.
create function app.leave_strangers(p_user uuid) returns void language plpgsql set search_path = '' as $$
declare g uuid; begin
  for g in select x.chat_id from app.chat_members x join app.chats c on c.id = x.chat_id and c.kind = 'group' where x.user_id = p_user
      and exists (select 1 from app.chat_members y where y.chat_id = c.id and not app.sees(p_user,y.user_id)) loop
    delete from app.chat_members where chat_id = g and user_id = p_user;
    perform app.tell(array[p_user],'gone',jsonb_build_object('chat',g));
    if not exists (select 1 from app.chat_members where chat_id = g) then delete from app.chats where id = g; continue; end if;
    if not exists (select 1 from app.chat_members where chat_id = g and role='admin') then
      update app.chat_members set role='admin' where chat_id = g and user_id = (select user_id from app.chat_members where chat_id = g order by joined_at, user_id limit 1); end if;
    perform app.sys(g,p_user,'left'); perform app.tell_chat(g);
  end loop;
end $$;
create function public.set_circles(p_user uuid, p_circles uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); before uuid[]; after uuid[]; begin
  if (select is_owner from app.members where id = p_user) is distinct from false then raise exception 'no_such_person'; end if;
  perform pg_advisory_xact_lock(7412);
  select coalesce(array_agg(id),'{}') into before from app.members where app.sees(p_user,id);
  delete from app.circle_members where user_id = p_user and circle_id <> all(p_circles);
  insert into app.circle_members select id, p_user from app.circles where id = any(p_circles) on conflict do nothing;
  perform app.leave_strangers(p_user);
  select coalesce(array_agg(id),'{}') into after from app.members where app.sees(p_user,id);
  perform app.note('circles',p_user,(select string_agg(c.name, ', ' order by c.created_at) from app.circle_members x join app.circles c on c.id = x.circle_id where x.user_id = p_user));
  perform app.tell(array(select distinct x from unnest(before || after) x join app.members m on m.id = x and not m.disabled),'refresh','{}'::jsonb);
end $$;
create function public.set_perms(p_user uuid, p_perms text[]) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin
  if p_user = u then raise exception 'not_yourself'; end if;
  update app.members set perms = array(select distinct x from unnest(p_perms) x) where id = p_user;
  perform app.note('rights',p_user,array_to_string(p_perms,', ')); perform app.tell_member(p_user);
end $$;

drop function public.create_invite(int, int, text);
create function public.create_invite(p_uses int, p_days int, p_note text default '', p_circles uuid[] default '{}') returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_right('invite'); boss boolean := (select is_owner from app.members where id = u); code text := replace(gen_random_uuid()::text,'-',''); cs uuid[]; begin
  select coalesce(array_agg(id),'{}') into cs from app.circles where id = any(p_circles) and (boss or exists (select 1 from app.circle_members where circle_id = id and user_id = u));
  if not boss and cardinality(cs) = 0 then raise exception 'pick_circle'; end if;
  insert into app.invites(code_hash,kind,created_by,note,max_uses,expires_at,circles)
    values (app.hash(code),'join',u,left(coalesce(p_note,''),40),p_uses,now() + make_interval(days => least(greatest(p_days,1),30)),cs);
  perform app.note('invite',null,p_note);
  return code;
end $$;
create or replace function public.list_invites() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.need_right('invite'); begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',code_hash,'note',note,'uses',uses,'max',max_uses,'expires',app.ms(expires_at),'circles',to_jsonb(circles)) order by created_at desc)
    from app.invites where kind='join' and expires_at > now() and uses < max_uses and (created_by = u or (select is_owner from app.members where id = u))),'[]'::jsonb);
end $$;
create or replace function public.revoke_invite(p_id text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_right('invite'); begin
  delete from app.invites where code_hash = p_id and (created_by = u or (select is_owner from app.members where id = u));
  if found then perform app.note('invite_gone'); end if; end $$;
create or replace function public.create_reset(p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); code text := replace(gen_random_uuid()::text,'-',''); begin
  delete from app.invites where kind='reset' and user_id = p_user;
  insert into app.invites(code_hash,kind,user_id,created_by,expires_at) values (app.hash(code),'reset',p_user,u,now() + interval '1 day');
  perform app.note('reset_link',p_user);
  return code;
end $$;
create or replace function public.set_disabled(p_user uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_right('pause'); boss boolean := (select is_owner from app.members where id = u); begin
  if p_user = u then raise exception 'not_yourself'; end if;
  -- A helper only reaches people of their own circles, and nobody with rights.
  if not boss and not exists (select 1 from app.members m where m.id = p_user and not m.is_owner and cardinality(m.perms) = 0 and app.sees(u,m.id)) then raise exception 'not_owner' using errcode='42501'; end if;
  update app.members set disabled = p_on where id = p_user;
  if p_on then
    delete from app.push_subs where user_id = p_user;
    delete from auth.sessions where user_id = p_user;
    perform app.tell(array[p_user],'kicked','{}'::jsonb);
  end if;
  perform app.note(case when p_on then 'paused' else 'unpaused' end,p_user);
  perform app.tell_member(p_user);
end $$;
create function public.list_log(p_before bigint default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'at',app.ms(l.at),'who',l.who,'act',l.act,'about',l.about,'note',l.note) order by l.id desc)
    from (select * from app.log where p_before is null or id < p_before order by id desc limit 50) l),'[]'::jsonb);
end $$;
-- Asked by the gate function before it removes someone's two-step verification.
create function public.may_clear(p_user uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); begin if p_user = u then raise exception 'not_yourself'; end if; perform app.note('code_cleared',p_user); return true; end $$;

create or replace function public.delete_member(p_user uuid, p_wipe boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.need_owner(); m app.members; c uuid; g uuid[]; near uuid[]; keep jsonb; begin
  if p_user = u then raise exception 'not_yourself'; end if;
  select * into m from app.members where id = p_user;
  if not found then raise exception 'no_such_person'; end if;
  perform app.tell(array[p_user],'kicked','{}'::jsonb);
  select coalesce(array_agg(x.chat_id),'{}') into g from app.chat_members x join app.chats k on k.id = x.chat_id where x.user_id = p_user and k.kind = 'group';
  select coalesce(array_agg(x.id),'{}') into near from app.members x where not x.disabled and x.id <> p_user and (app.sees(x.id,p_user) or exists (select 1 from app.chat_members a join app.chat_members b on b.chat_id = a.chat_id where a.user_id = x.id and b.user_id = p_user));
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
  perform app.note('deleted',null,m.name);
  perform app.tell(near,'refresh',jsonb_build_object('wipe',p_wipe));
  select coalesce(jsonb_agg(distinct x.f),'[]'::jsonb) into keep from (
    select file->>'id' f from app.messages where file ? 'id'
    union select avatar from app.chats where avatar is not null
    union select avatar from app.members where avatar is not null) x;
  return jsonb_build_object('keep',keep);
end $$;

-- ------------------------------------------------- recovery codes and devices
create function public.new_recovery() returns text[] language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); c text; r text[] := '{}'; begin
  perform app.need_code();
  delete from app.recovery where user_id = u;
  for i in 1..8 loop c := substr(replace(gen_random_uuid()::text,'-',''),1,5) || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,5);
    insert into app.recovery values (u,app.hash(c)); r := r || c; end loop;
  perform app.note('code_on'); perform app.tell_member(u);
  return r;
end $$;
create function public.code_off() returns void language plpgsql security definer set search_path = '' as $$   -- after the factor is gone
declare u uuid := app.me(); begin if not app.has_factor(u) then delete from app.recovery where user_id = u; perform app.note('code_off'); perform app.tell_member(u); end if; end $$;
create function public.svc_recover(p_user uuid, p_code text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from app.tries where at < now() - interval '1 day';
  if (select count(*) from app.tries where user_id = p_user and at > now() - interval '15 minutes') >= 5 then raise exception 'slow_down'; end if;
  insert into app.tries(user_id) values (p_user);
  delete from app.recovery where user_id = p_user and code_hash = app.hash(lower(regexp_replace(p_code,'[^0-9A-Za-z-]','','g')));
  if not found then return false; end if;
  insert into app.log(who,act) values (p_user,'recovered'); return true;
end $$;

create function public.my_devices() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.me(); begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'agent',coalesce(s.user_agent,''),'at',app.ms(s.created_at),'used',app.ms(coalesce(s.refreshed_at at time zone 'utc',s.created_at)),'here',s.id = app.sid()) order by (s.id = app.sid()) desc nulls last, coalesce(s.refreshed_at at time zone 'utc',s.created_at) desc)
    from auth.sessions s where s.user_id = u),'[]'::jsonb);
end $$;
-- p_id null signs out every other device.
create function public.end_device(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); x uuid[]; begin
  select coalesce(array_agg(id),'{}') into x from auth.sessions where user_id = u and case when p_id is null then id is distinct from app.sid() else id = p_id end;
  delete from app.push_subs where user_id = u and (session_id = any(x) or (p_id is null and session_id is null));
  delete from auth.sessions where id = any(x);
  perform app.note('device_out',null,cardinality(x)::text);
  perform app.tell(array[u],'out',jsonb_build_object('sessions',to_jsonb(x)));
end $$;
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void language sql security definer set search_path = '' as $$
  insert into app.push_subs(endpoint,user_id,p256dh,auth,session_id) values (p_endpoint,app.me(),p_p256dh,p_auth,app.sid())
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, session_id = excluded.session_id $$;
-- The other devices hear about a new sign-in, once.
create function public.svc_signin(p_user uuid, p_session uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a text; begin
  update app.signins set told = true where session_id = p_session and user_id = p_user and not told and at > now() - interval '10 minutes' returning agent into a;
  if not found then return null; end if;
  return jsonb_build_object('agent',a,'subs',coalesce((select jsonb_agg(jsonb_build_object('endpoint',endpoint,'p256dh',p256dh,'auth',auth)) from app.push_subs where user_id = p_user and session_id is distinct from p_session),'[]'::jsonb));
end $$;

create or replace function public.svc_join(p_code text, p_user uuid, p_username text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare cs uuid[]; host uuid; begin
  perform pg_advisory_xact_lock(7411);
  update app.invites set uses = uses + 1 where code_hash = app.hash(p_code) and kind='join' and expires_at > now() and uses < max_uses returning circles, created_by into cs, host;
  if not found then raise exception 'bad_invite'; end if;
  insert into app.members(id,username,name,is_owner) values (p_user,p_username,btrim(p_name),not exists (select 1 from app.members));
  insert into app.circle_members select id, p_user from app.circles where id = any(cs) and not (select is_owner from app.members where id = p_user);
  insert into app.log(who,act,about) values (host,'joined',p_user);
  perform app.tell_member(p_user);
end $$;

create or replace function public.svc_push(p_message bigint, p_caller uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chat',m.chat_id,'title',case when c.kind='group' then c.name else s.name end,
    'from',case when c.kind='group' then s.name end,'kind',m.kind,'body',left(m.body,180),'fname',case when not app.once(m.file) then m.file->>'name' end,
    'state',case when m.kind='call' then m.file->>'state' end,'video',case when m.kind='call' then (m.file->>'video')::boolean end,
    'subs',coalesce((select jsonb_agg(jsonb_build_object('endpoint',p.endpoint,'p256dh',p.p256dh,'auth',p.auth,'quiet',x.locked))
       from app.push_subs p join app.chat_members x on x.user_id = p.user_id and x.chat_id = m.chat_id
       where p.user_id <> p_caller and app.sees(p_caller,p.user_id) and ((not x.muted and not x.archived) or m.kind = 'call') and x.read_id < m.id
         and (p.session_id is null or exists (select 1 from auth.sessions where id = p.session_id))
         and not (m.kind = 'call' and ((m.file->'in') ? p.user_id::text or (m.file->'no') ? p.user_id::text))),'[]'::jsonb))
  from app.messages m join app.chats c on c.id = m.chat_id join app.members s on s.id = m.sender
  where m.id = p_message and m.sender = p_caller and m.deleted_at is null and m.created_at > now() - interval '5 minutes' $$;

create or replace function public.boot() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := app.me(); s uuid := app.sid(); fresh boolean := false; a text; begin
  update app.members set last_seen = now() where id = u;
  perform app.purge();
  if s is not null and not exists (select 1 from app.signins where session_id = s) then
    select left(coalesce(user_agent,''),300) into a from auth.sessions where id = s;
    fresh := exists (select 1 from app.signins where user_id = u);
    insert into app.signins(session_id,user_id,agent,told) values (s,u,coalesce(a,''),not fresh) on conflict do nothing;
    perform app.note('signin',null,a);
    if fresh then perform app.tell(array[u],'signin',jsonb_build_object('agent',a,'session',s)); end if;
    -- Devices that were not used for 90 days are signed out, and old entries are forgotten.
    delete from auth.sessions where user_id = u and id <> s and coalesce(refreshed_at at time zone 'utc',created_at) < now() - interval '90 days';
    delete from app.signins where at < now() - interval '180 days' and not exists (select 1 from auth.sessions x where x.id = session_id);
    delete from app.log where at < now() - interval '180 days';
  end if;
  perform app.call_tidy(x.chat_id) from app.chat_members x where x.user_id = u;
  return jsonb_build_object(
    'me',u,'now',app.ms(now()),'v',4,'session',s,'fresh',fresh,
    'rev',(select last_value from app.rev_seq),
    'vapid',(select v from app.config where k='vapid_public'),
    'prefs',(select prefs from app.members where id = u),
    'privacy',(select jsonb_build_object('seen',not hide_seen,'read',not hide_read) from app.members where id = u),
    'stars',coalesce((select jsonb_agg(x.message_id) from app.stars x where x.user_id = u),'[]'::jsonb),
    'circles',case when (select is_owner from app.members where id = u) then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by created_at),'[]'::jsonb) from app.circles) end,
    'members',(select jsonb_agg(app.member_for(m,u) order by m.name) from app.members m
      where app.sees(u,m.id) or exists (select 1 from app.chat_members x join app.chat_members y on y.chat_id = x.chat_id where x.user_id = u and y.user_id = m.id)),
    'ringing',(select app.msg_json(m) from app.messages m join app.chat_members x on x.chat_id = m.chat_id and x.user_id = u
      where m.kind = 'call' and m.deleted_at is null and m.id > x.from_id and m.created_at > now() - interval '50 seconds' and m.file->>'state' = 'ringing'
        and not (m.file->'in' ? u::text) and not (m.file->'no' ? u::text) order by m.id desc limit 1),
    'chats',coalesce((select jsonb_agg(app.chat_json(c,u)) from app.chats c join app.chat_members x on x.chat_id=c.id where x.user_id=u),'[]'::jsonb));
end $$;

-- Whether a chat is open belongs to the chat itself.
alter function app.chat_json(app.chats, uuid) rename to chat_json3;
create function app.chat_json(c app.chats, u uuid) returns jsonb language sql stable set search_path = '' as $$
  select app.chat_json3(c,u) || jsonb_build_object('shut',not app.chat_open(c.id)) $$;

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

-- Live updates follow the same rules as everything else.
create function public.may_listen() returns boolean language sql stable security definer set search_path = '' as $$ select app.ok(auth.uid()) $$;
revoke all on function public.may_listen() from public, anon; grant execute on function public.may_listen() to authenticated;
drop policy "own channel only" on realtime.messages;
create policy "own channel only" on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text and (select public.may_listen()));
