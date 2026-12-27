/** Sweep: supplier certificate expiry notices at 60 / 30 / 7 days and on expiry. */
import { sweepCertificateExpiry } from '../../modules/supplier-quality/supplier-quality.service';
import { isMissingTable } from '../../modules/supplier-quality/supplier-quality.shared';

export const flagExpiringSupplierCertificates = async () => {
  try {
    return await sweepCertificateExpiry();
  } catch (err) {
    // The module can be switched on before its migration is applied; that must not fail the whole daily tick.
    if (isMissingTable(err)) return 'skipped: supplier migration not applied' as const;
    throw err;
  }
};
