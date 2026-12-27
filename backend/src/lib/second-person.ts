/**
 * The second-person rule (Annex 11 §4.3 / §15, 21 CFR 211.68, ALCOA "independent
 * review"): whoever reviews or approves a record must not be the person who
 * wrote or performed it.
 *
 * One helper for every module. It compares user ids, so it holds however roles
 * are configured, and SUPER_ADMIN is not exempt: an administrator approving
 * their own work is exactly the case the rule exists for.
 *
 * ENFORCE_SECOND_PERSON=false switches it off for single-user demonstrations
 * and for tests that exercise something else. It must be 'true' (the default)
 * in a validated installation.
 */
import { env } from '../config/env';
import { HttpError } from './httpError';

export const secondPersonEnforced = (): boolean => env.ENFORCE_SECOND_PERSON === 'true';

/**
 * Pure check: is `actorId` one of the people who may not take this step?
 * `others` are the author, the performer, the submitter… (empty values ignored).
 */
export const isSamePerson = (actorId: string | null | undefined, others: Array<string | null | undefined>): boolean =>
  !!actorId && others.some((o) => !!o && o === actorId);

/**
 * Refuse when the acting user is one of `others`.
 * @param step what is being attempted, as it reads after "You cannot": "approve this document"
 * @param role who the others are, as it reads after "because you": "wrote it"
 */
export const assertSecondPerson = (
  actorId: string | null | undefined,
  others: Array<string | null | undefined>,
  step: string,
  role = 'prepared it',
  enforced: boolean = secondPersonEnforced(),
): void => {
  if (!enforced) return;
  if (isSamePerson(actorId, others)) {
    throw new HttpError(403, `You cannot ${step} because you ${role}. A second person has to do this.`, { code: 'SECOND_PERSON_REQUIRED' });
  }
};
