// A full 3 GB file, in and out, compared by checksum. A second one must be refused.
import crypto from "node:crypto"; import assert from "node:assert/strict";
const S = "http://127.0.0.1:9999", W = "http://127.0.0.1:8787", SIZE = 3 * 1024 ** 3;
await fetch(`${S}/functions/v1/gate`, { method: "POST", body: JSON.stringify({ a: "join", code: "a".repeat(32), username: "ana", name: "Ana", password: "password1" }) });
const t = (await (await fetch(`${S}/auth/v1/token?grant_type=password`, { method: "POST", body: JSON.stringify({ email: "ana@hearth.invalid", password: "password1" }) })).json()).access_token, H = { authorization: `Bearer ${t}` };
const make = () => fetch(`${W}/api/files`, { method: "POST", headers: H, body: JSON.stringify({ pool: "link", name: "film.mkv", size: SIZE, days: 3 }) }).then((r) => r.json());
const f = await make(); assert.equal(f.parts, 384); assert.equal((await make()).error, "link_full"); console.log("ok a second 3 GB file is refused while the first is there");
const base = crypto.randomBytes(f.part), hash = crypto.createHash("sha256");
for (let i = 0; i < f.parts; i++) { base.writeUInt32LE(i, 0); hash.update(base); const r = await fetch(`${W}/api/files/${f.id}/${i + 1}?k=${f.token}`, { method: "PUT", body: base }); assert.equal(r.status, 200); }
assert.equal((await fetch(`${W}/api/files/${f.id}/done?k=${f.token}`, { method: "POST" })).status, 200);
const r = await fetch(`${W}/f/${f.id}`), h2 = crypto.createHash("sha256"); let n = 0; for await (const c of r.body) { h2.update(c); n += c.length; }
assert.equal(n, SIZE); assert.equal(h2.digest("hex"), hash.digest("hex")); console.log("ok 3 GB up and down, identical");
await fetch(`${W}/api/files/${f.id}`, { method: "DELETE", headers: H }); assert.equal((await (await fetch(`${W}/api/storage`, { headers: H })).json()).link.used, 0); console.log("ok deleting gives the space back");
