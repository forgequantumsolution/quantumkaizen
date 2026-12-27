// Change Control board: the shared ticket board plus where open changes sit in
// the approval and implementation stages (read from the current workflow stage).
import { ClipboardCheck, Wrench } from 'lucide-react';
import { TicketBoard, type BoardConfig } from './ticketBoard';
import type { ModuleAnalyticsProps } from './types';
import QualityToolsWidgets from '@/features/quality-tools/QualityToolsWidgets';

const APPROVAL = /approv|review|assess|evaluat/i;
const IMPLEMENTATION = /implement|execut/i;

const config: BoardConfig = {
  one: 'change', many: 'changes', ageLimit: 30, worklistType: 'priority',
  kpis: (f) => {
    const approval = f.atStage(APPROVAL).length;
    const implementation = f.atStage(IMPLEMENTATION).length;
    return [
      { icon: ClipboardCheck, tone: approval ? 'amber' : 'green', label: 'Awaiting approval', value: approval, note: 'Review or approval', drill: 'open' },
      { icon: Wrench, tone: 'slate', label: 'Implementation pending', value: implementation, note: 'Implementation stage', drill: 'open' },
    ];
  },
  alerts: (f) => [
    { severity: 'warning', rows: f.atStage(APPROVAL), text: (n) => `${n} ${n === 1 ? 'change' : 'changes'} awaiting approval` },
  ],
  snapshot: (f) => [
    { label: 'Awaiting review or approval', value: f.atStage(APPROVAL).length, state: f.atStage(APPROVAL).length ? 'warn' : 'ok' },
    { label: 'Implementation pending', value: f.atStage(IMPLEMENTATION).length, state: 'info' },
  ],
};

export default function ChangeControlAnalytics(props: ModuleAnalyticsProps) {
  // Below the shared board: figures from the built-in quality tools on these records.
  return <><TicketBoard {...props} config={config} /><QualityToolsWidgets kind="change" /></>;
}
