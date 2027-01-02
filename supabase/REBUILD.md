# Building Hearth again from a backup

Only needed if the whole database is lost. If the manager can still sign in, use **You, Manage Hearth, Backup** instead.

Every night the worker keeps an encrypted copy in the storage bucket, under `backup/`. The key lies in the worker's `Keeper` object and nowhere else, so the worker and the bucket must still exist. Passwords, two-step codes and invites are not in a copy.

1. Make a new, empty Supabase project. Run `001_schema.sql` to the newest file in this folder, in order, and deploy the function `gate`. Nobody joins yet.
2. If the address of the project is new, change `SUPABASE_URL` and `SUPABASE_KEY` in `wrangler.jsonc` and push.
3. Open `https://<hearth>/api/backup/mark` and copy the 64 characters.
4. In the SQL editor: `select app.restore_by_hand('<those characters>');` This opens the door for six hours.
5. Send an empty POST to `https://<hearth>/api/backup/rebuild`. The newest good copy is put back. It is finished when `select * from app.restore;` shows nothing.
6. The manager needs a password. In the SQL editor, with 32 random letters and numbers of your own:
   `insert into app.invites(code_hash, kind, max_uses, expires_at, user_id) select app.hash('<random>'), 'reset', 1, now() + interval '1 hour', id from app.members where is_owner;`
   Then open `https://<hearth>/join#<random>`.
7. The manager sets up two-step verification again, and sends everyone else a link under **People, Reset password**.
