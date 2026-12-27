// Supplier audits. The audits themselves live in the Audit module; this tab
// shows the ones linked to the supplier with a summary of their findings.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Input, Modal, Select, Table } from 'antd';
import { Plus, Unlink } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { errorText, useAuditOptions, useLinkAudit, useLinkedAudits, useUnlinkAudit, type LinkedAudit, type SupplierDetail } from '../api';
import { Card, Empty, Labelled, Loading, LoadError, Tag, fmtDate, pretty } from '../components/shared';

function LinkModal({ supplierId, onClose }: { supplierId: string; onClose: () => void }) {
  const link = useLinkAudit(supplierId);
  const canPick = useHasPermission('audit_register.read');
  const [search, setSearch] = useState('');
  const [audit, setAudit] = useState<string>();
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const { data, isFetching } = useAuditOptions(search, canPick);
  const ref = canPick ? audit : text.trim() || undefined;
  return (
    <Modal open title="Link an audit" okText="Link audit" onCancel={onClose} okButtonProps={{ disabled: !ref, loading: link.isPending }} destroyOnHidden maskClosable={false}
      onOk={() => link.mutate({ audit_register_id: ref, note: note.trim() || null }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">Plan and run the audit in the Audit module, then link it here. Its status and findings are read from there, never copied.</p>
        <Labelled label="Audit">
          {canPick
            ? <Select className="w-full" showSearch filterOption={false} onSearch={setSearch} loading={isFetching} placeholder="Search by audit number or title" value={audit} onChange={setAudit}
                options={(data ?? []).map((a) => ({ value: a.id, label: `${a.register_number} · ${a.title} (${pretty(a.audit_type)})` }))} />
            : <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Audit number, for example AR-2026-0012" />}
        </Labelled>
        <Labelled label="Note (optional)"><Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: initial qualification audit" /></Labelled>
        {link.error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{errorText(link.error)}</p> : null}
      </div>
    </Modal>
  );
}

export default function AuditsTab({ supplier: s, canEdit }: { supplier: SupplierDetail; canEdit: boolean }) {
  const { modal, message } = App.useApp();
  const { data, isLoading, error, refetch } = useLinkedAudits(s.id);
  const unlink = useUnlinkAudit(s.id);
  const canOpen = useHasPermission('audit_register.read');
  const [linking, setLinking] = useState(false);
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} onRetry={() => refetch()} what="The linked audits" />;
  const t = data.totals;
  const linkButton = canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={() => setLinking(true)}>Link audit</Button> : null;
  const n = (value: number, tone: 'bad' | 'warn' | 'neutral') => (value ? <Tag tone={tone}>{value}</Tag> : <span className="text-gray-400">0</span>);

  return (
    <div className="space-y-4">
      {data.data.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {([['Audits linked', t.audits], ['Critical findings', t.critical], ['Major findings', t.major], ['Minor findings', t.minor], ['Findings still open', t.open]] as const).map(([label, value]) => (
            <div key={label} className="rounded-lg border border-gray-200 bg-white px-4 py-3"><div className="text-[11px] font-medium text-gray-600">{label}</div><div className="mt-0.5 text-xl font-semibold tabular-nums text-gray-900">{value}</div></div>
          ))}
        </div>
      )}
      <Card title="Linked audits" aside={linkButton} flush>
        <Table<LinkedAudit> size="small" rowKey="link_id" pagination={false} dataSource={data.data} scroll={{ x: 1040 }}
          locale={{ emptyText: <Empty title="No audit linked" hint="Supplier audits are planned and run in the Audit module. Link one here to show its status and findings on the supplier." action={linkButton} /> }}
          columns={[
            { title: 'Audit', render: (_, r) => !r.found ? <span className="text-gray-500">Audit no longer exists</span> : (
              <div>{canOpen ? <Link className="font-medium text-blue-700 hover:underline" to={`/audit/register/${r.audit_register_id}`}>{r.register_number}</Link> : <span className="font-medium text-gray-900">{r.register_number}</span>}
                <div className="text-[12px] text-gray-700">{r.title}</div>{r.note && <div className="text-[11.5px] text-gray-500">{r.note}</div>}</div>) },
            { title: 'Kind', width: 110, render: (_, r) => (r.audit_type ? pretty(r.audit_type) : '—') },
            { title: 'Planned', width: 110, render: (_, r) => fmtDate(r.planned_date) },
            { title: 'Status', width: 150, render: (_, r) => (r.status ? <Tag tone={r.status === 'CLOSED' || r.status === 'COMPLETED' ? 'good' : r.status === 'CANCELLED' || r.status === 'REJECTED' ? 'neutral' : 'info'}>{pretty(r.status)}</Tag> : '—') },
            { title: 'Auditor', width: 150, render: (_, r) => r.auditor ?? '—' },
            { title: 'Critical', width: 80, align: 'right' as const, render: (_, r) => n(r.findings.critical, 'bad') },
            { title: 'Major', width: 70, align: 'right' as const, render: (_, r) => n(r.findings.major, 'warn') },
            { title: 'Minor', width: 70, align: 'right' as const, render: (_, r) => n(r.findings.minor, 'neutral') },
            { title: 'Open', width: 70, align: 'right' as const, render: (_, r) => n(r.findings.open, 'warn') },
            ...(canEdit ? [{ title: '', width: 48, render: (_: unknown, r: LinkedAudit) => (
              <Button size="small" type="text" icon={<Unlink size={13} />} aria-label="Remove link" title="Remove the link (the audit itself is not changed)"
                onClick={() => modal.confirm({ title: `Remove the link to ${r.register_number ?? 'this audit'}?`, content: 'The audit itself is not changed. The link stays in the history.', okText: 'Remove link', centered: true,
                  onOk: () => unlink.mutateAsync(r.link_id).catch((e) => { message.error(errorText(e)); }) })} />) }] : []),
          ]} />
        {data.data.length > 0 && <p className="border-t border-gray-100 px-4 py-2 text-[12px] text-gray-500">Finding counts are read from the Audit module as they stand now. Observations are counted there but not shown here ({t.observation}).</p>}
      </Card>
      {linking && <LinkModal supplierId={s.id} onClose={() => setLinking(false)} />}
    </div>
  );
}
