"use client";

import React, { useEffect, useRef, useState } from "react";
import { AisodLogo } from "./AisodLogo";
import { CheckIcon, ChevronDownIcon } from "./Icons";
import { AISOD_MODELS, type ModelId, type ReasoningEffort } from "@/lib/types";

interface ModelSwitcherProps {
  modelId: ModelId;
  reasoningEffort: ReasoningEffort;
  thinkEnabled: boolean;
  onChangeModel: (modelId: ModelId) => void;
  onChangeReasoning: (effort: ReasoningEffort) => void;
  onChangeThink: (enabled: boolean) => void;
  compact?: boolean;
  align?: "left" | "right";
  direction?: "down" | "up";
}

export function ModelSwitcher({
  modelId,
  reasoningEffort,
  thinkEnabled,
  onChangeModel,
  onChangeReasoning,
  onChangeThink,
  compact = false,
  align = "left",
  direction = "down",
}: ModelSwitcherProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  const isUncensored = modelId === "aisod-3a-uncensored";

  return (
    <div ref={ref} className="relative w-fit max-w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`max-w-full rounded-full bg-transparent hover:bg-[var(--bg-hover)] transition-colors flex items-center gap-1.5 font-medium text-[var(--ink-primary)] cursor-pointer whitespace-nowrap ${
          compact ? "h-8 px-2.5 text-[13px]" : "h-10 px-1 lg:h-9 lg:px-3 text-[13.5px]"
        }`}
      >
        {!compact && <AisodLogo size={18} className="max-[350px]:hidden" />}
        <span className="truncate">{isUncensored ? "3A Abliterated" : "Aisod 3A"}</span>
        <ChevronDownIcon
          size={13}
          className={`shrink-0 text-[var(--ink-muted)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <button type="button" className="menu-backdrop" aria-label="Close model menu" onClick={() => setOpen(false)} />
      )}
      {open && (
        <div
          role="dialog"
          aria-label="Model and thinking"
          className={`model-menu absolute ${align === "right" ? "right-0" : "left-0"} ${
            direction === "up" ? "bottom-full mb-2.5" : "mt-2"
          } w-[340px] max-h-[calc(var(--screen-height)-5rem)] overflow-y-auto overscroll-contain max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] p-3 z-40 animate-fade-up`}
          style={{ boxShadow: "var(--shadow-popover)" }}
        >
          <div className="px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-faint)]">
            Aisod 3A Family
          </div>

          <div className="space-y-1.5">
            {(["aisod-3a", "aisod-3a-uncensored"] as ModelId[]).map((id) => {
              const m = AISOD_MODELS[id];
              const selected = modelId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeModel(id);
                  }}
                  className={`w-full flex items-start gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    selected
                      ? "bg-[var(--bg-active)]"
                      : "hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <div className="mt-0.5">
                    <AisodLogo size={24} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[13.5px] font-semibold text-[var(--ink-primary)]">
                        {m.name}
                      </span>
                      {m.badge && (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#1E293B] text-white">
                          {m.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--ink-muted)] leading-snug">
                      {m.description}
                    </p>
                  </div>
                  {selected && (
                    <CheckIcon
                      size={16}
                      className="text-[#0066FF] shrink-0 mt-1"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="my-3 h-px bg-[var(--border-hairline)]" />

          {isUncensored ? (
            <>
              <div className="px-2 pb-2 text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-faint)]">
                Thinking
              </div>

              <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                {(
                  [
                    { value: false, label: "Think Off" },
                    { value: true, label: "Think On" },
                  ] as const
                ).map((opt) => {
                  const active = thinkEnabled === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => onChangeThink(opt.value)}
                      className={`min-h-10 lg:min-h-0 py-1.5 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="px-2 pb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-faint)]">
                  Reasoning Effort
                </span>
                <button
                  type="button"
                  onClick={() => onChangeThink(!thinkEnabled)}
                  className={`min-h-9 lg:min-h-0 text-[12px] font-medium cursor-pointer transition-colors ${
                    thinkEnabled
                      ? "text-[#0066FF] hover:opacity-80"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {thinkEnabled ? "Think On" : "Think Off"}
                </button>
              </div>

              <div className="grid grid-cols-3 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                {(
                  [
                    { id: "fast", label: "Fast" },
                    { id: "balanced", label: "Balanced" },
                    { id: "deep", label: "Deep Think" },
                  ] as { id: ReasoningEffort; label: string }[]
                ).map((opt) => {
                  const active = thinkEnabled && reasoningEffort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChangeReasoning(opt.id);
                        if (!thinkEnabled) onChangeThink(true);
                      }}
                      className={`min-h-10 lg:min-h-0 py-1.5 text-[12.5px] font-medium rounded-lg transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs"
                          : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
