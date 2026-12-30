import { useState, type CSSProperties } from 'react';
import { Button, DatePicker, Select, Spin } from 'antd';
import { FileBarChart, Play, Printer } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import { A4Preview } from './CoaDocument';
import MiniChart from './MiniChart';
import { DOC_RED, DocGrid, DocSection, DocShell, dDate, dTime, docBox, docCell, docNote, docTable, docTh, useLetterhead, usePrintDoc, type Letterhead } from './PrintDoc';
import { F, extractErr } from './resources/shared';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { useProducts } from '@/lib/api/product';
import { usePqr, type PqrAttribute, type PqrParams, type PqrReport } from '@/lib/api/limsReports';

const { RangePicker } = DatePicker;
const EXACT: CSSProperties = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' };
const num: CSSProperties = { ...docCell, textAlign: 'right', fontFamily: '"DejaVu Sans Mono", Consolas, Menlo, monospace' };
const BATCH_STATUS: Record<string, string> = { QUARANTINE: 'Quarantine', UNDER_TEST: 'Under test', QC_APPROVED: 'QC approved', RELEASED: 'Released', REJECTED: 'Rejected' };

export default function ReportsPage() {
  const canReadProducts = useHasPermission('product.read');
  const userName = useAuthStore((s) => s.user?.name);
  const [productId, setProductId] = useState<string | undefined>();
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null]>([dayjs().subtract(12, 'month').startOf('day'), dayjs().endOf('day')]);
  const [params, setParams] = useState<PqrParams | null>(null);
  const { data: report, isFetching, error } = usePqr(params);
  const org = useLetterhead();
  const { print, portal, printing } = usePrintDoc();

  const [from, to] = range;
  const ready = !!productId && !!from && !!to && to.isAfter(from);
  const run = () => { if (ready && productId && from && to) setParams({ product_id: productId, from: from.startOf('day').toISOString(), to: to.endOf('day').toISOString() }); };
  const footerRef = report ? `${report.product.code} · Product quality review ${dDate(report.period.from)} to ${dDate(report.period.to)}` : '';

  return (
    <PageContainer>
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FileBarChart size={22} className="text-gray-500" />Reports</h1>
        <p className="text-xs text-gray-500 mt-0.5">Reports built from the records already in the system. The analytical record of a sample is opened from the sample page.</p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <h3 className="text-sm font-semibold text-gray-900 mb-3">Product quality review</h3>
        <div className="flex items-end gap-3 flex-wrap">
          <div style={{ width: 360 }}>
            <F label="Product *" hint={canReadProducts ? undefined : 'You need permission to read products to choose one.'}>
              {canReadProducts ? <ProductSelect value={productId} onChange={setProductId} /> : <Select disabled className="w-full" placeholder="Not available" />}
            </F>
          </div>
          <F label="Period (manufacturing date) *">
            <RangePicker value={range} onChange={(v) => setRange(v ? [v[0], v[1]] : [null, null])} allowClear={false} format="DD MMM YYYY" />
          </F>
          <Button type="primary" icon={<Play size={14} />} disabled={!ready} loading={isFetching} onClick={run}>Run review</Button>
          {report && (
            <Button icon={<Printer size={14} />} loading={printing} onClick={() => print(<PqrDocument report={report} org={org} printedBy={userName} />, { docNo: `${report.product.code} product quality review`, footerRef, record: { type: 'Product', id: report.product.id } })}>
              Print / Save as PDF
            </Button>
          )}
        </div>
      </div>

      {isFetching && !report && <div className="flex items-center justify-center py-16"><Spin /></div>}
      {error != null && !isFetching && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The review could not be produced.')}</div>}
      {!params && <div className="bg-white rounded-xl border border-gray-200 py-14 text-center text-sm text-gray-400">Choose a product and a period, then run the review.</div>}
      {report && !error && (
        <A4Preview footerRef={footerRef}>
          <PqrDocument report={report} org={org} printedBy={userName} />
        </A4Preview>
      )}
      {portal}
    </PageContainer>
  );
}

function ProductSelect({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const { data, isLoading } = useProducts();
  return (
    <Select
      value={value} onChange={(v) => onChange(v || undefined)} loading={isLoading} showSearch optionFilterProp="label" className="w-full" placeholder="Choose a product"
      options={(data?.data ?? []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}${p.strength ? ` ${p.strength}` : ''}` }))}
    />
  );
}

const limitText = (a: PqrAttribute): string => {
  if (a.lower != null && a.upper != null) return `${a.lower} to ${a.upper}`;
  if (a.lower != null) return `NLT ${a.lower}`;
  if (a.upper != null) return `NMT ${a.upper}`;
  return '—';
};

/** Below 1.00 the process is not capable (red); below 1.33 it deserves attention (amber). The word carries the meaning in monochrome. */
function CpkCell({ a }: { a: PqrAttribute }) {
  const cpk = a.capability?.cpk;
  if (cpk == null) return <td style={{ ...num, color: '#777' }}>—</td>;
  const red = cpk < 1; const amber = !red && cpk < 1.33;
  return (
    <td style={{ ...num, fontWeight: 800, background: red ? '#fde8e8' : amber ? '#fdf3d7' : undefined, color: red ? DOC_RED : amber ? '#8a5a00' : undefined, ...EXACT }}>
      {cpk.toFixed(2)}
      {(red || amber) && <div style={{ fontSize: '1.9mm', fontFamily: 'Arial, Helvetica, sans-serif' }}>{red ? 'not capable' : 'attention'}</div>}
    </td>
  );
}

function AttributeTrend({ a }: { a: PqrAttribute }) {
  if (a.points.length < 2) return null;
  return (
    <div className="qk-avoid" style={{ marginTop: '2mm' }}>
      <div style={{ fontSize: '2.5mm', fontWeight: 700 }}>{a.test}: {a.analyte}{a.unit ? ` (${a.unit})` : ''}</div>
      <MiniChart
        ariaLabel={`${a.analyte} by batch with specification limits`}
        joinPoints
        points={a.points.map((p, i) => ({ x: i, y: p.value, bad: p.evaluation === 'OOS', title: `${p.batch_no}: ${p.value}` }))}
        xTicks={a.points.map((_, i) => i)} xLabels={a.points.map((p) => p.batch_no)}
        limits={[
          ...(a.upper != null ? [{ y: a.upper, color: DOC_RED, label: 'Upper' }] : []),
          ...(a.lower != null ? [{ y: a.lower, color: DOC_RED, label: 'Lower' }] : []),
          { y: a.mean, color: '#555', label: 'Mean', dash: '2 3' },
        ]}
        xTitle="Batch (in order of manufacturing date)" yTitle={a.unit ?? undefined}
      />
    </div>
  );
}

export function PqrDocument({ report, org, printedBy }: { report: PqrReport; org: Letterhead | null; printedBy?: string }) {
  const p = report.product; const b = report.batches; const inv = report.investigations;
  return (
    <DocShell
      org={org} title="PRODUCT QUALITY REVIEW" department="Quality Assurance Department"
      control={[['Product code', p.code], ['From', dDate(report.period.from)], ['To', dDate(report.period.to)], ['Batches', String(b.total)], ['Report date', dDate(new Date())]]}
    >
      <DocSection n="1.">Product</DocSection>
      <DocGrid rows={[
        ['Product', p.name, true],
        ['Strength', p.strength], ['Dosage form', p.dosage_form],
        ['Shelf life', p.shelf_life_months != null ? `${p.shelf_life_months} months` : null], ['Markets', p.markets],
      ]} />

      <DocSection n="2.">Batches manufactured in the period</DocSection>
      <DocGrid rows={[
        ['Total', String(b.total)], ['Released', String(b.released)],
        ['QC approved', String(b.qc_approved)], ['Rejected', <span key="r" style={{ color: b.rejected ? DOC_RED : undefined }}>{b.rejected}</span>],
        ['In progress', String(b.in_progress)],
      ]} />
      {b.rows.length > 0 && (
        <table style={{ ...docTable, borderTop: 'none' }}>
          <thead><tr><th style={docTh}>Batch</th><th style={docTh}>Mfg. date</th><th style={docTh}>Exp. date</th><th style={docTh}>Size</th><th style={docTh}>Status</th><th style={docTh}>A.R. no.</th><th style={docTh}>CoA</th><th style={docTh}>Release cert.</th><th style={docTh}>Retained</th></tr></thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.id}>
                <td style={{ ...docCell, fontWeight: 700 }}>{r.batch_no}</td>
                <td style={docCell}>{dDate(r.mfg_date)}</td>
                <td style={docCell}>{dDate(r.exp_date)}</td>
                <td style={docCell}>{r.size} {r.unit}</td>
                <td style={{ ...docCell, fontWeight: 700, color: r.status === 'REJECTED' ? DOC_RED : undefined }}>{BATCH_STATUS[r.status] ?? r.status}</td>
                <td style={docCell}>{r.samples.join(', ') || '—'}</td>
                <td style={docCell}>{r.coa.join(', ') || '—'}</td>
                <td style={docCell}>{r.release_certificates.join(', ') || '—'}</td>
                <td style={{ ...docCell, textAlign: 'center' }}>{r.retained}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {b.total === 0 && <div style={{ ...docBox, borderTop: 'none', color: '#555' }}>No batch of this product was manufactured in the period.</div>}

      <DocSection n="3.">Quality attributes: trend and capability</DocSection>
      {report.attributes.length === 0 ? <div style={docBox}>No reviewed numeric result in the period.</div> : (
        <>
          <table style={docTable}>
            <thead>
              <tr>
                <th style={docTh}>Attribute</th><th style={docTh}>Limit</th><th style={docTh}>n</th><th style={docTh}>Min</th><th style={docTh}>Max</th><th style={docTh}>Mean</th>
                <th style={docTh}>SD</th><th style={docTh}>% RSD</th><th style={docTh}>Cpk</th><th style={docTh}>OOS</th><th style={docTh}>OOT</th>
              </tr>
            </thead>
            <tbody>
              {report.attributes.map((a) => (
                <tr key={`${a.test}|${a.analyte}`}>
                  <td style={{ ...docCell, fontWeight: 600 }}>{a.analyte}{a.unit ? ` (${a.unit})` : ''}<div style={{ fontWeight: 400, color: '#444', fontSize: '2.2mm' }}>{a.test}</div></td>
                  <td style={docCell}>{limitText(a)}</td>
                  <td style={num}>{a.n}</td><td style={num}>{a.min}</td><td style={num}>{a.max}</td><td style={num}>{a.mean}</td>
                  <td style={num}>{a.sd ?? '—'}</td><td style={num}>{a.rsd_pct ?? '—'}</td>
                  <CpkCell a={a} />
                  <td style={{ ...num, fontWeight: a.oos ? 800 : undefined, color: a.oos ? DOC_RED : undefined }}>{a.oos}</td>
                  <td style={{ ...num, fontWeight: a.oot ? 800 : undefined }}>{a.oot}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.attributes.map((a) => <AttributeTrend key={`${a.test}|${a.analyte}`} a={a} />)}
        </>
      )}

      <DocSection n="4.">OOS / OOT investigations</DocSection>
      <DocGrid rows={[
        ['Total', String(inv.total)], ['Open', <span key="o" style={{ color: inv.open ? DOC_RED : undefined }}>{inv.open}</span>],
        ['OOS', String(inv.oos)], ['OOT', String(inv.oot)],
        ['Confirmed OOS', String(inv.confirmed)], ['Laboratory error', String(inv.lab_error)],
      ]} />
      {inv.rows.length > 0 && (
        <table style={{ ...docTable, borderTop: 'none' }}>
          <thead><tr><th style={docTh}>No.</th><th style={docTh}>Kind</th><th style={docTh}>Batch</th><th style={docTh}>Title</th><th style={docTh}>Classification</th><th style={docTh}>Status</th><th style={docTh}>Opened</th><th style={docTh}>Closed</th><th style={docTh}>CAPA</th></tr></thead>
          <tbody>
            {inv.rows.map((i) => (
              <tr key={i.id}>
                <td style={{ ...docCell, fontWeight: 700 }}>{i.code}</td><td style={docCell}>{i.kind}</td><td style={docCell}>{i.batch_no ?? '—'}</td><td style={docCell}>{i.title}</td>
                <td style={docCell}>{i.classification ? i.classification.replace(/_/g, ' ').toLowerCase() : '—'}</td>
                <td style={{ ...docCell, fontWeight: 700, color: i.status !== 'CLOSED' ? DOC_RED : undefined }}>{i.status.replace(/_/g, ' ').toLowerCase()}</td>
                <td style={docCell}>{dDate(i.opened_at)}</td><td style={docCell}>{dDate(i.closed_at)}</td><td style={docCell}>{i.capa ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <DocSection n="5.">Stability studies</DocSection>
      {report.stability.length === 0 ? <div style={docBox}>No stability study is recorded for this product.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>Study</th><th style={docTh}>Title</th><th style={docTh}>Batch</th><th style={docTh}>Status</th><th style={docTh}>Started</th><th style={docTh}>Pulls</th><th style={docTh}>Excursions</th></tr></thead>
          <tbody>
            {report.stability.map((s) => (
              <tr key={s.id}>
                <td style={{ ...docCell, fontWeight: 700 }}>{s.code}</td><td style={docCell}>{s.title}</td><td style={docCell}>{s.batch_no ?? '—'}</td><td style={docCell}>{s.status}</td>
                <td style={docCell}>{dDate(s.start_date)}</td><td style={num}>{s.pulls}</td>
                <td style={{ ...docCell, color: s.open_excursions ? DOC_RED : undefined, fontWeight: s.open_excursions ? 700 : undefined }}>{s.excursions}{s.open_excursions ? ` (${s.open_excursions} open)` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <DocSection n="6.">Monitoring excursions against these batches</DocSection>
      {report.monitoring_excursions.length === 0 ? <div style={docBox}>No action-level monitoring result was recorded against a batch in this review.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>No.</th><th style={docTh}>Point</th><th style={docTh}>Parameter</th><th style={docTh}>Result</th><th style={docTh}>Batch</th><th style={docTh}>Sampled</th><th style={docTh}>Excursion</th><th style={docTh}>Deviation</th></tr></thead>
          <tbody>
            {report.monitoring_excursions.map((e) => (
              <tr key={e.id}>
                <td style={{ ...docCell, fontWeight: 700 }}>{e.code}</td><td style={docCell}>{e.point}</td><td style={docCell}>{e.parameter.replace(/_/g, ' ')}</td><td style={docCell}>{e.value} {e.unit}</td>
                <td style={docCell}>{e.batch_no ?? '—'}</td><td style={docCell}>{dDate(e.sampled_at)}</td>
                <td style={{ ...docCell, fontWeight: 700, color: e.status === 'OPEN' ? DOC_RED : undefined }}>{e.status === 'OPEN' ? 'Open' : e.status === 'CLOSED' ? 'Closed' : '—'}</td><td style={docCell}>{e.deviation_ref ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <DocSection n="7.">Data integrity</DocSection>
      <div style={docBox}>Results changed after first entry (each with a recorded reason): <b>{report.data_integrity.results_changed_after_entry}</b></div>

      <DocSection n="8.">Notes</DocSection>
      <div style={docBox}>
        <ol style={{ margin: 0, paddingLeft: '4mm', listStyle: 'decimal' }}>{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ol>
      </div>
      <div style={{ ...docNote, marginTop: '3mm', borderTop: '0.25mm solid #222', paddingTop: '1.5mm' }}>
        Generated from the electronic record on {dTime(new Date())}{printedBy ? ` by ${printedBy}` : ''}. This review is a view of the data; it carries no signature of its own.
      </div>
    </DocShell>
  );
}
