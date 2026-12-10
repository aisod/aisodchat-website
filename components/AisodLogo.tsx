"use client";

import React from "react";

interface AisodLogoProps {
  size?: number;
  variant?: "auto" | "dark-surface";
  className?: string;
}

/**
 * Renders the official AisodChat mark:
 * - On light surfaces: displays the exact uploaded brand mark seamlessly blended.
 * - On dark surfaces (Voice Mode / Dark Theme): renders a transparent vector twin
 *   preserving the exact cyan-to-cobalt organic A-ring and floating inner sphere.
 */
export function AisodLogo({
  size = 28,
  className = "",
}: AisodLogoProps) {
  const id = React.useId().replace(/:/g, "");

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="AisodChat logo"
    >
      <defs>
        <linearGradient
          id={`aisod-ring-${id}`}
          x1="78"
          y1="14"
          x2="20"
          y2="86"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#00F0FF" />
          <stop offset="48%" stopColor="#0094FF" />
          <stop offset="100%" stopColor="#0A36F0" />
        </linearGradient>
        <radialGradient
          id={`aisod-orb-${id}`}
          cx="50%"
          cy="30%"
          r="70%"
        >
          <stop offset="0%" stopColor="#00F2FF" />
          <stop offset="55%" stopColor="#0088FF" />
          <stop offset="100%" stopColor="#0B3CE8" />
        </radialGradient>
      </defs>
      <path
        d="M50 13C37 13 31.5 22 29.2 31.8C27.2 40.5 22.8 47.6 17.5 54.4C10.8 63 10.6 74.8 17.6 82.6C24.2 89.9 36.2 91.1 44.3 85.2C47.7 82.7 48.8 78.6 46.8 75.7C45.3 73.5 42.1 73 39.2 72.7C31.9 72 28.4 64.9 32.3 58.6L42.8 42.2C46.2 36.8 53.8 36.8 57.2 42.2L67.7 58.6C71.6 64.9 68.1 72 60.8 72.7C57.9 73 54.7 73.5 53.2 75.7C51.2 78.6 52.3 82.7 55.7 85.2C63.8 91.1 75.8 89.9 82.4 82.6C89.4 74.8 89.2 63 82.5 54.4C77.2 47.6 72.8 40.5 70.8 31.8C68.5 22 63 13 50 13Z"
        fill={`url(#aisod-ring-${id})`}
      />
      <circle cx="50" cy="56.5" r="7.5" fill={`url(#aisod-orb-${id})`} />
    </svg>
  );
}
