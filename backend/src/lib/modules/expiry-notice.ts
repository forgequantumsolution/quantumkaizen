/**
 * Daily licence-expiry notice. Tells the people who can install a licence that
 * a module is about to expire, has expired (grace period running) or has become
 * read-only. Sent on fixed days only, so nobody gets the same notice every day.
 */
import { prisma } from '../prisma';
import { notify } from '../../modules/escalation/notify';
import { moduleSnapshot } from './state';
import { parentOf } from './registry';
import type { ModuleStatus } from './status';

/** Days before expiry on which a notice is sent. */
export const NOTICE_DAYS = [30, 14, 7, 3, 1, 0];

export interface ExpiryNotice { module: string; title: string; body: string }

/** Pure: which notices are due today. `graceDays` is the licence's grace period. */
export function dueNotices(statuses: ModuleStatus[], graceDays: number): ExpiryNotice[] {
  const byKey = new Map(statuses.map((s) => [s.key, s]));
  const out: ExpiryNotice[] = [];
  for (const m of statuses) {
    if (!m.licensed || m.days_left === null || !m.expires_at) continue;
    // A sub-module expiring on the same day as its module is covered by the module's notice.
    const parent = parentOf(m.key);
    if (parent && byKey.get(parent)?.expires_at === m.expires_at) continue;
    const d = m.days_left;
    if (d >= 0 && NOTICE_DAYS.includes(d)) {
      out.push({ module: m.key, title: `Licence for ${m.name} expires ${d === 0 ? 'today' : `in ${d} day${d === 1 ? '' : 's'}`}`,
        body: `After expiry it stays fully usable for ${graceDays} more day${graceDays === 1 ? '' : 's'}, then becomes read-only. Ask the vendor for a renewed licence.` });
    } else if (d === -1 && graceDays > 0) {
      out.push({ module: m.key, title: `Licence for ${m.name} has expired`, body: `It stays fully usable for ${graceDays} more day${graceDays === 1 ? '' : 's'}, then becomes read-only. Install a renewed licence.` });
    } else if (-d === graceDays + 1) {
      out.push({ module: m.key, title: `${m.name} is now read-only`, body: 'Its licence has expired. Records can be viewed and exported but not changed until a renewed licence is installed.' });
    }
  }
  return out;
}

export async function sendLicenseExpiryNotices(): Promise<{ notices: number; recipients: number }> {
  const snap = await moduleSnapshot();
  if (!snap.license) return { notices: 0, recipients: 0 };
  const notices = dueNotices(snap.statuses, snap.license.grace_days);
  if (!notices.length) return { notices: 0, recipients: 0 };
  const users = await prisma.user.findMany({
    where: { isActive: true, OR: [{ role: { name: 'SUPER_ADMIN' } }, { role: { permissions: { some: { key: 'license.manage' } } } }] },
    select: { id: true },
  });
  for (const n of notices) {
    for (const u of users) await notify({ userId: u.id, type: 'EXPIRING', title: n.title, body: n.body, entityType: 'License', entityId: n.module });
  }
  return { notices: notices.length, recipients: users.length };
}
