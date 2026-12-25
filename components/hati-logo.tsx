import { cn } from "@/lib/utils";

/**
 * Hati brand mark: an iconic blue ₱1,000 Philippine Peso bill cleanly split in
 * half along a diagonal cut ("hati").
 */
export function HatiLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={cn("size-8 shrink-0", className)} aria-hidden="true">
      <defs>
        <linearGradient id="hati-1k-bg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#12213F" />
          <stop offset="100%" stopColor="#091122" />
        </linearGradient>
        <linearGradient id="hati-1k-bill" x1="4" y1="9" x2="32" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2E82F7" />
          <stop offset="100%" stopColor="#124CC2" />
        </linearGradient>
        {/* Left half clip */}
        <clipPath id="hati-bill-left">
          <polygon points="0,0 21.5,0 13.5,36 0,36" />
        </clipPath>
        {/* Right half clip */}
        <clipPath id="hati-bill-right">
          <polygon points="22.5,0 36,0 36,36 14.5,36" />
        </clipPath>
      </defs>

      {/* Deep navy-slate app tile */}
      <rect width="36" height="36" rx="10" fill="url(#hati-1k-bg)" />

      {/* Left half of the blue ₱1,000 bill (shifted slightly up-left) */}
      <g transform="translate(-0.7 -0.7)" clipPath="url(#hati-bill-left)">
        <rect x="4.5" y="10" width="27" height="16" rx="2.6" fill="url(#hati-1k-bill)" />
        <rect x="6" y="11.5" width="24" height="13" rx="1.4" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.9" />
        {/* Crisp ₱ symbol */}
        <text
          x="10.8"
          y="21.3"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
          fontSize="10.5"
          fontWeight="800"
        >
          ₱
        </text>
      </g>

      {/* Right half of the blue ₱1,000 bill (shifted slightly down-right) */}
      <g transform="translate(0.7 0.7)" clipPath="url(#hati-bill-right)">
        <rect x="4.5" y="10" width="27" height="16" rx="2.6" fill="url(#hati-1k-bill)" />
        <rect x="6" y="11.5" width="24" height="13" rx="1.4" stroke="#93C5FD" strokeOpacity="0.45" strokeWidth="0.9" />
        {/* Signature polymer security band + oval window */}
        <rect x="20.2" y="10" width="2.2" height="16" fill="#93C5FD" fillOpacity="0.28" />
        <ellipse cx="25.8" cy="15.2" rx="2.3" ry="1.8" fill="#0B1933" fillOpacity="0.45" stroke="#BFDBFE" strokeWidth="0.8" />
        {/* 1000 numeral */}
        <text
          x="24.2"
          y="22.8"
          textAnchor="middle"
          fill="#DBEAFE"
          fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
          fontSize="5.2"
          fontWeight="800"
          letterSpacing="-0.2"
        >
          1000
        </text>
      </g>
    </svg>
  );
}
