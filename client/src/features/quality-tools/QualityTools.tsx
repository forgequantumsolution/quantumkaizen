// What the ticket page uses: which tool tabs a ticket has, the "ready to
// close" checklist shown above the tabs, and the panel behind each tool tab.
//
// The tabs follow the ticket's record type: a deviation gets Investigation and
// Impact and classification, a CAPA gets Investigation and Actions and
// effectiveness, a change gets Impact and plan. Any other record type, or one
// whose module is switched off, gets none.
import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Circle, ClipboardCheck } from 'lucide-react';
import { ErrorState, Loading } from '@/components/record/RecordParts';
import { TAB_PREFIX, toolTabs, useToolContext, useToolMutation, useTools, type Panel } from './api';
import { ToolsHistory, useRun } from './components/parts';
import InvestigationPanel from './components/InvestigationPanel';
import DeviationPanel from './components/DeviationPanel';
import ChangePanel from './components/ChangePanel';
import CapaPanel from './components/CapaPanel';

/** The extra tabs of a ticket. Empty while loading and for a record type without tools. */
export function useQualityToolTabs(ticketId?: string) {
  const { data } = useToolContext(ticketId);
  return useMemo(() => {
    const tabs = toolTabs(data);
    return { tabs, has: tabs.length > 0, isToolTab: (tab: string) => tabs.some((t) => t.id === tab) };
  }, [data]);
}

const KIND_NAME = { deviation: 'deviation', capa: 'CAPA', change: 'change' } as const;

/**
 * The checklist of what the record still needs before it should be closed.
 * Advisory: it does not block the workflow actions above it.
 */
export function QualityToolsBanner({ ticketId, onOpenTab }: { ticketId: string; onOpenTab?: (tabId: string) => void }) {
  const ctx = useToolContext(ticketId).data;
  const enabled = !!ctx?.kind && !ctx.rejected;
  const { data } = useTools(ticketId, enabled);
  const [open, setOpen] = useState(false);
  if (!enabled || !ctx?.kind || !data) return null;
  const { items, ready } = data.readiness;
  const done = items.filter((i) => i.done).length;
  // Where each item is worked on.
  const tabOf = (key: string): Panel => (key === 'investigation_signed' ? 'investigation' : ctx.kind === 'deviation' ? 'deviation' : ctx.kind === 'capa' ? 'capa' : 'change');

  return (
    <section aria-label="Ready to close" className={`rounded-lg border ${ready ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/50'}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2.5 text-left">
        {open ? <ChevronDown size={14} className="shrink-0 text-gray-500" /> : <ChevronRight size={14} className="shrink-0 text-gray-500" />}
        <ClipboardCheck size={15} className={`shrink-0 ${ready ? 'text-emerald-700' : 'text-amber-700'}`} aria-hidden />
        <span className="text-[13px] font-semibold text-gray-900">{ready ? `Ready to close: every quality check on this ${KIND_NAME[ctx.kind]} is complete` : `Before this ${KIND_NAME[ctx.kind]} is closed: ${items.length - done} of ${items.length} checks still open`}</span>
        <span className="ml-auto shrink-0 text-[11px] text-gray-500">{done} of {items.length} done</span>
      </button>
      {open && (
        <ul className="space-y-1.5 border-t border-gray-200/70 px-4 py-3">
          {items.map((i) => (
            <li key={i.key} className="flex items-start gap-2 text-[13px]">
              {i.done ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Done" /> : <Circle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-label="Open" />}
              <span className="min-w-0 flex-1">
                <span className={i.done ? 'text-gray-600' : 'font-medium text-gray-900'}>{i.label}</span>
                {i.detail && <span className="block text-[12px] text-gray-600">{i.detail}</span>}
              </span>
              {!i.done && onOpenTab && <button type="button" className="shrink-0 text-[12px] font-medium text-blue-700 hover:underline" onClick={() => onOpenTab(`${TAB_PREFIX}${tabOf(i.key)}`)}>Open</button>}
            </li>
          ))}
          <li className="pt-1 text-[11px] text-gray-500">This list is a guide. It does not stop a workflow action.</li>
        </ul>
      )}
    </section>
  );
}

/** The content of one tool tab. */
export function QualityToolsPanel({ ticketId, tab, ticketTitle }: { ticketId: string; tab: string; ticketTitle: string }) {
  const q = useTools(ticketId);
  const mutation = useToolMutation(ticketId);
  const run = useRun(mutation);
  const busy = mutation.isPending;
  if (q.isLoading) return <Loading label="Loading quality tools" />;
  if (q.error || !q.data) return <ErrorState error={q.error} what="The quality tools of this record" onRetry={() => q.refetch()} />;
  const panel = tab.slice(TAB_PREFIX.length) as Panel;
  const data = q.data;
  return (
    <div className="space-y-4">
      {panel === 'investigation' && data.investigation && <InvestigationPanel data={data} ticketTitle={ticketTitle} busy={busy} run={run} />}
      {panel === 'deviation' && data.deviation && <DeviationPanel data={data} busy={busy} run={run} />}
      {panel === 'change' && data.change && <ChangePanel data={data} busy={busy} run={run} />}
      {panel === 'capa' && data.capa && <CapaPanel data={data} busy={busy} run={run} />}
      <ToolsHistory ticketId={ticketId} />
    </div>
  );
}
