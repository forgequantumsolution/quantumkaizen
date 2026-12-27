// The details of an inspection, in a drawer: used to record a new inspection
// and to correct the details of one that has not reached the response.
import { useEffect } from 'react';
import { Button, DatePicker, Drawer, Form, Input, InputNumber, Select, Switch } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { apiError } from '@/components/record/recordApi';
import PersonSelect from './PersonSelect';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import { useCreateInspection, useInspectionAction, useInspectionOptions, type InspectionDetail } from '../api';

interface Values {
  title: string; authority: string; authority_name?: string; inspection_type: string; announced: boolean;
  scope_sites?: string[]; scope_products?: string[]; scope_systems?: string[]; scope_notes?: string;
  planned_start: Dayjs; planned_end?: Dayjs | null; actual_start?: Dayjs | null; actual_end?: Dayjs | null;
  lead_inspector?: string; inspectors?: string[];
  host_id?: string | null; coordinator_id?: string | null; scribe_id?: string | null; back_room_lead_id?: string | null;
  request_target_minutes: number; response_rule: 'default' | 'own'; response_days?: number; response_working_days?: boolean; site_id?: string;
}

const iso = (d?: Dayjs | null) => (d ? d.toISOString() : null);
const H3 = 'mb-2 mt-2 text-[13px] font-semibold text-gray-900';

export default function InspectionFormDrawer({ open, inspection, onClose, onSaved }: {
  open: boolean; /** Present when correcting an existing inspection. */ inspection?: InspectionDetail; onClose: () => void; onSaved: (i: InspectionDetail) => void;
}) {
  const [form] = Form.useForm<Values>();
  const create = useCreateInspection();
  const update = useInspectionAction(inspection?.id ?? '');
  const { data: opts } = useInspectionOptions();
  const canSeeAllSites = useAuthStore((s) => s.hasPermission)('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const authority = Form.useWatch('authority', form);
  const rule = Form.useWatch('response_rule', form);
  const busy = create.isPending || update.isPending;
  const chosen = opts?.authorities.find((a) => a.code === authority);
  const standard = (authority && opts?.response_rules.by_authority[authority]) || opts?.response_rules.default;
  const started = !!inspection && inspection.status !== 'PLANNED';

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (inspection) {
      const i = inspection;
      form.setFieldsValue({
        title: i.title, authority: i.authority, authority_name: i.authority_name ?? undefined, inspection_type: i.inspection_type, announced: i.announced,
        scope_sites: i.scope_sites, scope_products: i.scope_products, scope_systems: i.scope_systems, scope_notes: i.scope_notes ?? undefined,
        planned_start: dayjs(i.planned_start), planned_end: i.planned_end ? dayjs(i.planned_end) : null, actual_start: i.actual_start ? dayjs(i.actual_start) : null, actual_end: i.actual_end ? dayjs(i.actual_end) : null,
        lead_inspector: i.lead_inspector ?? undefined, inspectors: i.inspectors,
        host_id: i.host_id, coordinator_id: i.coordinator_id, scribe_id: i.scribe_id, back_room_lead_id: i.back_room_lead_id,
        request_target_minutes: i.request_target_minutes, response_rule: i.response.rule.own ? 'own' : 'default',
        response_days: i.response.rule.days, response_working_days: i.response.rule.working_days,
      });
    } else {
      form.setFieldsValue({ announced: true, planned_start: dayjs().add(30, 'day').startOf('day').hour(9), request_target_minutes: opts?.request_target_minutes ?? 30, response_rule: 'default' });
    }
  }, [open, inspection, form, opts?.request_target_minutes]);

  const submit = async () => {
    let v: Values;
    try { v = await form.validateFields(); } catch { return; }
    const own = v.response_rule === 'own';
    const body = {
      title: v.title, authority: v.authority, authority_name: v.authority_name ?? null, inspection_type: v.inspection_type, announced: !!v.announced,
      scope_sites: v.scope_sites ?? [], scope_products: v.scope_products ?? [], scope_systems: v.scope_systems ?? [], scope_notes: v.scope_notes ?? null,
      planned_start: v.planned_start.toISOString(), planned_end: iso(v.planned_end), actual_start: started ? iso(v.actual_start) : null, actual_end: started ? iso(v.actual_end) : null,
      lead_inspector: v.lead_inspector ?? null, inspectors: v.inspectors ?? [],
      host_id: v.host_id ?? null, coordinator_id: v.coordinator_id ?? null, scribe_id: v.scribe_id ?? null, back_room_lead_id: v.back_room_lead_id ?? null,
      request_target_minutes: v.request_target_minutes,
      response_days: own ? v.response_days ?? null : null, response_working_days: own ? v.response_working_days ?? true : null,
    };
    const done = (i: InspectionDetail) => { toast.success(inspection ? 'Details saved' : `Inspection ${i.inspection_no} recorded`); onSaved(i); };
    const failed = (e: unknown) => toast.error(apiError(e, 'The inspection could not be saved.'));
    if (inspection) update.mutate({ method: 'put', path: '', body }, { onSuccess: done, onError: failed });
    else create.mutate({ ...body, site_id: v.site_id ?? null }, { onSuccess: done, onError: failed });
  };

  const tags = (placeholder: string) => <Select mode="tags" tokenSeparators={[',', ';']} open={false} suffixIcon={null} placeholder={placeholder} />;

  return (
    <Drawer
      open={open} onClose={onClose} width={760} destroyOnHidden maskClosable={!busy}
      title={inspection ? `Edit details: ${inspection.inspection_no}` : 'Record an inspection'}
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose} disabled={busy}>Cancel</Button><Button type="primary" loading={busy} onClick={submit}>{inspection ? 'Save' : 'Record inspection'}</Button></div>}
    >
      <Form form={form} layout="vertical" requiredMark="optional" size="middle">
        <h3 className={H3}>Inspection</h3>
        <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Give the inspection a title' }, { min: 3, message: 'At least 3 characters' }]}>
          <Input maxLength={200} placeholder="e.g. Routine GMP inspection, solid oral dosage" />
        </Form.Item>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="authority" label="Authority" rules={[{ required: true, message: 'Choose who inspects' }]}>
            <Select showSearch optionFilterProp="label" placeholder="Choose" options={(opts?.authorities ?? []).map((a) => ({ value: a.code, label: a.name }))} />
          </Form.Item>
          <Form.Item name="authority_name" label={chosen?.named ? 'Name of the member state, customer or body' : 'Office or district (optional)'} rules={chosen?.named ? [{ required: true, message: 'Name who inspects' }] : []}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item name="inspection_type" label="Type" rules={[{ required: true, message: 'Choose the type of inspection' }]}>
            <Select placeholder="Choose" options={(opts?.types ?? []).map((t) => ({ value: t.code, label: t.name }))} />
          </Form.Item>
          <Form.Item name="announced" label="Announced in advance" valuePropName="checked"><Switch checkedChildren="Announced" unCheckedChildren="Unannounced" /></Form.Item>
        </div>

        <h3 className={H3}>Dates</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="planned_start" label="Planned start" rules={[{ required: true, message: 'Give the planned start' }]}><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" /></Form.Item>
          <Form.Item name="planned_end" label="Planned end"><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" /></Form.Item>
          {started && <Form.Item name="actual_start" label="Started"><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} /></Form.Item>}
          {started && <Form.Item name="actual_end" label="Closed out on site" extra="The response is due from this date."><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} /></Form.Item>}
        </div>

        <h3 className={H3}>Scope</h3>
        <p className="mb-2 text-[12px] text-gray-500">Type a name and press Enter to add it.</p>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
          <Form.Item name="scope_sites" label="Sites">{tags('Sites or buildings')}</Form.Item>
          <Form.Item name="scope_products" label="Products">{tags('Products')}</Form.Item>
          <Form.Item name="scope_systems" label="Systems">{tags('e.g. Quality system')}</Form.Item>
        </div>
        <Form.Item name="scope_notes" label="Scope notes"><Input.TextArea rows={2} maxLength={4000} /></Form.Item>

        <h3 className={H3}>Inspectors</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="lead_inspector" label="Lead inspector"><Input maxLength={200} /></Form.Item>
          <Form.Item name="inspectors" label="Other inspectors">{tags('Names')}</Form.Item>
        </div>

        <h3 className={H3}>Site team</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="host_id" label="Host"><PersonSelect initialLabel={inspection?.host_name} /></Form.Item>
          <Form.Item name="coordinator_id" label="Coordinator"><PersonSelect initialLabel={inspection?.coordinator_name} /></Form.Item>
          <Form.Item name="scribe_id" label="Scribe"><PersonSelect initialLabel={inspection?.scribe_name} /></Form.Item>
          <Form.Item name="back_room_lead_id" label="Back room lead"><PersonSelect initialLabel={inspection?.back_room_lead_name} /></Form.Item>
        </div>

        <h3 className={H3}>Targets</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="request_target_minutes" label="Answer a request within" extra="Open requests older than this are highlighted in the request log." rules={[{ required: true, message: 'Give the target in minutes' }]}>
            <InputNumber min={5} max={1440} addonAfter="minutes" className="w-full" />
          </Form.Item>
          <Form.Item name="response_rule" label="Written response due" extra={standard ? `Standard for this authority: ${standard.days} ${standard.working_days ? 'working' : 'calendar'} days after close-out.` : undefined}>
            <Select options={[{ value: 'default', label: 'Standard for the authority' }, { value: 'own', label: 'Set for this inspection' }]} />
          </Form.Item>
          {rule === 'own' && (
            <>
              <Form.Item name="response_days" label="Days allowed" rules={[{ required: true, message: 'Give the number of days' }]}><InputNumber min={1} max={365} className="w-full" /></Form.Item>
              <Form.Item name="response_working_days" label="Counted in" initialValue><Select options={[{ value: true, label: 'Working days' }, { value: false, label: 'Calendar days' }]} /></Form.Item>
            </>
          )}
        </div>

        {!inspection && canSeeAllSites && (sites?.items?.length ?? 0) > 1 && (
          <Form.Item name="site_id" label="Site" extra="Left empty, the inspection is recorded for your own site.">
            <Select allowClear placeholder="Your site" options={(sites?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  );
}
