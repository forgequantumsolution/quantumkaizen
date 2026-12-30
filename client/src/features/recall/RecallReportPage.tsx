// The recall report as a clean page to print or save as PDF from the browser's
// print dialog. Built from the same record as the detail page: nothing is
// calculated here. A mock recall is headed as an exercise on every copy.
import { Link, useParams } from 'react-router-dom';
import { savePrintedReport } from '@/lib/saveReport';
import { Button } from 'antd';
import { ArrowLeft, Printer } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import { useRecordSignatures } from '@/components/record/recordApi';
import { ErrorState, Loading, fmtDate, fmtDateTime, fmtQty, words } from '@/components/record/RecordParts';
import { exportToPrint } from '@/lib/export';
import { CLASS_LABEL, DEPTH_LABEL, LEVEL_LABEL, TRIGGER_LABEL, TYPE_LABEL, fmtHours, useRecall } from './api';

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);
const TH = 'border border-gray-300 bg-gray-50 px-2 py-1 text-left text-[11px] font-semibold text-gray-700';
const TD = 'border border-gray-300 px-2 py-1 align-top text-[12px] text-gray-900';
const TDR = `${TD} text-right tabular-nums`;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="break-inside-avoid"><h2 className="mb-1.5 border-b border-gray-300 pb-1 text-[13px] font-bold uppercase tracking-wide text-gray-800">{title}</h2>{children}</section>;
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[190px_1fr] gap-3 py-0.5 text-[12.5px]"><dt className="text-gray-600">{label}</dt><dd className="whitespace-pre-wrap text-gray-900">{children || '—'}</dd></div>;
}
const none = (text: string) => <p className="text-[12.5px] text-gray-600">{text}</p>;

export default function RecallReportPage() {
  const { id = '' } = useParams<{ id: string }>();
  const page = useRef<HTMLElement>(null);
  const { data: r, isLoading, isError, error, refetch } = useRecall(id);
  const sigs = useRecordSignatures(`/recalls/${id}`, !!r);

  const back = <Link to={`/recalls/${id}`} className="no-print inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900 print:hidden"><ArrowLeft size={14} /> Back to the recall</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Preparing the report" /></PageContainer>;
  if (isError || !r) return <PageContainer>{back}<ErrorState error={error} what="The recall report" onRetry={() => refetch()} /></PageContainer>;

  const closed = r.status === 'CLOSED';
  const heading = `${r.is_mock ? 'Mock recall' : 'Recall'} ${closed ? 'closure report' : 'status report'}`;
  const rec = r.reconciliation;
  const lines = r.distributions.filter((d) => !d.is_withdrawn);
  const returns = r.returns.filter((x) => !x.is_withdrawn);
  const signatures = (sigs.data?.data ?? []).filter((s) => !s.invalidated_at);

  return (
    <PageContainer maxWidth="5xl">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button type="primary" icon={<Printer size={14} />} onClick={() => { savePrintedReport({ type: 'Recall', id: r.id, name: `${r.recall_no} ${heading}` }, page.current); exportToPrint(`${r.recall_no} ${heading}`); }}>Print or save as PDF</Button>
      </div>

      <article ref={page} className="space-y-5 rounded-lg border border-gray-200 bg-white p-8 print:border-0 print:p-0">
        <header className="border-b-2 border-gray-800 pb-3">
          {r.is_mock && <p className="mb-2 border border-gray-800 px-3 py-1.5 text-center text-[13px] font-bold uppercase tracking-wide text-gray-900">Mock recall: exercise only. No product was recalled.</p>}
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-gray-900">{heading}</h1>
              <p className="text-[13px] text-gray-700">{r.recall_no} · {r.title}</p>
            </div>
            <p className="text-right text-[11.5px] text-gray-600">Status: {r.status_name}<br />Printed {fmtDateTime(new Date().toISOString())}</p>
          </div>
          {!closed && <p className="mt-2 text-[12px] font-semibold text-gray-800">This recall is not closed. The figures below are as recorded at the time of printing.</p>}
        </header>

        <Block title="1. Recall">
          <dl>
            <Row label="Product">{r.product_name}</Row>
            <Row label="Batches">{r.batch_numbers.join(', ')}</Row>
            <Row label="Class, depth and type">{[r.recall_class && CLASS_LABEL[r.recall_class], r.depth && DEPTH_LABEL[r.depth], r.recall_type && TYPE_LABEL[r.recall_type]].filter(Boolean).join(' · ')}</Row>
            <Row label="Triggered by">{[TRIGGER_LABEL[r.trigger_type] ?? words(r.trigger_type), r.trigger_reference].filter(Boolean).join(' · ')}</Row>
            <Row label="Started">{fmtDate(r.initiated_at)}</Row>
            <Row label="Site">{r.site_name}</Row>
            <Row label="Markets affected">{r.markets}</Row>
            <Row label="Recall coordinator">{r.coordinator_name}</Row>
            <Row label="Reason">{r.reason}</Row>
            <Row label="Health hazard assessment">{r.health_hazard_summary}</Row>
          </dl>
        </Block>

        <Block title="2. Decision">
          <dl>
            <Row label="Decision signed">{r.decided_at && `${fmtDateTime(r.decided_at)}${r.decided_by_name ? ` by ${r.decided_by_name}` : ''}`}</Row>
            <Row label="Rationale">{r.decision_rationale}</Row>
          </dl>
        </Block>

        <Block title="3. Traceability">
          <dl>
            <Row label="Consignees identified">{String(lines.length)}</Row>
            <Row label="Distribution list confirmed">{r.trace_completed_at && `${fmtDateTime(r.trace_completed_at)}${r.trace_completed_by_name ? ` by ${r.trace_completed_by_name}` : ''}`}</Row>
            <Row label="Time to trace">{r.trace_completed_at ? fmtHours(r.time_to_trace_hours) : 'Not confirmed'}</Row>
            <Row label="Consignees notified">{`${lines.filter((d) => d.notified_at).length} of ${lines.length}`}</Row>
            <Row label="Consignees acknowledged">{`${lines.filter((d) => d.acknowledged_at).length} of ${lines.length}`}</Row>
          </dl>
        </Block>

        <Block title="4. Reconciliation">
          {rec.batches.length === 0 ? none('No batches recorded.') : (
            <table className="w-full border-collapse">
              <thead><tr>{['Batch', 'Unit', 'Manufactured', 'In stock', 'Distributed', 'Traced', 'Returned', 'Destroyed', 'Accounted for', 'Not accounted for'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>
                {rec.batches.map((b) => (
                  <tr key={b.id}>
                    <td className={TD}>{b.batch_no}</td><td className={TD}>{b.unit}</td><td className={TDR}>{fmtQty(b.manufactured)}</td><td className={TDR}>{fmtQty(b.in_stock)}</td><td className={TDR}>{fmtQty(b.distributed)}</td>
                    <td className={TDR}>{fmtQty(b.traced)} ({pct(b.traced_pct)})</td><td className={TDR}>{fmtQty(b.returned)}</td><td className={TDR}>{fmtQty(b.destroyed)}</td><td className={TDR}>{fmtQty(b.accounted)} ({pct(b.accounted_pct)})</td><td className={TDR}>{fmtQty(b.unaccounted)}</td>
                  </tr>
                ))}
                {rec.overall && (
                  <tr className="font-semibold">
                    <td className={TD}>All batches</td><td className={TD}>{rec.overall.unit}</td><td className={TD} /><td className={TD} /><td className={TDR}>{fmtQty(rec.overall.distributed)}</td>
                    <td className={TDR}>{fmtQty(rec.overall.traced)} ({pct(rec.overall.traced_pct)})</td><td className={TDR}>{fmtQty(rec.overall.returned)}</td><td className={TDR}>{fmtQty(rec.overall.destroyed)}</td><td className={TDR}>{fmtQty(rec.overall.accounted)} ({pct(rec.overall.accounted_pct)})</td><td className={TDR}>{fmtQty(rec.overall.unaccounted)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {rec.mixed_units && <p className="mt-1 text-[11.5px] text-gray-700">The batches use different units, so no overall total is given.</p>}
          {r.unaccounted_justification && <dl className="mt-2"><Row label="Justification for stock not accounted for">{r.unaccounted_justification}</Row></dl>}
        </Block>

        <Block title="5. Distribution and returns by consignee">
          {lines.length === 0 ? none('No consignees recorded.') : (
            <table className="w-full border-collapse">
              <thead><tr>{['Consignee', 'Country', 'Batch', 'Shipped', 'Notified', 'Acknowledged', 'Returned', 'Destroyed', 'Outstanding'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>
                {lines.map((d) => (
                  <tr key={d.id}>
                    <td className={TD}>{d.consignee_name}</td><td className={TD}>{d.country ?? '—'}</td><td className={TD}>{d.batch_no}</td><td className={TDR}>{fmtQty(d.qty_shipped)}</td>
                    <td className={TD}>{fmtDate(d.notified_at)}</td><td className={TD}>{fmtDate(d.acknowledged_at)}</td><td className={TDR}>{fmtQty(d.returned)}</td><td className={TDR}>{fmtQty(d.destroyed)}</td><td className={TDR}>{fmtQty(d.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-1 text-[11.5px] text-gray-700">{returns.length} return and destruction {returns.length === 1 ? 'entry' : 'entries'} recorded.</p>
        </Block>

        <Block title="6. Authority notifications">
          {r.authorities.length === 0 ? none('None recorded.') : (
            <table className="w-full border-collapse">
              <thead><tr>{['Authority', 'Country', 'Deadline', 'Submitted', 'Reference', 'How'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>{r.authorities.map((a) => <tr key={a.id}><td className={TD}>{a.authority}</td><td className={TD}>{a.country ?? '—'}</td><td className={TD}>{fmtDate(a.deadline_at)}</td><td className={TD}>{a.submitted_at ? fmtDate(a.submitted_at) : 'Not submitted'}</td><td className={TD}>{a.reference ?? '—'}</td><td className={TD}>{a.method ?? '—'}</td></tr>)}</tbody>
            </table>
          )}
        </Block>

        <Block title="7. Effectiveness checks">
          {r.effectiveness.length === 0 ? none('None recorded.') : (
            <table className="w-full border-collapse">
              <thead><tr>{['Date', 'Level', 'Contacted', 'Confirmed', 'Result', 'Findings'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>{r.effectiveness.map((e) => <tr key={e.id}><td className={TD}>{fmtDate(e.checked_at)}</td><td className={TD}>{LEVEL_LABEL[e.level] ?? e.level}</td><td className={TDR}>{e.consignees_contacted} of {e.consignees_total}{e.contacted_pct !== null ? ` (${e.contacted_pct}%)` : ''}</td><td className={TDR}>{e.consignees_confirmed}</td><td className={TD}>{words(e.result)}</td><td className={TD}>{[e.method, e.remarks].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody>
            </table>
          )}
        </Block>

        <Block title="8. Linked records">
          {r.links.length === 0 ? none('None.') : <ul className="list-disc pl-5 text-[12.5px] text-gray-900">{r.links.map((l) => <li key={l.id}>{[l.number, l.record_type ?? words(l.relation), l.title].filter(Boolean).join(' · ')}</li>)}</ul>}
        </Block>

        <Block title="9. Closure">
          <dl>
            <Row label="Closure summary">{r.closure_summary}</Row>
            <Row label="Closed">{closed ? `${fmtDateTime(r.closed_at)}${r.closed_by_name ? ` by ${r.closed_by_name}` : ''}` : 'Not closed'}</Row>
          </dl>
        </Block>

        <Block title="10. Electronic signatures">
          {sigs.isLoading ? none('Loading signatures…') : sigs.isError ? none('The signatures could not be loaded. They are listed on the Signatures tab of the recall.') : signatures.length === 0 ? none('No signatures recorded.') : (
            <table className="w-full border-collapse">
              <thead><tr>{['Meaning', 'Signed by', 'Date and time', 'Reason'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
              <tbody>{signatures.map((s) => <tr key={s.id}><td className={TD}>{s.meaning}</td><td className={TD}>{s.user_name}</td><td className={TD}>{fmtDateTime(s.signed_at)}</td><td className={TD}>{s.reason ?? '—'}</td></tr>)}</tbody>
            </table>
          )}
        </Block>

        {r.is_mock && <p className="border-t border-gray-300 pt-2 text-center text-[11.5px] font-semibold uppercase tracking-wide text-gray-800">Mock recall: exercise only</p>}
      </article>
    </PageContainer>
  );
}
