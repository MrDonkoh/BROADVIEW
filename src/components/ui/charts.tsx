"use client";
import React, { useState } from "react";

const GOLD = "#B8974B";
const NAVY = "#0F2A4A";
export const PALETTE = ["#0F2A4A", "#B8974B", "#78805C", "#5B7DB1", "#C77D5A", "#8C7AA8", "#3F8F83"];

/** Donut with centre label and hover-highlighted legend. */
export function Donut({ data, centre, sub, size = 168 }: { data: { label: string; value: number; color?: string }[]; centre: string; sub?: string; size?: number }) {
  const [hi, setHi] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
  const r = 52, C = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 140 140" width={size} height={size} className="shrink-0">
        <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(15,23,42,0.07)" strokeWidth="18" />
        {data.map((d, i) => {
          const len = (Math.max(0, d.value) / total) * C;
          const el = (
            <circle key={d.label} cx="70" cy="70" r={r} fill="none" stroke={d.color || PALETTE[i % PALETTE.length]} strokeWidth={hi === i ? 22 : 18}
              strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 70 70)" strokeLinecap="butt"
              style={{ transition: "stroke-width .2s, opacity .2s", opacity: hi === null || hi === i ? 1 : 0.35 }}
              onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)} />
          );
          acc += len;
          return el;
        })}
        <text x="70" y="68" textAnchor="middle" fontSize={(hi === null && centre.length > 7) ? 12.5 : 17} fontWeight="800" fill="#0B0F17">{hi !== null ? `${((data[hi].value / total) * 100).toFixed(0)}%` : centre}</text>
        <text x="70" y="84" textAnchor="middle" fontSize="8.5" fill="#8A8F99" fontWeight="600">{hi !== null ? data[hi].label : sub}</text>
      </svg>
      <ul className="min-w-0 flex-1 space-y-1.5 text-[12px]">
        {data.map((d, i) => (
          <li key={d.label} onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)} className="flex cursor-default items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.color || PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 flex-1 truncate text-[var(--grims-ink-secondary)]">{d.label}</span>
            <span className="font-bold tabular-nums">{d.value.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Smooth area chart with a hover read-out. */
export function AreaChart({ points, fmt, height = 190 }: { points: { label: string; value: number }[]; fmt: (n: number) => string; height?: number }) {
  const [hi, setHi] = useState<number | null>(null);
  const W = 560, H = height, pad = { l: 8, r: 8, t: 14, b: 22 };
  const max = Math.max(...points.map((p) => p.value), 1);
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(points.length - 1, 1);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const path = points.map((p, i) => {
    if (i === 0) return `M${x(0)},${y(p.value)}`;
    const cx = (x(i - 1) + x(i)) / 2;
    return `C${cx},${y(points[i - 1].value)} ${cx},${y(p.value)} ${x(i)},${y(p.value)}`;
  }).join(" ");
  const area = `${path} L${x(points.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHi(null)}>
        <defs>
          <linearGradient id="ac-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={GOLD} stopOpacity=".38" /><stop offset="1" stopColor={GOLD} stopOpacity="0" /></linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((g) => <line key={g} x1={pad.l} x2={W - pad.r} y1={y(max * g)} y2={y(max * g)} stroke="rgba(15,23,42,0.07)" strokeDasharray="3 4" />)}
        <path d={area} fill="url(#ac-fill)" />
        <path d={path} fill="none" stroke={GOLD} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHi(i)}>
            <rect x={x(i) - (W / points.length) / 2} y="0" width={W / points.length} height={H} fill="transparent" />
            <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="9" fill="#8A8F99">{p.label}</text>
            {hi === i && <><line x1={x(i)} x2={x(i)} y1={pad.t} y2={H - pad.b} stroke={NAVY} strokeOpacity=".25" /><circle cx={x(i)} cy={y(p.value)} r="5.5" fill="#fff" stroke={NAVY} strokeWidth="3" /></>}
          </g>
        ))}
      </svg>
      {hi !== null && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl bg-[var(--grims-navy)] px-3 py-1.5 text-center text-[11px] font-bold text-white shadow-lg" style={{ left: `${(x(hi) / W) * 100}%` }}>
          {fmt(points[hi].value)}<div className="text-[9px] font-medium text-white/60">{points[hi].label}</div>
        </div>
      )}
    </div>
  );
}

/** Horizontal grouped bars (two series) per row, for offices. */
export function GroupedBars({ rows, aLabel, bLabel, fmt }: { rows: { name: string; a: number; b: number }[]; aLabel: string; bLabel: string; fmt: (n: number) => string }) {
  const max = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1);
  return (
    <div>
      <div className="mb-3 flex gap-4 text-[11px] font-semibold text-[var(--grims-ink-secondary)]">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: NAVY }} />{aLabel}</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: "#C77D5A" }} />{bLabel}</span>
      </div>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={r.name}>
            <div className="mb-1 flex justify-between text-[12px]"><span className="font-semibold">{r.name}</span><span className="tabular-nums text-[var(--grims-ink-tertiary)]">{fmt(r.a)} · {fmt(r.b)}</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-black/[0.06]"><div className="grims-grow-x h-full rounded-full" style={{ width: `${(r.a / max) * 100}%`, background: NAVY, ["--d" as string]: `${i * 70}ms` }} /></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/[0.06]"><div className="grims-grow-x h-full rounded-full" style={{ width: `${(r.b / max) * 100}%`, background: "#C77D5A", ["--d" as string]: `${i * 70 + 120}ms` }} /></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Radial gauge ring (0–1). */
export function Gauge({ value, label, color }: { value: number | null; label: string; color?: string }) {
  const v = value == null ? 0 : Math.min(1, Math.max(0, value));
  const r = 30, C = 2 * Math.PI * r;
  const col = color || (v >= 0.8 ? "#059669" : v >= 0.5 ? "#D97706" : "#DC2626");
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <svg viewBox="0 0 80 80" className="h-[76px] w-[76px]">
        <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(15,23,42,0.08)" strokeWidth="9" />
        <circle cx="40" cy="40" r={r} fill="none" stroke={col} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${v * C} ${C}`} transform="rotate(-90 40 40)" style={{ transition: "stroke-dasharray 1s cubic-bezier(.2,.8,.2,1)" }} />
        <text x="40" y="44" textAnchor="middle" fontSize="14" fontWeight="800" fill="#0B0F17">{value == null ? "—" : `${Math.round(v * 100)}%`}</text>
      </svg>
      <div className="text-[11px] font-semibold leading-tight text-[var(--grims-ink-secondary)]">{label}</div>
    </div>
  );
}
