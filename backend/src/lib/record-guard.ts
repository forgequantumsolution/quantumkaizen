/**
 * Two rules for GxP records (21 CFR 11.10(c)/(e), Annex 11 §7 and §9):
 *
 *  - a closed record is not edited (it is reopened, with a reason, where the
 *    module has a reopen step);
 *  - a record that has left its first status is not physically deleted.
 *
 * Pure checks, so each module's rule is one line and is unit-tested here.
 */
import { HttpError } from './httpError';

/** Refuse an edit of a closed record. `what` reads after "This": "record", "CAPA". */
export const assertNotClosed = (closed: boolean, what = 'record', how = 'It can no longer be edited.'): void => {
  if (closed) throw new HttpError(409, `This ${what} is closed. ${how}`, { code: 'RECORD_CLOSED' });
};

/**
 * Refuse the deletion of a record whose status is not one of `deletable`
 * (the statuses in which nothing has been done with it yet).
 */
export const assertDeletable = (status: string, deletable: readonly string[], what = 'record'): void => {
  if (!deletable.includes(status)) {
    throw new HttpError(
      409,
      `This ${what} is ${status.replace(/_/g, ' ').toLowerCase()} and cannot be deleted. Records are kept once work on them has started; cancel or close it instead.`,
      { code: 'RECORD_NOT_DELETABLE' },
    );
  }
};
