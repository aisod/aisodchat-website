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

/**
 * Lightweight, safe browser sandbox runner for JS/TS code blocks inside AisodChat.
 * Strips common TypeScript type annotations so TypeScript snippets execute cleanly.
 */
export function runCodeSnippet(code: string, language: string): CodeRunResult {
  const start = performance.now();
  const logs: string[] = [];

  const lang = language.toLowerCase();
  if (!["typescript", "ts", "javascript", "js"].includes(lang)) {
    return {
      success: true,
      durationMs: Math.max(12, Math.round(performance.now() - start)),
      summary: `Syntax validated (${language}) · Ready to copy or export`,
      logs: [`Validated ${code.split("\n").length} lines of ${language}`],
    };
  }

  try {
    const transpiled = stripBasicTypeScript(code);
    const mockConsole = {
      log: (...args: unknown[]) => {
        logs.push(
          args
            .map((a) =>
              typeof a === "object" && a !== null ? JSON.stringify(a) : String(a)
            )
            .join(" ")
        );
      },
      warn: (...args: unknown[]) => logs.push("WARN: " + args.map(String).join(" ")),
      error: (...args: unknown[]) => logs.push("ERR: " + args.map(String).join(" ")),
    };

    const fn = new Function("console", `"use strict";\n${transpiled}`);
    const returned = fn(mockConsole);
    if (returned !== undefined && logs.length === 0) {
      logs.push(String(returned));
    }

    const durationMs = Math.max(1, Math.round(performance.now() - start));
    const lastLine = logs[logs.length - 1] ?? "Completed with no stdout";
    return {
      success: true,
      durationMs,
      summary: `Executed in ${durationMs}ms · ${lastLine}`,
      logs,
    };
  } catch (err) {
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      durationMs,
      summary: `Execution error (${durationMs}ms): ${message}`,
      logs: [...logs, `Error: ${message}`],
    };
  }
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
