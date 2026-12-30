/**
 * LIMS — Sample lifecycle (W3). Samples are registered with a barcode and an
 * unbroken, append-only chain of custody; aliquots are drawn into storage. The
 * status moves REGISTERED → IN_TESTING → IN_REVIEW → RELEASED / REJECTED.
 */
import { Prisma, type CustodyAction, type SampleStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, HttpError, NotFound } from '../../lib/httpError';
import { writeTrail } from '../audit/compliance.service';
import { nextNumber, refuse } from '../../lib/lims-kit';
import { markBatchUnderTest, resolveBatchForSample } from '../batch/batch.service';
import type { ReceiveSampleInput } from './sample.schema';
import type {
  AddAliquotInput,
  AddCustodyInput,
  ListSampleQuery,
  ListStorageQuery,
  RegisterSampleInput,
  StorageUpsertInput,
  TransitionSampleInput,
  UpdateSampleInput,
} from './sample.schema';

// ─── Storage locations ──────────────────────────────────────────────────────

const nextStorageCode = async () => `STO-${String((await prisma.storageLocation.count()) + 1).padStart(3, '0')}`;

const serializeStorage = (s: Prisma.StorageLocationGetPayload<object>) => ({
  id: s.id, code: s.code, name: s.name, type: s.type, temp_zone: s.tempZone,
  location: s.location, is_active: s.isActive, created_at: s.createdAt, updated_at: s.updatedAt,
});

export const listStorage = async (q: ListStorageQuery) => {
  const where: Prisma.StorageLocationWhereInput = { isDeleted: false };
  if (q.is_active !== undefined) where.isActive = q.is_active;
  if (q.search) where.OR = [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }];
  const rows = await prisma.storageLocation.findMany({ where, orderBy: { code: 'asc' } });
  return { data: rows.map(serializeStorage) };
};
export const createStorage = async (input: StorageUpsertInput, userId?: string) => {
  const code = await nextStorageCode();
  const r = await prisma.storageLocation.create({ data: { code, name: input.name, type: input.type ?? null, tempZone: input.temp_zone ?? null, location: input.location ?? null, isActive: input.is_active ?? true, createdById: userId ?? null } });
  await writeTrail({ entityType: 'StorageLocation', entityId: r.id, action: 'CREATE', newValue: code }, userId);
  return serializeStorage(r);
};
export const updateStorage = async (id: string, input: StorageUpsertInput, userId?: string) => {
  const e = await prisma.storageLocation.findFirst({ where: { id, isDeleted: false } });
  if (!e) throw NotFound('Storage location not found');
  const r = await prisma.storageLocation.update({ where: { id }, data: { name: input.name, type: input.type ?? null, tempZone: input.temp_zone ?? null, location: input.location ?? null, isActive: input.is_active ?? e.isActive } });
  await writeTrail({ entityType: 'StorageLocation', entityId: id, action: 'UPDATE' }, userId);
  return serializeStorage(r);
};
export const deleteStorage = async (id: string, userId?: string) => {
  const e = await prisma.storageLocation.findFirst({ where: { id, isDeleted: false } });
  if (!e) throw NotFound('Storage location not found');
  await prisma.storageLocation.update({ where: { id }, data: { isDeleted: true, isActive: false } });
  await writeTrail({ entityType: 'StorageLocation', entityId: id, action: 'DELETE' }, userId);
};

// ─── Samples ────────────────────────────────────────────────────────────────

// `year` is kept for the callers; the series is always the current year's.
const nextSampleNumber = (_year: number) =>
  nextNumber('SMP', { perYear: true, existing: async (p) => (await prisma.sample.findMany({ where: { sampleNumber: { startsWith: p } }, select: { sampleNumber: true } })).map((s) => s.sampleNumber) });

type SampleRow = Prisma.SampleGetPayload<{ include: { custodyEvents: true; aliquots: true } }>;

const storageNames = async (ids: (string | null)[]) => {
  const u = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = u.length ? await prisma.storageLocation.findMany({ where: { id: { in: u } }, select: { id: true, name: true, code: true } }) : [];
  return new Map(rows.map((r) => [r.id, `${r.code} — ${r.name}`]));
};

const serializeSample = async (s: SampleRow, full = false) => {
  const base = {
    id: s.id, sample_number: s.sampleNumber, barcode: s.barcode, product_name: s.productName, product_id: s.productId,
    batch_no: s.batchNo, batch_id: s.batchId, sample_type: s.sampleType, source_site: s.sourceSite, specification_id: s.specificationId,
    quantity: s.quantity, unit: s.unit, collected_at: s.collectedAt, received_at: s.receivedAt,
    status: s.status, lab_id: s.labId, current_location_id: s.currentLocationId, priority: s.priority,
    customer_id: s.customerId, supplier_id: s.supplierId, sampling_point_id: s.samplingPointId,
    ar_number: s.arNumber, due_at: s.dueAt, disposition: s.disposition,
    receipt_status: s.receiptStatus, receipt_at: s.receiptAt, receipt_remarks: s.receiptRemarks, receipt_temp_c: s.receiptTempC,
    receipt_checklist: s.receiptChecklist ?? null,
    sampling_plan: s.samplingPlan, containers_total: s.containersTotal, containers_sampled: s.containersSampled,
    remarks: s.remarks, aliquot_count: s.aliquots.length, created_at: s.createdAt, updated_at: s.updatedAt,
  };
  if (!full) return base;
  const names = await storageNames([s.currentLocationId, ...s.aliquots.map((a) => a.storageLocationId), ...s.custodyEvents.flatMap((c) => [c.fromLocationId, c.toLocationId])]);
  const [spec, lab, customer, supplier, samplingPoint] = await Promise.all([
    s.specificationId ? prisma.specification.findUnique({ where: { id: s.specificationId }, select: { code: true, productName: true } }) : null,
    s.labId ? prisma.lab.findUnique({ where: { id: s.labId }, select: { name: true } }) : null,
    s.customerId ? prisma.customer.findUnique({ where: { id: s.customerId }, select: { name: true } }) : null,
    s.supplierId ? prisma.supplier.findUnique({ where: { id: s.supplierId }, select: { name: true } }) : null,
    s.samplingPointId ? prisma.samplingPoint.findUnique({ where: { id: s.samplingPointId }, select: { code: true, name: true } }) : null,
  ]);
  return {
    ...base,
    current_location_name: s.currentLocationId ? names.get(s.currentLocationId) ?? null : null,
    specification_label: spec ? `${spec.code} — ${spec.productName}` : null,
    lab_name: lab?.name ?? null,
    customer_name: customer?.name ?? null,
    supplier_name: supplier?.name ?? null,
    sampling_point_name: samplingPoint ? `${samplingPoint.code} — ${samplingPoint.name}` : null,
    custody_events: [...s.custodyEvents].sort((a, b) => +b.occurredAt - +a.occurredAt).map((c) => ({
      id: c.id, action: c.action, from_location_name: c.fromLocationId ? names.get(c.fromLocationId) ?? null : null,
      to_location_name: c.toLocationId ? names.get(c.toLocationId) ?? null : null, handler_name: c.handlerName,
      occurred_at: c.occurredAt, remarks: c.remarks,
    })),
    aliquots: [...s.aliquots].sort((a, b) => +a.createdAt - +b.createdAt).map((a) => ({
      id: a.id, code: a.code, storage_location_name: a.storageLocationId ? names.get(a.storageLocationId) ?? null : null,
      temp_zone: a.tempZone, quantity: a.quantity, unit: a.unit, expiry_at: a.expiryAt, status: a.status, created_at: a.createdAt,
    })),
  };
};

export const listSamples = async (q: ListSampleQuery) => {
  const where: Prisma.SampleWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.lab_id) where.labId = q.lab_id;
  if (q.search) where.OR = [
    { sampleNumber: { contains: q.search, mode: 'insensitive' } },
    { barcode: { contains: q.search, mode: 'insensitive' } },
    { productName: { contains: q.search, mode: 'insensitive' } },
    { batchNo: { contains: q.search, mode: 'insensitive' } },
    { arNumber: { contains: q.search, mode: 'insensitive' } },
  ];
  // The id settles ties, so no row repeats or goes missing between pages.
  const orderBy: Prisma.SampleOrderByWithRelationInput[] = [
    q.sort_by === 'sample_number' ? { sampleNumber: q.sort_dir }
      : q.sort_by === 'due_at' ? { dueAt: { sort: q.sort_dir, nulls: 'last' } }
        : { createdAt: q.sort_dir },
    { id: 'desc' },
  ];
  const [total, rows] = await Promise.all([
    prisma.sample.count({ where }),
    prisma.sample.findMany({ where, include: { custodyEvents: true, aliquots: true }, orderBy, skip: (q.page - 1) * q.page_size, take: q.page_size }),
  ]);
  const data = await Promise.all(rows.map((r) => serializeSample(r)));
  return { data, total, page: q.page, page_size: q.page_size };
};

const getRow = async (id: string): Promise<SampleRow> => {
  const s = await prisma.sample.findFirst({ where: { id, isDeleted: false }, include: { custodyEvents: true, aliquots: true } });
  if (!s) throw NotFound('Sample not found');
  return s;
};

export const getSample = async (id: string) => serializeSample(await getRow(id), true);

// ── A.R. number, sampling plan, due date ─────────────────────────────────────
/** RM / PM / IP / FP / ST / GN: the middle part of the analytical reference number. */
const arTypeCode = (materialType?: string | null, sampleType?: string | null): string => {
  if (materialType === 'RM' || materialType === 'PM' || materialType === 'FP') return materialType;
  if (materialType === 'IPC') return 'IP';
  const t = (sampleType ?? '').toLowerCase();
  if (t.includes('raw')) return 'RM';
  if (t.includes('pack')) return 'PM';
  if (t.includes('process')) return 'IP';
  if (t.includes('finish')) return 'FP';
  if (t.includes('stab')) return 'ST';
  return 'GN';
};

/**
 * Containers to sample out of `total` received.
 *  ROOT_N_PLUS_1  √n + 1, rounded up (the usual plan for raw-material containers)
 *  ALL            every container
 *  FIXED          the number given
 */
export const containersToSample = (plan?: string | null, total?: number | null, fixed?: number | null): number | null => {
  if (!plan) return fixed ?? null;
  if (!total) throw refuse('CONTAINERS_REQUIRED', 'Enter how many containers were received to apply the sampling plan.');
  if (plan === 'ALL') return total;
  if (plan === 'FIXED') {
    if (!fixed) throw refuse('CONTAINERS_SAMPLED_REQUIRED', 'Enter how many containers are sampled.');
    if (fixed > total) throw refuse('CONTAINERS_SAMPLED_TOO_MANY', 'Containers sampled cannot exceed containers received.');
    return fixed;
  }
  return Math.min(total, Math.ceil(Math.sqrt(total)) + 1);
};

/** Turnaround by priority, in days from receipt. */
const TURNAROUND_DAYS: Record<string, number> = { urgent: 2, high: 4, normal: 7, low: 10 };
const dueDate = (priority: string | null | undefined, from: Date): Date =>
  new Date(from.getTime() + (TURNAROUND_DAYS[(priority ?? 'normal').toLowerCase()] ?? 7) * 86_400_000);

// ── Receipt in QC ────────────────────────────────────────────────────────────
export const RECEIPT_CHECKS: Array<[string, string]> = [
  ['container', 'Container intact, no damage or leakage'],
  ['seal', 'Seal / tamper-evident closure intact'],
  ['label', 'Label legible and matches the request (name, batch, quantity)'],
  ['quantity', 'Quantity sufficient for full testing and a reserve'],
  ['storage', 'Received within the required storage condition'],
  ['documents', 'Sampling record / request received with the sample'],
];

/**
 * Receipt of a sample in QC. Accepting needs every check to pass; accepting with
 * remarks or rejecting needs the remarks. A rejected sample cannot be tested.
 */
export const receiveSample = async (id: string, input: ReceiveSampleInput, userId?: string) => {
  const s = await getRow(id);
  if (s.receiptStatus) throw refuse('ALREADY_RECEIVED', `Receipt is already recorded (${s.receiptStatus.toLowerCase().replace(/_/g, ' ')}).`);
  if (s.status !== 'REGISTERED') throw refuse('SAMPLE_NOT_AT_RECEIPT', 'Receipt can only be recorded before testing starts.');
  const answers = new Map(input.checklist.map((c) => [c.key, c.ok]));
  const checklist = RECEIPT_CHECKS.map(([key, label]) => {
    if (!answers.has(key)) throw refuse('CHECKLIST_INCOMPLETE', `Answer the check: ${label}.`);
    return { key, label, ok: answers.get(key)! };
  });
  const failed = checklist.filter((c) => !c.ok);
  const remarks = (input.remarks ?? '').trim();
  if (input.decision === 'ACCEPTED' && failed.length) throw refuse('CHECKS_FAILED', `${failed.length} check${failed.length === 1 ? '' : 's'} failed. Accept with remarks or reject the sample.`);
  if (input.decision !== 'ACCEPTED' && remarks.length < 10) throw refuse('REMARKS_REQUIRED', 'Give remarks of at least 10 characters.');
  const rejected = input.decision === 'REJECTED';
  const now = new Date();
  await prisma.sample.update({
    where: { id },
    data: {
      receiptStatus: input.decision, receiptChecklist: checklist, receiptRemarks: remarks || null, receiptTempC: input.temperature_c ?? null,
      receiptById: userId ?? null, receiptAt: now, receivedAt: s.receivedAt ?? now,
      ...(rejected ? { status: 'CANCELLED' as SampleStatus } : {}),
      custodyEvents: { create: { action: 'RECEIVED', toLocationId: s.currentLocationId, handledById: userId ?? null, remarks: `Receipt in QC: ${input.decision.toLowerCase().replace(/_/g, ' ')}${remarks ? ` — ${remarks}` : ''}` } },
    },
  });
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'TRANSITION', field: 'receiptStatus', newValue: input.decision, reason: remarks || undefined }, userId);
  return getSample(id);
};

export const registerSample = async (input: RegisterSampleInput, userId?: string) => {
  const year = new Date().getFullYear();
  const sampleNumber = await nextSampleNumber(year);
  // When linked to a Product master, denormalise its name so lists/labels stay
  // consistent even if the free-text field was left blank or stale.
  const product = input.product_id
    ? await prisma.product.findFirst({ where: { id: input.product_id, isDeleted: false }, select: { name: true } })
    : null;
  if (input.product_id && !product) throw BadRequest('Linked product not found');
  const batch = input.batch_id ? await resolveBatchForSample(input.batch_id, input.product_id, input.sample_type) : null;
  const typeRow = input.product_id ? await prisma.product.findUnique({ where: { id: input.product_id }, select: { materialType: true } }) : null;
  const arNumber = await nextNumber(`AR/${arTypeCode(typeRow?.materialType, input.sample_type)}`, { perYear: true, sep: '/' });
  const containersSampled = containersToSample(input.sampling_plan, input.containers_total, input.containers_sampled);
  const created = await prisma.sample.create({
    data: {
      sampleNumber,
      arNumber,
      samplingPlan: input.sampling_plan ?? null,
      containersTotal: input.containers_total ?? null,
      containersSampled,
      dueAt: dueDate(input.priority, input.received_at ? new Date(input.received_at) : new Date()),
      barcode: sampleNumber,
      productName: product?.name ?? input.product_name,
      productId: input.product_id ?? null,
      customerId: input.customer_id ?? null,
      supplierId: input.supplier_id ?? null,
      samplingPointId: input.sampling_point_id ?? null,
      batchId: batch?.id ?? null,
      batchNo: batch?.batchNo ?? input.batch_no ?? null,
      sampleType: input.sample_type ?? null,
      sourceSite: input.source_site ?? null,
      specificationId: input.specification_id ?? null,
      quantity: input.quantity ?? null,
      unit: input.unit ?? null,
      collectedAt: input.collected_at ? new Date(input.collected_at) : null,
      receivedAt: input.received_at ? new Date(input.received_at) : null,
      labId: input.lab_id ?? null,
      currentLocationId: input.current_location_id ?? null,
      priority: input.priority ?? null,
      remarks: input.remarks ?? null,
      createdById: userId ?? null,
      custodyEvents: {
        create: {
          action: 'REGISTERED',
          toLocationId: input.current_location_id ?? null,
          handledById: userId ?? null,
          remarks: 'Sample registered',
        },
      },
    },
  });
  if (batch) await markBatchUnderTest(batch.id);
  await writeTrail({ entityType: 'Sample', entityId: created.id, action: 'CREATE', newValue: sampleNumber }, userId);
  return getSample(created.id);
};

export const updateSample = async (id: string, input: UpdateSampleInput, userId?: string) => {
  const e = await getRow(id);
  if (e.status === 'RELEASED' || e.status === 'REJECTED') throw BadRequest('Released/rejected samples cannot be edited');
  const product = input.product_id
    ? await prisma.product.findFirst({ where: { id: input.product_id, isDeleted: false }, select: { name: true } })
    : null;
  if (input.product_id && !product) throw BadRequest('Linked product not found');
  await prisma.sample.update({
    where: { id },
    data: {
      productName: product?.name ?? input.product_name ?? e.productName,
      productId: input.product_id !== undefined ? input.product_id : e.productId,
      customerId: input.customer_id !== undefined ? input.customer_id : e.customerId,
      supplierId: input.supplier_id !== undefined ? input.supplier_id : e.supplierId,
      samplingPointId: input.sampling_point_id !== undefined ? input.sampling_point_id : e.samplingPointId,
      batchNo: input.batch_no ?? e.batchNo,
      sampleType: input.sample_type ?? e.sampleType,
      sourceSite: input.source_site ?? e.sourceSite,
      specificationId: input.specification_id ?? e.specificationId,
      quantity: input.quantity ?? e.quantity,
      unit: input.unit ?? e.unit,
      collectedAt: input.collected_at ? new Date(input.collected_at) : e.collectedAt,
      receivedAt: input.received_at ? new Date(input.received_at) : e.receivedAt,
      labId: input.lab_id ?? e.labId,
      priority: input.priority ?? e.priority,
      remarks: input.remarks ?? e.remarks,
    },
  });
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'UPDATE' }, userId);
  return getSample(id);
};

const ALLOWED: Record<SampleStatus, SampleStatus[]> = {
  REGISTERED: ['IN_TESTING', 'CANCELLED'],
  IN_TESTING: ['IN_REVIEW', 'REJECTED', 'CANCELLED'],
  IN_REVIEW: ['RELEASED', 'REJECTED', 'IN_TESTING'],
  RELEASED: [],
  REJECTED: [],
  CANCELLED: [],
};

/** States that only the signed disposition may set. */
export const SIGNED_DISPOSITIONS: SampleStatus[] = ['RELEASED', 'REJECTED'];

export const transitionSample = async (id: string, input: TransitionSampleInput, userId?: string) => {
  const e = await getRow(id);
  if (!ALLOWED[e.status].includes(input.status)) throw BadRequest(`Cannot move from ${e.status} to ${input.status}`);
  // Release and rejection are the signed disposition (POST /api/testing/samples/:id/dispose):
  // it checks the tests, the investigations and the signer. This plain status
  // change used to reach the same states with none of that.
  if (SIGNED_DISPOSITIONS.includes(input.status)) {
    throw new HttpError(409, `A sample is ${input.status === 'RELEASED' ? 'released' : 'rejected'} with the signed disposition step on its Tests tab, not by a status change.`, { code: 'SIGNED_DISPOSITION_REQUIRED' });
  }
  await prisma.sample.update({ where: { id }, data: { status: input.status } });
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'TRANSITION', field: 'status', oldValue: e.status, newValue: input.status, reason: input.remarks ?? undefined }, userId);
  return getSample(id);
};

export const addCustody = async (id: string, input: AddCustodyInput, userId?: string) => {
  const e = await getRow(id);
  await prisma.custodyEvent.create({
    data: {
      sampleId: id,
      action: input.action as CustodyAction,
      fromLocationId: input.from_location_id ?? null,
      toLocationId: input.to_location_id ?? null,
      handlerName: input.handler_name ?? null,
      handledById: userId ?? null,
      occurredAt: input.occurred_at ? new Date(input.occurred_at) : new Date(),
      remarks: input.remarks ?? null,
    },
  });
  // A move with a destination updates the sample's current location.
  if ((input.action === 'TRANSFERRED' || input.action === 'STORED' || input.action === 'RETURNED') && input.to_location_id) {
    await prisma.sample.update({ where: { id }, data: { currentLocationId: input.to_location_id } });
  }
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'UPDATE', field: 'custody', newValue: input.action }, userId);
  return getSample(e.id);
};

export const addAliquot = async (id: string, input: AddAliquotInput, userId?: string) => {
  const e = await getRow(id);
  const code = input.code?.trim() || `${e.sampleNumber}-A${String(e.aliquots.length + 1).padStart(2, '0')}`;
  await prisma.$transaction([
    prisma.aliquot.create({
      data: {
        sampleId: id, code,
        storageLocationId: input.storage_location_id ?? null,
        tempZone: input.temp_zone ?? null,
        quantity: input.quantity ?? null,
        unit: input.unit ?? null,
        expiryAt: input.expiry_at ? new Date(input.expiry_at) : null,
        createdById: userId ?? null,
      },
    }),
    prisma.custodyEvent.create({
      data: { sampleId: id, action: 'ALIQUOTED', toLocationId: input.storage_location_id ?? null, handledById: userId ?? null, remarks: `Aliquot ${code} created` },
    }),
  ]);
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'UPDATE', field: 'aliquot', newValue: code }, userId);
  return getSample(id);
};

export const deleteSample = async (id: string, userId?: string) => {
  const e = await getRow(id);
  if (e.status !== 'REGISTERED') throw BadRequest('Only REGISTERED samples can be deleted');
  await prisma.sample.update({ where: { id }, data: { isDeleted: true } });
  await writeTrail({ entityType: 'Sample', entityId: id, action: 'DELETE' }, userId);
};
