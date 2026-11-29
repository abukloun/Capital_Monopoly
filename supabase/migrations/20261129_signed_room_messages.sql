-- Signed multiplayer messages.
--
-- Realtime broadcast does not authenticate the sender of a message, so the game
-- signs every message with a per-tab ECDSA key. This table binds each client id
-- in a room to one anonymous Supabase user and that user's public key. Row-level
-- security only lets a user create or change their own rows, so nobody can
-- register a key under someone else's client id, and members can read the keys
-- of their own room only.
--
-- seq is assigned by the database in registration order. The game uses it to
-- order the host election, so a player cannot choose an id that sorts first.
--
-- Until this migration is applied the game keeps working, unsigned, exactly as
-- before, and logs a console warning.

create table if not exists public.room_keys (
  room_code text not null references public.rooms(code) on delete cascade,
  client_id text not null check (char_length(client_id) between 3 and 40),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  public_key text not null check (char_length(public_key) <= 1000),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  primary key (room_code, client_id)
);

alter table public.room_keys enable row level security;

drop policy if exists "members can read room keys" on public.room_keys;
drop policy if exists "members register their own key" on public.room_keys;
drop policy if exists "users update their own key" on public.room_keys;
drop policy if exists "users delete their own key" on public.room_keys;

create policy "members can read room keys"
  on public.room_keys for select to authenticated
  using (
    exists (
      select 1 from public.room_members rm
      where rm.room_code = room_keys.room_code and rm.user_id = (select auth.uid())
    )
  );

create policy "members register their own key"
  on public.room_keys for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.room_members rm
      where rm.room_code = room_keys.room_code and rm.user_id = (select auth.uid())
    )
  );

-- A refreshed tab makes a new key pair and replaces its own row. A row that
-- belongs to another user fails the USING check, so an upsert onto someone
-- else's client id is rejected.
create policy "users update their own key"
  on public.room_keys for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.room_members rm
      where rm.room_code = room_keys.room_code and rm.user_id = (select auth.uid())
    )
  );

create policy "users delete their own key"
  on public.room_keys for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.room_keys from anon;
revoke all on public.room_keys from authenticated;
grant select, delete on public.room_keys to authenticated;
grant insert (room_code, client_id, user_id, public_key) on public.room_keys to authenticated;
-- PostgREST upserts update every column they send.
grant update (room_code, client_id, user_id, public_key) on public.room_keys to authenticated;
