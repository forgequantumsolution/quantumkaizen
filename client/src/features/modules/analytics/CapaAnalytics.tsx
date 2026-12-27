// CAPA board: the shared ticket board plus the CAPA-specific figures the ticket
// data supports. Effectiveness is read from the workflow stage a CAPA sits at
// (verification / effectiveness check); the outcome of a check lives in the
// stage form, not on the ticket, so no "effective %" is shown.
import { BadgeCheck, Search } from 'lucide-react';
import { TicketBoard, type BoardConfig } from './ticketBoard';
import type { ModuleAnalyticsProps } from './types';
import QualityToolsWidgets from '@/features/quality-tools/QualityToolsWidgets';

const VERIFY = /verif|effective/i;
const ROOT_CAUSE = /root cause|investigat/i;
const PLANNING = /plan/i;

const config: BoardConfig = {
  one: 'CAPA', many: 'CAPAs', ageLimit: 30, worklistType: 'priority',
  kpis: (f) => {
    const verify = f.atStage(VERIFY).length;
    const rca = f.atStage(ROOT_CAUSE).length;
    return [
      { icon: BadgeCheck, tone: verify ? 'amber' : 'green', label: 'Awaiting verification', value: verify, note: 'Effectiveness check', drill: 'open' },
      { icon: Search, tone: 'slate', label: 'Root cause analysis', value: rca, note: `${f.atStage(PLANNING).length} in planning`, drill: 'open' },
    ];
  },
  alerts: (f) => [
    { severity: 'warning', rows: f.atStage(VERIFY), text: (n) => `${n} ${n === 1 ? 'CAPA' : 'CAPAs'} awaiting verification` },
  ],
  snapshot: (f) => {
    const raised = f.all.filter((t) => (t.childCount ?? 0) > 0).length;
    return [
      { label: 'Awaiting verification of effectiveness', value: f.atStage(VERIFY).length, state: f.atStage(VERIFY).length ? 'warn' : 'ok' },
      { label: 'CAPAs with a follow-up record raised', value: raised, state: 'info' },
    ];
  },
};

export default function CapaAnalytics(props: ModuleAnalyticsProps) {
  // Below the shared board: figures from the built-in quality tools on these records.
  return <><TicketBoard {...props} config={config} /><QualityToolsWidgets kind="capa" /></>;
}
