import { cn } from "@/lib/utils";

/** Sample profile covers drawn with theme tokens. */
export function ProfileCover({ kind, className }: { kind: "grid" | "waves"; className?: string }) {
  return (
    <svg viewBox="0 0 1200 240" preserveAspectRatio="xMidYMid slice" aria-hidden className={cn("block w-full bg-tint", className)}>
      <rect width="1200" height="240" fill="var(--tint)" />
      {kind === "grid" ? (
        <g stroke="var(--primary)" strokeOpacity=".22">
          {Array.from({ length: 31 }, (_, i) => <line key={`v${i}`} x1={i * 40} y1="0" x2={i * 40} y2="240" />)}
          {Array.from({ length: 7 }, (_, i) => <line key={`h${i}`} x1="0" y1={i * 40} x2="1200" y2={i * 40} />)}
          <g fill="var(--primary)" stroke="none">
            <rect x="160" y="80" width="40" height="40" opacity=".35" /><rect x="640" y="120" width="80" height="40" opacity=".22" /><rect x="920" y="40" width="40" height="80" opacity=".4" /><rect x="400" y="160" width="40" height="40" opacity=".28" />
          </g>
        </g>
      ) : (
        <g fill="none" stroke="var(--primary)" strokeOpacity=".4" strokeWidth="1.5">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={i} d={`M0 ${60 + i * 26} C 200 ${10 + i * 26}, 400 ${130 + i * 26}, 600 ${70 + i * 26} S 1000 ${20 + i * 26}, 1200 ${90 + i * 26}`} />)}
        </g>
      )}
    </svg>
  );
}
