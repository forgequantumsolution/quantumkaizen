/**
 * Which workflow actions need an electronic signature (21 CFR 11.50 / 11.200,
 * Annex 11 §14): approval-type actions on quality-event records.
 *
 * Actions carry no "requires e-signature" setting of their own, so the rule is
 * derived, the same for every workflow:
 *
 *   1. an action that has an approval policy on its stage is an approval;
 *   2. an action whose name says it is a decision — approve, reject, release,
 *      authorise, accept, verify, close, sign — is an approval.
 *
 * Everything else (Submit, Start, Return, Hold, Reassign…) moves the record
 * without a signature, as before. ESIGN_ON_APPROVAL=false switches the rule
 * off entirely. Pure, so the rule is covered by unit tests.
 */
import { env } from '../../../config/env';

/** Words that make an action a signed decision. Matched on whole-word stems, case-insensitive. */
export const APPROVAL_WORDS = /\b(approv\w*|reject\w*|releas\w*|authori[sz]\w*|accept\w*|verif\w*|clos\w*|sign(?:[\s-]?off|ed|ature)?|qa\s+decision|disposition)\b/i;

export const esignOnApproval = (): boolean => env.ESIGN_ON_APPROVAL === 'true';

export interface ActionFacts {
  name: string;
  hasApprovalPolicy: boolean;
}

export const isApprovalAction = (a: ActionFacts): boolean => a.hasApprovalPolicy || APPROVAL_WORDS.test(a.name);

export const actionRequiresSignature = (a: ActionFacts, enabled: boolean = esignOnApproval()): boolean =>
  enabled && isApprovalAction(a);

/** What the signature means, as stored and printed: "Approve — QA Review". */
export const signatureMeaning = (actionName: string, stageName: string, decision?: 'APPROVED' | 'REJECTED'): string =>
  `${decision === 'REJECTED' ? `${actionName} (rejected)` : actionName} — ${stageName}`.slice(0, 190);
