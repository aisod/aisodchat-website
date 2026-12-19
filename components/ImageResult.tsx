"use client";

import React, { useEffect, useState } from "react";
import { downloadImage } from "./image-canvas";
import { CloseIcon, DownloadIcon, RefreshIcon } from "./Icons";
import { imageModelLabel, type GeneratedImagePayload, type ImageAspectRatio } from "@/lib/types";

const ratioCss = (r?: ImageAspectRatio) => (r ?? "1:1").replace(":", " / ");

/** Width of the main image so tall images don't take over the screen */
const mainWidth = (r?: ImageAspectRatio) =>
  r === "16:9" ? 560 : r === "4:3" ? 480 : r === "9:16" ? 270 : r === "3:4" ? 330 : 420;

const STAGES_GENERATE = ["Reading your prompt", "Composing the scene", "Rendering light & texture", "Adding final details"];
const STAGES_EDIT = ["Looking at your image", "Mapping the changes", "Blending light & texture", "Finishing the edit"];
const STAGES_UPSCALE = ["Reading your image", "Enhancing resolution 2×", "Sharpening fine details", "Saving HD image"];

function UpscaleIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z" />
      <path d="M19 14v6M16 17h6" />
    </svg>
  );
}

function WandIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 4-1 1M21 10l-1-1M18 3v2M21 6h-2M14 10 4 20M12 8l4 4" />
    </svg>
  );
}

function ExpandIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

export function ImageGenerating({
  img,
  onStop,
}: {
  img: GeneratedImagePayload;
  onStop?: () => void;
}) {
  const count = Math.max(1, img.count ?? 1);
  const stages =
    img.mode === "upscale"
      ? STAGES_UPSCALE
      : img.mode === "edit"
      ? STAGES_EDIT
      : STAGES_GENERATE;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  const started = img.startedAt ?? now;
  const elapsed = Math.max(0, (now - started) / 1000);
  const expected = count > 1 ? 9 : 6; // typical seconds for this request
  const progress = Math.min(96, Math.max(3, Math.round(96 * (1 - Math.exp(-elapsed / (expected / 1.8))))));
  const stage = stages[Math.min(stages.length - 1, Math.floor((elapsed / expected) * stages.length))];
  const width = count > 1 ? Math.min(520, mainWidth(img.aspectRatio) + 100) : mainWidth(img.aspectRatio);

  return (
    <div className="space-y-3 animate-fade-up" style={{ maxWidth: width }}>
      <div className="text-[13.5px] thinking-shimmer">{stage}…</div>
      <div className={`grid gap-2.5 ${count > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="img-skeleton rounded-2xl"
            style={{ aspectRatio: ratioCss(img.aspectRatio), animationDelay: `${i * 0.25}s` }}
          />
        ))}
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1 h-1 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#00D4FF] to-[#0066FF] transition-[width] duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="text-[12px] font-mono tabular-nums text-[var(--ink-muted)]">{progress}%</span>
        {onStop && (
          <button
            type="button"
            onClick={onStop}
            className="h-7 px-2.5 rounded-full border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center gap-1 cursor-pointer"
          >
            <CloseIcon size={11} />
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

const FOLLOW_UPS = ["Add more detail", "Warmer colours", "Make it more minimal"];

export function ImageResultCard({
  img,
  showFollowUps,
  onSelect,
  onView,
  onUpscale,
  upscaling,
  onFollowUp,
  onMore,
  onImageLoad,
}: {
  img: GeneratedImagePayload;
  showFollowUps: boolean;
  onSelect: (index: number) => void;
  onView: (edit: boolean) => void;
  onUpscale?: (dataUrl: string) => void;
  upscaling?: boolean;
  onFollowUp: (text: string) => void;
  onMore?: () => void;
  onImageLoad?: () => void;
}) {
  const [downloadError, setDownloadError] = useState(false);
  const src = img.dataUrl!;
  const variants = (img.variants ?? []).map((v, i) => ({ ...v, i })).filter((v) => v.dataUrl);
  const selected = img.selected ?? 0;
  const width = mainWidth(img.aspectRatio);

  const meta = [
    img.mode === "upscale"
      ? "2× HD"
      : img.mode === "edit"
      ? "Edited"
      : img.aspectRatio === "16:9"
      ? "Landscape"
      : img.aspectRatio === "9:16"
      ? "Portrait"
      : img.aspectRatio && img.aspectRatio !== "1:1"
      ? img.aspectRatio
      : "Square",
    img.style,
    img.durationMs ? `${(img.durationMs / 1000).toFixed(1)}s` : null,
  ].filter(Boolean);

  const frosted = "backdrop-blur-md bg-slate-950/45 hover:bg-slate-950/65 text-white";
  return (
    <div className="space-y-3 animate-fade-up">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--ink-muted)]">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--bg-active)] text-[#0066FF] font-medium">
          {imageModelLabel(img.model, img.mode)}
        </span>
        <span>{meta.join(" · ")}</span>
      </div>
      {img.notice && (
        <p role="status" className="text-[13px] leading-relaxed text-[var(--ink-secondary)]">{img.notice}</p>
      )}

      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-2.5">
        <div
          className="relative group min-w-0 w-full rounded-2xl overflow-hidden bg-[var(--bg-subtle)] shadow-[0_18px_40px_-20px_rgba(15,40,90,0.45)]"
          style={{ maxWidth: width }}
        >
          <button type="button" className="block w-full cursor-zoom-in" aria-label="Open image viewer" onClick={() => onView(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={img.prompt} onLoad={onImageLoad} className="w-full h-auto block" />
          </button>
          <div className="absolute left-2.5 right-2.5 bottom-2.5 flex flex-wrap items-center justify-end gap-1.5 sm:pointer-fine:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => onView(true)}
              className={`h-9 px-2 sm:h-8 sm:px-3 rounded-xl ${frosted} text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer`}
            >
              <WandIcon />
              Edit
            </button>
            {onUpscale && img.mode !== "upscale" && (
              <button
                type="button"
                disabled={upscaling}
                onClick={() => onUpscale(src)}
                title="Upscale 2× resolution"
                className={`h-9 px-2 sm:h-8 sm:px-3 rounded-xl ${frosted} disabled:opacity-50 text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer`}
              >
                <UpscaleIcon />
                2×
              </button>
            )}
            <button
              type="button"
              onClick={() => onView(false)}
              title="View full size"
              aria-label="View full size"
              className={`size-9 sm:size-8 rounded-xl ${frosted} flex items-center justify-center cursor-pointer`}
            >
              <ExpandIcon />
            </button>
            <button
              type="button"
              onClick={() => {
                setDownloadError(false);
                void downloadImage(src).catch(() => setDownloadError(true));
              }}
              aria-label="Download image"
              className="cursor-pointer h-9 min-w-9 justify-center px-2 sm:h-8 sm:px-3 rounded-xl bg-white/95 hover:bg-white text-slate-900 text-[12.5px] font-semibold flex items-center gap-1.5 backdrop-blur-md"
            >
              <DownloadIcon size={14} />
              <span className="hidden min-[400px]:inline">Download</span>
            </button>
          </div>
        </div>

        {variants.length > 1 && (
          <div
            className="flex sm:flex-col gap-2 w-full max-w-[350px] sm:w-auto justify-center px-1 sm:px-0 shrink-0"
            style={{ "--variant-ratio": ratioCss(img.aspectRatio) } as React.CSSProperties}
          >
            {variants.map((v) => (
              <button
                key={v.i}
                type="button"
                onClick={() => onSelect(v.i)}
                title={`Variation ${v.i + 1}`}
                className={`min-w-0 flex-1 max-w-[66px] aspect-square sm:aspect-(--variant-ratio) sm:flex-none sm:max-w-none sm:w-[78px] rounded-xl overflow-hidden transition-all cursor-pointer ${
                  v.i === selected
                    ? "ring-2 ring-[#0066FF] ring-offset-2 ring-offset-[var(--bg-canvas)]"
                    : "opacity-75 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={v.dataUrl} alt="" className="w-full h-full object-cover block" />
              </button>
            ))}
            {onMore && (
              <button
                type="button"
                onClick={onMore}
                title="Generate a new set"
                className="min-w-0 flex-1 max-w-[66px] aspect-square sm:aspect-(--variant-ratio) sm:flex-none sm:max-w-none sm:w-[78px] rounded-xl border-[1.5px] border-dashed border-[var(--border-strong)] hover:border-[#0066FF]/50 text-[var(--ink-muted)] hover:text-[#0066FF] flex flex-col items-center justify-center gap-0 sm:gap-1 text-[11px] cursor-pointer"
              >
                <RefreshIcon size={15} />
                Redo
              </button>
            )}
          </div>
        )}
      </div>

      {downloadError && <p role="alert" className="text-sm">Download failed. Reopen the image and try again.</p>}
      {showFollowUps && (
        <div className="flex flex-wrap gap-2">
          {FOLLOW_UPS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFollowUp(f)}
              className="h-8 px-3 rounded-full border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
            >
              {f}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
