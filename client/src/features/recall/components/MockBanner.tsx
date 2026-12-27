import { FlaskConical } from 'lucide-react';

/** Shown wherever a mock recall appears, so an exercise is never read as a real recall. */
export function MockTag() {
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800"><FlaskConical size={11} aria-hidden />Mock recall</span>;
}

export default function MockBanner() {
  return (
    <div role="note" className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-2.5 text-[13px] text-violet-900">
      <FlaskConical size={16} className="shrink-0" aria-hidden />
      <span><b>Mock recall: this is an exercise.</b> No product is being recalled. It follows the same steps as a real recall, is left out of the real recall figures, and records the time taken to trace the batch.</span>
    </div>
  );
}
