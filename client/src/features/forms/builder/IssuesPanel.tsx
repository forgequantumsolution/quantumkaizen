import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, CircleAlert } from 'lucide-react';
import type { FormIssue } from '../lib/formChecks';
import type { Selection } from '../lib/formOps';

/** What stops publishing, and what is worth a look. Choosing one opens it. */
export default function IssuesPanel({
  issues,
  noun,
  open,
  onOpenChange,
  onSelect,
}: {
  issues: FormIssue[];
  noun: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSelect: (target: Selection) => void;
}) {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  // Clear of the assistant button in the corner of the window on small screens.
  const place = 'absolute right-20 xl:right-4 bottom-4 z-10 rounded-lg border border-gray-200 bg-white shadow-md';
  if (issues.length === 0)
    return (
      <p className={`${place} flex items-center gap-1.5 px-3 py-2 text-sm text-green-800`}>
        <CheckCircle2 size={15} /> Ready to publish
      </p>
    );
  return (
    <section aria-label={`Problems in this ${noun}`} className={`${place} w-80 max-w-[calc(100%-6rem)]`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-900 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
      >
        {errors.length ? <CircleAlert size={15} className="text-red-600" /> : <AlertTriangle size={15} className="text-amber-700" />}
        <span className="flex-1 text-left">
          {[errors.length && `${errors.length} to fix`, warnings.length && `${warnings.length} to check`].filter(Boolean).join(', ')}
        </span>
        {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>
      {open && (
        <ul className="max-h-60 overflow-y-auto border-t border-gray-100 py-1">
          {[...errors, ...warnings].map((i) => (
            <li key={i.id}>
              <button
                type="button"
                onClick={() => onSelect(i.target)}
                className="w-full flex gap-2 px-3 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                {i.severity === 'error' ? (
                  <CircleAlert size={14} className="mt-0.5 shrink-0 text-red-600" aria-label="To fix" />
                ) : (
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" aria-label="To check" />
                )}
                {i.message}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
