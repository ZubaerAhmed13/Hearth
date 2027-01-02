import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { cleanName, deviceName, emailOf, gate, supa, words, ApiError, rpc } from "../lib/api";
import { codeDone, signOut, useStore } from "../lib/store";
import { CodeBox, checkCode, recover } from "./Security";

export const Mark = () => <img src="/icon.svg" alt="" width={56} height={56} className="mark" />;
const Door = ({ children }: { children: ReactNode }) => <main className="door"><div className="door-in"><Mark />{children}</div></main>;
const signIn = async (email: string, password: string) => {
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) throw Object.assign(new Error(), { code: !error.status || error.status >= 500 ? "offline" : "wrong" });
};

export function Login() {
  const [qr, setQr] = useState(false), [u, setU] = useState(""), [p, setP] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await signIn(emailOf(u), p); } catch (x: any) { setErr(x.code === "wrong" ? "That username or password is not right." : words(x)); setBusy(false); }
  };
  if (qr) return <LinkScreen onBack={() => setQr(false)} />;
  return (
    <Door>
      <h1>Hearth</h1><p className="sub">A private chat for family and friends.</p>
      <form onSubmit={go}>
        <label>Username<input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required /></label>
        <label>Password<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <button className="btn ghost" onClick={() => setQr(true)}>Sign in with your phone</button>
      <p className="hint">New here? You need an invite link. Forgot your password? Ask the person who invited you for a reset link.</p>
    </Door>
  );
}

/** The password was right, and this account also asks for a code. */
export function CodeDoor() {
  const [lost, setLost] = useState(false), [v, setV] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async (code = v) => { setErr(""); setBusy(true); try { if (lost) { await recover(code); } else await checkCode(code); codeDone(); } catch (e) { setErr(words(e)); setV(""); setBusy(false); } };
  return <Door><h1>{lost ? "Use a recovery code" : "Enter your code"}</h1><p className="sub">{lost ? "Type one of the codes you saved. It turns two-step verification off, so set it up again afterwards." : "Open your authenticator app and type the six numbers for Hearth."}</p>
    <form onSubmit={(e) => { e.preventDefault(); go(); }}>{lost ? <label>Recovery code<input value={v} onChange={(e) => setV(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="abcde-12345" autoFocus /></label> : <CodeBox value={v} onChange={setV} onFull={go} />}{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={busy || v.length < 6}>{busy ? "Checking…" : "Continue"}</button></form>
    <button className="btn ghost" onClick={() => { setLost(!lost); setV(""); setErr(""); }}>{lost ? "Use my authenticator app" : "I don't have my phone"}</button><button className="lnk" onClick={signOut}>Sign out</button></Door>;
}

export function Join({ code }: { code: string }) {
  const [inv, setInv] = useState<any>(null), [bad, setBad] = useState(""), [f, setF] = useState({ name: "", username: "", password: "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const check = () => { setBad(""); gate("check", { code }).then(setInv).catch((e) => setBad(words(e))); };
  useEffect(check, [code]);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const r = await gate(inv.kind === "reset" ? "reset" : "join", { code, ...f });
      await signIn(r.email, f.password); location.replace("/");
    } catch (x) { setErr(words(x)); setBusy(false); }
  };
  const on = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  if (bad) return <Door><h1>This link doesn't work</h1><p className="sub">{bad}</p><button className="btn" onClick={check}>Try again</button><a className="btn ghost" href="/">Go to sign in</a></Door>;
  if (!inv) return <Door><p className="sub">Checking your link…</p></Door>;
  const reset = inv.kind === "reset";
  return (
    <Door>
      <h1>{reset ? `Hello ${inv.name}` : inv.first ? "Set up your Hearth" : `${inv.from ?? "Someone"} invited you`}</h1>
      <p className="sub">{reset ? "Choose a new password. Your other devices will be signed out." : inv.first ? "You're the first one here, so you will manage who can join." : "Hearth is a private chat for family and friends."}</p>
      <form onSubmit={go}>
        {!reset && <><label>Your name<input value={f.name} onChange={on("name")} maxLength={40} autoComplete="name" required /></label>
          <label>Username<input value={f.username} onChange={(e) => setF({ ...f, username: cleanName(e.target.value.split("@")[0]) })} minLength={3} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required /><small>A short name you choose, like ana.lind. Not your email.</small></label></>}
        <label>{reset ? "New password" : "Password"}<input type="password" value={f.password} onChange={on("password")} minLength={8} maxLength={72} autoComplete="new-password" required /><small>At least 8 characters. Write it down, there is no email reset.</small></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn" disabled={busy}>{busy ? "One moment…" : reset ? "Save password" : "Join"}</button>
      </form>
    </Door>
  );
}

const device = () => deviceName(navigator.userAgent);

/** The new screen shows a code. A phone that is already signed in approves it. */
function LinkScreen({ onBack }: { onBack: () => void }) {
  const [img, setImg] = useState(""), [msg, setMsg] = useState(""), [n, setN] = useState(0);
  useEffect(() => {
    let stop = false; setImg(""); setMsg("");
    (async () => {
      try {
        const { code, secret } = await gate("link_start", { device: device() });
        const QR = (await import("qrcode")).default, pic = await QR.toDataURL(`${location.origin}/link#${code}`, { margin: 1, width: 480, color: { dark: "#2b1322", light: "#ffffff" } });
        if (stop) return; setImg(pic);
        while (!stop) {
          await new Promise((r) => setTimeout(r, 2500)); if (stop) return;
          const r = await gate("link_poll", { code, secret }).catch((e: ApiError) => { if (e.retry) return { state: "waiting" }; throw e; });
          if (r.state === "expired") { setImg(""); return setMsg("This code has expired."); }
          if (r.state === "ok") { const { error } = await supa.auth.verifyOtp({ type: "magiclink", token_hash: r.token }); if (error) throw error; return; }
        }
      } catch (e) { if (!stop) { setImg(""); setMsg(words(e)); } }
    })();
    return () => { stop = true; };
  }, [n]);
  return (
    <Door>
      <h1>Sign in with your phone</h1>
      <p className="sub">Point the camera of a phone that already uses Hearth at this code, then approve.</p>
      <div className="qr">{img ? <img src={img} alt="Sign-in code to scan with your phone" /> : <span>{msg || "Making a code…"}</span>}</div>
      {msg && <button className="btn" onClick={() => setN(n + 1)}>Show a new code</button>}
      <button className="btn ghost" onClick={onBack}>Use a password instead</button>
    </Door>
  );
}

export function Approve({ code, onDone }: { code: string; onDone: () => void }) {
  const me = useStore((s) => s.members[s.me]);
  const [st, setSt] = useState<"ask" | "done" | "bad" | "load">("load"), [dev, setDev] = useState("");
  useEffect(() => { rpc("link_info", { p_code: code }).then((r) => { if (!r) return setSt("bad"); setDev(r.device); setSt("ask"); }).catch(() => setSt("bad")); }, [code]);
  const yes = async () => { const ok = await rpc("link_approve", { p_code: code }).catch(() => false); setSt(ok ? "done" : "bad"); };
  return (
    <Door>
      {st === "ask" && <><h1>Sign in on {dev}?</h1><p className="sub">That screen will be able to read and send messages as {me?.name}. Only approve if you are looking at the code on your own screen right now.</p>
        <button className="btn" onClick={yes}>Approve</button><button className="btn ghost" onClick={onDone}>Cancel</button></>}
      {st === "done" && <><h1>Approved</h1><p className="sub">The other screen signs in within a few seconds.</p><button className="btn" onClick={onDone}>Open chats</button></>}
      {st === "bad" && <><h1>This code has expired</h1><p className="sub">Show a new code on the other screen and scan it again.</p><button className="btn" onClick={onDone}>Open chats</button></>}
      {st === "load" && <p className="sub">Checking the code…</p>}
    </Door>
  );
}
