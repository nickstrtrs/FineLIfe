// "Fini", FineLife's own mascot (style guide §7): a round green sprout with big eyes,
// flat thick shapes, 2-3 tones per shape. Its costume follows the student's interest.
// Decorative: hidden from screen readers; anything it "says" is real text in <MascotSays>.

import type { ReactNode } from "react";
import type { MascotVariant } from "./mascotVariant";

const C = {
  body: "#58CC02",
  shade: "#3F9200",
  belly: "#A5EB5C",
  ink: "#2B2B2B",
  mouth: "#102B00",
  cheek: "#FF86D0",
  white: "#FFFFFF",
  blue: "#1CB0F6",
  blueDark: "#1287C2",
  yellow: "#FFC800",
  red: "#FF4B4B",
  grey: "#CFCFCF",
};

function Sprout() {
  return (
    <g>
      <rect x="77" y="30" width="6" height="22" rx="3" fill={C.shade} />
      <path d="M80 40 C 66 28, 52 34, 56 46 C 64 50, 76 48, 80 40 Z" fill={C.body} />
      <path d="M80 36 C 94 22, 110 28, 106 40 C 98 46, 86 44, 80 36 Z" fill={C.belly} />
    </g>
  );
}

function Costume({ variant }: { variant: MascotVariant }) {
  switch (variant) {
    case "dinosaur":
      return (
        <g>
          <path d="M120 112 Q148 116 152 94 Q140 104 118 98 Z" fill={C.body} />
          <path d="M54 60 L62 38 L72 56 Z" fill={C.yellow} />
          <path d="M70 52 L80 28 L90 52 Z" fill={C.yellow} />
          <path d="M88 56 L98 38 L106 60 Z" fill={C.yellow} />
        </g>
      );
    case "space":
      return (
        <g>
          <rect x="77" y="12" width="6" height="18" rx="3" fill={C.grey} />
          <circle cx="80" cy="12" r="7" fill={C.red} />
          <circle cx="80" cy="90" r="62" fill={C.blue} fillOpacity="0.18" stroke={C.blue} strokeWidth="6" />
          <path d="M44 62 Q52 46 68 42" stroke={C.white} strokeWidth="6" strokeLinecap="round" fill="none" />
        </g>
      );
    case "sports":
      return (
        <g>
          <rect x="36" y="64" width="88" height="12" rx="6" fill={C.blue} />
          <circle cx="128" cy="128" r="15" fill={C.white} stroke={C.ink} strokeWidth="4" />
          <path d="M128 120 L135 125 L132 133 L124 133 L121 125 Z" fill={C.ink} />
        </g>
      );
    case "music":
      return (
        <g>
          <path d="M36 88 C 36 32, 124 32, 124 88" stroke={C.ink} strokeWidth="8" fill="none" strokeLinecap="round" />
          <rect x="24" y="76" width="18" height="30" rx="9" fill={C.blue} />
          <rect x="118" y="76" width="18" height="30" rx="9" fill={C.blue} />
        </g>
      );
    case "gaming":
      return (
        <g>
          <rect x="50" y="112" width="60" height="28" rx="14" fill={C.ink} />
          <rect x="60" y="123" width="14" height="5" rx="2" fill={C.white} />
          <rect x="64.5" y="118.5" width="5" height="14" rx="2" fill={C.white} />
          <circle cx="94" cy="122" r="4" fill={C.red} />
          <circle cx="101" cy="130" r="4" fill={C.yellow} />
        </g>
      );
    case "cooking":
      return (
        <g>
          <circle cx="62" cy="42" r="15" fill={C.white} stroke={C.grey} strokeWidth="4" />
          <circle cx="80" cy="34" r="17" fill={C.white} stroke={C.grey} strokeWidth="4" />
          <circle cx="98" cy="42" r="15" fill={C.white} stroke={C.grey} strokeWidth="4" />
          <rect x="58" y="44" width="44" height="16" rx="5" fill={C.white} stroke={C.grey} strokeWidth="4" />
        </g>
      );
    case "movies":
      return (
        <g>
          <circle cx="124" cy="98" r="7" fill={C.white} />
          <circle cx="134" cy="96" r="7" fill={C.yellow} />
          <circle cx="144" cy="100" r="7" fill={C.white} />
          <path d="M116 102 L150 102 L144 138 L122 138 Z" fill={C.red} />
          <path d="M126 102 L130 138 M138 102 L136 138" stroke={C.white} strokeWidth="5" />
        </g>
      );
    case "animals":
      return (
        <g>
          <path d="M46 70 L52 36 L76 56 Z" fill={C.body} />
          <path d="M114 70 L108 36 L84 56 Z" fill={C.body} />
          <path d="M53 60 L56 46 L66 56 Z" fill={C.cheek} />
          <path d="M107 60 L104 46 L94 56 Z" fill={C.cheek} />
        </g>
      );
    default:
      return null;
  }
}

/** The mascot itself. `size` in rem. */
export function Mascot({ variant = "sprout", size = 8, className = "" }: { variant?: MascotVariant; size?: number; className?: string }) {
  const hasHeadgear = variant === "cooking" || variant === "animals" || variant === "dinosaur";
  return (
    <svg
      viewBox="0 0 160 160"
      aria-hidden="true"
      focusable="false"
      className={`mascot-bob shrink-0 ${className}`}
      style={{ width: `${size}rem`, height: `${size}rem` }}
    >
      <ellipse cx="80" cy="146" rx="42" ry="6" fill="#000" opacity="0.08" />
      {!hasHeadgear && <Sprout />}
      {variant === "dinosaur" && <Costume variant="dinosaur" />}
      <ellipse cx="62" cy="136" rx="13" ry="8" fill={C.shade} />
      <ellipse cx="98" cy="136" rx="13" ry="8" fill={C.shade} />
      <ellipse cx="80" cy="98" rx="46" ry="42" fill={C.shade} />
      <ellipse cx="80" cy="92" rx="46" ry="42" fill={C.body} />
      <ellipse cx="80" cy="108" rx="26" ry="19" fill={C.belly} />
      <ellipse cx="64" cy="84" rx="12" ry="13" fill={C.white} />
      <ellipse cx="96" cy="84" rx="12" ry="13" fill={C.white} />
      <circle cx="66" cy="87" r="6" fill={C.ink} />
      <circle cx="98" cy="87" r="6" fill={C.ink} />
      <circle cx="68.5" cy="84" r="2.2" fill={C.white} />
      <circle cx="100.5" cy="84" r="2.2" fill={C.white} />
      <ellipse cx="52" cy="100" rx="7" ry="4.5" fill={C.cheek} opacity="0.7" />
      <ellipse cx="108" cy="100" rx="7" ry="4.5" fill={C.cheek} opacity="0.7" />
      <path d="M71 101 Q80 110 89 101" stroke={C.mouth} strokeWidth="4.5" strokeLinecap="round" fill="none" />
      {variant !== "dinosaur" && <Costume variant={variant} />}
    </svg>
  );
}

/** The mascot with a speech bubble; the bubble's text is real HTML (read by screen readers). */
export function MascotSays({ variant, children, size = 7, className = "" }: { variant?: MascotVariant; children: ReactNode; size?: number; className?: string }) {
  return (
    <div className={`flex items-end gap-3 ${className}`}>
      <Mascot variant={variant} size={size} />
      <div className="relative mb-6 max-w-[34rem] rounded-card border-2 border-line-strong bg-surface px-5 py-4 text-body shadow-[0_4px_0_var(--border-strong)]">
        <span
          aria-hidden="true"
          className="absolute bottom-5 -left-[11px] h-5 w-5 rotate-45 border-b-2 border-l-2 border-line-strong bg-surface"
        />
        <div className="relative">{children}</div>
      </div>
    </div>
  );
}
