/** Small building blocks shared by the builder's side panel. */
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Block({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="py-4 border-b border-gray-100 last:border-0">
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      {hint && <p className="text-xs text-gray-600 mt-0.5">{hint}</p>}
      <div className="mt-2.5 space-y-2">{children}</div>
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="text-xs font-medium text-gray-700 mb-1 block">{label}</span>
      {children}
    </div>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center gap-3 text-left rounded-lg px-1 py-1 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
    >
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-gray-800">{label}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
      <span
        className={cn('w-9 h-5 rounded-full p-0.5 shrink-0 transition-colors', checked ? 'bg-gold-500' : 'bg-gray-300')}
      >
        <span
          className={cn(
            'block w-4 h-4 rounded-full bg-white shadow-sm transition-transform',
            checked && 'translate-x-4',
          )}
        />
      </span>
    </button>
  );
}

export function AddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 py-2 text-sm font-medium text-gray-600 hover:border-gold-400 hover:text-gold-700 hover:bg-gold-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
    >
      <Plus size={14} />
      {label}
    </button>
  );
}

export function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'w-7 h-7 rounded-md flex items-center justify-center text-gray-500 transition-colors shrink-0 disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500',
        danger ? 'hover:text-red-600 hover:bg-red-50' : 'hover:text-gray-900 hover:bg-gray-100',
      )}
    >
      {children}
    </button>
  );
}

/** A list reordered by dragging, or with the up and down buttons. */
export function SortableList<T>({
  items,
  nameOf,
  keyOf,
  onMove,
  onRemove,
  children,
}: {
  items: T[];
  nameOf: (item: T) => string;
  keyOf: (item: T, index: number) => string;
  onMove: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
  children: (item: T, index: number) => ReactNode;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // Only the grip starts a drag, so text in the row can still be selected.
  const [armed, setArmed] = useState<number | null>(null);
  const end = () => {
    setDrag(null);
    setOver(null);
    setArmed(null);
  };
  const many = items.length > 1;
  return (
    <ul className="space-y-1.5">
      {items.map((item, i) => (
        <li
          key={keyOf(item, i)}
          draggable={armed === i}
          onDragStart={(e) => {
            setDrag(i);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(i));
          }}
          onDragOver={(e) => {
            if (drag === null) return;
            e.preventDefault();
            setOver(i);
          }}
          onDrop={(e) => {
            if (drag === null) return;
            e.preventDefault();
            onMove(drag, i);
            end();
          }}
          onDragEnd={end}
          className={cn(
            'flex items-start gap-1 rounded-lg border bg-white p-2',
            over === i && drag !== null && drag !== i ? 'border-gold-500' : 'border-gray-200',
            drag === i && 'opacity-50',
          )}
        >
          {many && (
            <span
              aria-hidden
              onPointerDown={() => setArmed(i)}
              onPointerUp={() => setArmed(null)}
              className="pt-1 text-gray-400 cursor-grab"
            >
              <GripVertical size={14} />
            </span>
          )}
          <div className="flex-1 min-w-0">{children(item, i)}</div>
          <div className="flex shrink-0">
            {many && (
              <>
                <IconButton label={`Move ${nameOf(item)} up`} disabled={i === 0} onClick={() => onMove(i, i - 1)}>
                  <ChevronUp size={14} />
                </IconButton>
                <IconButton
                  label={`Move ${nameOf(item)} down`}
                  disabled={i === items.length - 1}
                  onClick={() => onMove(i, i + 1)}
                >
                  <ChevronDown size={14} />
                </IconButton>
              </>
            )}
            {onRemove && (
              <IconButton label={`Remove ${nameOf(item)}`} danger onClick={() => onRemove(i)}>
                <Trash2 size={14} />
              </IconButton>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
