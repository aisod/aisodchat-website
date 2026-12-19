"use client";

import { useEffect, useState } from "react";

// Opened from the "Copy code" button in the sign-in email: /copy#123456
// The code lives in the URL hash, so it is never sent to the server.
export default function CopyCodePage() {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  useEffect(() => {
    const value = window.location.hash.replace(/\D/g, "").slice(0, 6);
    setCode(value);
    if (value) void copy(value); // Works when the browser allows it; otherwise tap the button.
  }, []);

  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg-canvas)", color: "var(--ink-primary)", fontFamily: "var(--font-geist-sans), system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 380, textAlign: "center" }}>
        <img src="/icon-192.png" alt="AisodChat" width={48} height={48} style={{ borderRadius: 12, margin: "0 auto 16px" }} />
        <h1 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 20px" }}>Your AisodChat code</h1>
        <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 20 }}>
          {(code || "------").split("").map((d, i) => (
            <div key={i} style={{ width: 40, height: 52, lineHeight: "52px", fontSize: 28, borderRadius: 8, background: "var(--bg-subtle)", border: "1px solid var(--border-strong)" }}>{d}</div>
          ))}
        </div>
        <button
          onClick={() => code && copy(code)}
          disabled={!code}
          style={{ background: "#0b5394", color: "#fff", border: 0, borderRadius: 24, padding: "12px 28px", fontSize: 15, fontWeight: 500, cursor: "pointer" }}
        >
          {copied ? "Copied ✓" : "Copy code"}
        </button>
        <p style={{ marginTop: 16, fontSize: 13, color: "var(--ink-muted)" }}>
          {copied ? "Now go back to AisodChat and paste it." : "Tap Copy code, then paste it into AisodChat."}
        </p>
      </div>
    </main>
  );
}
