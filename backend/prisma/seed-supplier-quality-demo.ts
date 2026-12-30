/**
 * DEMO DATA for Supplier qualification, so every screen and dashboard widget
 * has something to show: eight suppliers across types and risk classes with
 * sites, contacts, materials, approved-supplier-list lines in every status,
 * qualifications (decided and in progress), certificates (valid, expiring,
 * expired), quality agreements, corrective action requests over the last
 * year and four quarters of scorecards.
 *
 *   npm run db:seed:supplier-quality             add the demo rows
 *   npm run db:seed:supplier-quality -- --remove take them out again
 *
 * NOT REAL RECORDS. Every demo supplier has the code prefix DEMO- and "(demo)"
 * in its name; qualifications and corrective action requests are numbered
 * DEMO-SQ-… and DEMO-SCAR-…. Everything else hangs off those suppliers, so
 * removal touches nothing else. Running it twice adds nothing the second time.
 * The decisions in this data carry no electronic signature: they are written
 * directly, which a real decision never is. Remove the demo rows before any
 * validation run. Needs the supplier qualification migration to be applied.
 */
import { prisma } from '../src/lib/prisma';
import { computeScore, DEFAULT_CONFIG, qualificationSteps, requalificationDue, type RiskClass } from '../src/modules/supplier-quality/supplier-quality.rules';

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);
const P = 'DEMO-';
const demo = { startsWith: P };
const BY = 'Demo data';

interface Spec {
  name: string; type: string; risk: RiskClass | null; country: string; reasoning: string;
  materials: [code: string, name: string, category: string][];
  /** ASL status per material, in order. */
  statuses: string[];
  /** Days from today to each certificate's expiry: [type, days]. */
  certs: [type: string, expiresIn: number][];
  qualification: 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'IN_PROGRESS' | null;
  /** Quality per quarter, oldest first: [lots, rejected, complaints, onTime of deliveries]. */
  quarters: [number, number, number, number][];
}

const SUPPLIERS: Spec[] = [
  { name: 'Aurora Active Ingredients', type: 'API_MANUFACTURER', risk: 'CRITICAL', country: 'India', reasoning: 'Sole source of the active ingredient; direct impact on product quality.',
    materials: [['API-PCM', 'Paracetamol', 'API'], ['API-IBU', 'Ibuprofen', 'API']], statuses: ['APPROVED', 'APPROVED'], certs: [['GMP', 45], ['ISO_9001', 400], ['TSE_BSE', 200]], qualification: 'APPROVED',
    quarters: [[24, 0, 0, 23], [26, 1, 0, 25], [22, 0, 1, 22], [25, 0, 0, 24]] },
  { name: 'Helix Fine Chemicals', type: 'API_MANUFACTURER', risk: 'CRITICAL', country: 'China', reasoning: 'Active ingredient with a narrow impurity specification.',
    materials: [['API-MET', 'Metformin hydrochloride', 'API']], statuses: ['CONDITIONAL'], certs: [['GMP', 20], ['MANUFACTURING_LICENCE', 150]], qualification: 'CONDITIONAL',
    quarters: [[12, 1, 1, 9], [14, 2, 1, 11], [10, 2, 2, 7], [13, 1, 1, 11]] },
  { name: 'Meridian Excipients', type: 'EXCIPIENT', risk: 'MAJOR', country: 'Germany', reasoning: 'Functional excipients used in several products; alternative sources exist.',
    materials: [['EXC-MCC', 'Microcrystalline cellulose', 'EXCIPIENT'], ['EXC-MGS', 'Magnesium stearate', 'EXCIPIENT']], statuses: ['APPROVED', 'APPROVED'], certs: [['ISO_9001', 5], ['TSE_BSE', 320]], qualification: 'APPROVED',
    quarters: [[30, 0, 0, 30], [28, 0, 0, 27], [33, 1, 0, 31], [29, 0, 0, 29]] },
  { name: 'Coastal Lactose Company', type: 'EXCIPIENT', risk: 'MAJOR', country: 'Netherlands', reasoning: 'Animal-derived excipient: TSE/BSE statement required.',
    materials: [['EXC-LAC', 'Lactose monohydrate', 'EXCIPIENT']], statuses: ['SUSPENDED'], certs: [['TSE_BSE', -12], ['ISO_9001', 250]], qualification: 'APPROVED',
    quarters: [[18, 1, 0, 16], [16, 2, 1, 13], [15, 4, 2, 11], [6, 3, 2, 4]] },
  { name: 'Brightpack Primary Packaging', type: 'PACKAGING', risk: 'MAJOR', country: 'India', reasoning: 'Primary packaging in contact with the product.',
    materials: [['PKG-BLS', 'PVC/PVdC blister film', 'PACKAGING'], ['PKG-ALU', 'Aluminium lidding foil', 'PACKAGING']], statuses: ['APPROVED', 'PENDING'], certs: [['ISO_15378', 180]], qualification: 'APPROVED',
    quarters: [[40, 1, 0, 38], [42, 1, 1, 39], [38, 0, 0, 37], [41, 2, 0, 38]] },
  { name: 'Northgate Contract Laboratory', type: 'CONTRACT_LAB', risk: 'MAJOR', country: 'India', reasoning: 'Contract testing of release parameters.',
    materials: [['SVC-MICRO', 'Microbiological testing', 'SERVICE']], statuses: ['PENDING'], certs: [['ISO_9001', 600]], qualification: 'IN_PROGRESS', quarters: [] },
  { name: 'Unity Labels and Cartons', type: 'PACKAGING', risk: 'MINOR', country: 'India', reasoning: 'Secondary packaging; no product contact.',
    materials: [['PKG-CRT', 'Printed cartons', 'PACKAGING']], statuses: ['APPROVED'], certs: [['ISO_9001', 90]], qualification: 'APPROVED',
    quarters: [[55, 2, 0, 50], [60, 1, 0, 57], [58, 3, 1, 52], [61, 1, 0, 59]] },
  { name: 'Delta Solvent Traders', type: 'DISTRIBUTOR', risk: 'MAJOR', country: 'India', reasoning: 'Distributor of solvents; manufacturer not disclosed.',
    materials: [['RM-IPA', 'Isopropyl alcohol', 'RAW_MATERIAL']], statuses: ['DISQUALIFIED'], certs: [['GDP', -90]], qualification: 'REJECTED',
    quarters: [[8, 2, 1, 5], [6, 3, 2, 3]] },
];

const SCARS: [supplier: number, source: string, title: string, severity: string, status: string, issuedDaysAgo: number, dueIn: number][] = [
  [1, 'REJECTION', 'Unknown impurity above limit in two lots', 'CRITICAL', 'OPEN', 20, -3],
  [1, 'AUDIT_FINDING', 'Cleaning validation not current for shared equipment', 'MAJOR', 'RESPONSE_RECEIVED', 50, 10],
  [3, 'REJECTION', 'Particle size out of specification', 'MAJOR', 'VERIFICATION', 80, 5],
  [3, 'COMPLAINT', 'Foreign particle reported in finished product traced to lactose lot', 'CRITICAL', 'OPEN', 35, -10],
  [4, 'REJECTION', 'Blister film thickness below tolerance', 'MINOR', 'CLOSED', 200, -150],
  [0, 'AUDIT_FINDING', 'Change notification sent after implementation', 'MAJOR', 'CLOSED', 280, -230],
  [6, 'COMPLAINT', 'Misprinted batch number on cartons', 'MINOR', 'CLOSED', 120, -80],
  [7, 'REJECTION', 'Water content above limit', 'MAJOR', 'CANCELLED', 150, -110],
  [2, 'OTHER', 'Certificate of analysis format changed without notice', 'MINOR', 'OPEN', 6, 24],
  [4, 'AUDIT_FINDING', 'Pest control records incomplete', 'MINOR', 'CLOSED', 310, -270],
];

async function remove() {
  const supplier = { supplier: { code: demo } };
  await prisma.supplierScorecard.deleteMany({ where: supplier });
  await prisma.supplierCorrectiveAction.deleteMany({ where: supplier });
  await prisma.supplierAuditLink.deleteMany({ where: supplier });
  await prisma.supplierAgreement.deleteMany({ where: supplier });
  await prisma.supplierCertificate.deleteMany({ where: supplier });
  await prisma.supplierQualificationStep.deleteMany({ where: { qualification: supplier } });
  await prisma.supplierQualification.deleteMany({ where: supplier });
  await prisma.supplierApproval.deleteMany({ where: supplier });
  await prisma.supplierMaterial.deleteMany({ where: supplier });
  await prisma.supplierContact.deleteMany({ where: supplier });
  await prisma.supplierSite.deleteMany({ where: supplier });
  await prisma.supplierProfile.deleteMany({ where: supplier });
  const { count } = await prisma.supplier.deleteMany({ where: { code: demo } });
  console.log(`Demo supplier rows removed (${count} suppliers).`);
}

async function add() {
  if (await prisma.supplier.findFirst({ where: { code: demo } })) {
    console.log('Demo supplier rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const site = await prisma.site.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  const owner = await prisma.user.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } });
  const quarterStart = (back: number) => { const n = new Date(); const q = Math.floor(n.getUTCMonth() / 3) - back; return new Date(Date.UTC(n.getUTCFullYear(), q * 3, 1)); };
  const ids: string[] = [];

  for (const [i, s] of SUPPLIERS.entries()) {
    const n = String(i + 1).padStart(2, '0');
    const supplier = await prisma.supplier.create({ data: { code: `${P}SUP-${n}`, name: `${s.name} (demo)`, contactName: 'Quality contact', email: `quality${n}@demo.invalid`, country: s.country } });
    ids.push(supplier.id);
    const supplierId = supplier.id;
    const decided = s.qualification && s.qualification !== 'IN_PROGRESS';
    const qualifiedAt = at(-(200 + i * 60));
    await prisma.supplierProfile.create({ data: {
      supplierId, supplierType: s.type, riskClass: s.risk, riskReasoning: s.reasoning, regulatoryNotes: 'Demo data: no real regulatory status.',
      ownerId: owner?.id ?? null, ownerName: owner?.name ?? null, siteId: site?.id ?? null, lastQualifiedAt: decided && s.qualification !== 'REJECTED' ? qualifiedAt : null,
    } });
    const supplierSite = await prisma.supplierSite.create({ data: { supplierId, name: `${s.name} plant`, siteType: 'MANUFACTURING', addressLine: 'Plot 1, Industrial Area', city: 'Demo City', country: s.country } });
    await prisma.supplierContact.createMany({ data: [
      { supplierId, name: 'Quality contact', role: 'Head of quality', email: `quality${n}@demo.invalid`, isPrimary: true },
      { supplierId, name: 'Sales contact', role: 'Key account manager', email: `sales${n}@demo.invalid` },
    ] });

    // Qualification with its steps.
    let qualificationId: string | null = null;
    if (s.qualification && s.risk) {
      const inProgress = s.qualification === 'IN_PROGRESS';
      const q = await prisma.supplierQualification.create({ data: {
        qualNo: `${P}SQ-${n}`, supplierId, type: 'INITIAL', riskClass: s.risk, scope: 'All materials supplied', status: s.qualification, siteId: site?.id ?? null,
        conditions: s.qualification === 'CONDITIONAL' ? 'Full testing of the first five lots; on-site audit within six months.' : null,
        decisionReason: inProgress ? null : 'Demo data: written by the seed script, not signed.', decidedAt: inProgress ? null : qualifiedAt, decidedByName: inProgress ? null : BY,
        createdAt: at(-(260 + i * 60)),
        steps: { create: qualificationSteps(s.risk).map((step, k) => {
          const done = inProgress ? k < 3 : s.qualification === 'CONDITIONAL' ? step.key !== 'AUDIT' : true;
          const failed = s.qualification === 'REJECTED' && step.key === 'DOCUMENTS_COLLECTED';
          return {
            stepKey: step.key, sequence: step.sequence, required: step.required,
            status: done ? 'DONE' : inProgress && k === 3 ? 'IN_PROGRESS' : 'PENDING', result: done ? (failed ? 'FAIL' : 'PASS') : null,
            ownerId: owner?.id ?? null, ownerName: owner?.name ?? null, dueDate: inProgress ? at((k - 3) * 10 - 4) : at(-(230 + i * 60) + k * 5),
            completedAt: done ? at(-(240 + i * 60) + k * 5) : null, completedByName: done ? BY : null, evidenceNote: done ? 'Demo data: evidence note.' : null,
            details: step.key === 'TRIAL_BATCHES' && done ? [{ batch_no: 'TR-001', result: 'PASS', note: 'Meets specification' }, { batch_no: 'TR-002', result: 'PASS', note: null }] : undefined,
          };
        }) },
      } });
      qualificationId = q.id;
    }

    // Materials and their ASL lines.
    for (const [k, [code, name, category]] of s.materials.entries()) {
      const material = await prisma.supplierMaterial.create({ data: { supplierId, materialCode: code, materialName: name, category, supplierSiteId: supplierSite.id, specification: `SPEC-${code}` } });
      const status = s.statuses[k] ?? 'PENDING';
      const listed = status !== 'PENDING';
      // The first critical supplier is due for requalification soon and the third is overdue, so the worklist has rows.
      const nextRequal = status === 'APPROVED' || status === 'CONDITIONAL' || status === 'SUSPENDED'
        ? (i === 0 ? at(40) : i === 2 ? at(-15) : s.risk ? requalificationDue(s.risk, qualifiedAt, DEFAULT_CONFIG.requalYears) : null)
        : null;
      await prisma.supplierApproval.create({ data: {
        supplierId, materialId: material.id, siteId: site?.id ?? null, status, effectiveDate: listed ? qualifiedAt : null,
        conditions: status === 'CONDITIONAL' ? 'Full testing of the first five lots; on-site audit within six months.' : null,
        nextRequalificationAt: nextRequal, qualificationId: listed ? qualificationId : null,
        lastDecisionAt: listed ? (status === 'SUSPENDED' ? at(-25) : qualifiedAt) : null, lastDecisionByName: listed ? BY : null,
        lastDecisionReason: listed ? 'Demo data: written by the seed script, not signed.' : null,
      } });
    }

    await prisma.supplierCertificate.createMany({ data: s.certs.map(([certType, expiresIn], k) => ({
      supplierId, supplierSiteId: supplierSite.id, certType, certificateNo: `DEMO-${certType}-${n}${k}`, issuedBy: 'Demo certification body',
      issueDate: at(expiresIn - 1095), expiryDate: at(expiresIn), documentRef: 'Demo data: no document attached',
    })) });

    if (s.risk !== 'MINOR') {
      await prisma.supplierAgreement.create({ data: {
        supplierId, agreementNo: `DEMO-QA-${n}`, title: `Quality agreement with ${s.name}`, version: '2.0', status: s.qualification === 'IN_PROGRESS' ? 'DRAFT' : 'EFFECTIVE',
        effectiveDate: s.qualification === 'IN_PROGRESS' ? null : at(-(180 + i * 40)), reviewDueDate: s.qualification === 'IN_PROGRESS' ? null : at(i === 1 ? -20 : i === 3 ? 30 : 400 + i * 30),
      } });
    }

    // Scorecards, oldest quarter first, ending with the quarter before this one.
    for (const [k, [lots, rejected, complaints, onTime]] of s.quarters.entries()) {
      const back = s.quarters.length - k;
      const start = quarterStart(back);
      const end = new Date(quarterStart(back - 1).getTime() - 1);
      const figures = {
        lotsReceived: lots, lotsRejected: rejected, complaints, scarsOpen: rejected > 1 ? 1 : 0, scarsOverdue: rejected > 2 ? 1 : 0,
        auditFindingsCritical: null, auditFindingsMajor: null, auditFindingsMinor: null, deliveriesTotal: lots, deliveriesOnTime: onTime,
      };
      const result = computeScore(figures, DEFAULT_CONFIG.scoreWeights);
      await prisma.supplierScorecard.create({ data: {
        supplierId, periodLabel: `${start.getUTCFullYear()}-Q${Math.floor(start.getUTCMonth() / 3) + 1}`, periodStart: start, periodEnd: end, ...figures,
        sources: { lots: 'MANUAL', complaints: 'MANUAL', scars: 'MANUAL', audit: 'MANUAL', delivery: 'MANUAL' }, weights: { ...DEFAULT_CONFIG.scoreWeights },
        components: { ...result.components }, score: result.score, grade: result.grade, notes: 'Demo data', siteId: site?.id ?? null,
      } });
    }
  }

  for (const [k, [idx, source, title, severity, status, issuedDaysAgo, dueIn]] of SCARS.entries()) {
    const responded = status !== 'OPEN' && status !== 'CANCELLED';
    const closed = status === 'CLOSED';
    await prisma.supplierCorrectiveAction.create({ data: {
      scarNo: `${P}SCAR-${String(k + 1).padStart(3, '0')}`, supplierId: ids[idx]!, siteId: site?.id ?? null, source, sourceRef: `DEMO-REF-${k + 1}`, title,
      description: `Demo data. ${title}. The supplier is asked for the root cause and corrective action.`, severity, status,
      ownerId: owner?.id ?? null, ownerName: owner?.name ?? null, issuedAt: at(-issuedDaysAgo), dueDate: at(dueIn),
      responseReceivedAt: responded ? at(-issuedDaysAgo + 14) : null,
      rootCause: responded ? 'Demo data: root cause given by the supplier.' : null, correctiveAction: responded ? 'Demo data: corrective action taken by the supplier.' : null,
      responseReview: status === 'VERIFICATION' || closed ? 'Response accepted' : null,
      verificationNote: closed ? 'Demo data: next three lots met specification.' : null, verifiedAt: closed ? at(-issuedDaysAgo + 40) : null, verifiedByName: closed ? BY : null,
      closedAt: closed || status === 'CANCELLED' ? at(-issuedDaysAgo + 40) : null, closedByName: closed || status === 'CANCELLED' ? BY : null,
      cancelReason: status === 'CANCELLED' ? 'Demo data: supplier disqualified; request no longer needed.' : null,
    } });
  }
  console.log(`Demo supplier rows added: ${SUPPLIERS.length} suppliers, ${SCARS.length} corrective action requests. Remove with: npm run db:seed:supplier-quality -- --remove`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
