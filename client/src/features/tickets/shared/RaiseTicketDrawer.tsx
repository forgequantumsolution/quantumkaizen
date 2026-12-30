import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Drawer,
  Input as AntInput,
  Select as AntSelect,
  Button as AntButton,
  DatePicker as AntDatePicker,
  Tooltip,
} from 'antd';
import {
  ArrowLeft as ArrowLeftIcon,
  CheckCircle2,
  ChevronRight,
  Search,
  UserCheck,
  X,
  Paperclip,
  Flag,
  AlertOctagon,
  CalendarDays,
  Tag as TagIcon,
  Building2,
  MapPin,
  Info,
} from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import {
  useRaiseTicket,
  type TicketClassification,
} from '@/lib/api/ticket';
import { useWorkflowDirectory } from '@/lib/api/workflow';
import { usePriorities, useSeverities } from '@/lib/api/workflowLookups';
import { useSites } from '@/lib/api/sites';
import { useSiteStore } from '@/stores/siteStore';
import { useUserDirectory } from '@/features/admin/users/hooks';
import { apiError, fileToBase64 } from '@/components/record/recordApi';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { clearDraft, loadDraft, saveDraft } from './raiseDraft';
import { useDepartments } from '@/features/admin/departments/hooks';
import { displayWorkflowName } from '@/lib/utils';

const CLASSIFICATION_OPTIONS: { value: TicketClassification; label: string }[] = [
  { value: 'PRODUCT',       label: 'Product' },
  { value: 'PROCESS',       label: 'Process' },
  { value: 'SYSTEM',        label: 'System' },
  { value: 'EQUIPMENT',     label: 'Equipment' },
  { value: 'DOCUMENTATION', label: 'Documentation' },
  { value: 'TRAINING',      label: 'Training' },
  { value: 'OTHER',         label: 'Other' },
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /**
   * When set, the workflow dropdown is restricted to workflows of this type.
   * If exactly one matches, it is auto-selected.
   */
  workflowTypeId?: string;
  /** Header copy — defaults to the generic "Raise a new ticket". */
  drawerTitle?: string;
  /** Submit-button copy — defaults to the generic "Raise ticket". */
  submitLabel?: string;
  /** Overrides the Title field's placeholder text. */
  titlePlaceholder?: string;
  /** Overrides the Title field's helper caption. */
  titleHelp?: string;
  /** When true, Severity must be set before the ticket can be submitted. */
  requireSeverity?: boolean;
  /** When true, Classification must be set before the ticket can be submitted. */
  requireClassification?: boolean;
  /** Optional tooltip content shown next to the Priority label, e.g. mapping priority tiers to severity/SLA terms used elsewhere in the module. */
  priorityHint?: React.ReactNode;
}

const MAX_FILE = 10 * 1024 * 1024;

const PRIORITY_TONE: Record<string, string> = {
  critical: '#DC2626',
  high: '#F59E0B',
  medium: '#3B82F6',
  low: '#94A3B8',
};

export default function RaiseTicketDrawer({
  isOpen,
  onClose,
  workflowTypeId,
  drawerTitle = 'Raise a new ticket',
  submitLabel = 'Raise ticket',
  titlePlaceholder = 'e.g. Q3 supplier audit',
  titleHelp,
  requireSeverity = false,
  requireClassification = false,
  priorityHint,
}: Props) {
  const navigate = useNavigate();
  const [workflowSearch, setWorkflowSearch] = useState('');
  const [assigneeId, setAssigneeId] = useState<string | undefined>(undefined);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [restored, setRestored] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [workflowId, setWorkflowId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priorityId, setPriorityId] = useState<string | undefined>(undefined);
  const [departmentId, setDepartmentId] = useState<string | undefined>(undefined);
  const [siteId, setSiteId] = useState<string | undefined>(undefined);
  const [severityId, setSeverityId] = useState<string | undefined>(undefined);
  const [dueDate, setDueDate] = useState<Dayjs | null>(null);
  const [classification, setClassification] =
    useState<TicketClassification | undefined>(undefined);

  const { data: workflowsData, isLoading: loadingWorkflows } = useWorkflowDirectory(workflowTypeId);
  const { data: priorities = [] } = usePriorities();
  const { data: severities = [] } = useSeverities();
  const { data: sitesData } = useSites({ isActive: 'true', pageSize: 200 });
  // The full site list is for administrators; everyone else has their own sites.
  const ownSites = useAuthStore((st) => st.user?.allowedSites);
  const sites = sitesData?.items ?? ownSites ?? [];
  const { data: deptData } = useDepartments({ isActive: true, pageSize: 200 });
  const departments = deptData?.items ?? [];
  const { data: people } = useUserDirectory(siteId);
  const raise = useRaiseTicket();
  const busy = raise.isPending || sending;

  const activeWorkflows = useMemo(
    () => (workflowsData?.items ?? []).filter((w) => w.workflowStatus === 'ACTIVE'),
    [workflowsData],
  );

  // With one workflow to choose from there is nothing to choose.
  const onlyOne = activeWorkflows.length === 1;
  useEffect(() => {
    if (isOpen && onlyOne && !workflowId) setWorkflowId(activeWorkflows[0]!.id);
  }, [isOpen, onlyOne, activeWorkflows, workflowId]);

  // What was typed is kept in this browser until the ticket is raised, so
  // closing the drawer or losing the connection does not lose it.
  const userId = useAuthStore((st) => st.user?.id);
  const draftKey = userId ? `${userId}:${workflowTypeId ?? 'any'}` : null;
  useEffect(() => {
    if (!isOpen || !draftKey) return;
    const d = loadDraft(draftKey);
    if (!d) return;
    setWorkflowId(d.workflowId); setTitle(d.title); setDescription(d.description ?? '');
    setPriorityId(d.priorityId); setSeverityId(d.severityId); setDepartmentId(d.departmentId);
    setAssigneeId(d.assigneeId); setClassification(d.classification as TicketClassification | undefined);
    if (d.siteId) setSiteId(d.siteId);
    setDueDate(d.dueDate ? dayjs(d.dueDate) : null);
    setRestored(true);
  }, [isOpen, draftKey]);
  useEffect(() => {
    if (!isOpen || !draftKey || !(title.trim() || description.trim())) return;
    saveDraft(draftKey, {
      workflowId, title, description, priorityId, severityId, departmentId, siteId, assigneeId, classification,
      dueDate: dueDate?.toISOString(),
    });
  }, [isOpen, draftKey, workflowId, title, description, priorityId, severityId, departmentId, siteId, assigneeId, classification, dueDate]);

  // Default the new ticket's site to the navbar's active site when the drawer
  // opens, so tickets are raised in the site the user is currently viewing.
  const activeSiteId = useSiteStore((s) => s.selectedSiteId);
  useEffect(() => {
    if (isOpen && activeSiteId && !siteId) setSiteId(activeSiteId);
  }, [isOpen, activeSiteId, siteId]);

  const selectedWorkflow = useMemo(
    () => activeWorkflows.find((w) => w.id === workflowId),
    [activeWorkflows, workflowId],
  );

  const reset = () => {
    setWorkflowId(undefined);
    setWorkflowSearch('');
    setAssigneeId(undefined);
    setFiles([]);
    setRestored(false);
    setTitle('');
    setDescription('');
    setPriorityId(undefined);
    setDepartmentId(undefined);
    setSiteId(undefined);
    setSeverityId(undefined);
    setDueDate(null);
    setClassification(undefined);
  };

  const handleClose = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const discard = () => {
    if (draftKey) clearDraft(draftKey);
    reset();
  };

  const addFiles = (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    const tooBig = chosen.filter((f) => f.size > MAX_FILE);
    if (tooBig.length) toast.error(`Larger than 10 MB, not added: ${tooBig.map((f) => f.name).join(', ')}`);
    setFiles((cur) => [...cur, ...chosen.filter((f) => f.size <= MAX_FILE && !cur.some((c) => c.name === f.name && c.size === f.size))]);
    if (fileInput.current) fileInput.current.value = '';
  };

  // A kept draft may name a workflow that has since been replaced: choose again then.
  const step = selectedWorkflow ? 1 : 0;
  const matching = activeWorkflows.filter((w) =>
    [w.name, w.type?.name, w.site?.name].some((v) => v?.toLowerCase().includes(workflowSearch.trim().toLowerCase())),
  );
  const canSubmit =
    !!workflowId &&
    title.trim().length > 0 &&
    (!requireSeverity || !!severityId) &&
    (!requireClassification || !!classification);

  const trimmedTitle = title.trim();
  const titleTooShort = trimmedTitle.length > 0 && trimmedTitle.length < 8;

  const handleSubmit = async () => {
    if (!workflowId) return toast.error('Pick a workflow');
    if (!title.trim()) return toast.error('Title is required');
    if (requireSeverity && !severityId) return toast.error('Severity is required');
    if (requireClassification && !classification) return toast.error('Classification is required');
    let result: Awaited<ReturnType<typeof raise.mutateAsync>>;
    try {
      result = await raise.mutateAsync({
        workflowId,
        title: title.trim(),
        description: description.trim() || undefined,
        priorityId: priorityId || null,
        departmentId: departmentId || null,
        siteId: siteId || null,
        severityId: severityId || null,
        dueDate: dueDate ? dueDate.toISOString() : null,
        classification: classification ?? null,
        ...(assigneeId ? { assigneeId } : {}),
      });
    } catch (err) {
      toast.error(apiError(err, 'The ticket could not be raised.'));
      return;
    }
    // The ticket exists from here on: a file that fails must not look like a
    // failed ticket, or it would be raised twice.
    if (draftKey) clearDraft(draftKey);
    setSending(true);
    const failed: string[] = [];
    for (const f of files) {
      try {
        await api.post(`/tickets/${result.ticketId}/files`, { file_name: f.name, mime_type: f.type || 'application/octet-stream', content_base64: await fileToBase64(f) });
      } catch (err) {
        failed.push(`${f.name} (${apiError(err, 'could not be sent')})`);
      }
    }
    setSending(false);
    toast.success(`${result.uniqueId} raised`);
    if (failed.length) toast.error(`Not attached: ${failed.join(', ')}. Add them again from the Files tab.`, { duration: 10_000 });
    reset();
    onClose();
    navigate(`/tickets/${result.ticketId}`);
  };

  return (
    <Drawer
      title={<span className="text-base font-semibold">{drawerTitle}</span>}
      open={isOpen}
      onClose={handleClose}
      width={600}
      placement="right"
      destroyOnClose
      maskClosable={!busy}
      footer={
        <div className="flex items-center justify-between gap-2">
          <AntButton onClick={handleClose} disabled={busy}>Cancel</AntButton>
          {step === 1 && (
            <AntButton type="primary" onClick={handleSubmit} loading={busy} disabled={!canSubmit} icon={<CheckCircle2 size={14} />}>
              {sending ? 'Sending files' : submitLabel}
            </AntButton>
          )}
        </div>
      }
    >
      {step === 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">What do you want to raise?</h2>
          {activeWorkflows.length > 6 && (
            <AntInput
              size="large" allowClear prefix={<Search size={15} className="text-gray-400" />} aria-label="Search workflows"
              placeholder="Search" value={workflowSearch} onChange={(e) => setWorkflowSearch(e.target.value)}
            />
          )}
          {loadingWorkflows ? (
            <p role="status" className="py-8 text-center text-sm text-gray-500">Loading…</p>
          ) : matching.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-600">
              {activeWorkflows.length === 0 ? 'There is no active workflow you can use here. Ask an administrator to publish one or give you access.' : 'Nothing matches your search.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {matching.map((w) => (
                <li key={w.id}>
                  <button
                    type="button" onClick={() => setWorkflowId(w.id)}
                    className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:border-[#C9A84C] hover:bg-[#C9A84C]/5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-gray-900">{displayWorkflowName(w)}</span>
                      <span className="block truncate text-xs text-gray-600">
                        {[w.type?.name !== w.name ? w.type?.name : null, w.site?.name, w.steps?.length ? `${w.steps.length} steps` : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-gray-400" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          {restored && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
              <span>We kept what you typed last time.{' '}Files need to be chosen again.</span>
              <button type="button" className="font-medium underline" onClick={discard}>Start again</button>
            </div>
          )}
          {selectedWorkflow && (
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-900">{displayWorkflowName(selectedWorkflow)}</span>
                {!onlyOne && (
                  <AntButton size="small" type="link" icon={<ArrowLeftIcon size={13} />} onClick={() => setWorkflowId(undefined)} disabled={busy}>Change</AntButton>
                )}
              </div>
              {!!selectedWorkflow.steps?.length && (
                <ol aria-label="Steps" className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-gray-600">
                  {selectedWorkflow.steps.map((name, i) => (
                    <li key={`${name}${i}`} className="inline-flex items-center gap-1">
                      {i > 0 && <ChevronRight size={12} className="text-gray-400" />}{name}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <Field label="Title" required help={titleHelp}>
            <AntInput
              size="large"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={250}
              placeholder={titlePlaceholder}
              autoFocus
              showCount
              status={titleTooShort ? 'warning' : undefined}
            />
            {titleTooShort && (
              <p className="mt-1 text-[11px] text-amber-600">
                This title looks very short — consider naming the specific product, batch, or
                parameter involved so it's identifiable in lists and search.
              </p>
            )}
          </Field>

          <Field
            label={
              <span>
                Description <span className="text-gray-400 font-normal">(optional)</span>
              </span>
            }
          >
            <AntInput.TextArea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={5000}
              rows={5}
              placeholder="Brief context for reviewers…"
              showCount
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <CalendarDays size={12} className="text-gray-400" />
                  Due date <span className="text-gray-400 font-normal">(optional)</span>
                </span>
              }
            >
              <AntDatePicker
                value={dueDate}
                onChange={(d) => setDueDate(d)}
                size="large"
                style={{ width: '100%' }}
                format="DD MMM YYYY"
                disabledDate={(d) => d.isBefore(dayjs().startOf('day'))}
                placeholder="Pick a target date"
              />
            </Field>

            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <TagIcon size={12} className="text-gray-400" />
                  Classification{' '}
                  {requireClassification ? (
                    <span className="text-rose-500">*</span>
                  ) : (
                    <span className="text-gray-400 font-normal">(optional)</span>
                  )}
                </span>
              }
            >
              <AntSelect
                value={classification}
                onChange={(v) => setClassification(v)}
                allowClear={!requireClassification}
                placeholder="Uncategorised"
                size="large"
                style={{ width: '100%' }}
                options={CLASSIFICATION_OPTIONS}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <Flag size={12} className="text-gray-400" />
                  Priority <span className="text-gray-400 font-normal">(optional)</span>
                  {priorityHint && (
                    <Tooltip title={priorityHint}>
                      <Info size={12} className="text-gray-400 cursor-help" />
                    </Tooltip>
                  )}
                </span>
              }
            >
              <AntSelect
                value={priorityId}
                onChange={(v) => setPriorityId(v)}
                allowClear
                placeholder="No priority"
                size="large"
                style={{ width: '100%' }}
                options={priorities.map((p) => {
                  const tone = PRIORITY_TONE[p.name.toLowerCase()] ?? '#94A3B8';
                  return {
                    value: p.id,
                    label: (
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="inline-block w-2 h-2 rounded-full"
                          style={{ background: tone }}
                        />
                        {p.name}
                      </span>
                    ),
                  };
                })}
              />
            </Field>

            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <AlertOctagon size={12} className="text-gray-400" />
                  Severity{' '}
                  {requireSeverity ? (
                    <span className="text-rose-500">*</span>
                  ) : (
                    <span className="text-gray-400 font-normal">(optional)</span>
                  )}
                </span>
              }
            >
              <AntSelect
                value={severityId}
                onChange={(v) => setSeverityId(v)}
                allowClear={!requireSeverity}
                placeholder="No severity"
                size="large"
                style={{ width: '100%' }}
                options={severities.map((s) => ({
                  value: s.id,
                  label: (
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="inline-block w-2 h-2 rounded-full"
                        style={{ background: s.color ?? '#94A3B8' }}
                      />
                      {s.name}
                    </span>
                  ),
                }))}
              />
            </Field>

            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <Building2 size={12} className="text-gray-400" />
                  Department <span className="text-gray-400 font-normal">(optional)</span>
                </span>
              }
            >
              <AntSelect
                value={departmentId}
                onChange={(v) => setDepartmentId(v)}
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="No department"
                size="large"
                style={{ width: '100%' }}
                options={departments.map((d) => ({
                  value: d.id,
                  label: `${d.code} · ${d.name}`,
                }))}
              />
            </Field>

            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <MapPin size={12} className="text-gray-400" />
                  Site <span className="text-gray-400 font-normal">(optional)</span>
                </span>
              }
            >
              <AntSelect
                value={siteId}
                onChange={(v) => setSiteId(v)}
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="No site"
                size="large"
                style={{ width: '100%' }}
                options={sites.map((s) => ({
                  value: s.id,
                  label: 'code' in s && s.code ? `${s.code} · ${s.name}` : s.name,
                }))}
              />
            </Field>
          </div>

          <Field
            label={
              <span className="flex items-center gap-1.5">
                <UserCheck size={12} className="text-gray-400" />
                Assign to <span className="text-gray-400 font-normal">(optional)</span>
              </span>
            }
            help="They are told straight away. Left empty, the workflow's own first owner is used, if it has one."
          >
            <AntSelect
              value={assigneeId} onChange={(v) => setAssigneeId(v)} allowClear showSearch optionFilterProp="label"
              placeholder="No one yet" size="large" style={{ width: '100%' }}
              options={(people?.items ?? []).map((p) => ({ value: p.id, label: p.isAvailable ? p.name : `${p.name} (out of office)` }))}
            />
          </Field>

          <Field label={<span>Files <span className="text-gray-400 font-normal">(optional, up to 10 MB each)</span></span>}>
            <input ref={fileInput} type="file" multiple className="hidden" aria-label="Choose files" onChange={(e) => addFiles(e.target.files)} />
            {files.length > 0 && (
              <ul className="mb-2 space-y-1">
                {files.map((f, i) => (
                  <li key={`${f.name}${f.size}`} className="flex items-center gap-2 rounded-md bg-gray-50 px-3 py-1.5 text-sm text-gray-800">
                    <Paperclip size={13} className="shrink-0 text-gray-400" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <button type="button" aria-label={`Remove ${f.name}`} disabled={busy} className="text-gray-400 hover:text-red-600" onClick={() => setFiles((cur) => cur.filter((_, x) => x !== i))}><X size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
            <AntButton icon={<Paperclip size={14} />} onClick={() => fileInput.current?.click()} disabled={busy}>Add files</AntButton>
          </Field>
        </div>
      )}
    </Drawer>
  );
}

interface FieldProps {
  label: React.ReactNode;
  help?: string;
  required?: boolean;
  children: React.ReactNode;
}

function Field({ label, help, required, children }: FieldProps) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-700 mb-1.5">
        {label}
        {required && <span className="text-rose-500 ml-0.5">*</span>}
      </label>
      {children}
      {help && <p className="mt-1 text-[11px] text-gray-500">{help}</p>}
    </div>
  );
}
