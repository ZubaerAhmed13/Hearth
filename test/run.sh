#!/bin/bash
# Starts a clean test copy of everything on this machine.
cd "$(dirname "$0")/.."; export PGPASSWORD=pg; pg_isready -q || { pg_ctlcluster 16 main start; sleep 2; }
[ -f /tmp/hearth.pids ] && for p in $(cat /tmp/hearth.pids); do kill -- -$p 2>/dev/null; done; sleep 2
su postgres -c "psql -qc 'drop database if exists hearth with (force)' -c 'create database hearth'"
psql -h localhost -U postgres hearth -q -v ON_ERROR_STOP=1 -f test/stub.sql -f supabase/001_schema.sql $([ -z "$OLD_DB" ] && echo "-f supabase/002_calls_and_more.sql -f supabase/003_personal.sql" && [ -z "$V3" ] && echo "-f supabase/004_circles_and_security.sql" && [ -z "$V4" ] && echo "-f supabase/005_calls_and_meetings.sql" && [ -z "$V5" ] && echo "-f supabase/006_games.sql" && [ -z "$V6" ] && echo "-f supabase/007_guest_files.sql" && [ -z "$V7" ] && echo "-f supabase/008_backup.sql")
psql -h localhost -U postgres hearth -qc "insert into app.invites(code_hash,kind,max_uses,expires_at) values (app.hash('$(printf 'a%.0s' {1..32})'),'join',1,now()+interval '1 day')"
# EASY=1: everyone invited without a circle lands in one, as the older tests expect.
[ -n "$EASY" ] && psql -h localhost -U postgres hearth -qc "create function app.easy() returns trigger language plpgsql as \$\$ begin if new.circles = '{}' then new.circles := array(select id from app.circles where name='Family'); end if; return new; end \$\$; create trigger easy before insert on app.invites for each row execute function app.easy()"
VITE_SUPABASE_URL=http://127.0.0.1:9999 npx vite build --outDir dist-test --logLevel error
sed -i 's#connect-src .self.#& http://127.0.0.1:9999 ws://127.0.0.1:9999 ws://localhost:8787#' dist-test/_headers
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync("wrangler.jsonc","utf8"));c.main="../worker/index.ts";c.assets.directory="../dist-test";c.vars.SUPABASE_URL="http://127.0.0.1:9999";c.vars.CALLS_URL="http://127.0.0.1:9998";c.vars.CALLS_APP_ID="testapp";c.vars.CALLS_SECRET="testsecret";delete c.ai;c.vars.AI_URL="http://127.0.0.1:9998/ai";if(process.env.CAPS)c.vars.TEST_CAPS=process.env.CAPS;fs.writeFileSync("test/wrangler.test.json",JSON.stringify(c))'
rm -rf test/.wrangler
setsid node test/fake-supabase.ts > /tmp/fake.log 2>&1 & echo $! > /tmp/hearth.pids
setsid node test/fake-sfu.ts > /tmp/sfu.log 2>&1 & echo $! >> /tmp/hearth.pids
setsid npx wrangler dev -c test/wrangler.test.json --port 8787 --ip 127.0.0.1 > /tmp/wrangler.log 2>&1 & echo $! >> /tmp/hearth.pids
for i in {1..40}; do curl -s -m 4 --noproxy localhost,127.0.0.1 -o /dev/null http://127.0.0.1:9999/_pushes && curl -s -m 4 --noproxy localhost,127.0.0.1 -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done; tail -3 /tmp/wrangler.log; cat /tmp/fake.log
