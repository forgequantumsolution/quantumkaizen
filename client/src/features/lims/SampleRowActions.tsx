// Actions cell of the samples table: View, plus a menu with the same steps the detail page offers.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App, Button, Dropdown, Tooltip, type MenuProps } from 'antd';
import { ArrowRight, Ban, Eye, FileBadge, MoreHorizontal, ScrollText, Tag, Trash2 } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { useGenerateCoa } from '@/lib/api/coa';
import {
  useDeleteSample, useSample, useTransitionSample, SAMPLE_NEXT_STEPS, type SampleSummary,
} from '@/lib/api/samples';
import LabelPrintDialog, { sampleLabel } from './LabelPrint';

const extractErr = (err: unknown): string =>
  (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Operation failed';

export default function SampleRowActions({ sample }: { sample: SampleSummary }) {
  const nav = useNavigate();
  const { modal, message } = App.useApp();
  const canUpdate = useHasPermission('sample.update');
  const canReadResults = useHasPermission('result.read');
  const canGenerateCoa = useHasPermission('coa.create');
  const transitionMut = useTransitionSample(sample.id);
  const deleteMut = useDeleteSample();
  const generateCoaMut = useGenerateCoa();
  const [labelOpen, setLabelOpen] = useState(false);
  // The label prints the storage location, which only the full record carries.
  const { data: detail, isFetching: labelLoading } = useSample(labelOpen ? sample.id : undefined);

  const confirmStep = (title: string, okText: string, danger: boolean | undefined, run: () => Promise<unknown>, done: string, content?: string) =>
    modal.confirm({
      title, content, okText, okButtonProps: { danger }, cancelText: 'Close', centered: true,
      onOk: async () => { try { await run(); message.success(done); } catch (e) { message.error(extractErr(e)); } },
    });

  const generateCoa = async () => {
    try {
      const coa = await generateCoaMut.mutateAsync({ sample_id: sample.id, conclusion: null });
      message.success(`Generated ${coa.coa_number}`);
      nav(`/lims/coa/${coa.id}`);
    } catch (e) { message.error(extractErr(e)); }
  };

  const steps = canUpdate ? SAMPLE_NEXT_STEPS[sample.status] : [];
  const items: NonNullable<MenuProps['items']> = [
    { key: 'label', icon: <Tag size={14} />, label: 'Print label', onClick: () => setLabelOpen(true) },
  ];
  if (canGenerateCoa && sample.status === 'RELEASED') items.push({ key: 'coa', icon: <FileBadge size={14} />, label: 'Generate CoA', onClick: generateCoa });
  if (steps.length) items.push({ type: 'divider' });
  steps.forEach((t) => {
    const label = t.danger ? `${t.label} sample` : t.label;
    items.push({
      key: t.status, danger: t.danger, icon: t.danger ? <Ban size={14} /> : <ArrowRight size={14} />, label,
      onClick: () => confirmStep(`${label} – ${sample.sample_number}?`, label, t.danger, () => transitionMut.mutateAsync({ status: t.status }), 'Status updated'),
    });
  });
  const canDelete = sample.status === 'REGISTERED';
  const doDelete = () => confirmStep(`Delete ${sample.sample_number}?`, 'Delete', true, () => deleteMut.mutateAsync(sample.id), 'Sample deleted', 'Only registered samples can be deleted. This soft-deletes the record.');

  return (
    // Clicks here, including in the menu and the label dialog, must not also open the row.
    <div className="flex items-center justify-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      <Tooltip title="View">
        <Button type="text" size="small" aria-label={`View ${sample.sample_number}`} icon={<Eye size={16} />} onClick={() => nav(`/lims/samples/${sample.id}`)} />
      </Tooltip>
      {canReadResults && (
        <Tooltip title="Analytical record">
          <Button type="text" size="small" aria-label={`Analytical record for ${sample.sample_number}`} icon={<ScrollText size={16} />} onClick={() => nav(`/lims/samples/${sample.id}/record`)} />
        </Tooltip>
      )}
      <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
        <Button type="text" size="small" aria-label={`More actions for ${sample.sample_number}`} loading={generateCoaMut.isPending || (labelOpen && labelLoading)} icon={<MoreHorizontal size={16} />} />
      </Dropdown>
      {canUpdate && (
        <Tooltip title={canDelete ? 'Delete' : 'Only registered samples can be deleted'}>
          <Button type="text" size="small" danger disabled={!canDelete} aria-label={`Delete ${sample.sample_number}`} icon={<Trash2 size={16} />} onClick={doDelete} />
        </Tooltip>
      )}
      <LabelPrintDialog label={labelOpen && detail ? sampleLabel(detail) : null} onClose={() => setLabelOpen(false)} />
    </div>
  );
}
