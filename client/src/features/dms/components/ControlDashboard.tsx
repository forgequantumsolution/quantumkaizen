// Document-control rows of the DMS dashboard: controlled copies out and overdue,
// open change requests and versions waiting for their effective date. One
// request (GET /dms/control-overview), separate from the main overview so the
// rest of the dashboard does not depend on it.
import { Copy, CopyX, GitPullRequestArrow, CalendarClock } from 'lucide-react';
import { SERIES_1, VIOLET, GOOD, WARN, NEUTRAL, plural, Widget, Kpi, KpiStrip, Donut, Bars, type Action, BoardSkeleton } from '@/components/dashboard/kit';
import { useControlOverview, isNotSetUp, COPY_STATUS_LABELS, DCR_STATUS_LABELS, DCR_TYPE_LABELS, type CopyStatus } from '../api';
import { day } from './shared';

const DAY = 86_400_000;
const COPIES = '/dms?view=copies';
const CHANGES = '/dms?view=changes';

// Status colours from the kit: good = in order, warning = needs retrieval.
const COPY_COLOUR: Partial<Record<CopyStatus, string>> = { REQUESTED: SERIES_1, APPROVED: VIOLET, ISSUED: GOOD, RETRIEVAL_DUE: WARN, RETRIEVED: NEUTRAL };

export default function ControlDashboard() {
  const { data: d, isLoading, error, refetch } = useControlOverview();
  if (isLoading) return <BoardSkeleton kpis={4} rows={1} label="Loading document control" />;
  if (error || !d) {
    return (
      <Widget title="Document control">
        {isNotSetUp(error)
          ? <p className="text-sm text-gray-700">Controlled copies, change requests and scheduled effective dates are not set up yet: the database migration has not been applied. The figures above are not affected.</p>
          : <p className="text-sm text-gray-700">The document-control figures could not be loaded. <button type="button" onClick={() => refetch()} className="font-medium text-blue-700 hover:underline">Try again</button></p>}
      </Widget>
    );
  }
  const c = d.copies;
  const r = d.change_requests;

  const actions: Action[] = [
    ...c.list.map((x): Action => {
      const out = x.status === 'ISSUED' || x.status === 'RETRIEVAL_DUE';
      return {
        id: `c${x.id}`, queue: out ? 'Copies to retrieve' : 'Copy requests', record: x.doc_number ?? 'Document', type: x.copy_number ? `Copy no. ${x.copy_number}` : 'Copy request',
        detail: `${x.holder_name}, ${x.location}`, status: x.overdue ? 'Overdue' : COPY_STATUS_LABELS[x.status],
        when: x.retrieval_due_at ? day(x.retrieval_due_at) : `${Math.floor((Date.now() - +new Date(x.requested_at)) / DAY)} d`,
        late: x.overdue, to: `/dms/${x.document_id}?tab=copies`, sort: +new Date(x.retrieval_due_at ?? x.requested_at),
      };
    }),
    ...r.list.map((x): Action => ({
      id: `r${x.id}`, queue: 'Change requests', record: x.dcr_number, type: DCR_TYPE_LABELS[x.change_type], detail: x.title, status: DCR_STATUS_LABELS[x.status],
      when: `${x.age_days} d`, late: x.status === 'SUBMITTED' && x.age_days > r.late_days, to: CHANGES, sort: +new Date(x.since) + r.late_days * DAY,
    })),
    ...d.scheduled.map((x): Action => ({
      id: `s${x.id}`, queue: 'Effective dates', record: x.doc_number ?? 'Document', type: `Version ${x.version_label}`, detail: x.title ?? '', status: 'Approved',
      when: day(x.effective_at), late: +new Date(x.effective_at) < Date.now(), to: `/dms/${x.document_id}?tab=distribution`, sort: +new Date(x.effective_at),
    })),
  ];

  return (
    <>
      <KpiStrip>
        <Kpi icon={Copy} tone={c.outstanding ? 'blue' : 'slate'} label="Controlled copies with holders" value={c.outstanding} note={`${c.issued} issued in total`} to={COPIES} />
        <Kpi icon={CopyX} tone={c.overdue ? 'red' : c.retrieval_due ? 'amber' : 'green'} label="Copies overdue for retrieval" value={c.overdue} note={`${c.retrieval_due} recalled, not yet back`} to={`${COPIES}&show=overdue`} />
        <Kpi icon={GitPullRequestArrow} tone={r.awaiting_over_late_days ? 'red' : r.awaiting_approval ? 'amber' : 'slate'} label="Open change requests" value={r.open} note={`${r.awaiting_approval} waiting for approval`} to={CHANGES} />
        <Kpi icon={CalendarClock} tone="slate" label="Waiting for effective date" value={d.scheduled.length} note={d.scheduled[0] ? `Next on ${day(d.scheduled[0].effective_at)}` : 'None scheduled'} />
      </KpiStrip>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Widget title="Controlled copies by status" sub={`${plural(c.outstanding, 'copy', 'copies')} with holders, ${c.overdue} overdue`} to={COPIES}>
          <Donut
            data={(Object.keys(COPY_COLOUR) as CopyStatus[]).map((s) => ({ name: COPY_STATUS_LABELS[s], value: c.by_status.find((x) => x.key === s)?.count ?? 0, color: COPY_COLOUR[s]! }))}
            unit="copies" empty="No controlled copies yet"
          />
          {(c.destroyed > 0 || c.overdue > 0) && <p className="text-[11px] text-gray-500">{c.destroyed} destroyed{c.overdue ? `; ${c.overdue} of the copies out are past their return date` : ''}</p>}
        </Widget>
        <Widget title="Change requests by status" sub={`${r.open} open, ${r.approved_not_implemented} approved and not yet implemented`} to={CHANGES}>
          <Bars rows={r.by_status.filter((x) => x.count > 0).map((x) => [DCR_STATUS_LABELS[x.key], x.count] as const)} empty="No change requests yet" />
        </Widget>
        <Widget title="Prints and downloads" sub="Last 30 days, every document" className="md:col-span-2 xl:col-span-1">
          <Bars rows={[['Printed', d.prints_30d.printed] as const, ['Downloaded', d.prints_30d.downloaded] as const, ['Handed out without a stamp', d.prints_30d.not_stamped] as const].filter((x) => x[1] > 0)} empty="Nothing printed or downloaded in the last 30 days" />
          {d.prints_30d.not_stamped > 0 && <p className="text-[11px] font-medium text-red-700">Files that are not PDF cannot be stamped. Upload a PDF of those versions.</p>}
        </Widget>
      </div>
    </>
  );
}
