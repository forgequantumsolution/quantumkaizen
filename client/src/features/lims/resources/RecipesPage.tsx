import { useEffect, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Space, Table } from 'antd';
import { Edit3, Plus, ScrollText } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './SignDialog';
import { EMPTY, F, ListHeader, StatusCell, extractErr, statusOptions, type StatusMeta } from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate } from '@/lib/utils';
import {
  useSolutionRecipes, useCreateSolutionRecipe, useUpdateSolutionRecipe, useApproveSolutionRecipe, useRetireSolutionRecipe,
  type SolutionRecipe, type RecipeStatus,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const RECIPE_STATUS: Record<RecipeStatus, StatusMeta> = {
  DRAFT: { label: 'Draft', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  RETIRED: { label: 'Retired', tone: 'gray' },
};

export default function RecipesPage() {
  const { message } = App.useApp();
  const canCreate = useHasPermission('solution_recipe.create');
  const canApprove = useHasPermission('solution_recipe.approve');

  const [search, setSearch] = usePageFilter<string>('lims.resources.recipes', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.recipes', 'status', undefined);
  const { data, isLoading } = useSolutionRecipes({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [editor, setEditor] = useState<{ recipe: SolutionRecipe | null } | null>(null);
  const [sign, setSign] = useState<{ kind: 'approve' | 'retire'; row: SolutionRecipe } | null>(null);
  const approveMut = useApproveSolutionRecipe();
  const retireMut = useRetireSolutionRecipe();

  const onSign = async (v: SignValues) => {
    if (!sign) return;
    try {
      if (sign.kind === 'approve') await approveMut.mutateAsync({ id: sign.row.id, ...v });
      else await retireMut.mutateAsync({ id: sign.row.id, ...v });
      message.success(`${sign.row.code} ${sign.kind === 'approve' ? 'approved' : 'retired'}`);
      setSign(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={ScrollText}
        title="Solution Recipes"
        subtitle="How a solution is made and how long it keeps. A recipe is approved by someone other than its author before use."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / name…"
        status={status} onStatus={setStatus} statuses={statusOptions(RECIPE_STATUS)}
        action={canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setEditor({ recipe: null })}>New Recipe</Button>}
      />

      <Table<SolutionRecipe>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No recipes match.')}
        expandable={{
          expandedRowRender: (r) => (
            <div>
              <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-1">Instructions</div>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{r.instructions}</p>
            </div>
          ),
        }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Name', dataIndex: 'name', width: 280 },
          { title: 'Shelf life', dataIndex: 'shelf_life_days', width: 110, align: 'right', render: (v: number) => `${v} day${v === 1 ? '' : 's'}` },
          { title: 'Status', width: 120, render: (_: unknown, r) => <StatusCell status={r.status} meta={RECIPE_STATUS} /> },
          { title: 'Approved', width: 120, render: (_: unknown, r) => formatDate(r.approved_at) },
          { title: 'Updated', width: 120, render: (_: unknown, r) => formatDate(r.updated_at) },
          {
            title: '', width: 200, align: 'right',
            render: (_: unknown, r) => (
              <Space size={4}>
                {canCreate && r.status === 'DRAFT' && <Button size="small" icon={<Edit3 size={12} />} onClick={() => setEditor({ recipe: r })}>Edit</Button>}
                {canApprove && r.status === 'DRAFT' && <Button size="small" type="primary" ghost onClick={() => setSign({ kind: 'approve', row: r })}>Approve</Button>}
                {canApprove && r.status === 'APPROVED' && <Button size="small" danger onClick={() => setSign({ kind: 'retire', row: r })}>Retire</Button>}
              </Space>
            ),
          },
        ]}
      />

      <RecipeModal open={!!editor} recipe={editor?.recipe ?? null} onClose={() => setEditor(null)} />
      <SignDialog
        open={!!sign}
        title={sign ? `${sign.kind === 'approve' ? 'Approve' : 'Retire'} ${sign.row.code}` : ''}
        description={sign && (sign.kind === 'approve'
          ? `You are signing that "${sign.row.name}" is approved for preparing solutions. The person who wrote or last edited it cannot approve it.`
          : `You are signing that "${sign.row.name}" is retired. No new solutions can be prepared from it.`)}
        confirmLabel={sign?.kind === 'approve' ? 'Sign & approve' : 'Sign & retire'}
        danger={sign?.kind === 'retire'}
        loading={approveMut.isPending || retireMut.isPending}
        onCancel={() => setSign(null)}
        onConfirm={onSign}
      />
    </PageContainer>
  );
}

function RecipeModal({ open, recipe, onClose }: { open: boolean; recipe: SolutionRecipe | null; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateSolutionRecipe();
  const updateMut = useUpdateSolutionRecipe();
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [shelfLife, setShelfLife] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setName(recipe?.name ?? ''); setInstructions(recipe?.instructions ?? ''); setShelfLife(recipe?.shelf_life_days ?? null);
    }
  }, [open, recipe]);

  const submit = async () => {
    if (!name.trim()) return message.error('Name is required');
    if (!instructions.trim()) return message.error('Instructions are required');
    if (shelfLife == null || !Number.isInteger(shelfLife) || shelfLife < 1) return message.error('Shelf life must be a whole number of days');
    const body = { name: name.trim(), instructions: instructions.trim(), shelf_life_days: shelfLife };
    try {
      if (recipe) { await updateMut.mutateAsync({ id: recipe.id, ...body }); message.success(`${recipe.code} updated`); }
      else { const r = await createMut.mutateAsync(body); message.success(`${r.code} created as a draft`); }
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal
      title={recipe ? `Edit ${recipe.code}` : 'New Recipe'} open={open} onCancel={onClose} onOk={submit}
      okText={recipe ? 'Save' : 'Create'} okButtonProps={{ loading: createMut.isPending || updateMut.isPending }} centered destroyOnClose width={600}
    >
      <div className="space-y-3">
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Phosphate buffer pH 6.8" /></F>
        <F label="Instructions *"><Input.TextArea rows={7} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Step-by-step preparation" /></F>
        <F label="Shelf life (days) *" hint="A solution prepared from this recipe expires this many days after preparation.">
          <InputNumber value={shelfLife} onChange={setShelfLife} min={1} precision={0} style={{ width: 160 }} />
        </F>
        {recipe && <p className="text-[11px] text-gray-500">Whoever saves this edit cannot approve the recipe.</p>}
      </div>
    </Modal>
  );
}
