"use client";

import { useEffect } from "react";
import { reportBrowserError } from "@/lib/browser-errors";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => reportBrowserError("render", error), [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui", margin: "15vh auto", textAlign: "center", padding: 24 }}>
        <h1>Couldn’t load AisodChat</h1>
        <p>Something went wrong while opening this page.</p>
        <button style={{ padding: "10px 20px", cursor: "pointer" }} onClick={retry}>Try again</button>
      </body>
    </html>
  );
}
