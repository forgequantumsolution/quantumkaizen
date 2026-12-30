import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams } from 'react-router-dom';
import { App, Button, Spin } from 'antd';
import { ArrowLeft, Printer, BadgeCheck, Ban } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './resources/SignDialog';
import { useHasPermission, useAuthStore } from '@/stores/authStore';
import { A4Preview, CoaDocument, coaDocMeta, useCoaPrint } from './CoaDocument';
import { useCoa, useCoaDocument, useIssueCoa, useRevokeCoa, COA_STATUS_BADGE } from '@/lib/api/coa';

function extractErr(err: unknown): string {
  return (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Operation failed';
}

export default function CoaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { message } = App.useApp();
  const canIssue = useHasPermission('coa.issue');
  const { data: coa, isLoading } = useCoa(id);
  const { data: doc } = useCoaDocument(id);
  const userName = useAuthStore((st) => st.user?.name);
  const pr = useCoaPrint();
  const issueMut = useIssueCoa(id ?? '');
  const revokeMut = useRevokeCoa(id ?? '');
  const [issueOpen, setIssueOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);

  if (isLoading || !coa) {
    return <PageContainer><div className="flex items-center justify-center py-32"><Spin /></div></PageContainer>;
  }

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/lims/coa" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft size={14} /> Back</Link>
          <span className="font-mono text-sm text-gray-900">{coa.coa_number}</span>
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${COA_STATUS_BADGE[coa.status]}`}>{coa.status}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {coa.status === 'DRAFT' && canIssue && (
            <Button type="primary" icon={<BadgeCheck size={14} />} onClick={() => setIssueOpen(true)}>Issue</Button>
          )}
          {coa.status === 'ISSUED' && canIssue && (
            <Button danger icon={<Ban size={14} />} onClick={() => setRevokeOpen(true)}>Revoke</Button>
          )}
          <Button icon={<Printer size={14} />} disabled={!doc} loading={pr.printing} onClick={() => doc && pr.print(doc, userName)}>Print / Save as PDF</Button>
        </div>
      </div>

      <div className="max-w-[900px] mx-auto">
        {doc
          ? <A4Preview footerRef={coaDocMeta(doc).footerRef}><CoaDocument doc={doc} printedBy={userName} /></A4Preview>
          : <div className="flex items-center justify-center py-32"><Spin /></div>}
      </div>
      <ConnectedRecords type="Coa" id={coa.id} className="mx-auto mt-4 max-w-[900px] print:hidden" />
      {pr.portal}

      <SignDialog
        open={issueOpen}
        title="Issue Certificate"
        description="Issuing locks the result snapshot and produces a verifiable QR certificate. Every test must be review-approved with no open investigation, and the issuer must not be the person who generated the certificate."
        confirmLabel="Sign & issue"
        loading={issueMut.isPending}
        onCancel={() => setIssueOpen(false)}
        onConfirm={async (v: SignValues) => {
          try { await issueMut.mutateAsync(v); message.success('Certificate issued'); setIssueOpen(false); }
          catch (e) { message.error(extractErr(e)); }
        }}
      />
      <SignDialog
        open={revokeOpen}
        title="Revoke Certificate"
        description="A revoked certificate no longer verifies. State why it is being withdrawn."
        confirmLabel="Sign & revoke"
        danger
        loading={revokeMut.isPending}
        onCancel={() => setRevokeOpen(false)}
        onConfirm={async (v: SignValues) => {
          try { await revokeMut.mutateAsync(v); message.success('Certificate revoked'); setRevokeOpen(false); }
          catch (e) { message.error(extractErr(e)); }
        }}
      />
    </PageContainer>
  );
}
