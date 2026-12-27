/**
 * Binding of an electronic signature to the content it signed
 * (21 CFR 11.70, Annex 11 §14).
 *
 * When a signature is recorded, the signed record is read back from the
 * database (inside the same transaction when there is one, so it is the state
 * the signature applies to), put into a canonical form and hashed with SHA-256
 * together with the record identity and the meaning. The hash is stored on the
 * signature (`ESignature.recordHash`, prefixed `sha256:`).
 *
 * `verifySignatureBinding` repeats the calculation on the record as it is now
 * and says whether it still matches. A record that legitimately moved on after
 * the signature (a later step, a later signature) reports CHANGED: the answer
 * is a fact about the content, and the audit trail says what changed and why.
 */
import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { prismaBase } from './prisma';

type Db = Prisma.TransactionClient | PrismaClient;

export const HASH_PREFIX = 'sha256:';

/**
 * Canonical JSON: object keys sorted, dates as ISO strings, decimals and big
 * integers as strings, binary content as its SHA-256, `undefined` dropped.
 * The same record always yields the same text, whatever order its columns
 * came back in.
 */
export const canonicalJson = (value: unknown): string => {
  const norm = (v: unknown): unknown => {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Uint8Array) return `bytes:${createHash('sha256').update(v).digest('hex')}`;
    if (Array.isArray(v)) return v.map(norm);
    if (typeof v === 'object') {
      const o = v as Record<string, unknown> & { toJSON?: () => unknown };
      // Prisma.Decimal and similar value objects.
      if (typeof o.toJSON === 'function' && Object.getPrototypeOf(o) !== Object.prototype) return norm(o.toJSON());
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = norm(o[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(value));
};

export interface SignedContent {
  entityType: string;
  entityId: string;
  meaning: string;
  snapshot: unknown;
}

/** SHA-256 over the canonical form of what was signed. */
export const contentHash = (c: SignedContent): string =>
  HASH_PREFIX +
  createHash('sha256')
    .update(canonicalJson({ v: 1, entityType: c.entityType, entityId: c.entityId, meaning: c.meaning, snapshot: c.snapshot }))
    .digest('hex');

/** Records whose key is not `id`. */
const KEY_FIELD: Record<string, string> = { ModuleSetting: 'moduleKey' };

/**
 * Child rows that are part of what is signed, by record type. A calibration is
 * signed with its readings; without them the hash would not notice a changed
 * reading.
 */
const INCLUDE: Record<string, Record<string, unknown>> = {
  CalibrationEvent: { readings: { orderBy: { sequence: 'asc' } } },
  // A quality-event record is signed with where it stands in its workflow.
  Ticket: { flows: { select: { id: true, isCompleted: true, isRejected: true, currentStages: { select: { id: true, name: true }, orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } } },
  // A document is signed with its issued (locked) versions: text, file and labels.
  Document: { versions: { where: { isLocked: true }, orderBy: { version: 'asc' } } },
};

const delegateOf = (db: Db, entityType: string): { findUnique: (args: unknown) => Promise<unknown> } | null => {
  const name = entityType.charAt(0).toLowerCase() + entityType.slice(1);
  const d = (db as unknown as Record<string, unknown>)[name] as { findUnique?: unknown } | undefined;
  return d && typeof d.findUnique === 'function' ? (d as { findUnique: (args: unknown) => Promise<unknown> }) : null;
};

/**
 * The signed record as stored now. `undefined` when the record type is not a
 * table of this application or the row does not exist: such a signature is
 * recorded without a content hash (NOT_BOUND on verification), never refused.
 */
export const loadRecordSnapshot = async (db: Db, entityType: string, entityId: string): Promise<unknown | undefined> => {
  const delegate = delegateOf(db, entityType);
  if (!delegate) return undefined;
  try {
    const row = await delegate.findUnique({
      where: { [KEY_FIELD[entityType] ?? 'id']: entityId },
      ...(INCLUDE[entityType] ? { include: INCLUDE[entityType] } : {}),
    });
    return row ?? undefined;
  } catch {
    return undefined;
  }
};

/** Hash of the record as stored now, or null when it cannot be bound. */
export const hashRecordNow = async (db: Db, entityType: string, entityId: string, meaning: string): Promise<string | null> => {
  const snapshot = await loadRecordSnapshot(db, entityType, entityId);
  return snapshot === undefined ? null : contentHash({ entityType, entityId, meaning, snapshot });
};

export type BindingStatus = 'UNCHANGED' | 'CHANGED' | 'NOT_BOUND' | 'RECORD_NOT_FOUND' | 'SIGNATURE_NOT_FOUND';

export interface BindingResult {
  signature_id: string;
  status: BindingStatus;
  entity_type?: string;
  entity_id?: string;
  meaning?: string;
  signed_by?: string;
  signed_at?: Date;
  /** Plain words for the screen and for a report. */
  detail: string;
}

/** Pure comparison, unit-tested. */
export const compareBinding = (stored: string | null, current: string | null | undefined): BindingStatus => {
  if (!stored || !stored.startsWith(HASH_PREFIX)) return 'NOT_BOUND';
  if (current === undefined || current === null) return 'RECORD_NOT_FOUND';
  return stored === current ? 'UNCHANGED' : 'CHANGED';
};

const DETAIL: Record<BindingStatus, string> = {
  UNCHANGED: 'The record is exactly as it was when it was signed.',
  CHANGED: 'The record has changed since this signature. The audit trail of the record shows what changed, when and why.',
  NOT_BOUND: 'This signature was recorded without a content hash (made before content binding, or on a record type that cannot be read back).',
  RECORD_NOT_FOUND: 'The signed record can no longer be read.',
  SIGNATURE_NOT_FOUND: 'No such signature.',
};

/** Does the signed record still have the content this signature was made on? */
export const verifySignatureBinding = async (signatureId: string, db: Db = prismaBase): Promise<BindingResult> => {
  const sig = await db.eSignature.findUnique({ where: { id: signatureId } });
  if (!sig) return { signature_id: signatureId, status: 'SIGNATURE_NOT_FOUND', detail: DETAIL.SIGNATURE_NOT_FOUND };
  const bound = !!sig.recordHash && sig.recordHash.startsWith(HASH_PREFIX);
  const current = bound ? await hashRecordNow(db, sig.entityType, sig.entityId, sig.meaning) : null;
  const status = compareBinding(sig.recordHash, current);
  return {
    signature_id: sig.id, status, entity_type: sig.entityType, entity_id: sig.entityId, meaning: sig.meaning,
    signed_by: sig.userName, signed_at: sig.signedAt, detail: DETAIL[status],
  };
};

/** Every signature of one record, each with its binding status. */
export const verifyRecordSignatures = async (entityType: string, entityId: string, db: Db = prismaBase): Promise<BindingResult[]> => {
  const sigs = await db.eSignature.findMany({ where: { entityType, entityId }, orderBy: { signedAt: 'asc' }, select: { id: true } });
  const out: BindingResult[] = [];
  for (const s of sigs) out.push(await verifySignatureBinding(s.id, db));
  return out;
};
