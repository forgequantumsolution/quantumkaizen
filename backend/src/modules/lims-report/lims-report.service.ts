/**
 * LIMS 3.0 — reports built from records already in the system.
 *   • Product quality review: every batch of a product in a period, with the
 *     trend and capability of each numeric attribute and the events against it.
 *   • Analytical work record: everything that happened to one sample, in the
 *     order a reviewer or an inspector reads it.
 * Read-only. Nothing here changes a record.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { roundHalfUp } from '../../lib/lims-calc';

export const PqrSchema = z.object({ product_id: z.string().min(1), from: z.string().min(1), to: z.string().min(1) });

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };

/** Capability of a set of results against its limits. Needs 3 or more values with some spread. */
export const capability = (values: number[], lower: number | null, upper: number | null) => {
  if (values.length < 3) return null;
  const m = mean(values); const s = sd(values);
  if (!(s > 0)) return null;
  const cpl = lower != null ? (m - lower) / (3 * s) : null;
  const cpu = upper != null ? (upper - m) / (3 * s) : null;
  const both = [cpl, cpu].filter((x): x is number => x != null);
  if (!both.length) return null;
  return { cpk: roundHalfUp(Math.min(...both), 2), cp: lower != null && upper != null ? roundHalfUp((upper - lower) / (6 * s), 2) : null };
};

export const productQualityReview = async (q: z.infer<typeof PqrSchema>) => {
  const from = new Date(q.from); const to = new Date(q.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw refuse('DATE_INVALID', 'The review period is not valid.');
  if (to <= from) throw refuse('PERIOD_INVALID', 'The review period must end after it starts.');
  const product = await prisma.product.findFirst({ where: { id: q.product_id, isDeleted: false } });
  if (!product) throw NotFound('Product not found');

  const batches = await prisma.batch.findMany({
    where: { productId: product.id, isDeleted: false, mfgDate: { gte: from, lte: to } },
    include: { releases: true, retained: true, samples: { where: { isDeleted: false }, include: { coas: { select: { coaNumber: true, status: true } } } } },
    orderBy: { mfgDate: 'asc' },
  });
  const sampleIds = batches.flatMap((b) => b.samples.map((s) => s.id));
  const sampleBatch = new Map(batches.flatMap((b) => b.samples.map((s) => [s.id, b] as const)));
  const [tests, investigations, studies, excursions] = await Promise.all([
    prisma.sampleTest.findMany({ where: { sampleId: { in: sampleIds }, status: { not: 'CANCELLED' } }, include: { results: { include: { revisions: { select: { id: true } } } } } }),
    prisma.oosInvestigation.findMany({ where: { sampleId: { in: sampleIds } }, orderBy: { openedAt: 'asc' } }),
    prisma.stabilityStudy.findMany({ where: { productId: product.id, isDeleted: false }, include: { excursions: true, _count: { select: { pulls: true } } } }),
    prisma.monitoringResult.findMany({ where: { batchId: { in: batches.map((b) => b.id) }, status: 'ACTION' }, include: { point: { select: { code: true } } } }),
  ]);

  // attribute trends: one value per batch (the latest reviewed result of the attribute)
  const attrs = new Map<string, { test: string; analyte: string; unit: string | null; lower: number | null; upper: number | null; points: { batch_no: string; mfg_date: Date; value: number; evaluation: string }[] }>();
  let changed = 0;
  for (const t of tests) {
    const b = sampleBatch.get(t.sampleId);
    if (!b) continue;
    for (const r of t.results) {
      changed += r.revisions.length;
      if (r.numericValue == null || t.reviewStatus !== 'APPROVED') continue;
      const key = `${t.testName}|${r.analyteName}`;
      const a = attrs.get(key) ?? { test: t.testName, analyte: r.analyteName, unit: r.unit, lower: r.minValue, upper: r.maxValue, points: [] };
      a.points.push({ batch_no: b.batchNo, mfg_date: b.mfgDate, value: r.numericValue, evaluation: r.evaluation });
      attrs.set(key, a);
    }
  }
  const attributes = [...attrs.values()].map((a) => {
    const points = a.points.sort((x, y) => +x.mfg_date - +y.mfg_date);
    const values = points.map((p) => p.value);
    const s = values.length > 1 ? sd(values) : null;
    return {
      ...a, points, n: values.length,
      min: Math.min(...values), max: Math.max(...values), mean: roundHalfUp(mean(values), 4),
      sd: s == null ? null : roundHalfUp(s, 4), rsd_pct: s == null || mean(values) === 0 ? null : roundHalfUp((s / Math.abs(mean(values))) * 100, 2),
      capability: capability(values, a.lower, a.upper),
      oos: points.filter((p) => p.evaluation === 'OOS').length, oot: points.filter((p) => p.evaluation === 'OOT').length,
    };
  }).sort((a, b) => a.test.localeCompare(b.test) || a.analyte.localeCompare(b.analyte));

  const by = (status: string) => batches.filter((b) => b.status === status).length;
  return {
    product: { id: product.id, code: product.code, name: product.name, strength: product.strength, dosage_form: product.dosageForm, shelf_life_months: product.shelfLifeMonths, markets: product.markets },
    period: { from, to },
    batches: {
      total: batches.length, released: by('RELEASED'), qc_approved: by('QC_APPROVED'), rejected: by('REJECTED'), in_progress: by('QUARANTINE') + by('UNDER_TEST'),
      rows: batches.map((b) => ({
        id: b.id, batch_no: b.batchNo, mfg_date: b.mfgDate, exp_date: b.expDate, size: b.size, unit: b.unit, status: b.status,
        samples: b.samples.map((s) => s.arNumber ?? s.sampleNumber), coa: b.samples.flatMap((s) => s.coas.filter((c) => c.status === 'ISSUED').map((c) => c.coaNumber)),
        release_certificates: b.releases.map((r) => r.certNo).filter(Boolean), retained: b.retained.length,
      })),
    },
    attributes,
    investigations: {
      total: investigations.length, oos: investigations.filter((i) => i.kind === 'OOS').length, oot: investigations.filter((i) => i.kind === 'OOT').length, open: investigations.filter((i) => i.status !== 'CLOSED').length,
      confirmed: investigations.filter((i) => i.classification === 'CONFIRMED_OOS').length, lab_error: investigations.filter((i) => i.classification === 'LAB_ERROR').length,
      rows: investigations.map((i) => ({ id: i.id, code: i.code, kind: i.kind, title: i.title, status: i.status, classification: i.classification, batch_no: i.sampleId ? sampleBatch.get(i.sampleId)?.batchNo ?? null : null, opened_at: i.openedAt, closed_at: i.closedAt, capa: i.capaTicketUniqueId })),
    },
    stability: studies.map((s) => ({ id: s.id, code: s.code, title: s.title, batch_no: s.batchNo, status: s.status, start_date: s.startDate, pulls: s._count.pulls, excursions: s.excursions.length, open_excursions: s.excursions.filter((e) => e.status === 'OPEN').length })),
    monitoring_excursions: excursions.map((e) => ({ id: e.id, code: e.code, point: e.point.code, parameter: e.parameter, value: e.value, unit: e.unit, batch_no: batches.find((b) => b.id === e.batchId)?.batchNo ?? null, status: e.excursionStatus, deviation_ref: e.deviationRef, sampled_at: e.sampledAt })),
    data_integrity: { results_changed_after_entry: changed },
    notes: [
      'Trends use reviewed numeric results only; one point per result, in order of manufacturing date.',
      'Cpk needs at least 3 results with some spread. A value below 1.33 deserves attention; below 1.00 the process is not capable against the limit.',
      'Complaints, recalls, returns, deviations, change controls and CAPA effectiveness are kept in the quality system modules and are added to the review there.',
    ],
  };
};

/** The analytical work record of one sample: receipt, tests, raw data, calculations, changes, reviews, investigations and signatures. */
export const analyticalRecord = async (sampleId: string) => {
  const s = await prisma.sample.findFirst({ where: { id: sampleId, isDeleted: false }, include: { custodyEvents: { orderBy: { createdAt: 'asc' } }, coas: true } });
  if (!s) throw NotFound('Sample not found');
  const tests = await prisma.sampleTest.findMany({
    where: { sampleId }, orderBy: { createdAt: 'asc' },
    include: { results: { include: { revisions: { orderBy: { changedAt: 'asc' } } } }, instrument: { select: { code: true, name: true, calibrationDueAt: true } }, testDefinition: { select: { technique: true, method: { select: { code: true, name: true, sopRef: true, version: true, pharmacopoeiaRef: true } } } } },
  });
  const testIds = tests.map((t) => t.id);
  const [files, investigations, signatures, org, users] = await Promise.all([
    prisma.limsFile.findMany({ where: { entityType: 'SampleTest', entityId: { in: testIds } }, select: { id: true, entityId: true, fileName: true, size: true, sha256: true, status: true, withdrawnReason: true, uploadedByName: true, uploadedAt: true }, orderBy: { uploadedAt: 'asc' } }),
    prisma.oosInvestigation.findMany({ where: { sampleId }, orderBy: { openedAt: 'asc' } }),
    prisma.eSignature.findMany({ where: { OR: [{ entityType: 'Sample', entityId: sampleId }, { entityType: 'SampleTest', entityId: { in: testIds } }, { entityType: 'Coa', entityId: { in: s.coas.map((c) => c.id) } }] }, orderBy: { signedAt: 'asc' } }),
    prisma.organization.findFirst(),
    prisma.user.findMany({ where: { id: { in: [...new Set(tests.flatMap((t) => [t.analystId, t.reviewedById]).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
  ]);
  const userName = (id?: string | null) => (id ? users.find((u) => u.id === id)?.name ?? null : null);
  const sigOf = (type: string, id: string) => signatures.filter((x) => x.entityType === type && x.entityId === id).map((x) => ({ id: x.id, meaning: x.meaning, by: x.userName, at: x.signedAt }));
  return {
    organisation: org ? { name: org.name, address: (org as { address?: string | null }).address ?? null, licence_no: org.licenceNo } : null,
    sample: {
      id: s.id, sample_number: s.sampleNumber, ar_number: s.arNumber, product_name: s.productName, batch_no: s.batchNo, sample_type: s.sampleType, status: s.status, disposition: s.disposition,
      quantity: s.quantity, unit: s.unit, collected_at: s.collectedAt, received_at: s.receivedAt, due_at: s.dueAt,
      sampling_plan: s.samplingPlan, containers_total: s.containersTotal, containers_sampled: s.containersSampled,
      receipt: { status: s.receiptStatus, at: s.receiptAt, temperature_c: s.receiptTempC, remarks: s.receiptRemarks, checklist: s.receiptChecklist },
      signatures: sigOf('Sample', s.id),
    },
    custody: s.custodyEvents.map((c) => ({ ...c })),
    tests: tests.map((t) => ({
      id: t.id, test_name: t.testName, status: t.status, overall_result: t.overallResult, review_status: t.reviewStatus,
      technique: t.testDefinition?.technique ?? null,
      method: t.testDefinition?.method ? { code: t.testDefinition.method.code, name: t.testDefinition.method.name, sop_ref: t.testDefinition.method.sopRef, version: t.testDefinition.method.version, pharmacopoeia_ref: t.testDefinition.method.pharmacopoeiaRef } : null,
      instrument: t.instrument ? { code: t.instrument.code, name: t.instrument.name, calibration_due_at: t.instrument.calibrationDueAt } : null,
      analyst: t.analystName ?? userName(t.analystId), started_at: t.startedAt, completed_at: t.completedAt, reviewed_by: userName(t.reviewedById), reviewed_at: t.reviewedAt,
      results: t.results.map((r) => ({
        id: r.id, analyte_name: r.analyteName, unit: r.unit, numeric_value: r.numericValue, text_value: r.textValue, evaluation: r.evaluation,
        min_value: r.minValue, max_value: r.maxValue, alert_min: r.alertMin, alert_max: r.alertMax, decimals: r.decimals, calculation: r.calculation, calc_record: r.calcRecord ?? null, entered_at: r.enteredAt,
        changes: r.revisions.map((v) => ({ numeric_value: v.numericValue, text_value: v.textValue, evaluation: v.evaluation, reason: v.reason, changed_by: v.changedByName, changed_at: v.changedAt })),
      })),
      raw_data: files.filter((f) => f.entityId === t.id).map((f) => ({ id: f.id, file_name: f.fileName, size: f.size, sha256: f.sha256, status: f.status, withdrawn_reason: f.withdrawnReason, uploaded_by: f.uploadedByName, uploaded_at: f.uploadedAt })),
      signatures: sigOf('SampleTest', t.id),
    })),
    investigations: investigations.map((i) => ({ id: i.id, code: i.code, kind: i.kind, title: i.title, phase: i.phase, status: i.status, classification: i.classification, conclusion: i.conclusion, opened_at: i.openedAt, closed_at: i.closedAt })),
    certificates: s.coas.map((c) => ({ id: c.id, coa_number: c.coaNumber, status: c.status, signatures: sigOf('Coa', c.id) })),
    generated_at: new Date(),
  };
};
