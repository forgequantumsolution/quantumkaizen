import { formatDate } from '@/lib/utils';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { App, Button, Input, Modal, Spin, Tabs } from 'antd';
import {
  ArrowLeft, Edit3, GitBranch, Archive, Trash2, FileText, Send, X, ShieldCheck, CalendarCheck, Printer, Download, CheckCircle2,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useDocument,
  useSubmitDocument,
  useApproveDocument,
  useRejectDocument,
  useReviseDocument,
  useRetireDocument,
  useDeleteDocument,
  useMarkReviewed,
  useDocumentReceipts,
  useAcknowledgeRead,
  DOC_TYPE_LABELS,
  type DocVersion,
} from '@/lib/api/dms';
import RichTextEditor from './RichTextEditor';
import EntityAuditTrail from '@/components/shared/EntityAuditTrail';
import RiskLinkPanel from '@/components/risk/RiskLinkPanel';
import RiskProfileChip from '@/components/risk/RiskProfileChip';
import DocFileViewer from './DocFileViewer';
import DocStatusBadge from './DocStatusBadge';
import AcknowledgementPanel from './AcknowledgementPanel';
import { printStamped, printFormatOf } from './stampedPrint';
import { useDocumentControl, printLogKey, errorText, type VersionStatus } from './api';
import ControlledCopiesPanel from './components/ControlledCopiesPanel';
import ChangeRequestsPanel from './components/ChangeRequestsPanel';
import DistributionPanel from './components/DistributionPanel';
import PrintLogPanel from './components/PrintLogPanel';
import { Tag, day, type Tone } from './components/shared';

const TABS = ['content', 'versions', 'copies', 'changes', 'distribution', 'prints', 'history'] as const;
type TabKey = (typeof TABS)[number];
const VERSION_TONE: Record<VersionStatus, Tone> = { DRAFT: 'neutral', IN_REVIEW: 'warn', APPROVED: 'info', EFFECTIVE: 'good', SUPERSEDED: 'neutral', OBSOLETE: 'bad' };

export default function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { modal, message } = App.useApp();

  const { data: doc, isLoading } = useDocument(id);
  const qc = useQueryClient();

  // The tab lives in the URL so lists and the dashboard can link straight to one.
  const [params, setParams] = useSearchParams();
  const tab: TabKey = TABS.includes(params.get('tab') as TabKey) ? (params.get('tab') as TabKey) : 'content';
  const setTab = (t: string) => {
    const next = new URLSearchParams(params);
    if (t === 'content') next.delete('tab'); else next.set('tab', t);
    setParams(next, { replace: true });
  };

  // Document control: status of each version and a version waiting for its date.
  // Absent (not an error for this page) until the database migration is applied.
  const { data: control } = useDocumentControl(id);
  const canPrint = useHasPermission('document.print');
  const receipts = useDocumentReceipts(doc?.status === 'EFFECTIVE' ? id : undefined);
  const ackMut = useAcknowledgeRead(id ?? '');
  const [printing, setPrinting] = useState<string | null>(null);
  const [effectiveOn, setEffectiveOn] = useState('');

  const canEdit = useHasPermission('document.update');
  const canApprove = useHasPermission('document.approve');
  const canIssue = useHasPermission('document.issue');
  const canDelete = useHasPermission('document.delete');

  const submitMut = useSubmitDocument(id ?? '');
  const approveMut = useApproveDocument(id ?? '');
  const rejectMut = useRejectDocument(id ?? '');
  const reviseMut = useReviseDocument(id ?? '');
  const retireMut = useRetireDocument(id ?? '');
  const reviewMut = useMarkReviewed(id ?? '');
  const deleteMut = useDeleteDocument();

  const [approveOpen, setApproveOpen] = useState(false);
  const [credential, setCredential] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');

  if (isLoading || !doc) {
    return (
      <PageContainer>
        <div className="flex items-center justify-center py-32"><Spin /></div>
      </PageContainer>
    );
  }

  const working = doc.working_version;
  const view = doc.current_version ?? doc.working_version;

  const reviewDueMs = doc.review_due_date ? new Date(doc.review_due_date).getTime() : null;
  const reviewState: 'overdue' | 'soon' | null =
    doc.status === 'EFFECTIVE' && reviewDueMs !== null
      ? reviewDueMs <= Date.now()
        ? 'overdue'
        : reviewDueMs <= Date.now() + 30 * 864e5
          ? 'soon'
          : null
      : null;

  const handleSubmit = () =>
    modal.confirm({
      title: 'Submit for review?',
      content: 'The document will be routed for approval. You can still revise after rejection.',
      okText: 'Submit',
      centered: true,
      onOk: async () => {
        try { await submitMut.mutateAsync(); message.success('Submitted for review'); }
        catch (e) { message.error(extractErr(e)); }
      },
    });

  const handleApprove = async () => {
    if (!credential.trim()) return message.error('Enter your signature credential');
    try {
      // A chosen date means "effective from the start of that day"; no date means now.
      const effectiveDate = effectiveOn ? new Date(`${effectiveOn}T00:00:00`).toISOString() : null;
      await approveMut.mutateAsync({ credential, ...(effectiveDate ? { effective_date: effectiveDate } : {}) });
      setApproveOpen(false);
      setCredential('');
      setEffectiveOn('');
      qc.invalidateQueries({ queryKey: ['dms'] });
      message.success(effectiveDate ? `Approved: effective on ${day(effectiveDate)}` : 'Approved & made effective');
    } catch (e) { message.error(extractErr(e)); }
  };

  /** Print or download through the server, which stamps the copy and records it. */
  const takeCopy = async (v: DocVersion, action: 'PRINT' | 'DOWNLOAD') => {
    const format = printFormatOf(v);
    setPrinting(`${v.id}:${action}`);
    try {
      const out = await printStamped({
        documentId: doc.id, action, versionId: v.id,
        fallbackName: format === 'ORIGINAL' ? v.file_name ?? `${doc.doc_number}_v${v.version_label}` : `${doc.doc_number}_v${v.version_label}`,
      });
      message.success(out.stamped ? (action === 'PRINT' ? 'Stamped copy opened for printing. The print is recorded.' : 'Stamped copy downloaded. The download is recorded.') : 'Original file downloaded. It is recorded as not stamped.');
      qc.invalidateQueries({ queryKey: printLogKey(doc.id) });
    } catch (e) {
      message.error(errorText(e, e instanceof Error ? e.message : 'The copy could not be produced.'), 8);
    } finally {
      setPrinting(null);
    }
  };

  /** The print and download buttons a version offers, by how it is stored. */
  const copyButtons = (v: DocVersion, size: 'small' | 'middle' = 'middle') => {
    if (!canPrint) return null;
    const format = printFormatOf(v);
    const icon = size === 'small' ? 12 : 14;
    if (format === 'ORIGINAL') {
      return (
        <Button size={size} icon={<Download size={icon} />} loading={printing === `${v.id}:DOWNLOAD`} onClick={() => takeCopy(v, 'DOWNLOAD')}
          title="This file is not a PDF, so it cannot be stamped. The download is recorded as not stamped.">
          Download original
        </Button>
      );
    }
    return (
      <>
        <Button size={size} icon={<Printer size={icon} />} loading={printing === `${v.id}:PRINT`} onClick={() => takeCopy(v, 'PRINT')}
          title="Opens a copy stamped with its status, your name and the time. The print is recorded.">
          Print
        </Button>
        {format !== 'HTML' && (
          <Button size={size} icon={<Download size={icon} />} loading={printing === `${v.id}:DOWNLOAD`} onClick={() => takeCopy(v, 'DOWNLOAD')}
            title="Downloads a stamped PDF. The download is recorded.">
            Download
          </Button>
        )}
      </>
    );
  };
  const statusOf = (versionId: string) => control?.versions.find((x) => x.id === versionId) ?? null;

  const handleReject = async () => {
    if (!reason.trim()) return message.error('A reason is required');
    try {
      await rejectMut.mutateAsync({ reason });
      setRejectOpen(false);
      setReason('');
      message.success('Returned to draft');
    } catch (e) { message.error(extractErr(e)); }
  };

  const handleRevise = async () => {
    try { await reviseMut.mutateAsync({}); message.success('New draft revision started'); nav(`/dms/${doc.id}/edit`); }
    catch (e) {
      // A revision needs an approved change request: take the user to where one is raised.
      const code = (e as { response?: { data?: { error?: { details?: { code?: string } } } } }).response?.data?.error?.details?.code;
      if (code === 'REVISION_NEEDS_CHANGE_REQUEST') { message.info('Raise a change request to revise this document. Its approval opens the new revision.', 6); setTab('changes'); }
      else message.error(extractErr(e));
    }
  };

  const handleMarkReviewed = () =>
    modal.confirm({
      title: 'Mark periodic review complete?',
      content: 'Resets the next review due date 12 months out and records it on the audit trail.',
      okText: 'Mark Reviewed',
      centered: true,
      onOk: async () => {
        try { await reviewMut.mutateAsync({}); message.success('Periodic review recorded'); }
        catch (e) { message.error(extractErr(e)); }
      },
    });

  const handleRetire = () =>
    modal.confirm({
      title: 'Retire this document?',
      content: 'Retired documents are no longer effective but are retained for the record.',
      okText: 'Retire', okButtonProps: { danger: true }, centered: true,
      onOk: async () => {
        try { await retireMut.mutateAsync(); message.success('Document retired'); }
        catch (e) { message.error(extractErr(e)); }
      },
    });

  const handleDelete = () =>
    modal.confirm({
      title: `Delete ${doc.doc_number}?`,
      content: 'Only draft documents can be deleted. This cannot be undone.',
      okText: 'Delete', okButtonProps: { danger: true }, centered: true,
      onOk: async () => {
        try { await deleteMut.mutateAsync(doc.id); message.success('Deleted'); nav('/dms'); }
        catch (e) { message.error(extractErr(e)); }
      },
    });

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Link to="/dms" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft size={14} /> Back
          </Link>
          <span className="text-gray-300">·</span>
          <span className="font-mono text-sm text-gray-700">{doc.doc_number}</span>
          <DocStatusBadge status={doc.status} />
          {/* Self-hiding: only documents carrying linked risk show a chip. */}
          <RiskProfileChip entityType="Document" entityId={doc.id} showCount />
        </div>
        <div className="flex items-center gap-2">
          {view && copyButtons(view)}
          {canEdit && working && doc.status === 'DRAFT' && (
            <Button icon={<Edit3 size={14} />} onClick={() => nav(`/dms/${doc.id}/edit`)}>Edit Draft</Button>
          )}
          {canEdit && working && doc.status === 'DRAFT' && (
            <Button type="primary" icon={<Send size={14} />} onClick={handleSubmit} loading={submitMut.isPending}>
              Submit for Review
            </Button>
          )}
          {doc.status === 'IN_REVIEW' && canApprove && (
            <>
              <Button icon={<X size={14} />} danger onClick={() => setRejectOpen(true)}>Reject</Button>
              <Button type="primary" icon={<ShieldCheck size={14} />} onClick={() => setApproveOpen(true)}>
                Approve &amp; Sign
              </Button>
            </>
          )}
          {canEdit && doc.status === 'EFFECTIVE' && !working && (
            <Button icon={<GitBranch size={14} />} onClick={handleRevise} loading={reviseMut.isPending}>Revise</Button>
          )}
          {canIssue && doc.status === 'EFFECTIVE' && (
            <Button
              icon={<CalendarCheck size={14} />}
              onClick={handleMarkReviewed}
              loading={reviewMut.isPending}
            >
              Mark Reviewed
            </Button>
          )}
          {canIssue && (doc.status === 'EFFECTIVE' || doc.status === 'APPROVED') && (
            <Button icon={<Archive size={14} />} onClick={handleRetire}>Retire</Button>
          )}
          {canDelete && doc.status === 'DRAFT' && (
            <Button danger icon={<Trash2 size={14} />} onClick={handleDelete}>Delete</Button>
          )}
        </div>
      </div>

      {/* Header card */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <h2 className="text-lg font-semibold text-gray-900 mb-1 flex items-center gap-2">
          <FileText size={18} className="text-gray-400" />
          {doc.title}
        </h2>
        {doc.description && <p className="text-sm text-gray-600 mb-3">{doc.description}</p>}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <Field label="Type" value={DOC_TYPE_LABELS[doc.type]} />
          <Field label="Owner" value={doc.owner_name ?? '—'} />
          <Field label="Department" value={doc.department_name ?? '—'} />
          <Field label="Effective Version" value={view?.version_label ?? '—'} />
          <Field label="Effective Date" value={doc.effective_date ? formatDate(doc.effective_date) : '—'} />
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide">Review Due</div>
            <div className="text-sm text-gray-900 mt-0.5 flex items-center gap-1.5">
              {doc.review_due_date ? formatDate(doc.review_due_date) : '—'}
              {reviewState && (
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                    reviewState === 'overdue'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {reviewState === 'overdue' ? 'Overdue' : 'Due soon'}
                </span>
              )}
            </div>
          </div>
          <Field label="Format" value={view?.content_type === 'FILE' ? 'Uploaded file' : 'Online editor'} />
        </div>
      </div>

      {/* A version that is approved and waiting for its effective date */}
      {control?.scheduled && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
          Version <b>{control.scheduled.version_label}</b> is approved and becomes effective on <b>{day(control.scheduled.effective_at)}</b>.
          {doc.current_version ? ` Version ${doc.current_version.version_label} stays in force until then.` : ''}{' '}
          <button type="button" className="font-medium underline" onClick={() => setTab('distribution')}>Details</button>
        </div>
      )}

      {/* Risks this document is linked to. Self-hiding when there are none, so
          documents outside the risk chain are unaffected. */}
      <RiskLinkPanel entityType="Document" entityId={doc.id} className="mb-4" />
      <ConnectedRecords type="Document" id={doc.id} className="mb-4" />

      <Tabs
        activeKey={tab}
        onChange={setTab}
        destroyOnHidden
        items={[
          {
            key: 'content',
            label: 'Content',
            children: (
              <>
                {/* The reader's own step, kept next to what they have to read. */}
                {doc.status === 'EFFECTIVE' && receipts.data?.my_status === 'PENDING' && (
                  <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                    <span className="min-w-0 flex-1">You have been asked to read this document. Confirm once you have read and understood it.</span>
                    <Button
                      type="primary"
                      icon={<CheckCircle2 size={14} />}
                      loading={ackMut.isPending}
                      onClick={() => ackMut.mutateAsync().then(() => { message.success('Acknowledged: read and understood'); }, (e) => { message.error(extractErr(e)); })}
                    >
                      Read and understood
                    </Button>
                  </div>
                )}
                <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
                  <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2">
                    Document Content {view ? `· v${view.version_label}` : ''}
                  </div>
                  {!view ? (
                    <div className="py-8 text-center text-sm text-gray-400">No content yet.</div>
                  ) : view.content_type === 'FILE' ? (
                    <DocFileViewer fileName={view.file_name} fileMime={view.file_mime} fileSize={view.file_size} fileData={view.file_data} controlled />
                  ) : view.content ? (
                    <RichTextEditor key={view.id} value={view.content} editable={false} />
                  ) : (
                    <div className="py-8 text-center text-sm text-gray-400">No content yet.</div>
                  )}
                </div>
              </>
            ),
          },
          {
            key: 'versions',
            label: `Versions (${doc.versions.length})`,
            children: (
              <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
                <h3 className="text-sm font-semibold text-gray-900 mb-1">Version history</h3>
                <p className="text-xs text-gray-500 mb-3">A copy of any version is stamped with that version's status: draft, superseded and obsolete versions say so across every page.</p>
                <ul className="divide-y divide-gray-100">
                  {doc.versions.map((v) => {
                    const st = statusOf(v.id);
                    return (
                      <li key={v.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                        <span className="font-mono text-blue-600 w-14">v{v.version_label}</span>
                        <span className="text-[10px] text-gray-500 uppercase w-12">{v.content_type === 'FILE' ? 'File' : 'Editor'}</span>
                        <span className="flex-1 min-w-[160px] text-gray-700 truncate">
                          {v.change_summary || (v.version === 1 ? 'Initial version' : 'Revision')}
                        </span>
                        {st ? (
                          <Tag tone={VERSION_TONE[st.status]}>{st.status_label}</Tag>
                        ) : (
                          <>
                            {v.id === doc.current_version_id && <Tag tone="good">Effective</Tag>}
                            {!v.is_locked && <Tag tone="neutral">Draft</Tag>}
                          </>
                        )}
                        <span className="text-[11px] text-gray-400 w-32 text-right">{v.author_name ?? '—'}</span>
                        <span className="text-[11px] text-gray-400 w-24 text-right">{formatDate(v.created_at)}</span>
                        <span className="flex w-[190px] justify-end gap-1.5">{copyButtons(v, 'small')}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ),
          },
          {
            key: 'copies',
            label: 'Controlled copies',
            children: <ControlledCopiesPanel documentId={doc.id} canRequest={doc.status !== 'RETIRED' && !!doc.current_version_id} />,
          },
          {
            key: 'changes',
            label: 'Change requests',
            children: <ChangeRequestsPanel document={{ id: doc.id, doc_number: doc.doc_number, title: doc.title }} />,
          },
          {
            key: 'distribution',
            label: 'Distribution & reads',
            children: (
              <>
                <DistributionPanel documentId={doc.id} isEffective={doc.status === 'EFFECTIVE'} />
                {/* Read & understood for the version in force (effective documents only) */}
                {doc.status === 'EFFECTIVE' && <AcknowledgementPanel documentId={doc.id} canAssign={canIssue} />}
              </>
            ),
          },
          { key: 'prints', label: 'Print log', children: <PrintLogPanel documentId={doc.id} /> },
          {
            key: 'history',
            label: 'History',
            children: (
              // Audit trail — every change to this controlled document, including who
              // viewed, printed or downloaded it. Distinct from Versions, which lists revisions.
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h3 className="text-sm font-semibold text-gray-900 mb-1">Audit trail</h3>
                <p className="text-xs text-gray-500 mb-3">
                  Every recorded action on this document and who performed it.
                </p>
                <EntityAuditTrail entityType="Document" entityId={doc.id} compact />
              </div>
            ),
          },
        ]}
      />

      {/* Approve (e-signature) modal */}
      <Modal
        title="Approve & e-sign"
        open={approveOpen}
        onCancel={() => { setApproveOpen(false); setCredential(''); setEffectiveOn(''); }}
        onOk={handleApprove}
        okText={effectiveOn ? 'Sign & schedule' : 'Sign & Make Effective'}
        okButtonProps={{ loading: approveMut.isPending }}
        centered
      >
        <p className="text-sm text-gray-600 mb-3">
          By signing you approve <span className="font-mono">{doc.doc_number}</span> v{working?.version_label} and make it
          the effective controlled version{effectiveOn ? ' from the date below' : ''}. Re-enter your signature PIN (or account password) to confirm — 21 CFR Part 11.
        </p>
        <Input.Password
          value={credential}
          onChange={(e) => setCredential(e.target.value)}
          placeholder="Signature PIN or password"
          onPressEnter={handleApprove}
          autoFocus
        />
        <label className="mt-3 block text-[13px] font-medium text-gray-800">
          Effective date (optional)
          <Input
            className="mt-1"
            type="date"
            value={effectiveOn}
            min={new Date(Date.now() + 864e5).toISOString().slice(0, 10)}
            onChange={(e) => setEffectiveOn(e.target.value)}
          />
        </label>
        <p className="mt-1 text-[12px] text-gray-500">
          {effectiveOn
            ? 'The version is approved now and becomes effective on that date. The version in force stays in force until then; on the date it is superseded, its controlled copies are recalled and reading is assigned to the distribution list.'
            : 'Leave empty to make the version effective now.'}
        </p>
      </Modal>

      {/* Reject modal */}
      <Modal
        title="Reject document"
        open={rejectOpen}
        onCancel={() => { setRejectOpen(false); setReason(''); }}
        onOk={handleReject}
        okText="Reject"
        okButtonProps={{ danger: true, loading: rejectMut.isPending }}
        centered
      >
        <p className="text-sm text-gray-600 mb-2">Provide a reason — it is recorded on the audit trail and returns the document to draft.</p>
        <Input.TextArea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for rejection…" />
      </Modal>
    </PageContainer>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] text-gray-500 uppercase tracking-wide">{label}</div>
      <div className="text-sm text-gray-900 mt-0.5">{value}</div>
    </div>
  );
}

function extractErr(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ??
    'Operation failed'
  );
}
