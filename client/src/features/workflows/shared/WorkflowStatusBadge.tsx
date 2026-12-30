import { Badge } from '@/components/ui';
import type { BadgeVariant } from '@/components/ui';
import type { WorkflowLifecycleStatus } from '@/lib/api/workflow';
import { STATUS_WORD } from '../builder/lib/wording';

const VARIANT: Record<WorkflowLifecycleStatus, BadgeVariant> = {
  ACTIVE: 'success',
  INACTIVE: 'default',
  DRAFT: 'warning',
  DRAFT_UPDATE: 'warning',
};

export default function WorkflowStatusBadge({ status }: { status: WorkflowLifecycleStatus }) {
  return <Badge variant={VARIANT[status]}>{STATUS_WORD[status]}</Badge>;
}
