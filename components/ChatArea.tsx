"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AisodLogo } from "./AisodLogo";
import { DictationBar } from "./DictationBar";
import { ModelSwitcher } from "./ModelSwitcher";
import { ImageGenerating, ImageResultCard } from "./ImageResult";
import { RichMessageContent } from "./RichMessageContent";
export { formatInline } from "./RichMessageContent";
import {
  ArrowUpIcon,
  BranchIcon,
  BulbIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DocumentIcon,
  DownloadIcon,
  GlobeIcon,
  MicIcon,
  MicOffIcon,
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
  IMAGE_ASPECT_RATIOS,
  IMAGE_STYLES,
  type AttachmentItem,
  type ImageAspectRatio,
  type ImageOptions,
  type ChatMessage,
  type CodeRunResult,
  type DocumentItem,
  type ModelId,
  type ReasoningEffort,
} from "@/lib/types";
import { runCodeSnippet } from "@/lib/aisod-engine";
import { exportDocument } from "@/lib/doc-format";

export interface ChatDraft {
  input: string;
  attachments: AttachmentItem[];
}

interface ChatAreaProps {
  draftKey: string | null;
  drafts: React.RefObject<Map<string, ChatDraft>>;
  messages: ChatMessage[];
  modelId: ModelId;
  reasoningEffort: ReasoningEffort;
  thinkEnabled: boolean;
  webEnabled: boolean;
  imageMode: boolean;
  imageOptions: ImageOptions;
  onChangeImageOptions: (options: ImageOptions) => void;
  onSelectImageVariant: (messageId: string, index: number) => void;
  onViewImage: (messageId: string, edit: boolean) => void;
  onUpscaleImage?: (messageId: string, dataUrl: string) => void;
  userName?: string;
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
    prompt: "Help me write ",
    icon: "edit" as const,
  },
  {
    id: "code",
    label: "Build & run code",
    prompt: "Write and test code that ",
    icon: "code" as const,
  },
  {
    id: "research",
    label: "Deep research",
    prompt: "Research this topic using current sources and cite them: ",
    icon: "spark" as const,
  },
];

export function ChatArea({
  draftKey,
  drafts,
  messages,
  modelId,
  reasoningEffort,
  thinkEnabled,
  webEnabled,
  imageMode,
  imageOptions,
  onChangeImageOptions,
  onSelectImageVariant,
  onViewImage,
  onUpscaleImage,
  userName,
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
  const [draft] = useState(() => draftKey ? drafts.current.get(draftKey) : undefined);
  const [input, setInput] = useState(draft?.input ?? "");
  const [dictating, setDictating] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>(draft?.attachments ?? []);
  useEffect(() => {
    if (!draftKey) return;
    if (input || attachments.length) drafts.current.set(draftKey, { input, attachments });
    else drafts.current.delete(draftKey);
  }, [attachments, draftKey, drafts, input]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [runResults, setRunResults] = useState<Record<string, CodeRunResult>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isEmpty = messages.length === 0;
  // Read the clock on the client only (the server has no idea of the user's time of day)
  const hour = useSyncExternalStore(noopSubscribe, () => new Date().getHours(), () => 12);
  const isUncensored = modelId === "aisod-3a-uncensored";
  const modelMeta = AISOD_MODELS[modelId];

  const viewportRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const firstMessageId = messages[0]?.id;

  // Follow content as it grows, including images and expanded tool results.
  // Leave the viewport alone when the reader scrolls back through the chat.
  useEffect(() => {
    const viewport = viewportRef.current;
    const content = scrollEndRef.current?.parentElement;
    if (!viewport || !content) return;
    followLatest.current = true;
    const observer = new ResizeObserver(() => {
      if (followLatest.current) viewport.scrollTop = viewport.scrollHeight;
    });
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, [firstMessageId]);

  const jumpToLatest = () => {
    followLatest.current = true;
    setShowLatest(false);
    scrollEndRef.current?.scrollIntoView({ block: "end" });
  };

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

  const handleSubmit = (overridePrompt?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (!text && attachments.length === 0) return;
    jumpToLatest();
    onSendMessage(text || `Analyze attached file: ${attachments[0]?.name}`, attachments);
    setInput("");
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleRunCode = async (key: string, code: string, lang: string) => {
    const res = await runCodeSnippet(code, lang);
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
      {/* Subtle Abliterated Mode Indicator */}
      {isUncensored && (
        <div className="direct-mode hidden lg:flex justify-center mb-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0066FF]" />
            <span>Aisod 3A Abliterated · Direct mode</span>
          </div>
        </div>
      )}

      {/* Attached files above pill */}
      {attachments.length > 0 && (
        <div className="flex gap-2 mb-2 px-1 overflow-x-auto">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex shrink-0 max-w-full items-center gap-2 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-primary)]"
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
              <span className="shrink-0 text-[var(--ink-faint)]">{att.size}</span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() =>
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                }
                className="size-7 shrink-0 grid place-items-center text-[var(--ink-faint)] hover:text-[var(--ink-primary)] cursor-pointer"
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
          {voiceError && (
            <p role="alert" className="relative z-10 mx-auto mb-2 px-4 py-2 text-center text-sm text-red-700 bg-red-50 rounded-2xl">
              {voiceError}
            </p>
          )}
          {/* Subtle breathing cyan-to-cobalt glow rising behind the voice bar */}
          <div
            className={`pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-full max-w-[420px] h-[160px] rounded-full blur-[64px] transition-opacity duration-500 ${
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
            <button type="button" disabled={voiceStatus !== "speaking" && voiceStatus !== "thinking"}
              className="flex items-center gap-3 min-w-0 flex-1 enabled:cursor-pointer text-left">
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

              <span role="status" className="text-[14px] text-[var(--ink-secondary)] truncate">
                {voiceError
                  ? "Voice paused"
                  : voiceInterimText
                  ? voiceInterimText
                  : voiceStatus === "speaking"
                  ? "Speaking · Tap to interrupt"
                  : voiceStatus === "thinking"
                  ? "Thinking · Tap to interrupt"
                  : voiceStatus === "muted"
                  ? "Microphone muted"
                  : "Listening..."}
              </span>
            </button>

            <div
              className="flex items-center gap-2 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onToggleVoiceMute}
                title={voiceError ? "Retry voice" : voiceStatus === "muted" ? "Unmute microphone" : "Mute microphone"}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  voiceStatus === "muted"
                    ? "bg-red-50 text-red-500"
                    : "hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {voiceError ? <RefreshIcon size={16} /> : voiceStatus === "muted" ? <MicOffIcon size={16} /> : <MicIcon size={16} />}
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
      /* Two-row composer: text on top, tools + send on the bottom */
      <div
        className={`${imageMode ? "image-composer" : ""} relative bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus-within:border-[#0066FF]/45 focus-within:ring-4 focus-within:ring-[#0066FF]/[0.06] transition-all rounded-[26px] px-2.5 pt-2.5 pb-2 sm:px-3 sm:pt-3 sm:pb-2.5`}
        style={{ boxShadow: "var(--shadow-composer)" }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={handleFileChange}
        />

        {imageMode && (
          <div className="image-mode-label sm:px-1 sm:mb-1.5">
            <button
              type="button"
              onClick={onToggleImageMode}
              className="inline-flex items-center gap-1.5 h-9 sm:h-7 pl-2 pr-2.5 rounded-full bg-[var(--bg-active)] text-[#0066FF] text-[12.5px] font-medium hover:opacity-85 cursor-pointer"
            >
              <ImageGlyph size={13} />
              {attachments.some((a) => a.dataUrl) ? "Edit image" : "Create image"}
              <CloseIcon size={11} />
            </button>
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (sendOnEnter && !e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            imageMode
              ? attachments.some((a) => a.dataUrl)
                ? "Describe your changes…"
                : "Describe the image you want…"
              : compactMode
              ? "Ask Aisod to refine the document…"
              : isEmpty
              ? "Ask anything or create an image…"
              : `Reply to ${modelMeta.name}…`
          }
          className="block w-full resize-none bg-transparent px-1.5 pt-1 pb-3 text-[15px] leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none max-h-[clamp(40px,calc(var(--screen-height)*0.22),180px)]"
        />

        <div className="composer-tools flex items-center gap-1 sm:gap-1.5">
          {/* + menu: attach files */}
          <div ref={plusMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setPlusMenuOpen((o) => !o)}
              title="Attach files"
              aria-expanded={plusMenuOpen}
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                plusMenuOpen
                  ? "bg-[var(--bg-active)] border-transparent text-[#0066FF]"
                  : "border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
              }`}
            >
              <PlusIcon size={17} />
            </button>
            {plusMenuOpen && (
              <button type="button" className="menu-backdrop" aria-label="Close attachment menu" onClick={() => setPlusMenuOpen(false)} />
            )}
            {plusMenuOpen && (
              <div
                className={`composer-menu absolute left-0 ${
                  isCentered ? "top-full mt-2" : "bottom-full mb-2.5"
                } w-52 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-1.5 z-40 animate-fade-up`}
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
                  <span>Attach files or photos</span>
                </button>
              </div>
            )}
          </div>

          {imageMode ? (
            <>
              <ComposerMenu
                icon={<RatioGlyph ratio={imageOptions.aspectRatio} />}
                label={imageOptions.aspectRatio}
                title="Image size"
                openUp={!isCentered}
                options={IMAGE_ASPECT_RATIOS.map((r) => ({ value: r.id, label: `${r.label} · ${r.id}` }))}
                value={imageOptions.aspectRatio}
                onChange={(v) => onChangeImageOptions({ ...imageOptions, aspectRatio: v as ImageAspectRatio })}
              />
              <ComposerMenu
                className="image-style"
                icon={<PaletteGlyph />}
                label={imageOptions.style || "Style"}
                title="Image style"
                openUp={!isCentered}
                options={[{ value: "", label: "No style" }, ...IMAGE_STYLES.map((s) => ({ value: s, label: s }))]}
                value={imageOptions.style}
                onChange={(v) => onChangeImageOptions({ ...imageOptions, style: v })}
              />
              <button
                type="button"
                onClick={() => onChangeImageOptions({ ...imageOptions, count: imageOptions.count > 1 ? 1 : 4 })}
                title={imageOptions.count > 1 ? "Generating 4 variations" : "Generating 1 image"}
                className={`${TOOL_PILL} ${imageOptions.count > 1 ? TOOL_PILL_ON : TOOL_PILL_OFF}`}
              >
                ×{imageOptions.count}
              </button>
            </>
          ) : (
            !compactMode && (
              <>
                <button type="button" onClick={onToggleImageMode} title="Create an image" className={`${TOOL_PILL} ${TOOL_PILL_OFF}`}>
                  <ImageGlyph size={15} />
                  <span className="hidden sm:inline">Image</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleThink}
                  title="Deep Thinking"
                  aria-pressed={thinkEnabled}
                  className={`${TOOL_PILL} ${thinkEnabled ? TOOL_PILL_ON : TOOL_PILL_OFF}`}
                >
                  <BulbIcon size={15} />
                  <span className="hidden sm:inline">Think</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleWeb}
                  title="Web Search"
                  aria-pressed={webEnabled}
                  className={`${TOOL_PILL} ${webEnabled ? TOOL_PILL_ON : TOOL_PILL_OFF}`}
                >
                  <GlobeIcon size={15} />
                  <span className="hidden sm:inline">Search</span>
                </button>
              </>
            )
          )}

          <div className="flex-1" />

          {!compactMode && !imageMode && (
            <div className="hidden lg:block">
              <ModelSwitcher
                compact
                align="right"
                direction={isCentered ? "down" : "up"}
                modelId={modelId}
                reasoningEffort={reasoningEffort}
                thinkEnabled={thinkEnabled}
                onChangeModel={onChangeModel}
                onChangeReasoning={onChangeReasoning}
                onChangeThink={(enabled) => {
                  if (enabled !== thinkEnabled) onToggleThink();
                }}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setDictating(true)}
            title="Dictate (transcribe only)"
            className="w-9 h-9 rounded-full hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <MicIcon size={16} />
          </button>

          {isGenerating && !hasDraft ? (
            <button
              type="button"
              onClick={onStopGenerating}
              title="Stop generating"
              className="w-9 h-9 rounded-full bg-[#0F172A] text-white flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer"
            >
              <StopIcon size={13} />
            </button>
          ) : hasDraft || imageMode ? (
            <button
              type="button"
              onClick={() => handleSubmit()}
              disabled={!hasDraft}
              title="Send message"
              className="w-9 h-9 rounded-full bg-[#0066FF] hover:bg-[#0055DD] disabled:opacity-40 disabled:cursor-default text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ArrowUpIcon size={16} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenVoice}
              title="Start Voice Mode"
              className="w-9 h-9 rounded-full bg-gradient-to-br from-[#00C8FF] to-[#0057FF] text-white flex items-center justify-center shadow-[0_4px_14px_-4px_rgba(0,102,255,0.6)] hover:brightness-110 transition cursor-pointer"
            >
              <WaveformIcon size={16} />
            </button>
          )}
        </div>
      </div>
      )}
    </div>
  );

  // Empty / New Chat state: logo, personal greeting, composer, quick-action chips
  if (isEmpty) {
    const firstName = userName?.trim().split(/\s+/)[0];
    const greeting =
      (hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening") +
      (firstName ? `, ${firstName}` : "");
    return (
      <div className="chat-home relative min-h-0 flex-1 flex flex-col items-center overflow-y-auto px-3 sm:px-6 pt-4">
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(560px 280px at 50% 34%, rgba(0, 190, 255, 0.09), transparent 70%)" }}
        />
        <div className="relative w-full my-auto shrink-0 max-w-[720px] flex flex-col items-center">
          <AisodLogo size={40} />
          <h1 className="mt-3 sm:mt-4 text-[clamp(1.375rem,6.6vw,1.75rem)] sm:text-[34px] wrap-anywhere font-semibold tracking-[-0.03em] text-center text-[var(--ink-primary)] mb-5 sm:mb-7">
            {greeting}
          </h1>

          {composerElement(true)}

          {!voiceActive && !dictating && !imageMode && !hasDraft && (
          <div className="quick-actions mt-5 grid grid-cols-2 sm:flex sm:flex-wrap justify-center gap-2 w-full max-w-[360px] sm:max-w-full">
            {QUICK_ACTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === "image") {
                    if (!imageMode) onToggleImageMode();
                  } else {
                    if (item.id === "research" && !webEnabled) onToggleWeb();
                    setInput(item.prompt);
                  }
                  textareaRef.current?.focus();
                }}
                className="min-h-11 sm:min-h-10 px-1.5 sm:px-4 justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] flex items-center gap-1.5 text-[clamp(12px,3.4vw,13.5px)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
              >
                {item.icon === "image" && <ImageGlyph size={15} className="text-[var(--ink-muted)]" />}
                {item.icon === "edit" && (
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)]">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                )}
                {item.icon === "code" && (
                  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)]">
                    <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
                  </svg>
                )}
                {item.icon === "spark" && <SparklesIcon size={15} className="shrink-0 text-[var(--ink-muted)]" />}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          )}
        </div>
        <p className="relative pt-5 pb-4 shrink-0 text-center text-[11.5px] text-[var(--ink-faint)]">
          AisodChat can make mistakes. Check important info.
        </p>
      </div>
    );
  }

  // Active Chat Conversation View (Screen 4 & Left Pane of Screen 5)
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div
        ref={viewportRef}
        onScroll={({ currentTarget: el }) => {
          const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          followLatest.current = nearBottom;
          setShowLatest(!nearBottom);
        }}
        className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-4 sm:py-6 wrap-anywhere"
      >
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
                    <div className="flex max-w-full flex-wrap justify-end gap-1.5">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]"
                        >
                          {att.dataUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              className="w-5 h-5 rounded object-cover shrink-0"
                            />
                          ) : (
                            <DocumentIcon size={12} className="text-[#0066FF] shrink-0" />
                          )}
                          <span className="truncate">{att.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="max-w-[82%] sm:max-w-[72%] px-4 py-2.5 rounded-[20px] rounded-br-md bg-[var(--bg-subtle)] text-[14.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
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

            const thinkingHeadline = msg.isThinking
              ? "Thinking…"
              : msg.thinkingDuration
              ? `Thought for ${msg.thinkingDuration}s`
              : "Reasoning";

            return (
              <div
                key={msg.id}
                className="flex items-start gap-2 sm:gap-3.5 animate-fade-up"
              >
                <div className="hidden sm:block mt-0.5 shrink-0">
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

                  {/* Generated / edited images */}
                  {msg.imageGeneration && (
                    <div>
                      {msg.imageGeneration.status === "generating" && (
                        <ImageGenerating
                          img={msg.imageGeneration}
                          onStop={isGenerating ? onStopGenerating : undefined}
                        />
                      )}

                      {msg.imageGeneration.status === "error" && (
                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
                          <p role="alert">{msg.imageGeneration.error || "Image generation failed."}</p>
                          {msg.imageGeneration.mode === "generate" && msg.imageGeneration.prompt &&
                            !hasDraft && !isGenerating && !dictating && !voiceActive && (
                            <button
                              type="button"
                              className="mt-3 min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                              onClick={() => {
                                setInput(msg.imageGeneration!.prompt);
                                if (!imageMode) onToggleImageMode();
                                textareaRef.current?.focus();
                              }}
                            >
                              Edit prompt
                            </button>
                          )}
                        </div>
                      )}

                      {msg.imageGeneration.status === "done" && msg.imageGeneration.dataUrl && (
                        <ImageResultCard
                          img={msg.imageGeneration}
                          showFollowUps={msg.id === messages[messages.length - 1]?.id && !isGenerating}
                          onSelect={(i) => onSelectImageVariant(msg.id, i)}
                          onImageLoad={
                            msg.id === messages[messages.length - 1]?.id
                              ? () => scrollEndRef.current?.scrollIntoView({ behavior: "smooth" })
                              : undefined
                          }
                          onView={(edit) => onViewImage(msg.id, edit)}
                          onUpscale={
                            onUpscaleImage
                              ? (dataUrl) => onUpscaleImage(msg.id, dataUrl)
                              : undefined
                          }
                          upscaling={isGenerating}
                          onFollowUp={(text) => handleSubmit(text)}
                          onMore={
                            msg.imageGeneration.mode === "generate" && !isGenerating
                              ? () => onRegenerate(msg.id)
                              : undefined
                          }
                        />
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
                      <div className="flex flex-wrap items-center gap-1 px-2.5 py-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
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
                  {!msg.isStreaming && (msg.content || msg.imageGeneration?.status === "done") && (
                    <div className="flex items-center flex-wrap sm:gap-1 max-sm:[&>button]:min-h-10 max-sm:[&>button]:min-w-10 max-sm:[&>button]:grid max-sm:[&>button]:place-items-center pt-0.5 text-[var(--ink-muted)]">
                      {msg.content && (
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
                      )}

                      {msg.imageGeneration?.mode !== "upscale" && msg.imageGeneration?.model !== "local" && (
                      <button
                        type="button"
                        onClick={() => onRegenerate(msg.id)}
                        title="Regenerate response"
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                      >
                        <RefreshIcon size={14} />
                      </button>
                      )}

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
                          title="Open in Canvas"
                          className="px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <DocumentIcon size={13} />
                          <span className="hidden sm:inline">Open in Canvas</span>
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

      <div className="relative">
        {showLatest && (
          <button type="button" onClick={jumpToLatest} title="Jump to latest"
            className="absolute z-10 bottom-3 left-1/2 -translate-x-1/2 size-10 grid place-items-center rounded-full bg-white border border-[var(--border-hairline)] text-[var(--ink-secondary)] shadow-md hover:text-[#0066FF] cursor-pointer">
            <ArrowUpIcon className="rotate-180" size={18} />
          </button>
        )}
      </div>
      {/* Bottom Sticky Composer */}
      <div className="conversation-footer shrink-0 px-3 sm:px-6 pt-2 pb-2.5 sm:pb-4 bg-[var(--bg-canvas)]">
        {composerElement(false)}
        <p className="mt-2 max-sm:text-[10.5px] text-[11.5px] text-[var(--ink-faint)] text-center">
          AisodChat can make mistakes. Verify important information.
        </p>
      </div>
    </div>
  );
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

const noopSubscribe = () => () => {};

const TOOL_PILL =
  "h-10 min-w-10 px-2 sm:h-9 sm:min-w-9 sm:px-3 rounded-full border flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer shrink-0";
const TOOL_PILL_OFF =
  "border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]";
const TOOL_PILL_ON = "border-transparent bg-[var(--bg-active)] text-[#0066FF]";

function ImageGlyph({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function RatioGlyph({ ratio }: { ratio: ImageAspectRatio }) {
  const [w, h] = ratio.split(":").map(Number);
  const scale = 14 / Math.max(w, h);
  const rw = w * scale;
  const rh = h * scale;
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} className="shrink-0">
      <rect x={(16 - rw) / 2} y={(16 - rh) / 2} width={rw} height={rh} rx={2} />
    </svg>
  );
}

function PaletteGlyph() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <circle cx="13.5" cy="6.5" r="1" />
      <circle cx="17.5" cy="10.5" r="1" />
      <circle cx="8.5" cy="7.5" r="1" />
      <circle cx="6.5" cy="12.5" r="1" />
      <path d="M12 2a10 10 0 0 0 0 20c.9 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7h2A5.6 5.6 0 0 0 22 11c0-5-4.5-9-10-9z" />
    </svg>
  );
}

/** Small pill that opens a list of options (used for image size and style) */
function ComposerMenu({
  className = "",
  icon,
  label,
  title,
  options,
  value,
  openUp,
  onChange,
}: {
  className?: string;
  icon: React.ReactNode;
  label: string;
  title: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  openUp: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutside);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className={`relative shrink-0 min-w-0 ${className}`}>
      <button
        type="button"
        title={title}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`${TOOL_PILL} max-w-full ${open ? TOOL_PILL_ON : TOOL_PILL_OFF}`}
      >
        {icon}
        <span className="max-w-[96px] truncate">{label}</span>
        <ChevronDownIcon size={12} className="opacity-60 shrink-0" />
      </button>
      {open && (
        <>
          <button type="button" aria-label={`Close ${title}`} className="menu-backdrop" onClick={() => setOpen(false)} />
          <div
            className={`composer-menu absolute left-0 ${openUp ? "bottom-full mb-2" : "top-full mt-2"} w-48 max-h-72 overflow-y-auto rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-1.5 z-40 animate-fade-up`}
            style={{ boxShadow: "var(--shadow-popover)" }}
          >
            <div className="px-3 py-2 text-sm font-semibold sm:hidden">{title}</div>
            {options.map((o) => (
              <button
                key={o.value || "none"}
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-3 sm:py-2 rounded-xl text-left text-[13px] flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer ${
                  o.value === value ? "text-[#0066FF] font-medium" : "text-[var(--ink-primary)]"
                }`}
              >
                {o.label}
                {o.value === value && <CheckIcon size={13} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
