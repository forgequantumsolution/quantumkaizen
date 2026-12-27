/**
 * Works out the state of every module from the licence and the switches.
 * Pure: no database, no clock of its own, so it can be tested directly.
 */
import { MODULES, parentOf } from './registry';
import type { LicensePayload } from './license';

export type ModuleState = 'on' | 'read_only' | 'off';
export type ModuleReason = 'not_licensed' | 'expired' | 'disabled' | 'parent_off' | 'parent_read_only';

export interface ModuleStatus {
  key: string;
  name: string;
  description: string;
  parent: string | null;
  state: ModuleState;
  /** Why the module is not fully on; null when it is. */
  reason: ModuleReason | null;
  licensed: boolean;
  /** The administrator's switch. */
  enabled: boolean;
  expires_at: string | null;
  /** Days until expiry; negative once expired; null for a perpetual licence. */
  days_left: number | null;
  /** Expired, but still inside the grace period, so still fully usable. */
  in_grace: boolean;
  client_paths: string[];
}

export interface StatusInput {
  /** The verified current licence, or null when none is installed. */
  license: LicensePayload | null;
  /** False = evaluation mode: with no licence, every module is available. */
  required: boolean;
  /** moduleKey → switched on. A missing key means switched on. */
  settings: Record<string, boolean>;
  now: Date;
}

const DAY = 86_400_000;

export function computeStatuses(input: StatusInput): ModuleStatus[] {
  const { license, required, settings, now } = input;
  const evaluation = !license && !required;
  const out = new Map<string, ModuleStatus>();

  // MODULES lists a parent before its sub-modules, so a parent is always resolved first.
  for (const m of MODULES) {
    const entry = license?.modules[m.key];
    const licensed = evaluation || !!entry;
    const expiresAt = entry?.expires_at ?? null;
    const daysLeft = expiresAt ? Math.ceil((+new Date(expiresAt) - +now) / DAY) : null;
    const expired = daysLeft !== null && daysLeft < 0;
    const inGrace = expired && -daysLeft <= (license?.grace_days ?? 0);
    const enabled = settings[m.key] ?? true;

    let state: ModuleState = 'on';
    let reason: ModuleReason | null = null;
    if (!licensed) { state = 'off'; reason = 'not_licensed'; }
    else if (!enabled) { state = 'off'; reason = 'disabled'; }
    else if (expired && !inGrace) { state = 'read_only'; reason = 'expired'; }

    // A sub-module is never more available than its parent.
    const parent = parentOf(m.key);
    const up = parent ? out.get(parent) : undefined;
    if (up && state !== 'off') {
      if (up.state === 'off') { state = 'off'; reason = 'parent_off'; }
      else if (up.state === 'read_only' && state === 'on') { state = 'read_only'; reason = 'parent_read_only'; }
    }

    out.set(m.key, {
      key: m.key, name: m.name, description: m.description, parent, state, reason, licensed, enabled,
      expires_at: expiresAt, days_left: daysLeft, in_grace: inGrace, client_paths: m.clientPaths ?? [],
    });
  }
  return [...out.values()];
}
