import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, CircleAlert } from 'lucide-react';
import type { CheckIssue } from './lib/checks';

/** Problems in the draft. Choosing one opens the stage it concerns. */
export default function IssuesPanel({
  issues,
  open,
  onOpenChange,
  onSelect,
}: {
  issues: CheckIssue[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSelect: (nodeId: string) => void;
}) {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  if (issues.length === 0)
    return (
      <p className="absolute right-20 lg:right-3 bottom-3 z-10 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-green-800">
        <CheckCircle2 size={15} /> Ready to publish
      </p>
    );
  return (
    <section
      aria-label="Problems in this workflow"
      className="absolute right-20 lg:right-3 bottom-3 z-10 w-80 max-w-[calc(100%-9.5rem)] rounded-lg border border-gray-200 bg-white shadow-md"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-900 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
      >
        {errors.length > 0 ? (
          <CircleAlert size={15} className="text-red-600" />
        ) : (
          <AlertTriangle size={15} className="text-amber-700" />
        )}
        <span className="flex-1 text-left">
          {[errors.length && `${errors.length} to fix`, warnings.length && `${warnings.length} to check`]
            .filter(Boolean)
            .join(', ')}
        </span>
        {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>
      {open && (
        <ul className="max-h-60 overflow-y-auto border-t border-gray-100 py-1">
          {[...errors, ...warnings].map((i) => (
            <li key={i.id}>
              <button
                type="button"
                disabled={!i.nodeId}
                onClick={() => i.nodeId && onSelect(i.nodeId)}
                className="w-full flex gap-2 px-3 py-1.5 text-left text-sm text-gray-800 enabled:hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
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
