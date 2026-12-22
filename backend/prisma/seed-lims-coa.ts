/**
 * Practice data for the Certificate of Analysis — the same sterile dry powder
 * injectable set used in Quantum Kairoz: one received API lot and one finished
 * product batch, each with a specification, a fully tested sample and a
 * certificate (the finished product one issued, the API one left as a draft).
 *
 *   npm run db:seed:coa   (from the backend workspace)
 *
 * Idempotent: every row is found-or-created by its code / number. Nothing that
 * already exists is changed, except that an empty manufacturing licence number
 * on the organisation is filled with a practice value.
 */
import { prisma } from '../src/lib/prisma';
import { generateCoa, issueCoa } from '../src/modules/coa/coa.service';

const DAY = 86_400_000;
const d = (days: number, hour = 10) => { const x = new Date(Date.now() + days * DAY); x.setHours(hour, 0, 0, 0); return x; };

interface TestDef {
  code: string; name: string; method: string; technique: string;
  unit?: string; min?: number; max?: number; decimals?: number; criterion: string;
}
const NUM = 'NUMERIC', TXT = 'TEXT';

const METHODS = [
  { code: 'STP/QC/GEN/001', name: 'Description (visual)', technique: 'Visual', sopRef: 'In-house' },
  { code: 'STP/QC/GEN/012', name: 'Identification (HPLC RT / FTIR)', technique: 'FTIR', sopRef: 'USP <197>' },
  { code: 'STP/QC/CEPH/001', name: 'Assay of cephalosporins & β-lactamase inhibitors by HPLC', technique: 'HPLC', sopRef: 'USP <621>' },
  { code: 'STP/QC/CEPH/002', name: 'Related substances by HPLC', technique: 'HPLC', sopRef: 'USP <621>' },
  { code: 'STP/QC/GEN/010', name: 'Water by Karl Fischer titration', technique: 'KF', sopRef: 'USP <921>' },
  { code: 'STP/QC/GEN/011', name: 'pH of constituted solution', technique: 'Potentiometry', sopRef: 'USP <791>' },
  { code: 'STP/QC/GEN/020', name: 'Residual solvents by HS-GC (acetone, ethanol)', technique: 'GC', sopRef: 'USP <467>' },
  { code: 'STP/QC/DPI/003', name: 'Reconstitution time & clarity of solution', technique: 'Visual', sopRef: 'In-house' },
  { code: 'STP/QC/DPI/004', name: 'Uniformity of dosage units (weight variation)', technique: 'Gravimetric', sopRef: 'USP <905>' },
  { code: 'STP/QC/DPI/005', name: 'Sub-visible particulate matter — light obscuration', technique: 'Light obscuration', sopRef: 'USP <788>' },
  { code: 'STP/MB/006', name: 'Bacterial endotoxins — kinetic chromogenic LAL', technique: 'Microbiology', sopRef: 'USP <85>' },
  { code: 'STP/MB/007', name: 'Sterility test — membrane filtration in isolator', technique: 'Microbiology', sopRef: 'USP <71>' },
];

const API_TESTS: TestDef[] = [
  { code: 'TDK-API-DESC', name: 'Description', method: 'STP/QC/GEN/001', technique: 'Visual', criterion: 'White to almost white crystalline powder' },
  { code: 'TDK-API-ID', name: 'Identification (FTIR)', method: 'STP/QC/GEN/012', technique: 'FTIR', criterion: 'IR spectrum concordant with Cefepime hydrochloride RS' },
  { code: 'TDK-API-ASSAY', name: 'Assay (anhydrous basis)', method: 'STP/QC/CEPH/001', technique: 'HPLC', unit: '%', min: 97, max: 102, decimals: 1, criterion: '97.0 – 102.0 % on anhydrous basis' },
  { code: 'TDK-API-KF', name: 'Water (KF)', method: 'STP/QC/GEN/010', technique: 'KF', unit: '% w/w', max: 4.5, decimals: 1, criterion: 'NMT 4.5 % w/w' },
  { code: 'TDK-API-BET', name: 'Bacterial endotoxins', method: 'STP/MB/006', technique: 'Microbiology', unit: 'EU/mg', max: 0.04, decimals: 3, criterion: 'NMT 0.04 EU/mg' },
  { code: 'TDK-API-STER', name: 'Sterility', method: 'STP/MB/007', technique: 'Microbiology', criterion: 'Sterile — no evidence of microbial growth after 14 days' },
  { code: 'TDK-API-PH', name: 'pH (10 % solution)', method: 'STP/QC/GEN/011', technique: 'Potentiometry', unit: 'pH', min: 4, max: 6, decimals: 1, criterion: '4.0 – 6.0' },
  { code: 'TDK-API-GC', name: 'Residual solvents — acetone', method: 'STP/QC/GEN/020', technique: 'GC', unit: 'ppm', max: 5000, decimals: 0, criterion: 'NMT 5000 ppm' },
];
const FP_TESTS: TestDef[] = [
  { code: 'TDK-FP-DESC', name: 'Description', method: 'STP/QC/GEN/001', technique: 'Visual', criterion: 'White to pale yellow powder filled in a clear glass vial, sealed with a flip-off seal' },
  { code: 'TDK-FP-ID', name: 'Identification (HPLC retention time)', method: 'STP/QC/GEN/012', technique: 'HPLC', criterion: 'Retention times of the major peaks correspond to the reference standards' },
  { code: 'TDK-FP-ASSAY1', name: 'Assay — Cefepime', method: 'STP/QC/CEPH/001', technique: 'HPLC', unit: '%', min: 90, max: 110, decimals: 1, criterion: '90.0 – 110.0 % of labelled amount of Cefepime' },
  { code: 'TDK-FP-ASSAY2', name: 'Assay — Tazobactam', method: 'STP/QC/CEPH/001', technique: 'HPLC', unit: '%', min: 90, max: 110, decimals: 1, criterion: '90.0 – 110.0 % of labelled amount of Tazobactam' },
  { code: 'TDK-FP-PH', name: 'pH (constituted solution)', method: 'STP/QC/GEN/011', technique: 'Potentiometry', unit: 'pH', min: 4, max: 6, decimals: 1, criterion: '4.0 – 6.0 (10 % w/v in water)' },
  { code: 'TDK-FP-KF', name: 'Water (KF)', method: 'STP/QC/GEN/010', technique: 'KF', unit: '% w/w', max: 5, decimals: 1, criterion: 'NMT 5.0 % w/w' },
  { code: 'TDK-FP-RS', name: 'Related substances — any individual impurity', method: 'STP/QC/CEPH/002', technique: 'HPLC', unit: '%', max: 0.2, decimals: 2, criterion: 'Any individual impurity NMT 0.2 %; total NMT 1.0 %' },
  { code: 'TDK-FP-UOD', name: 'Uniformity of dosage units (weight variation)', method: 'STP/QC/DPI/004', technique: 'Gravimetric', unit: 'AV', max: 15, decimals: 1, criterion: 'Acceptance value (AV) NMT 15 (L1)' },
  { code: 'TDK-FP-RECON', name: 'Reconstitution time & clarity', method: 'STP/QC/DPI/003', technique: 'Visual', unit: 's', max: 120, decimals: 0, criterion: 'Dissolves completely within 120 s giving a clear solution' },
  { code: 'TDK-FP-PM', name: 'Particulate matter ≥ 10 µm (USP <788>)', method: 'STP/QC/DPI/005', technique: 'Light obscuration', unit: 'particles/container', max: 6000, decimals: 0, criterion: '≥10 µm NMT 6000 and ≥25 µm NMT 600 per container' },
  { code: 'TDK-FP-BET', name: 'Bacterial endotoxins (LAL)', method: 'STP/MB/006', technique: 'Microbiology', unit: 'EU/mg', max: 0.06, decimals: 3, criterion: 'NMT 0.06 EU per mg of cephalosporin' },
  { code: 'TDK-FP-STER', name: 'Sterility (USP <71>, membrane filtration)', method: 'STP/MB/007', technique: 'Microbiology', criterion: 'Sterile — no evidence of microbial growth after 14 days' },
];
/** Entered results, by test code. Text tests record the observation. */
const VALUES: Record<string, number | string> = {
  'TDK-API-DESC': 'White crystalline powder', 'TDK-API-ID': 'Concordant', 'TDK-API-ASSAY': 99.4, 'TDK-API-KF': 3.6, 'TDK-API-BET': 0.008,
  'TDK-API-STER': 'No growth after 14 days', 'TDK-API-PH': 4.9, 'TDK-API-GC': 640,
  'TDK-FP-DESC': 'White powder in a clear glass vial, flip-off seal intact', 'TDK-FP-ID': 'Corresponds', 'TDK-FP-ASSAY1': 100.6, 'TDK-FP-ASSAY2': 99.8,
  'TDK-FP-PH': 5.1, 'TDK-FP-KF': 2.1, 'TDK-FP-RS': 0.08, 'TDK-FP-UOD': 4.2, 'TDK-FP-RECON': 45, 'TDK-FP-PM': 410, 'TDK-FP-BET': 0.01,
  'TDK-FP-STER': 'No growth after 14 days',
};

async function main() {
  console.log('🌱  Seeding CoA practice data…');
  const admin = await prisma.user.findFirst({ where: { isActive: true, role: { name: 'SUPER_ADMIN' } }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } });
  if (!admin) throw new Error('No active SUPER_ADMIN user found: run the base seed first.');

  // ── Letterhead ──
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
  if (org && !org.licenceNo) await prisma.organization.update({ where: { id: org.id }, data: { licenceNo: 'PRACTICE-LIC-001' } });

  // ── Methods, test definitions ──
  for (const m of METHODS) await prisma.testMethod.upsert({ where: { code: m.code }, update: {}, create: m });
  const methods = new Map((await prisma.testMethod.findMany({ select: { id: true, code: true } })).map((m) => [m.code, m.id]));
  for (const t of [...API_TESTS, ...FP_TESTS]) {
    if (await prisma.testDefinition.findUnique({ where: { code: t.code } })) continue;
    await prisma.testDefinition.create({
      data: {
        code: t.code, name: t.name, technique: t.technique, methodId: methods.get(t.method) ?? null, status: 'APPROVED', createdById: admin.id,
        analytes: { create: [{ name: t.name, unit: t.unit ?? null, dataType: t.unit ? NUM : TXT, decimals: t.decimals ?? null, sequence: 0 }] },
      },
    });
  }
  const testDefs = new Map((await prisma.testDefinition.findMany({ where: { code: { startsWith: 'TDK-' } }, select: { id: true, code: true } })).map((t) => [t.code, t.id]));

  // ── Supplier, products ──
  const supplier = await prisma.supplier.upsert({
    where: { code: 'SUP-K01' }, update: {},
    create: { code: 'SUP-K01', name: 'Orchid Pharma Ltd.', contactName: 'Practice data', country: 'India' },
  });
  const api = await prisma.product.upsert({
    where: { code: 'RM-CF-001' }, update: {},
    create: {
      code: 'RM-CF-001', name: 'Cefepime Hydrochloride with L-Arginine (Sterile)', grade: 'USP / IP, sterile bulk', category: 'Cephalosporin API',
      markets: 'India, Philippines', materialType: 'RM', retestMonths: 36, storageCondition: 'Store at 2 °C to 8 °C, protect from light and moisture', createdById: admin.id,
    },
  });
  const fp = await prisma.product.upsert({
    where: { code: 'DPI-007' }, update: {},
    create: {
      code: 'DPI-007', name: 'Cefepime + Tazobactam for Injection 1 g / 125 mg', grade: 'USP / IP', dosageForm: 'Powder for solution for injection',
      strength: '1 g / 125 mg', category: 'Cephalosporin injectable', markets: 'India, Philippines', materialType: 'FP', shelfLifeMonths: 24,
      storageCondition: 'Below 25 °C, protect from light', createdById: admin.id,
    },
  });

  // ── Specifications ──
  const specFor = async (code: string, productId: string, name: string, stage: string, version: number, effective: Date, tests: TestDef[]) => {
    const found = await prisma.specVersion.findUnique({ where: { code } });
    if (found) return found;
    return prisma.specVersion.create({
      data: {
        code, productId, name, stage, version, status: 'APPROVED', grade: 'USP / IP', market: 'India', pharmacopoeia: 'USP / IP, in-house',
        effectiveDate: effective, approvedAt: effective, approvedById: admin.id, createdById: admin.id,
        lines: { create: tests.map((t, i) => ({ name: t.name, testDefinitionId: testDefs.get(t.code)!, unit: t.unit ?? null, minValue: t.min ?? null, maxValue: t.max ?? null, textCriteria: t.criterion, decimals: t.decimals ?? null, sequence: i })) },
      },
    });
  };
  const apiSpec = await specFor('SPC/RM/CF/001', api.id, 'Cefepime Hydrochloride with L-Arginine (Sterile) — incoming', 'RAW_MATERIAL', 1, d(-800), API_TESTS);
  const fpSpec = await specFor('SPC/FP/DPI-007', fp.id, 'Cefepime + Tazobactam for Injection 1 g / 125 mg — release', 'RELEASE', 2, d(-600), FP_TESTS);

  // ── Batches ──
  const batchFor = async (productId: string, batchNo: string, data: Record<string, unknown>) =>
    (await prisma.batch.findFirst({ where: { productId, batchNo } }))
    ?? prisma.batch.create({ data: { productId, batchNo, createdById: admin.id, ...data } as never });
  const apiBatch = await batchFor(api.id, 'CFA/2611/021', {
    mfgDate: d(-70), expDate: d(1025), retestDate: d(660), size: 400, unit: 'kg', source: 'ERP', status: 'QC_APPROVED', stockStatus: 'UNRESTRICTED',
    markets: 'India, Philippines', supplierId: supplier.id, mfrBatchNo: 'OPL-CFA-2611-021', mfgSite: 'Orchid Pharma Ltd. (practice data)', grnNo: 'GRN-2026-0418',
    receivedAt: d(-22), containers: 8,
  });
  const fpBatch = await batchFor(fp.id, 'TCT1125/26/006', {
    mfgDate: d(-215), expDate: d(515), size: 120000, unit: 'vials', source: 'EBMR', status: 'RELEASED', stockStatus: 'UNRESTRICTED', markets: 'India',
  });

  // ── Samples with tests and results ──
  const lab = await prisma.lab.findFirst({ orderBy: { code: 'asc' }, select: { id: true } });
  const sampleFor = async (o: {
    num: string; productId: string; productName: string; batchId: string; batchNo: string; type: string; specVersionId: string;
    qty: number; unit: string; daysAgo: number; analyst: string; tests: TestDef[]; supplierId?: string;
  }) => {
    const existing = await prisma.sample.findUnique({ where: { sampleNumber: o.num } });
    if (existing) return existing;
    const lines = await prisma.specLine.findMany({ where: { specVersionId: o.specVersionId } });
    const lineOf = new Map(lines.map((l) => [l.testDefinitionId, l]));
    const sample = await prisma.sample.create({
      data: {
        sampleNumber: o.num, barcode: o.num, productName: o.productName, productId: o.productId, batchId: o.batchId, batchNo: o.batchNo, sampleType: o.type,
        specVersionId: o.specVersionId, labId: lab?.id ?? null, supplierId: o.supplierId ?? null, quantity: o.qty, unit: o.unit, priority: 'Normal',
        collectedAt: d(-o.daysAgo - 1, 9), receivedAt: d(-o.daysAgo, 11), status: 'RELEASED', disposition: 'RELEASED',
        reviewedById: admin.id, reviewedAt: d(-o.daysAgo + 3, 16), releasedById: admin.id, releasedAt: d(-o.daysAgo + 3, 17), createdById: admin.id,
      },
    });
    for (const t of o.tests) {
      const v = VALUES[t.code];
      const ln = lineOf.get(testDefs.get(t.code)!) ?? null;
      const numeric = typeof v === 'number' ? v : null;
      const oos = numeric != null && ((t.min != null && numeric < t.min) || (t.max != null && numeric > t.max));
      await prisma.sampleTest.create({
        data: {
          sampleId: sample.id, testDefinitionId: testDefs.get(t.code)!, testName: t.name, specVersionId: o.specVersionId,
          status: 'REVIEWED', overallResult: oos ? 'OOS' : 'PASS', analystName: o.analyst,
          startedAt: d(-o.daysAgo + 1, 9), completedAt: d(-o.daysAgo + 2, 15), reviewStatus: 'APPROVED', reviewedById: admin.id, reviewedAt: d(-o.daysAgo + 3, 11),
          createdById: admin.id,
          results: { create: [{
            analyteName: t.name, unit: t.unit ?? null, specLineId: ln?.id ?? null, minValue: t.min ?? null, maxValue: t.max ?? null, decimals: t.decimals ?? null,
            numericValue: numeric, textValue: typeof v === 'string' ? v : null, evaluation: oos ? 'OOS' : 'PASS', isOutOfSpec: oos, enteredAt: d(-o.daysAgo + 2, 15),
          }] },
        },
      });
    }
    return sample;
  };
  const apiSample = await sampleFor({
    num: 'SMP-2026-K0001', productId: api.id, productName: api.name, batchId: apiBatch.id, batchNo: apiBatch.batchNo, type: 'Raw Material',
    specVersionId: apiSpec.id, qty: 300, unit: 'g', daysAgo: 20, analyst: 'Sneha Patel', tests: API_TESTS, supplierId: supplier.id,
  });
  const fpSample = await sampleFor({
    num: 'SMP-2026-K0006', productId: fp.id, productName: fp.name, batchId: fpBatch.id, batchNo: fpBatch.batchNo, type: 'Finished Product',
    specVersionId: fpSpec.id, qty: 180, unit: 'vials', daysAgo: 214, analyst: 'Vikram Mehta', tests: FP_TESTS,
  });

  // ── Certificate templates ──
  const tplFor = async (code: string, name: string, headerHtml: string, footerHtml: string) =>
    (await prisma.coaTemplate.findUnique({ where: { code } }))
    ?? prisma.coaTemplate.create({ data: { code, name, title: 'Certificate of Analysis', headerHtml, footerHtml, createdById: admin.id } });
  const tplRm = await tplFor('COA-TPL-RM', 'Sterile API / packaging material CoA', 'Quality Control Laboratory (Block C) — Certificate of Analysis',
    'WHO-GMP & ISO 9001:2015 certified site.');
  const tplFp = await tplFor('COA-TPL-FP', 'Dry powder injectable CoA (market)', 'Certificate of Analysis — Dry Powder Injectable (Sterile)',
    'Manufactured at a WHO-GMP certified site.');

  // ── Certificates — through the same service the screens use, so the snapshot and the audit trail are real ──
  const coaFor = async (sampleId: string, templateId: string, issue: boolean) => {
    const found = await prisma.coa.findFirst({ where: { sampleId, isDeleted: false } });
    if (found) return found.coaNumber;
    const draft = await generateCoa({ sample_id: sampleId, template_id: templateId }, admin.id);
    if (!issue) return `${draft.coa_number} (draft)`;
    try { await issueCoa(draft.id, {}, admin.id); return `${draft.coa_number} (issued)`; }
    catch (e) { console.warn(`   could not issue ${draft.coa_number}: ${(e as Error).message} — left as a draft`); return `${draft.coa_number} (draft)`; }
  };
  const fpCoa = await coaFor(fpSample.id, tplFp.id, true);
  const apiCoa = await coaFor(apiSample.id, tplRm.id, false);

  console.log('✅  CoA practice data ready:', { finishedProduct: fpCoa, api: apiCoa, recordedAs: admin.name });
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
