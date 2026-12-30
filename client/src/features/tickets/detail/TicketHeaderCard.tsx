import { useMemo } from 'react';
import { Dropdown } from 'antd';
import { ArrowLeft, Clock, MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui';
import { useTicketSla } from '@/lib/api/sla';
import { useCountdown } from '@/hooks/useCountdown';
import { cn, formatDate, formatDateTime } from '@/lib/utils';
import TicketStatusBadge from '../shared/TicketStatusBadge';
import DownloadReportButton from '../report/DownloadReportButton';
import type { TicketDetail } from '@/lib/api/ticket';

interface Props {
  ticket: TicketDetail;
  onBack: () => void;
  onDelete: () => void;
  canDelete: boolean;
  isDeleting: boolean;
}

export default function TicketHeaderCard({ ticket, onBack, onDelete, canDelete, isDeleting }: Props) {
  const flow = ticket.flows[0];
  const { data: slaData } = useTicketSla(ticket.id);
  const sla = useMemo(
    () => (slaData?.timers ?? []).find((t) => ['RUNNING', 'PAUSED', 'EXTENDED', 'BREACHED'].includes(t.status)) ?? null,
    [slaData],
  );
  const countdown = useCountdown(sla?.deadline ?? null);
  const late = sla?.status === 'BREACHED' || countdown?.isBreached === true;

  return (
    <header className="flex flex-wrap items-start gap-3">
      <button type="button" onClick={onBack} aria-label="Back"
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50">
        <ArrowLeft size={16} />
      </button>
      <div className="min-w-[240px] flex-1">
        <h1 className="break-words text-xl font-semibold leading-snug text-gray-900">{ticket.title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
          <span className="font-mono text-gray-700">{ticket.uniqueId}</span>
          {flow && <span>{flow.workflow.name}</span>}
          <span>Raised by {ticket.createdBy?.name ?? 'unknown'} on {formatDate(ticket.createdAt)}</span>
          <TicketStatusBadge ticket={ticket} />
          {sla && !flow?.isCompleted && (
            <span title="Time limit for the current step" className={cn('inline-flex items-center gap-1.5 font-medium', late ? 'text-red-700' : 'text-gray-700')}>
              <Clock size={14} />
              {sla.status === 'PAUSED' ? 'Time limit paused' : late ? `Overdue since ${formatDateTime(sla.deadline)}` : `Step due ${formatDateTime(sla.deadline)}`}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <DownloadReportButton ticketId={ticket.id} ticketUniqueId={ticket.uniqueId} />
        {canDelete && (
          <Dropdown trigger={['click']} menu={{ items: [{ key: 'delete', danger: true, icon: <Trash2 size={14} />, label: 'Delete ticket', onClick: onDelete }] }}>
            <Button variant="outline" size="sm" aria-label="More options" isLoading={isDeleting} icon={<MoreHorizontal size={15} />} />
          </Dropdown>
        )}
      </div>
    </header>
  );
}
