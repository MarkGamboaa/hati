import { cn } from "@/lib/utils";

/**
 * Hati brand mark: a vibrant coral-rose squircle holding a sunlit cream peso
 * coin cleanly split diagonally in two ("hati") with a fresh mint spark.
 */
export function HatiLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={cn("size-9 shrink-0", className)} aria-hidden="true">
      <defs>
        <linearGradient id="hati-coral-bg" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF6B4A" />
          <stop offset="55%" stopColor="#F0433A" />
          <stop offset="100%" stopColor="#D81B60" />
        </linearGradient>
        <linearGradient id="hati-coin-left" x1="8" y1="8" x2="24" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF7" />
          <stop offset="100%" stopColor="#FDE6C4" />
        </linearGradient>
        <linearGradient id="hati-coin-right" x1="18" y1="10" x2="34" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A7F3D0" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
        <clipPath id="hati-split-l">
          <polygon points="0,0 24.2,0 14.2,40 0,40" />
        </clipPath>
        <clipPath id="hati-split-r">
          <polygon points="26,0 40,0 40,40 16,40" />
        </clipPath>
      </defs>

      {/* Vibrant coral-rose rounded tile */}
      <rect width="40" height="40" rx="12" fill="url(#hati-coral-bg)" />

      {/* Left half of the split peso coin (nudged up-left) */}
      <g transform="translate(-0.9 -0.8)" clipPath="url(#hati-split-l)">
        <circle cx="20" cy="20" r="11.5" fill="url(#hati-coin-left)" />
        <text
          x="14.2"
          y="24.2"
          textAnchor="middle"
          fill="#C82333"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          fontSize="12.5"
          fontWeight="900"
        >
          ₱
        </text>
      </g>

      {/* Right half of the split coin in fresh mint (nudged down-right) */}
      <g transform="translate(0.9 0.8)" clipPath="url(#hati-split-r)">
        <circle cx="20" cy="20" r="11.5" fill="url(#hati-coin-right)" />
        <circle cx="25.2" cy="17.2" r="2.1" fill="#065F46" fillOpacity="0.35" />
        <path
          d="M21.8 24.5H27.2"
          stroke="#065F46"
          strokeOpacity="0.45"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
