// Deviations board: the shared ticket board plus severity and follow-up figures.
// "Repeat deviations" is not shown: a ticket carries nothing that marks it as a
// recurrence of an earlier one.
import { GitBranch, ShieldAlert } from 'lucide-react';
import { TicketBoard, type BoardConfig } from './ticketBoard';
import type { TicketSummary } from '@/lib/api/ticket';
import type { ModuleAnalyticsProps } from './types';
import QualityToolsWidgets from '@/features/quality-tools/QualityToolsWidgets';

const isCritical = (t: TicketSummary) => /crit/i.test(t.severity?.name ?? '');
const isMajor = (t: TicketSummary) => /major/i.test(t.severity?.name ?? '');
const QA_REVIEW = /qa|approv|review/i;

const config: BoardConfig = {
  one: 'deviation', many: 'deviations', ageLimit: 30, worklistType: 'severity',
  kpis: (f) => {
    const critical = f.open.filter(isCritical).length;
    const major = f.open.filter(isMajor).length;
    const followed = f.openedIn.filter((t) => (t.childCount ?? 0) > 0).length;
    return [
      { icon: ShieldAlert, tone: critical ? 'red' : major ? 'amber' : 'green', label: 'Critical / major open', value: critical + major, note: `${critical} critical · ${major} major`, drill: 'open' },
      { icon: GitBranch, tone: 'slate', label: 'Follow-up raised', value: f.openedIn.length ? `${Math.round((followed / f.openedIn.length) * 100)}%` : '—', note: `${followed} of ${f.openedIn.length} with a child record` },
    ];
  },
  alerts: (f) => [
    { severity: 'critical', rows: f.open.filter(isCritical), text: (n) => `${n} critical ${n === 1 ? 'deviation' : 'deviations'} open` },
    { severity: 'warning', rows: f.atStage(QA_REVIEW), text: (n) => `${n} ${n === 1 ? 'deviation' : 'deviations'} awaiting QA review` },
  ],
  snapshot: (f) => [
    { label: 'Critical deviations open', value: f.open.filter(isCritical).length, state: f.open.some(isCritical) ? 'bad' : 'ok' },
    { label: 'Major deviations open', value: f.open.filter(isMajor).length, state: f.open.some(isMajor) ? 'warn' : 'ok' },
    { label: 'Awaiting QA review or approval', value: f.atStage(QA_REVIEW).length, state: f.atStage(QA_REVIEW).length ? 'warn' : 'ok' },
  ],
};

export default function DeviationAnalytics(props: ModuleAnalyticsProps) {
  // Below the shared board: figures from the built-in quality tools on these records.
  return <><TicketBoard {...props} config={config} /><QualityToolsWidgets kind="deviation" /></>;
}
