# Hearth

A private, invite-only chat for family and friends, with file links up to 3 GB.

- `src/` the website, `worker/` file storage and the free-limit guard (Cloudflare), `supabase/` database and sign-up service
- `npm run build` builds the site, `npx wrangler deploy` puts it online
- The storage and meeting limits are the `HARD` values in `worker/index.ts`. Raising them can cost money.
- Meetings use Cloudflare Realtime. The Worker needs two secrets: `CALLS_APP_ID` and `CALLS_SECRET`
- Tests need PostgreSQL and Chrome: `test/run.sh`, then `node test/api.mjs`, `node test/e2e.mjs` , `node test/meet.mjs` or `node test/big.mjs`, each on a fresh start
