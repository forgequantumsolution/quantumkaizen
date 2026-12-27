/**
 * Readiness snapshot: what an inspector would find today, counted live from
 * the modules that own the records. Every figure comes from a read-only
 * function of the owning module; nothing is stored or copied here.
 *
 * A figure is shown only when its module is switched on and the user may see
 * that module's own figures; otherwise the row says it is not available.
 */
import { prisma } from '../../lib/prisma';
import { moduleActive } from '../../lib/modules/state';
import { getEffectivePermissionKeys, resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import { qualityRecords } from '../dashboard/dashboard-records.service';
import { overview as documentOverview } from '../dms/dms-overview.service';
import { complianceReport } from '../lms/lms-report.service';
import { getSummary as calibrationSummary } from '../calibration/analytics.service';
import { commitmentState } from './inspection.rules';
import { assertReadable } from './inspection.service';

export interface SnapshotRow {
  key: string;
  label: string;
  /** False when the owning module is off, unreadable or not open to this user. */
  available: boolean;
  count: number | null;
  /** What the figure counts, or why it is not available. */
  note: string;
  /** Where the records behind the figure are listed. */
  path: string | null;
}

const unavailable = (key: string, label: string, note: string): SnapshotRow => ({ key, label, available: false, count: null, note, path: null });

/** One figure: skipped when its module is off or the user lacks its permission, and never allowed to fail the whole snapshot. */
const figure = async (
  key: string, label: string, module: string, permitted: boolean,
  read: () => Promise<{ count: number; note: string; path: string | null }[] | { count: number; note: string; path: string | null }>,
): Promise<SnapshotRow[]> => {
  try {
    if (!(await moduleActive(module))) return [unavailable(key, label, 'This module is not switched on')];
    if (!permitted) return [unavailable(key, label, 'You do not have access to these figures')];
    const out = await read();
    const rows = Array.isArray(out) ? out : [out];
    return rows.map((r, n) => ({ key: rows.length > 1 ? `${key}:${n}` : key, label: Array.isArray(out) ? r.note : label, available: true, count: r.count, note: Array.isArray(out) ? label : r.note, path: r.path }));
  } catch {
    return [unavailable(key, label, 'The figure could not be read')];
  }
};

export const readinessSnapshot = async (inspectionId: string, userId: string) => {
  const inspection = await assertReadable(inspectionId, userId);
  const keys = await getEffectivePermissionKeys(userId);
  const now = new Date();
  const site = siteFilterFor(await resolveSiteScope(userId));

  const [quality, documents, training, calibration, commitments] = await Promise.all([
    // Overdue CAPAs, deviations and other quality records: only the record types this user may read.
    figure('quality', 'Overdue quality records', 'qms', true, async () => {
      const r = await qualityRecords(userId, { days: 180 });
      if (!r.readable) throw new Error('not readable');
      const rows = r.modules.filter((m) => m.open > 0 || m.overdue > 0).map((m) => ({ count: m.overdue, note: `Overdue: ${m.name}`, path: '/dashboard' }));
      return rows.length ? rows : [{ count: 0, note: 'Overdue quality records', path: '/dashboard' }];
    }),
    figure('documents', 'Documents past their review date', 'dms', keys.has('document.read'), async () => {
      const r = await documentOverview({ days: 90 });
      return { count: r.review.overdue, note: 'Effective documents past the periodic review date', path: '/dms' };
    }),
    figure('training', 'Overdue training', 'lms', keys.has('lms_report.read'), async () => {
      const r = await complianceReport();
      return { count: r.summary.overdue, note: 'Training assignments past their due date and not completed', path: '/lms' };
    }),
    figure('calibration', 'Overdue calibrations', 'calibration', keys.has('calibration_analytics.read'), async () => {
      const r = await calibrationSummary({ days: 90, site_id: inspection.siteId ?? undefined });
      return { count: r.overdue, note: 'Instruments past their calibration due date', path: '/calibration' };
    }),
    // This module's own: commitments made at earlier inspections and still open.
    (async (): Promise<SnapshotRow[]> => {
      const rows = await prisma.inspectionCommitment.findMany({
        where: { status: 'OPEN', inspectionId: { not: inspectionId }, inspection: { status: { not: 'CANCELLED' } }, ...(site ? { siteId: site } : {}) },
        select: { dueAt: true, status: true },
      });
      const late = rows.filter((c) => commitmentState(c, now) === 'OVERDUE').length;
      return [
        { key: 'commitments_open', label: 'Open commitments from other inspections', available: true, count: rows.length, note: 'Commitments made to an authority and not yet completed', path: '/inspections/commitments' },
        { key: 'commitments_overdue', label: 'Overdue commitments from other inspections', available: true, count: late, note: 'Past the date promised to the authority', path: '/inspections/commitments?status=OVERDUE' },
      ];
    })(),
  ]);

  return { generated_at: now, data: [...quality, ...documents, ...training, ...calibration, ...commitments] };
};
