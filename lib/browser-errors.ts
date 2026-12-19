const seen = new Set<string>();

export function reportBrowserError(source: "runtime" | "promise" | "render" | "sync", error?: unknown) {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  const page = path.startsWith("/share/") ? "share" : path === "/copy" ? "copy" : path === "/" ? "workspace" : "other";
  const kind = error instanceof TypeError ? "TypeError" : error instanceof ReferenceError ? "ReferenceError" : "Error";
  const key = `${source}.${page}.${kind}`;
  if (seen.has(key)) return;
  seen.add(key);
  void fetch("/api/errors", {
    method: "POST", body: key, keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
  }).catch(() => {});
}
