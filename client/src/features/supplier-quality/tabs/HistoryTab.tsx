// History: the audit trail of the supplier and of every record that belongs to it.
import { Table } from 'antd';
import { PenLine } from 'lucide-react';
import { useHistory, type HistoryRow } from '../api';
import { Card, Empty, Loading, LoadError, RECORD, fmtDateTime, pretty } from '../components/shared';

const ACTION: Record<string, string> = { CREATE: 'Added', UPDATE: 'Changed', DELETE: 'Deleted', TRANSITION: 'Status changed', SIGN: 'Signed', APPROVE: 'Approved', REJECT: 'Rejected', CONFIG_CHANGE: 'Settings changed' };
const short = (v: string | null) => (v && v.length > 90 ? `${v.slice(0, 90)}…` : v);

export default function HistoryTab({ supplierId }: { supplierId: string }) {
  const { data, isLoading, error, refetch } = useHistory(supplierId);
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} onRetry={() => refetch()} what="The history" />;
  return (
    <Card title="History" flush>
      <Table<HistoryRow> size="small" rowKey="id" dataSource={data.data} scroll={{ x: 980 }} pagination={{ pageSize: 25, showSizeChanger: false }}
        locale={{ emptyText: <Empty title="No history yet" hint="Every change to this supplier and its records will be listed here with who made it and when." /> }}
        columns={[
          { title: 'When', width: 160, render: (_, r) => fmtDateTime(r.at) },
          { title: 'Who', width: 160, ellipsis: true, dataIndex: 'user_name' },
          { title: 'Record', width: 200, render: (_, r) => <div>{RECORD[r.record] ?? pretty(r.record)}{r.label && <div className="text-[11.5px] text-gray-500">{r.label}</div>}</div> },
          { title: 'What', width: 150, render: (_, r) => <span className="inline-flex items-center gap-1">{r.signed && <PenLine size={12} className="text-blue-700" aria-label="Signed" />}{ACTION[r.action] ?? pretty(r.action)}</span> },
          { title: 'Change', render: (_, r) => (
            <div className="text-[12.5px]">
              {r.field && <span className="text-gray-500">{pretty(r.field.replace(/([a-z])([A-Z])/g, '$1_$2'))}: </span>}
              {r.old_value !== null && <span className="text-gray-500 line-through" title={r.old_value}>{short(r.old_value)}</span>}
              {r.old_value !== null && r.new_value !== null && ' → '}
              {r.new_value !== null && <span title={r.new_value}>{short(r.new_value)}</span>}
              {r.reason && <div className="text-[11.5px] text-gray-600">Reason: {r.reason}</div>}
            </div>
          ) },
        ]} />
      {data.data.length >= data.limit && <p className="border-t border-gray-100 px-4 py-2 text-[12px] text-gray-500">Showing the latest {data.limit} entries. The full trail is in Audit Trail.</p>}
    </Card>
  );
}
