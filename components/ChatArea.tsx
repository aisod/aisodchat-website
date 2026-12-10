"use client";

import React, { useEffect, useRef, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import { DictationBar } from "./DictationBar";
import { ModelSwitcher } from "./ModelSwitcher";
import { ImageGenerationLoader } from "./ImageGenerationLoader";
import {
  ArrowUpIcon,
  BranchIcon,
  BulbIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DocumentIcon,
  DownloadIcon,
  GlobeIcon,
  MicIcon,
  MicOffIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  StopIcon,
  ThumbDownIcon,
  ThumbUpIcon,
  WaveformIcon,
} from "./Icons";
import {
  AISOD_MODELS,
  type AttachmentItem,
  type ChatMessage,
  type CodeRunResult,
  type DocumentItem,
  type ModelId,
  type ReasoningEffort,
} from "@/lib/types";
import { runCodeSnippet } from "@/lib/aisod-engine";
import { exportDocument } from "@/lib/doc-format";

interface ChatAreaProps {
  messages: ChatMessage[];
  modelId: ModelId;
  reasoningEffort: ReasoningEffort;
  thinkEnabled: boolean;
  webEnabled: boolean;
  imageMode: boolean;
  voiceActive: boolean;
  voiceStatus: "listening" | "thinking" | "speaking" | "muted";
  voiceInterimText: string;
  voiceError: string | null;
  isGenerating: boolean;
  sendOnEnter: boolean;
  speechLang?: string;
  compactMode?: boolean;
  documents: DocumentItem[];
  onToggleThink: () => void;
  onToggleWeb: () => void;
  onToggleImageMode: () => void;
  onChangeModel: (modelId: ModelId) => void;
  onChangeReasoning: (effort: ReasoningEffort) => void;
  onSendMessage: (text: string, attachments: AttachmentItem[]) => void;
  onStopGenerating: () => void;
  onOpenVoice: () => void;
  onInterruptVoice: () => void;
  onToggleVoiceMute: () => void;
  onStopVoice: () => void;
  onOpenDocument: (docId: string) => void;
  onOpenCodeInCanvas: (title: string, code: string, language: string) => void;
  onRegenerate: (messageId: string) => void;
  onBranchFrom: (messageId: string) => void;
  onFeedback: (messageId: string, value: "up" | "down") => void;
}

const QUICK_ACTIONS = [
  {
    id: "image",
    label: "Create an image",
    prompt: "",
    icon: "image" as const,
  },
  {
    id: "write",
    label: "Write or edit",
    prompt: "Draft a clean product specification document for my project.",
    icon: "edit" as const,
  },
  {
    id: "code",
    label: "Build & run code",
    prompt: "Write a clean TypeScript utility with a self-contained test run.",
    icon: "code" as const,
  },
  {
    id: "research",
    label: "Deep research",
    prompt: "Compare architecture tradeoffs and give me a clear recommendation.",
    icon: "spark" as const,
  },
];

export function ChatArea({
  messages,
  modelId,
  reasoningEffort,
  thinkEnabled,
  webEnabled,
  imageMode,
  voiceActive,
  voiceStatus,
  voiceInterimText,
  voiceError,
  isGenerating,
  sendOnEnter,
  speechLang = "en-US",
  compactMode = false,
  documents,
  onToggleThink,
  onToggleWeb,
  onToggleImageMode,
  onChangeModel,
  onChangeReasoning,
  onSendMessage,
  onStopGenerating,
  onOpenVoice,
  onInterruptVoice,
  onToggleVoiceMute,
  onStopVoice,
  onOpenDocument,
  onOpenCodeInCanvas,
  onRegenerate,
  onBranchFrom,
  onFeedback,
}: ChatAreaProps) {
  const [input, setInput] = useState("");
  const [dictating, setDictating] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [runResults, setRunResults] = useState<Record<string, CodeRunResult>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isEmpty = messages.length === 0;
  const isUncensored = modelId === "aisod-3a-uncensored";
  const modelMeta = AISOD_MODELS[modelId];

  const lastMessageLength = messages[messages.length - 1]?.content?.length ?? 0;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, lastMessageLength]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 180) + "px";
  }, [input]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((f, i) => {
      const kb = Math.max(1, Math.round(f.size / 1024));
      const baseItem: AttachmentItem = {
        id: "att-" + Date.now() + "-" + i,
        name: f.name,
        size: kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`,
        type: f.type || "file",
      };
      if (f.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = () => {
          setAttachments((prev) => [
            ...prev,
            { ...baseItem, dataUrl: typeof reader.result === "string" ? reader.result : undefined },
          ]);
        };
        reader.readAsDataURL(f);
      } else if (
        f.type.startsWith("text/") ||
        /json|xml|javascript|typescript|csv|yaml|markdown/.test(f.type) ||
        /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|js|jsx|ts|tsx|py|java|c|cc|cpp|h|cs|go|rs|rb|php|swift|kt|sql|sh|ps1|yml|yaml|toml|ini|env|log)$/i.test(f.name)
      ) {
        const reader = new FileReader();
        reader.onload = () => {
          const text = typeof reader.result === "string" ? reader.result : "";
          setAttachments((prev) => [
            ...prev,
            { ...baseItem, previewText: text.slice(0, 60000) },
          ]);
        };
        reader.readAsText(f);
      } else {
        setAttachments((prev) => [...prev, baseItem]);
      }
    });
    e.target.value = "";
  };

  const handleEditImageInComposer = (dataUrl: string, label = "generated-image.png") => {
    setAttachments([
      {
        id: `att-edit-${label}-${dataUrl.length}`,
        name: label,
        size: "Image",
        type: "image/png",
        dataUrl,
      },
    ]);
    if (!imageMode) onToggleImageMode();
    textareaRef.current?.focus();
  };

  const handleSubmit = (overridePrompt?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (!text && attachments.length === 0) return;
    onSendMessage(text || `Analyze attached file: ${attachments[0]?.name}`, attachments);
    setInput("");
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleRunCode = (key: string, code: string, lang: string) => {
    const res = runCodeSnippet(code, lang);
    setRunResults((prev) => ({ ...prev, [key]: res }));
  };

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const hasDraft = Boolean(input.trim() || attachments.length > 0);
  const isMultiline = input.includes("\n") || input.length > 72;

  const composerElement = (isCentered: boolean) => (
    <div
      className={`w-full ${
        isCentered
          ? "max-w-[680px]"
          : compactMode
          ? "max-w-full"
          : "max-w-[740px]"
      } mx-auto`}
    >
      {/* Subtle Uncensored Mode Indicator */}
      {isUncensored && (
        <div className="flex justify-center mb-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0066FF]" />
            <span>Aisod 3A Uncensored · Direct mode</span>
          </div>
        </div>
      )}

      {/* Attached files above pill */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2 px-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-primary)]"
            >
              {att.dataUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className="w-5 h-5 rounded-full object-cover"
                />
              ) : (
                <DocumentIcon size={12} className="text-[#0066FF]" />
              )}
              <span className="max-w-[160px] truncate font-medium">{att.name}</span>
              <span className="text-[var(--ink-faint)]">{att.size}</span>
              <button
                type="button"
                onClick={() =>
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                }
                className="text-[var(--ink-faint)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <CloseIcon size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Claude-style Inline Voice Bar (when voice is active) OR Standard Composer */}
      {voiceActive ? (
        <div className="relative">
          {/* Subtle breathing cyan-to-cobalt glow rising behind the voice bar */}
          <div
            className={`pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[420px] h-[160px] rounded-full blur-[64px] transition-opacity duration-500 ${
              voiceStatus === "speaking"
                ? "opacity-55 animate-orb-breathe"
                : voiceStatus === "listening"
                ? "opacity-35 animate-pulse"
                : "opacity-15"
            }`}
            style={{
              background:
                "radial-gradient(ellipse at 50% 80%, rgba(0, 212, 255, 0.55) 0%, rgba(0, 102, 255, 0.35) 50%, transparent 78%)",
            }}
          />

          <div
            onClick={() => {
              if (voiceStatus === "speaking" || voiceStatus === "thinking") {
                onInterruptVoice();
              }
            }}
            title={
              voiceStatus === "speaking"
                ? "Speak or tap to interrupt"
                : undefined
            }
            className={`relative z-10 flex items-center justify-between gap-3 h-[54px] px-4 rounded-full bg-[var(--bg-elevated)] border border-[#0066FF]/35 shadow-[0_8px_30px_-8px_rgba(0,102,255,0.22)] ${
              voiceStatus === "speaking" ? "cursor-pointer" : ""
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {/* Small breathing glowing cyan-cobalt orb dot */}
              <span className="relative flex h-3 w-3 shrink-0">
                {voiceStatus !== "muted" && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00C8FF] opacity-65" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-3 w-3 ${
                    voiceStatus === "muted"
                      ? "bg-slate-400"
                      : "bg-gradient-to-tr from-[#0055FF] to-[#00E5FF]"
                  }`}
                />
              </span>

              <span className="text-[14px] text-[var(--ink-secondary)] truncate">
                {voiceError
                  ? voiceError
                  : voiceInterimText
                  ? voiceInterimText
                  : voiceStatus === "speaking"
                  ? "Aisod is speaking — speak or tap to interrupt"
                  : voiceStatus === "thinking"
                  ? "Thinking..."
                  : voiceStatus === "muted"
                  ? "Microphone muted"
                  : "Listening..."}
              </span>
            </div>

            <div
              className="flex items-center gap-2 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onToggleVoiceMute}
                title={voiceStatus === "muted" ? "Unmute microphone" : "Mute microphone"}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  voiceStatus === "muted"
                    ? "bg-red-50 [[data-theme=dark]_&]:bg-red-950/40 text-red-500"
                    : "hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {voiceStatus === "muted" ? <MicOffIcon size={16} /> : <MicIcon size={16} />}
              </button>

              <button
                type="button"
                onClick={onStopVoice}
                className="h-9 px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[13px] font-medium text-[var(--ink-primary)] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-[2.5px]">
                  <span className="w-[3.5px] h-[3.5px] rounded-full bg-[#00C6FF] thinking-dot-1" />
                  <span className="w-[4px] h-[4px] rounded-full bg-[#0066FF] thinking-dot-2" />
                  <span className="w-[3.5px] h-[3.5px] rounded-full bg-[#00A3FF] thinking-dot-3" />
                </span>
                <span>Stop</span>
              </button>
            </div>
          </div>
        </div>
      ) : dictating ? (
        <DictationBar
          lang={speechLang}
          onCancel={() => setDictating(false)}
          onDone={(text) => {
            setDictating(false);
            if (text) setInput((prev) => (prev.trim() ? prev.trimEnd() + " " + text : text));
            setTimeout(() => textareaRef.current?.focus(), 0);
          }}
          onSend={(text) => {
            setDictating(false);
            handleSubmit(input.trim() ? input.trimEnd() + " " + text : text);
          }}
        />
      ) : (
      /* Grok-style Single-Row Pill Composer (in AisodChat colors) */
      <div
        className={`relative flex items-center gap-2 bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[#0066FF]/55 focus-within:ring-4 focus-within:ring-[#0066FF]/[0.06] transition-all px-2.5 ${
          isMultiline ? "rounded-3xl py-2.5 items-end" : "rounded-full min-h-[54px] py-1.5"
        }`}
        style={{ boxShadow: "var(--shadow-composer)" }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Left + Button with sleek popover for Attach / Think / Web */}
        <div ref={plusMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setPlusMenuOpen((o) => !o)}
            title="Attach files & tools"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              plusMenuOpen
                ? "bg-[var(--bg-active)] text-[#0066FF]"
                : "bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)]"
            }`}
          >
            <PlusIcon size={17} />
          </button>

          {plusMenuOpen && (
            <div
              className={`absolute left-0 ${
                isCentered ? "mt-2" : "bottom-full mb-2.5"
              } w-56 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-1.5 z-40 animate-fade-up`}
              style={{ boxShadow: "var(--shadow-popover)" }}
            >
              <button
                type="button"
                onClick={() => {
                  setPlusMenuOpen(false);
                  fileInputRef.current?.click();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-2.5 cursor-pointer"
              >
                <DocumentIcon size={15} className="text-[var(--ink-muted)]" />
                <span>Attach files</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleImageMode();
                  setPlusMenuOpen(false);
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <svg
                    width={15}
                    height={15}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={imageMode ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
                  >
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="9" cy="9" r="2" />
                    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                  </svg>
                  <span>Create / Edit Image</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                    imageMode
                      ? "bg-[var(--bg-active)] text-[#0066FF]"
                      : "text-[var(--ink-faint)]"
                  }`}
                >
                  {imageMode ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleThink}
                className="w-full px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <BulbIcon
                    size={15}
                    className={thinkEnabled ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
                  />
                  <span>Deep Thinking</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                    thinkEnabled
                      ? "bg-[var(--bg-active)] text-[#0066FF]"
                      : "text-[var(--ink-faint)]"
                  }`}
                >
                  {thinkEnabled ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleWeb}
                className="w-full px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <GlobeIcon
                    size={15}
                    className={webEnabled ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
                  />
                  <span>Web Search</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                    webEnabled
                      ? "bg-[var(--bg-active)] text-[#0066FF]"
                      : "text-[var(--ink-faint)]"
                  }`}
                >
                  {webEnabled ? "ON" : "OFF"}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Center Input */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (sendOnEnter && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            imageMode
              ? attachments.some((a) => a.dataUrl)
                ? "Describe how to edit this image (qwen-image-3-edit)..."
                : "Describe the image you want to create..."
              : compactMode
              ? "Ask Aisod to refine the document..."
              : isEmpty
              ? "Ask, create images, or build anything..."
              : `Reply to ${modelMeta.name}...`
          }
          className="flex-1 min-w-0 resize-none bg-transparent py-1.5 px-1 text-[14.5px] leading-snug text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none max-h-[160px]"
        />

        {/* Right Inline Controls: Model Selector + Mic + Voice/Send */}
        <div className="flex items-center gap-1 shrink-0">
          {!compactMode && (
            <ModelSwitcher
              compact
              align="right"
              direction={isCentered ? "down" : "up"}
              modelId={modelId}
              reasoningEffort={reasoningEffort}
              onChangeModel={onChangeModel}
              onChangeReasoning={onChangeReasoning}
            />
          )}

          <button
            type="button"
            onClick={() => setDictating(true)}
            title="Dictate (transcribe only)"
            className="w-8 h-8 rounded-full hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <MicIcon size={16} />
          </button>

          {isGenerating && !hasDraft ? (
            <button
              type="button"
              onClick={onStopGenerating}
              title="Stop generating"
              className="w-9 h-9 rounded-full bg-[#0F172A] [[data-theme=dark]_&]:bg-white text-white [[data-theme=dark]_&]:text-slate-900 flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer"
            >
              <StopIcon size={13} />
            </button>
          ) : hasDraft ? (
            <button
              type="button"
              onClick={() => handleSubmit()}
              title="Send message"
              className="w-9 h-9 rounded-full bg-[#0066FF] hover:bg-[#0055DD] text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ArrowUpIcon size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenVoice}
              title="Start Voice Mode"
              className="w-9 h-9 rounded-full bg-[#E8F4FF] hover:bg-[#D4EAFF] [[data-theme=dark]_&]:bg-[#0066FF]/20 [[data-theme=dark]_&]:hover:bg-[#0066FF]/30 text-[#0066FF] flex items-center justify-center transition-colors cursor-pointer"
            >
              <WaveformIcon size={16} />
            </button>
          )}
        </div>
      </div>
      )}

      {/* Subtle active tool chips when Image Mode or Web is ON */}
      {(imageMode || webEnabled) && (
        <div className="mt-2 px-3 flex flex-wrap items-center gap-2 text-[11.5px] text-[#0066FF]">
          {imageMode && (
            <button
              type="button"
              onClick={onToggleImageMode}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--bg-active)] hover:opacity-80 cursor-pointer"
            >
              <span>
                {attachments.some((a) => a.dataUrl)
                  ? "Image Edit · qwen-image-3-edit"
                  : "Create Image · Qwen Image 3"}
              </span>
              <CloseIcon size={11} />
            </button>
          )}
          {webEnabled && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-active)]">
              <GlobeIcon size={11} />
              Web search enabled
            </span>
          )}
        </div>
      )}
    </div>
  );

  // Empty / New Chat Dashboard State — Clean Grok Layout in AisodChat Colors
  if (isEmpty) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-4 sm:px-6 pb-20">
        <div className="w-full max-w-[680px] flex flex-col items-center">
          <h1 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.025em] text-center text-[var(--ink-primary)] mb-6">
            What&apos;s on the agenda today?
          </h1>

          {composerElement(true)}

          {/* Clean Left-Aligned Vertical Action List Below Pill */}
          <div className="mt-5 w-full pl-2 space-y-1">
            {QUICK_ACTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === "image") {
                    if (!imageMode) onToggleImageMode();
                    textareaRef.current?.focus();
                  } else {
                    handleSubmit(item.prompt);
                  }
                }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-[14px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]/70 transition-colors cursor-pointer"
              >
                {item.icon === "image" && (
                  <svg
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                  >
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="9" cy="9" r="2" />
                    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                  </svg>
                )}
                {item.icon === "edit" && (
                  <svg
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                  >
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                )}
                {item.icon === "code" && (
                  <svg
                    width={16}
                    height={16}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                  >
                    <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
                  </svg>
                )}
                {item.icon === "spark" && (
                  <SparklesIcon size={16} className="shrink-0" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Active Chat Conversation View (Screen 4 & Left Pane of Screen 5)
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div
          className={`mx-auto space-y-7 ${
            compactMode ? "max-w-full" : "max-w-[760px]"
          }`}
        >
          {messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex flex-col items-end gap-1.5 animate-fade-up">
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]"
                        >
                          <DocumentIcon size={12} className="text-[#0066FF]" />
                          {att.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="max-w-[82%] sm:max-w-[72%] px-4 py-2.5 rounded-2xl bg-[var(--bg-subtle)] text-[14.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const linkedDoc = msg.documentId
              ? documents.find((d) => d.id === msg.documentId)
              : undefined;

            // Collapsed by default like Claude's clean inline thinking line; user clicks to inspect
            const isThinkingOpen = expandedThinking[msg.id] ?? false;

            const latestStep =
              msg.thinkingSteps && msg.thinkingSteps.length > 0
                ? msg.thinkingSteps[msg.thinkingSteps.length - 1]
                : null;
            const thinkingHeadline = msg.isThinking
              ? latestStep
                ? latestStep.length > 64
                  ? latestStep.slice(0, 64).trimEnd() + "…"
                  : latestStep
                : "Thinking through your request"
              : latestStep && latestStep.length <= 56
              ? `${latestStep} · ${msg.thinkingDuration ?? 1.2}s`
              : `Thought for ${msg.thinkingDuration ?? 1.2}s`;

            return (
              <div
                key={msg.id}
                className="flex items-start gap-3.5 animate-fade-up"
              >
                <div className="mt-0.5 shrink-0">
                  <AisodLogo size={26} />
                </div>

                <div className="flex-1 min-w-0 space-y-3">
                  {/* Whisper-clean Claude-style inline thinking line */}
                  {((msg.thinkingSteps && msg.thinkingSteps.length > 0) ||
                    msg.isThinking) && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThinking((prev) => ({
                            ...prev,
                            [msg.id]: !isThinkingOpen,
                          }))
                        }
                        className="group inline-flex items-center gap-2.5 py-0.5 text-left cursor-pointer max-w-full"
                      >
                        {/* 3-dot cyan-to-blue Aisod thinking pulse */}
                        <span className="inline-flex items-center gap-[3px] shrink-0">
                          <span
                            className={`w-[3.5px] h-[3.5px] rounded-full bg-[#00C6FF] ${
                              msg.isThinking ? "thinking-dot-1" : "opacity-60"
                            }`}
                          />
                          <span
                            className={`w-[4.5px] h-[4.5px] rounded-full bg-[#0066FF] ${
                              msg.isThinking ? "thinking-dot-2" : "opacity-80"
                            }`}
                          />
                          <span
                            className={`w-[3.5px] h-[3.5px] rounded-full bg-[#00A3FF] ${
                              msg.isThinking ? "thinking-dot-3" : "opacity-60"
                            }`}
                          />
                        </span>

                        <span
                          className={`text-[13.5px] font-normal truncate transition-colors ${
                            msg.isThinking
                              ? "thinking-shimmer"
                              : "text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          {thinkingHeadline}
                        </span>

                        <ChevronRightIcon
                          size={13}
                          className={`text-[var(--ink-faint)] group-hover:text-[var(--ink-secondary)] shrink-0 transition-transform duration-150 ${
                            isThinkingOpen ? "rotate-90" : ""
                          }`}
                        />
                      </button>

                      {isThinkingOpen &&
                        msg.thinkingSteps &&
                        msg.thinkingSteps.length > 0 && (
                          <div className="ml-[7px] pl-4 border-l-[1.5px] border-[var(--border-hairline)] space-y-1.5 py-0.5 text-[13px] leading-relaxed text-[var(--ink-muted)] animate-fade-up">
                            {msg.thinkingSteps.map((step, i) => (
                              <p key={i} className="whitespace-pre-wrap">
                                {step}
                              </p>
                            ))}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Web Sources Pills */}
                  {msg.webSources && msg.webSources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11.5px] font-medium text-[var(--ink-faint)] mr-1 flex items-center gap-1">
                        <GlobeIcon size={12} />
                        Sources:
                      </span>
                      {msg.webSources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[#0066FF]/40 text-[11.5px] text-[var(--ink-secondary)] hover:text-[#0066FF] transition-colors"
                        >
                          {src.domain}
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Generated / Edited Image Block with Custom Waiting Animation */}
                  {msg.imageGeneration && (
                    <div>
                      {msg.imageGeneration.status === "generating" && (
                        <ImageGenerationLoader mode={msg.imageGeneration.mode} />
                      )}

                      {msg.imageGeneration.status === "error" && (
                        <div className="p-3.5 rounded-xl bg-red-50 [[data-theme=dark]_&]:bg-red-950/35 border border-red-200 [[data-theme=dark]_&]:border-red-900/50 text-[13px] text-red-600 [[data-theme=dark]_&]:text-red-300">
                          {msg.imageGeneration.error || "Image generation failed."}
                        </div>
                      )}

                      {msg.imageGeneration.status === "done" &&
                        msg.imageGeneration.dataUrl && (
                          <div className="space-y-2.5 animate-fade-up">
                            <div className="relative group w-full max-w-[420px] rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] shadow-sm">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={msg.imageGeneration.dataUrl}
                                alt={msg.imageGeneration.prompt}
                                className="w-full h-auto block"
                              />
                              <div className="absolute top-3 right-3 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleEditImageInComposer(
                                      msg.imageGeneration!.dataUrl!,
                                      "aisod-image.png"
                                    )
                                  }
                                  className="h-8 px-3 rounded-full bg-slate-950/75 hover:bg-slate-950/90 backdrop-blur-md text-white text-[12px] font-medium cursor-pointer"
                                >
                                  Edit image
                                </button>
                                <a
                                  href={msg.imageGeneration.dataUrl}
                                  download="aisod-image.png"
                                  className="h-8 w-8 rounded-full bg-slate-950/75 hover:bg-slate-950/90 backdrop-blur-md text-white flex items-center justify-center"
                                  title="Download image"
                                >
                                  <DownloadIcon size={14} />
                                </a>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 text-[11.5px] text-[var(--ink-faint)] font-mono">
                              <span>{msg.imageGeneration.model}</span>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleEditImageInComposer(
                                    msg.imageGeneration!.dataUrl!,
                                    "aisod-image.png"
                                  )
                                }
                                className="text-[#0066FF] hover:underline font-sans font-medium cursor-pointer"
                              >
                                Edit with qwen-image-3-edit
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {/* Message Markdown + Executable Code Blocks */}
                  {msg.content && (
                    <RichMessageContent
                      messageId={msg.id}
                      content={msg.content}
                      isStreaming={msg.isStreaming}
                      copiedId={copiedId}
                      runResults={runResults}
                      onCopy={handleCopy}
                      onRunCode={handleRunCode}
                      onOpenCodeInCanvas={onOpenCodeInCanvas}
                    />
                  )}

                  {/* Live "Aisod is working" indicators */}
                  {msg.isStreaming && msg.liveTool?.name === "write_document" && (
                    <WritingDocumentCard
                      title={msg.liveTool.title}
                      words={msg.liveTool.words ?? 0}
                      preview={msg.liveTool.preview}
                    />
                  )}
                  {msg.isStreaming && msg.liveTool && msg.liveTool.name === "save_memory" && (
                    <WorkingLine label="Saving that to memory" />
                  )}
                  {msg.isStreaming &&
                    !msg.liveTool &&
                    !msg.isThinking &&
                    !msg.imageGeneration &&
                    !msg.content && <WorkingLine label="Aisod is thinking" />}

                  {/* Clickable Document Canvas Card Chip (Screen 5) */}
                  {linkedDoc && (
                    <div className="w-full max-w-[380px] rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onOpenDocument(linkedDoc.id)}
                        className="w-full flex items-center gap-3 p-3.5 hover:bg-[var(--bg-hover)]/50 transition-all text-left group cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] group-hover:bg-[var(--bg-active)] text-[var(--ink-secondary)] group-hover:text-[#0066FF] flex items-center justify-center shrink-0 transition-colors">
                          <DocumentIcon size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold text-[var(--ink-primary)] truncate">
                            {linkedDoc.title}
                          </div>
                          <div className="text-[12px] text-[var(--ink-muted)]">
                            Document · v{linkedDoc.currentVersion} · Click to open & edit
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center gap-1 px-2.5 py-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
                        {([
                          ["pdf", "PDF"],
                          ["docx", "Word"],
                        ] as const).map(([fmt, label]) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => {
                              const v =
                                linkedDoc.versions.find((x) => x.version === linkedDoc.currentVersion) ??
                                linkedDoc.versions[linkedDoc.versions.length - 1];
                              exportDocument(linkedDoc.title, v?.content ?? "", fmt);
                            }}
                            className="h-7 px-2.5 rounded-lg hover:bg-[var(--bg-hover)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[#0066FF] flex items-center gap-1.5 cursor-pointer"
                          >
                            <DownloadIcon size={12} />
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Message Action Row (Screen 4) */}
                  {!msg.isStreaming && msg.content && (
                    <div className="flex items-center gap-1 pt-0.5 text-[var(--ink-muted)]">
                      <button
                        type="button"
                        onClick={() => handleCopy(`msg-${msg.id}`, msg.content)}
                        title="Copy response"
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                      >
                        {copiedId === `msg-${msg.id}` ? (
                          <CheckIcon size={14} className="text-emerald-600" />
                        ) : (
                          <CopyIcon size={14} />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onRegenerate(msg.id)}
                        title="Regenerate response"
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                      >
                        <RefreshIcon size={14} />
                      </button>

                      <button
                        type="button"
                        onClick={() => onBranchFrom(msg.id)}
                        title="Branch chat from here"
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                      >
                        <BranchIcon size={14} />
                      </button>

                      {!linkedDoc && (msg.content.length > 280 || /^#{1,3} /m.test(msg.content)) && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenCodeInCanvas(
                              msg.content.match(/^#{1,3}\s+(.+)$/m)?.[1]?.replace(/[*`]/g, "").trim().slice(0, 60) ||
                                msg.content.replace(/[#*`>]/g, "").trim().split(/\s+/).slice(0, 6).join(" ") ||
                                "Untitled Document",
                              msg.content,
                              "markdown"
                            )
                          }
                          className="px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <DocumentIcon size={13} />
                          Open in Canvas
                        </button>
                      )}

                      <div className="w-px h-3.5 bg-[var(--border-hairline)] mx-1" />

                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, "up")}
                        title="Good response"
                        className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer ${
                          msg.feedback === "up"
                            ? "text-[#0066FF]"
                            : "hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <ThumbUpIcon size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, "down")}
                        title="Needs improvement"
                        className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer ${
                          msg.feedback === "down"
                            ? "text-red-500"
                            : "hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <ThumbDownIcon size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Bottom Sticky Composer */}
      <div className="shrink-0 px-4 sm:px-6 pt-2 pb-4 bg-[var(--bg-canvas)]">
        {composerElement(false)}
        <p className="mt-2 text-[11.5px] text-[var(--ink-faint)] text-center">
          AisodChat can make mistakes. Verify important information.
        </p>
      </div>
    </div>
  );
}

interface RichMessageContentProps {
  messageId: string;
  content: string;
  isStreaming?: boolean;
  copiedId: string | null;
  runResults: Record<string, CodeRunResult>;
  onCopy: (id: string, text: string) => void;
  onRunCode: (key: string, code: string, lang: string) => void;
  onOpenCodeInCanvas: (title: string, code: string, language: string) => void;
}

function RichMessageContent({
  messageId,
  content,
  isStreaming,
  copiedId,
  runResults,
  onCopy,
  onRunCode,
  onOpenCodeInCanvas,
}: RichMessageContentProps) {
  // Split content into text segments and fenced code blocks
  const segments: Array<
    | { kind: "text"; text: string }
    | { kind: "code"; language: string; code: string; index: number }
  > = [];

  const regex = /```(\w+)?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let blockIndex = 0;

  while ((match = regex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: content.slice(lastIndex, match.index) });
    }
    segments.push({
      kind: "code",
      language: match[1] || "typescript",
      code: match[2].trimEnd(),
      index: blockIndex++,
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push({ kind: "text", text: content.slice(lastIndex) });
  }

  return (
    <div className="space-y-3 text-[14.5px] leading-[1.68] text-[var(--ink-primary)]">
      {segments.map((seg, i) => {
        if (seg.kind === "code") {
          const codeKey = `${messageId}-code-${seg.index}`;
          const result = runResults[codeKey];
          return (
            <div
              key={codeKey}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] overflow-hidden"
            >
              {/* Code Header Bar with Copy + Run */}
              <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70">
                <span className="text-[12px] font-mono text-[var(--ink-muted)]">
                  {seg.language}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCopy(codeKey, seg.code)}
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
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCodeInCanvas(
                        `Snippet.${seg.language === "typescript" ? "ts" : "js"}`,
                        seg.code,
                        seg.language
                      )
                    }
                    className="hidden sm:flex h-7 px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] items-center gap-1 transition-colors cursor-pointer"
                  >
                    Canvas
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunCode(codeKey, seg.code, seg.language)}
                    className="h-7 px-3 rounded-lg bg-[#0066FF] hover:bg-[#0055DD] text-white text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <PlayIcon size={11} />
                    Run
                  </button>
                </div>
              </div>

              {/* Code Body */}
              <pre className="p-4 overflow-x-auto text-[13px] leading-[1.6] font-mono text-[var(--ink-primary)]">
                <code>{seg.code}</code>
              </pre>

              {/* Inline Execution Result Strip (Screen 4) */}
              {result && (
                <div
                  className={`px-3.5 py-2.5 border-t text-[12.5px] font-medium flex flex-col gap-1 ${
                    result.success
                      ? "bg-emerald-50/85 [[data-theme=dark]_&]:bg-emerald-950/35 border-emerald-200/80 [[data-theme=dark]_&]:border-emerald-900/60 text-emerald-800 [[data-theme=dark]_&]:text-emerald-300"
                      : "bg-red-50/85 [[data-theme=dark]_&]:bg-red-950/35 border-red-200/80 [[data-theme=dark]_&]:border-red-900/60 text-red-700 [[data-theme=dark]_&]:text-red-300"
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

function renderSimpleMarkdown(text: string) {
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
        <table className="w-full text-[13.5px] border-collapse">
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

function WorkingLine({ label }: { label: string }) {
  return (
    <div className="inline-flex items-center gap-2.5 py-0.5">
      <span className="inline-flex items-center gap-[3px]">
        <span className="w-[4px] h-[4px] rounded-full bg-[#00C6FF] thinking-dot-1" />
        <span className="w-[5px] h-[5px] rounded-full bg-[#0066FF] thinking-dot-2" />
        <span className="w-[4px] h-[4px] rounded-full bg-[#00A3FF] thinking-dot-3" />
      </span>
      <span className="text-[13.5px] thinking-shimmer">{label}…</span>
    </div>
  );
}

function WritingDocumentCard({
  title,
  words,
  preview,
}: {
  title?: string;
  words: number;
  preview?: string;
}) {
  return (
    <div className="w-full max-w-[420px] rounded-2xl border border-[#0066FF]/30 bg-[var(--bg-elevated)] overflow-hidden animate-fade-up shadow-[0_8px_30px_-12px_rgba(0,102,255,0.35)]">
      <div className="flex items-center gap-3 px-4 pt-3.5">
        <div className="relative w-10 h-12 shrink-0 rounded-md bg-[var(--bg-active)] border border-[#0066FF]/25 flex flex-col justify-center gap-[3px] px-1.5">
          <span className="h-[2px] w-full rounded bg-[#0066FF]/50 doc-skeleton-line" />
          <span className="h-[2px] w-4/5 rounded bg-[#0066FF]/40 doc-skeleton-line" style={{ animationDelay: "0.2s" }} />
          <span className="h-[2px] w-full rounded bg-[#0066FF]/40 doc-skeleton-line" style={{ animationDelay: "0.4s" }} />
          <span className="h-[2px] w-3/5 rounded bg-[#0066FF]/30 doc-skeleton-line" style={{ animationDelay: "0.6s" }} />
          <svg className="doc-pen absolute -right-2 -bottom-1.5 text-[#0066FF]" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-[var(--ink-primary)] truncate">
            {title ? `Writing “${title}”` : "Writing your document"}
          </div>
          <div className="text-[12px] text-[var(--ink-muted)] tabular-nums">
            {words > 0 ? `${words.toLocaleString()} words so far` : "Planning the structure…"} · opens in Canvas when ready
          </div>
        </div>
      </div>
      <div className="px-4 pt-2.5 pb-3.5">
        <div className="h-[34px] text-[12.5px] leading-[17px] text-[var(--ink-faint)] overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_18%)]">
          {preview || "\u00a0"}
        </div>
        <div className="mt-2.5 h-1 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#00C6FF] to-[#0066FF] doc-progress-sweep" />
        </div>
      </div>
    </div>
  );
}
