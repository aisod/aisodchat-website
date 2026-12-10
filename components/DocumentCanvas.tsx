"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  PlayIcon,
} from "./Icons";
import type { CodeRunResult, DocumentItem } from "@/lib/types";
import { runCodeSnippet } from "@/lib/aisod-engine";
import {
  exportDocument,
  htmlToMarkdown,
  markdownToHtml,
  type ExportFormat,
} from "@/lib/doc-format";

interface DocumentCanvasProps {
  document: DocumentItem;
  onClose: () => void;
  onUpdateDocument: (docId: string, newContent: string, note?: string) => void;
  onSaveEdit: (docId: string, newContent: string) => void;
  onRename: (docId: string, title: string) => void;
  onSelectVersion: (docId: string, version: number) => void;
}

const EXPORTS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: "pdf", label: "PDF", hint: "Opens Save as PDF" },
  { id: "docx", label: "Word", hint: ".doc" },
  { id: "html", label: "Web page", hint: ".html" },
  { id: "txt", label: "Plain text", hint: ".txt" },
];

function ToolbarButton({
  label,
  title,
  onClick,
  className = "",
}: {
  label: React.ReactNode;
  title: string;
  onClick: () => void;
  className?: string;
}) {
return (
  <button
    type="button"
    title={title}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`h-7 min-w-7 px-1.5 rounded-md text-[12.5px] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer ${className}`}
  >
    {label}
  </button>
);
}

export function DocumentCanvas({
  document: doc,
  onClose,
  onUpdateDocument,
  onSaveEdit,
  onRename,
  onSelectVersion,
}: DocumentCanvasProps) {
  const isCode = doc.kind === "code";
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [runResult, setRunResult] = useState<CodeRunResult | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [titleDraft, setTitleDraft] = useState(doc.title);

  // Selection AI bubble
  const [bubble, setBubble] = useState<{ top: number; left: number } | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const editorRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastSavedRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const rangeRef = useRef<Range | null>(null);

  const activeVersionObj =
    doc.versions.find((v) => v.version === doc.currentVersion) ??
    doc.versions[doc.versions.length - 1];
  const content = activeVersionObj?.content ?? "";
  const [codeDraft, setCodeDraft] = useState(content);

  // Load content into the editable page when it changes from outside (AI edits, version switch)
  useEffect(() => {
    if (isCode || !editorRef.current) return;
    if (content !== lastSavedRef.current) {
      editorRef.current.innerHTML = markdownToHtml(content);
      lastSavedRef.current = content;
    }
  }, [content, isCode]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const flushSave = () => {
    if (!editorRef.current) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const md = htmlToMarkdown(editorRef.current);
    if (md !== lastSavedRef.current) {
      lastSavedRef.current = md;
      onSaveEdit(doc.id, md);
    }
    setSaveState("saved");
  };

  const scheduleSave = () => {
    setSaveState("saving");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(flushSave, 900);
  };

  const currentMarkdown = () =>
    isCode ? codeDraft : editorRef.current ? htmlToMarkdown(editorRef.current) : content;

  const handleCopy = () => {
    navigator.clipboard?.writeText(
      isCode ? codeDraft : editorRef.current?.innerText ?? content
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExport = (format: ExportFormat) => {
    setExportMenuOpen(false);
    if (!isCode) flushSave();
    exportDocument(doc.title, currentMarkdown(), format);
  };

  // Formatting toolbar (execCommand is still the most reliable cross-browser way for contentEditable)
  const format = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    window.document.execCommand(cmd, false, value);
    scheduleSave();
  };

  // Show the "Ask Aisod" bubble when text is selected inside the page
  useEffect(() => {
    if (isCode) return;
    const onSelection = () => {
      if (aiBusy) return;
      const sel = window.getSelection();
      const editor = editorRef.current;
      const scroller = scrollRef.current;
      if (!sel || sel.rangeCount === 0 || !editor || !scroller) return;
      const range = sel.getRangeAt(0);
      if (sel.isCollapsed || !editor.contains(range.commonAncestorContainer)) {
        // Keep the bubble open while the user types in its own input
        if (!(window.document.activeElement as HTMLElement)?.dataset?.aiBubble) {
          setBubble(null);
        }
        return;
      }
      if (sel.toString().trim().length < 3) return;
      rangeRef.current = range.cloneRange();
      const rect = range.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      setBubble({
        top: rect.top - box.top + scroller.scrollTop - 52,
        left: Math.max(8, Math.min(rect.left - box.left + rect.width / 2 - 170, box.width - 348)),
      });
      setAiError(null);
    };
    window.document.addEventListener("selectionchange", onSelection);
    return () => window.document.removeEventListener("selectionchange", onSelection);
  }, [isCode, aiBusy]);

  const runAiEdit = async (action: "shorter" | "clearer" | "expand" | "custom") => {
    const range = rangeRef.current;
    const editor = editorRef.current;
    if (!range || !editor || aiBusy) return;
    const selected = range.toString().trim();
    const instruction =
      action === "shorter"
        ? "Make it noticeably shorter while keeping the meaning."
        : action === "clearer"
          ? "Make it clearer and easier to read."
          : action === "expand"
            ? "Expand it with one or two more useful sentences of detail."
            : aiPrompt.trim();
    if (!selected || !instruction) return;

    setAiBusy(true);
    setAiError(null);
    try {
      const res = await fetch("/api/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: selected, instruction, context: editor.innerText }),
      });
      const json = (await res.json()) as { text?: string; error?: string };
      if (!res.ok || !json.text) throw new Error(json.error || "Rewrite failed.");
      const clean = json.text.replace(/\*\*|__|`/g, "").replace(/^#+\s+/, "");
      range.deleteContents();
      range.insertNode(window.document.createTextNode(clean));
      window.getSelection()?.removeAllRanges();
      const md = htmlToMarkdown(editor);
      lastSavedRef.current = md;
      onUpdateDocument(doc.id, md, action === "custom" ? instruction : `AI edit (${action})`);
      setBubble(null);
      setAiPrompt("");
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Rewrite failed.");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <section className="flex-1 min-w-0 flex flex-col h-full bg-[var(--bg-canvas)] border-l border-[var(--border-hairline)]">
      {/* Header */}
      <header className="h-14 px-4 sm:px-5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-canvas)]">
        <div className="flex items-center gap-2 min-w-0">
          <input
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              const t = titleDraft.trim();
              if (t && t !== doc.title) onRename(doc.id, t);
              else setTitleDraft(doc.title);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            title="Rename document"
            className="min-w-0 w-[min(320px,40vw)] bg-transparent text-[14.5px] font-semibold text-[var(--ink-primary)] truncate rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-subtle)] focus:outline-none"
          />

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setVersionMenuOpen((v) => !v)}
              className="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--ink-secondary)] flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>v{doc.currentVersion}</span>
              <ChevronDownIcon size={12} />
            </button>
            {versionMenuOpen && (
              <div
                className="absolute left-0 mt-1.5 w-60 max-h-[320px] overflow-y-auto rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-1.5 z-30 animate-fade-up"
                style={{ boxShadow: "var(--shadow-popover)" }}
              >
                {[...doc.versions].reverse().map((ver) => (
                  <button
                    key={ver.version}
                    type="button"
                    onClick={() => {
                      if (!isCode) flushSave();
                      onSelectVersion(doc.id, ver.version);
                      setVersionMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      ver.version === doc.currentVersion
                        ? "bg-[var(--bg-active)] text-[#0066FF]"
                        : "hover:bg-[var(--bg-hover)] text-[var(--ink-primary)]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[12.5px] font-semibold">
                      <span>Version {ver.version}</span>
                      <span className="text-[11px] font-normal text-[var(--ink-faint)]">
                        {ver.updatedAt}
                      </span>
                    </div>
                    {ver.note && (
                      <div className="text-[11.5px] text-[var(--ink-muted)] truncate mt-0.5">
                        {ver.note}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isCode && (
            <span className="hidden md:inline text-[11.5px] text-[var(--ink-faint)] shrink-0">
              {saveState === "saving" ? "Saving…" : "Saved"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isCode && (
            <button
              type="button"
              onClick={() => setRunResult(runCodeSnippet(codeDraft, doc.language || "typescript"))}
              className="h-8 px-3 rounded-lg bg-[#0066FF] hover:bg-[#0055DD] text-white text-[12.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <PlayIcon size={11} />
              Run
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            title="Copy text"
            className="h-8 w-8 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            {copied ? <CheckIcon size={14} className="text-emerald-600" /> : <CopyIcon size={14} />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((e) => !e)}
              className="h-8 px-3 rounded-lg bg-[#0066FF] hover:bg-[#0055DD] text-white text-[12.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <DownloadIcon size={13} />
              <span>Export</span>
            </button>
            {exportMenuOpen && (
              <div
                className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-1 z-30 animate-fade-up"
                style={{ boxShadow: "var(--shadow-popover)" }}
              >
                {(isCode ? EXPORTS.filter((e) => e.id === "txt") : EXPORTS).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleExport(opt.id)}
                    className="w-full px-3 py-2 rounded-lg text-left text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-between cursor-pointer"
                  >
                    <span className="font-medium">{opt.label}</span>
                    <span className="text-[11px] text-[var(--ink-faint)]">{opt.hint}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!isCode) flushSave();
              onClose();
            }}
            title="Close Canvas"
            className="h-8 w-8 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <CloseIcon size={16} />
          </button>
        </div>
      </header>

      {runResult && (
        <div
          className={`px-5 py-2.5 border-b text-[12.5px] font-mono flex items-center justify-between ${
            runResult.success
              ? "bg-emerald-50 [[data-theme=dark]_&]:bg-emerald-950/40 border-emerald-200/80 text-emerald-800 [[data-theme=dark]_&]:text-emerald-300"
              : "bg-red-50 [[data-theme=dark]_&]:bg-red-950/40 border-red-200/80 text-red-700 [[data-theme=dark]_&]:text-red-300"
          }`}
        >
          <span>
            {runResult.success ? "✓ " : "! "}
            {runResult.summary}
          </span>
          <button type="button" onClick={() => setRunResult(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <CloseIcon size={13} />
          </button>
        </div>
      )}

      {isCode ? (
        <div className="flex-1 flex flex-col min-h-0 p-6 max-w-[760px] w-full mx-auto">
          <textarea
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value)}
            onBlur={() => {
              if (codeDraft.trim() !== content.trim()) onSaveEdit(doc.id, codeDraft);
            }}
            spellCheck={false}
            className="flex-1 w-full p-4 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] font-mono text-[13px] leading-relaxed text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]/50 resize-none"
          />
        </div>
      ) : (
        <>
          {/* Formatting toolbar */}
          <div className="h-11 px-4 border-b border-[var(--border-hairline)] flex items-center gap-0.5 shrink-0 overflow-x-auto">
            <ToolbarButton label={<b>B</b>} title="Bold (Ctrl+B)" onClick={() => format("bold")} />
            <ToolbarButton label={<i>I</i>} title="Italic (Ctrl+I)" onClick={() => format("italic")} />
            <span className="w-px h-4 bg-[var(--border-hairline)] mx-1.5" />
            <ToolbarButton label="Title" title="Title" onClick={() => format("formatBlock", "H1")} />
            <ToolbarButton label="Heading" title="Heading" onClick={() => format("formatBlock", "H2")} />
            <ToolbarButton label="Subheading" title="Subheading" onClick={() => format("formatBlock", "H3")} />
            <ToolbarButton label="Text" title="Normal text" onClick={() => format("formatBlock", "P")} />
            <span className="w-px h-4 bg-[var(--border-hairline)] mx-1.5" />
            <ToolbarButton label="• List" title="Bulleted list" onClick={() => format("insertUnorderedList")} />
            <ToolbarButton label="1. List" title="Numbered list" onClick={() => format("insertOrderedList")} />
            <ToolbarButton label="Quote" title="Quote" onClick={() => format("formatBlock", "BLOCKQUOTE")} />
            <span className="w-px h-4 bg-[var(--border-hairline)] mx-1.5" />
            <ToolbarButton label="↶" title="Undo (Ctrl+Z)" onClick={() => format("undo")} />
            <ToolbarButton label="↷" title="Redo (Ctrl+Y)" onClick={() => format("redo")} />
            <span className="ml-auto pl-3 text-[11.5px] text-[var(--ink-faint)] whitespace-nowrap hidden lg:inline">
              Type anywhere · select text to ask Aisod
            </span>
          </div>

          <div ref={scrollRef} className="relative flex-1 overflow-y-auto px-4 sm:px-10 py-8 bg-[var(--bg-sidebar)]/40">
            {/* The page */}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              spellCheck
              onInput={scheduleSave}
              onBlur={() => {
                if (saveTimerRef.current) flushSave();
              }}
              className="doc-page max-w-[720px] min-h-[calc(100%-1rem)] mx-auto px-8 sm:px-14 py-12 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] shadow-sm focus:outline-none"
            />

            {/* Ask Aisod bubble on selection */}
            {bubble && (
              <div
                className="absolute z-30 w-[340px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-2 animate-fade-up"
                style={{ top: Math.max(4, bubble.top), left: bubble.left, boxShadow: "var(--shadow-popover)" }}
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== "INPUT") e.preventDefault();
                }}
              >
                {aiBusy ? (
                  <div className="h-8 px-2 flex items-center gap-2 text-[12.5px] font-medium text-[#0066FF]">
                    <span className="inline-flex items-center gap-[3px]">
                      <span className="w-[4px] h-[4px] rounded-full bg-[#00C6FF] thinking-dot-1" />
                      <span className="w-[4px] h-[4px] rounded-full bg-[#0066FF] thinking-dot-2" />
                      <span className="w-[4px] h-[4px] rounded-full bg-[#00A3FF] thinking-dot-3" />
                    </span>
                    <span className="thinking-shimmer">Aisod is rewriting your selection…</span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1">
                      {(["shorter", "clearer", "expand"] as const).map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => runAiEdit(a)}
                          className="h-8 px-2.5 rounded-lg hover:bg-[var(--bg-active)] text-[12.5px] font-medium text-[var(--ink-primary)] capitalize cursor-pointer"
                        >
                          {a}
                        </button>
                      ))}
                      <input
                        data-ai-bubble="1"
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            runAiEdit("custom");
                          }
                          if (e.key === "Escape") setBubble(null);
                        }}
                        placeholder="Ask Aisod…"
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none"
                      />
                    </div>
                    {aiError && <div className="px-2 pt-1.5 text-[12px] text-red-500">{aiError}</div>}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
