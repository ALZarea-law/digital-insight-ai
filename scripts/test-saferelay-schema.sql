-- Access tests for saferelay-ai/supabase/schema.sql. Stops at the first failure.
-- Needs an EMPTY scratch Postgres, never a real project (it creates roles):
--   psql -X -v ON_ERROR_STOP=1 -d <scratch db> -f scripts/test-saferelay-schema.sql
\set QUIET on

-- Minimal stand-in for what Supabase provides, including its broad default grants.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

-- Twice, because an existing project upgrades by running the file again.
\ir ../saferelay-ai/supabase/schema.sql
\ir ../saferelay-ai/supabase/schema.sql

create function pg_temp.denied(label text, statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when insufficient_privilege then
    raise notice 'ok: denied - %', label;
    return;
  end;
  raise exception 'FAIL: allowed - %', label;
end $$;

create function pg_temp.affects(label text, expected int, statement text) returns void language plpgsql as $$
declare n int;
begin
  execute statement;
  get diagnostics n = row_count;
  if n <> expected then raise exception 'FAIL: % - % rows, expected %', label, n, expected; end if;
  raise notice 'ok: % (% rows)', label, n;
end $$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.denied('sign up with a paid plan', $$insert into profiles (id, username, public_slug, plan) values ('00000000-0000-0000-0000-00000000000a', 'alice', 'alice', 'business')$$);
select pg_temp.affects('sign up', 1, $$insert into profiles (id, username, public_slug) values ('00000000-0000-0000-0000-00000000000a', 'alice', 'alice')$$);
select pg_temp.denied('upgrade own plan', $$update profiles set plan = 'business'$$);
select pg_temp.affects('rename self', 1, $$update profiles set display_name = 'Alice'$$);

set role anon;
set test.uid = '';
select pg_temp.affects('find a recipient', 1, $$select id from profiles where public_slug = 'alice'$$);
select pg_temp.denied('send a pre-approved message', $$insert into messages (recipient_profile_id, body, status) values ('00000000-0000-0000-0000-00000000000a', 'hello there', 'approved')$$);
select pg_temp.denied('forge a fingerprint', $$insert into messages (recipient_profile_id, body, sender_fingerprint) values ('00000000-0000-0000-0000-00000000000a', 'hello there', 'someone else')$$);
select pg_temp.affects('send a message', 1, $$insert into messages (recipient_profile_id, message_type, body) values ('00000000-0000-0000-0000-00000000000a', 'note', 'hello there')$$);
select pg_temp.denied('read messages as a visitor', $$select id from messages$$);

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.affects('unmoderated message stays hidden', 0, $$select id from messages$$);
select pg_temp.affects('recipient cannot release it', 0, $$update messages set status = 'approved'$$);

set role service_role;
select pg_temp.affects('server moderates it', 1, $$update messages set status = 'needs_review', sender_fingerprint = 'fp'$$);

set role authenticated;
select pg_temp.affects('recipient reads it', 1, $$select id, message_type, body, status, moderation_reason, reveal_requested, reveal_approved, created_at from messages$$);
select pg_temp.denied('recipient reads the fingerprint', $$select sender_fingerprint from messages$$);
select pg_temp.denied('recipient approves the reveal', $$update messages set reveal_approved = true$$);
select pg_temp.denied('recipient rewrites the message', $$update messages set body = 'never said this'$$);
select pg_temp.affects('recipient requests a reveal', 1, $$update messages set reveal_requested = true$$);
select pg_temp.affects('recipient accepts it', 1, $$update messages set status = 'approved'$$);
select pg_temp.affects('recipient archives it', 1, $$update messages set status = 'archived'$$);
select pg_temp.denied('recipient sends it back to pending', $$update messages set status = 'pending'$$);
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.affects('another user sees nothing', 0, $$select id from messages$$);
select pg_temp.affects('another user changes nothing', 0, $$update messages set status = 'rejected'$$);

reset role;
\echo SafeRelay schema access tests passed
