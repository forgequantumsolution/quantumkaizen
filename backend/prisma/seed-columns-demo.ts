/**
 * DEMO DATA for the chromatography column register, so the list, the column
 * page, the trend charts and the lab-resources tiles have something to show:
 * eight columns across phases and statuses (new, qualified, in use, near end of
 * life, performance flagged, under observation, retired, dedicated) with a
 * usage log for those that have been used, one of them with a correction.
 *
 *   npm run db:seed:columns             add the demo rows
 *   npm run db:seed:columns -- --remove take them out again
 *
 * NOT REAL RECORDS. Every demo column has a code that starts with DEMO-COL-
 * and a serial number that starts with DEMO-; its extended record and its
 * usage log hang off it, so removal touches nothing else. Running it twice
 * adds nothing the second time. Status changes in this data carry no
 * electronic signature and no audit-trail entry: they are written directly,
 * which a real change never is. Demo runs are not tied to any sample test and
 * no reagent or standard stock is touched. Remove the demo rows before any
 * validation run. Needs migration 20261228150000_lims_column_usage.
 */
import { prismaBase as prisma } from '../src/lib/prisma';
import {
  DEFAULT_CONFIG, cumulativeInjections, defaultsForPhase, performanceStatus, toBaseStatus, type Lifecycle, type Phase, type UsageEntry,
} from '../src/modules/lab-inventory/column.rules';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const P = 'DEMO-COL-';
const BY = 'Demo data';

interface Spec {
  n: number; type: 'HPLC' | 'UPLC' | 'GC'; phase: Phase; chemistry: string; maker: string; partNo: string;
  size: [length: number, id: number, particle: number]; receivedDaysAgo: number; lifecycle: Lifecycle; reason?: string;
  maxInjections?: number; opening?: number; dedicatedProduct?: string; dedicatedMethod?: string;
  limits?: { minPlates?: number; maxTailing?: number; maxPressure?: number; minResolution?: number };
  /** Runs, oldest first: [days ago, injections, plates, tailing, pressure at end, resolution]. */
  runs?: [number, number, number, number, number, number][];
}

const LIMITS = { minPlates: 5000, maxTailing: 2, maxPressure: 250, minResolution: 2 };
const steady = (count: number, every: number, inj: number): Spec['runs'] =>
  Array.from({ length: count }, (_, i) => [(count - i) * every, inj, 9200 - i * 40, 1.1 + i * 0.01, 148 + i, 4.2] as [number, number, number, number, number, number]);

const COLUMNS: Spec[] = [
  { n: 1, type: 'HPLC', phase: 'C18', chemistry: 'C18, end-capped', maker: 'Demo Columns Ltd', partNo: 'DC-18-2546', size: [250, 4.6, 5], receivedDaysAgo: 10, lifecycle: 'NEW' },
  { n: 2, type: 'HPLC', phase: 'C8', chemistry: 'C8', maker: 'Demo Columns Ltd', partNo: 'DC-08-1546', size: [150, 4.6, 5], receivedDaysAgo: 40, lifecycle: 'QUALIFIED', limits: LIMITS },
  { n: 3, type: 'HPLC', phase: 'C18', chemistry: 'C18, end-capped', maker: 'Demo Columns Ltd', partNo: 'DC-18-2546', size: [250, 4.6, 5], receivedDaysAgo: 200, lifecycle: 'IN_USE', limits: LIMITS,
    dedicatedProduct: 'Paracetamol tablets 500 mg (demo)', dedicatedMethod: 'Assay by HPLC (demo)', runs: steady(12, 14, 60) },
  { n: 4, type: 'HPLC', phase: 'PHENYL', chemistry: 'Phenyl-hexyl', maker: 'Demo Columns Ltd', partNo: 'DC-PH-1546', size: [150, 4.6, 3.5], receivedDaysAgo: 420, lifecycle: 'IN_USE', maxInjections: 2500, opening: 1500, limits: LIMITS,
    runs: steady(10, 20, 82) },
  { n: 5, type: 'UPLC', phase: 'C18', chemistry: 'C18, sub-2 µm', maker: 'Demo Columns Ltd', partNo: 'DC-18-1021', size: [100, 2.1, 1.7], receivedDaysAgo: 300, lifecycle: 'IN_USE', limits: { ...LIMITS, maxPressure: 900 },
    runs: [[70, 40, 15000, 1.2, 610, 3.8], [60, 40, 14200, 1.3, 640, 3.6], [50, 40, 13300, 1.5, 690, 3.3], [40, 40, 12500, 1.7, 730, 3.0], [30, 40, 11600, 1.9, 790, 2.6], [20, 40, 10800, 2.2, 840, 2.3]] },
  { n: 6, type: 'HPLC', phase: 'HILIC', chemistry: 'HILIC amide', maker: 'Demo Columns Ltd', partNo: 'DC-HI-1530', size: [150, 3, 3], receivedDaysAgo: 500, lifecycle: 'UNDER_OBSERVATION', reason: 'End of life reached: 1500 of 1500 injections used',
    maxInjections: 1500, opening: 900, limits: LIMITS, runs: steady(10, 25, 60) },
  { n: 7, type: 'GC', phase: 'GC_MID_POLAR', chemistry: '624 type, 6% cyanopropylphenyl', maker: 'Demo Columns Ltd', partNo: 'DC-624-30', size: [30000, 0.32, 1.8], receivedDaysAgo: 150, lifecycle: 'IN_USE',
    dedicatedMethod: 'Residual solvents by GC (demo)', runs: steady(8, 15, 35) },
  { n: 8, type: 'HPLC', phase: 'SEC', chemistry: 'SEC, 300 Å', maker: 'Demo Columns Ltd', partNo: 'DC-SEC-3078', size: [300, 7.8, 5], receivedDaysAgo: 900, lifecycle: 'RETIRED', reason: 'Resolution could not be restored after regeneration', opening: 700 },
];

const remove = async () => {
  const cols = await prisma.labColumn.findMany({ where: { code: { startsWith: P } }, select: { id: true } });
  const ids = cols.map((c) => c.id);
  const usage = await prisma.labColumnUsage.deleteMany({ where: { columnId: { in: ids } } });
  const profiles = await prisma.labColumnProfile.deleteMany({ where: { columnId: { in: ids } } });
  // LabColumnEvent and LabColumnMethod rows go with the column (cascade).
  const gone = await prisma.labColumn.deleteMany({ where: { id: { in: ids } } });
  console.log(`Removed ${gone.count} demo columns, ${profiles.count} extended records and ${usage.count} usage entries.`);
};

const add = async () => {
  let added = 0;
  for (const s of COLUMNS) {
    const code = `${P}${String(s.n).padStart(3, '0')}`;
    if (await prisma.labColumn.findUnique({ where: { code } })) continue;
    const phaseDefault = defaultsForPhase(DEFAULT_CONFIG, s.phase);
    const opening = s.opening ?? 0;
    const column = await prisma.labColumn.create({
      data: {
        code, chemistry: s.chemistry, dimensions: `${s.size[0]} × ${s.size[1]} mm, ${s.size[2]} µm`, serialNo: `DEMO-SN-${1000 + s.n}`, manufacturer: s.maker,
        status: toBaseStatus(s.lifecycle), injections: opening, maxInjections: s.maxInjections ?? phaseDefault.maxInjections,
        createdAt: ago(s.receivedDaysAgo), events: { create: { event: 'Registered (demo data)', byName: BY, occurredAt: ago(s.receivedDaysAgo) } },
      },
    });
    const profile = await prisma.labColumnProfile.create({
      data: {
        columnId: column.id, columnType: s.type, phase: s.phase, partNo: s.partNo, lotNo: `DEMO-LOT-${200 + s.n}`, lengthMm: s.size[0], innerDiameterMm: s.size[1],
        particleSizeUm: s.size[2], receivedAt: ago(s.receivedDaysAgo), certificateRef: `DEMO-COA-${s.n}`, storageSolvent: s.type === 'GC' ? null : 'Acetonitrile : water 80:20',
        storageLocation: 'Column cabinet 1 (demo)', isDedicated: !!(s.dedicatedProduct || s.dedicatedMethod), dedicatedProductName: s.dedicatedProduct ?? null,
        dedicatedMethodName: s.dedicatedMethod ?? null, lifecycle: s.lifecycle, statusReason: s.reason ?? null, statusChangedAt: ago(Math.min(s.receivedDaysAgo, 5)),
        openingInjections: opening, maxAgeMonths: phaseDefault.maxAgeMonths, ...(s.limits ?? {}),
      },
    });
    const entries: UsageEntry[] = [];
    for (const [i, [daysAgo, injections, plates, tailing, pressureEnd, resolution]] of (s.runs ?? []).entries()) {
      const row = await prisma.labColumnUsage.create({
        data: {
          profileId: profile.id, columnId: column.id, usedAt: ago(daysAgo), analystName: BY, methodCode: s.dedicatedMethod ? 'DEMO-M' : null,
          productName: s.dedicatedProduct ?? 'Demo product', batchNo: `DEMO-B${s.n}${String(i + 1).padStart(2, '0')}`, mobilePhase: s.type === 'GC' ? 'Carrier gas: nitrogen' : 'Buffer pH 3.0 : acetonitrile 70:30',
          injections, pressureStart: pressureEnd - 4, pressureEnd, plates, tailing, resolution, rsdPct: 0.6, washPerformed: true, washDetails: 'Water, then storage solvent',
          storageSolventAfter: s.type === 'GC' ? null : 'Acetonitrile : water 80:20', remarks: 'Demo run',
        },
      });
      entries.push({ id: row.id, usedAt: row.usedAt, injections, plates, tailing, resolution, pressureStart: pressureEnd - 4, pressureEnd });
    }
    // One correction on the first used column, to show how the log reads.
    if (s.n === 3 && entries.length) {
      const first = entries[0];
      const fixed = await prisma.labColumnUsage.create({
        data: {
          profileId: profile.id, columnId: column.id, correctsId: first.id, correctionReason: 'Injection count entered as 60; the sequence shows 54 (demo)', usedAt: first.usedAt, analystName: BY,
          productName: s.dedicatedProduct ?? null, batchNo: `DEMO-B${s.n}01`, injections: 54, pressureStart: first.pressureStart, pressureEnd: first.pressureEnd, plates: first.plates,
          tailing: first.tailing, resolution: first.resolution, rsdPct: 0.6, washPerformed: true, remarks: 'Demo correction',
        },
      });
      entries.push({ ...first, id: fixed.id, correctsId: first.id, injections: 54 });
    }
    if (entries.length) {
      const limits = { minPlates: s.limits?.minPlates ?? null, maxTailing: s.limits?.maxTailing ?? null, maxPressure: s.limits?.maxPressure ?? null, minResolution: s.limits?.minResolution ?? null };
      const perf = performanceStatus(limits, entries);
      const dates = entries.map((e) => e.usedAt.getTime());
      await prisma.labColumn.update({ where: { id: column.id }, data: { injections: cumulativeInjections(entries, opening) } });
      await prisma.labColumnProfile.update({
        where: { id: profile.id },
        data: {
          firstUsedAt: new Date(Math.min(...dates)), lastUsedAt: new Date(Math.max(...dates)),
          performanceFlagged: perf.flagged, performanceReasons: perf.reasons, performanceFlaggedAt: perf.flagged ? new Date() : null,
        },
      });
    }
    added++;
  }
  console.log(added ? `Added ${added} demo columns (codes ${P}…).` : 'The demo columns are already there; nothing added.');
};

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
