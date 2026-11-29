# Supabase multiplayer security rollout

The browser client uses Supabase Anonymous Sign-Ins. Each browser receives an
Auth user ID; room snapshots are readable only to room members, writable only
by the room owner, and Realtime is limited to members of the matching room.

## Dashboard steps

1. In **Authentication → Sign In / Providers**, enable **Anonymous Sign-Ins**.
2. Deploy the updated `index.html`. It remains compatible with the current
   schema until the migration below is applied.
3. Apply `migrations/20261106_secure_anonymous_room_access.sql` to the Capital
   project (`dnrmuzdguwfebchykwrv`).
4. In **Realtime → Settings**, turn off **Allow public access**. Private room
   channels then enforce the `realtime.messages` membership policies.
5. Reload open game tabs so they sign in and join their rooms using the private
   channel configuration.

Room codes are invitations: anyone who knows a valid code can join that room.
The publishable API key does not grant room access on its own.

## Signed room messages

`migrations/20261129_signed_room_messages.sql` adds `room_keys`. Each browser
tab makes an ECDSA P-256 key pair, registers the public key there under its own
anonymous user, and signs every realtime message. Receivers drop any message
whose signature does not match the key registered for its sender, so a room
member cannot act for another player or pose as the host. The database's
registration order also decides the host election.

Signing needs WebCrypto, which browsers only offer on secure pages: https,
`localhost`, or a file opened from disk. Without the table, or without
WebCrypto, rooms keep working unsigned and the console says why.

What this does not cover: the host runs the game, so the host is trusted. A
player who becomes host after a migration is trusted in the same way.
