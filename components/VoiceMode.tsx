"use client";

import React, { useEffect, useRef, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import {
  ChevronDownIcon,
  CloseIcon,
  KeyboardIcon,
  MicIcon,
  MicOffIcon,
  ScreenIcon,
  SlidersIcon,
  TranscriptIcon,
} from "./Icons";
import {
  AISOD_MODELS,
  VOICE_PRESETS,
  type ModelId,
  type VoicePresetId,
} from "@/lib/types";

interface VoiceModeProps {
  modelId: ModelId;
  voicePresetId: VoicePresetId;
  voiceSpeed: number;
  onChangeModel: (modelId: ModelId) => void;
  onChangeVoicePreset: (preset: VoicePresetId) => void;
  onClose: () => void;
  onSendTranscriptToChat?: (userSaid: string, aiSaid: string) => void;
}

interface VoiceTurn {
  role: "user" | "assistant";
  text: string;
}

export function VoiceMode({
  modelId,
  voicePresetId,
  voiceSpeed,
  onChangeModel,
  onChangeVoicePreset,
  onClose,
  onSendTranscriptToChat,
}: VoiceModeProps) {
  const [status, setStatus] = useState<"listening" | "thinking" | "speaking">("listening");
  const [muted, setMuted] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [caption, setCaption] = useState("Start speaking to talk with Aisod 3A.");
  const [turns, setTurns] = useState<VoiceTurn[]>([]);

  const recognitionRef = useRef<unknown>(null);
  const activePreset =
    VOICE_PRESETS.find((v) => v.id === voicePresetId) ?? VOICE_PRESETS[0];

  const speakText = (text: string) => {
    setStatus("speaking");
    setCaption(text);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = activePreset.rate * voiceSpeed;
      utter.pitch = activePreset.pitch;
      utter.onend = () => setStatus("listening");
      utter.onerror = () => setStatus("listening");
      window.speechSynthesis.speak(utter);
    } else {
      setTimeout(() => setStatus("listening"), 2800);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => setStatus("listening"), 3200);
    return () => {
      clearTimeout(timer);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleUserUtterance = (spoken: string) => {
    const trimmed = spoken.trim();
    if (!trimmed) return;
    setTurns((prev) => [...prev, { role: "user", text: trimmed }]);
    setStatus("thinking");
    setCaption(`"${trimmed}"`);

    setTimeout(() => {
      const isUncensored = modelId === "aisod-3a-uncensored";
      let reply = "";
      if (trimmed.toLowerCase().includes("latency")) {
        reply = isUncensored
          ? "Honestly, anything above 350 milliseconds feels sluggish in voice. Cut two serialization hops and stream audio chunks immediately on the first clause."
          : "Your current 320ms voice budget is ambitious and solid. The biggest lever is streaming TTS on the first punctuation boundary rather than waiting for full sentences.";
      } else if (trimmed.toLowerCase().includes("pitch")) {
        reply =
          "Lead with speed and clarity: Aisod 3A gives you flagship reasoning, an optional Abliterated mode, live code execution, and real-time voice in one calm workspace.";
      } else {
        reply = isUncensored
          ? `Got it—on "${trimmed}", let's skip the fluff. I've captured the core point and can drop it straight into your active chat or Document Canvas whenever you're ready.`
          : `Understood. I've pulled the main points for "${trimmed}"—want me to write that into your Document Canvas or keep talking through it?`;
      }

      setTurns((prev) => [...prev, { role: "assistant", text: reply }]);
      onSendTranscriptToChat?.(trimmed, reply);
      speakText(reply);
    }, 850);
  };

  const toggleLiveMic = () => {
    if (muted) {
      setMuted(false);
      setStatus("listening");
      // Try browser Web Speech API if supported
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = "en-US";
          rec.interimResults = false;
          rec.onresult = (event) => {
            const transcript = event.results[0]?.[0]?.transcript;
            if (transcript) handleUserUtterance(transcript);
          };
          rec.onerror = () => setStatus("listening");
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Fallback silently to interactive chips
        }
      }
    } else {
      setMuted(true);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      const rec = recognitionRef.current as { stop?: () => void } | null;
      rec?.stop?.();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#070B14] text-slate-100 flex flex-col justify-between overflow-hidden select-none">
      {/* Subtle atmospheric center gradient */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 44%, rgba(0, 128, 255, 0.14) 0%, rgba(7, 11, 20, 0.96) 56%, #050810 100%)",
        }}
      />

      {/* Top Bar (Screen 6) */}
      <header className="relative z-20 flex items-center justify-between px-5 sm:px-8 pt-6">
        <div className="flex items-center gap-3 relative">
          <AisodLogo size={32} variant="dark-surface" />

          <button
            type="button"
            onClick={() => setShowModelMenu((m) => !m)}
            className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.12] text-[13.5px] font-medium text-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <span>{AISOD_MODELS[modelId].name}</span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-300">Voice</span>
            <ChevronDownIcon size={14} className="text-slate-400" />
          </button>

          {showModelMenu && (
            <div className="absolute left-11 top-11 w-64 rounded-2xl bg-[#101727] border border-white/10 p-1.5 shadow-2xl z-30">
              {(["aisod-3a", "aisod-3a-uncensored"] as ModelId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeModel(id);
                    setShowModelMenu(false);
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-left text-[13px] flex items-center justify-between cursor-pointer ${
                    modelId === id
                      ? "bg-[#0066FF]/25 text-white font-medium"
                      : "text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <span>{AISOD_MODELS[id].name}</span>
                  {id === "aisod-3a-uncensored" && (
                    <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                      Unfiltered
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top-Right Transcript & Voice Settings */}
        <div className="flex items-center gap-2.5 relative">
          <button
            type="button"
            onClick={() => {
              setShowTranscript((t) => !t);
              setShowVoiceSettings(false);
            }}
            title="Toggle transcript"
            className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              showTranscript
                ? "bg-[#0066FF]/25 border-[#00D8FF]/40 text-white"
                : "bg-white/[0.06] border-white/[0.12] text-slate-200 hover:bg-white/[0.12]"
            }`}
          >
            <TranscriptIcon size={16} />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowVoiceSettings((s) => !s);
              setShowTranscript(false);
            }}
            title="Voice preset"
            className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              showVoiceSettings
                ? "bg-[#0066FF]/25 border-[#00D8FF]/40 text-white"
                : "bg-white/[0.06] border-white/[0.12] text-slate-200 hover:bg-white/[0.12]"
            }`}
          >
            <SlidersIcon size={16} />
          </button>

          {showVoiceSettings && (
            <div className="absolute right-0 top-12 w-64 rounded-2xl bg-[#101727] border border-white/10 p-2 shadow-2xl z-30">
              <div className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Voice Preset
              </div>
              {VOICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onChangeVoicePreset(preset.id);
                    speakText(preset.sampleLine);
                    setShowVoiceSettings(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between transition-colors cursor-pointer ${
                    preset.id === voicePresetId
                      ? "bg-[#0066FF]/25 text-white"
                      : "text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div>
                    <div className="text-[13px] font-medium">{preset.name}</div>
                    <div className="text-[11.5px] text-slate-400">
                      {preset.tagline}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#00D8FF]">Preview</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Center Luminous Cyan-to-Cobalt Orb & Live Captions (Screen 6) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6">
        <div className="relative flex items-center justify-center w-[280px] h-[280px] sm:w-[320px] sm:h-[320px]">
          {/* Concentric Audio Ripples */}
          <div
            className={`absolute w-[195px] h-[195px] rounded-full border border-[#00C8FF]/25 ${
              status === "speaking" ? "animate-ripple-1" : "scale-110 opacity-35"
            }`}
          />
          <div
            className={`absolute w-[195px] h-[195px] rounded-full border border-[#0088FF]/20 ${
              status === "speaking" ? "animate-ripple-2" : "scale-125 opacity-25"
            }`}
          />
          <div
            className={`absolute w-[195px] h-[195px] rounded-full border border-[#0055FF]/15 ${
              status === "speaking" ? "animate-ripple-3" : "scale-140 opacity-15"
            }`}
          />

          {/* Main Glowing Fluid Orb */}
          <button
            type="button"
            onClick={toggleLiveMic}
            title={muted ? "Unmute & listen" : "Listening"}
            className={`relative w-[176px] h-[176px] sm:w-[196px] sm:h-[196px] rounded-full overflow-hidden cursor-pointer transition-transform ${
              status === "speaking"
                ? "animate-orb-speak"
                : "animate-orb-breathe"
            }`}
            style={{
              background:
                "radial-gradient(circle at 32% 24%, #82F7FF 0%, #00D4FF 30%, #0077FF 66%, #0B34DF 100%)",
              boxShadow:
                "0 0 70px 14px rgba(0, 175, 255, 0.36), inset 0 -16px 32px rgba(5, 24, 110, 0.55), inset 0 10px 24px rgba(255, 255, 255, 0.4)",
            }}
          >
            {/* Flowing internal cyan-blue wave highlight */}
            <div
              className="absolute inset-x-[-20%] top-[34%] h-[42%] rounded-[48%] opacity-55 blur-[4px] animate-wave-drift"
              style={{
                background:
                  "linear-gradient(90deg, rgba(160,248,255,0.85), rgba(0,190,255,0.4), rgba(140,240,255,0.8))",
              }}
            />
            <div
              className="absolute inset-x-[-10%] bottom-[-8%] h-[48%] rounded-full opacity-55 blur-[8px]"
              style={{
                background:
                  "radial-gradient(circle at 50% 80%, #0625B8 0%, transparent 72%)",
              }}
            />
          </button>
        </div>

        {/* Status & Live Caption */}
        <p className="mt-4 text-[13.5px] font-medium text-slate-400 tracking-wide">
          {muted
            ? "Microphone muted"
            : status === "speaking"
            ? `Aisod (${activePreset.name}) is speaking...`
            : status === "thinking"
            ? "Aisod 3A is thinking..."
            : "Listening..."}
        </p>

        <p className="mt-3 max-w-[660px] text-center text-[19px] sm:text-[22px] font-normal leading-[1.5] text-slate-100">
          {caption}
        </p>
      </main>

      {/* Optional Slide-over Transcript Panel */}
      {showTranscript && (
        <aside className="fixed right-6 top-20 bottom-28 w-[320px] max-w-[calc(100vw-3rem)] rounded-2xl bg-[#0E1525]/95 backdrop-blur-md border border-white/10 p-4 z-30 flex flex-col shadow-2xl">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <span className="text-[13px] font-semibold text-white">
              Live Transcript
            </span>
            <button
              type="button"
              onClick={() => setShowTranscript(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <CloseIcon size={14} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-3 space-y-3 text-[13px]">
            {turns.map((t, i) => (
              <div key={i} className="space-y-0.5">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  {t.role === "user" ? "You" : AISOD_MODELS[modelId].name}
                </div>
                <p className="text-slate-200 leading-relaxed">{t.text}</p>
              </div>
            ))}
          </div>
        </aside>
      )}

      {/* Bottom Floating Dark Glass Control Dock (Screen 6) */}
      <footer className="relative z-20 flex flex-col items-center pb-8 pt-2">
        {screenSharing && (
          <div className="mb-3 px-3 py-1 rounded-full bg-[#0066FF]/20 border border-[#00D8FF]/30 text-[12px] text-[#7BE6FF]">
            Workspace context shared with Aisod 3A Voice
          </div>
        )}

        <div className="flex items-center gap-3 px-4 py-2.5 rounded-full bg-white/[0.06] backdrop-blur-md border border-white/[0.12] shadow-2xl">
          <button
            type="button"
            onClick={toggleLiveMic}
            title={muted ? "Unmute & listen" : "Mute microphone"}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              muted
                ? "bg-white/10 text-slate-400 hover:bg-white/15"
                : "bg-[#00D8FF]/20 border border-[#00D8FF]/50 text-white shadow-[0_0_20px_rgba(0,216,255,0.28)]"
            }`}
          >
            {muted ? <MicOffIcon size={18} /> : <MicIcon size={18} />}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Switch to text chat"
            className="w-12 h-12 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <KeyboardIcon size={18} />
          </button>

          <button
            type="button"
            onClick={() => setScreenSharing((s) => !s)}
            title="Share workspace context"
            className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              screenSharing
                ? "bg-[#0066FF]/30 border-[#00D8FF]/50 text-white"
                : "bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.1] text-slate-200"
            }`}
          >
            <ScreenIcon size={18} />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="End Voice Mode"
            className="w-12 h-12 rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white flex items-center justify-center transition-colors shadow-lg cursor-pointer"
          >
            <CloseIcon size={19} />
          </button>
        </div>
      </footer>
    </div>
  );
}
