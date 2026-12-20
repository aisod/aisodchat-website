import {
  AppSettings,
  ChatThread,
  CodeRunResult,
  DocumentItem,
  MemoryItem,
  ProjectItem,
} from "./types";

export const DEFAULT_SETTINGS: AppSettings = {
  defaultModel: "aisod-3a",
  defaultReasoning: "balanced",
  appearance: "light",
  language: "English (US)",
  sendOnEnter: true,
  crossChatMemory: true,
  voicePreset: "nova",
  voiceSpeed: 1.0,
  voiceAutoInterrupt: true,
  customInstructions: "",
  responseStyle: "Balanced",
  allowModelImprovement: false,
  uncensoredConfirmed: true,
  emailNotifications: true,
};

export const INITIAL_MEMORIES: MemoryItem[] = [];

export const INITIAL_PROJECTS: ProjectItem[] = [];

export const INITIAL_DOCUMENTS: DocumentItem[] = [];

export const INITIAL_THREADS: ChatThread[] = [];

export function canRunSnippet(language: string) {
  return ["javascript", "js", "ts", "typescript"].includes(language.toLowerCase());
}

// The frame has an opaque origin, no storage access and no network permissions.
// Only the disposable worker executes the snippet. Its input never becomes HTML.
const runnerFrame = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:">
<script>
addEventListener("message", ({ data, ports }) => {
  const port = ports[0];
  const worker = new Worker(URL.createObjectURL(new Blob([data], { type: "text/javascript" })));
  worker.onerror = event => {
    event.preventDefault();
    port.postMessage({ error: event.message || "Execution failed" });
  };
  worker.onmessage = event => port.postMessage(event.data);
}, { once: true });
</script>`;

export async function runCodeSnippet(code: string, language: string): Promise<CodeRunResult> {
  const start = performance.now();
  if (!canRunSnippet(language)) {
    return { success: false, durationMs: 0, summary: "Run supports JavaScript and basic TypeScript.", logs: [] };
  }
  const source = /^ts$|^typescript$/i.test(language) ? stripBasicTypeScript(code) : code;
  const script = `
    "use strict";
    const logs = [];
    function log(...args) {
      if (logs.length < 100) logs.push(args.map(a =>
        typeof a === "object" ? JSON.stringify(a) : String(a)
      ).join(" ").slice(0, 2000));
    }
    (async function(console) {
      ${source}
    })({ log, warn: log, error: log }).then(value => {
      if (value !== undefined && !logs.length) log(value);
      postMessage({ logs });
    }, error => postMessage({ error: String(error), logs }));
  `;

  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.sandbox.add("allow-scripts");
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => finish("Execution stopped after 3 seconds."), 3000);
    function finish(error: string, logs: string[] = []) {
      clearTimeout(timeout);
      channel.port1.close();
      frame.remove();
      const durationMs = Math.round(performance.now() - start);
      const summary = error || `Executed in ${durationMs}ms · ${logs.at(-1) ?? "No output"}`;
      resolve({ success: !error, durationMs, summary, logs: error ? [...logs, error] : logs });
    }
    channel.port1.onmessage = ({ data }) => {
      const logs = Array.isArray(data?.logs)
        ? data.logs.slice(0, 100).filter((line: unknown) => typeof line === "string") : [];
      finish(typeof data?.error === "string" ? data.error : "", logs);
    };
    frame.onload = () => frame.contentWindow?.postMessage(script, "*", [channel.port2]);
    frame.srcdoc = runnerFrame;
    document.body.appendChild(frame);
  });
}

function stripBasicTypeScript(src: string): string {
  let out = src;

  // Remove interface and type alias declarations
  out = out.replace(/^\s*(?:export\s+)?interface\s+\w+[\s\S]*?^\s*\}/gm, "");
  out = out.replace(/^\s*(?:export\s+)?type\s+\w+\s*=\s*[^;]+;/gm, "");

  // Handle constructor parameter properties: constructor(private limit: number, private windowMs: number) {}
  out = out.replace(
    /constructor\s*\(([^)]*)\)\s*\{/g,
    (_match, params: string) => {
      const cleanParams: string[] = [];
      const assignments: string[] = [];
      for (const raw of params.split(",")) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const propMatch = trimmed.match(
          /^(?:public|private|protected|readonly)\s+(\w+)/
        );
        const stripped = trimmed
          .replace(/^(?:public|private|protected|readonly)\s+/, "")
          .replace(/\s*:\s*[^=]+/, "");
        cleanParams.push(stripped);
        if (propMatch) {
          assignments.push(`this.${propMatch[1]} = ${propMatch[1]};`);
        }
      }
      return `constructor(${cleanParams.join(", ")}) { ${assignments.join(" ")}`;
    }
  );

  // Strip access modifiers on class fields/methods
  out = out.replace(/\b(private|public|protected|readonly)\s+/g, "");

  // Strip generic instantiations like new Map<string, number[]>()
  out = out.replace(/new\s+(Map|Set|Array|Promise)<[^>]+>/g, "new $1");

  // Strip return type annotations on methods/functions: ): boolean {
  out = out.replace(/\)\s*:\s*[A-Za-z0-9_<>\[\]|\s&?]+(?=\s*\{)/g, ")");

  // Strip parameter type annotations: (key: string, now = Date.now())
  out = out.replace(
    /([(\[,]\s*\w+)\??\s*:\s*[A-Za-z0-9_<>\[\]|&]+(?=\s*[,)=])/g,
    "$1"
  );

  // Strip variable type annotations: const x: number = 1
  out = out.replace(
    /\b(const|let|var)\s+(\w+)\s*:\s*[A-Za-z0-9_<>\[\]|&\s]+(?=\s*=)/g,
    "$1 $2"
  );

  // Strip "as Type" assertions
  out = out.replace(/\s+as\s+[A-Za-z0-9_<>\[\]|]+/g, "");

  return out;
}

export function extractCodeBlocks(markdown: string): {
  language: string;
  code: string;
}[] {
  const blocks: { language: string; code: string }[] = [];
  const regex = /```(\w+)?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    blocks.push({
      language: match[1] || "text",
      code: match[2].trimEnd(),
    });
  }
  return blocks;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Maps the Settings language to a speech-recognition locale (voice mode + dictation). */
export function speechLocale(language: string): string {
  const map: Record<string, string> = {
    "English (US)": "en-US",
    "English (UK)": "en-GB",
    "Español": "es-ES",
    "Français": "fr-FR",
    "Deutsch": "de-DE",
    "日本語": "ja-JP",
  };
  return map[language] ?? "en-US";
}
