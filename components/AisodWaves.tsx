import { memo, useId } from "react";

/** A static line drawing, stretched to the width of the welcome screen. */
export const AisodWaves = memo(function AisodWaves() {
  const gradient = useId();
  return (
    <svg aria-hidden="true" className="aisod-waves" viewBox="0 0 1440 340" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="#154bff" />
          <stop offset=".25" stopColor="#00baff" />
          <stop offset=".52" stopColor="#80eaff" />
          <stop offset=".78" stopColor="#006aff" />
          <stop offset="1" stopColor="#1741fa" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${gradient})`} strokeWidth="1.1">
        {Array.from({ length: 60 }, (_, i) => (
          <path key={i} d={`M-20 ${28 + 5*i}
            C250 ${30 + 8*i} 340 ${480 - 6*i} 730 ${280 + i}
            S1180 ${-40 + 10*i} 1460 ${170 - 2*i}`} />
        ))}
      </g>
    </svg>
  );
});
