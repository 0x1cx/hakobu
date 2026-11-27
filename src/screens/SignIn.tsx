import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Tile } from "../components/Tile";
import { Mascot } from "../components/Mascot";
import { call, errorText, inTauri, type SignInCode } from "../api";
import { useStore } from "../store/store";
import { fmtEta } from "../format";

type Code = { code: string; url: string; deadline: number };

function signedIn() {
  useStore.getState().set({ signedIn: true, source: "account", screen: "downloads", loaded: false, torrents: [], me: null, api: null });
}

export function SignIn() {
  const [step, setStep] = useState<"start" | "code" | "key">("start");
  const [code, setCode] = useState<Code | null>(null);
  const [now, setNow] = useState(Date.now());
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const hasKey = useStore((s) => s.signedIn);
  const link = { border: 0, background: "transparent", color: "var(--muted)", fontSize: 12, textDecoration: "underline", textUnderlineOffset: 3 };
  const big = { width: "100%", height: 38, borderRadius: 9, fontSize: 12.5 };

  useEffect(() => {
    if (step !== "code") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [step]);

  // Leaving the screen ends a device sign-in that is still waiting.
  useEffect(() => () => { if (inTauri) invoke("sign_in_cancel"); }, []);

  const start = async () => {
    setError("");
    if (!inTauri) {
      // A plain browser has no backend: show the design with a sample code.
      setCode({ code: "482913", url: "tor.box/link", deadline: Date.now() + 581000 });
      return setStep("code");
    }
    setBusy(true);
    try {
      const c = await call<SignInCode>("sign_in_start");
      setCode({ code: c.code, url: c.url, deadline: Date.now() + c.expires_in * 1000 });
      setNow(Date.now());
      setStep("code");
      setBusy(false);
      await call("sign_in_wait");
      signedIn();
    } catch (e) {
      const err = e as { code?: string };
      if (err.code !== "CANCELLED") setError(errorText(e));
      setStep("start");
      setBusy(false);
    }
  };

  const cancel = () => {
    if (inTauri) invoke("sign_in_cancel");
    else setStep("start");
  };

  const openPage = () => {
    if (inTauri) invoke("sign_in_open").catch((e) => setError(errorText(e)));
  };

  const checkKey = async () => {
    if (!inTauri) return;
    setError("");
    setBusy(true);
    const k = key;
    setKey("");
    try {
      await call("set_key", { key: k });
      signedIn();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center" }}>
      <Tile tag="hako@torbox ~ sign in" style={{ width: 440, padding: "26px 28px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
        <Mascot state={error ? "error" : step === "code" ? "downloading" : "idle"} />

        {step === "start" && (
          <>
            <div>connect your TorBox account to start</div>
            <button className="btn primary" style={big} disabled={busy} onClick={start}>sign in with torbox</button>
            <button style={link} onClick={() => { setError(""); setStep("key"); }}>paste an API key instead</button>
            {hasKey !== false && <button style={link} onClick={() => useStore.getState().set({ screen: "downloads" })}>back to the app</button>}
          </>
        )}

        {step === "code" && code && (
          <>
            <div>enter this code on torbox.app</div>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "0.3em", color: "var(--accent)", paddingLeft: "0.3em", userSelect: "text" }}>{code.code}</div>
            <div className="muted">{code.url}</div>
            <button className="btn primary" style={big} onClick={openPage}>open torbox.app in the browser</button>
            <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
              <span className="muted">waiting · code expires in {fmtEta(Math.max(0, Math.round((code.deadline - now) / 1000)))}</span>
              <button style={link} onClick={cancel}>cancel</button>
            </div>
          </>
        )}

        {step === "key" && (
          <>
            <div>paste the API key from your TorBox settings</div>
            <input className="input" type="password" aria-label="API key" placeholder="api key" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && checkKey()} style={{ width: "100%" }} />
            <button className="btn primary" style={big} disabled={busy || !key.trim()} onClick={checkKey}>{busy ? "checking…" : "check key"}</button>
            <button style={link} onClick={() => { setError(""); setStep("start"); }}>back</button>
          </>
        )}

        {error && <div style={{ color: "var(--red)" }}>{error}</div>}
        <div className="dash" style={{ width: "100%" }} />
        <div className="muted" style={{ fontSize: 12 }}>the key stays in the windows credential store<br />unofficial client, not affiliated with TorBox</div>
      </Tile>
    </div>
  );
}
