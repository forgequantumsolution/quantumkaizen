
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  Workflow as WorkflowIcon,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Dropdown, type MenuProps } from 'antd';
import { Card, Button, EmptyState, Spinner, Input, Select } from '@/components/ui';
import { cn, formatDate, displayWorkflowName } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import {
  useWorkflows,
  useSetWorkflowStatus,
  useSoftDeleteWorkflow,
  workflowKeys,
  workflowErrorMessage,
  type WorkflowSummary,
  type WorkflowLifecycleStatus,
} from '@/lib/api/workflow';
import { useWorkflowTypes } from '@/lib/api/workflowLookups';
import { useConfirmDelete } from '@/components/shared/useConfirmDelete';
import CreateWorkflowModal from './shared/CreateWorkflowModal';
import WorkflowNameModal, { type NameModalTarget } from './shared/WorkflowNameModal';
import WorkflowStatusBadge from './shared/WorkflowStatusBadge';

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'On, off and drafts' },
  { value: 'ACTIVE', label: 'On' },
  { value: 'INACTIVE', label: 'Off' },
  { value: 'DRAFT', label: 'Draft' },
];

const PAGE_SIZE = 12;

interface Props {
  // Provided by an outer wrapper (SettingsPage) that owns the create flow.
  // When set, this page skips its own header button + modal and delegates
  // create triggers (e.g. from EmptyState) to the parent.
  onCreateWorkflow?: () => void;
}

export default function WorkflowsPage({ onCreateWorkflow }: Props = {}) {
  const navigate = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canCreate = hasPermission('workflow.create');
  const canUpdate = hasPermission('workflow.update');
  const canDelete = hasPermission('workflow.delete');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<WorkflowLifecycleStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [nameModal, setNameModal] = useState<NameModalTarget | null>(null);

  // Any filter change resets to the first page so results aren't hidden behind
  // a now-out-of-range page number.
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, typeFilter]);

  const filters = useMemo(
    () => ({
      search: search || undefined,
      status: statusFilter || undefined,
      typeId: typeFilter || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [search, statusFilter, typeFilter, page],
  );

  const { data, isLoading, error } = useWorkflows(filters);
  const { data: types = [] } = useWorkflowTypes();
  const softDelete = useSoftDeleteWorkflow();
  const confirmDelete = useConfirmDelete();

  const handleDelete = (wf: WorkflowSummary) => {
    confirmDelete({
      entityLabel: 'workflow',
      name: wf.name,
      extraWarning: 'This is a soft-delete and can be undone by an admin.',
      mutate: () => softDelete.mutateAsync(wf.id),
      invalidateKey: workflowKeys.all,
      successMessage: 'Workflow deleted',
    });
  };

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // When embedded (SettingsPage passes onCreateWorkflow), the parent owns the
  // create flow — we don't render our own header button or modal here.
  const isEmbedded = onCreateWorkflow !== undefined;
  const triggerCreate = onCreateWorkflow ?? (() => setCreateOpen(true));

  return (
    <>
      {/* ── Hero header + filters ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-200/80 bg-white shadow-sm overflow-hidden border-l-[3px] border-l-gold-500">
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-gold-400 to-gold-600 text-white flex items-center justify-center shadow-sm shrink-0">
                <WorkflowIcon size={18} />
              </span>
              <div className="min-w-0">
                <h1 className="text-[15px] font-bold text-gray-900 tracking-tight truncate leading-none">
                  Workflows
                </h1>
                <p className="text-xs text-gray-600 truncate leading-tight mt-1">
                  The stages, people and approvals each kind of ticket follows.
                </p>
              </div>
            </div>
            {canCreate && (
              <Button variant="primary" size="sm" onClick={triggerCreate}>
                <Plus size={14} />
                <span className="ml-1.5">Create workflow</span>
              </Button>
            )}
          </div>

          <div className="mt-3.5 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10"
              />
              <Input
                placeholder="Search by name…"
                aria-label="Search workflows"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 !rounded-full"
              />
            </div>
            <Select
              aria-label="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as WorkflowLifecycleStatus | '')}
              options={STATUS_OPTIONS}
            />
            <Select
              aria-label="Type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              options={[
                { value: '', label: 'All types' },
                ...types.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="mt-6">
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <Card>
            <p className="text-sm text-red-600">Workflows could not be loaded. Refresh the page to try again.</p>
          </Card>
        ) : items.length === 0 ? (
          <Card>
            <EmptyState
              icon={WorkflowIcon}
              title="No workflows yet"
              description={
                search || statusFilter || typeFilter
                  ? 'No workflows match the current filters. Try clearing them.'
                  : canCreate
                    ? 'Create your first workflow to get started.'
                    : "You don't have any workflows yet."
              }
              actionLabel={canCreate ? 'Create workflow' : undefined}
              onAction={canCreate ? triggerCreate : undefined}
            />
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {items.map((wf) => (
                <WorkflowCard
                  key={wf.id}
                  workflow={wf}
                  canUpdate={canUpdate}
                  canDelete={canDelete}
                  canCreate={canCreate}
                  onRename={() => setNameModal({ mode: 'rename', id: wf.id, name: wf.name })}
                  onDuplicate={() => setNameModal({ mode: 'duplicate', id: wf.id, name: wf.name })}
                  onOpen={() => navigate(`/workflows/${wf.id}`)}
                  onEdit={() => navigate(`/workflows/${wf.id}/builder`)}
                  onDelete={() => handleDelete(wf)}
                />
              ))}
            </div>

            {total > PAGE_SIZE && (
              <Pagination
                page={page}
                totalPages={totalPages}
                total={total}
                rangeStart={(page - 1) * PAGE_SIZE + 1}
                rangeEnd={Math.min(page * PAGE_SIZE, total)}
                onChange={setPage}
              />
            )}
          </>
        )}
      </div>

      <WorkflowNameModal target={nameModal} onClose={() => setNameModal(null)} />
      {!isEmbedded && (
        <CreateWorkflowModal isOpen={createOpen} onClose={() => setCreateOpen(false)} />
      )}
    </>
  );
}

function WorkflowCard({
  workflow,
  canUpdate,
  canDelete,
  canCreate,
  onOpen,
  onEdit,
  onRename,
  onDuplicate,
  onDelete,
}: {
  workflow: WorkflowSummary;
  canUpdate: boolean;
  canDelete: boolean;
  canCreate: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const setStatus = useSetWorkflowStatus(workflow.id);
  const isOn = workflow.workflowStatus === 'ACTIVE';
  const name = displayWorkflowName(workflow);

  const toggle = async () => {
    try {
      await setStatus.mutateAsync(isOn ? 'INACTIVE' : 'ACTIVE');
      toast.success(isOn ? 'Turned off. No new tickets can use it.' : 'Turned on');
    } catch (err) {
      toast.error(workflowErrorMessage(err, 'Could not change this'));
    }
  };

  const items: NonNullable<MenuProps['items']> = [
    ...(canUpdate ? [{ key: 'rename', label: 'Rename', onClick: onRename }] : []),
    ...(canCreate ? [{ key: 'duplicate', label: 'Duplicate', onClick: onDuplicate }] : []),
    ...(canUpdate
      ? [
          {
            key: 'toggle',
            label: isOn ? 'Turn off' : 'Turn on',
            disabled: setStatus.isPending || (!isOn && workflow.stageCount === 0),
            onClick: () => void toggle(),
          },
        ]
      : []),
    ...(canDelete
      ? [{ type: 'divider' as const }, { key: 'delete', label: 'Delete', danger: true, onClick: onDelete }]
      : []),
  ];

  return (
    <article className="relative flex flex-col rounded-xl border border-gray-200 bg-white hover:border-gray-400 transition-colors focus-within:border-gold-500">
      <div className="p-4 flex-1">
        <div className="flex items-start gap-2">
          <h3 className="flex-1 min-w-0 text-base font-semibold text-gray-900 leading-snug break-words">
            {/* Stretched over the card, so the whole card opens it. */}
            <button
              type="button"
              onClick={onOpen}
              className="text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-gold-500"
            >
              {name}
            </button>
          </h3>
          <WorkflowStatusBadge status={workflow.workflowStatus} />
        </div>
        <p className="mt-1 text-sm text-gray-600">
          {workflow.type?.name ?? 'No type'} · {workflow.site ? workflow.site.name : 'All sites'}
        </p>
        <p className="mt-3 text-xs text-gray-600">
          {workflow.stageCount === 0
            ? 'No stages published yet'
            : `${workflow.stageCount} ${workflow.stageCount === 1 ? 'stage' : 'stages'} · version ${workflow.version}`}
          {' · '}changed {formatDate(workflow.updatedAt)}
        </p>
      </div>
      {(canUpdate || items.length > 0) && (
        <div className="relative z-[1] flex items-center justify-between px-2.5 py-2 border-t border-gray-100">
          {canUpdate ? (
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${name}`}>
              Edit
            </Button>
          ) : (
            <span />
          )}
          {items.length > 0 && (
            <Dropdown trigger={['click']} menu={{ items }} placement="bottomRight">
              <button
                type="button"
                aria-label={`More options for ${name}`}
                className="w-8 h-8 rounded-md flex items-center justify-center text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <MoreHorizontal size={17} />
              </button>
            </Dropdown>
          )}
        </div>
      )}
    </article>
  );
}

function Pagination({
  page,
  totalPages,
  total,
  rangeStart,
  rangeEnd,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  rangeStart: number;
  rangeEnd: number;
  onChange: (p: number) => void;
}) {
  // Show a sliding window of up to 5 page buttons centred on the current page.
  const windowStart = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, i) => windowStart + i);

  return (
    <div className="mt-6 flex items-center justify-between gap-3 flex-wrap">
      <p className="text-xs text-gray-500">
        Showing <span className="font-medium text-gray-700">{rangeStart}</span>–
        <span className="font-medium text-gray-700">{rangeEnd}</span> of{' '}
        <span className="font-medium text-gray-700">{total}</span>
      </p>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          aria-label="Previous page"
        >
          <ChevronLeft size={15} />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            onClick={() => onChange(p)}
            className={cn(
              'min-w-8 h-8 px-2 inline-flex items-center justify-center text-xs font-semibold rounded-lg border transition-colors',
              p === page
                ? 'bg-gold-500 text-white border-gold-500'
                : 'border-gray-200 text-gray-600 hover:bg-gray-100',
            )}
          >
            {p}
          </button>
        ))}
        <button
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          aria-label="Next page"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
