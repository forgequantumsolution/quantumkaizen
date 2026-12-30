// The inspection summary as a clean page to print or save as PDF from the
// browser's print dialog. Built from the same record as the detail page:
// nothing is calculated here.
import { Link, useParams } from 'react-router-dom';
import { savePrintedReport } from '@/lib/saveReport';
import { Button } from 'antd';
import { ArrowLeft, Printer } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import { useRecordSignatures } from '@/components/record/recordApi';
import { ErrorState, Loading, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { exportToPrint } from '@/lib/export';
import { COMMITMENT_STATE, fmtMinutes, useInspection } from './api';

const TH = 'border border-gray-300 bg-gray-50 px-2 py-1 text-left text-[11px] font-semibold text-gray-700';
const TD = 'border border-gray-300 px-2 py-1 align-top text-[12px] text-gray-900';
const TDR = `${TD} text-right tabular-nums`;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2 className="mb-1.5 border-b border-gray-300 pb-1 text-[13px] font-bold uppercase tracking-wide text-gray-800">{title}</h2>{children}</section>;
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[190px_1fr] gap-3 py-0.5 text-[12.5px]"><dt className="text-gray-600">{label}</dt><dd className="whitespace-pre-wrap text-gray-900">{children || '—'}</dd></div>;
}
const none = (text: string) => <p className="text-[12.5px] text-gray-600">{text}</p>;

export default function InspectionSummaryPage() {
  const { id = '' } = useParams<{ id: string }>();
  const page = useRef<HTMLElement>(null);
  const { data: i, isLoading, isError, error, refetch } = useInspection(id);
  const sigs = useRecordSignatures(`/inspections/${id}`, !!i);

  const back = <Link to={`/inspections/${id}`} className="no-print inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900 print:hidden"><ArrowLeft size={14} /> Back to the inspection</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Preparing the summary" /></PageContainer>;
  if (isError || !i) return <PageContainer>{back}<ErrorState error={error} what="The inspection summary" onRetry={() => refetch()} /></PageContainer>;

  const closed = i.status === 'CLOSED';
  const observations = i.observations.filter((o) => !o.is_withdrawn);
  const commitments = observations.flatMap((o) => o.commitments.filter((c) => c.status !== 'CANCELLED').map((c) => ({ ...c, observation_no: o.observation_no })));
  const provided = i.requests.filter((r) => r.status === 'PROVIDED');
  const declined = i.requests.filter((r) => r.status === 'DECLINED');
  const signatures = (sigs.data?.data ?? []).filter((s) => !s.invalidated_at);
  const r = i.readiness.overall;

  return (
    <PageContainer maxWidth="5xl">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button type="primary" icon={<Printer size={14} />} onClick={() => { savePrintedReport({ type: 'Inspection', id: i.id, name: `${i.inspection_no} inspection summary` }, page.current); exportToPrint(`${i.inspection_no} inspection summary`); }}>Print or save as PDF</Button>
      </div>

      <article ref={page} className="space-y-5 rounded-lg border border-gray-200 bg-white p-8 print:border-0 print:p-0">
        <header className="border-b-2 border-gray-800 pb-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Inspection summary</h1>
              <p className="text-[13px] text-gray-700">{i.inspection_no} · {i.title}</p>
            </div>
            <p className="text-right text-[11.5px] text-gray-600">Status: {i.status_name}<br />Printed {fmtDateTime(new Date().toISOString())}</p>
          </div>
          {!closed && <p className="mt-2 text-[12px] font-semibold text-gray-800">This inspection is not closed. The summary shows the record at the time of printing.</p>}
        </header>

        <Block title="Inspection">
          <dl>
            <Row label="Authority">{[i.authority_label, i.authority_name].filter(Boolean).join(' · ')}</Row>
            <Row label="Type">{`${i.type_name}, ${i.announced ? 'announced' : 'unannounced'}`}</Row>
            <Row label="Planned">{`${fmtDate(i.planned_start)}${i.planned_end ? ` to ${fmtDate(i.planned_end)}` : ''}`}</Row>
            <Row label="Held">{i.actual_start ? `${fmtDate(i.actual_start)}${i.actual_end ? ` to ${fmtDate(i.actual_end)}` : ' (in progress)'}` : null}</Row>
            <Row label="Site">{i.site_name}</Row>
            <Row label="Scope: sites">{i.scope_sites.join(', ')}</Row>
            <Row label="Scope: products">{i.scope_products.join(', ')}</Row>
            <Row label="Scope: systems">{i.scope_systems.join(', ')}</Row>
            <Row label="Scope notes">{i.scope_notes}</Row>
            <Row label="Inspectors">{[i.lead_inspector && `${i.lead_inspector} (lead)`, ...i.inspectors].filter(Boolean).join(', ')}</Row>
            <Row label="Site team">{[i.host_name && `Host: ${i.host_name}`, i.coordinator_name && `Coordinator: ${i.coordinator_name}`, i.scribe_name && `Scribe: ${i.scribe_name}`, i.back_room_lead_name && `Back room lead: ${i.back_room_lead_name}`].filter(Boolean).join(' · ')}</Row>
          </dl>
        </Block>

        <Block title="Outcome and response">
          <dl>
            <Row label="Outcome">{i.outcome_name}</Row>
            <Row label="Authority's reference">{i.authority_reference}</Row>
            <Row label="Outcome notes">{i.outcome_notes}</Row>
            <Row label="Response due">{i.response_due_at ? `${fmtDate(i.response_due_at)} (${i.response.rule.days} ${i.response.rule.working_days ? 'working' : 'calendar'} days after close-out)` : null}</Row>
            <Row label="Response approved">{i.response.approved_at ? `${fmtDate(i.response.approved_at)}${i.response.approved_by_name ? ` by ${i.response.approved_by_name}` : ''}` : null}</Row>
            <Row label="Response submitted">{i.response.submitted_at ? `${fmtDate(i.response.submitted_at)}${i.response.reference ? ` · ${i.response.reference}` : ''}` : null}</Row>
            {closed && <Row label="Closed">{`${fmtDate(i.closed_at)}${i.closed_by_name ? ` by ${i.closed_by_name}` : ''}`}</Row>}
            {closed && <Row label="Closure summary">{i.closure_summary}</Row>}
          </dl>
        </Block>

        <Block title="Requests">
          {i.requests.length === 0 ? none('No requests were logged.') : (
            <>
              <p className="mb-1.5 text-[12.5px] text-gray-800">{i.requests.length} asked · {provided.length} provided · {declined.length} declined · {i.counts.requests_open} open. Target: answer within {i.request_target_minutes} minutes.</p>
              <table className="w-full border-collapse">
                <thead><tr><th className={TH}>Day</th><th className={TH}>Asked</th><th className={TH}>Provided</th><th className={TH}>Declined</th><th className={TH}>Open</th><th className={TH}>Past the target</th><th className={TH}>Average time to provide</th></tr></thead>
                <tbody>{i.request_summary.map((d) => <tr key={d.day}><td className={TD}>{fmtDate(`${d.day}T12:00:00`)}</td><td className={TDR}>{d.asked}</td><td className={TDR}>{d.provided}</td><td className={TDR}>{d.declined}</td><td className={TDR}>{d.open}</td><td className={TDR}>{d.over_target}</td><td className={TDR}>{d.avg_minutes === null ? '—' : fmtMinutes(d.avg_minutes)}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </Block>

        <Block title={`Observations (${observations.length})`}>
          {observations.length === 0 ? none('No observations were recorded.') : (
            <div className="space-y-3">
              {observations.map((o) => (
                <div key={o.id} className="break-inside-avoid border border-gray-300 p-2.5">
                  <p className="text-[12.5px] font-semibold text-gray-900">Observation {o.observation_no} · {o.classification_name}{o.authority_reference && ` · ${o.authority_reference}`}{o.area && ` · ${o.area}`}</p>
                  <p className="mt-1 whitespace-pre-wrap text-[12.5px] text-gray-900">{o.text}</p>
                  <dl className="mt-1.5">
                    <Row label="Root cause">{o.root_cause_summary}</Row>
                    <Row label="Response">{o.response_text}</Row>
                  </dl>
                </div>
              ))}
            </div>
          )}
        </Block>

        <Block title={`Commitments (${commitments.length})`}>
          {commitments.length === 0 ? none('No commitments were made.') : (
            <table className="w-full border-collapse">
              <thead><tr><th className={TH}>No.</th><th className={TH}>Observation</th><th className={TH}>Type</th><th className={TH}>Commitment</th><th className={TH}>Owner</th><th className={TH}>Due</th><th className={TH}>Status</th><th className={TH}>CAPA</th></tr></thead>
              <tbody>
                {commitments.map((c) => (
                  <tr key={c.id}>
                    <td className={TDR}>{c.commitment_no}</td><td className={TDR}>{c.observation_no}</td><td className={TD}>{c.kind === 'CORRECTIVE' ? 'Corrective' : 'Preventive'}</td>
                    <td className={TD}>{c.description}</td><td className={TD}>{c.owner_name ?? '—'}</td><td className={TD}>{fmtDate(c.due_at)}</td>
                    <td className={TD}>{COMMITMENT_STATE[c.state]?.label ?? c.state}{c.completed_at && ` ${fmtDate(c.completed_at)}`}</td><td className={TD}>{c.ticket?.number ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Block>

        <Block title="Readiness">
          {r.total === 0 ? none('No readiness checklist was run.') : (
            <table className="w-full border-collapse">
              <thead><tr><th className={TH}>Area</th><th className={TH}>Items</th><th className={TH}>Ready</th><th className={TH}>In progress</th><th className={TH}>Not ready</th><th className={TH}>Not started</th><th className={TH}>Not applicable</th></tr></thead>
              <tbody>
                {i.readiness.by_area.map((a) => <tr key={a.area}><td className={TD}>{a.name}</td><td className={TDR}>{a.total}</td><td className={TDR}>{a.ready}</td><td className={TDR}>{a.in_progress}</td><td className={TDR}>{a.not_ready}</td><td className={TDR}>{a.not_started}</td><td className={TDR}>{a.not_applicable}</td></tr>)}
                <tr><td className={`${TD} font-semibold`}>All areas</td><td className={TDR}>{r.total}</td><td className={TDR}>{r.ready}</td><td className={TDR}>{r.in_progress}</td><td className={TDR}>{r.not_ready}</td><td className={TDR}>{r.not_started}</td><td className={TDR}>{r.not_applicable}</td></tr>
              </tbody>
            </table>
          )}
        </Block>

        <Block title="Electronic signatures">
          {signatures.length === 0 ? none('Nothing has been signed on this record.') : (
            <table className="w-full border-collapse">
              <thead><tr><th className={TH}>Meaning</th><th className={TH}>Signed by</th><th className={TH}>Date and time</th><th className={TH}>Reason</th></tr></thead>
              <tbody>{signatures.map((s) => <tr key={s.id}><td className={TD}>{s.meaning}</td><td className={TD}>{s.user_name}</td><td className={TD}>{fmtDateTime(s.signed_at)}</td><td className={TD}>{s.reason ?? '—'}</td></tr>)}</tbody>
            </table>
          )}
        </Block>
      </article>
    </PageContainer>
  );
}
