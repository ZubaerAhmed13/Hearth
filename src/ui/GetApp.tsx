// How to get Hearth as an app: the page /get, and the row under You.
import { useEffect, useState } from "react";
import { Icon } from "./bits";
import { shareText } from "./Settings";
const phone = /Android/.test(navigator.userAgent), ios = /iPhone|iPad/.test(navigator.userAgent);
export function GetApp({ page }: { page?: boolean }) {
  const url = `${location.origin}/get`, [pic, setPic] = useState(""), [v, setV] = useState<{ name: string; size: number } | null>(null);
  useEffect(() => { if (page) document.title = "Get Hearth"; void fetch("/app/version.json", { cache: "no-store" }).then((r) => r.json()).then(setV).catch(() => {}); if (!phone && !ios) void import("qrcode").then((q) => q.default.toDataURL(url, { margin: 1, width: 440, color: { dark: "#1d1b33", light: "#ffffff" } })).then(setPic); }, []);
  const body = phone ? <><a className="btn dark big" href="/app/hearth.apk" download="Hearth.apk"><Icon n="get" />Download{v ? `, ${(v.size / 1e6).toFixed(1)} MB` : ""}</a><ol className="steps"><li>Open the downloaded file <b>Hearth.apk</b>.</li><li>Your phone asks if your browser may install apps. Allow it, then go back.</li><li>Press <b>Install</b>, open Hearth and sign in.</li></ol></>
    : ios ? <ol className="steps"><li>Open Hearth in <b>Safari</b>.</li><li>Tap the share button, then <b>Add to Home Screen</b>.</li><li>Open Hearth from there and turn on notifications under You.</li></ol>
    : <>{pic && <img src={pic} alt="Code for the address of the app" width={200} height={200} className="qrc" />}<p>Scan this with the camera of your Android phone.</p></>;
  if (!page) return <div className="stack getapp">{body}<button className="btn ghost" onClick={() => void shareText("Hearth as an app", url)}><Icon n="share" />Send the link to somebody</button></div>;
  return <main className="door"><div className="door-in getapp"><img src="/icon.svg" alt="" width={56} height={56} className="mark" /><h1>{ios ? "Hearth on your iPhone" : "Hearth for Android"}</h1><p className="sub">{ios ? "It looks and works like an app." : "Calls ring and messages arrive, also when Hearth is closed."}</p>{body}<p className="hint">You need an account. Only people with an invitation can make one.</p></div></main>;
}
