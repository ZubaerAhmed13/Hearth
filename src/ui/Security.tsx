// Two-step verification, recovery codes, devices and sign-in alerts.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { closeAlert, get, guard, toast, useStore } from "../lib/store";
import { ApiError, deviceName, gate, rpc, supa, words } from "../lib/api";
import { Confirm, Icon, Sheet, copy, when } from "./bits";

// ------------------------------------------------------------------- codes
const fail = (e: any) => new ApiError(/not_enabled/.test(e?.code ?? "") ? "two_off" : /insufficient_aal/.test(e?.code ?? "") ? "need_code_now" : !e?.status || e.status >= 500 ? "offline" : e.status === 429 ? "slow_down" : "wrong_code");
/** Checks the six numbers. Afterwards this sign-in counts as confirmed for 30 minutes of managing. */
export async function checkCode(code: string) {
  const l = await supa.auth.mfa.listFactors(); if (l.error) throw fail(l.error);
  const f = l.data.totp[0]; if (!f) throw new ApiError("need_setup");
  const r = await supa.auth.mfa.challengeAndVerify({ factorId: f.id, code }); if (r.error) throw fail(r.error);
}
export async function recover(code: string) { await gate("recover", { code }); await supa.auth.refreshSession(); }
export function CodeBox({ value, onChange, onFull, label = "Code" }: { value: string; onChange: (v: string) => void; onFull: (v: string) => void; label?: string }) {
  return <label>{label}<input className="pinbox" inputMode="numeric" autoComplete="one-time-code" autoFocus value={value} maxLength={7} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); onChange(v); if (v.length === 6 && value.length < 6) onFull(v); }} /></label>;
}
/** Asks for the code inside a page. */
export function CodeAsk({ then, text }: { then: () => void; text?: string }) {
  const [v, setV] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async (c = v) => { setErr(""); setBusy(true); try { await checkCode(c); then(); } catch (e) { setErr(words(e)); setV(""); } setBusy(false); };
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go(); }}>{text && <p>{text}</p>}<CodeBox value={v} onChange={setV} onFull={go} label="The six numbers from your authenticator app" />{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={v.length < 6 || busy}>{busy ? "Checking…" : "Continue"}</button></form>;
}

type Draft = { id: string; secret: string; uri: string; qr: string };
/** Turns two-step verification on. The started setup survives a trip to the other app. */
export function SetUp({ then }: { then: () => void }) {
  const [d, setD] = useState<Draft | null>(() => { try { return JSON.parse(sessionStorage.getItem("setup2") || "null"); } catch { return null; } }), [v, setV] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [codes, setCodes] = useState<string[] | null>(null), me = useStore((s) => s.members[s.me]), touch = matchMedia("(pointer: coarse)").matches;
  const begin = async () => {
    setErr(""); setBusy(true);
    try {
      const l = await supa.auth.mfa.listFactors(); if (l.error) throw fail(l.error);
      for (const f of l.data.all) if (f.status !== "verified") await supa.auth.mfa.unenroll({ factorId: f.id });
      const r = await supa.auth.mfa.enroll({ factorType: "totp", friendlyName: `Hearth ${Date.now()}`, issuer: "Hearth" }); if (r.error) throw fail(r.error);
      const n = { id: r.data.id, secret: r.data.totp.secret, uri: r.data.totp.uri.replace(/totp\/[^?]*/, `totp/Hearth:${encodeURIComponent(me.name)}`), qr: r.data.totp.qr_code }; setD(n); try { sessionStorage.setItem("setup2", JSON.stringify(n)); } catch { /* private mode */ }
    } catch (e) { setErr(words(e)); } setBusy(false);
  };
  const check = async (c = v) => {
    setErr(""); setBusy(true);
    try { const r = await supa.auth.mfa.challengeAndVerify({ factorId: d!.id, code: c }); if (r.error) { if (r.error.status === 404) { sessionStorage.removeItem("setup2"); setD(null); throw new ApiError("offline"); } throw fail(r.error); } try { sessionStorage.removeItem("setup2"); } catch { /* private mode */ } setCodes(await rpc<string[]>("new_recovery")); }
    catch (e) { setErr(words(e)); setV(""); } setBusy(false);
  };
  if (codes) return <Codes list={codes} done={then} />;
  if (!d) return <div className="stack"><p>After this, signing in also needs six numbers from an app on your phone. Nobody gets in with your password alone.</p><p className="hint">You need an authenticator app, for example Google Authenticator or Microsoft Authenticator. Your other devices have to sign in again.</p>{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={busy} onClick={begin}>{busy ? "One moment…" : "Set it up"}</button></div>;
  return <div className="stack"><h3 className="cap">1. Add Hearth to your authenticator app</h3>{touch ? <><a className="btn" href={d.uri}>Open my authenticator app</a><button className="btn ghost" onClick={async () => toast((await copy(d.secret)) ? "Key copied. Paste it into the app." : "Copying is not allowed here. Type the key.")}><Icon n="copy" />Copy the key instead</button></> : <div className="qr2"><img src={d.qr} alt="Code to scan with your authenticator app" /></div>}<p className="key">{d.secret.replace(/(.{4})/g, "$1 ")}</p>
    <h3 className="cap">2. Type the six numbers it shows</h3><form className="stack" onSubmit={(e) => { e.preventDefault(); check(); }}><CodeBox value={v} onChange={setV} onFull={check} />{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={v.length < 6 || busy}>{busy ? "Checking…" : "Turn on"}</button></form></div>;
}
function Codes({ list, done }: { list: string[]; done: () => void }) {
  const [sure, setSure] = useState(false), text = `Hearth recovery codes\n${list.join("\n")}`;
  const save = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = "hearth-recovery-codes.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  return <div className="stack"><h3 className="cap">Keep these recovery codes</h3><p>If you lose your phone, one of these codes lets you in. Each works once. Don't keep them in Hearth.</p><ul className="codes">{list.map((c) => <li key={c}>{c}</li>)}</ul><div className="row"><button className="btn ghost" onClick={async () => toast((await copy(text)) ? "Codes copied" : "Copying is not allowed here. Write them down.")}><Icon n="copy" />Copy</button><button className="btn ghost" onClick={save}><Icon n="get" />Save as a file</button></div><label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I have kept them somewhere safe</span></label><button className="btn" disabled={!sure} onClick={done}>Done</button></div>;
}

/** The row under Privacy. Anybody can turn it on for their own account. */
export function TwoStep() {
  const me = useStore((s) => s.members[s.me]), [open, setOpen] = useState<"" | "on" | "new" | "off">(""), [codes, setCodes] = useState<string[] | null>(null), close = () => { setOpen(""); setCodes(null); };
  const off = async () => { const l = await supa.auth.mfa.listFactors(); for (const f of l.data?.all ?? []) { const r = await supa.auth.mfa.unenroll({ factorId: f.id }); if (r.error) return toast(words(fail(r.error))); } await supa.auth.refreshSession(); await guard(rpc("code_off")); toast("Two-step verification is off"); close(); };
  return <><button className="rowi" onClick={() => setOpen(me.code ? "new" : "on")}><i className="ai a4"><Icon n="shield" w="fill" /></i><span className="ft"><b>Two-step verification</b><small>{me.code ? "On. Signing in needs a code from your phone." : "Off. Protects your account if someone learns your password."}</small></span><Icon n="right" s={18} /></button>
    {open === "on" && <Sheet title="Two-step verification" onClose={close}><SetUp then={() => { toast("Two-step verification is on"); close(); }} /></Sheet>}
    {open === "new" && <Sheet title="Two-step verification" onClose={close}>{codes ? <Codes list={codes} done={close} /> : <><p>It is on for your account.</p><Fresh><button className="btn ghost" onClick={() => guard(rpc<string[]>("new_recovery")).then((x) => x && setCodes(x))}>Make new recovery codes</button>{!me.owner && !me.perms?.length && <button className="btn ghost red" onClick={() => setOpen("off")}>Turn off</button>}</Fresh>{(me.owner || !!me.perms?.length) && <p className="hint">You help to manage Hearth, so it has to stay on.</p>}</>}</Sheet>}
    {open === "off" && <Confirm title="Turn off two-step verification?" text="Then your password alone is enough to sign in." yes="Turn off" onYes={off} onClose={() => setOpen("")} />}</>;
}

// ----------------------------------------------- only with a fresh code
type State = { can: boolean; setup: boolean; until: number | null; codes: number };
/** Shows what is inside only after the code was typed in the last 30 minutes. The server checks the same thing for every single action. */
export function Fresh({ children, text }: { children: ReactNode; text?: string }) {
  const [st, setSt] = useState<State | null>(null), [err, setErr] = useState(""), load = () => rpc<State>("manage_state").then((x) => { setSt(x); setErr(""); }).catch((e) => setErr(words(e))), t = useRef(0);
  useEffect(() => { load(); const f = () => document.visibilityState === "visible" && load(); document.addEventListener("visibilitychange", f); return () => { document.removeEventListener("visibilitychange", f); clearTimeout(t.current); }; }, []);
  useEffect(() => { clearTimeout(t.current); if (st?.until) t.current = window.setTimeout(load, Math.max(1000, st.until - Date.now() + 1000)); }, [st?.until]);
  if (err) return <><p className="err" role="alert">{err}</p><button className="btn ghost" onClick={load}>Try again</button></>; if (!st) return <p className="note">Loading…</p>;
  if (!st.setup) return <><p className="lead">{text ?? "First, protect your account."}</p><SetUp then={load} /></>;
  return st.until ? <>{children}</> : <CodeAsk text="Only you should be able to do this, so Hearth asks for a code. It is good for 30 minutes." then={load} />;
}

// ----------------------------------------------------------------- devices
type Device = { id: string; agent: string; at: number; used: number; here: boolean };
export function Devices() {
  const [l, setL] = useState<Device[] | null>(null), [ask, setAsk] = useState<Device | "all" | null>(null), load = () => guard(rpc<Device[]>("my_devices")).then((x) => x && setL(x)); useEffect(() => { load(); }, []);
  if (!l) return <p className="note">Loading…</p>;
  return <><ul className="plain">{l.map((d) => <li key={d.id} className="frow"><i className={`ai ${d.here ? "a4" : "a3"}`}><Icon n={/Android|iPhone|iPad/.test(d.agent) ? "device" : "screen"} w="fill" /></i><span className="ft"><b>{deviceName(d.agent)}</b><small>{d.here ? "This device" : `Last used ${when(d.used)}`}, signed in {when(d.at)}</small></span>{!d.here && <button className="btn small ghost red" onClick={() => setAsk(d)}>Sign out</button>}</li>)}</ul>{l.length > 1 && <button className="btn ghost red" onClick={() => setAsk("all")}>Sign out all other devices</button>}<p className="hint">You don't know one of these? Sign it out, then ask the person who manages Hearth for a new password link.</p>
    {ask && <Confirm title={ask === "all" ? "Sign out all other devices?" : `Sign out ${deviceName(ask.agent)}?`} text="It loses access at once. To come back, it needs your password." yes="Sign out" onClose={() => setAsk(null)} onYes={() => guard(rpc("end_device", { p_id: ask === "all" ? null : ask.id })).then(load)} />}</>;
}
/** Someone signed in to this account somewhere else. */
export function SignInAlert({ onOpen }: { onOpen: () => void }) {
  const a = useStore((s) => s.alert); if (a === null) return null;
  return <div className="alertbar" role="alert"><Icon n="warn" w="fill" s={26} /><span><b>New sign-in to your account</b><small>{deviceName(a)}</small></span><button className="btn small" onClick={() => { closeAlert(); onOpen(); }}>Check</button><button className="btn small ghost" onClick={closeAlert}>It was me</button></div>;
}
export const mayManage = () => { const m = get().members[get().me]; return !!m?.owner || !!m?.perms?.length; };
