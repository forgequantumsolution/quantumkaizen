/** Pieces shared by the full-page editors (workflows and forms). */
import { useEffect, useState } from 'react';
import { Check, CloudOff, Loader2 } from 'lucide-react';
import type { SaveStatus } from '@/features/workflows/builder/useAutosave';

/** True while the user is typing, so shortcuts must leave the keys alone. */
export const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input, textarea, select, [role="combobox"]'));

export function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`;
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return wide;
}

export function SaveIndicator({
  status,
  savedAt,
  onRetry,
}: {
  status: SaveStatus;
  savedAt: Date | null;
  onRetry: () => void;
}) {
  if (status === 'error')
    return (
      <button
        type="button"
        onClick={onRetry}
        className="flex items-center gap-1.5 text-xs font-medium text-red-700 underline shrink-0"
      >
        <CloudOff size={14} /> Not saved. Try again
      </button>
    );
  const today = savedAt?.toDateString() === new Date().toDateString();
  return (
    <span role="status" className="flex items-center gap-1.5 text-xs text-gray-600 shrink-0">
      {status === 'saving' || status === 'pending' ? (
        <>
          <Loader2 size={13} className="animate-spin motion-reduce:animate-none" />
          <span className="hidden md:inline">Saving</span>
        </>
      ) : savedAt ? (
        <>
          <Check size={13} />
          <span className="hidden md:inline">
            Saved{' '}
            {savedAt.toLocaleString('en-GB', {
              ...(today ? {} : { day: 'numeric', month: 'short' }),
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </>
      ) : null}
    </span>
  );
}
