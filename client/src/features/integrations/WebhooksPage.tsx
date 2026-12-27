import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Checkbox, Drawer, Input, Modal, Popconfirm, Select, Space, Spin, Table, Typography } from 'antd';
import { ArrowLeft, Lock, Plus, RefreshCw, Send, Webhook } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { EMPTY, F, ListHeader, Pill, StatusCell, extractErr, extractErrCode, type StatusMeta } from '@/features/lims/resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import {
  useCreateWebhookEndpoint, useRemoveWebhookEndpoint, useTestWebhookEndpoint, useUpdateWebhookEndpoint, useWebhookCatalogue, useWebhookDeliveries,
  useWebhookDelivery, useWebhookEndpoints,
  type DeliveryStatus, type WebhookDelivery, type WebhookEndpoint, type WebhookEventDef,
} from '@/lib/api/webhooks';

const DELIVERY_STATUS: Record<DeliveryStatus, StatusMeta> = {
  DELIVERED: { label: 'Delivered', tone: 'green' },
  PENDING: { label: 'Waiting to retry', tone: 'amber' },
  FAILED: { label: 'Failed', tone: 'red' },
};

const NOT_SET_UP = 'Webhooks are not set up yet on this system: the database update for integrations has not been applied. Ask your administrator.';

const minutes = (ms: number) => (ms >= 3_600_000 ? `${ms / 3_600_000} h` : `${ms / 60_000} min`);

export default function WebhooksPage() {
  const { message } = App.useApp();
  const canRead = useHasPermission('webhook.read');
  const canManage = useHasPermission('webhook.manage');

  const { data: catalogue } = useWebhookCatalogue(canRead);
  const { data, isLoading, error } = useWebhookEndpoints(canRead);
  const endpoints = data?.data ?? [];
  const notSetUp = extractErrCode(error) === 'INTEGRATION_NOT_SET_UP';
  const events = catalogue?.events ?? [];
  const eventLabel = (type: string) => (type === 'webhook.test' ? 'Test event' : events.find((e) => e.type === type)?.label ?? type);

  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null);
  const [deliveryId, setDeliveryId] = useState<string | null>(null);

  const updateMut = useUpdateWebhookEndpoint();
  const removeMut = useRemoveWebhookEndpoint();
  const testMut = useTestWebhookEndpoint();
  const [testingId, setTestingId] = useState<string | null>(null);

  const setActive = async (e: WebhookEndpoint, is_active: boolean) => {
    try { await updateMut.mutateAsync({ id: e.id, is_active }); message.success(is_active ? `${e.name} enabled` : `${e.name} disabled`); }
    catch (err) { message.error(extractErr(err)); }
  };
  const remove = async (e: WebhookEndpoint) => {
    try { await removeMut.mutateAsync(e.id); message.success(`${e.name} removed`); }
    catch (err) { message.error(extractErr(err)); }
  };
  const sendTest = async (e: WebhookEndpoint) => {
    setTestingId(e.id);
    try {
      const d = await testMut.mutateAsync(e.id);
      if (d.status === 'DELIVERED') message.success(`Test event delivered to ${e.name} (HTTP ${d.status_code})`);
      else message.error(`Test event not delivered to ${e.name}: ${d.last_error ?? 'no answer'}`);
      setDeliveryId(d.id);
    } catch (err) { message.error(extractErr(err, 'The test event could not be sent.')); }
    finally { setTestingId(null); }
  };

  if (!canRead) {
    return (
      <PageContainer>
        <div className="py-16 flex justify-center">
          <div className="max-w-md text-center">
            <span className="inline-flex w-12 h-12 rounded-full bg-gray-100 text-gray-500 items-center justify-center mb-4"><Lock size={20} /></span>
            <h2 className="text-lg font-semibold text-gray-900">You do not have access to this page</h2>
            <p className="mt-2 text-sm text-gray-500">Your role does not include the permission this page needs (<code className="text-xs bg-gray-100 px-1 py-0.5 rounded">webhook.read</code>). Ask an administrator to grant it in Access Control.</p>
            <Link to="/integrations" className="mt-5 inline-block text-sm font-medium text-blue-600">Back to Integrations</Link>
          </div>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Link to="/integrations" className="inline-flex items-center gap-1 text-[12px] font-medium text-gray-500 hover:text-gray-900"><ArrowLeft size={13} /> Integrations</Link>

      <ListHeader
        icon={<Webhook size={22} className="text-gray-500" />}
        title="Webhooks"
        subtitle="Send an HTTPS request to your own systems when something happens here: a record is created, closed or overdue, an OOS is raised, a document becomes effective, a batch is released. Every request is signed with the endpoint's secret."
        action={canManage && !notSetUp ? <Button type="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>Add endpoint</Button> : undefined}
      />

      {notSetUp ? (
        <Notice tone="amber">{NOT_SET_UP}</Notice>
      ) : error ? (
        <Notice tone="red">{extractErr(error, 'The endpoints could not be loaded.')}</Notice>
      ) : (
        <>
          <Table<WebhookEndpoint>
            size="small" rowKey="id" loading={isLoading} dataSource={endpoints} pagination={false} scroll={{ x: 'max-content' }}
            locale={EMPTY('No endpoint is registered yet.')}
            columns={[
              { title: 'Name', dataIndex: 'name', width: 200, render: (v: string) => <span className="font-medium text-gray-900">{v}</span> },
              { title: 'URL', dataIndex: 'url', width: 320, render: (v: string) => <span className="font-mono text-xs break-all">{v}</span> },
              {
                title: 'Events', width: 300,
                render: (_: unknown, e) => <span className="inline-flex flex-wrap gap-1">{e.events.map((t) => <Pill key={t} tone="gray">{eventLabel(t)}</Pill>)}</span>,
              },
              { title: 'Status', width: 100, render: (_: unknown, e) => <Pill tone={e.is_active ? 'green' : 'gray'}>{e.is_active ? 'Active' : 'Disabled'}</Pill> },
              {
                title: 'Last delivery', width: 210,
                render: (_: unknown, e) => e.last_delivery
                  ? <span><StatusCell status={e.last_delivery.status} meta={DELIVERY_STATUS} /><span className="block text-[11px] text-gray-500">{eventLabel(e.last_delivery.event_type)} · {formatDateTime(e.last_delivery.at)}</span></span>
                  : <span className="text-gray-400">None yet</span>,
              },
              { title: 'Secret', dataIndex: 'secret_hint', width: 90, render: (v: string | null) => <span className="font-mono text-xs text-gray-500">{v ?? '—'}</span> },
              {
                title: '', width: 290, align: 'right',
                render: (_: unknown, e) => canManage && (
                  <Space size={4}>
                    <Button size="small" icon={<Send size={12} />} loading={testingId === e.id} onClick={() => sendTest(e)}>Send test</Button>
                    <Button size="small" loading={updateMut.isPending && updateMut.variables?.id === e.id} onClick={() => setActive(e, !e.is_active)}>{e.is_active ? 'Disable' : 'Enable'}</Button>
                    <Popconfirm
                      title={`Remove ${e.name}?`} description="No more events are sent to it. Its delivery log is kept." okText="Remove" okButtonProps={{ danger: true }}
                      onConfirm={() => remove(e)}
                    >
                      <Button size="small" danger>Remove</Button>
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />

          {catalogue && (
            <p className="text-[12px] text-gray-500">
              A delivery succeeds when the endpoint answers 2xx within {catalogue.delivery.timeout_ms / 1000} s. Otherwise it is tried again after {catalogue.delivery.retry_delays_ms.map(minutes).join(', ')} ({catalogue.delivery.max_attempts} attempts in all). Redirects are not followed, and an endpoint must be a public https address.
            </p>
          )}

          <Deliveries endpoints={endpoints} eventLabel={eventLabel} onOpen={setDeliveryId} />
        </>
      )}

      <AddEndpointDialog open={adding} events={events} onClose={() => setAdding(false)} onCreated={(name, s) => { setAdding(false); setSecret({ name, secret: s }); }} />
      <SecretDialog value={secret} onClose={() => setSecret(null)} />
      <DeliveryDrawer id={deliveryId} eventLabel={eventLabel} onClose={() => setDeliveryId(null)} />
    </PageContainer>
  );
}

// ── Recent deliveries ────────────────────────────────────────────────────────

function Deliveries({ endpoints, eventLabel, onOpen }: { endpoints: WebhookEndpoint[]; eventLabel: (t: string) => string; onOpen: (id: string) => void }) {
  const [endpointId, setEndpointId] = useState<string | undefined>();
  const [status, setStatus] = useState<DeliveryStatus | undefined>();
  const { data, isLoading, isFetching, refetch } = useWebhookDeliveries({ endpoint_id: endpointId, status, limit: 100 });

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <h2 className="text-[15px] font-bold text-gray-900">Recent deliveries</h2>
        <div className="flex items-center gap-2 flex-wrap">
          <Select
            allowClear placeholder="All endpoints" style={{ width: 200 }} value={endpointId} onChange={(v) => setEndpointId(v || undefined)}
            options={endpoints.map((e) => ({ value: e.id, label: e.name }))}
          />
          <Select
            allowClear placeholder="All statuses" style={{ width: 170 }} value={status} onChange={(v) => setStatus(v || undefined)}
            options={(Object.keys(DELIVERY_STATUS) as DeliveryStatus[]).map((s) => ({ value: s, label: DELIVERY_STATUS[s].label }))}
          />
          <Button icon={<RefreshCw size={13} />} loading={isFetching && !isLoading} onClick={() => refetch()}>Refresh</Button>
        </div>
      </div>
      <Table<WebhookDelivery>
        size="small" rowKey="id" loading={isLoading} dataSource={data?.data ?? []} pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No event has been sent yet.')}
        onRow={(d) => ({ onClick: () => onOpen(d.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'When', dataIndex: 'created_at', width: 170, render: (v: string) => formatDateTime(v) },
          { title: 'Event', dataIndex: 'event_type', width: 200, render: (v: string) => <span>{eventLabel(v)}<span className="block font-mono text-[11px] text-gray-500">{v}</span></span> },
          { title: 'Endpoint', dataIndex: 'endpoint_name', width: 200, render: (v: string | null) => v ?? '—' },
          { title: 'Status', width: 150, render: (_: unknown, d) => <StatusCell status={d.status} meta={DELIVERY_STATUS} /> },
          { title: 'Answer', dataIndex: 'status_code', width: 90, render: (v: number | null) => (v != null ? `HTTP ${v}` : '—') },
          { title: 'Attempts', width: 90, align: 'right', render: (_: unknown, d) => <span className="tabular-nums">{d.attempt_count} / {d.max_attempts}</span> },
          { title: 'Next attempt', dataIndex: 'next_attempt_at', width: 170, render: (v: string | null, d) => (d.status === 'PENDING' && v ? formatDateTime(v) : '—') },
          { title: 'Last error', dataIndex: 'last_error', render: (v: string | null) => <span className="text-[12px] text-gray-600">{v ?? ''}</span> },
        ]}
      />
    </div>
  );
}

function DeliveryDrawer({ id, eventLabel, onClose }: { id: string | null; eventLabel: (t: string) => string; onClose: () => void }) {
  const { data: d, isLoading, error } = useWebhookDelivery(id ?? undefined);

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!d) body = <Notice tone="red">{extractErr(error, 'The delivery could not be loaded.')}</Notice>;
  else {
    let pretty = d.payload ?? '';
    try { pretty = JSON.stringify(JSON.parse(pretty), null, 2); } catch { /* shown as sent */ }
    body = (
      <div className="space-y-5">
        <StatusCell status={d.status} meta={DELIVERY_STATUS} />
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Fact label="Event" value={<span>{eventLabel(d.event_type)} <span className="font-mono text-xs text-gray-500">{d.event_type}</span></span>} />
          <Fact label="Endpoint" value={d.endpoint_name ?? '—'} />
          <Fact label="Queued" value={formatDateTime(d.created_at)} />
          <Fact label="Attempts" value={`${d.attempt_count} of ${d.max_attempts}`} />
          <Fact label="Last attempt" value={d.last_attempt_at ? formatDateTime(d.last_attempt_at) : '—'} />
          <Fact label="Answer" value={d.status_code != null ? `HTTP ${d.status_code}${d.duration_ms != null ? ` in ${d.duration_ms} ms` : ''}` : '—'} />
          {d.status === 'PENDING' && <Fact label="Next attempt" value={d.next_attempt_at ? formatDateTime(d.next_attempt_at) : '—'} />}
          {d.delivered_at && <Fact label="Delivered" value={formatDateTime(d.delivered_at)} />}
          {d.last_error && <Fact label="Last error" value={d.last_error} wide />}
          <Fact label="Delivery id (X-QK-Delivery)" value={<span className="font-mono text-xs break-all">{d.id}</span>} wide />
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Request body</div>
          <pre className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs font-mono text-gray-800 overflow-x-auto whitespace-pre-wrap break-words">{pretty}</pre>
          <p className="mt-1 text-[11px] text-gray-500">Shown indented for reading. The signature covers the body exactly as it was sent (no added spaces or line breaks).</p>
        </div>
      </div>
    );
  }
  return <Drawer title="Delivery" open={!!id} onClose={onClose} width={560} destroyOnClose>{body}</Drawer>;
}

// ── Add an endpoint ──────────────────────────────────────────────────────────

function AddEndpointDialog({ open, events, onClose, onCreated }: { open: boolean; events: WebhookEventDef[]; onClose: () => void; onCreated: (name: string, secret: string) => void }) {
  const { message } = App.useApp();
  const createMut = useCreateWebhookEndpoint();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);

  useEffect(() => { if (open) { setName(''); setUrl(''); setChosen([]); } }, [open]);

  const valid = name.trim().length > 0 && /^https?:\/\/\S+$/i.test(url.trim()) && chosen.length > 0;
  const submit = async () => {
    if (!valid) return;
    try {
      const r = await createMut.mutateAsync({ name: name.trim(), url: url.trim(), events: chosen });
      onCreated(r.name, r.secret);
    } catch (e) { message.error(extractErr(e, 'The endpoint could not be added.')); }
  };

  return (
    <Modal
      title="Add webhook endpoint" open={open} onCancel={onClose} centered destroyOnClose maskClosable={!createMut.isPending}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={createMut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!valid} loading={createMut.isPending} onClick={submit}>Add endpoint</Button>,
      ]}
    >
      <div className="space-y-3">
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. ERP quality events" /></F>
        <F label="URL *" hint="A public https address. Loopback, private, link-local and metadata addresses are refused, and redirects are not followed.">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={2000} placeholder="https://example.com/hooks/qms" spellCheck={false} />
        </F>
        <F label="Events *">
          <Checkbox.Group value={chosen} onChange={(v) => setChosen(v as string[])} className="flex flex-col gap-2">
            {events.map((e) => (
              <Checkbox key={e.type} value={e.type}>
                <span className="text-sm text-gray-900">{e.label}</span> <span className="font-mono text-[11px] text-gray-500">{e.type}</span>
                <span className="block text-[11px] text-gray-500">{e.description}</span>
              </Checkbox>
            ))}
          </Checkbox.Group>
        </F>
      </div>
    </Modal>
  );
}

function SecretDialog({ value, onClose }: { value: { name: string; secret: string } | null; onClose: () => void }) {
  return (
    <Modal
      title={value ? `Signing secret for ${value.name}` : 'Signing secret'} open={!!value} onCancel={onClose} centered destroyOnClose maskClosable={false}
      footer={[<Button key="ok" type="primary" onClick={onClose}>I have saved it</Button>]}
    >
      <div className="space-y-3">
        <Notice tone="amber">Copy this secret now and keep it with the receiving system. It is shown only this once and cannot be read back later.</Notice>
        <Typography.Paragraph copyable={{ text: value?.secret ?? '' }} className="!mb-0 rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-xs break-all">
          {value?.secret}
        </Typography.Paragraph>
        <p className="text-[12px] text-gray-500">
          The receiver checks each request by computing the HMAC-SHA256 of the request body with this secret and comparing it with the <span className="font-mono">X-QK-Signature</span> header.
        </p>
      </div>
    </Modal>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Notice({ tone, children }: { tone: 'amber' | 'red'; children: ReactNode }) {
  const cls = tone === 'red' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800';
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

function Fact({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-sm text-gray-900 mt-0.5 break-words">{value}</div>
    </div>
  );
}
