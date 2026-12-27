/** Sweep: reminders to the owners of inspection commitments (14 / 7 / 1 days before the due date, then while overdue). */
import { sweepCommitmentNotices } from '../../modules/inspection/inspection.service';
import { isMissingTable } from '../../lib/feature-setup';

export const flagInspectionCommitments = async () => {
  try {
    return await sweepCommitmentNotices();
  } catch (err) {
    // The module can be switched on before its migration is applied; that must not fail the whole daily tick.
    if (isMissingTable(err)) return 'skipped: inspection migration not applied' as const;
    throw err;
  }
};
