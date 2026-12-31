-- LeastCut accounts, teams and saved incidents.
-- Tables live in a private schema nobody can read directly. The API can only call the lc_* functions.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;

create table app.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  invite text not null unique,
  costs jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table app.users (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references app.workspaces on delete cascade,
  email text not null unique check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  name text not null check (char_length(name) between 1 and 60),
  role text not null check (role in ('admin', 'responder', 'viewer')),
  password text not null,
  recovery text not null,
  created_at timestamptz not null default now()
);
create index on app.users (workspace_id);
create table app.sessions (
  token text primary key,                       -- sha256 of the cookie, never the cookie itself
  user_id uuid not null references app.users on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days'
);
create index on app.sessions (user_id);
create table app.attempts (email text not null, at timestamptz not null default now());
create index on app.attempts (email, at);
create table app.incidents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references app.workspaces on delete cascade,
  number int not null,
  scenario text not null,
  costs jsonb not null,
  history jsonb not null check (pg_column_size(history) < 20000),
  summary jsonb not null check (pg_column_size(summary) < 4000),
  revision int not null default 1,
  started_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, number)
);
create table app.audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references app.workspaces on delete cascade,
  at timestamptz not null default now(),
  who text not null,
  what text not null
);
create index on app.audit (workspace_id, id desc);
alter table app.workspaces enable row level security;
alter table app.users enable row level security;
alter table app.sessions enable row level security;
alter table app.attempts enable row level security;
alter table app.incidents enable row level security;
alter table app.audit enable row level security;

-- Helpers ------------------------------------------------------------------
create function app.fail(status int, message text) returns void language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'PT' || status, message = message; end $$;

create function app.digest(t text) returns text language sql immutable set search_path = '' as
$$ select encode(extensions.digest(t, 'sha256'), 'hex') $$;

create function app.scramble(secret text) returns text language sql volatile set search_path = '' as
$$ select extensions.crypt(app.digest(secret), extensions.gen_salt('bf', 10)) $$;

create function app.matches(secret text, stored text) returns boolean language sql stable set search_path = '' as
$$ select extensions.crypt(app.digest(secret), stored) = stored $$;

-- Letters and digits that cannot be confused with each other.
create function app.code(groups int) returns text language sql volatile set search_path = '' as $$
  select string_agg(part, '-') from (
    select string_agg(substr('ABCDEFGHJKMNPQRSTVWXYZ23456789', 1 + get_byte(extensions.gen_random_bytes(1), 0) % 30, 1), '') part
    from generate_series(1, groups) g, generate_series(1, 5) group by g) x $$;

create function app.open_session(uid uuid) returns text language plpgsql set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from app.sessions where expires_at < now();
  insert into app.sessions (token, user_id) values (app.digest(t), uid);
  return t;
end $$;

create function app.who(tok text, allowed text[] default null) returns app.users language plpgsql stable set search_path = '' as $$
declare u app.users;
begin
  select x.* into u from app.users x join app.sessions s on s.user_id = x.id
   where s.token = app.digest(coalesce(tok, '')) and s.expires_at > now();
  if u.id is null then perform app.fail(401, 'Please sign in again.'); end if;
  if allowed is not null and not u.role = any (allowed) then
    perform app.fail(403, 'Your role does not allow this. Ask a workspace admin.');
  end if;
  return u;
end $$;

create function app.log(u app.users, what text) returns void language sql set search_path = '' as
$$ insert into app.audit (workspace_id, who, what) values (u.workspace_id, u.name, what) $$;

create function app.check_password(p text) returns void language plpgsql set search_path = '' as $$
begin
  if p is null or char_length(p) < 10 then perform app.fail(422, 'Use a password of at least 10 characters.'); end if;
  if char_length(p) > 200 then perform app.fail(422, 'Use a password of at most 200 characters.'); end if;
end $$;

create function app.profile(u app.users) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'email', u.email, 'name', u.name, 'role', u.role,
    'workspace', jsonb_build_object('id', w.id, 'name', w.name, 'costs', w.costs))
  from app.workspaces w where w.id = u.workspace_id $$;

create function app.too_many(mail text) returns boolean language sql stable set search_path = '' as
$$ select count(*) >= 8 from app.attempts where email = mail and at > now() - interval '15 minutes' $$;

-- Accounts -----------------------------------------------------------------
create function public.lc_signup(p_email text, p_password text, p_name text, p_workspace text, p_invite text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users; w uuid; rec text := app.code(4); r text := 'admin';
begin
  perform app.check_password(p_password);
  if (select count(*) from app.users where created_at > now() - interval '1 hour') >= 200 then
    perform app.fail(429, 'Too many new accounts right now. Try again in an hour.');
  end if;
  if exists (select 1 from app.users where email = lower(trim(p_email))) then
    perform app.fail(409, 'An account with this email already exists. Sign in instead.');
  end if;
  if coalesce(trim(p_invite), '') <> '' then
    select id into w from app.workspaces where invite = upper(trim(p_invite));
    if w is null then perform app.fail(404, 'That invite code does not match a workspace. Check it with your admin.'); end if;
    r := 'viewer';
  else
    insert into app.workspaces (name, invite) values (trim(p_workspace), app.code(2)) returning id into w;
  end if;
  insert into app.users (workspace_id, email, name, role, password, recovery)
  values (w, lower(trim(p_email)), trim(p_name), r, app.scramble(p_password), app.scramble(rec)) returning * into u;
  perform app.log(u, case r when 'admin' then 'created the workspace' else 'joined as a viewer' end);
  return jsonb_build_object('token', app.open_session(u.id), 'recovery', rec, 'user', app.profile(u));
end $$;

-- Wrong passwords are returned, not raised, so the failed attempt is kept.
create function public.lc_login(p_email text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users; mail text := lower(trim(p_email)); ok boolean;
begin
  if app.too_many(mail) then return jsonb_build_object('status', 429, 'error', 'Too many attempts. Wait 15 minutes, then try again.'); end if;
  select * into u from app.users where email = mail;
  ok := app.matches(p_password, coalesce(u.password, '$2a$10$abcdefghijklmnopqrstuuWGrUzGJRaAt7CwVfNdQCJwGUDIBcmF2'));
  if u.id is null or not coalesce(ok, false) then
    insert into app.attempts (email) values (mail);
    return jsonb_build_object('status', 401, 'error', 'That email and password do not match.');
  end if;
  delete from app.attempts where email = mail or at < now() - interval '1 day';
  return jsonb_build_object('token', app.open_session(u.id), 'user', app.profile(u));
end $$;

create function public.lc_recover(p_email text, p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users; mail text := lower(trim(p_email)); rec text := app.code(4);
begin
  perform app.check_password(p_password);
  if app.too_many(mail) then return jsonb_build_object('status', 429, 'error', 'Too many attempts. Wait 15 minutes, then try again.'); end if;
  select * into u from app.users where email = mail;
  if u.id is null or not app.matches(upper(trim(p_code)), u.recovery) then
    insert into app.attempts (email) values (mail);
    return jsonb_build_object('status', 401, 'error', 'That email and recovery code do not match.');
  end if;
  update app.users set password = app.scramble(p_password), recovery = app.scramble(rec) where id = u.id;
  delete from app.sessions where user_id = u.id;
  delete from app.attempts where email = mail;
  perform app.log(u, 'reset their password with a recovery code');
  return jsonb_build_object('token', app.open_session(u.id), 'recovery', rec, 'user', app.profile(u));
end $$;

create function public.lc_me(p_token text) returns jsonb language plpgsql security definer set search_path = '' as
$$ begin return app.profile(app.who(p_token)); end $$;

create function public.lc_logout(p_token text, p_everywhere boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select user_id into uid from app.sessions where token = app.digest(coalesce(p_token, ''));
  delete from app.sessions where token = app.digest(coalesce(p_token, '')) or (p_everywhere and user_id = uid);
  return '{"ok": true}';
end $$;

create function public.lc_account(p_token text, p_name text, p_old text, p_new text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token);
begin
  if p_new is not null then
    perform app.check_password(p_new);
    if not app.matches(coalesce(p_old, ''), u.password) then perform app.fail(422, 'Your current password is not right.'); end if;
    update app.users set password = app.scramble(p_new) where id = u.id;
    delete from app.sessions where user_id = u.id and token <> app.digest(p_token);
    perform app.log(u, 'changed their password');
  end if;
  if p_name is not null then update app.users set name = trim(p_name) where id = u.id; end if;
  return app.profile(app.who(p_token));
end $$;

create function public.lc_new_recovery(p_token text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token); rec text := app.code(4);
begin
  if not app.matches(p_password, u.password) then perform app.fail(422, 'Your password is not right.'); end if;
  update app.users set recovery = app.scramble(rec) where id = u.id;
  return jsonb_build_object('recovery', rec);
end $$;

create function public.lc_delete_account(p_token text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token);
begin
  perform 1 from app.workspaces where id = u.workspace_id for update;
  if not app.matches(p_password, u.password) then perform app.fail(422, 'Your password is not right.'); end if;
  if not exists (select 1 from app.users where workspace_id = u.workspace_id and id <> u.id) then
    delete from app.workspaces where id = u.workspace_id;
  elsif u.role = 'admin' and not exists (select 1 from app.users where workspace_id = u.workspace_id and id <> u.id and role = 'admin') then
    perform app.fail(409, 'Make someone else an admin first. A workspace needs at least one.');
  else
    perform app.log(u, 'deleted their account');
    delete from app.users where id = u.id;
  end if;
  return '{"ok": true}';
end $$;

-- Workspace ----------------------------------------------------------------
create function public.lc_team(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token);
begin
  return (select jsonb_build_object('name', w.name, 'invite', case when u.role = 'admin' then w.invite end, 'members',
    (select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'email', m.email, 'role', m.role, 'since', m.created_at) order by m.created_at)
     from app.users m where m.workspace_id = w.id)) from app.workspaces w where w.id = u.workspace_id);
end $$;

create function public.lc_workspace(p_token text, p_name text, p_costs jsonb, p_new_invite boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token, array['admin']);
begin
  if p_name is not null then
    update app.workspaces set name = trim(p_name) where id = u.workspace_id;
    perform app.log(u, 'renamed the workspace to ' || trim(p_name));
  end if;
  if p_costs is not null then
    if jsonb_typeof(p_costs) <> 'object' or pg_column_size(p_costs) > 4000 then perform app.fail(422, 'Those costs are not valid.'); end if;
    update app.workspaces set costs = p_costs where id = u.workspace_id;
    perform app.log(u, 'changed the disruption costs');
  end if;
  if p_new_invite then
    update app.workspaces set invite = app.code(2) where id = u.workspace_id;
    perform app.log(u, 'made a new invite code');
  end if;
  return public.lc_team(p_token);
end $$;

-- A null role removes the member.
create function public.lc_member(p_token text, p_member uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token, array['admin']); m app.users;
begin
  perform 1 from app.workspaces where id = u.workspace_id for update;
  select * into m from app.users where id = p_member and workspace_id = u.workspace_id;
  if m.id is null then perform app.fail(404, 'That person is not in this workspace.'); end if;
  if m.role = 'admin' and p_role is distinct from 'admin'
     and (select count(*) from app.users where workspace_id = u.workspace_id and role = 'admin') = 1 then
    perform app.fail(409, 'Make someone else an admin first. A workspace needs at least one.');
  end if;
  if p_role is null then
    delete from app.users where id = m.id;
    perform app.log(u, 'removed ' || m.name);
  elsif p_role in ('admin', 'responder', 'viewer') then
    update app.users set role = p_role where id = m.id;
    perform app.log(u, 'made ' || m.name || case p_role when 'admin' then ' an admin' else ' a ' || p_role end);
  else perform app.fail(422, 'Unknown role.');
  end if;
  return '{"ok": true}';
end $$;

create function public.lc_audit(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'who', a.who, 'what', a.what)) from
    (select * from app.audit where workspace_id = u.workspace_id order by id desc limit 200) a), '[]');
end $$;

-- Incidents ----------------------------------------------------------------
create function app.incident_json(i app.incidents) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'number', i.number, 'scenario', i.scenario, 'summary', i.summary, 'revision', i.revision,
    'started_by', i.started_by, 'created_at', i.created_at, 'updated_at', i.updated_at) $$;

create function public.lc_incidents(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token);
begin
  return coalesce((select jsonb_agg(app.incident_json(i)) from
    (select * from app.incidents where workspace_id = u.workspace_id order by number desc limit 200) i), '[]');
end $$;

create function public.lc_incident(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token); i app.incidents;
begin
  select * into i from app.incidents where id = p_id and workspace_id = u.workspace_id;
  if i.id is null then perform app.fail(404, 'That incident does not exist in your workspace.'); end if;
  return app.incident_json(i) || jsonb_build_object('history', i.history, 'costs', i.costs);
end $$;

create function public.lc_incident_new(p_token text, p_scenario text, p_costs jsonb, p_history jsonb, p_summary jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token, array['admin', 'responder']); i app.incidents; n int;
begin
  perform 1 from app.workspaces where id = u.workspace_id for update;
  if (select count(*) from app.incidents where workspace_id = u.workspace_id) >= 200 then
    perform app.fail(409, 'This workspace already holds 200 incidents. Delete some first.');
  end if;
  select coalesce(max(number), 0) + 1 into n from app.incidents where workspace_id = u.workspace_id;
  insert into app.incidents (workspace_id, number, scenario, costs, history, summary, started_by)
  values (u.workspace_id, n, p_scenario, p_costs, p_history, p_summary, u.name) returning * into i;
  perform app.log(u, left(p_note, 200) || ' (incident ' || n || ')');
  return app.incident_json(i);
end $$;

create function public.lc_incident_save(p_token text, p_id uuid, p_revision int, p_history jsonb, p_summary jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token, array['admin', 'responder']); i app.incidents;
begin
  update app.incidents set history = p_history, summary = p_summary, revision = revision + 1, updated_at = now()
   where id = p_id and workspace_id = u.workspace_id and revision = p_revision returning * into i;
  if i.id is null then perform app.fail(409, 'Someone else just changed this incident. Reload it to see the latest.'); end if;
  perform app.log(u, left(p_note, 200) || ' (incident ' || i.number || ')');
  return app.incident_json(i);
end $$;

create function public.lc_incident_delete(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u app.users := app.who(p_token, array['admin']); n int;
begin
  delete from app.incidents where id = p_id and workspace_id = u.workspace_id returning number into n;
  if n is null then perform app.fail(404, 'That incident does not exist in your workspace.'); end if;
  perform app.log(u, 'deleted incident ' || n);
  return '{"ok": true}';
end $$;

-- Only the lc_* functions can be called from outside.
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'app' or (n.nspname = 'public' and p.proname like 'lc\_%') loop
    execute format('revoke all on function %s from public', f.sig);
    if f.s = 'public' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
