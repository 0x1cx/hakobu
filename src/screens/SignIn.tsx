import { useState } from "react";
import { Tile } from "../components/Tile";
import { Mascot } from "../components/Mascot";

// Static design: the three steps are local view switches only, nothing is sent anywhere.
export function SignIn() {
  const [step, setStep] = useState<"start" | "code" | "key">("start");
  const link = { border: 0, background: "transparent", color: "var(--muted)", fontSize: 12, textDecoration: "underline", textUnderlineOffset: 3 };

  return (
    <div style={{ flex: 1, minHeight: 0, display: "grid", placeItems: "center" }}>
      <Tile tag="hako@torbox ~ sign in" style={{ width: 440, padding: "26px 28px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
        <Mascot state={step === "code" ? "downloading" : "idle"} />

        {step === "start" && (
          <>
            <div>connect your TorBox account to start</div>
            <button className="btn primary" style={{ width: "100%", height: 38, borderRadius: 9, fontSize: 12.5 }} onClick={() => setStep("code")}>sign in with torbox</button>
            <button style={link} onClick={() => setStep("key")}>paste an API key instead</button>
          </>
        )}

        {step === "code" && (
          <>
            <div>enter this code on torbox.app</div>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "0.3em", color: "var(--accent)", paddingLeft: "0.3em" }}>482913</div>
            <div className="muted">torbox.app/link</div>
            <button className="btn primary" style={{ width: "100%", height: 38, borderRadius: 9, fontSize: 12.5 }}>open torbox.app in the browser</button>
            <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
              <span className="muted">waiting · code expires in 9:41</span>
              <button style={link} onClick={() => setStep("start")}>cancel</button>
            </div>
          </>
        )}

        {step === "key" && (
          <>
            <div>paste the API key from your TorBox settings</div>
            <input className="input" type="password" aria-label="API key" placeholder="api key" style={{ width: "100%" }} />
            <button className="btn primary" style={{ width: "100%", height: 38, borderRadius: 9, fontSize: 12.5 }}>check key</button>
            <button style={link} onClick={() => setStep("start")}>back</button>
          </>
        )}

        <div className="dash" style={{ width: "100%" }} />
        <div className="muted" style={{ fontSize: 12 }}>the key stays in the windows credential store<br />unofficial client, not affiliated with TorBox</div>
      </Tile>
    </div>
  );
}
