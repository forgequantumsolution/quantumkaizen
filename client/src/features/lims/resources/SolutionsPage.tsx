import { useEffect, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Table } from 'antd';
import { Droplets, Plus, Trash2 } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { EMPTY, F, ListHeader, Pill, StatusCell, extractErr, fmtQty, statusOptions, type StatusMeta } from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate } from '@/lib/utils';
import {
  useSolutions, usePrepareSolution, useDiscardSolution, useSolutionRecipes, useReagents,
  type Solution, type SolutionReagent, type SolutionStatus,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const SOLUTION_STATUS: Record<SolutionStatus, StatusMeta> = {
  IN_USE: { label: 'In use', tone: 'green' },
  DISCARDED: { label: 'Discarded', tone: 'gray' },
};

export default function SolutionsPage() {
  const { modal, message } = App.useApp();
  // One permission covers both preparing and discarding (see the routes file).
  const canCreate = useHasPermission('solution.create');
  // The prepare form reads approved recipes and in-use reagent lots.
  const canReadRecipes = useHasPermission('solution_recipe.read');
  const canReadReagents = useHasPermission('reagent.read');

  const [search, setSearch] = usePageFilter<string>('lims.resources.solutions', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.solutions', 'status', undefined);
  const { data, isLoading } = useSolutions({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [prepareOpen, setPrepareOpen] = useState(false);
  const discardMut = useDiscardSolution();

  const onDiscard = (s: Solution) =>
    modal.confirm({
      title: `Discard ${s.code}?`,
      content: `${s.recipe_name}, ${s.volume}. A discarded solution cannot be brought back.`,
      okText: 'Discard', okButtonProps: { danger: true }, centered: true,
      onOk: async () => {
        try { await discardMut.mutateAsync(s.id); message.success(`${s.code} discarded`); }
        catch (e) { message.error(extractErr(e)); }
      },
    });

  return (
    <PageContainer>
      <ListHeader
        icon={Droplets}
        title="Solutions"
        subtitle="Solutions prepared from an approved recipe, with the reagent lots that went into each. Expand a row for the record."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / recipe…"
        status={status} onStatus={setStatus} statuses={statusOptions(SOLUTION_STATUS)}
        action={canCreate && canReadRecipes && canReadReagents && <Button type="primary" icon={<Plus size={14} />} onClick={() => setPrepareOpen(true)}>Prepare Solution</Button>}
      />

      <Table<Solution>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No solutions match.')}
        expandable={{ expandedRowRender: (s) => <SolutionRecord solution={s} /> }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 120, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          {
            title: 'Recipe', width: 260,
            render: (_: unknown, s) => <span><span className="font-mono text-xs text-gray-500">{s.recipe_code}</span> {s.recipe_name}</span>,
          },
          { title: 'Volume', dataIndex: 'volume', width: 100 },
          {
            title: 'Reagent lots', width: 260,
            render: (_: unknown, s) => (
              <span className="inline-flex gap-1 flex-wrap">
                {s.reagents.map((r) => <Pill key={r.reagent_id} tone={r.reagent_expired_at_preparation ? 'red' : 'gray'}>{r.code} · {r.lot_no}</Pill>)}
              </span>
            ),
          },
          {
            title: 'Prepared', width: 170,
            render: (_: unknown, s) => <div><div>{formatDate(s.prepared_at)}</div><div className="text-[11px] text-gray-500">{s.prepared_by_name ?? '—'}</div></div>,
          },
          { title: 'Expiry', width: 120, render: (_: unknown, s) => formatDate(s.expiry_at) },
          { title: 'Status', width: 170, render: (_: unknown, s) => <StatusCell status={s.status} meta={SOLUTION_STATUS} expired={s.expired} /> },
          {
            title: '', width: 100, align: 'right',
            render: (_: unknown, s) => (canCreate && s.status === 'IN_USE' ? <Button size="small" danger onClick={() => onDiscard(s)}>Discard</Button> : null),
          },
        ]}
      />

      <PrepareSolutionModal open={prepareOpen} onClose={() => setPrepareOpen(false)} />
    </PageContainer>
  );
}

function SolutionRecord({ solution }: { solution: Solution }) {
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-1">Preparation record</div>
        <p className="text-sm text-gray-800 whitespace-pre-wrap">{solution.preparation_record}</p>
      </div>
      <Table<SolutionReagent>
        size="small" rowKey="reagent_id" dataSource={solution.reagents} pagination={false}
        columns={[
          { title: 'Reagent', width: 110, dataIndex: 'code', render: (v: string) => <span className="font-mono text-xs">{v}</span> },
          { title: 'Name', dataIndex: 'name' },
          { title: 'Lot No', dataIndex: 'lot_no', width: 140, render: (v: string) => <span className="font-mono text-xs">{v}</span> },
          { title: 'Quantity used', width: 130, align: 'right', render: (_: unknown, r) => (r.quantity_used == null ? 'Not recorded' : fmtQty(r.quantity_used, r.unit)) },
          {
            title: 'At preparation', width: 150,
            render: (_: unknown, r) => (r.reagent_expired_at_preparation ? <Pill tone="red">Lot was expired</Pill> : <Pill tone="green">In date</Pill>),
          },
        ]}
      />
      {solution.discarded_at && <div className="text-[11px] text-gray-500">Discarded {formatDate(solution.discarded_at)}.</div>}
    </div>
  );
}

interface LotLine {
  key: number;
  reagentId?: string;
  quantity: number | null;
}

function PrepareSolutionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const prepareMut = usePrepareSolution();
  const { data: recipeData, isLoading: recipesLoading } = useSolutionRecipes({ status: 'APPROVED' }, open);
  const { data: reagentData, isLoading: reagentsLoading } = useReagents({ status: 'IN_USE' }, open);
  const recipes = recipeData?.data ?? [];
  const lots = (reagentData?.data ?? []).filter((r) => !r.expired);

  const [recipeId, setRecipeId] = useState<string | undefined>();
  const [volume, setVolume] = useState('');
  const [record, setRecord] = useState('');
  const [lines, setLines] = useState<LotLine[]>([{ key: 0, quantity: null }]);
  const [nextKey, setNextKey] = useState(1);

  useEffect(() => {
    if (open) { setRecipeId(undefined); setVolume(''); setRecord(''); setLines([{ key: 0, quantity: null }]); setNextKey(1); }
  }, [open]);

  const recipe = recipes.find((r) => r.id === recipeId);
  const patch = (key: number, p: Partial<LotLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const addLine = () => { setLines((ls) => [...ls, { key: nextKey, quantity: null }]); setNextKey((k) => k + 1); };
  const chosen = new Set(lines.map((l) => l.reagentId).filter(Boolean));

  const submit = async () => {
    if (!recipeId) return message.error('Choose a recipe');
    if (!volume.trim()) return message.error('Volume is required');
    if (!record.trim()) return message.error('Preparation record is required');
    const picked = lines.filter((l) => l.reagentId);
    if (!picked.length) return message.error('Add at least one reagent lot');
    for (const l of picked) {
      const lot = lots.find((x) => x.id === l.reagentId);
      if (l.quantity != null && l.quantity <= 0) return message.error('A quantity used must be greater than zero, or left empty');
      if (lot && l.quantity != null && l.quantity > lot.quantity) return message.error(`Only ${fmtQty(lot.quantity, lot.unit)} of ${lot.code} in stock`);
    }
    try {
      const s = await prepareMut.mutateAsync({
        recipe_id: recipeId, volume: volume.trim(), preparation_record: record.trim(),
        reagents: picked.map((l) => ({ reagent_id: l.reagentId as string, quantity_used: l.quantity })),
      });
      message.success(`${s.code} prepared — expires ${formatDate(s.expiry_at)}`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="Prepare Solution" open={open} onCancel={onClose} onOk={submit} okText="Prepare" okButtonProps={{ loading: prepareMut.isPending }} centered destroyOnClose width={640}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <F label="Recipe *" hint={recipe ? `Keeps ${recipe.shelf_life_days} day${recipe.shelf_life_days === 1 ? '' : 's'} from preparation.` : 'Only approved recipes are listed.'}>
              <Select
                value={recipeId} onChange={setRecipeId} loading={recipesLoading} showSearch optionFilterProp="label" className="w-full"
                placeholder="Choose an approved recipe"
                notFoundContent={recipesLoading ? 'Loading…' : 'No approved recipe.'}
                options={recipes.map((r) => ({ value: r.id, label: `${r.code} — ${r.name}` }))}
              />
            </F>
          </div>
          <F label="Volume *"><Input value={volume} onChange={(e) => setVolume(e.target.value)} placeholder="e.g. 500 mL" /></F>
        </div>
        {recipe && (
          <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 whitespace-pre-wrap max-h-32 overflow-y-auto">{recipe.instructions}</div>
        )}

        <F label="Reagent lots *" hint="Only released, in-date lots are listed. A quantity, where given, is taken from that lot's stock.">
          <div className="space-y-2">
            {lines.map((l) => {
              const lot = lots.find((x) => x.id === l.reagentId);
              return (
                <div key={l.key} className="flex items-center gap-2">
                  <Select
                    value={l.reagentId} onChange={(v) => patch(l.key, { reagentId: v })} loading={reagentsLoading}
                    showSearch optionFilterProp="label" className="flex-1 min-w-0" placeholder="Choose a reagent lot"
                    notFoundContent={reagentsLoading ? 'Loading…' : 'No reagent lot in use and in date.'}
                    options={lots
                      .filter((x) => x.id === l.reagentId || !chosen.has(x.id))
                      .map((x) => ({ value: x.id, label: `${x.code} — ${x.name} · lot ${x.lot_no} · ${fmtQty(x.quantity, x.unit)}` }))}
                  />
                  <InputNumber
                    value={l.quantity} onChange={(v) => patch(l.key, { quantity: v })} min={0} max={lot?.quantity}
                    placeholder="Qty used" addonAfter={lot?.unit} style={{ width: 170 }}
                  />
                  <Button
                    type="text" danger icon={<Trash2 size={14} />} aria-label="Remove reagent lot"
                    disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  />
                </div>
              );
            })}
            <Button size="small" icon={<Plus size={12} />} onClick={addLine} disabled={lines.length >= lots.length && lots.length > 0}>Add reagent lot</Button>
          </div>
        </F>

        <F label="Preparation record *">
          <Input.TextArea rows={4} value={record} onChange={(e) => setRecord(e.target.value)} placeholder="Weights, volumes, pH, balance and glassware used…" />
        </F>
      </div>
    </Modal>
  );
}
