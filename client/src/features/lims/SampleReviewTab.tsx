// The review of each test and the final decision on the sample, in one read-only view.
import { Table } from 'antd';
import { Link } from 'react-router-dom';
import { ClipboardCheck, ShieldCheck } from 'lucide-react';
import { formatDateTime } from '@/lib/utils';
import { SAMPLE_STATUS_LABELS, type SampleDetail } from '@/lib/api/samples';
import type { Coa } from '@/lib/api/coa';
import { OVERALL_RESULT_BADGE, type SampleTest } from '@/lib/api/testing';

const pill = 'inline-flex px-1.5 py-0.5 text-[11px] font-medium rounded border';

function reviewState(t: SampleTest): { label: string; tone: string } {
  if (t.review_status === 'APPROVED') return { label: 'Approved', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (t.review_status === 'REJECTED') return { label: 'Sent back', tone: 'bg-red-50 text-red-700 border-red-200' };
  if (t.status === 'COMPLETED') return { label: 'Waiting for review', tone: 'bg-amber-50 text-amber-700 border-amber-200' };
  return { label: 'Results not complete', tone: 'bg-gray-50 text-gray-600 border-gray-200' };
}

function decisionText(s: SampleDetail): string {
  if (s.status === 'RELEASED' || s.status === 'REJECTED' || s.status === 'CANCELLED') return `${SAMPLE_STATUS_LABELS[s.status]}. This is final.`;
  if (s.status === 'IN_REVIEW') return 'Not made yet. It is signed at the bottom of Tests & results.';
  return 'Not made yet. The sample must be tested and sent to review first.';
}

export default function SampleReviewTab({ sample: s, tests, coa, onOpenTest }: {
  sample: SampleDetail; tests: SampleTest[]; coa?: Coa; onOpenTest: (testId: string) => void;
}) {
  const live = tests.filter((t) => t.status !== 'CANCELLED');
  return (
    <div className="space-y-4">
      <div id="step-review" className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5 mb-3"><ClipboardCheck size={15} className="text-gray-500" />Review of tests</h3>
        {live.length === 0 ? <p className="text-sm text-gray-500">No tests assigned yet.</p> : (
          <Table<SampleTest>
            size="small" rowKey="id" dataSource={live} pagination={false} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Test', render: (_: unknown, t) => <button type="button" className="text-left text-blue-600 hover:underline" onClick={() => onOpenTest(t.id)}>{t.test_name}</button> },
              { title: 'Result', width: 110, render: (_: unknown, t) => (t.overall_result ? <span className={`${pill} ${OVERALL_RESULT_BADGE[t.overall_result]}`}>{t.overall_result}</span> : '—') },
              { title: 'Analyst', width: 180, render: (_: unknown, t) => t.analyst_name ?? '—' },
              { title: 'Completed', width: 180, render: (_: unknown, t) => (t.completed_at ? formatDateTime(t.completed_at) : '—') },
              { title: 'Review', width: 170, render: (_: unknown, t) => { const r = reviewState(t); return <span className={`${pill} ${r.tone}`}>{r.label}</span>; } },
              { title: 'Reviewed', width: 180, render: (_: unknown, t) => (t.reviewed_at ? formatDateTime(t.reviewed_at) : '—') },
            ]}
          />
        )}
      </div>
      <div id="step-release" className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5 mb-2"><ShieldCheck size={15} className="text-gray-500" />Final decision</h3>
        <p className="text-sm text-gray-700">{decisionText(s)}</p>
        {coa && <p className="text-sm text-gray-700 mt-1">Certificate: <Link to={`/lims/coa/${coa.id}`} className="text-blue-600 hover:underline">{coa.coa_number}</Link></p>}
      </div>
    </div>
  );
}
