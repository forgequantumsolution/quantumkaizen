// Certificate of Analysis — the printed GMP document (A4 portrait).
//  • <CoaDocument doc/>        letterhead + control grid, identification, results, conclusion, signatures, verify footer
//  • <A4Preview/>              scaled on-screen sheet
//  • useCoaPrint()             prints only the certificate (dedicated print root), 15 mm margins, page x of y
// The document is monochrome-safe: status colour is a bonus, never the only signal.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { savePrintedReport } from '@/lib/saveReport';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import DOMPurify from 'dompurify';
import { code128Layout } from '@/lib/code128';
import type { CoaDocumentData, CoaRow, CoaSigner } from '@/lib/api/coa';

// ── formatting ───────────────────────────────────────────────────────────────
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
const valid = (iso?: string | null) => !!iso && !Number.isNaN(new Date(iso).getTime());
/** 25-Nov-2026 (unambiguous, GMP style) */
const dDate = (iso?: string | null) => { if (!valid(iso)) return '—'; const d = new Date(iso!); return `${p2(d.getDate())}-${MON[d.getMonth()]}-${d.getFullYear()}`; };
const tz = (d: Date) => { const o = -d.getTimezoneOffset(); const s = o >= 0 ? '+' : '-'; const a = Math.abs(o); return `UTC${s}${p2(Math.floor(a / 60))}:${p2(a % 60)}`; };
/** 25-Nov-2026 14:32 (UTC+05:30) */
const dTime = (iso?: string | null) => { if (!valid(iso)) return '—'; const d = new Date(iso!); return `${dDate(iso)} ${p2(d.getHours())}:${p2(d.getMinutes())} (${tz(d)})`; };
/** Template header / footer are author-supplied HTML: printed as plain text. */
const plain = (html?: string | null) => (html ? DOMPurify.sanitize(html, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim() : '');

const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const MONO = '"DejaVu Sans Mono", Consolas, Menlo, monospace';
const INK = '#111';
const RED = '#b00000';
const RULE = '0.25mm solid #222';
const HAIR = '0.15mm solid #888';
const EXACT: React.CSSProperties = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' };

export interface DocMeta { docNo: string; title: string; footerRef: string; watermark?: string }

export const coaVerifyUrl = (token?: string | null) => (token ? `${window.location.origin}/verify/coa/${token}` : '');
export const coaDocMeta = (doc: CoaDocumentData): DocMeta => ({
  docNo: doc.coa_number,
  title: 'CERTIFICATE OF ANALYSIS',
  footerRef: `${doc.coa_number} · Version ${doc.version} · ${doc.format_no}`,
  watermark: doc.status === 'DRAFT' ? 'DRAFT' : doc.status === 'REVOKED' ? 'REVOKED' : undefined,
});

// ── shared document chrome ────────────────────────────────────────────────────
/** Letterhead + document-control grid. Rendered in <thead> so it repeats on every printed page. */
function DocHeader({ doc, title, control, department = 'Quality Control Department' }: { doc: CoaDocumentData; title: string; control: [string, React.ReactNode][]; department?: string }) {
  const co = doc.company;
  return (
    <div style={{ border: RULE, marginBottom: '3mm' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', borderBottom: RULE }}>
        <div style={{ width: '38mm', borderRight: RULE, padding: '2mm', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: '1mm' }}>
          {co.logo && <img src={co.logo} alt="" style={{ maxWidth: '33mm', maxHeight: '14mm', objectFit: 'contain' }} />}
          <span style={{ fontSize: co.name.length > 40 ? '2.6mm' : '3.4mm', fontWeight: 800, color: INK, textAlign: 'center', lineHeight: 1.2, overflowWrap: 'anywhere' }}>{co.name || '—'}</span>
        </div>
        <div style={{ flex: 1, padding: '2mm 3mm', textAlign: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: '3.2mm', fontWeight: 700, letterSpacing: '0.02em' }}>{department}</div>
          {co.address && <div style={{ fontSize: '2.5mm', color: '#333', marginTop: '0.4mm' }}>{co.address}</div>}
          {co.licence_no && <div style={{ fontSize: '2.3mm', color: '#333' }}>Manufacturing licence no. {co.licence_no}</div>}
          {(co.phone || co.email) && <div style={{ fontSize: '2.3mm', color: '#333' }}>{[co.phone && `Phone ${co.phone}`, co.email].filter(Boolean).join(' · ')}</div>}
          <div style={{ fontSize: '4.6mm', fontWeight: 800, letterSpacing: '0.08em', marginTop: '1.6mm' }}>{title}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${control.length}, 1fr)` }}>
        {control.map(([k, v], i) => (
          <div key={k} style={{ padding: '1mm 1.6mm', borderLeft: i ? HAIR : undefined, minWidth: 0 }}>
            <div style={{ fontSize: '1.9mm', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#444' }}>{k}</div>
            <div style={{ fontSize: '2.6mm', fontWeight: 700, fontFamily: MONO, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ n, children }: { n?: string; children: React.ReactNode }) {
  return (
    <div className="qk-keep-next" style={{ fontSize: '2.7mm', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', background: '#ececec', border: RULE, borderBottom: 'none', padding: '0.8mm 1.6mm', marginTop: '3mm', ...EXACT }}>
      {n && <span style={{ marginRight: '1.5mm' }}>{n}</span>}{children}
    </div>
  );
}

type GridRow = [string, React.ReactNode, boolean?];
/** Bordered 2-column identification grid (label | value | label | value). */
function IdGrid({ rows }: { rows: GridRow[] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', border: RULE, borderBottom: 'none' }}>
      {rows.map(([k, v, span], i) => {
        const left = !span && rows.slice(0, i).reduce((n, r) => (r[2] ? 0 : n + 1), 0) % 2 === 0;
        return (
          <div key={k + i} style={{ display: 'grid', gridTemplateColumns: '34mm 1fr', gridColumn: span ? '1 / -1' : undefined, borderBottom: HAIR, borderRight: left ? HAIR : undefined, fontSize: '2.65mm', breakInside: 'avoid' }}>
            <div style={{ padding: '0.9mm 1.6mm', background: '#f6f6f6', borderRight: HAIR, fontWeight: 600, color: '#333', ...EXACT }}>{k}</div>
            <div style={{ padding: '0.9mm 1.6mm', fontWeight: 600, wordBreak: 'break-word' }}>{v ?? '—'}</div>
          </div>
        );
      })}
    </div>
  );
}
/** Pads an odd list so the 2-col grid closes cleanly; full-width rows stay full width. */
function pairUp(rows: GridRow[]): GridRow[] {
  const out: GridRow[] = [];
  let open = 0;
  for (const r of rows) {
    if (r[2]) { if (open % 2) out.push(['\u00a0', '', false]); open = 0; out.push(r); }
    else { out.push(r); open++; }
  }
  if (open % 2) out.push(['\u00a0', '', false]);
  return out;
}

interface SigBlockData { role: string; meaning: string; people: CoaSigner[]; pending?: string }
/** 21 CFR 11.50 signature manifestation: printed name, title, date-time (with zone), meaning, signature id. */
function SignatureBlock({ cols }: { cols: SigBlockData[] }) {
  return (
    <div className="qk-avoid" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, 1fr)`, border: RULE }}>
      {cols.map((c, i) => (
        <div key={c.role} style={{ borderLeft: i ? HAIR : undefined, display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: '2.3mm', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '1mm 1.6mm', borderBottom: HAIR, background: '#f6f6f6', ...EXACT }}>{c.role}</div>
          <div style={{ padding: '1.4mm 1.6mm', display: 'flex', flexDirection: 'column', gap: '1.6mm', minHeight: '22mm' }}>
            {c.people.length === 0 ? (
              <div style={{ fontSize: '2.5mm', color: '#666', fontStyle: 'italic', margin: 'auto 0' }}>{c.pending ?? 'Pending'}</div>
            ) : c.people.map((p, k) => (
              <div key={k} style={{ fontSize: '2.35mm', lineHeight: 1.35 }}>
                {/* The tag is printed only when a signature record exists for this person and step. */}
                {p.sig_id && <div style={{ display: 'inline-block', fontSize: '1.9mm', fontWeight: 800, letterSpacing: '0.06em', border: '0.2mm solid #333', padding: '0 1mm', marginBottom: '0.6mm' }}>ELECTRONICALLY SIGNED</div>}
                <div style={{ fontWeight: 700, fontSize: '2.6mm' }}>{p.name}</div>
                {p.title && <div style={{ color: '#333' }}>{p.title}</div>}
                <div>{p.sig_id ? 'Signed' : 'Recorded'}: <b>{dTime(p.at)}</b></div>
                <div>Meaning: <b>{c.meaning}</b>{p.note ? ` · ${p.note}` : ''}</div>
                {p.sig_id && <div style={{ fontFamily: MONO, fontSize: '2.1mm', color: '#333' }}>e-Sig ID: {p.sig_id}</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Code 128 symbol with human-readable text. Sizes are in millimetres. */
function Code128({ value, height = 12, maxWidthMm, fontMm = 2.6 }: { value: string; height?: number; maxWidthMm?: number; fontMm?: number }) {
  const L = useMemo(() => { try { return code128Layout(value, { heightMm: height, maxWidthMm, fontMm }); } catch { return null; } }, [value, height, maxWidthMm, fontMm]);
  if (!L) return null;
  const u = L.moduleMm;
  return (
    <svg role="img" aria-label={`Code 128 barcode ${value}`} xmlns="http://www.w3.org/2000/svg" width={`${L.widthMm}mm`} height={`${L.totalHeightMm}mm`}
      viewBox={`0 0 ${L.widthMm} ${L.totalHeightMm}`} shapeRendering="crispEdges" style={{ display: 'block', flexShrink: 0 }}>
      <rect width={L.widthMm} height={L.totalHeightMm} fill="#fff" />
      <g fill="#000">{L.bars.map((b) => <rect key={b.x} x={b.x * u} y={0} width={b.w * u} height={L.heightMm} />)}</g>
      <text x={L.widthMm / 2} y={L.heightMm + fontMm * 1.1} fontFamily={MONO} fontSize={fontMm} textAnchor="middle" fill="#000" shapeRendering="auto">{value}</text>
    </svg>
  );
}

function VerifyFooter({ qr, barcode, generated, signed }: { qr: string; barcode: string; generated: string; signed: boolean }) {
  return (
    <div className="qk-avoid" style={{ display: 'flex', alignItems: 'center', gap: '3mm', borderTop: RULE, marginTop: '3mm', paddingTop: '2mm' }}>
      {qr && <QRCodeSVG value={qr} level="M" style={{ width: '20mm', height: '20mm', flexShrink: 0 }} />}
      <div style={{ flex: 1, fontSize: '2.3mm', lineHeight: 1.45, minWidth: 0 }}>
        {signed
          ? <div style={{ fontWeight: 700 }}>This certificate is electronically signed and valid without a handwritten signature.</div>
          : <div style={{ fontWeight: 700 }}>{qr ? 'This certificate is issued from the electronic record.' : 'Not yet issued. This copy is not valid as a certificate.'}</div>}
        {qr
          ? <div>Electronic records and signatures comply with 21 CFR Part 11 / EU GMP Annex 11. Scan the QR code to verify this document is genuine and current.</div>
          : <div>The verification QR code is printed once the certificate is issued.</div>}
        <div style={{ color: '#444', marginTop: '0.6mm' }}>{generated}</div>
        {qr && <div style={{ fontFamily: MONO, fontSize: '1.9mm', color: '#555', marginTop: '0.4mm', wordBreak: 'break-all' }}>{qr}</div>}
      </div>
      <Code128 value={barcode} height={9} fontMm={2.2} maxWidthMm={52} />
    </div>
  );
}

const cell: React.CSSProperties = { border: HAIR, padding: '1mm 1.4mm', verticalAlign: 'top', fontSize: '2.5mm', lineHeight: 1.3 };
const th: React.CSSProperties = { ...cell, background: '#ececec', fontWeight: 800, textAlign: 'left', fontSize: '2.3mm', textTransform: 'uppercase', letterSpacing: '0.02em', ...EXACT };

/** Box the verdict inside the conclusion sentence. */
const verdict = (t: string) => t.split(/(DOES NOT COMPLY|COMPLIES)/).map((x, i) => (i % 2
  ? <b key={i} style={{ padding: '0 1.2mm', border: `0.35mm solid ${x === 'COMPLIES' ? INK : RED}`, color: x === 'COMPLIES' ? INK : RED }}>{x}</b>
  : x));

// ── Certificate of Analysis ──────────────────────────────────────────────────
export function CoaDocument({ doc, printedBy }: { doc: CoaDocumentData; printedBy?: string }) {
  const meta = coaDocMeta(doc);
  const grid = (rows: CoaRow[]) => pairUp(rows.map(([k, v, wide]) => [k, v || '—', wide] as GridRow));
  const control: [string, React.ReactNode][] = [
    ['CoA No.', doc.coa_number],
    ['Version', String(doc.version)],
    ['Issue date', doc.status === 'DRAFT' ? '—' : dDate(doc.issue_date)],
    ['Status', doc.status],
    ['Format No.', doc.format_no],
  ];
  const header = plain(doc.template?.header_html) || (doc.template?.title ?? '');
  const footer = plain(doc.template?.footer_html);
  const signed = doc.approvers.some((a) => a.sig_id);
  return (
    <div className="qk-doc" data-doc={meta.docNo} style={{ fontFamily: FONT, color: INK }}>
      {meta.watermark && <div className="qk-doc-wm" aria-hidden>{meta.watermark}</div>}
      <table className="qk-doc-frame">
        <thead><tr><td><DocHeader doc={doc} title={meta.title} control={control} /></td></tr></thead>
        <tbody><tr><td>
          {doc.status === 'REVOKED' && (
            <div style={{ border: `0.4mm solid ${RED}`, color: RED, padding: '1mm 2mm', fontSize: '2.6mm', fontWeight: 700, marginBottom: '2mm' }}>
              Revoked{doc.revoked_at ? ` on ${dDate(doc.revoked_at)}` : ''}{doc.revoked_by ? ` by ${doc.revoked_by}` : ''}. Kept for the record only, do not use.
            </div>
          )}
          {header && header.toLowerCase() !== 'certificate of analysis' && <div style={{ fontSize: '3mm', fontWeight: 700, textAlign: 'center', whiteSpace: 'pre-wrap', marginBottom: '2mm' }}>{header}</div>}

          <SectionTitle n="1.">{doc.incoming ? 'Material and batch' : 'Product and batch'}</SectionTitle>
          <IdGrid rows={grid(doc.item)} />
          <SectionTitle n="2.">Sample and analysis</SectionTitle>
          <IdGrid rows={grid(doc.sample)} />

          <SectionTitle n="3.">Test results</SectionTitle>
          <table className="qk-results" style={{ width: '100%', borderCollapse: 'collapse', border: RULE }}>
            <colgroup><col style={{ width: '8mm' }} /><col style={{ width: '40mm' }} /><col style={{ width: '30mm' }} /><col /><col style={{ width: '30mm' }} /><col style={{ width: '22mm' }} /></colgroup>
            <thead>
              <tr><th style={{ ...th, textAlign: 'center' }}>No.</th><th style={th}>Test</th><th style={th}>Method</th><th style={th}>Limit</th><th style={th}>Result</th><th style={th}>Conclusion</th></tr>
            </thead>
            <tbody>
              {doc.results.map((r, i) => (
                <tr key={i} style={{ breakInside: 'avoid' }}>
                  <td style={{ ...cell, textAlign: 'center' }}>{i + 1}</td>
                  <td style={{ ...cell, fontWeight: 600 }}>{r.test}</td>
                  <td style={cell}>{r.method || '—'}{r.reference && <div style={{ color: '#444', fontSize: '2.2mm' }}>{r.reference}</div>}</td>
                  <td style={cell}>{r.limit}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{r.result || '—'}</td>
                  <td style={{ ...cell, fontWeight: 700, color: r.conforms === false ? RED : INK }}>{r.conforms === null ? 'Pending' : r.conforms ? 'Complies' : 'Does not comply'}</td>
                </tr>
              ))}
              {doc.results.length === 0 && <tr><td colSpan={6} style={{ ...cell, textAlign: 'center', color: '#666' }}>No results on this certificate.</td></tr>}
            </tbody>
          </table>
          {doc.abbreviations && <div style={{ fontSize: '2.1mm', color: '#444', marginTop: '0.8mm' }}>{doc.abbreviations}.</div>}

          <SectionTitle n="4.">Conclusion</SectionTitle>
          <div className="qk-avoid" style={{ border: RULE, padding: '2mm 2.5mm', fontSize: '2.7mm', lineHeight: 1.5 }}>
            <div>{verdict(doc.conclusion)}</div>
            <div><b>Remarks: </b>{doc.remarks}</div>
            <div style={{ color: '#333' }}>{doc.statement}</div>
          </div>

          <SectionTitle n="5.">Authorisation</SectionTitle>
          <SignatureBlock cols={[
            { role: 'Analysed by', meaning: 'Results submitted', people: doc.analysts, pending: 'No analyst recorded' },
            { role: 'Checked / Reviewed by', meaning: 'Reviewed', people: doc.reviewers, pending: 'Review pending' },
            { role: 'Approved by (QA)', meaning: 'Approved — CoA issued', people: doc.approvers, pending: doc.status === 'DRAFT' ? 'Pending QA approval — DRAFT' : 'Not approved' },
          ]} />
          <div style={{ fontSize: '2.2mm', color: '#333', marginTop: '1mm' }}>
            Prepared{doc.prepared_by ? ` by ${doc.prepared_by}` : ''} on {dTime(doc.prepared_at)}.
          </div>
          {footer && <div style={{ fontSize: '2.1mm', color: '#444', marginTop: '1mm' }}>{footer}</div>}

          <VerifyFooter qr={coaVerifyUrl(doc.verify_token)} barcode={doc.coa_number} signed={signed}
            generated={`Document generated on ${dTime(new Date().toISOString())}${printedBy ? ` by ${printedBy}` : ''} · ${meta.footerRef}`} />
        </td></tr></tbody>
      </table>
    </div>
  );
}

// ── print + preview ──────────────────────────────────────────────────────────
const DOC_ROOT_ID = 'lims-doc-print-root';
const esc = (x: string) => x.replace(/["\\]/g, ' ');
/** Styles shared by screen preview and print. */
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
.qk-doc-wm { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%) rotate(-35deg); font: 900 22mm Arial, Helvetica, sans-serif; letter-spacing: 0.08em;
  color: rgba(176, 0, 0, 0.13); white-space: nowrap; pointer-events: none; z-index: 5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

function DocPrintRoot({ meta, children }: { meta: DocMeta; children: React.ReactNode }) {
  const el = useMemo(() => { const x = document.createElement('div'); x.id = DOC_ROOT_ID; return x; }, []);
  useEffect(() => { document.body.appendChild(el); return () => { el.remove(); }; }, [el]);
  const css = `${DOC_CSS}
@media screen { #${DOC_ROOT_ID} { position: fixed; left: -10000px; top: 0; width: 180mm; } }
@media print {
  @page {
    size: A4 portrait; margin: 15mm 15mm 16mm 15mm;
    @bottom-left { content: "${esc(meta.footerRef)}"; font: 7pt Arial, Helvetica, sans-serif; color: #444; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt Arial, Helvetica, sans-serif; color: #111; }
    @top-right { content: "${esc(meta.docNo)}"; font: 7pt Arial, Helvetica, sans-serif; color: #666; }
  }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > *:not(#${DOC_ROOT_ID}) { display: none !important; }
  #${DOC_ROOT_ID} { display: block !important; position: static; width: auto; }
  #${DOC_ROOT_ID} .qk-doc-wm { position: fixed; top: 50%; }
  #${DOC_ROOT_ID} * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;
  return createPortal(<><style>{css}</style>{children}</>, el);
}

/** Print the certificate (only the certificate). Returns a trigger plus the node to render. */
export function useCoaPrint() {
  const [job, setJob] = useState<{ doc: CoaDocumentData; printedBy?: string } | null>(null);
  useEffect(() => {
    if (!job) return;
    const prevTitle = document.title;
    const done = () => { document.title = prevTitle; setJob(null); };
    const t = window.setTimeout(() => {
      document.title = job.doc.coa_number; // becomes the default PDF file name
      window.addEventListener('afterprint', done, { once: true });
      savePrintedReport({ type: 'Coa', id: job.doc.id, name: `${job.doc.coa_number} certificate` }, document.getElementById(DOC_ROOT_ID));
      window.print();
      window.setTimeout(done, 800);
    }, 120);
    return () => { window.clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [job]);
  const print = (doc: CoaDocumentData, printedBy?: string) => setJob({ doc, printedBy });
  const portal = job ? <DocPrintRoot meta={coaDocMeta(job.doc)}><CoaDocument doc={job.doc} printedBy={job.printedBy} /></DocPrintRoot> : null;
  return { print, portal, printing: !!job };
}

const MM = 96 / 25.4; // css px per mm
/** A4 sheet scaled to the available width (never wider than 100 %). Shows the print margins and an estimated page count. */
export function A4Preview({ children, footerRef }: { children: React.ReactNode; footerRef?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pages, setPages] = useState(1);
  useLayoutEffect(() => {
    const w = wrap.current; if (!w) return;
    const fit = () => { const z = Math.min(1, Math.floor(((w.clientWidth - 24) / (210 * MM)) * 100) / 100); setZoom((o) => (Math.abs(o - z) < 0.011 ? o : z)); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(w);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const b = body.current; if (!b) return;
    const measure = () => setPages(Math.max(1, Math.ceil(b.scrollHeight / ((297 - 31) * MM))));
    measure();
    const ro = new ResizeObserver(measure); ro.observe(b);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={wrap} className="qk-a4-wrap" style={{ background: '#e9e6df', padding: 12, borderRadius: 8, overflow: 'hidden' }}>
      <style>{DOC_CSS}</style>
      <div style={{ zoom, width: '210mm', minHeight: '297mm', margin: '0 auto', background: '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.18)', padding: '15mm 15mm 16mm', position: 'relative' }}>
        <div ref={body}>{children}</div>
        <div style={{ position: 'absolute', left: '15mm', right: '15mm', bottom: '6mm', display: 'flex', justifyContent: 'space-between', font: '7pt Arial, Helvetica, sans-serif', color: '#555' }}>
          <span>{footerRef}</span><span>Page 1 of {pages}{pages > 1 ? ' (est.)' : ''}</span>
        </div>
      </div>
    </div>
  );
}
