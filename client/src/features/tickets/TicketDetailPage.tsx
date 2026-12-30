import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { App } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { cn, formatDate } from '@/lib/utils';
import { Button, Card, Spinner, Tabs } from '@/components/ui';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';
import { AttachmentsPanel } from '@/components/record/RecordParts';
import { useRecordFiles } from '@/components/record/recordApi';
import { useDeleteTicket, useTicket, useTicketComments, useTicketDocs, useTicketTrack, type TicketDetail } from '@/lib/api/ticket';
import { useTicketFormHistory, useTicketStageForms } from '@/lib/api/stageForm';
import { useWorkflowTypes } from '@/lib/api/workflowLookups';
import { findingTypeReadKey, findingTypeCreateKey } from '@/lib/navAccess';
import FindingsTab from './detail/FindingsTab';
import ActionBar from './detail/ActionBar';
import ApprovalsTimeline from './detail/ApprovalsTimeline';
import CommentsTab from './detail/CommentsTab';
import DocsTab from './detail/DocsTab';
import TimelineTab from './detail/TimelineTab';
import TicketHeaderCard from './detail/TicketHeaderCard';
import StageFormSection from './detail/StageFormSection';
import AuditComplianceCard from './detail/AuditComplianceCard';
import AuditCapaChildrenCard from './detail/AuditCapaChildrenCard';
import TicketFormHistory from './detail/TicketFormHistory';
import { type SelectedStageInfo } from './detail/TicketFlowCanvas';
import StageTabs from './detail/StageTabs';
import EntityAuditTrail from '@/components/shared/EntityAuditTrail';
import TicketSidebar from './detail/TicketSidebar';
import TicketDetailsTab from './detail/TicketDetailsTab';
import { QualityToolsBanner, QualityToolsPanel, useQualityToolTabs } from '@/features/quality-tools/QualityTools';

export default function TicketDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const userId = useAuthStore((s) => s.user?.id);
  const workRef = useRef<HTMLDivElement>(null);
  const deleteTicket = useDeleteTicket();
  const { modal } = App.useApp();

  const [selectedStage, setSelectedStage] = useState<SelectedStageInfo | null>(null);
  const [tab, setTab] = useState('work');

  useEffect(() => {
    setSelectedStage(null);
    setTab('work');
  }, [id]);

  const { data: ticket, isLoading, error } = useTicket(id);
  const { data: trackRows } = useTicketTrack(id);
  const { data: comments } = useTicketComments(id);
  const { data: files } = useRecordFiles(`/tickets/${id}`, !!id);
  const { data: links } = useTicketDocs(id);

  // Field-level edits to stage-form answers live on the FormSubmission rows,
  // not the Ticket row — fold their audit history into the ticket's so the
  // History tab shows who changed "Verified By" etc., not just ticket-level
  // fields like title/priority.
  //
  // Both sources are needed: /form-submissions deliberately omits the CURRENT
  // stage (StageFormSection owns that view), and the current stage's form is
  // precisely the one being actively edited — so on its own it would miss the
  // edits that matter most.
  const { data: formHistoryData } = useTicketFormHistory(ticket?.id);
  const { data: stageFormsData } = useTicketStageForms(ticket?.id);
  const formSubmissionRefs = useMemo(() => {
    const ids = [
      ...(formHistoryData?.submissions ?? []).map((s) => s.id),
      ...(stageFormsData?.bindings ?? [])
        .map((b) => b.latestSubmission?.id)
        .filter((id): id is string => !!id),
    ];
    return Array.from(new Set(ids)).map((submissionId) => ({
      entityType: 'FormSubmission',
      entityId: submissionId,
    }));
  }, [formHistoryData, stageFormsData]);

  // Per-type gating with the global `ticket.*` master as the OR-bridge fallback.
  // The type comes from the ticket's (root) flow; null → only the global key grants.
  const typeId = ticket?.flows[0]?.workflow.typeId ?? null;
  const canForType = (action: string) =>
    hasPermission(`ticket.${action}`) ||
    (!!typeId && hasPermission(`wf_type.${typeId}.${action}`));
  const canTransition = canForType('transition');
  const canUpdate = canForType('update');
  const canDelete = canForType('delete');

  // Findings capability is per WorkflowType (flag on the type) AND per-type
  // RBAC: the tab shows only when the type supports findings and the user holds
  // this type's `finding.<id>.read` key; the Add/Raise buttons need `.create`.
  const { data: wfTypes } = useWorkflowTypes();
  const supportsFindings =
    wfTypes?.find((t) => t.id === typeId)?.supportsFindings ?? false;
  const canReadFindings = !!typeId && hasPermission(findingTypeReadKey(typeId));
  const canManageFindings = !!typeId && hasPermission(findingTypeCreateKey(typeId));
  const showFindings = supportsFindings && canReadFindings;
  // Built-in investigation / impact / effectiveness tools: extra tabs on
  // deviation, CAPA and change control records only (none for other types).
  const qualityTools = useQualityToolTabs(ticket?.id);
  const commentCount = comments?.total ?? 0;
  const fileCount = (files?.data ?? []).filter((f) => f.status === 'ACTIVE').length + (links?.length ?? 0);
  const tabs = useMemo(
    () => [
      { id: 'work', label: 'Work' },
      { id: 'details', label: 'Details' },
      ...(showFindings ? [{ id: 'findings', label: 'Findings' }] : []),
      ...qualityTools.tabs,
      { id: 'comments', label: 'Comments', count: commentCount || undefined },
      { id: 'files', label: 'Files', count: fileCount || undefined },
      { id: 'history', label: 'History' },
    ],
    [showFindings, qualityTools.tabs, commentCount, fileCount],
  );

  const handleDelete = () => {
    if (!ticket) return;
    modal.confirm({
      title: 'Delete ticket',
      content: `Are you sure you want to delete ${ticket.uniqueId}?`,
      okText: 'Delete',
      okButtonProps: { danger: true },
      cancelText: 'Cancel',
      centered: true,
      onOk: async () => {
        try {
          await deleteTicket.mutateAsync(ticket.id);
          toast.success('Ticket deleted');
          navigate(-1);
        } catch (err) {
          const msg =
            (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data
              ?.error?.message ?? 'Failed to delete';
          toast.error(msg);
        }
      },
    });
  };

  if (isLoading) {
    return (
      <PageContainer>
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      </PageContainer>
    );
  }
  if (error || !ticket) {
    return (
      <PageContainer>
        <Card>
          <p className="text-sm text-red-600">This ticket could not be opened. It may have been deleted, or you may not have access to it.</p>
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="mt-3">
            <ArrowLeft size={14} />
            <span className="ml-1">Back to tickets</span>
          </Button>
        </Card>
      </PageContainer>
    );
  }

  const flow = ticket.flows[0];
  const isCompleted = !!flow?.isCompleted;
  const isRejected = !!flow?.isRejected;
  const isCreator = !!userId && ticket.createdBy?.id === userId;

  // Choosing a step the ticket is not on shows what was submitted there instead
  // of the current step's form.
  const currentCanonicalIds = flow?.currentStages.map((s) => s.canonicalId) ?? [];
  const currentPersistedIds = flow?.currentStages.map((s) => s.id) ?? [];
  const viewingOtherStage = !!selectedStage && !currentCanonicalIds.includes(selectedStage.canonicalId);
  const hasForms = (stageFormsData?.bindings?.length ?? 0) > 0;

  const showCurrentWork = () => {
    setSelectedStage(null);
    setTab('work');
    requestAnimationFrame(() => workRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <PageContainer>
      <div className="space-y-4">
        <TicketHeaderCard
          ticket={ticket}
          onBack={() => navigate(-1)}
          onDelete={handleDelete}
          canDelete={canDelete}
          isDeleting={deleteTicket.isPending}
        />

        {flow && (
          <StageTabs
            ticketId={ticket.id}
            currentStageIds={currentCanonicalIds}
            currentPersistedStageIds={currentPersistedIds}
            isCompleted={isCompleted}
            isRejected={isRejected}
            track={trackRows}
            selectedCanonicalId={selectedStage?.canonicalId ?? null}
            onStageSelect={(s) => { setSelectedStage(s); setTab('work'); }}
          />
        )}

        {isCompleted ? (
          <ClosedNote ticket={ticket} />
        ) : (
          <ActionBar
            ticketId={ticket.id}
            isOnHold={ticket.isOnHold}
            holdReason={ticket.holdReason}
            isCompleted={isCompleted}
            canTransition={canTransition}
            selectedStageCanonicalId={selectedStage?.canonicalId ?? null}
            onOpenForms={showCurrentWork}
          />
        )}

        {qualityTools.has && <QualityToolsBanner ticketId={ticket.id} onOpenTab={setTab} />}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4 items-start">
          <div className="min-w-0 scroll-mt-4" ref={workRef}>
            <div className="mb-3 overflow-x-auto">
              <Tabs tabs={tabs} activeTab={tab} onTabChange={setTab} />
            </div>

            {tab === 'work' && (
              <div className="space-y-4">
                {viewingOtherStage && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                    <span>Showing what was submitted at <span className="font-medium text-gray-900">{selectedStage.name}</span>.</span>
                    {!isCompleted && (
                      <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => setSelectedStage(null)}>
                        Back to the current step
                      </button>
                    )}
                  </div>
                )}
                {viewingOtherStage || isCompleted ? (
                  <TicketFormHistory
                    ticketId={ticket.id}
                    selectedStageId={selectedStage?.persistedId ?? null}
                    currentStageIds={currentPersistedIds}
                    isCompleted={isCompleted}
                  />
                ) : (
                  <>
                    <StageFormSection ticketId={ticket.id} ticketPriorityName={ticket.priority?.name} />
                    {stageFormsData && !hasForms && (
                      <Card>
                        <h3 className="text-sm font-semibold text-gray-900">What was asked for</h3>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm text-gray-700">{ticket.description || 'No description was given.'}</p>
                        <p className="mt-3 text-sm text-gray-500">This step has no form to fill in.</p>
                      </Card>
                    )}
                  </>
                )}
                {typeof ticket.customFields?.audit_register_id === 'string' && (
                  <>
                    <AuditComplianceCard registerId={ticket.customFields.audit_register_id} />
                    <AuditCapaChildrenCard registerId={ticket.customFields.audit_register_id} />
                  </>
                )}
              </div>
            )}

            {tab === 'details' && <TicketDetailsTab ticket={ticket} canEdit={canUpdate} />}

            {qualityTools.isToolTab(tab) && (
              <QualityToolsPanel ticketId={ticket.id} tab={tab} ticketTitle={ticket.title} />
            )}

            {tab === 'findings' && <FindingsTab ticketId={ticket.id} canCreate={canManageFindings} />}

            {tab === 'comments' && <CommentsTab ticketId={ticket.id} />}

            {tab === 'files' && (
              <div className="space-y-4">
                <AttachmentsPanel
                  base={`/tickets/${ticket.id}`}
                  canEdit={!isCompleted && (canUpdate || isCreator)}
                  canWithdraw={!isCompleted && canUpdate}
                  hint="Attach photographs, reports or other evidence"
                />
                <DocsTab ticketId={ticket.id} canUpdate={canUpdate && !isCompleted} />
              </div>
            )}

            {tab === 'history' && (
              <div className="space-y-4">
                <TimelineTab ticketId={ticket.id} />
                <ApprovalsTimeline ticketId={ticket.id} />
                <Card>
                  <h3 className="text-sm font-semibold text-gray-900">Audit trail</h3>
                  <p className="mb-3 mt-0.5 text-xs text-gray-500">Every recorded change to this ticket and its form answers, and who made it.</p>
                  <EntityAuditTrail entityType="Ticket" entityId={ticket.id} extraRefs={formSubmissionRefs} compact />
                </Card>
              </div>
            )}
          </div>

          <div className="lg:sticky lg:top-4">
            <TicketSidebar ticket={ticket} canUpdate={canUpdate} />
          </div>
        </div>
      </div>
    </PageContainer>
  );
}

/** Takes the place of the next step once there is none. */
function ClosedNote({ ticket }: { ticket: TicketDetail }) {
  const flow = ticket.flows[0]!;
  const Icon = flow.isRejected ? XCircle : CheckCircle2;
  const on = flow.isRejected ? flow.rejectedAt ?? flow.completedAt : flow.completedAt;
  return (
    <section aria-label="Outcome" className={cn('flex items-center gap-3 rounded-xl border border-l-4 border-gray-200 bg-white p-4 shadow-sm', flow.isRejected ? 'border-l-red-500' : 'border-l-emerald-500')}>
      <Icon size={20} className={flow.isRejected ? 'text-red-600' : 'text-emerald-600'} />
      <div>
        <h2 className="text-base font-semibold text-gray-900">{flow.isRejected ? 'Rejected' : 'Completed'}{on ? ` on ${formatDate(on)}` : ''}</h2>
        <p className="text-sm text-gray-600">This ticket is closed. The record is read-only.</p>
      </div>
    </section>
  );
}
