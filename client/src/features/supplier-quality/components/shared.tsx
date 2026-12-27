// Pieces every supplier-quality screen uses: plain labels for the stored codes,
// status tags in the kit's state colours, the signing dialog, and the loading,
// empty and error states.
import { useState, type ReactNode } from 'react';
import { Button, Input, Modal, Spin } from 'antd';
import { AlertTriangle, DatabaseZap, Inbox } from 'lucide-react';
import { errorText, isNotSetUp, type Signature } from '../api';

// ─── Labels ───────────────────────────────────────────────────────────────────

export const SUPPLIER_TYPE: Record<string, string> = {
  API_MANUFACTURER: 'API manufacturer', EXCIPIENT: 'Excipient supplier', PACKAGING: 'Packaging supplier', CONTRACT_MANUFACTURER: 'Contract manufacturer',
  CONTRACT_LAB: 'Contract laboratory', SERVICE: 'Service provider', DISTRIBUTOR: 'Distributor', OTHER: 'Other',
};
export const RISK_CLASS: Record<string, string> = { CRITICAL: 'Critical', MAJOR: 'Major', MINOR: 'Minor', NONE: 'Not classified' };
export const ASL_STATUS: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', CONDITIONAL: 'Conditional', SUSPENDED: 'Suspended', DISQUALIFIED: 'Disqualified', NOT_LISTED: 'Not listed' };
export const MATERIAL_CATEGORY: Record<string, string> = { API: 'Active ingredient', EXCIPIENT: 'Excipient', PACKAGING: 'Packaging', RAW_MATERIAL: 'Raw material', SERVICE: 'Service', OTHER: 'Other' };
export const CERT_TYPE: Record<string, string> = {
  GMP: 'GMP certificate', WHO_GMP: 'WHO GMP certificate', GDP: 'GDP certificate', ISO_9001: 'ISO 9001', ISO_15378: 'ISO 15378', ISO_13485: 'ISO 13485',
  MANUFACTURING_LICENCE: 'Manufacturing licence', TSE_BSE: 'TSE/BSE statement', CEP: 'Certificate of suitability (CEP)', DMF: 'Drug master file', OTHER: 'Other',
};
export const CERT_STATE: Record<string, string> = { VALID: 'Valid', EXPIRING: 'Expiring', EXPIRED: 'Expired', NO_EXPIRY: 'No expiry date', WITHDRAWN: 'Withdrawn' };
export const AGREEMENT_STATUS: Record<string, string> = { DRAFT: 'Draft', EFFECTIVE: 'Effective', SUPERSEDED: 'Superseded', TERMINATED: 'Terminated' };
export const SITE_TYPE: Record<string, string> = { MANUFACTURING: 'Manufacturing site', WAREHOUSE: 'Warehouse', OFFICE: 'Office', LABORATORY: 'Laboratory', OTHER: 'Other' };
export const QUAL_TYPE: Record<string, string> = { INITIAL: 'Initial qualification', REQUALIFICATION: 'Requalification', FOR_CAUSE: 'For-cause qualification' };
export const QUAL_STATUS: Record<string, string> = { IN_PROGRESS: 'In progress', APPROVED: 'Approved', CONDITIONAL: 'Conditionally approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };
export const STEP_STATUS: Record<string, string> = { PENDING: 'Not started', IN_PROGRESS: 'In progress', DONE: 'Done', NOT_APPLICABLE: 'Not applicable' };
export const SCAR_STATUS: Record<string, string> = { OPEN: 'Awaiting supplier response', RESPONSE_RECEIVED: 'Response under review', VERIFICATION: 'Verifying the action', CLOSED: 'Closed', CANCELLED: 'Cancelled' };
export const SCAR_SOURCE: Record<string, string> = { REJECTION: 'Rejected lot', COMPLAINT: 'Complaint', AUDIT_FINDING: 'Audit finding', OTHER: 'Other' };
export const SEVERITY: Record<string, string> = { CRITICAL: 'Critical', MAJOR: 'Major', MINOR: 'Minor' };
export const SCORE_COMPONENT: Record<string, string> = { quality: 'Lot acceptance', delivery: 'On-time delivery', complaints: 'Complaints', scar: 'Corrective actions', audit: 'Audit findings' };
export const SOURCE: Record<string, string> = { BATCH_RECORDS: 'Counted from batch records', SCAR_RECORDS: 'Counted from corrective action requests', LINKED_AUDITS: 'Counted from linked audits', MANUAL: 'Entered by hand' };
export const RECORD: Record<string, string> = {
  Supplier: 'Supplier', SupplierProfile: 'Profile', SupplierSite: 'Site', SupplierContact: 'Contact', SupplierMaterial: 'Material', SupplierApproval: 'Approved supplier list',
  SupplierQualification: 'Qualification', SupplierQualificationStep: 'Qualification step', SupplierCertificate: 'Certificate', SupplierAgreement: 'Quality agreement',
  SupplierAuditLink: 'Linked audit', SupplierCorrectiveAction: 'Corrective action request', SupplierScorecard: 'Scorecard',
};
export const options = (map: Record<string, string>, skip: string[] = []) => Object.entries(map).filter(([v]) => !skip.includes(v)).map(([value, label]) => ({ value, label }));
/** "IN_REVIEW" → "In review", for a code with no label of its own. */
export const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// ─── Dates ────────────────────────────────────────────────────────────────────

export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
/** Value for an <input type="date">. */
export const dateInput = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
/** "3 d late" / "in 12 d" / "today". */
export const dueWords = (daysLeft: number) => (daysLeft < 0 ? `${-daysLeft} d late` : daysLeft === 0 ? 'Due today' : `In ${daysLeft} d`);

// ─── Tags ─────────────────────────────────────────────────────────────────────
// State colours only: good, warning, bad, and neutral. The word always carries the meaning.

type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'info';
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-800 ring-emerald-200', warn: 'bg-amber-50 text-amber-900 ring-amber-200', bad: 'bg-red-50 text-red-800 ring-red-200',
  neutral: 'bg-gray-100 text-gray-700 ring-gray-200', info: 'bg-blue-50 text-blue-800 ring-blue-200',
};
export function Tag({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span title={title} className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11.5px] font-medium ring-1 ring-inset ${TONE[tone]}`}>{children}</span>;
}
const ASL_TONE: Record<string, Tone> = { APPROVED: 'good', CONDITIONAL: 'warn', PENDING: 'info', SUSPENDED: 'bad', DISQUALIFIED: 'bad', NOT_LISTED: 'neutral' };
export const AslTag = ({ status }: { status: string }) => <Tag tone={ASL_TONE[status] ?? 'neutral'}>{ASL_STATUS[status] ?? pretty(status)}</Tag>;
const RISK_TONE: Record<string, Tone> = { CRITICAL: 'bad', MAJOR: 'warn', MINOR: 'neutral' };
export const RiskTag = ({ risk }: { risk?: string | null }) => (risk ? <Tag tone={RISK_TONE[risk] ?? 'neutral'}>{RISK_CLASS[risk] ?? pretty(risk)}</Tag> : <span className="text-xs text-gray-400">Not classified</span>);
const SCAR_TONE: Record<string, Tone> = { OPEN: 'info', RESPONSE_RECEIVED: 'warn', VERIFICATION: 'warn', CLOSED: 'good', CANCELLED: 'neutral' };
export const ScarTag = ({ status }: { status: string }) => <Tag tone={SCAR_TONE[status] ?? 'neutral'}>{SCAR_STATUS[status] ?? pretty(status)}</Tag>;
const CERT_TONE: Record<string, Tone> = { VALID: 'good', EXPIRING: 'warn', EXPIRED: 'bad', NO_EXPIRY: 'neutral', WITHDRAWN: 'neutral' };
export const CertTag = ({ state }: { state: string }) => <Tag tone={CERT_TONE[state] ?? 'neutral'}>{CERT_STATE[state] ?? pretty(state)}</Tag>;
const QUAL_TONE: Record<string, Tone> = { IN_PROGRESS: 'info', APPROVED: 'good', CONDITIONAL: 'warn', REJECTED: 'bad', CANCELLED: 'neutral' };
export const QualTag = ({ status }: { status: string }) => <Tag tone={QUAL_TONE[status] ?? 'neutral'}>{QUAL_STATUS[status] ?? pretty(status)}</Tag>;
export const SeverityTag = ({ severity }: { severity: string }) => <Tag tone={RISK_TONE[severity] ?? 'neutral'}>{SEVERITY[severity] ?? pretty(severity)}</Tag>;
/** A due date, red with the days when late, amber when close. */
export function DueDate({ date, state, late }: { date?: string | null; state?: string; late?: boolean }) {
  if (!date) return <span className="text-gray-400">—</span>;
  const overdue = late ?? state === 'OVERDUE';
  const soon = state === 'DUE_SOON';
  return <span className={`whitespace-nowrap ${overdue ? 'font-semibold text-red-700' : soon ? 'font-medium text-amber-800' : ''}`}>{fmtDate(date)}{overdue ? ' · overdue' : soon ? ' · due soon' : ''}</span>;
}
const GRADE_TONE: Record<string, Tone> = { A: 'good', B: 'good', C: 'warn', D: 'bad' };
export const ScoreTag = ({ score, grade }: { score: number | null; grade: string | null }) =>
  score === null ? <span className="text-xs text-gray-400">No score</span> : <Tag tone={GRADE_TONE[grade ?? ''] ?? 'neutral'}>{score} · grade {grade}</Tag>;

// ─── States ───────────────────────────────────────────────────────────────────

export const Loading = () => <div className="flex items-center justify-center py-24"><Spin /></div>;

/** Nothing here yet, with the first action when the user may take it. */
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
      <Inbox size={26} className="text-gray-300" />
      <p className="text-sm font-medium text-gray-800">{title}</p>
      {hint && <p className="max-w-md text-[13px] text-gray-500">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** A failed load. When the module's database tables are not there yet it says so, instead of a generic failure. */
export function LoadError({ error, onRetry, what = 'This page' }: { error: unknown; onRetry?: () => void; what?: string }) {
  const notSetUp = isNotSetUp(error);
  return (
    <div role="alert" className="mx-auto my-10 flex max-w-lg flex-col items-center gap-2 rounded-lg border border-gray-200 bg-white px-6 py-8 text-center">
      {notSetUp ? <DatabaseZap size={26} className="text-amber-600" /> : <AlertTriangle size={26} className="text-red-600" />}
      <p className="text-sm font-semibold text-gray-900">{notSetUp ? 'Supplier qualification is not set up yet' : `${what} could not be loaded`}</p>
      <p className="text-[13px] text-gray-600">
        {notSetUp ? 'The database migration for this module has not been applied. Ask your administrator to apply it; nothing is wrong with your account.' : errorText(error)}
      </p>
      {onRetry && <Button size="small" className="mt-2" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** White card with a title row, the building block of the record pages. */
export function Card({ title, aside, children, flush }: { title?: string; aside?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      {(title || aside) && (
        <header className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-2">
          <h2 className="text-[13px] font-semibold text-gray-900">{title}</h2>
          {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
        </header>
      )}
      <div className={flush ? 'overflow-x-auto' : 'p-4'}>{children}</div>
    </section>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-gray-900">{children || <span className="text-gray-400">—</span>}</dd>
    </div>
  );
}

/** Label above a form control. */
export function Labelled({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={`block text-[13px] font-medium text-gray-800 ${className ?? ''}`}>
      {label}
      <div className="mt-1 font-normal">{children}</div>
      {hint && <span className="mt-0.5 block text-[12px] font-normal text-gray-500">{hint}</span>}
    </label>
  );
}

// ─── Signing ──────────────────────────────────────────────────────────────────

/**
 * The one signing dialog: a reason of at least ten characters and the password.
 * `children` are extra inputs the step needs (dates, conditions); `ready` says
 * whether those are complete. Stays open on a refusal and shows the server's reason.
 */
export function SignModal({ title, intro, okText, danger, busy, error, ready = true, children, onSign, onClose }: {
  title: string; intro: ReactNode; okText: string; danger?: boolean; busy: boolean; error?: unknown; ready?: boolean; children?: ReactNode;
  onSign: (s: Signature) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [credential, setCredential] = useState('');
  const ok = ready && reason.trim().length >= 10 && credential.length > 0;
  return (
    <Modal open title={title} okText={okText} okButtonProps={{ danger, disabled: !ok, loading: busy }} onOk={() => onSign({ reason: reason.trim(), credential })} onCancel={onClose} destroyOnHidden maskClosable={false}>
      <div className="space-y-3 pt-1">
        <div className="text-sm text-gray-700">{intro}</div>
        {children}
        <Labelled label="Reason">
          <Input.TextArea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this is being done (at least 10 characters)" maxLength={500} />
        </Labelled>
        <Labelled label="Your password, to sign">
          <Input.Password value={credential} onChange={(e) => setCredential(e.target.value)} autoComplete="current-password" />
        </Labelled>
        {error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{errorText(error)}</p> : null}
        <p className="text-[12px] text-gray-500">This is recorded in the audit trail with your name, the time and the reason.</p>
      </div>
    </Modal>
  );
}
