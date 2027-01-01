import webpush from "npm:web-push@3.6.7";
import { handle } from "./core.ts";

const secret = () => {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const all = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
  return (all.default ?? Object.values(all)[0]) as string;
};

Deno.serve((req) => handle(req, {
  url: Deno.env.get("SUPABASE_URL")!,
  key: secret(),
  vapidKeys: () => webpush.generateVAPIDKeys(),
  send: async (sub, body, k, ttl) => {
    try {
      const r = await webpush.sendNotification(sub, body, { TTL: ttl, urgency: "high", timeout: 8000,
        vapidDetails: { subject: "https://github.com/web-push-libs", publicKey: k.publicKey, privateKey: k.privateKey } });
      return r.statusCode;
    } catch (e: any) { return e?.statusCode ?? 0; }
  },
}));
