-- Minimal stand-in for what Supabase provides, for local tests only.
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; create schema realtime;
create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, pw text);
create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, created_at timestamptz default now(), refreshed_at timestamp, user_agent text, ip inet, aal text default 'aal1', code_at timestamptz);
create table auth.mfa_factors(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, friendly_name text, status text not null default 'unverified', secret text, created_at timestamptz default now(), unique (user_id, friendly_name));
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub',true),'')::uuid $$;
create table realtime.messages(id bigint); alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic',true) $$;
create table realtime.out(id bigserial primary key, topic text, event text, payload jsonb);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql security definer as $$
declare i bigint; begin insert into realtime.out(topic,event,payload) values (topic,event,payload) returning id into i; perform pg_notify('rt', i::text); end $$;
grant usage on schema auth, realtime, public to anon, authenticated, service_role;
