// Printable LIMS documents other than the CoA: stability report, product quality
// review, analytical work record, instrument logbook and labels.
//  • usePrintDoc()   prints one node only (dedicated print root), A4 or a label size
//  • DocShell        letterhead + control grid, repeated on every printed page
//  • DocSection / DocGrid / docCell / docTh   the same monochrome-safe blocks as the CoA
// The on-screen sheet is <A4Preview/> from CoaDocument.tsx (same class names, same CSS).
import React, { useEffect, useMemo, useState } from 'react';
import { savePrintedReport } from '@/lib/saveReport';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useHasPermission } from '@/stores/authStore';
import { code128Layout } from '@/lib/code128';

// ── formatting ───────────────────────────────────────────────────────────────
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
const valid = (iso?: string | Date | null) => !!iso && !Number.isNaN(new Date(iso).getTime());
/** 25-Nov-2026 (unambiguous, GMP style) */
export const dDate = (iso?: string | Date | null) => { if (!valid(iso)) return '—'; const d = new Date(iso!); return `${p2(d.getDate())}-${MON[d.getMonth()]}-${d.getFullYear()}`; };
const tz = (d: Date) => { const o = -d.getTimezoneOffset(); const s = o >= 0 ? '+' : '-'; const a = Math.abs(o); return `UTC${s}${p2(Math.floor(a / 60))}:${p2(a % 60)}`; };
/** 25-Nov-2026 14:32 (UTC+05:30) */
export const dTime = (iso?: string | Date | null) => { if (!valid(iso)) return '—'; const d = new Date(iso!); return `${dDate(iso)} ${p2(d.getHours())}:${p2(d.getMinutes())} (${tz(d)})`; };

export const DOC_FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
export const DOC_MONO = '"DejaVu Sans Mono", Consolas, Menlo, monospace';
export const DOC_INK = '#111';
export const DOC_RED = '#b00000';
const RULE = '0.25mm solid #222';
const HAIR = '0.15mm solid #888';
const EXACT: React.CSSProperties = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' };

export const docCell: React.CSSProperties = { border: HAIR, padding: '1mm 1.4mm', verticalAlign: 'top', fontSize: '2.5mm', lineHeight: 1.3 };
export const docTh: React.CSSProperties = { ...docCell, background: '#ececec', fontWeight: 800, textAlign: 'left', fontSize: '2.3mm', textTransform: 'uppercase', letterSpacing: '0.02em', ...EXACT };
export const docTable: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', border: RULE };
export const docNote: React.CSSProperties = { fontSize: '2.3mm', color: '#333', lineHeight: 1.45, marginTop: '1mm' };
export const docBox: React.CSSProperties = { border: RULE, padding: '1.6mm 2mm', fontSize: '2.6mm', lineHeight: 1.45 };

// ── letterhead ───────────────────────────────────────────────────────────────
export interface Letterhead { name: string; address?: string | null; licence_no?: string | null }

/** Organisation details for the letterhead. Read only by people who may read the organisation record. */
export function useLetterhead(): Letterhead | null {
  const canRead = useHasPermission('org.read');
  const { data } = useQuery<{ name: string; address: string | null; licenceNo: string | null }>({
    queryKey: ['organization'],
    queryFn: () => api.get('/organization').then((r) => r.data),
    enabled: canRead,
    staleTime: 10 * 60_000,
  });
  return data ? { name: data.name, address: data.address, licence_no: data.licenceNo } : null;
}

/** Document frame: the header sits in <thead> so it repeats on every printed page. */
export function DocShell({ org, title, department = 'Quality Control Department', control, children }: {
  org?: Letterhead | null; title: string; department?: string; control: [string, React.ReactNode][]; children: React.ReactNode;
}) {
  return (
    <div className="qk-doc" style={{ fontFamily: DOC_FONT, color: DOC_INK }}>
      <table className="qk-doc-frame">
        <thead><tr><td>
          <div style={{ border: RULE, marginBottom: '3mm' }}>
            <div style={{ display: 'flex', alignItems: 'stretch', borderBottom: RULE }}>
              <div style={{ width: '38mm', borderRight: RULE, padding: '2mm', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: (org?.name.length ?? 0) > 40 ? '2.6mm' : '3.4mm', fontWeight: 800, textAlign: 'center', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{org?.name || '—'}</span>
              </div>
              <div style={{ flex: 1, padding: '2mm 3mm', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <div style={{ fontSize: '3.2mm', fontWeight: 700, letterSpacing: '0.02em' }}>{department}</div>
                {org?.address && <div style={{ fontSize: '2.5mm', color: '#333', marginTop: '0.4mm' }}>{org.address}</div>}
                {org?.licence_no && <div style={{ fontSize: '2.3mm', color: '#333' }}>Manufacturing licence no. {org.licence_no}</div>}
                <div style={{ fontSize: '4.4mm', fontWeight: 800, letterSpacing: '0.08em', marginTop: '1.6mm' }}>{title}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${control.length}, 1fr)` }}>
              {control.map(([k, v], i) => (
                <div key={k} style={{ padding: '1mm 1.6mm', borderLeft: i ? HAIR : undefined, minWidth: 0 }}>
                  <div style={{ fontSize: '1.9mm', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#444' }}>{k}</div>
                  <div style={{ fontSize: '2.6mm', fontWeight: 700, fontFamily: DOC_MONO, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v ?? '—'}</div>
                </div>
              ))}
            </div>
          </div>
        </td></tr></thead>
        <tbody><tr><td>{children}</td></tr></tbody>
      </table>
    </div>
  );
}

export function DocSection({ n, children }: { n?: string; children: React.ReactNode }) {
  return (
    <div className="qk-keep-next" style={{ fontSize: '2.7mm', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', background: '#ececec', border: RULE, borderBottom: 'none', padding: '0.8mm 1.6mm', marginTop: '3mm', ...EXACT }}>
      {n && <span style={{ marginRight: '1.5mm' }}>{n}</span>}{children}
    </div>
  );
}

export type DocGridRow = [string, React.ReactNode, boolean?];
/** Bordered 2-column grid (label | value | label | value); a row flagged true spans the full width. */
export function DocGrid({ rows }: { rows: DocGridRow[] }) {
  // pad so the grid closes cleanly
  const out: DocGridRow[] = [];
  let open = 0;
  for (const r of rows) {
    if (r[2]) { if (open % 2) out.push(['\u00a0', '', false]); open = 0; out.push(r); } else { out.push(r); open++; }
  }
  if (open % 2) out.push(['\u00a0', '', false]);
  let col = 0;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', border: RULE, borderBottom: 'none' }}>
      {out.map(([k, v, span], i) => {
        if (span) col = 0;
        const left = !span && col++ % 2 === 0;
        return (
          <div key={k + i} style={{ display: 'grid', gridTemplateColumns: '34mm 1fr', gridColumn: span ? '1 / -1' : undefined, borderBottom: HAIR, borderRight: left ? HAIR : undefined, fontSize: '2.65mm', breakInside: 'avoid' }}>
            <div style={{ padding: '0.9mm 1.6mm', background: '#f6f6f6', borderRight: HAIR, fontWeight: 600, color: '#333', ...EXACT }}>{k}</div>
            <div style={{ padding: '0.9mm 1.6mm', fontWeight: 600, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{v === null || v === undefined || v === '' ? '—' : v}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Code 128 symbol with human-readable text. Sizes are in millimetres. */
export function Code128Svg({ value, height = 12, maxWidthMm, fontMm = 2.6 }: { value: string; height?: number; maxWidthMm?: number; fontMm?: number }) {
  const L = useMemo(() => { try { return code128Layout(value, { heightMm: height, maxWidthMm, fontMm }); } catch { return null; } }, [value, height, maxWidthMm, fontMm]);
  if (!L) return null;
  const u = L.moduleMm;
  return (
    <svg role="img" aria-label={`Code 128 barcode ${value}`} xmlns="http://www.w3.org/2000/svg" width={`${L.widthMm}mm`} height={`${L.totalHeightMm}mm`}
      viewBox={`0 0 ${L.widthMm} ${L.totalHeightMm}`} shapeRendering="crispEdges" style={{ display: 'block', flexShrink: 0 }}>
      <rect width={L.widthMm} height={L.totalHeightMm} fill="#fff" />
      <g fill="#000">{L.bars.map((b) => <rect key={b.x} x={b.x * u} y={0} width={b.w * u} height={L.heightMm} />)}</g>
      <text x={L.widthMm / 2} y={L.heightMm + fontMm * 1.1} fontFamily={DOC_MONO} fontSize={fontMm} textAnchor="middle" fill="#000" shapeRendering="auto">{value}</text>
    </svg>
  );
}

// ── print ────────────────────────────────────────────────────────────────────
const ROOT_ID = 'lims-print-root';
const esc = (x: string) => x.replace(/["\\]/g, ' ');
const DOC_CSS = `
.qk-doc { position: relative; background: #fff; }
.qk-doc *, .qk-doc *::before, .qk-doc *::after { box-sizing: border-box; }
.qk-doc-frame { width: 100%; border-collapse: collapse; position: relative; z-index: 1; }
.qk-doc-frame > thead > tr > td, .qk-doc-frame > tbody > tr > td { padding: 0; border: 0; vertical-align: top; }
.qk-doc table { page-break-inside: auto; }
.qk-doc thead { display: table-header-group; }
.qk-doc tr { break-inside: avoid; page-break-inside: avoid; }
.qk-doc .qk-doc-frame > tbody > tr, .qk-doc .qk-doc-frame > thead > tr { break-inside: auto; page-break-inside: auto; }
.qk-doc .qk-avoid { break-inside: avoid; page-break-inside: avoid; }
.qk-doc .qk-keep-next { break-after: avoid; page-break-after: avoid; }
`;

export interface PrintMeta {
  /** Becomes the default PDF file name and the top-right page mark. */
  docNo: string;
  footerRef?: string;
  /** Label size in mm. Left out, the page is A4 portrait with 15 mm margins and page numbers. */
  label?: { widthMm: number; heightMm: number };
  /** The record the document is about: a copy is kept in DMS. */
  record?: { type: string; id: string };
}

function PrintRoot({ meta, children }: { meta: PrintMeta; children: React.ReactNode }) {
  const el = useMemo(() => { const x = document.createElement('div'); x.id = ROOT_ID; return x; }, []);
  useEffect(() => { document.body.appendChild(el); return () => { el.remove(); }; }, [el]);
  const page = meta.label
    ? `@page { size: ${meta.label.widthMm}mm ${meta.label.heightMm}mm; margin: 0; }`
    : `@page {
    size: A4 portrait; margin: 15mm 15mm 16mm 15mm;
    @bottom-left { content: "${esc(meta.footerRef ?? meta.docNo)}"; font: 7pt Arial, Helvetica, sans-serif; color: #444; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt Arial, Helvetica, sans-serif; color: #111; }
    @top-right { content: "${esc(meta.docNo)}"; font: 7pt Arial, Helvetica, sans-serif; color: #666; }
  }`;
  const css = `${DOC_CSS}
@media screen { #${ROOT_ID} { position: fixed; left: -10000px; top: 0; width: ${meta.label ? `${meta.label.widthMm}mm` : '180mm'}; } }
@media print {
  ${page}
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; position: static; width: auto; }
  #${ROOT_ID} * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;
  return createPortal(<><style>{css}</style>{children}</>, el);
}

/** Print one node and nothing else. Render `portal` somewhere in the page; call `print(node, meta)`. */
export function usePrintDoc() {
  const [job, setJob] = useState<{ node: React.ReactNode; meta: PrintMeta } | null>(null);
  useEffect(() => {
    if (!job) return;
    const prevTitle = document.title;
    const done = () => { document.title = prevTitle; setJob(null); };
    const t = window.setTimeout(() => {
      document.title = job.meta.docNo;
      window.addEventListener('afterprint', done, { once: true });
      if (job.meta.record) savePrintedReport({ ...job.meta.record, name: job.meta.docNo }, document.getElementById(ROOT_ID));
      window.print();
      window.setTimeout(done, 800);
    }, 200);
    return () => { window.clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [job]);
  const print = (node: React.ReactNode, meta: PrintMeta) => setJob({ node, meta });
  const portal = job ? <PrintRoot meta={job.meta}>{job.node}</PrintRoot> : null;
  return { print, portal, printing: !!job };
}
