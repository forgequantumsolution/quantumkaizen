/** Everything waiting for the signed-in person, across all modules, most urgent first. */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, ClipboardList, ListTodo, PenLine, Send, UserCheck } from 'lucide-react';
import { Button, Card, Input, Spinner } from '@/components/ui';
import PageContainer from '@/components/layout/PageContainer';
import { apiError } from '@/components/record/recordApi';
import { useMyWork, type WorkItem, type WorkList } from '@/lib/api/ticket';
import { cn, formatDate } from '@/lib/utils';

const LISTS: { id: WorkList; label: string; icon: React.ElementType; empty: string; act: string }[] = [
  { id: 'approvals', label: 'To approve', icon: PenLine, empty: 'Nothing is waiting for your approval.', act: 'Review' },
  { id: 'forms', label: 'Forms to fill in', icon: ClipboardList, empty: 'No forms are waiting for you.', act: 'Fill in' },
  { id: 'assigned', label: 'Assigned to me', icon: UserCheck, empty: 'No open tickets are assigned to you.', act: 'Open' },
  { id: 'raised', label: 'Raised by me', icon: Send, empty: 'You have no open tickets of your own.', act: 'Open' },
];

const DAY = 86_400_000;
const waited = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / DAY);
  return days < 1 ? 'since today' : days === 1 ? 'for 1 day' : `for ${days} days`;
};

const due = (iso: string | null): { text: string; late: boolean } | null => {
  if (!iso) return null;
  const late = Date.parse(iso) < Date.now();
  return { text: `${late ? 'Was due' : 'Due'} ${formatDate(iso)}`, late };
};

export default function MyWorkPage() {
  const { data, isLoading, error, refetch } = useMyWork();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');

  // Without a choice in the address, open on the first list that has something in it.
  const chosen = LISTS.find((l) => l.id === params.get('list'));
  const active = chosen ?? LISTS.find((l) => (data?.counts[l.id] ?? 0) > 0) ?? LISTS[0]!;
  const q = search.trim().toLowerCase();
  const items = (data?.items[active.id] ?? []).filter(
    (i) => !q || [i.uniqueId, i.title, i.module, i.workflowName, i.stageName].some((v) => v?.toLowerCase().includes(q)),
  );
  const total = data?.counts.actionable ?? 0;

  return (
    <PageContainer>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#C9A84C]/15 text-[#8A6C18]"><ListTodo size={20} /></span>
        <div>
          <h1 className="text-h1 text-gray-900">My work</h1>
          <p className="text-sm text-gray-600">
            {isLoading ? 'Checking what is waiting for you…' : total === 0 ? 'Nothing needs you right now.' : `${total} ${total === 1 ? 'ticket needs' : 'tickets need'} you.`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Lists" className="flex flex-1 flex-wrap gap-2">
          {LISTS.map((l) => {
            const on = l.id === active.id;
            return (
              <button key={l.id} type="button" aria-pressed={on} onClick={() => setParams({ list: l.id }, { replace: true })}
                className={cn('inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
                  on ? 'border-slate-900 bg-slate-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50')}>
                <l.icon size={15} />
                {l.label}
                <span className={cn('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-white/20' : 'bg-gray-100 text-gray-700')}>{data?.counts[l.id] ?? 0}</span>
              </button>
            );
          })}
        </div>
        <div className="w-full sm:w-64">
          <Input aria-label="Search this list" placeholder="Search by number or title" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <Card>
          <p className="text-sm text-red-700">{apiError(error, 'Your work could not be loaded.')}</p>
          <Button className="mt-3" variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <CheckCircle2 size={28} className="text-emerald-600" />
            <p className="text-sm font-medium text-gray-900">{q ? 'Nothing on this list matches your search.' : active.empty}</p>
          </div>
        </Card>
      ) : (
        <Card noPadding>
          <ul className="divide-y divide-gray-100">
            {items.map((i) => <Row key={`${i.ticketId}-${i.stageName}-${i.detail ?? ''}`} item={i} act={active.act} mine={active.id === 'raised'} />)}
          </ul>
        </Card>
      )}
    </PageContainer>
  );
}

function Row({ item, act, mine }: { item: WorkItem; act: string; mine: boolean }) {
  const d = due(item.dueAt);
  return (
    <li>
      <Link to={`/tickets/${item.ticketId}`} className="group flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-gray-50">
        <span className="min-w-[240px] flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-mono text-xs text-gray-600">{item.uniqueId}</span>
            <span className="text-sm font-semibold text-gray-900">{item.title}</span>
          </span>
          <span className="mt-0.5 block text-sm text-gray-600">
            {[item.module ?? item.workflowName, item.stageName, item.detail].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="w-44 text-sm text-gray-600">
          {item.isOnHold ? <span className="font-medium text-amber-700">On hold</span> : `Waiting ${waited(item.waitingSince)}`}
          <span className="block text-xs text-gray-500">{mine ? (item.assignee ? `With ${item.assignee}` : 'No owner yet') : item.raisedBy ? `Raised by ${item.raisedBy}` : ''}</span>
        </span>
        <span className={cn('w-36 text-sm', d?.late ? 'font-medium text-red-700' : 'text-gray-600')}>{d?.text ?? 'No due date'}</span>
        <span className="inline-flex w-20 items-center justify-end gap-1 text-sm font-medium text-blue-700 group-hover:underline">{act}<ChevronRight size={15} /></span>
      </Link>
    </li>
  );
}
