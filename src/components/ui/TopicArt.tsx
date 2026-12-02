import React from "react";

export type TopicKey = "g-clients" | "g-people" | "g-docs" | "g-talk" | "g-insight" | "g-admin" | "welcome";

const GOLD = "#E2C17E";
const GOLD2 = "#B8974B";

/** On-brand illustrations: each menu group shows artwork about its own subject. */
export function TopicArt({ topic, className = "" }: { topic: TopicKey; className?: string }) {
  const id = `ta-${topic}`;
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#16365E" /><stop offset="1" stopColor="#0A1A30" />
        </linearGradient>
        <linearGradient id={`${id}-gd`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={GOLD} /><stop offset="1" stopColor={GOLD2} />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.75" cy="0.2" r="0.7">
          <stop offset="0" stopColor="#B8974B" stopOpacity=".45" /><stop offset="1" stopColor="#B8974B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="300" fill={`url(#${id}-bg)`} />
      <rect width="400" height="300" fill={`url(#${id}-glow)`} />
      <g stroke="#fff" strokeOpacity=".05">{Array.from({ length: 10 }).map((_, i) => <line key={i} x1={i * 44} y1="0" x2={i * 44} y2="300" />)}</g>

      {topic === "g-clients" && (
        <g>
          {/* coins stack + loan card + growing sprout */}
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i} transform={`translate(70 ${215 - i * 20})`}>
              <ellipse cx="50" cy="12" rx="50" ry="14" fill="#8a6d2f" /><ellipse cx="50" cy="6" rx="50" ry="14" fill={`url(#${id}-gd)`} />
              <ellipse cx="50" cy="6" rx="36" ry="9" fill="none" stroke="#fff" strokeOpacity=".35" />
            </g>
          ))}
          <g transform="translate(205 70) rotate(-6)">
            <rect width="150" height="96" rx="14" fill="#fff" /><rect x="14" y="16" width="34" height="24" rx="5" fill={`url(#${id}-gd)`} />
            <rect x="14" y="56" width="90" height="8" rx="4" fill="#0F2A4A" opacity=".85" /><rect x="14" y="72" width="56" height="7" rx="3.5" fill="#0F2A4A" opacity=".3" />
            <text x="136" y="30" textAnchor="end" fontSize="13" fontWeight="800" fill="#0F2A4A">24 / 24</text>
          </g>
          <path d="M300 250 C300 215 300 205 300 190" stroke="#7FB58A" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d="M300 205 C275 205 262 190 260 172 C282 170 298 182 300 205Z" fill="#7FB58A" /><path d="M300 192 C322 190 336 176 338 158 C316 158 302 172 300 192Z" fill="#9BCDA4" />
        </g>
      )}

      {topic === "g-people" && (
        <g>
          {/* office building + people */}
          <rect x="70" y="90" width="120" height="160" rx="8" fill="#fff" opacity=".95" />
          {[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={86 + c * 34} y={106 + r * 34} width="22" height="22" rx="4" fill={(r + c) % 3 === 0 ? `url(#${id}-gd)` : "#0F2A4A"} opacity={(r + c) % 3 === 0 ? 1 : 0.8} />))}
          <rect x="116" y="222" width="28" height="28" rx="4" fill={GOLD2} />
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(${225 + i * 52} ${150 + (i === 1 ? -14 : 0)})`}>
              <circle cx="22" cy="20" r="18" fill={["#F1D58E", "#fff", "#9BCDA4"][i]} />
              <path d="M-4 100 C-4 62 8 48 22 48 C36 48 48 62 48 100Z" fill={["#B8974B", "#24497C", "#78805C"][i]} />
            </g>
          ))}
        </g>
      )}

      {topic === "g-docs" && (
        <g>
          {/* stacked documents, signature, shield with check */}
          <rect x="110" y="60" width="150" height="190" rx="12" fill="#fff" opacity=".35" transform="rotate(-9 185 155)" />
          <rect x="120" y="55" width="150" height="190" rx="12" fill="#fff" opacity=".6" transform="rotate(-3 195 150)" />
          <g transform="translate(135 48)">
            <rect width="150" height="196" rx="12" fill="#fff" />
            <rect x="16" y="18" width="70" height="10" rx="5" fill="#0F2A4A" />
            {[0, 1, 2, 3, 4].map((i) => <rect key={i} x="16" y={46 + i * 18} width={118 - (i % 2) * 28} height="7" rx="3.5" fill="#0F2A4A" opacity=".2" />)}
            <path d="M18 168 C34 140 44 176 56 154 S78 150 96 164" stroke="#B8974B" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          </g>
          <g transform="translate(270 150)">
            <path d="M40 0 L80 14 V58 C80 86 60 104 40 112 C20 104 0 86 0 58 V14Z" fill={`url(#${id}-gd)`} />
            <path d="M22 54 L36 69 L60 40" stroke="#0F2A4A" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
        </g>
      )}

      {topic === "g-talk" && (
        <g>
          {/* chat bubbles + envelope */}
          <g transform="translate(60 60)">
            <rect width="180" height="78" rx="22" fill="#fff" />
            <path d="M34 78 L20 106 L62 78Z" fill="#fff" />
            <rect x="22" y="22" width="110" height="9" rx="4.5" fill="#0F2A4A" /><rect x="22" y="42" width="76" height="9" rx="4.5" fill="#0F2A4A" opacity=".3" />
          </g>
          <g transform="translate(150 150)">
            <rect width="190" height="70" rx="22" fill={`url(#${id}-gd)`} />
            <path d="M156 70 L172 96 L124 70Z" fill={GOLD2} />
            <rect x="22" y="20" width="120" height="9" rx="4.5" fill="#0F2A4A" /><rect x="22" y="40" width="80" height="9" rx="4.5" fill="#0F2A4A" opacity=".4" />
          </g>
          <g transform="translate(290 40)">
            <rect width="74" height="54" rx="9" fill="#fff" opacity=".95" /><path d="M4 8 L37 34 L70 8" stroke="#0F2A4A" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="70" cy="2" r="12" fill="#E5484D" />
          </g>
        </g>
      )}

      {topic === "g-insight" && (
        <g>
          {/* bar chart + trend line + donut */}
          {[60, 96, 78, 130, 112, 168].map((h, i) => <rect key={i} x={64 + i * 36} y={250 - h} width="24" height={h} rx="6" fill={i === 5 ? `url(#${id}-gd)` : "#fff"} opacity={i === 5 ? 1 : 0.75} />)}
          <path d="M72 168 L108 140 L144 152 L180 108 L216 120 L264 70" stroke={GOLD} strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="264" cy="70" r="8" fill="#fff" stroke={GOLD2} strokeWidth="4" />
          <g transform="translate(300 150)">
            <circle cx="42" cy="42" r="34" fill="none" stroke="#fff" strokeOpacity=".2" strokeWidth="14" />
            <circle cx="42" cy="42" r="34" fill="none" stroke={GOLD} strokeWidth="14" strokeDasharray="150 214" strokeLinecap="round" transform="rotate(-90 42 42)" />
            <text x="42" y="48" textAnchor="middle" fontSize="16" fontWeight="800" fill="#fff">70%</text>
          </g>
        </g>
      )}

      {topic === "g-admin" && (
        <g>
          {/* gears + toggles + lock */}
          {[{ x: 150, y: 140, r: 54, c: "#fff" }, { x: 250, y: 90, r: 34, c: GOLD }].map((g, i) => (
            <g key={i} transform={`translate(${g.x} ${g.y})`}>
              {Array.from({ length: 10 }).map((_, k) => <rect key={k} x={-g.r * 0.14} y={-g.r - 10} width={g.r * 0.28} height="18" rx="4" fill={g.c} transform={`rotate(${k * 36})`} />)}
              <circle r={g.r} fill={g.c} /><circle r={g.r * 0.42} fill="#0F2A4A" />
            </g>
          ))}
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(240 ${150 + i * 34})`}>
              <rect width="90" height="22" rx="11" fill="#fff" opacity=".2" /><circle cx={i === 1 ? 22 : 68} cy="11" r="9" fill={i === 1 ? "#fff" : GOLD} />
            </g>
          ))}
          <g transform="translate(70 210)"><rect width="46" height="36" rx="7" fill={`url(#${id}-gd)`} /><path d="M10 0 V-12 a13 13 0 0 1 26 0 V0" stroke="#fff" strokeWidth="5" fill="none" /></g>
        </g>
      )}

      {topic === "welcome" && (
        <g>
          {/* rising skyline + ledger line + sun */}
          <circle cx="290" cy="90" r="46" fill={`url(#${id}-gd)`} opacity=".95" />
          <circle cx="290" cy="90" r="70" fill="none" stroke={GOLD} strokeOpacity=".3" /><circle cx="290" cy="90" r="96" fill="none" stroke={GOLD} strokeOpacity=".15" />
          {[70, 110, 90, 150, 120, 180, 140].map((h, i) => <rect key={i} x={30 + i * 50} y={300 - h} width="36" height={h} rx="6" fill="#fff" opacity={0.12 + i * 0.07} />)}
          <path d="M30 230 L90 200 L150 212 L210 160 L270 172 L350 110" stroke={GOLD} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="350" cy="110" r="9" fill="#fff" stroke={GOLD2} strokeWidth="4" />
        </g>
      )}
    </svg>
  );
}
