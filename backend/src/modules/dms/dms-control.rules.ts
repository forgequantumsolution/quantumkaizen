/**
 * DMS document control — the rules, with no database access so they can be
 * unit-tested on their own (tests/unit/dms-document-control.test.ts).
 *
 *  - controlled-copy states and numbering
 *  - which status a version is in, and what is stamped on its printout
 *  - document numbers from a document type
 *  - change-request states
 *  - when a scheduled version becomes effective
 */

// ─────────────────────────── Controlled copies ───────────────────────────

export const COPY_STATUSES = ['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'ISSUED', 'RETRIEVAL_DUE', 'RETRIEVED', 'DESTROYED'] as const;
export type CopyStatus = (typeof COPY_STATUSES)[number];

const COPY_MOVES: Record<CopyStatus, CopyStatus[]> = {
  REQUESTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['ISSUED', 'CANCELLED'],
  ISSUED: ['RETRIEVAL_DUE', 'RETRIEVED', 'DESTROYED'],
  RETRIEVAL_DUE: ['RETRIEVED', 'DESTROYED'],
  REJECTED: [],
  CANCELLED: [],
  RETRIEVED: [],
  DESTROYED: [],
};

export const canMoveCopy = (from: CopyStatus, to: CopyStatus): boolean => COPY_MOVES[from]?.includes(to) ?? false;

/** A copy that is physically out with its holder. */
export const OUTSTANDING_COPY_STATUSES: CopyStatus[] = ['ISSUED', 'RETRIEVAL_DUE'];
export const isCopyOutstanding = (status: string): boolean => (OUTSTANDING_COPY_STATUSES as string[]).includes(status);

/** Outstanding and past the date it had to be back. */
export const isCopyOverdue = (c: { status: string; retrievalDueAt: Date | null }, now: Date = new Date()): boolean =>
  isCopyOutstanding(c.status) && !!c.retrievalDueAt && c.retrievalDueAt.getTime() < now.getTime();

/** Next copy number of a document: one more than the highest ever issued. Numbers are never reused. */
export const nextCopyNumber = (issued: Array<number | null | undefined>): number =>
  issued.reduce<number>((max, n) => (typeof n === 'number' && n > max ? n : max), 0) + 1;

/** Days a holder has to hand back a copy of a version that is no longer in force. */
export const RETRIEVAL_DAYS = 7;

export const retrievalDueDate = (flaggedAt: Date, days: number = RETRIEVAL_DAYS): Date =>
  new Date(flaggedAt.getTime() + days * 86_400_000);

/** Reconciliation of one document: every copy issued is either still out or accounted for. */
export const reconcileCopies = (copies: Array<{ status: string; retrievalDueAt: Date | null }>, now: Date = new Date()) => {
  const count = (s: CopyStatus) => copies.filter((c) => c.status === s).length;
  const issued = copies.filter((c) => ['ISSUED', 'RETRIEVAL_DUE', 'RETRIEVED', 'DESTROYED'].includes(c.status)).length;
  const outstanding = copies.filter((c) => isCopyOutstanding(c.status)).length;
  const retrieved = count('RETRIEVED');
  const destroyed = count('DESTROYED');
  return {
    issued,
    outstanding,
    retrieval_due: count('RETRIEVAL_DUE'),
    overdue: copies.filter((c) => isCopyOverdue(c, now)).length,
    retrieved,
    destroyed,
    pending: count('REQUESTED') + count('APPROVED'),
    // True when every issued copy is either out with a holder or closed: nothing is unaccounted for.
    balanced: issued === outstanding + retrieved + destroyed,
  };
};

// ─────────────────────────── Version status and stamp ───────────────────────────

export type VersionStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'EFFECTIVE' | 'SUPERSEDED' | 'OBSOLETE';

export interface VersionStatusInput {
  /** Status of the document as a whole. */
  docStatus: string;
  /** Running number of the version now in force, if any. */
  currentVersion: number | null;
  version: { version: number; isLocked: boolean; isCurrent: boolean };
}

/**
 * Status of one version. The document carries a single status, so a version's
 * own status is worked out from it: the version in force is effective (obsolete
 * once the document is retired), earlier locked versions are superseded, a
 * locked later version is approved and waiting for its date, an unlocked one is
 * a draft (in review while the document is).
 */
export const versionStatus = ({ docStatus, currentVersion, version }: VersionStatusInput): VersionStatus => {
  if (docStatus === 'RETIRED') return 'OBSOLETE';
  if (version.isCurrent) return docStatus === 'SUPERSEDED' ? 'SUPERSEDED' : 'EFFECTIVE';
  if (!version.isLocked) return docStatus === 'IN_REVIEW' ? 'IN_REVIEW' : 'DRAFT';
  if (currentVersion !== null && version.version < currentVersion) return 'SUPERSEDED';
  return 'APPROVED';
};

export const VERSION_STATUS_WORDS: Record<VersionStatus, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'Draft, in review',
  APPROVED: 'Approved, not yet effective',
  EFFECTIVE: 'Effective',
  SUPERSEDED: 'Superseded',
  OBSOLETE: 'Obsolete',
};

/** The words across the page for a version that must not be used as the procedure in force. */
const DIAGONAL_BY_STATUS: Record<Exclude<VersionStatus, 'EFFECTIVE'>, string> = {
  DRAFT: 'DRAFT - NOT FOR USE',
  IN_REVIEW: 'DRAFT - NOT FOR USE',
  APPROVED: 'NOT YET EFFECTIVE',
  SUPERSEDED: 'SUPERSEDED - DO NOT USE',
  OBSOLETE: 'OBSOLETE - DO NOT USE',
};

export interface StampInput {
  docNumber: string;
  title: string;
  versionLabel: string;
  status: VersionStatus;
  /** Effective date of this version: the date it took effect, or the date it is scheduled for. Null when not known. */
  effectiveDate: Date | null;
  /** The controlled copy being printed, if this is one. */
  copy?: { number: number; holder: string; location?: string | null } | null;
  printedBy: string;
  printedAt: Date;
}

export interface Stamp {
  /** Top of every page. */
  header: string;
  /** Bottom of every page: what kind of copy this is. */
  footer: string;
  /** Across every page. */
  diagonal: string;
  controlled: boolean;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Unambiguous dates for a printed record: 05 Mar 2026, in UTC. */
export const stampDate = (d: Date): string => `${pad2(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export const stampDateTime = (d: Date): string => `${stampDate(d)} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;

/** A controlled copy can only be of the version in force. */
export const canPrintAsControlled = (status: VersionStatus): boolean => status === 'EFFECTIVE';

/**
 * What is stamped on a printout.
 *
 *  - effective version, controlled copy: "Controlled copy no. N - issued to X"
 *  - effective version, anything else:   "Uncontrolled when printed - printed by …"
 *  - draft / superseded / obsolete / not yet effective: the status in words
 *    across the page, and never as a controlled copy.
 */
export const buildStamp = (i: StampInput): Stamp => {
  // A draft has no effective date; an approved version shows the date it is scheduled for;
  // an earlier version's own date is not stored, so it is not invented.
  const effective =
    i.status === 'DRAFT' || i.status === 'IN_REVIEW' ? 'not effective'
      : i.effectiveDate ? stampDate(i.effectiveDate)
        : i.status === 'APPROVED' ? 'not yet effective' : 'not recorded';
  const header = `${i.docNumber} | ${i.title} | Version ${i.versionLabel} | Status: ${VERSION_STATUS_WORDS[i.status]} | Effective: ${effective}`;
  const printed = `printed by ${i.printedBy} on ${stampDateTime(i.printedAt)}`;
  const controlled = !!i.copy && canPrintAsControlled(i.status);

  if (controlled && i.copy) {
    const where = i.copy.location ? ` (${i.copy.location})` : '';
    return {
      header,
      footer: `Controlled copy no. ${i.copy.number} - issued to ${i.copy.holder}${where} - ${printed}`,
      diagonal: `CONTROLLED COPY NO. ${i.copy.number}`,
      controlled: true,
    };
  }
  if (i.status === 'EFFECTIVE') {
    return { header, footer: `Uncontrolled when printed - ${printed}`, diagonal: 'UNCONTROLLED WHEN PRINTED', controlled: false };
  }
  const words = DIAGONAL_BY_STATUS[i.status];
  return { header, footer: `${words} - uncontrolled when printed - ${printed}`, diagonal: words, controlled: false };
};

// ─────────────────────────── Printable formats ───────────────────────────

export type PrintFormat = 'PDF' | 'IMAGE' | 'HTML' | 'ORIGINAL';

/**
 * How a stored version can be handed out. PDFs are stamped on every page;
 * PNG / JPEG images are placed on a stamped page; editor content is printed by
 * the browser with the stamp on every page; anything else (Word, Excel, …)
 * cannot be stamped and is only ever handed out as the original file, marked as
 * not stamped.
 */
export const printFormatFor = (v: { contentType: string; fileMime: string | null; fileName: string | null }): PrintFormat => {
  if (v.contentType !== 'FILE') return 'HTML';
  const mime = (v.fileMime ?? '').toLowerCase();
  const name = (v.fileName ?? '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'PDF';
  if (mime === 'image/png' || mime === 'image/jpeg' || /\.(png|jpe?g)$/.test(name)) return 'IMAGE';
  return 'ORIGINAL';
};

// ─────────────────────────── Numbering from a document type ───────────────────────────

export interface NumberRule { numberPrefix: string; numberPerYear: boolean; numberPad: number }

/** Prefix as used in numbers: upper case, letters, digits and single dashes only. */
export const cleanPrefix = (raw: string): string =>
  raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The number a document of this type gets for a running value: SOP-2026-0007 or QP-012. */
export const formatDocNumber = (rule: NumberRule, seq: number, year: number): string => {
  const n = String(seq).padStart(rule.numberPad, '0');
  const prefix = cleanPrefix(rule.numberPrefix);
  return rule.numberPerYear ? `${prefix}-${year}-${n}` : `${prefix}-${n}`;
};

// ─────────────────────────── Change requests ───────────────────────────

export const DCR_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'IMPLEMENTED'] as const;
export type DcrStatus = (typeof DCR_STATUSES)[number];
export const DCR_CHANGE_TYPES = ['ADMINISTRATIVE', 'MINOR', 'MAJOR', 'REGULATORY', 'CORRECTIVE'] as const;
export type DcrChangeType = (typeof DCR_CHANGE_TYPES)[number];

const DCR_MOVES: Record<DcrStatus, DcrStatus[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  // A rejected request can be corrected and sent again.
  REJECTED: ['SUBMITTED', 'CANCELLED'],
  // Set by the system once every affected document's revision is effective.
  APPROVED: ['IMPLEMENTED'],
  CANCELLED: [],
  IMPLEMENTED: [],
};

export const canMoveDcr = (from: DcrStatus, to: DcrStatus): boolean => DCR_MOVES[from]?.includes(to) ?? false;
export const isDcrEditable = (status: string): boolean => status === 'DRAFT' || status === 'REJECTED';
export const isDcrOpen = (status: string): boolean => ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED'].includes(status);

/** Why a document cannot have a revision opened by a change request; null when it can. */
export const revisionBlocker = (d: { status: string; hasOpenDraft: boolean }): string | null => {
  if (d.status !== 'EFFECTIVE') return 'is not effective';
  if (d.hasOpenDraft) return 'already has a revision in progress';
  return null;
};

/** An approved request is implemented once every affected document's revision is effective. */
export const isDcrImplemented = (items: Array<{ implementedAt: Date | null }>): boolean =>
  items.length > 0 && items.every((i) => !!i.implementedAt);

// ─────────────────────────── Effective date ───────────────────────────

/** True when the chosen effective date is still ahead, so the version has to wait for it. */
export const isFutureEffective = (effectiveAt: Date | null | undefined, now: Date = new Date()): boolean =>
  !!effectiveAt && effectiveAt.getTime() > now.getTime();

/**
 * Scheduled versions whose date has come, oldest first, so that two versions of
 * the same document take effect in order and the later one ends up in force.
 */
export const dueEffectivities = <T extends { status: string; effectiveAt: Date }>(rows: T[], now: Date = new Date()): T[] =>
  rows
    .filter((r) => r.status === 'SCHEDULED' && r.effectiveAt.getTime() <= now.getTime())
    .sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime());

/** Next periodic review: the review period counted from the effective date. */
export const reviewDueFrom = (effectiveAt: Date, reviewPeriodDays: number): Date =>
  new Date(effectiveAt.getTime() + reviewPeriodDays * 86_400_000);
