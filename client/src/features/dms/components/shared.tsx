// Pieces every document-control panel shares: the signing dialog, a dialog that
// asks for a reason, the loading / error / "not set up" / empty states, and tags.
import { useState, type ReactNode } from 'react';
import { Input, Modal, Spin } from 'antd';
import { DatabaseZap, Inbox } from 'lucide-react';
import { errorText, isNotSetUp } from '../api';

export const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const dayTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warn: 'bg-amber-50 text-amber-700 border-amber-200',
  bad: 'bg-red-50 text-red-700 border-red-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  neutral: 'bg-gray-100 text-gray-700 border-gray-200',
};

export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${TONE[tone]}`}>{children}</span>;
}

/** What a panel shows instead of its content while loading, on an error, or before the database is ready. */
export function PanelState({ loading, error, onRetry }: { loading: boolean; error: unknown; onRetry: () => void }) {
  if (loading) return <div className="flex justify-center py-16"><Spin /></div>;
  if (isNotSetUp(error)) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
        <DatabaseZap size={26} className="text-amber-500" />
        <p className="text-sm font-medium text-gray-900">This feature is not set up yet</p>
        <p className="max-w-md text-[13px] text-gray-600">The database migration for document control has not been applied. Ask your administrator to apply it; nothing else on this page is affected.</p>
      </div>
    );
  }
  return (
    <div className="px-4 py-12 text-center text-sm text-gray-700">
      {errorText(error, 'This could not be loaded.')}{' '}
      <button type="button" onClick={onRetry} className="font-medium text-blue-700 hover:underline">Try again</button>
    </div>
  );
}

/** Empty state with the first action. */
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <Inbox size={26} className="text-gray-300" />
      <p className="text-sm font-medium text-gray-900">{title}</p>
      {hint && <p className="max-w-md text-[13px] text-gray-600">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** A titled card, the frame of every panel. */
export function Card({ title, sub, actions, children, flush }: { title?: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="mb-4 overflow-hidden rounded-xl border border-gray-200 bg-white">
      {(title || actions) && (
        <header className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3">
          <div className="min-w-0 flex-1">
            {title && <h3 className="text-sm font-semibold text-gray-900">{title}</h3>}
            {sub && <p className="mt-0.5 text-xs text-gray-500">{sub}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? 'overflow-x-auto' : 'p-5'}>{children}</div>
    </section>
  );
}

export interface Signature { reason: string; credential: string }

/** The one signing dialog: reason (at least 10 characters) and password. */
export function SignDialog({ title, intro, okText, danger, busy, onSign, onClose }: {
  title: string; intro: ReactNode; okText: string; danger?: boolean; busy: boolean; onSign: (s: Signature) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [credential, setCredential] = useState('');
  const ready = reason.trim().length >= 10 && credential.length > 0;
  return (
    <Modal open title={title} okText={okText} okButtonProps={{ danger, disabled: !ready, loading: busy }} onOk={() => onSign({ reason: reason.trim(), credential })} onCancel={onClose} destroyOnHidden centered>
      <div className="space-y-3 pt-1">
        <div className="text-sm text-gray-700">{intro}</div>
        <label className="block text-[13px] font-medium text-gray-800">Reason
          <Input.TextArea className="mt-1" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why you are signing (at least 10 characters)" maxLength={500} />
        </label>
        <label className="block text-[13px] font-medium text-gray-800">Your password, to sign
          <Input.Password className="mt-1" value={credential} onChange={(e) => setCredential(e.target.value)} autoComplete="current-password" />
        </label>
        <p className="text-[12px] text-gray-500">This is recorded in the audit trail with your name, the time and the reason.</p>
      </div>
    </Modal>
  );
}

/** Asks for a reason before a step that is not a signature (reject, cancel, recall). */
export function ReasonDialog({ title, intro, okText, danger, busy, min = 10, label = 'Reason', onOk, onClose }: {
  title: string; intro?: ReactNode; okText: string; danger?: boolean; busy: boolean; min?: number; label?: string; onOk: (reason: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal open title={title} okText={okText} okButtonProps={{ danger, disabled: reason.trim().length < min, loading: busy }} onOk={() => onOk(reason.trim())} onCancel={onClose} destroyOnHidden centered>
      <div className="space-y-3 pt-1">
        {intro && <div className="text-sm text-gray-700">{intro}</div>}
        <label className="block text-[13px] font-medium text-gray-800">{label}
          <Input.TextArea className="mt-1" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={min > 1 ? `At least ${min} characters` : undefined} maxLength={500} />
        </label>
      </div>
    </Modal>
  );
}

/** A labelled form field. */
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="mb-1 block text-[12px] font-medium text-gray-700">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
}
