"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowUpIcon, CloseIcon } from "./Icons";

// Transcribe-only recorder: speech -> text in the composer. Never sends on its own.
// X = discard, ■ = stop and put text in the box, ↑ = stop and send.

const BAR_COUNT = 72;
const SAMPLE_MS = 70;

type SpeechRecInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void;
  onerror: (e: { error?: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

interface DictationBarProps {
  lang?: string;
  onCancel: () => void;
  onDone: (text: string) => void;
  onSend: (text: string) => void;
}

export function DictationBar({ lang = "en-US", onCancel, onDone, onSend }: DictationBarProps) {
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0));
  const [finalText, setFinalText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    return w.SpeechRecognition || w.webkitSpeechRecognition ? null : "Transcription needs Chrome or Edge.";
  });

  const finalRef = useRef("");
  const interimRef = useRef("");
  const activeRef = useRef(true);
  const recRef = useRef<SpeechRecInstance | null>(null);
  const textBoxRef = useRef<HTMLDivElement>(null);

  // Speech recognition (live text)
  useEffect(() => {
    activeRef.current = true;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const start = () => {
      const rec = new SpeechRec();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          const t = r[0]?.transcript ?? "";
          if (r.isFinal) {
            finalRef.current = (finalRef.current + " " + t).replace(/\s+/g, " ").trim();
          } else {
            interim += t;
          }
        }
        interimRef.current = interim.trim();
        setFinalText(finalRef.current);
        setInterimText(interimRef.current);
      };
      rec.onerror = (e) => {
        if (!activeRef.current || recRef.current !== rec || e.error === "no-speech") return;
        activeRef.current = false;
        setError(e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Allow microphone access to transcribe."
          : "Dictation stopped. Check your mic and connection.");
      };
      rec.onend = () => {
        // Chrome stops after a pause; keep going until the user ends it
        if (activeRef.current && recRef.current === rec) {
          window.setTimeout(() => activeRef.current && start(), 120);
        }
      };
      recRef.current = rec;
      try {
        rec.start();
      } catch {
        activeRef.current = false;
        setError("Couldn’t start dictation.");
      }
    };
    start();

    return () => {
      activeRef.current = false;
      const rec = recRef.current;
      recRef.current = null;
      try {
        rec?.abort();
      } catch {
        // ignore
      }
    };
  }, [lang]);

  // Live scrolling waveform from the (noise-suppressed) mic
  useEffect(() => {
    if (error) return;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: number | null = null;
    let cancelled = false;

    navigator.mediaDevices
      ?.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        timer = window.setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          // Map quiet room noise to ~0, normal speech to ~0.6–1
          const level = Math.min(1, Math.max(0, (rms - 0.008) * 9));
          setLevels((prev) => [...prev.slice(1), level]);
        }, SAMPLE_MS);
      })
      .catch(() => setError((e) => e ?? "Allow microphone access to transcribe."));

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
    };
  }, [error]);

  useEffect(() => {
    textBoxRef.current?.scrollTo({ top: textBoxRef.current.scrollHeight });
  }, [finalText, interimText]);

  // Esc cancels
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const collect = () => {
    activeRef.current = false;
    return (finalRef.current + " " + interimRef.current).replace(/\s+/g, " ").trim();
  };

  const liveText = (finalText + " " + interimText).trim();

  return (
    <div
      className="relative rounded-3xl bg-[var(--bg-elevated)] border border-[#0066FF]/45 ring-4 ring-[#0066FF]/[0.06] px-3 pt-3 pb-2.5"
      style={{ boxShadow: "var(--shadow-composer)" }}
    >
      {/* Live transcript */}
      <div
        ref={textBoxRef}
        className="min-h-[28px] max-h-[120px] overflow-y-auto px-1.5 pb-2 text-[14.5px] leading-snug"
      >
        {error ? (
          <span className="text-red-500">{error}</span>
        ) : liveText ? (
          <>
            <span className="text-[var(--ink-primary)]">{finalText}</span>
            {interimText && (
              <span className="text-[var(--ink-muted)]">
                {finalText ? " " : ""}
                {interimText}
              </span>
            )}
          </>
        ) : (
          <span className="text-[var(--ink-faint)]">Listening… start talking</span>
        )}
      </div>

      {/* Recording row: X · waveform · stop · send */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          title="Discard recording (Esc)"
          className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <CloseIcon size={15} />
        </button>

        <div className="flex-1 min-w-0 h-9 flex items-center justify-between gap-[2px] overflow-hidden" aria-hidden>
          {levels.map((lv, i) => (
            <span
              key={i}
              className="w-[2.5px] shrink-0 rounded-full bg-[var(--ink-muted)] transition-[height] duration-75"
              style={{
                height: `${Math.max(2.5, lv * 34)}px`,
                opacity: lv < 0.04 ? 0.45 : 0.9,
              }}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => onDone(collect())}
          title="Stop and edit text"
          className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <span className="w-3 h-3 rounded-[3px] bg-[var(--ink-secondary)]" />
        </button>

        <button
          type="button"
          onClick={() => {
            const text = collect();
            if (text) onSend(text);
            else onCancel();
          }}
          title="Stop and send"
          className="w-9 h-9 shrink-0 rounded-full bg-[#0066FF] hover:bg-[#0055DD] text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUpIcon size={16} />
        </button>
      </div>
    </div>
  );
}
