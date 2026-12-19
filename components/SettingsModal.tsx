"use client";

import React, { useRef, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import {
  CloseIcon,
  CreditCardIcon,
  PlayIcon,
  SettingsIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
  WaveformIcon,
} from "./Icons";
import {
  AISOD_MODELS,
  VOICE_PRESETS,
  type AppSettings,
  type MemoryItem,
  type ModelId,
  type ReasoningEffort,
  type SettingsTabId,
  type ThemeMode,
  type UserProfile,
} from "@/lib/types";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  settings: AppSettings;
  user: UserProfile;
  memories: MemoryItem[];
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onDeleteMemory: (id: string) => void;
  onExportAllData: () => void;
  onClearAllChats: () => void;
  onSignOut: () => void;
  cloudStatus?: "off" | "loading" | "on" | "no-tables" | "error";
  syncError?: string | null;
  notifications?: NotificationState;
  onEnableNotifications?: () => void;
  onDisableNotifications?: () => void;
  onTestNotification?: () => void;
  onTestEmail?: () => Promise<{ ok: boolean; error?: string }>;
}

export type NotificationState =
  | "unsupported"
  | "needs-install"
  | "off"
  | "on"
  | "blocked"
  | "working";

const TABS: {
  id: SettingsTabId;
  label: string;
  icon: React.FC<{ size?: number; className?: string }>;
}[] = [
  { id: "general", label: "General", icon: SettingsIcon },
  { id: "models", label: "Models & Aisod 3A", icon: SparklesIcon },
  { id: "personalization", label: "Personalization", icon: SlidersIcon },
  { id: "voice", label: "Voice", icon: WaveformIcon },
  { id: "privacy", label: "Data & Privacy", icon: ShieldIcon },
  { id: "account", label: "Account & Billing", icon: CreditCardIcon },
];

export function SettingsModal({
  open,
  initialTab = "models",
  settings,
  user,
  memories,
  onClose,
  onUpdateSettings,
  onDeleteMemory,
  onExportAllData,
  onClearAllChats,
  onSignOut,
  cloudStatus = "off",
  syncError = null,
  notifications = "unsupported",
  onEnableNotifications,
  onDisableNotifications,
  onTestNotification,
  onTestEmail,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [previewPlaying, setPreviewPlaying] = useState<string | null>(null);
  const [clearedNotice, setClearedNotice] = useState(false);
  const [emailStatus, setEmailStatus] = useState<"idle" | "sending" | "sent" | string>("idle");
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  if (!open) return null;

  const activePreset =
    VOICE_PRESETS.find((v) => v.id === settings.voicePreset) ?? VOICE_PRESETS[0];

  const handlePlayVoicePreview = async (presetId = settings.voicePreset) => {
    const preset =
      VOICE_PRESETS.find((v) => v.id === presetId) ?? VOICE_PRESETS[0];
    // Only one preview at a time
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
    setPreviewPlaying(preset.id);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: preset.sampleLine,
          preset: preset.id,
          speed: settings.voiceSpeed,
        }),
      });
      if (!res.ok) throw new Error("TTS failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (previewAudioRef.current === audio) setPreviewPlaying(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPreviewPlaying(null);
      };
      await audio.play();
    } catch {
      setPreviewPlaying(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/25 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] h-[610px] max-h-[90vh] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden flex flex-col sm:flex-row animate-fade-up"
        style={{ boxShadow: "var(--shadow-popover)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Navigation Column (Screen 7) */}
        <aside className="w-full sm:w-[228px] shrink-0 bg-[var(--bg-sidebar)] border-b sm:border-b-0 sm:border-r border-[var(--border-hairline)] p-4 flex flex-col">
          <div className="px-2 pb-3 sm:pb-4 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-[var(--ink-primary)]">
              Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <nav className="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--bg-active)] text-[var(--ink-primary)] font-medium"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Icon
                    size={15}
                    className={active ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Content Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-14 px-6 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <h3 className="text-[16.5px] font-semibold text-[var(--ink-primary)]">
              {TABS.find((t) => t.id === activeTab)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:flex w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] items-center justify-center transition-colors cursor-pointer"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* TAB: MODELS & AISOD 3A (Matches Screen 7 exact layout) */}
            {activeTab === "models" && (
              <>
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--ink-primary)] mb-3">
                    Default Model
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(["aisod-3a", "aisod-3a-uncensored"] as ModelId[]).map(
                      (id) => {
                        const m = AISOD_MODELS[id];
                        const selected = settings.defaultModel === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => onUpdateSettings({ defaultModel: id })}
                            className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                              selected
                                ? "border-[#0066FF] bg-[var(--bg-active)]/40 ring-1 ring-[#0066FF]/20"
                                : "border-[var(--border-hairline)] hover:border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                            }`}
                          >
                            <AisodLogo size={26} className="mb-3" />
                            <div className="flex items-center gap-2">
                              <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                                {m.name}
                              </span>
                              {m.badge && (
                                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
                                  {m.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)] leading-snug">
                              {id === "aisod-3a"
                                ? "Balanced flagship model for everyday tasks and deep reasoning."
                                : "Open-ended responses without content guardrails."}
                            </p>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="h-px bg-[var(--border-hairline)]" />

                {/* Default Reasoning Effort */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Default Reasoning Effort
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Choose how much thinking effort to allocate to responses
                    </p>
                  </div>
                  <div className="grid grid-cols-3 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0">
                    {(
                      [
                        { id: "fast", label: "Fast" },
                        { id: "balanced", label: "Balanced" },
                        { id: "deep", label: "Deep Think" },
                      ] as { id: ReasoningEffort; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ defaultReasoning: opt.id })
                        }
                        className={`px-3 py-1.5 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
                          settings.defaultReasoning === opt.id
                            ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Appearance */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Appearance
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Choose light, dark, or system theme
                    </p>
                  </div>
                  <div className="grid grid-cols-3 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0">
                    {(["light", "dark", "system"] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ appearance: mode })}
                        className={`px-3.5 py-1.5 text-[12.5px] font-medium capitalize rounded-lg transition-all cursor-pointer ${
                          settings.appearance === mode
                            ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cross-chat memory */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Cross-chat memory
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Allow Aisod 3A to remember helpful context across conversations
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.crossChatMemory}
                    onChange={(v) => onUpdateSettings({ crossChatMemory: v })}
                  />
                </div>

                {/* Voice preset preview */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Voice preset: {activePreset.name} ({activePreset.tagline})
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Natural conversational voice for audio responses
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePlayVoicePreview()}
                    className="h-9 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--ink-primary)] flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                  >
                    <span>
                      {previewPlaying === activePreset.id ? "Playing..." : "Preview"}
                    </span>
                    <PlayIcon size={11} />
                  </button>
                </div>
              </>
            )}

            {/* TAB: GENERAL */}
            {activeTab === "general" && (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Appearance
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Switch between Light, Dark, or your OS preference
                    </p>
                  </div>
                  <div className="grid grid-cols-3 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                    {(["light", "dark", "system"] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ appearance: mode })}
                        className={`px-3 py-1.5 text-[12.5px] font-medium capitalize rounded-lg cursor-pointer ${
                          settings.appearance === mode
                            ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                            : "text-[var(--ink-muted)]"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Language
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Language Aisod replies in, and listens for in voice & dictation
                    </p>
                  </div>
                  <select
                    value={settings.language}
                    onChange={(e) =>
                      onUpdateSettings({ language: e.target.value })
                    }
                    className="h-9 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13px] text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]"
                  >
                    <option>English (US)</option>
                    <option>English (UK)</option>
                    <option>Español</option>
                    <option>Français</option>
                    <option>Deutsch</option>
                    <option>日本語</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Press Enter to send
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Use Shift + Enter to insert a new line
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.sendOnEnter}
                    onChange={(v) => onUpdateSettings({ sendOnEnter: v })}
                  />
                </div>
              </>
            )}

            {/* TAB: PERSONALIZATION */}
            {activeTab === "personalization" && (
              <>
                <div>
                  <label className="block text-[13.5px] font-semibold text-[var(--ink-primary)] mb-1">
                    Custom instructions
                  </label>
                  <p className="text-[12.5px] text-[var(--ink-muted)] mb-2.5">
                    Tell Aisod 3A how you prefer responses to be formatted and reasoned.
                  </p>
                  <textarea
                    rows={4}
                    value={settings.customInstructions}
                    onChange={(e) =>
                      onUpdateSettings({ customInstructions: e.target.value })
                    }
                    className="w-full p-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[13.5px] text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF] resize-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Response style
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      How long and how technical Aisod&apos;s answers are
                    </p>
                  </div>
                  <div className="grid grid-cols-4 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0">
                    {(["Balanced", "Concise", "Detailed", "Technical"] as const).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => onUpdateSettings({ responseStyle: style })}
                        className={`px-2.5 py-1.5 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
                          settings.responseStyle === style
                            ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--ink-primary)] mb-2">
                    Saved Memories ({memories.length})
                  </div>
                  <div className="space-y-2">
                    {memories.length === 0 ? (
                      <p className="text-[13px] text-[var(--ink-muted)]">
                        No saved memories yet.
                      </p>
                    ) : (
                      memories.map((mem) => (
                        <div
                          key={mem.id}
                          className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]"
                        >
                          <p className="text-[13px] text-[var(--ink-secondary)]">
                            {mem.text}
                          </p>
                          <button
                            type="button"
                            onClick={() => onDeleteMemory(mem.id)}
                            className="text-[var(--ink-faint)] hover:text-red-500 p-1 cursor-pointer"
                            title="Forget"
                          >
                            <TrashIcon size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {/* TAB: VOICE */}
            {activeTab === "voice" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {VOICE_PRESETS.map((preset) => {
                    const active = settings.voicePreset === preset.id;
                    return (
                      <div
                        key={preset.id}
                        onClick={() =>
                          onUpdateSettings({ voicePreset: preset.id })
                        }
                        className={`p-3.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          active
                            ? "border-[#0066FF] bg-[var(--bg-active)]/40"
                            : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div>
                          <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                            {preset.name}
                          </div>
                          <div className="text-[12px] text-[var(--ink-muted)]">
                            {preset.tagline}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayVoicePreview(preset.id);
                          }}
                          className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <PlayIcon size={10} />
                          {previewPlaying === preset.id ? "Playing" : "Preview"}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Speaking speed
                    </span>
                    <span className="text-[12.5px] font-mono text-[var(--ink-muted)]">
                      {settings.voiceSpeed.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.3}
                    step={0.05}
                    value={settings.voiceSpeed}
                    onChange={(e) =>
                      onUpdateSettings({ voiceSpeed: Number(e.target.value) })
                    }
                    className="w-full accent-[#0066FF]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Natural interruption (Barge-in)
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Pause Aisod automatically when you start speaking
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.voiceAutoInterrupt}
                    onChange={(v) =>
                      onUpdateSettings({ voiceAutoInterrupt: v })
                    }
                  />
                </div>
              </>
            )}

            {/* TAB: DATA & PRIVACY */}
            {activeTab === "privacy" && (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Improve Aisod 3A for everyone
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Off by default. Your chats and Uncensored sessions remain private.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={settings.allowModelImprovement}
                    onChange={(v) =>
                      onUpdateSettings({ allowModelImprovement: v })
                    }
                  />
                </div>

                <div className="h-px bg-[var(--border-hairline)]" />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Export workspace data
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Download all chats, documents, and projects as JSON
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onExportAllData}
                    className="h-9 px-3.5 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-medium cursor-pointer"
                  >
                    Export JSON
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                      Clear chat history
                    </div>
                    <p className="text-[12.5px] text-[var(--ink-muted)]">
                      Remove all saved chats from your account
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm("Delete ALL chats? This can't be undone.")) return;
                      onClearAllChats();
                      setClearedNotice(true);
                      setTimeout(() => setClearedNotice(false), 2200);
                    }}
                    className="h-9 px-3.5 rounded-xl border border-red-200 [[data-theme=dark]_&]:border-red-900/60 text-red-600 hover:bg-red-50 [[data-theme=dark]_&]:hover:bg-red-950/40 text-[13px] font-medium cursor-pointer"
                  >
                    {clearedNotice ? "Cleared" : "Delete all chats"}
                  </button>
                </div>
              </>
            )}

            {/* TAB: ACCOUNT & BILLING */}
            {activeTab === "account" && (
              <>
                <div className="flex items-center justify-between p-4 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)]">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#00D8FF] to-[#0055FF] text-white flex items-center justify-center text-[15px] font-semibold">
                      {user.initials}
                    </div>
                    <div>
                      <div className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
                        {user.name}
                      </div>
                      <div className="text-[12.5px] text-[var(--ink-muted)]">
                        {user.email}
                      </div>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[12px] font-semibold bg-[var(--bg-active)] text-[#0066FF]">
                    Aisod {user.plan}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-[var(--border-hairline)] space-y-2">
                  <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                    Included in Aisod Pro
                  </div>
                  <ul className="text-[13px] text-[var(--ink-secondary)] space-y-1">
                    <li>• Unlimited Aisod 3A & Aisod 3A Uncensored conversations</li>
                    <li>• Deep Think reasoning + live Document Canvas</li>
                    <li>• Real-time Aisod 3A Voice sessions</li>
                  </ul>
                </div>

                <div className="p-4 rounded-xl border border-[var(--border-hairline)] space-y-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        cloudStatus === "on" && !syncError
                          ? "bg-emerald-500"
                          : cloudStatus === "loading"
                          ? "bg-amber-400 animate-pulse"
                          : "bg-red-500"
                      }`}
                    />
                    Cloud sync
                  </div>
                  <p className="text-[12.5px] text-[var(--ink-muted)]" data-testid="cloud-status">
                    {cloudStatus === "on" && !syncError
                      ? "On — chats, documents, projects, memories and settings are saved to your account and appear on every device."
                      : cloudStatus === "on" && syncError
                      ? `Couldn't save the latest changes: ${syncError}. They're kept on this device and will retry.`
                      : cloudStatus === "loading"
                      ? "Loading your data…"
                      : cloudStatus === "no-tables"
                      ? "Off — the database isn't set up yet. Everything is saved on this device only."
                      : cloudStatus === "error"
                      ? "Couldn't reach the server. Everything is saved on this device and will sync when it's back."
                      : "Off."}
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                        Notifications
                      </div>
                      <p className="text-[12.5px] text-[var(--ink-muted)]" data-testid="notif-status">
                        {notifications === "on"
                          ? "On for this device. Aisod will notify you when a reply, document or image is ready while you're away."
                          : notifications === "off"
                          ? "Get notified when a long reply, document or image is ready."
                          : notifications === "working"
                          ? "Setting up…"
                          : notifications === "blocked"
                          ? "Blocked in your browser settings. Allow notifications for this site, then try again."
                          : notifications === "needs-install"
                          ? "On iPhone/iPad: tap Share → “Add to Home Screen”, open AisodChat from your Home Screen, then turn this on."
                          : "This browser doesn't support notifications."}
                      </p>
                    </div>
                    {(notifications === "off" || notifications === "on") && (
                      <ToggleSwitch
                        checked={notifications === "on"}
                        onChange={(v) => (v ? onEnableNotifications?.() : onDisableNotifications?.())}
                      />
                    )}
                  </div>
                  {notifications === "on" && (
                    <button
                      type="button"
                      onClick={onTestNotification}
                      className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium cursor-pointer"
                    >
                      Send a test notification
                    </button>
                  )}
                </div>

                <div className="p-4 rounded-xl border border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                        Email notifications
                      </div>
                      <p className="text-[12.5px] text-[var(--ink-muted)]">
                        Email {user.email} when a long reply, document, or image finishes while you&apos;re away.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={settings.emailNotifications !== false}
                      onChange={(v) => onUpdateSettings({ emailNotifications: v })}
                    />
                  </div>
                  {onTestEmail && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={emailStatus === "sending"}
                        onClick={async () => {
                          setEmailStatus("sending");
                          const res = await onTestEmail();
                          setEmailStatus(res.ok ? "sent" : res.error || "Failed to send");
                        }}
                        className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium cursor-pointer disabled:opacity-60"
                      >
                        {emailStatus === "sending" ? "Sending…" : "Send a test email"}
                      </button>
                      {emailStatus === "sent" && (
                        <span className="text-[12.5px] text-emerald-600 font-medium">
                          Sent to {user.email}
                        </span>
                      )}
                      {emailStatus !== "idle" && emailStatus !== "sending" && emailStatus !== "sent" && (
                        <span className="text-[12.5px] text-red-600 font-medium">
                          {emailStatus}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="h-9 px-4 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--ink-primary)] cursor-pointer"
                  >
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
        checked ? "bg-[#0066FF]" : "bg-slate-300 [[data-theme=dark]_&]:bg-slate-700"
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}
