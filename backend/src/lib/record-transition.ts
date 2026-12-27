/**
 * The shape of a status flow and the one check every move goes through. Pure:
 * no database, so the allowed and the refused moves are covered by unit tests.
 * Used by market complaints and product recall.
 */
export interface TransitionRule<S extends string, F> {
  from: readonly S[];
  to: S;
  /** Button text for the move, e.g. "Close complaint". */
  label: string;
  permission: string;
  /** Needs the user's electronic signature (password and reason). */
  signed: boolean;
  /** Needs a reason even when not signed (a signed move always has one). */
  reasonRequired: boolean;
  /** What the signature means, printed on the record. */
  meaning?: string;
  /** What is still missing on the record before this move, in plain words. */
  missing?: (facts: F) => string[];
}

export const REASON_MIN = 10;

export type TransitionCheck<S extends string, F> =
  | { ok: true; rule: TransitionRule<S, F> }
  | { ok: false; code: 'TRANSITION_NOT_ALLOWED' | 'PERMISSION_DENIED' | 'RECORD_INCOMPLETE' | 'REASON_REQUIRED' | 'SIGNATURE_REQUIRED'; message: string; missing?: string[] };

export interface TransitionAttempt {
  permissions: { has: (key: string) => boolean };
  reason?: string | null;
  hasCredential?: boolean;
}

export const findRule = <S extends string, F>(rules: readonly TransitionRule<S, F>[], from: S, to: S) =>
  rules.find((r) => r.to === to && r.from.includes(from));

/** Check a move in this order: is it a move at all, may this user make it, is the record ready, is the reason / signature there. */
export const checkTransition = <S extends string, F>(
  rules: readonly TransitionRule<S, F>[],
  from: S,
  to: S,
  facts: F,
  attempt: TransitionAttempt,
  names: Record<S, string>,
): TransitionCheck<S, F> => {
  const rule = findRule(rules, from, to);
  if (!rule) {
    return { ok: false, code: 'TRANSITION_NOT_ALLOWED', message: `A record that is "${names[from] ?? from}" cannot be moved to "${names[to] ?? to}".` };
  }
  if (!attempt.permissions.has(rule.permission)) {
    return { ok: false, code: 'PERMISSION_DENIED', message: `You do not have permission to ${rule.label.toLowerCase()}.` };
  }
  const missing = rule.missing?.(facts) ?? [];
  if (missing.length) {
    return { ok: false, code: 'RECORD_INCOMPLETE', message: `Before you can ${rule.label.toLowerCase()}: ${missing.join('; ')}.`, missing };
  }
  if ((rule.signed || rule.reasonRequired) && (attempt.reason ?? '').trim().length < REASON_MIN) {
    return { ok: false, code: 'REASON_REQUIRED', message: `Give a reason of at least ${REASON_MIN} characters.` };
  }
  if (rule.signed && !attempt.hasCredential) {
    return { ok: false, code: 'SIGNATURE_REQUIRED', message: 'This step needs your electronic signature.' };
  }
  return { ok: true, rule };
};

/** The moves open from a status, each with whether this user may make it and what is still missing. */
export const availableMoves = <S extends string, F>(
  rules: readonly TransitionRule<S, F>[],
  from: S,
  facts: F,
  permissions: { has: (key: string) => boolean },
) =>
  rules
    .filter((r) => r.from.includes(from))
    .map((r) => ({
      to: r.to,
      label: r.label,
      signed: r.signed,
      reason_required: r.signed || r.reasonRequired,
      permitted: permissions.has(r.permission),
      missing: r.missing?.(facts) ?? [],
    }));
