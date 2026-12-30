import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  options: readonly SelectOption[];
  value?: string;
  /** Shaped like a native change event, so callers read `e.target.value`. */
  onChange?: (e: { target: { value: string } }) => void;
  label?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

/** Lists longer than this get a search box. */
const SEARCH_FROM = 9;
const MENU_MAX = 288;
const GAP = 4;

/** Tailwind dropdown. The list is drawn in a portal so dialogs and scroll areas never cut it off. */
const Select = forwardRef<HTMLButtonElement, SelectProps>(
  (
    { options, value = '', onChange, label, error, placeholder = 'Select…', disabled, required, id, className, 'aria-label': ariaLabel },
    ref,
  ) => {
    const autoId = useId();
    const triggerId = id ?? autoId;
    const listId = `${autoId}-list`;
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const search = useRef<HTMLInputElement>(null);
    const typed = useRef({ text: '', at: 0 });
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
    useImperativeHandle(ref, () => trigger.current as HTMLButtonElement);

    const searchable = options.length >= SEARCH_FROM;
    const selected = options.find((o) => o.value === value);
    const shown = useMemo(() => {
      const q = query.trim().toLowerCase();
      return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
    }, [options, query]);

    const show = () => {
      if (disabled) return;
      setQuery('');
      setActive(Math.max(0, options.findIndex((o) => o.value === value)));
      setOpen(true);
    };
    const close = (refocus = true) => {
      setOpen(false);
      if (refocus) trigger.current?.focus();
    };
    const choose = (option?: SelectOption) => {
      if (!option) return;
      close();
      if (option.value !== value) onChange?.({ target: { value: option.value } });
    };

    // Keep the list attached to the field, above it when there is more room there.
    useLayoutEffect(() => {
      if (!open) return;
      const place = () => {
        const box = trigger.current?.getBoundingClientRect();
        if (!box) return;
        const below = window.innerHeight - box.bottom - GAP * 2;
        const above = box.top - GAP * 2;
        const up = below < Math.min(MENU_MAX, options.length * 34 + 60) && above > below;
        setPosition({
          left: box.left,
          width: box.width,
          maxHeight: Math.min(MENU_MAX, up ? above : below),
          ...(up ? { bottom: window.innerHeight - box.top + GAP } : { top: box.bottom + GAP }),
        });
      };
      place();
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place, true);
      return () => {
        window.removeEventListener('resize', place);
        window.removeEventListener('scroll', place, true);
      };
    }, [open, options.length]);

    useEffect(() => {
      if (!open) return;
      search.current?.focus({ preventScroll: true });
      const outside = (e: PointerEvent) => {
        const target = e.target as Node;
        if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
      };
      document.addEventListener('pointerdown', outside, true);
      return () => document.removeEventListener('pointerdown', outside, true);
    }, [open]);

    useEffect(() => {
      if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
    }, [open, active, listId]);

    /** Jump to the option starting with what was just typed. */
    const typeAhead = (key: string) => {
      const now = Date.now();
      const text = (now - typed.current.at < 700 ? typed.current.text : '') + key.toLowerCase();
      typed.current = { text, at: now };
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
      if (hit >= 0) setActive(hit);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const inSearch = e.target === search.current;
      if (!open) {
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
          e.preventDefault();
          show();
        }
        return;
      }
      const last = shown.length - 1;
      if (e.key === 'Tab') return close();
      if (e.key === 'ArrowDown') setActive((i) => Math.min(last, i + 1));
      else if (e.key === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
      else if (e.key === 'Home' && !inSearch) setActive(0);
      else if (e.key === 'End' && !inSearch) setActive(last);
      else if (e.key === 'Enter' || (e.key === ' ' && !inSearch)) choose(shown[active]);
      else if (e.key === 'Escape') close();
      else {
        if (!inSearch && e.key.length === 1 && !e.metaKey && !e.ctrlKey) typeAhead(e.key);
        return;
      }
      // Handled here: Escape must not also close the dialog behind the list.
      e.preventDefault();
      e.stopPropagation();
    };

    const activeId = open && shown[active] ? `${listId}-${active}` : undefined;

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={triggerId} className={cn('label', required && 'label-required')}>
            {label}
          </label>
        )}
        <button
          ref={trigger}
          id={triggerId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={activeId}
          aria-label={ariaLabel ?? label}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          disabled={disabled}
          onClick={() => (open ? close() : show())}
          onKeyDown={onKeyDown}
          className={cn('input-base items-center justify-between gap-2 text-left', error && 'input-error', className)}
        >
          <span className={cn('min-w-0 flex-1 truncate', !selected && 'text-gray-400')}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronDown
            size={14}
            aria-hidden
            className={cn('shrink-0 text-gray-400 transition-transform duration-150', open && 'rotate-180')}
          />
        </button>
        {error && <p className="mt-1.5 text-xs font-medium text-red-600 animate-slide-down">{error}</p>}

        {open &&
          createPortal(
            <div
              ref={menu}
              style={position}
              onKeyDown={onKeyDown}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[1200] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg"
            >
              {searchable && (
                <div className="flex shrink-0 items-center gap-2 border-b border-gray-100 px-3">
                  <Search size={14} aria-hidden className="shrink-0 text-gray-400" />
                  <input
                    ref={search}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActive(0);
                    }}
                    placeholder="Search"
                    aria-label="Search options"
                    aria-controls={listId}
                    aria-activedescendant={activeId}
                    className="h-9 w-full bg-transparent text-[13px] text-gray-900 outline-none placeholder:text-gray-400"
                  />
                </div>
              )}
              <ul id={listId} role="listbox" aria-label={ariaLabel ?? label ?? 'Options'} className="min-h-0 flex-1 overflow-y-auto p-1">
                {shown.map((o, i) => {
                  const isSelected = o.value === value;
                  return (
                    <li
                      key={o.value}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={isSelected}
                      // Keeps focus on the field while the mouse picks an option.
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => active !== i && setActive(i)}
                      onClick={() => choose(o)}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-gray-700',
                        i === active && 'bg-gray-100 text-gray-900',
                        isSelected && 'bg-gold/10 font-medium text-gray-900',
                        isSelected && i === active && 'bg-gold/20',
                      )}
                    >
                      <span className="min-w-0 break-words">{o.label}</span>
                      {isSelected && <Check size={14} aria-hidden className="shrink-0 text-gold" />}
                    </li>
                  );
                })}
                {shown.length === 0 && (
                  <li role="presentation" className="px-2.5 py-3 text-center text-[13px] text-gray-500">
                    {query ? 'No match' : 'Nothing to choose from'}
                  </li>
                )}
              </ul>
            </div>,
            document.body,
          )}
      </div>
    );
  },
);

Select.displayName = 'Select';
export default Select;
