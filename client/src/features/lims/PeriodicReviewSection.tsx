import { useEffect, useState } from 'react';
import { App, Button, DatePicker, Input, Radio, Select, Spin, Table } from 'antd';
import { ClipboardCheck, ChevronDown, ChevronRight } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from './resources/SignDialog';
import { EMPTY, F, Pill, extractErr } from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import {
  REVIEW_SCOPE_LABELS, useAuditReviewPreview, useAuditReviewStatus, useAuditReviews, useSignAuditReview,
  type AuditTrailReview, type ReviewOutcome, type ReviewScope, type ReviewStatusRow,
} from '@/lib/api/auditReviews';

const { RangePicker } = DatePicker;
const DEFAULT_LOOKBACK_DAYS = 30;

/** Periodic review of the audit trail, module by module: status, history and the signed review. */
export default function PeriodicReviewSection() {
  const canSign = useHasPermission('audit_review.sign');
  const { data: status, isLoading } = useAuditReviewStatus();
  const [historyScope, setHistoryScope] = useState<ReviewScope | undefined>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: history, isLoading: historyLoading } = useAuditReviews(historyScope, historyOpen);
  // `null` = dialog closed; a scope = dialog open with that module preselected.
  const [signing, setSigning] = useState<ReviewScope | null>(null);
  const rows = status?.data ?? [];

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><ClipboardCheck size={15} className="text-gray-500" />Periodic review</h3>
        {canSign && <Button type="primary" size="small" onClick={() => setSigning('LIMS')}>Sign review</Button>}
      </div>
      <p className="text-[11px] text-gray-500 mb-3">
        The audit trail of each module is reviewed and signed{status ? ` every ${status.interval_days} days` : ' at a fixed interval'}. A signed review cannot be edited or deleted.
      </p>

      {isLoading ? <div className="flex justify-center py-6"><Spin /></div> : (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
          {rows.map((r) => (
            <button
              key={r.scope} type="button" disabled={!canSign} onClick={() => setSigning(r.scope)}
              title={canSign ? `Sign a review for ${REVIEW_SCOPE_LABELS[r.scope] ?? r.scope}` : undefined}
              className={`text-left rounded-lg border p-2.5 ${r.overdue ? 'border-red-200 bg-red-50/40' : 'border-gray-200'} ${canSign ? 'hover:border-gray-400 cursor-pointer' : 'cursor-default'}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-gray-900">{REVIEW_SCOPE_LABELS[r.scope] ?? r.scope}</span>
                {r.overdue ? <Pill tone="red">Overdue</Pill> : <Pill tone="green">In date</Pill>}
              </div>
              <div className="text-[11px] text-gray-600 mt-1.5">Reviewed up to<br /><span className="text-gray-900">{r.reviewed_up_to ? formatDate(r.reviewed_up_to) : 'Never reviewed'}</span></div>
              <div className="text-[11px] text-gray-600 mt-1">Next due<br /><span className={r.overdue ? 'text-red-700 font-medium' : 'text-gray-900'}>{r.next_due_at ? formatDate(r.next_due_at) : 'Now'}</span></div>
            </button>
          ))}
        </div>
      )}

      <button type="button" onClick={() => setHistoryOpen((o) => !o)} aria-expanded={historyOpen} className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-gray-700 hover:text-gray-900">
        {historyOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}Review history
      </button>
      {historyOpen && (
        <div className="mt-2">
          <Select
            size="small" value={historyScope} onChange={(v) => setHistoryScope(v || undefined)} allowClear placeholder="All modules" style={{ width: 180 }} className="mb-2"
            options={rows.map((r) => ({ value: r.scope, label: REVIEW_SCOPE_LABELS[r.scope] ?? r.scope }))}
          />
          <Table<AuditTrailReview>
            size="small" rowKey="id" loading={historyLoading} dataSource={history?.data ?? []} pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 'max-content' }}
            locale={EMPTY('No review has been signed yet.')}
            columns={[
              { title: 'Module', width: 130, render: (_: unknown, r) => REVIEW_SCOPE_LABELS[r.scope] ?? r.scope },
              { title: 'Period', width: 300, render: (_: unknown, r) => <span className="text-xs">{formatDateTime(r.period_start)} to {formatDateTime(r.period_end)}</span> },
              { title: 'Entries', dataIndex: 'event_count', width: 90, align: 'right' },
              { title: 'Outcome', width: 140, render: (_: unknown, r) => (r.outcome === 'NO_ISSUES' ? <Pill tone="green">No issues</Pill> : <Pill tone="amber">Issues raised</Pill>) },
              { title: 'Findings', dataIndex: 'findings', width: 340, render: (v: string | null) => (v ? <span className="text-xs whitespace-pre-wrap">{v}</span> : '—') },
              { title: 'Reviewer', dataIndex: 'reviewer', width: 150, render: (v: string | null) => v ?? '—' },
              { title: 'Signed', width: 170, render: (_: unknown, r) => <span className="text-xs">{formatDateTime(r.reviewed_at)}</span> },
            ]}
          />
        </div>
      )}

      {canSign && <SignReviewDialog scope={signing} status={rows} onClose={() => setSigning(null)} />}
    </div>
  );
}

function SignReviewDialog({ scope: initialScope, status, onClose }: { scope: ReviewScope | null; status: ReviewStatusRow[]; onClose: () => void }) {
  const { message } = App.useApp();
  const signMut = useSignAuditReview();
  const open = !!initialScope;
  const [scope, setScope] = useState<ReviewScope>('LIMS');
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null]>([null, null]);
  const [outcome, setOutcome] = useState<ReviewOutcome | undefined>();
  const [findings, setFindings] = useState('');

  // The default period runs from where the last review of the module ended (or 30 days ago) to now.
  const defaultRange = (sc: ReviewScope): [Dayjs, Dayjs] => {
    const upTo = status.find((r) => r.scope === sc)?.reviewed_up_to;
    return [upTo ? dayjs(upTo) : dayjs().subtract(DEFAULT_LOOKBACK_DAYS, 'day').startOf('day'), dayjs()];
  };
  useEffect(() => {
    if (initialScope) { setScope(initialScope); setRange(defaultRange(initialScope)); setOutcome(undefined); setFindings(''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialScope]);

  const [start, end] = range;
  const periodProblem = !start || !end ? 'Choose the period reviewed.'
    : !end.isAfter(start) ? 'The period must end after it starts.'
    : end.valueOf() > Date.now() + 60_000 ? 'A review cannot cover a period that has not ended.'
    : null;
  const period = open && !periodProblem && start && end ? { scope, period_start: start.toISOString(), period_end: end.toISOString() } : null;
  const { data: preview, isFetching, error: previewError } = useAuditReviewPreview(period);

  const findingsLength = findings.trim().length;
  const needFindings = outcome === 'ISSUES_RAISED';
  const problem = periodProblem
    ?? (!outcome ? 'State the outcome of the review.'
      : needFindings && findingsLength < MIN_REASON_LENGTH ? `Describe the issues found (${findingsLength}/${MIN_REASON_LENGTH}).`
      : null);

  const onSign = async (v: SignValues) => {
    if (problem || !period || !outcome) return;
    try {
      const r = await signMut.mutateAsync({ ...period, outcome, findings: findings.trim() || null, ...v });
      message.success(`Review of ${REVIEW_SCOPE_LABELS[r.scope] ?? r.scope} signed: ${r.event_count} entries covered`);
      onClose();
    } catch (e) { message.error(extractErr(e), 8); }
  };

  return (
    <SignDialog
      open={open}
      title="Sign audit-trail review"
      description="You confirm that you reviewed the audit trail of the module for the period below. A signed review cannot be edited or deleted, and a period can be reviewed only once."
      confirmLabel="Sign review"
      reasonLabel="Reason for signing *"
      reasonPlaceholder="For example: monthly audit-trail review as per the data integrity SOP"
      confirmDisabled={!!problem}
      loading={signMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Module *">
        <Select<ReviewScope>
          value={scope} onChange={(v) => { setScope(v); setRange(defaultRange(v)); }} className="w-full"
          options={status.map((r) => ({ value: r.scope, label: `${REVIEW_SCOPE_LABELS[r.scope] ?? r.scope}${r.reviewed_up_to ? ` (reviewed up to ${formatDate(r.reviewed_up_to)})` : ' (never reviewed)'}` }))}
        />
      </F>
      <F label="Period reviewed *" hint={periodProblem ? <span className="text-amber-700">{periodProblem}</span> : 'Starts where the last review of this module ended.'}>
        <RangePicker
          showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" allowClear={false}
          value={range} onChange={(v) => setRange(v ? [v[0], v[1]] : [null, null])}
        />
      </F>

      <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700" aria-live="polite">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1">What this review covers</div>
        {!period ? <span className="text-gray-500">Choose a valid period to see the entries it covers.</span>
          : isFetching && !preview ? <Spin size="small" />
          : previewError ? <span className="text-red-700">{extractErr(previewError, 'The preview could not be loaded.')}</span>
          : preview ? (
            <>
              <div className="grid grid-cols-4 gap-2">
                <Count label="Entries" value={preview.event_count} />
                <Count label="Deletes" value={preview.deletes} warn={preview.deletes > 0} />
                <Count label="Critical" value={preview.critical} warn={preview.critical > 0} />
                <Count label="With a reason" value={preview.with_reason} />
              </div>
              {preview.by_action.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {preview.by_action.map((a) => <Pill key={a.action} tone={a.action === 'DELETE' ? 'red' : 'gray'}>{a.action} {a.count}</Pill>)}
                </div>
              )}
              {preview.event_count === 0 && <div className="mt-1 text-gray-500">No audit-trail entries in this period.</div>}
            </>
          ) : null}
      </div>

      <F label="Outcome *">
        <Radio.Group
          value={outcome} onChange={(e) => setOutcome(e.target.value)} optionType="button" buttonStyle="solid"
          options={[{ value: 'NO_ISSUES', label: 'No issues' }, { value: 'ISSUES_RAISED', label: 'Issues raised' }]}
        />
      </F>
      <F label={needFindings ? 'Findings *' : 'Findings'} hint={needFindings && findingsLength < MIN_REASON_LENGTH ? `At least ${MIN_REASON_LENGTH} characters (${findingsLength}/${MIN_REASON_LENGTH}).` : undefined}>
        <Input.TextArea rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} maxLength={4000} placeholder={needFindings ? 'What was found, and the deviation or action raised for it' : 'Optional remarks'} />
      </F>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}

function Count({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div>
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className={`text-base font-semibold ${warn ? 'text-red-700' : 'text-gray-900'}`}>{value}</div>
    </div>
  );
}
