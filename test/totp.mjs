// The six numbers an authenticator app would show.
import crypto from "node:crypto";
const b32 = (s) => { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let v = 0, n = 0; const o = []; for (const c of s.replace(/[\s=]/g, "")) { v = (v << 5) | A.indexOf(c); n += 5; if (n >= 8) { n -= 8; o.push((v >>> n) & 255); } } return Buffer.from(o); };
export const totp = (secret, t = Date.now()) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000))); const h = crypto.createHmac("sha1", b32(secret)).update(c).digest(), i = h[19] & 15; return String((h.readUInt32BE(i) & 0x7fffffff) % 1e6).padStart(6, "0"); };
export const newSecret = () => Array.from(crypto.randomBytes(32), (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b & 31]).join("");
