import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { App, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  Plus,
  Ticket as TicketIcon,
  AlertTriangle,
  TimerReset,
  Circle,
  CheckCircle2,
  XCircle,
  Trash2,
} from 'lucide-react';
import {
  Card,
  Button,
  EmptyState,
  Spinner,
  Select,
  KpiCard,
} from '@/components/ui';
import PageContainer from '@/components/layout/PageContainer';
import { formatDate, displayWorkflowName } from '@/lib/utils';
import { useHasAnyPermissionMatching } from '@/stores/authStore';
import {
  useDeleteTicket,
  useTickets,
  type ListTicketsQuery,
  type TicketSummary,
} from '@/lib/api/ticket';
import { useWorkflowDirectory } from '@/lib/api/workflow';
import { useUserDirectory } from '@/features/admin/users/hooks';
import { usePriorities } from '@/lib/api/workflowLookups';
import { useSlaTimers, type SlaTimer } from '@/lib/api/sla';
import RaiseTicketDrawer from './shared/RaiseTicketDrawer';
import TicketStatusBadge from './shared/TicketStatusBadge';
import { usePageFilter } from '@/store/usePageFilter';
import PageToolbar from '@/components/layout/PageToolbar';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

type StatusFilter = NonNullable<ListTicketsQuery['status']>;

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'completed', label: 'Completed' },
  { value: 'rejected', label: 'Rejected' },
];

const computeElapsedSec = (timer: SlaTimer, now = Date.now()) => {
  if (timer.status === 'PAUSED' || !timer.lastResumedAt) {
    return timer.elapsedBeforePauseSec;
  }
  const running = Math.max(
    0,
    Math.floor((now - new Date(timer.lastResumedAt).getTime()) / 1000),
  );
  return timer.elapsedBeforePauseSec + running;
};

const isAtRisk = (timer: SlaTimer) => {
  if (timer.status !== 'RUNNING' && timer.status !== 'EXTENDED') return false;
  const total = timer.policy.duration;
  if (total <= 0) return false;
  return computeElapsedSec(timer) / total >= 0.8;
};

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function TicketsPage() {
  const navigate = useNavigate();
  // No more global `ticket.create`/`ticket.delete` master — show the button if
  // the user holds create/delete for AT LEAST ONE workflow type; the actual
  // create/delete is still enforced per-type at the API regardless.
  const canCreate = useHasAnyPermissionMatching((k) => /^wf_type\.[^.]+\.create$/.test(k));
  const canDelete = useHasAnyPermissionMatching((k) => /^wf_type\.[^.]+\.delete$/.test(k));
  const deleteTicket = useDeleteTicket();
  const { modal } = App.useApp();

  const handleDelete = (t: TicketSummary) => {
    modal.confirm({
      title: 'Delete ticket',
      content: `Are you sure you want to delete ${t.uniqueId}?`,
      okText: 'Delete',
      okButtonProps: { danger: true },
      cancelText: 'Cancel',
      centered: true,
      onOk: async () => {
        try {
          await deleteTicket.mutateAsync(t.id);
          toast.success('Ticket deleted');
        } catch (err) {
          const msg =
            (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data
              ?.error?.message ?? 'Failed to delete';
          toast.error(msg);
        }
      },
    });
  };

  const [searchInput, setSearchInput] = usePageFilter<string>('tickets.tickets', 'searchInput', '');
  const search = useDebounced(searchInput, 250);
  const [status, setStatus] = usePageFilter<StatusFilter>('tickets.tickets', 'status', 'all');
  const [mine, setMine] = usePageFilter<'true' | 'false'>('tickets.tickets', 'mine', 'false');
  const [priorityId, setPriorityId] = usePageFilter<string>('tickets.tickets', 'priorityId', '');
  const [workflowFilterId, setWorkflowFilterId] = usePageFilter<string>('tickets.tickets', 'workflowFilterId', '');
  const [assigneeId, setAssigneeId] = usePageFilter<string>('tickets.tickets', 'assigneeId', '');
  const [pageSize, setPageSize] = useState(50);
  const [createOpen, setCreateOpen] = useState(false);

  const filters: ListTicketsQuery = useMemo(
    () => ({
      search: search || undefined,
      status,
      mine,
      priorityId: priorityId || undefined,
      workflowId: workflowFilterId || undefined,
      assigneeId: assigneeId || undefined,
      pageSize,
    }),
    [search, status, mine, priorityId, workflowFilterId, assigneeId, pageSize],
  );

  const { data, isLoading, error } = useTickets(filters);
  const { data: priorities = [] } = usePriorities();
  const { data: activeWorkflowsData } = useWorkflowDirectory();
  const { data: userDirectory } = useUserDirectory();
  const breached = useSlaTimers({ status: 'BREACHED', pageSize: 1 });
  const running = useSlaTimers({ status: 'RUNNING', pageSize: 100 });

  const items = data?.items ?? [];
  const totalAll = data?.total ?? 0;

  const breachedCount = breached.data?.total ?? 0;
  const atRiskCount = useMemo(
    () => (running.data?.items ?? []).filter(isAtRisk).length,
    [running.data],
  );

  // Counted by the server over everything that matches, not just the rows loaded.
  const { open: openCount = 0, completed: completedCount = 0, rejected: rejectedCount = 0 } = data?.summary ?? {};

  const hasActiveFilters =
    !!search ||
    status !== 'all' ||
    mine === 'true' ||
    !!priorityId ||
    !!workflowFilterId ||
    !!assigneeId;

  const clearFilters = () => {
    setSearchInput('');
    setStatus('all');
    setMine('false');
    setPriorityId('');
    setWorkflowFilterId('');
    setAssigneeId('');
  };

  return (
    <PageContainer>
      <PageToolbar
        icon={TicketIcon} title="Tickets" meta={`${totalAll} ${totalAll === 1 ? 'ticket' : 'tickets'}`}
        description="Every quality record you can see, across all modules. What needs you is on My work."
      >
        <div className="w-36">
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} options={STATUS_TABS.map((t) => ({ value: t.value, label: t.value === 'all' ? 'All statuses' : t.label }))} />
        </div>
        <FilterBar
          inline title="Filter tickets" searchPlaceholder="Search by ID or title"
          search={searchInput} onSearchChange={setSearchInput}
          activeCount={[mine === 'true', priorityId, workflowFilterId, assigneeId].filter(Boolean).length}
          onClear={() => { setMine('false'); setPriorityId(''); setWorkflowFilterId(''); setAssigneeId(''); }}
        >
          <FilterField label="Raised by">
            <Select value={mine} onChange={(e) => setMine(e.target.value as 'true' | 'false')} options={[{ value: 'false', label: 'Everyone' }, { value: 'true', label: 'Me' }]} />
          </FilterField>
          <FilterField label="Priority">
            <Select
              value={priorityId}
              onChange={(e) => setPriorityId(e.target.value)}
              placeholder="Any priority"
              options={[
                { value: '', label: 'Any priority' },
                ...priorities.map((p) => ({ value: p.id, label: p.name })),
              ]}
              className="w-full"
            />
          </FilterField>
          <FilterField label="Workflow">
            <Select
              value={workflowFilterId}
              onChange={(e) => setWorkflowFilterId(e.target.value)}
              placeholder="Any workflow"
              options={[
                { value: '', label: 'Any workflow' },
                ...(activeWorkflowsData?.items ?? []).map((w) => ({
                  value: w.id,
                  label: displayWorkflowName(w),
                })),
              ]}
              className="w-full"
            />
          </FilterField>
          <FilterField label="Assignee">
            <Select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              placeholder="Any assignee"
              options={[
                { value: '', label: 'Any assignee' },
                { value: 'unassigned', label: 'Unassigned' },
                ...(userDirectory?.items ?? []).map((u) => ({
                  value: u.id,
                  label: u.name,
                })),
              ]}
              className="w-full"
            />
          </FilterField>
        </FilterBar>
        {canCreate && (
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus size={14} />
            <span className="ml-1.5">Raise Ticket</span>
          </Button>
        )}
      </PageToolbar>

      {/* ── KPI strip ─────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard
          label="Total tickets"
          value={totalAll}
          icon={TicketIcon}
          accent="slate"
        />
        <KpiCard
          label="Open"
          value={openCount}
          icon={Circle}
          accent="sky"
        />
        <KpiCard
          label="Completed"
          value={completedCount}
          icon={CheckCircle2}
          accent="emerald"
        />
        <KpiCard
          label="Rejected"
          value={rejectedCount}
          icon={XCircle}
          accent="rose"
        />
        {!breached.isError && (
        <KpiCard
          label={breachedCount > 0 ? 'Breached SLA' : 'At risk'}
          value={breachedCount > 0 ? breachedCount : atRiskCount}
          icon={breachedCount > 0 ? AlertTriangle : TimerReset}
          accent={breachedCount > 0 ? 'rose' : 'amber'}
        />
        )}
      </div>

      {/* ── Results ───────────────────────────────────────────────────────── */}
      <div>
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <Card>
            <p className="text-sm text-red-600">The tickets could not be loaded. Refresh the page to try again.</p>
          </Card>
        ) : items.length === 0 ? (
          <Card className="border-dashed">
            <EmptyState
              icon={TicketIcon}
              title="No tickets match"
              description={
                hasActiveFilters
                  ? 'Try clearing filters or broadening your search.'
                  : canCreate
                    ? 'Raise your first ticket to get started.'
                    : "You don't have any tickets yet."
              }
              actionLabel={
                hasActiveFilters ? 'Clear filters' : canCreate ? 'Raise Ticket' : undefined
              }
              onAction={
                hasActiveFilters
                  ? clearFilters
                  : canCreate
                    ? () => setCreateOpen(true)
                    : undefined
              }
            />
          </Card>
        ) : (
          <Card noPadding className="overflow-hidden">
            <Table<TicketSummary>
              rowKey="id"
              dataSource={items}
              columns={buildColumns({
                canDelete,
                onDelete: handleDelete,
              })}
              pagination={false}
              size="middle"
              onRow={(t) => ({
                onClick: () => navigate(`/tickets/${t.id}`),
                style: { cursor: 'pointer' },
              })}
            />
          </Card>
        )}

        {!isLoading && totalAll > items.length && (
          <div className="mt-4 flex items-center justify-between text-xs text-gray-500">
            <span>
              Showing {items.length} of {totalAll}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPageSize((s) => s + 50)}>
              Load 50 more
            </Button>
          </div>
        )}
      </div>

      <RaiseTicketDrawer isOpen={createOpen} onClose={() => setCreateOpen(false)} />
    </PageContainer>
  );
}

// ─── Table columns ──────────────────────────────────────────────────────────
function buildColumns({
  canDelete,
  onDelete,
}: {
  canDelete: boolean;
  onDelete: (t: TicketSummary) => void;
}): ColumnsType<TicketSummary> {
  const cols: ColumnsType<TicketSummary> = [
    {
      title: 'ID',
      dataIndex: 'uniqueId',
      key: 'uniqueId',
      width: 130,
      render: (uniqueId: string) => (
        <span className="text-[11px] font-mono text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
          {uniqueId}
        </span>
      ),
    },
    {
      title: 'Title',
      dataIndex: 'title',
      key: 'title',
      ellipsis: true,
      render: (title: string, t) => {
        const flow = t.flows[0];
        return (
          <span className="block min-w-0">
            <span className="block truncate text-sm font-semibold text-gray-900">{title}</span>
            {flow && (
              <span className="block truncate text-xs text-gray-500">
                {displayWorkflowName({ id: flow.workflowId, name: flow.workflowName, version: flow.workflowVersion })}
              </span>
            )}
          </span>
        );
      },
    },
    {
      title: 'Current step',
      key: 'step',
      width: 160,
      ellipsis: true,
      render: (_, t) => (
        <span className="text-sm text-gray-700">{t.flows[0]?.currentStages.map((s) => s.name).join(', ') || '—'}</span>
      ),
    },
    {
      title: 'Priority',
      key: 'priority',
      width: 110,
      render: (_, t) => (
        <span className="text-xs text-gray-700">{t.priority?.name ?? '—'}</span>
      ),
    },
    {
      title: 'Assignee',
      key: 'assignee',
      width: 150,
      ellipsis: true,
      render: (_, t) =>
        t.assignee ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-sm text-gray-800 truncate">{t.assignee.name}</span>
            {t.escalationLevel > 0 && (
              <span
                className="inline-flex items-center rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700"
                title={`Escalated to level ${t.escalationLevel}`}
              >
                L{t.escalationLevel}
              </span>
            )}
          </span>
        ) : (
          <span className="text-xs text-gray-400">Unassigned</span>
        ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 130,
      render: (_, t) => <TicketStatusBadge ticket={t} />,
    },
    {
      title: 'Updated',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 120,
      render: (updatedAt: string) => (
        <span className="text-xs text-gray-500">{formatDate(updatedAt)}</span>
      ),
    },
  ];

  if (canDelete) {
    cols.push({
      title: '',
      key: 'actions',
      width: 50,
      align: 'center',
      render: (_, t) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(t);
          }}
          className="text-gray-400 hover:text-red-600 transition-colors p-1 rounded"
          title="Delete ticket"
        >
          <Trash2 size={14} />
        </button>
      ),
    });
  }

  return cols;
}
