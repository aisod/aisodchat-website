"use client";

import React, { useState } from "react";
import { CheckIcon, CopyIcon, PlayIcon } from "./Icons";
import { canRunSnippet } from "@/lib/aisod-engine";
import type { CodeRunResult } from "@/lib/types";

export interface RichMessageContentProps {
  messageId: string;
  content: string;
  isStreaming?: boolean;
  copiedId?: string | null;
  runResults?: Record<string, CodeRunResult>;
  onCopy?: (id: string, text: string) => void;
  onRunCode?: (key: string, code: string, lang: string) => void;
  onOpenCodeInCanvas?: (title: string, code: string, language: string) => void;
}

export function RichMessageContent({
  messageId,
  content,
  isStreaming,
  copiedId: externalCopiedId,
  runResults,
  onCopy: externalOnCopy,
  onRunCode,
  onOpenCodeInCanvas,
}: RichMessageContentProps) {
  const [localCopiedId, setLocalCopiedId] = useState<string | null>(null);
  const copiedId = externalOnCopy ? externalCopiedId ?? null : localCopiedId;
  const handleCopy =
    externalOnCopy ??
    ((id: string, text: string) => {
      void navigator.clipboard?.writeText(text).catch(() => {});
      setLocalCopiedId(id);
      setTimeout(() => setLocalCopiedId((prev) => (prev === id ? null : prev)), 1800);
    });

  // Drop web-citation markers like ^1,3^ (sources are shown as links above the answer)
  const cleaned = content.replace(/\^\d+(?:\s*,\s*\d+)*\^/g, "");

  const segments: Array<
    | { kind: "text"; text: string }
    | { kind: "code"; language: string; code: string; index: number }
  > = [];

  const regex = /```(\w+)?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let blockIndex = 0;

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: cleaned.slice(lastIndex, match.index) });
    }
    segments.push({
      kind: "code",
      language: match[1] || "typescript",
      code: match[2].trimEnd(),
      index: blockIndex++,
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < cleaned.length) {
    segments.push({ kind: "text", text: cleaned.slice(lastIndex) });
  }

  return (
    <div className="wrap-anywhere space-y-3 text-[14.5px] leading-[1.68] text-[var(--ink-primary)]">
      {segments.map((seg, i) => {
        if (seg.kind === "code") {
          const codeKey = `${messageId}-code-${seg.index}`;
          const result = runResults?.[codeKey];
          return (
            <div
              key={codeKey}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] overflow-hidden"
            >
              {/* Code Header Bar with Copy (+ Canvas/Run when interactive) */}
              <div className="flex flex-wrap gap-2 items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70">
                <span className="text-[12px] font-mono text-[var(--ink-muted)]">
                  {seg.language}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(codeKey, seg.code)}
                    className="h-7 px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedId === codeKey ? (
                      <>
                        <CheckIcon size={12} className="text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon size={12} />
                        Copy
                      </>
                    )}
                  </button>
                  {onOpenCodeInCanvas && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCodeInCanvas(
                          `Snippet.${seg.language === "typescript" ? "ts" : seg.language === "javascript" ? "js" : seg.language}`,
                          seg.code,
                          seg.language
                        )
                      }
                      className="flex h-7 px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] items-center gap-1 transition-colors cursor-pointer"
                    >
                      Canvas
                    </button>
                  )}
                  {onRunCode && canRunSnippet(seg.language) && (
                    <button
                      type="button"
                      onClick={() => onRunCode(codeKey, seg.code, seg.language)}
                      className="h-7 px-3 rounded-lg bg-[#0066FF] hover:bg-[#0055DD] text-white text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <PlayIcon size={11} />
                      Run
                    </button>
                  )}
                </div>
              </div>

              {/* Code Body */}
              <pre className="p-4 overflow-x-auto text-[13px] leading-[1.6] font-mono text-[var(--ink-primary)]">
                <code>{seg.code}</code>
              </pre>

              {/* Inline Execution Result Strip */}
              {result && (
                <div
                  className={`px-3.5 py-2.5 border-t text-[12.5px] font-medium flex flex-col gap-1 ${
                    result.success
                      ? "bg-emerald-50/85 border-emerald-200/80 text-emerald-800"
                      : "bg-red-50/85 border-red-200/80 text-red-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] text-white shrink-0 ${
                        result.success ? "bg-emerald-600" : "bg-red-600"
                      }`}
                    >
                      {result.success ? "✓" : "!"}
                    </span>
                    <span className="font-mono text-[12px]">{result.summary}</span>
                  </div>
                  {result.logs.length > 1 && (
                    <div className="pl-6 font-mono text-[11.5px] opacity-80 space-y-0.5">
                      {result.logs.slice(0, -1).map((line, li) => (
                        <div key={li}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }

        return (
          <div key={i} className="space-y-2">
            {renderSimpleMarkdown(seg.text)}
            {isStreaming && i === segments.length - 1 && (
              <span className="inline-block w-1.5 h-4 bg-[#0066FF] ml-0.5 align-middle animate-pulse rounded-xs" />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function renderSimpleMarkdown(text: string) {
  // Strip Venice web-citation markers like ^1^ or ^1,8^ (sources are shown separately)
  const lines = text.replace(/\^\d+(?:[,\s]*\d+)*\^/g, "").trim().split("\n");
  const elements: React.ReactNode[] = [];
  let listBuffer: { ordered: boolean; items: string[] } | null = null;

  const flushList = (key: string) => {
    if (!listBuffer) return;
    if (listBuffer.ordered) {
      elements.push(
        <ol key={key} className="list-decimal pl-5 space-y-1.5">
          {listBuffer.items.map((item, idx) => (
            <li key={idx}>{formatInline(item)}</li>
          ))}
        </ol>
      );
    } else {
      elements.push(
        <ul key={key} className="list-disc pl-5 space-y-1.5">
          {listBuffer.items.map((item, idx) => (
            <li key={idx}>{formatInline(item)}</li>
          ))}
        </ul>
      );
    }
    listBuffer = null;
  };

  let tableRows: string[][] = [];
  const flushTable = (key: string) => {
    if (tableRows.length === 0) return;
    const [head, ...body] = tableRows;
    elements.push(
      <div key={key} className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
        <table className="w-full [overflow-wrap:normal] text-[13.5px] border-collapse">
          <thead className="bg-[var(--bg-subtle)]">
            <tr>
              {head.map((c, ci) => (
                <th key={ci} className="text-left font-semibold px-3 py-2 border-b border-[var(--border-hairline)]">
                  {formatInline(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr key={ri} className="border-b last:border-b-0 border-[var(--border-hairline)]">
                {row.map((c, ci) => (
                  <td key={ci} className="px-3 py-2 align-top">
                    {formatInline(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (/^\|.*\|$/.test(line)) {
      flushList(`list-${idx}`);
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) tableRows.push(cells);
      return;
    }
    flushTable(`table-${idx}`);
    if (!line) {
      flushList(`list-${idx}`);
      return;
    }

    const ulMatch = line.match(/^[-•*]\s+(.*)$/);
    const olMatch = line.match(/^\d+\.\s+(.*)$/);

    if (ulMatch) {
      if (listBuffer && listBuffer.ordered) flushList(`list-${idx}`);
      if (!listBuffer) listBuffer = { ordered: false, items: [] };
      listBuffer.items.push(ulMatch[1]);
      return;
    }

    if (olMatch) {
      if (listBuffer && !listBuffer.ordered) flushList(`list-${idx}`);
      if (!listBuffer) listBuffer = { ordered: true, items: [] };
      listBuffer.items.push(olMatch[1]);
      return;
    }

    flushList(`list-${idx}`);

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      elements.push(<hr key={idx} className="border-[var(--border-hairline)] my-1" />);
    } else if (line.startsWith("#### ")) {
      elements.push(
        <h4 key={idx} className="text-[14.5px] font-semibold pt-1">
          {formatInline(line.slice(5))}
        </h4>
      );
    } else if (line.startsWith("# ")) {
      elements.push(
        <h1 key={idx} className="text-[20px] font-semibold pt-1.5">
          {formatInline(line.slice(2))}
        </h1>
      );
    } else if (line.startsWith("### ")) {
      elements.push(
        <h3 key={idx} className="text-[15.5px] font-semibold pt-1">
          {formatInline(line.slice(4))}
        </h3>
      );
    } else if (line.startsWith("## ")) {
      elements.push(
        <h2 key={idx} className="text-[17px] font-semibold pt-1.5">
          {formatInline(line.slice(3))}
        </h2>
      );
    } else if (line.startsWith("> ")) {
      elements.push(
        <blockquote
          key={idx}
          className="px-4 py-2.5 rounded-xl bg-[var(--bg-active)]/55 border border-[#0066FF]/20 text-[13.5px] text-[var(--ink-primary)]"
        >
          {formatInline(line.slice(2))}
        </blockquote>
      );
    } else {
      elements.push(<p key={idx}>{formatInline(line)}</p>);
    }
  });

  flushList("list-end");
  flushTable("table-end");
  return elements;
}

export function formatInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|(?<![*\w])\*[^*\s][^*]*\*(?!\*))/g);
  return parts.map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) {
      return (
        <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-[#0066FF] underline underline-offset-2">
          {link[1]}
        </a>
      );
    }
    if (/^\*[^*\s][^*]*\*$/.test(part)) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-[var(--ink-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono text-[12.5px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}
