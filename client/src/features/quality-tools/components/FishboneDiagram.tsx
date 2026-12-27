// A fishbone (Ishikawa) diagram drawn as SVG: the spine runs to the head on
// the right, the branches alternate above and below it, and each cause sits on
// a rib of its branch. The height grows with the longest branch, so nothing is
// squeezed; at 1280 px every label is readable without zooming.
//
// A cause's mark is shown by shape and weight as well as colour (filled circle
// and bold = root cause, ring = contributing, cross and struck through = ruled
// out), so the diagram also reads in a black-and-white print. The same data is
// given as a list next to the diagram for screen readers and for editing.
import { useRef } from 'react';
import { Button } from 'antd';
import { Printer } from 'lucide-react';
import { BAD, NEUTRAL, WARN } from '@/components/dashboard/kit';
import type { Cause, CauseMark } from '../api';

const W = 1000;
const HEAD = 170;
const LEFT = 24;
const ROW = 26;
const INK = '#111827';
const LINE = '#6b7280';
const MARK_COLOR: Record<CauseMark, string> = { ROOT: BAD, CONTRIBUTING: WARN, RULED_OUT: NEUTRAL };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s);
/** Break the head text into at most four short lines. */
const wrap = (s: string, perLine: number, lines: number) => {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(/\s+/)) {
    if ((line ? `${line} ${word}` : word).length > perLine && line) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.length > lines ? [...out.slice(0, lines - 1), clip(out.slice(lines - 1).join(' '), perLine)] : out;
};

function Mark({ mark, x, y }: { mark: CauseMark; x: number; y: number }) {
  const c = MARK_COLOR[mark];
  if (mark === 'ROOT') return <circle cx={x} cy={y} r={5} fill={c} />;
  if (mark === 'CONTRIBUTING') return <circle cx={x} cy={y} r={4} fill="#fff" stroke={c} strokeWidth={2} />;
  return <path d={`M${x - 4} ${y - 4}L${x + 4} ${y + 4}M${x + 4} ${y - 4}L${x - 4} ${y + 4}`} stroke={c} strokeWidth={2} strokeLinecap="round" />;
}

export default function FishboneDiagram({ categories, causes, head, title }: { categories: string[]; causes: Cause[]; /** The effect at the head: the root cause statement, or the record's title. */ head: string; title: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const byCat = (cat: string) => causes.filter((c) => c.category === cat);
  const cols = Math.max(1, Math.ceil(categories.length / 2));
  const colW = (W - HEAD - LEFT) / cols;
  const most = Math.max(3, ...categories.map((c) => byCat(c).length));
  const reach = 44 + most * ROW;                 // from the spine to the outer end of a branch
  const H = 2 * (reach + 34);
  const mid = H / 2;
  const lean = Math.min(90, colW * 0.34);        // how far a branch leans back from where it meets the spine
  const textChars = Math.max(12, Math.floor((colW - lean - 26) / 6.4));

  const print = () => {
    const svg = ref.current;
    const win = svg && window.open('', '_blank', 'width=1100,height=800');
    if (!svg || !win) return;
    win.document.title = title;
    const heading = win.document.createElement('h1');
    heading.textContent = title;
    heading.style.cssText = 'font:600 16px system-ui,sans-serif;margin:0 0 12px';
    const copy = win.document.importNode(svg, true);
    copy.setAttribute('style', 'width:100%;height:auto');
    win.document.body.style.margin = '24px';
    win.document.body.append(heading, copy);
    win.focus();
    win.print();
  };

  return (
    <figure className="m-0">
      <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Fishbone diagram: ${causes.length} ${causes.length === 1 ? 'cause' : 'causes'} on ${categories.length} branches. The same causes are listed below the diagram.`} className="block h-auto w-full min-w-[900px]" style={{ fontFamily: 'system-ui, sans-serif' }}>
          <rect x={0} y={0} width={W} height={H} fill="#fff" />
          {/* Spine and head */}
          <line x1={LEFT} y1={mid} x2={W - HEAD} y2={mid} stroke={INK} strokeWidth={3} />
          <path d={`M${W - HEAD} ${mid - 46}L${W - 8} ${mid - 46}L${W - 8} ${mid + 46}L${W - HEAD} ${mid + 46}Z`} fill="#f9fafb" stroke={INK} strokeWidth={1.5} />
          <text x={W - HEAD + 10} y={mid - 30} fontSize={10} fontWeight={600} fill={LINE}>EFFECT</text>
          {wrap(head || 'Not stated yet', 24, 4).map((l, i) => <text key={i} x={W - HEAD + 10} y={mid - 13 + i * 15} fontSize={12} fontWeight={600} fill={INK}>{l}</text>)}

          {categories.map((cat, i) => {
            const up = i % 2 === 0;
            const col = Math.floor(i / 2);
            const sx = LEFT + colW * (col + 1) - 14;   // where the branch meets the spine
            const dir = up ? -1 : 1;
            const ox = sx - lean;
            const oy = mid + dir * reach;
            const list = byCat(cat);
            return (
              <g key={cat}>
                <line x1={sx} y1={mid} x2={ox} y2={oy} stroke={INK} strokeWidth={2} />
                <rect x={ox - 62} y={up ? oy - 24 : oy + 2} width={124} height={22} rx={4} fill="#eef2ff" stroke="#c7d2fe" />
                <text x={ox} y={up ? oy - 9 : oy + 17} fontSize={12} fontWeight={700} fill={INK} textAnchor="middle">{clip(cat, 18)}</text>
                {list.length === 0 && <text x={ox - 10} y={mid + dir * (reach / 2)} fontSize={11} fill={NEUTRAL} textAnchor="end" fontStyle="italic">No cause yet</text>}
                {list.map((c, n) => {
                  // Ribs are spread along the branch, the first one nearest the spine.
                  const along = 30 + n * ROW;
                  const y = mid + dir * along;
                  const x = sx - (lean * along) / reach;
                  const x0 = sx - colW + 22;
                  return (
                    <g key={c.id}>
                      <title>{`${c.cause} (${c.mark === 'ROOT' ? 'root cause' : c.mark === 'CONTRIBUTING' ? 'contributing' : 'ruled out'})${c.evidence ? `. Evidence: ${c.evidence}` : ''}`}</title>
                      <line x1={x0} y1={y} x2={x} y2={y} stroke={LINE} strokeWidth={1} />
                      <Mark mark={c.mark} x={x0 + 6} y={y - 9} />
                      <text x={x0 + 16} y={y - 5} fontSize={11.5} fontWeight={c.mark === 'ROOT' ? 700 : 400} fill={c.mark === 'RULED_OUT' ? LINE : INK} textDecoration={c.mark === 'RULED_OUT' ? 'line-through' : undefined}>{clip(c.cause, textChars)}</text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Key */}
          <g fontSize={11} fill={INK}>
            <Mark mark="ROOT" x={LEFT + 6} y={H - 12} /><text x={LEFT + 16} y={H - 8} fontWeight={700}>Root cause</text>
            <Mark mark="CONTRIBUTING" x={LEFT + 102} y={H - 12} /><text x={LEFT + 112} y={H - 8}>Contributing</text>
            <Mark mark="RULED_OUT" x={LEFT + 202} y={H - 12} /><text x={LEFT + 212} y={H - 8} fill={LINE} textDecoration="line-through">Ruled out</text>
          </g>
        </svg>
      </div>
      <figcaption className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-gray-500">
        <span>Long causes are shortened on the diagram; the list below gives each one in full with its evidence.</span>
        <Button size="small" icon={<Printer size={12} />} onClick={print}>Print diagram</Button>
      </figcaption>
    </figure>
  );
}
