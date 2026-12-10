"use client";

import React, { useEffect, useRef, useState } from "react";

interface ImageGenerationLoaderProps {
  mode?: "generate" | "edit";
}

const STAGES_GENERATE = [
  "Interpreting prompt",
  "Composing framing & depth",
  "Rendering light & texture",
  "Refining fine details",
];

const STAGES_EDIT = [
  "Analyzing source image",
  "Mapping edit regions",
  "Blending light & texture",
  "Finalizing image edit",
];

/**
 * AisodChat's signature image-generation waiting animation:
 * A 60fps cyan-to-cobalt luminous dot-matrix interference lattice
 * on a crisp light ice-alabaster canvas (auto-adapts to Dark Mode),
 * with live stage label & percentage pill.
 */
export function ImageGenerationLoader({
  mode = "generate",
}: ImageGenerationLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState(3);
  const [stageIndex, setStageIndex] = useState(0);

  const stages = mode === "edit" ? STAGES_EDIT : STAGES_GENERATE;

  useEffect(() => {
    const start = performance.now();
    const interval = window.setInterval(() => {
      const elapsedSec = (performance.now() - start) / 1000;
      const pct = Math.min(
        96,
        Math.max(3, Math.round(96 * (1 - Math.exp(-elapsedSec / 5.2))))
      );
      setProgress(pct);
      if (elapsedSec > 9) setStageIndex(3);
      else if (elapsedSec > 5.2) setStageIndex(2);
      else if (elapsedSec > 2.2) setStageIndex(1);
      else setStageIndex(0);
    }, 180);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 380;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const cols = 26;
    const rows = 26;
    const pad = 22;
    const stepX = (size - pad * 2) / (cols - 1);
    const stepY = (size - pad * 2) / (rows - 1);
    const startTime = performance.now();

    const draw = (now: number) => {
      const t = (now - startTime) * 0.001;
      const isDark =
        document.documentElement.getAttribute("data-theme") === "dark";

      ctx.clearRect(0, 0, size, size);

      // Light ice-alabaster canvas (or obsidian when dark theme is active)
      ctx.fillStyle = isDark ? "#0D1321" : "#F5F9FF";
      ctx.fillRect(0, 0, size, size);

      // Orbiting Aisod cyan-to-cobalt focal energy point
      const orbX = size * 0.5 + Math.cos(t * 0.85) * 68;
      const orbY = size * 0.5 + Math.sin(t * 1.1) * 58;

      // Soft airy cyan-blue radial glow
      const aura = ctx.createRadialGradient(orbX, orbY, 12, orbX, orbY, 195);
      if (isDark) {
        aura.addColorStop(0, "rgba(0, 229, 255, 0.22)");
        aura.addColorStop(0.5, "rgba(0, 102, 255, 0.14)");
        aura.addColorStop(1, "rgba(13, 19, 33, 0)");
      } else {
        aura.addColorStop(0, "rgba(0, 216, 255, 0.24)");
        aura.addColorStop(0.45, "rgba(0, 112, 255, 0.11)");
        aura.addColorStop(1, "rgba(245, 249, 255, 0)");
      }
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, size, size);

      // Secondary counter-orbiting soft sky highlight
      const orb2X = size * 0.5 - Math.cos(t * 0.65) * 76;
      const orb2Y = size * 0.5 - Math.sin(t * 0.9) * 64;
      const aura2 = ctx.createRadialGradient(orb2X, orb2Y, 8, orb2X, orb2Y, 150);
      aura2.addColorStop(
        0,
        isDark ? "rgba(0, 102, 255, 0.14)" : "rgba(56, 189, 248, 0.16)"
      );
      aura2.addColorStop(1, "rgba(245, 249, 255, 0)");
      ctx.fillStyle = aura2;
      ctx.fillRect(0, 0, size, size);

      // Render interference dot-matrix lattice
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = pad + c * stepX;
          const y = pad + r * stepY;

          const dx = x - orbX;
          const dy = y - orbY;
          const dist = Math.sqrt(dx * dx + dy * dy);

          const cx = x - size / 2;
          const cy = y - size / 2;
          const edgeFade = Math.max(
            0.16,
            1 - Math.pow(Math.sqrt(cx * cx + cy * cy) / (size * 0.64), 2.1)
          );

          const wave1 = Math.sin(dist * 0.042 - t * 3.1);
          const wave2 = Math.cos(c * 0.28 + r * 0.22 - t * 1.9);
          const coreBoost = Math.exp(-(dist * dist) / 16000);
          const energy = Math.max(
            0,
            Math.min(
              1,
              0.18 + coreBoost * 0.72 + (wave1 * 0.5 + wave2 * 0.5) * 0.24
            )
          );

          const radius = 0.9 + energy * 2.1;
          const alpha = (isDark ? 0.12 + energy * 0.85 : 0.14 + energy * 0.78) * edgeFade;

          // Cyan -> Electric Blue -> Deep Cobalt on light background
          const red = isDark ? Math.round(6 + energy * 22) : Math.round(0 + (1 - energy) * 32);
          const green = isDark
            ? Math.round(75 + energy * 165)
            : Math.round(92 + energy * 124);
          const blue = 255;

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="space-y-2.5 animate-fade-up">
      {/* Top Status Row with Custom Aisod 3-Dot Orbital Spinner */}
      <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-[var(--ink-secondary)]">
        <span className="relative inline-flex items-center justify-center w-4 h-4">
          <span
            className="absolute w-1.5 h-1.5 rounded-full bg-[#00C8FF] animate-ping"
            style={{ top: 1, left: 5 }}
          />
          <span
            className="absolute w-1.5 h-1.5 rounded-full bg-[#0066FF]"
            style={{ bottom: 1.5, left: 1.5 }}
          />
          <span
            className="absolute w-1.5 h-1.5 rounded-full bg-[#00B4FF]"
            style={{ bottom: 1.5, right: 1.5 }}
          />
        </span>
        <span>
          {mode === "edit" ? "Editing image" : "Creating image"} ·{" "}
          <span className="text-[var(--ink-muted)] font-normal">
            {stages[stageIndex]}
          </span>
        </span>
      </div>

      {/* Light Luminous Halftone Lattice Card */}
      <div className="relative w-full max-w-[380px] aspect-square rounded-2xl overflow-hidden border border-[#DCE7F7] [[data-theme=dark]_&]:border-[var(--border-hairline)] shadow-[0_10px_30px_-10px_rgba(0,102,255,0.14)] bg-[#F5F9FF] [[data-theme=dark]_&]:bg-[#0D1321]">
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          aria-label="Generating image animation"
        />

        {/* Bottom-left subtle frosted light model pill */}
        <div className="absolute left-3.5 bottom-3.5 px-2.5 py-1 rounded-full bg-white/80 [[data-theme=dark]_&]:bg-white/[0.08] backdrop-blur-md border border-[#DCE7F7] [[data-theme=dark]_&]:border-white/10 text-[11px] font-mono text-slate-600 [[data-theme=dark]_&]:text-slate-300">
          {mode === "edit" ? "qwen-image-3-edit" : "qwen-image-3"}
        </div>

        {/* Bottom-right live frosted light progress pill */}
        <div className="absolute right-3.5 bottom-3.5 px-3 py-1 rounded-full bg-white/85 [[data-theme=dark]_&]:bg-[#0B1220]/90 backdrop-blur-md border border-[#DCE7F7] [[data-theme=dark]_&]:border-white/10 text-[12px] font-mono font-semibold text-[#0066FF] [[data-theme=dark]_&]:text-[#38BDF8] tabular-nums shadow-xs">
          {progress}%
        </div>
      </div>
    </div>
  );
}
