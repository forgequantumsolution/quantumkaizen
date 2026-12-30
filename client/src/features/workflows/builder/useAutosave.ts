import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

/**
 * Saves `value` shortly after it stops changing. Requests never overlap, so an
 * older save cannot land after a newer one. `flush` saves at once and resolves
 * to whether everything is stored; leaving the page flushes too.
 *
 * `value` is null until the first load. `baseline` marks what is already stored.
 */
export function useAutosave(
  value: string | null,
  save: (value: string) => Promise<unknown>,
  delay = 1500,
) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const latest = useRef(value);
  latest.current = value;
  const saveRef = useRef(save);
  saveRef.current = save;
  const stored = useRef<string | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);

  const isDirty = useCallback(
    () => latest.current !== null && stored.current !== null && latest.current !== stored.current,
    [],
  );

  const flush = useCallback((): Promise<boolean> => {
    if (running.current) return running.current;
    const run = async (): Promise<boolean> => {
      // Loop: more edits may arrive while a save is on its way.
      while (isDirty()) {
        const sending = latest.current!;
        if (mounted.current) setStatus('saving');
        try {
          await saveRef.current(sending);
        } catch {
          if (mounted.current) setStatus('error');
          return false;
        }
        stored.current = sending;
        if (mounted.current) {
          setSavedAt(new Date());
          setStatus('saved');
        }
      }
      return true;
    };
    running.current = run().finally(() => {
      running.current = null;
    });
    return running.current;
  }, [isDirty]);

  const baseline = useCallback((v: string, at: Date | null) => {
    stored.current = v;
    setSavedAt(at);
    setStatus(at ? 'saved' : 'idle');
  }, []);

  useEffect(() => {
    if (!isDirty()) {
      // Undo back to what is stored: nothing left to save.
      setStatus((s) => (s === 'pending' || s === 'error' ? 'saved' : s));
      return;
    }
    setStatus((s) => (s === 'saving' ? s : 'pending'));
    const t = setTimeout(() => void flush(), delay);
    return () => clearTimeout(t);
  }, [value, delay, flush, isDirty]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      void flush();
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [flush, isDirty]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving inside the app: the request still completes after unmount.
      void flush();
    };
  }, [flush]);

  return { status, savedAt, flush, baseline, isDirty };
}
