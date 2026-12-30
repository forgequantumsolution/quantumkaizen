// Where a sample stands, from registration to the release decision, and what to do next.
import type { ReactNode } from 'react';
import { Steps, type StepsProps } from 'antd';
import { formatDate } from '@/lib/utils';
import { RECEIPT_DECISION_LABELS, type SampleDetail } from '@/lib/api/samples';
import type { Coa } from '@/lib/api/coa';
import type { SampleTest } from '@/lib/api/testing';

/** The steps in the order they are shown. */
export const PROGRESS_STEPS = ['registered', 'receipt', 'testing', 'review', 'release'] as const;
export type ProgressStep = (typeof PROGRESS_STEPS)[number];

type Step = NonNullable<StepsProps['items']>[number];

/** What this sample is waiting for, in one sentence. */
function nextStep(s: SampleDetail, total: number, measured: number, approved: number, failed: number, coa?: Coa): string {
  switch (s.status) {
    case 'REGISTERED':
      if (!s.receipt_status) return 'Record the receipt in QC, then start testing.';
      return total ? 'Pick a test below and click Start Test.' : 'Assign the tests this sample needs, then start testing.';
    case 'IN_TESTING':
      if (!total) return 'Assign the tests this sample needs.';
      return measured < total ? `Enter results: ${total - measured} of ${total} tests still to complete.` : 'All results are entered. Send the sample to review.';
    case 'IN_REVIEW':
      if (failed) return 'A result is out of specification. Finish its investigation under OOS / OOT, or reject the sample.';
      return approved < total ? `Review the tests: ${total - approved} of ${total} still to approve.` : 'All tests are approved. Sign the release or rejection.';
    case 'RELEASED': 
      if (!coa) return 'This sample is released. You can generate its CoA.';
      return coa.status === 'ISSUED' ? `This sample is released and its CoA ${coa.coa_number} is issued.` : `Check and issue the CoA ${coa.coa_number}.`;
    case 'REJECTED': return 'This sample was rejected. Nothing more to do.';
    case 'CANCELLED': return s.receipt_status === 'REJECTED' ? 'Rejected at receipt and cancelled. It cannot be tested.' : 'This sample was cancelled. Nothing more to do.';
  }
}

export default function SampleProgress({ sample: s, tests, coa, actions, onStep }: { sample: SampleDetail; tests: SampleTest[]; coa?: Coa; actions?: ReactNode; onStep: (step: ProgressStep) => void }) {
  const live = tests.filter((t) => t.status !== 'CANCELLED');
  const total = live.length;
  const measured = live.filter((t) => t.status === 'COMPLETED' || t.status === 'REVIEWED').length;
  const approved = live.filter((t) => t.review_status === 'APPROVED').length;
  const failed = live.filter((t) => t.overall_result === 'OOS' || t.overall_result === 'FAIL').length;
  const closedBadly = s.status === 'REJECTED' || s.status === 'CANCELLED';

  // A step only shows as done when the record says so: a skipped receipt stays unticked.
  const receipt: Step['status'] = s.receipt_status === 'REJECTED' ? 'error' : s.receipt_status ? 'finish' : s.status === 'REGISTERED' ? 'process' : 'wait';
  const testing: Step['status'] = s.status === 'IN_REVIEW' || s.status === 'RELEASED' || (s.status === 'REJECTED' && total > 0 && measured === total) ? 'finish'
    : s.status === 'IN_TESTING' || (s.status === 'REGISTERED' && s.receipt_status) ? 'process' : 'wait';
  const review: Step['status'] = s.status === 'RELEASED' || (s.status === 'REJECTED' && total > 0 && approved === total) ? 'finish' : s.status === 'IN_REVIEW' ? 'process' : 'wait';

  const items: Step[] = [
    { title: 'Registered', description: formatDate(s.created_at), status: 'finish' },
    { title: 'Receipt', description: s.receipt_status ? RECEIPT_DECISION_LABELS[s.receipt_status] : 'Not recorded', status: receipt },
    { title: 'Testing', description: total ? `${measured} of ${total} done` : 'No tests yet', status: testing },
    { title: 'Review', description: total ? `${approved} of ${total} approved` : '—', status: review },
    {
      title: s.status === 'REJECTED' ? 'Rejected' : s.status === 'CANCELLED' ? 'Cancelled' : s.status === 'RELEASED' ? 'Released' : 'Release',
      description: s.status === 'RELEASED' || closedBadly ? 'Final' : 'E-signed',
      status: s.status === 'RELEASED' ? 'finish' : closedBadly ? 'error' : 'wait',
    },
  ];

  return (
    <>
      <div className="px-5 py-4 border-t border-gray-100">
        {/* current -1: each step carries its own status, and antd ignores clicks on the current one. */}
        <Steps size="small" current={-1} items={items} onChange={(i) => { const step = PROGRESS_STEPS[i]; if (step) onStep(step); }} />
      </div>
      <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-3 border-t border-gray-100 bg-gray-50/70 rounded-b-xl">
        <div className="text-sm text-gray-800"><span className="font-semibold">Next:</span> {nextStep(s, total, measured, approved, failed, coa)}</div>
        <div className="flex items-center gap-2 flex-wrap">{actions}</div>
      </div>
    </>
  );
}
