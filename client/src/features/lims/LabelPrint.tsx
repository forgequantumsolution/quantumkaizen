// Small printable labels (70 × 40 mm) for samples and retained samples: a few
// identifying lines, a Code 128 barcode and, for samples, the QR code.
// The print page is set to the label size, so one label fills one page of a label printer.
import { Button, Modal } from 'antd';
import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Code128Svg, dDate, usePrintDoc } from './PrintDoc';
import type { SampleDetail } from '@/lib/api/samples';
import type { RetainedSample } from '@/lib/api/retainedSamples';

export const LABEL_MM = { widthMm: 70, heightMm: 40 };
const MONO = '"DejaVu Sans Mono", Consolas, Menlo, monospace';

export interface LabelData {
  /** Small caption above the heading, for example "RETAINED SAMPLE". */
  caption?: string;
  /** First line, in bold: the product. */
  heading: string;
  /** Label / value lines. Empty values are left out. */
  rows: [string, string | null | undefined][];
  /** Encoded as Code 128 and printed below it. Printable ASCII only. */
  barcode: string;
  /** Optional QR content, printed at the right. */
  qr?: string | null;
}

export const sampleLabel = (s: SampleDetail): LabelData => ({
  caption: 'QC SAMPLE',
  heading: s.product_name,
  rows: [
    ['Batch', s.batch_no],
    ['A.R. No.', s.ar_number],
    ['Sample', s.sample_number],
    ['Type', s.sample_type],
    ['Received', s.received_at ? dDate(s.received_at) : null],
    ['Store', s.current_location_name],
  ],
  barcode: s.sample_number,
  qr: s.barcode,
});

export const retainedLabel = (r: RetainedSample): LabelData => ({
  caption: 'RETAINED SAMPLE',
  heading: r.product_name,
  rows: [
    ['Code', r.code],
    ['Batch', r.batch_no],
    ['Qty', `${Math.round(r.qty * 1000) / 1000} ${r.unit}`],
    ['Location', [r.storage_location_name, r.position].filter(Boolean).join(' · ') || null],
    ['Retain until', dDate(r.retain_until)],
  ],
  barcode: r.code,
});

/** One label at its real size. All dimensions are in millimetres. */
export function LabelSheet({ label }: { label: LabelData }) {
  const rows = label.rows.filter(([, v]) => v != null && v !== '');
  return (
    <div style={{
      width: `${LABEL_MM.widthMm}mm`, height: `${LABEL_MM.heightMm}mm`, boxSizing: 'border-box', padding: '1.6mm 2mm 1.2mm', background: '#fff', color: '#000',
      fontFamily: 'Arial, Helvetica, sans-serif', display: 'flex', flexDirection: 'column', overflow: 'hidden', breakInside: 'avoid', pageBreakInside: 'avoid',
    }}>
      <div style={{ display: 'flex', gap: '1.5mm', flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {label.caption && <div style={{ fontSize: '1.7mm', fontWeight: 800, letterSpacing: '0.08em' }}>{label.caption}</div>}
          <div style={{ fontSize: '2.7mm', fontWeight: 800, lineHeight: 1.1, maxHeight: '6mm', overflow: 'hidden', overflowWrap: 'anywhere' }}>{label.heading}</div>
          <div style={{ marginTop: '0.6mm', display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '1.2mm', rowGap: 0, fontSize: '2.05mm', lineHeight: 1.22 }}>
            {rows.map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <span style={{ color: '#222' }}>{k}</span>
                <span style={{ fontWeight: 700, fontFamily: MONO, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</span>
              </div>
            ))}
          </div>
        </div>
        {label.qr && <QRCodeSVG value={label.qr} level="M" style={{ width: '13mm', height: '13mm', flexShrink: 0 }} />}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.6mm' }}>
        <Code128Svg value={label.barcode} height={7} fontMm={2} maxWidthMm={LABEL_MM.widthMm - 4} />
      </div>
    </div>
  );
}

/** Preview of the label with a Print button. `label` null keeps the dialog closed. */
export default function LabelPrintDialog({ label, onClose }: { label: LabelData | null; onClose: () => void }) {
  const { print, portal, printing } = usePrintDoc();
  return (
    <Modal
      title="Print label" open={!!label} onCancel={onClose} centered destroyOnClose width={420}
      footer={[
        <Button key="close" onClick={onClose}>Close</Button>,
        <Button key="print" type="primary" icon={<Printer size={14} />} loading={printing} onClick={() => label && print(<LabelSheet label={label} />, { docNo: `Label ${label.barcode}`, label: LABEL_MM })}>Print</Button>,
      ]}
    >
      {label && (
        <div>
          <div className="flex justify-center rounded-md bg-gray-100 p-4">
            <div style={{ boxShadow: '0 1px 6px rgba(0,0,0,0.25)' }}><LabelSheet label={label} /></div>
          </div>
          <p className="text-[11px] text-gray-500 mt-2">
            Shown at real size: {LABEL_MM.widthMm} × {LABEL_MM.heightMm} mm. In the print dialog choose the label printer, set margins to none and scale to 100 %.
          </p>
        </div>
      )}
      {portal}
    </Modal>
  );
}
