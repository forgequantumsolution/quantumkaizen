// A small static SVG chart for reports. It scales with its container and prints
// exactly as shown (no resize observers, no animation), so the same component
// serves the screen and the A4 document.
import React from 'react';

export interface ChartPoint { x: number; y: number; /** Drawn in red (out of specification). */ bad?: boolean; /** Drawn hollow (not yet reviewed). */ hollow?: boolean; title?: string }
export interface ChartLine { points: { x: number; y: number }[]; color: string; dash?: string; label: string; width?: number }
export interface ChartLimit { y: number; color: string; label: string; dash?: string }

interface MiniChartProps {
  points: ChartPoint[];
  /** Join the points in x order. */
  joinPoints?: boolean;
  lines?: ChartLine[];
  limits?: ChartLimit[];
  /** Tick positions on the x axis; with `xLabels` they carry these texts (categories). */
  xTicks?: number[];
  xLabels?: string[];
  xTitle?: string;
  yTitle?: string;
  height?: number;
  ariaLabel: string;
}

const W = 640;
const PAD = { l: 52, r: 78, t: 10, b: 40 };

function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) { const d = Math.abs(lo) > 0 ? Math.abs(lo) * 0.1 : 1; lo -= d; hi += d; }
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.5; v += step) out.push(Number(v.toPrecision(10)));
  return out;
}
const fmt = (v: number) => (Math.abs(v) >= 10000 ? v.toExponential(1) : String(Number(v.toPrecision(5))));

export default function MiniChart({ points, joinPoints, lines = [], limits = [], xTicks, xLabels, xTitle, yTitle, height = 210, ariaLabel }: MiniChartProps) {
  const H = height;
  const xs = [...points.map((p) => p.x), ...lines.flatMap((l) => l.points.map((p) => p.x)), ...(xTicks ?? [])];
  const ys = [...points.map((p) => p.y), ...lines.flatMap((l) => l.points.map((p) => p.y)), ...limits.map((l) => l.y)];
  if (!xs.length || !ys.length) return null;
  let x0 = Math.min(...xs); let x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 0.5; x1 += 0.5; }
  const span = Math.max(...ys) - Math.min(...ys);
  const padY = span > 0 ? span * 0.08 : Math.abs(ys[0]) * 0.05 || 1;
  const yt = niceTicks(Math.min(...ys) - padY, Math.max(...ys) + padY);
  const y0 = yt[0]; const y1 = yt[yt.length - 1];
  const edge = xLabels ? (x1 - x0) * 0.04 : 0; // breathing room for categories
  const sx = (x: number) => PAD.l + ((x - (x0 - edge)) / (x1 - x0 + 2 * edge)) * (W - PAD.l - PAD.r);
  const sy = (y: number) => H - PAD.b - ((y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const ticks = xTicks ?? niceTicks(x0, x1, 6).filter((t) => t >= x0 && t <= x1);
  const path = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const rotate = !!xLabels && xLabels.length > 8;
  const text: React.CSSProperties = { fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 10, fill: '#444' };

  return (
    <div style={{ maxWidth: '165mm' }}>
    <svg role="img" aria-label={ariaLabel} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} xmlns="http://www.w3.org/2000/svg">
      <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="#fff" stroke="#bbb" strokeWidth={0.75} />
      {yt.map((v) => (
        <g key={`y${v}`}>
          <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} stroke="#eee" strokeWidth={0.75} />
          <text x={PAD.l - 5} y={sy(v) + 3} textAnchor="end" style={text}>{fmt(v)}</text>
        </g>
      ))}
      {ticks.map((v, i) => (
        <g key={`x${v}`}>
          <line x1={sx(v)} x2={sx(v)} y1={H - PAD.b} y2={H - PAD.b + 3} stroke="#888" strokeWidth={0.75} />
          <text
            x={sx(v)} y={H - PAD.b + 13} textAnchor={rotate ? 'end' : 'middle'} style={{ ...text, fontSize: rotate ? 8 : 10 }}
            transform={rotate ? `rotate(-30 ${sx(v)} ${H - PAD.b + 13})` : undefined}
          >{xLabels ? xLabels[i] ?? '' : fmt(v)}</text>
        </g>
      ))}
      {xTitle && <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" style={text}>{xTitle}</text>}
      {yTitle && <text x={12} y={(PAD.t + H - PAD.b) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(PAD.t + H - PAD.b) / 2})`} style={text}>{yTitle}</text>}

      {limits.map((l) => (
        <g key={l.label}>
          <line x1={PAD.l} x2={W - PAD.r} y1={sy(l.y)} y2={sy(l.y)} stroke={l.color} strokeWidth={1.1} strokeDasharray={l.dash ?? '6 4'} />
          <text x={W - PAD.r + 4} y={sy(l.y) + 3} style={{ ...text, fill: l.color, fontSize: 9 }}>{l.label} {fmt(l.y)}</text>
        </g>
      ))}
      {lines.map((l) => (
        <g key={l.label}>
          <path d={path(l.points)} fill="none" stroke={l.color} strokeWidth={l.width ?? 1.25} strokeDasharray={l.dash} />
        </g>
      ))}
      {joinPoints && sorted.length > 1 && <path d={path(sorted)} fill="none" stroke="#1d4ed8" strokeWidth={1.25} />}
      {sorted.map((p, i) => (
        <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={3.2} fill={p.hollow ? '#fff' : p.bad ? '#b00000' : '#1d4ed8'} stroke={p.bad ? '#b00000' : '#1d4ed8'} strokeWidth={1.2}>
          {p.title && <title>{p.title}</title>}
        </circle>
      ))}
    </svg>
    {lines.length > 0 && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1mm 4mm', paddingLeft: '8%', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '2.2mm', color: '#333' }}>
        {lines.map((l) => (
          <span key={l.label} style={{ display: 'inline-flex', alignItems: 'center', gap: '1mm' }}>
            <svg width="22" height="6" aria-hidden><line x1="0" x2="22" y1="3" y2="3" stroke={l.color} strokeWidth={l.width ?? 1.25} strokeDasharray={l.dash} /></svg>{l.label}
          </span>
        ))}
      </div>
    )}
    </div>
  );
}
