import { formatDateTime } from '@/lib/utils';
import { useConnectedTab } from '@/components/record/useConnectedTab';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { App, Button, DatePicker, Input, Modal, Radio, Select, Spin, Steps, Switch, Tabs } from 'antd';
import { ArrowLeft, ShieldPlus, ExternalLink, ListChecks } from 'lucide-react';
import SignDialog, { MIN_REASON_LENGTH } from './resources/SignDialog';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useInvestigation,
  useUpdateInvestigation,
  useAdvancePhase,
  useCloseInvestigation,
  useCreateCapaFromOos,
  useCapaInitForm,
  PHASE_LABELS,
  STATUS_BADGE,
  CLASSIFICATION_LABELS,
  KIND_BADGE,
  type Phase1Check,
  type OosPhase,
  type OosClassification,
  type Investigation,
  type CapaInitField,
} from '@/lib/api/oos';
import { useCapas, type CapaType } from '@/lib/api/audit';
import RiskLinkPanel from '@/components/risk/RiskLinkPanel';
import AssessRiskButton from '@/components/risk/AssessRiskButton';

const CAPA_TYPES: CapaType[] = ['CORRECTIVE', 'PREVENTIVE', 'BOTH'];

const ADVANCE_FLOW: OosPhase[] = ['PHASE_1A', 'PHASE_1B', 'PHASE_2'];
const CLASSIFICATIONS: OosClassification[] = ['LAB_ERROR', 'NON_LAB_ERROR', 'CONFIRMED_OOS', 'INVALIDATED'];

export default function OosDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { message } = App.useApp();
  const canUpdate = useHasPermission('oos.update');
  const canClose = useHasPermission('oos.close');
  const canCreateCapa = useHasPermission('capa.create');

  const { data: inv, isLoading } = useInvestigation(id);
  const updateMut = useUpdateInvestigation(id ?? '');
  const advanceMut = useAdvancePhase(id ?? '');

  const [closeOpen, setCloseOpen] = useState(false);
  const [capaOpen, setCapaOpen] = useState(false);
  const [hypothesis, setHypothesis] = useState('');
  const [summary, setSummary] = useState('');
  const [retest, setRetest] = useState(false);
  const [resample, setResample] = useState(false);

  useEffect(() => {
    if (inv) {
      setHypothesis(inv.hypothesis ?? '');
      setSummary(inv.investigation_summary ?? '');
      setRetest(inv.retest_required);
      setResample(inv.resample_required);
    }
  }, [inv]);

  const connectedTab = useConnectedTab('OosInvestigation', id);

  if (isLoading || !inv) {
    return (
      <PageContainer>
        <div className="flex items-center justify-center py-32">
          <Spin />
        </div>
      </PageContainer>
    );
  }

  const closed = inv.status === 'CLOSED' || inv.phase === 'CLOSED';

  const nextPhase = (() => {
    const i = ADVANCE_FLOW.indexOf(inv.phase);
    return i >= 0 && i < ADVANCE_FLOW.length - 1 ? ADVANCE_FLOW[i + 1] : null;
  })();

  const save = async () => {
    try {
      await updateMut.mutateAsync({
        hypothesis: hypothesis || null,
        investigation_summary: summary || null,
        retest_required: retest,
        resample_required: resample,
      });
      message.success('Saved');
    } catch (e) {
      message.error(extractErr(e));
    }
  };

  const advance = async () => {
    if (!nextPhase) return;
    try {
      await advanceMut.mutateAsync({ phase: nextPhase as 'PHASE_1B' | 'PHASE_2' });
      message.success(`Advanced to ${PHASE_LABELS[nextPhase]}`);
    } catch (e) {
      message.error(extractErr(e));
    }
  };

  const phaseIndex = ADVANCE_FLOW.indexOf(inv.phase);

  return (
    <PageContainer noSpacing>
      <div className="bg-white rounded-xl border border-gray-200 mb-2">
      <div className="flex items-start justify-between gap-3 px-5 py-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <Link to="/lims/oos" aria-label="Back to investigations" className="text-gray-500 hover:text-gray-900"><ArrowLeft size={18} /></Link>
            <h2 className="text-lg font-semibold text-gray-900">{inv.title}</h2>
            <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border ${KIND_BADGE[inv.kind ?? 'OOS']}`}>{inv.kind ?? 'OOS'}</span>
            <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border ${STATUS_BADGE[inv.status]}`}>{inv.status.replace(/_/g, ' ')}</span>
          </div>
          <div className="flex items-center gap-x-5 gap-y-1 flex-wrap text-sm text-gray-600 mt-1.5 pl-[30px]">
            <span className="font-mono text-gray-800">{inv.code}</span>
            {inv.sample_id && <span>Sample <Link to={`/lims/samples/${inv.sample_id}`} className="text-blue-600 hover:text-blue-800">{inv.sample_number ?? 'Open sample'}</Link></span>}
            <span>Opened {formatDateTime(inv.opened_at)}</span>
          </div>
        </div>
        {!closed && (
          <div className="flex items-center gap-2 flex-wrap">
            {canCreateCapa && !inv.capa && (
              <Button icon={<ShieldPlus size={14} />} onClick={() => setCapaOpen(true)}>
                Raise CAPA
              </Button>
            )}
            {canUpdate && nextPhase && (
              <Button type="primary" onClick={advance} loading={advanceMut.isPending}>
                Advance to {PHASE_LABELS[nextPhase]}
              </Button>
            )}
            {canClose && (
              <Button danger onClick={() => setCloseOpen(true)}>
                Close Investigation
              </Button>
            )}
          </div>
        )}
      </div>
      {/* Once closed, the record does not say which phases were used, so the steps are not shown. */}
      {!closed && phaseIndex >= 0 && (
        <div className="px-5 py-4 border-t border-gray-100">
          <Steps size="small" current={phaseIndex} items={[...ADVANCE_FLOW.map((p) => ({ title: PHASE_LABELS[p] })), { title: 'Closed' }]} />
        </div>
      )}
      </div>

      {/* Tabs stay mounted once opened, so text typed but not saved survives a look at another tab. */}
      <Tabs items={[
        { key: 'investigation', label: 'Investigation', children: (
          <div className="flex flex-col xl:flex-row xl:items-start gap-x-4 [&>*]:flex-1 [&>*]:min-w-0">
      <Phase1Card inv={inv} editable={canUpdate && !closed} />
      {canUpdate && !closed && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-gray-900">Investigation</h3>
          <Labeled label="Hypothesis">
            <Input.TextArea
              rows={3}
              value={hypothesis}
              onChange={(e) => setHypothesis(e.target.value)}
              placeholder="Probable assignable cause"
            />
          </Labeled>
          <Labeled label="Investigation summary">
            <Input.TextArea
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Findings, checks performed and outcome"
            />
          </Labeled>
          <div className="flex items-center gap-8">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <Switch checked={retest} onChange={setRetest} /> Retest required
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <Switch checked={resample} onChange={setResample} /> Resample required
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="primary" onClick={save} loading={updateMut.isPending}>
              Save
            </Button>
          </div>
        </div>
      )}
      {!(canUpdate && !closed) && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
          <Field label="Hypothesis" value={inv.hypothesis || '—'} />
          <Field label="Investigation summary" value={inv.investigation_summary || '—'} />
          <Field label="Conclusion" value={inv.conclusion || '—'} />
        </div>
      )}
          </div>
        ) },
        { key: 'details', label: 'Details & CAPA', children: (
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide">Sample</div>
            {inv.sample_id
              ? <Link to={`/lims/samples/${inv.sample_id}`} className="mt-0.5 inline-block text-sm text-blue-600 hover:text-blue-800">{inv.sample_number ?? 'Open sample'}</Link>
              : <div className="text-sm text-gray-400 mt-0.5">—</div>}
          </div>
          <Field label="Opened" value={formatDateTime(inv.opened_at)} />
          <Field
            label="Classification"
            value={
              inv.classification
                ? CLASSIFICATION_LABELS[inv.classification as OosClassification] ?? inv.classification
                : '—'
            }
          />
          <Field label="Retest required" value={inv.retest_required ? 'Yes' : 'No'} />
          <Field label="Resample required" value={inv.resample_required ? 'Yes' : 'No'} />
          <Field label="Closed" value={inv.closed_at ? formatDateTime(inv.closed_at) : '—'} />
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide">CAPA Workflow Ticket</div>
            {inv.capa_ticket ? (
              <Link to={`/tickets/${inv.capa_ticket.id}`} className="text-sm text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 mt-0.5">
                {inv.capa_ticket.unique_id ?? 'View ticket'} <ExternalLink size={12} />
              </Link>
            ) : (
              <div className="text-sm text-gray-400 mt-0.5">— none</div>
            )}
          </div>
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide">CAPA Record</div>
            {inv.capa ? (
              <Link to={`/audit/capa/${inv.capa.id}`} className="text-sm text-blue-600 hover:text-blue-800 inline-flex items-center gap-1 mt-0.5">
                {inv.capa.capa_number} <span className="text-[10px] text-gray-400">({inv.capa.status})</span> <ExternalLink size={12} />
              </Link>
            ) : (
              <div className="text-sm text-gray-400 mt-0.5">— none</div>
            )}
          </div>
        </div>
        {inv.conclusion && (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-1">Conclusion</div>
            <p className="text-sm text-gray-800 whitespace-pre-wrap gmp-narrative">{inv.conclusion}</p>
          </div>
        )}
      </div>
        ) },
        { key: 'risk', label: 'Risk', children: (
          <>
      {/* Risk. A confirmed OOS is a product-quality risk by definition — closing
          one as CONFIRMED_OOS raises the risk automatically when the trigger
          rule says so, and this is where it shows up. */}
      <div className="mb-4 space-y-3">
        <RiskLinkPanel entityType="OosInvestigation" entityId={inv.id} title="Linked risks" />
        {canUpdate && (
          <AssessRiskButton
            entityType="OosInvestigation"
            entityId={inv.id}
            defaultTitle={`${inv.code} — ${inv.title}`}
            defaultDescription={inv.conclusion ?? null}
            attributes={{ classification: inv.classification ?? null }}
            relation="CAUSED_BY"
          />
        )}
      </div>
          </>
        ) },
        ...connectedTab,
      ]} />

      <CloseModal open={closeOpen} onClose={() => setCloseOpen(false)} id={id ?? ''} />
      <RaiseCapaModal open={capaOpen} onClose={() => setCapaOpen(false)} oos={inv} />
    </PageContainer>
  );
}

// Renders one CAPA-initiation field by its form type.
function InitFieldInput({ field, value, onChange }: { field: CapaInitField; value: unknown; onChange: (v: unknown) => void }) {
  const opts = (field.options ?? []).map((o) => ({ value: o.value, label: o.label }));
  switch (field.type) {
    case 'textarea':
      return <Input.TextArea rows={3} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'select':
    case 'dropdown':
      return <Select className="w-full" allowClear value={(value as string) || undefined} onChange={(v) => onChange(v ?? '')} options={opts} placeholder="Select…" />;
    case 'radio':
      return <Radio.Group value={value} onChange={(e) => onChange(e.target.value)} options={opts} />;
    case 'multi_text':
      return <Select mode="tags" className="w-full" value={(value as string[]) ?? []} onChange={(v) => onChange(v)} options={opts} placeholder="Type and press Enter…" tokenSeparators={[',']} />;
    default:
      return <Input value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

function RaiseCapaModal({ open, onClose, oos }: { open: boolean; onClose: () => void; oos: Investigation }) {
  const { message } = App.useApp();
  const mut = useCreateCapaFromOos(oos.id);
  const { data: schema, isLoading } = useCapaInitForm(open);
  const form = schema?.form ?? null;

  const [type, setType] = useState<CapaType>('CORRECTIVE');
  const [due, setDue] = useState<Dayjs | null>(null);
  // responses keyed by { sectionName: { fieldName: value } }
  const [resp, setResp] = useState<Record<string, Record<string, unknown>>>({});

  // Pre-fill the initiation fields from the investigation when the schema arrives.
  useEffect(() => {
    if (!open) return;
    setType('CORRECTIVE');
    setDue(null);
    if (!form) { setResp({}); return; }
    const next: Record<string, Record<string, unknown>> = {};
    for (const s of form.sections) {
      next[s.name] = {};
      for (const f of s.fields) {
        const lbl = f.label.toLowerCase();
        let v: unknown = f.type === 'multi_text' ? [] : '';
        if (/title/.test(lbl)) v = oos.title;
        else if (/desc/.test(lbl)) v = `Raised from OOS investigation ${oos.code}: ${oos.title}.`;
        else if (/affected|area/.test(lbl)) v = f.type === 'multi_text' ? [oos.sample_id ? `Sample ${oos.sample_id}` : 'See investigation'] : '';
        next[s.name][f.name] = v;
      }
    }
    setResp(next);
  }, [open, form, oos]);

  const setField = (section: string, field: string, value: unknown) =>
    setResp((p) => ({ ...p, [section]: { ...(p[section] ?? {}), [field]: value } }));

  const toast = (res: Awaited<ReturnType<typeof mut.mutateAsync>>) =>
    message.success(
      res.capa_ticket
        ? `Raised ${res.capa.capa_number} + CAPA ticket ${res.capa_ticket.unique_id ?? ''} (initiation filled)`
        : `Raised ${res.capa.capa_number} (CAPA workflow ticket not raised — see logs)`,
    );

  const submit = async () => {
    if (!form) {
      try { toast(await mut.mutateAsync({ type, due_date: due ? due.toISOString() : null })); onClose(); }
      catch (e) { message.error(extractErr(e)); }
      return;
    }
    // Required-field validation.
    for (const s of form.sections) {
      for (const f of s.fields) {
        if (!f.required) continue;
        const val = resp[s.name]?.[f.name];
        const empty = val == null || val === '' || (Array.isArray(val) && val.length === 0);
        if (empty) return message.error(`${f.label} is required`);
      }
    }
    // Derive the CAPA record title/description from the matching init fields.
    let title = oos.title;
    let description: string | undefined;
    for (const s of form.sections) {
      for (const f of s.fields) {
        const lbl = f.label.toLowerCase();
        const val = resp[s.name]?.[f.name];
        if (/title/.test(lbl) && val) title = String(val);
        if (/desc/.test(lbl) && val) description = String(val);
      }
    }
    try {
      toast(await mut.mutateAsync({ title, description, type, due_date: due ? due.toISOString() : null, init_form_id: form.form_id, init_responses: resp }));
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal title="Raise CAPA from this OOS" open={open} onCancel={onClose} onOk={submit} okText="Raise & link" okButtonProps={{ loading: mut.isPending }} centered destroyOnClose width={580}>
      <p className="text-sm text-gray-600 mb-3">Creates a CAPA record and a ticket on the CAPA workflow, with its <b>initiation stage pre-filled</b> from this investigation. Review the details below before raising.</p>
      {isLoading ? (
        <div className="py-8 text-center"><Spin /></div>
      ) : (
        <div className="space-y-3 max-h-[60vh] overflow-auto pr-1">
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="CAPA type"><Select value={type} onChange={setType} className="w-full" options={CAPA_TYPES.map((t) => ({ value: t, label: t.charAt(0) + t.slice(1).toLowerCase() }))} /></Labeled>
            <Labeled label="Target due date"><DatePicker value={due ?? undefined} onChange={(d) => setDue(d ?? null)} className="w-full" /></Labeled>
          </div>
          {form ? (
            form.sections.map((s) => (
              <div key={s.name} className="space-y-3">
                {form.sections.length > 1 && <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide pt-1">{s.name}</div>}
                {s.fields.map((f) => (
                  <Labeled key={f.name} label={`${f.label}${f.required ? ' *' : ''}`}>
                    <InitFieldInput field={f} value={resp[s.name]?.[f.name]} onChange={(v) => setField(s.name, f.name, v)} />
                  </Labeled>
                ))}
              </div>
            ))
          ) : (
            <div className="text-sm text-amber-600">No CAPA initiation form is configured on the active CAPA workflow — a CAPA record and ticket will still be created.</div>
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Phase Ia laboratory checks. Each item is answered Yes or No, with an optional
 * note; the investigation cannot move on or close until every item is answered.
 */
function Phase1Card({ inv, editable }: { inv: Investigation; editable: boolean }) {
  const { message } = App.useApp();
  const updateMut = useUpdateInvestigation(inv.id);
  const [items, setItems] = useState<Phase1Check[]>([]);
  const [dirty, setDirty] = useState(false);

  useEffect(() => { setItems(inv.phase1_checklist ?? []); setDirty(false); }, [inv.phase1_checklist]);

  if (items.length === 0) return null;
  const answered = items.filter((c) => c.ok !== null).length;
  const complete = answered === items.length;

  const patch = (key: string, p: Partial<Phase1Check>) => {
    setItems((list) => list.map((c) => (c.key === key ? { ...c, ...p } : c)));
    setDirty(true);
  };

  const save = async () => {
    try {
      // The server replaces the list, so the full list is sent.
      await updateMut.mutateAsync({ phase1_checklist: items.map((c) => ({ key: c.key, label: c.label, ok: c.ok, note: c.note?.trim() || null })) });
      message.success('Laboratory checks saved');
    } catch (e) {
      message.error(extractErr(e));
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
          <ListChecks size={15} className="text-gray-500" />Phase Ia laboratory checks
        </h3>
        <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${complete ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
          {answered} of {items.length} answered
        </span>
      </div>
      <p className="text-[11px] text-gray-500 mb-3">
        Answer every check before moving to the next phase or closing. &ldquo;No&rdquo; means the check found a problem; say what in the note.
      </p>
      <ul className="divide-y divide-gray-100">
        {items.map((c) => (
          <li key={c.key} className="py-2.5 grid grid-cols-1 md:grid-cols-[1fr_auto_260px] gap-2 md:gap-4 md:items-center">
            <div className="text-sm text-gray-800">{c.label}</div>
            {editable ? (
              <Radio.Group
                size="small" optionType="button" buttonStyle="solid"
                value={c.ok === null ? undefined : c.ok ? 'yes' : 'no'}
                onChange={(e) => patch(c.key, { ok: e.target.value === 'yes' })}
                options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
              />
            ) : (
              <span className={`text-sm font-medium ${c.ok === null ? 'text-gray-400' : c.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                {c.ok === null ? 'Not answered' : c.ok ? 'Yes' : 'No'}
              </span>
            )}
            {editable ? (
              <Input size="small" value={c.note ?? ''} onChange={(e) => patch(c.key, { note: e.target.value })} placeholder="Note (optional)" maxLength={500} />
            ) : (
              <span className="text-[12px] text-gray-500">{c.note || '—'}</span>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <div className="flex justify-end mt-3">
          <Button type="primary" onClick={save} loading={updateMut.isPending} disabled={!dirty}>Save checks</Button>
        </div>
      )}
    </div>
  );
}

function CloseModal({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const { message } = App.useApp();
  const closeMut = useCloseInvestigation(id);
  const { data: capas } = useCapas({ page_size: 200 });
  const capaOpts = (capas?.data ?? []).map((c) => ({ value: c.id, label: `${c.capa_number} — ${c.title} (${c.status})` }));
  const [classification, setClassification] = useState<OosClassification>('LAB_ERROR');
  const [capaId, setCapaId] = useState<string | undefined>();

  useEffect(() => { if (open) { setClassification('LAB_ERROR'); setCapaId(undefined); } }, [open]);

  const sendsBack = classification === 'LAB_ERROR' || classification === 'INVALIDATED';

  return (
    <SignDialog
      open={open}
      title="Close Investigation"
      description={`You are signing the closure of this investigation. The conclusion is recorded as the signature reason (at least ${MIN_REASON_LENGTH} characters). Every Phase Ia laboratory check must be answered first.`}
      confirmLabel="Sign & close"
      reasonLabel="Conclusion *"
      reasonPlaceholder="What the investigation found and what was decided"
      danger
      loading={closeMut.isPending}
      onCancel={onClose}
      onConfirm={async ({ credential, reason }) => {
        try {
          await closeMut.mutateAsync({ classification, conclusion: reason, capa_id: capaId || null, credential });
          message.success(sendsBack ? 'Investigation closed — the test has been sent back for retest' : 'Investigation closed');
          onClose();
        } catch (e) {
          message.error(extractErr(e));
        }
      }}
    >
      <Labeled label="Classification *">
        <Select
          value={classification}
          onChange={setClassification}
          className="w-full"
          options={CLASSIFICATIONS.map((c) => ({ value: c, label: CLASSIFICATION_LABELS[c] }))}
        />
        <div className={`mt-1 text-[11px] ${sendsBack ? 'text-amber-700' : 'text-gray-500'}`}>
          {sendsBack
            ? 'Closing as Lab Error or Invalidated sends the test back for retest: the original result does not stand.'
            : 'Lab Error and Invalidated send the test back for retest. With this classification the original result stands.'}
        </div>
      </Labeled>
      <Labeled label="Link CAPA">
        <Select
          value={capaId}
          onChange={setCapaId}
          allowClear
          showSearch
          optionFilterProp="label"
          className="w-full"
          placeholder="Link an existing CAPA (optional)"
          options={capaOpts}
        />
      </Labeled>
    </SignDialog>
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
function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>
      {children}
    </div>
  );
}
function extractErr(err: unknown): string {
  return (
    (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ??
    'Operation failed'
  );
}
