// The table of corrective action requests, shared by the module list and the supplier page.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Table, type TablePaginationConfig } from 'antd';
import type { Scar } from '../api';
import { SCAR_SOURCE, ScarTag, SeverityTag, dueWords, fmtDate } from './shared';

export default function ScarTable({ rows, loading, pagination, empty, hideSupplier }: { rows: Scar[]; loading: boolean; pagination: TablePaginationConfig | false; empty: ReactNode; hideSupplier?: boolean }) {
  return (
    <Table<Scar> size="small" rowKey="id" loading={loading} dataSource={rows} pagination={pagination} scroll={{ x: hideSupplier ? 900 : 1120 }} locale={{ emptyText: empty }}
      columns={[
        { title: 'Number', width: 140, render: (_, r) => <Link className="font-medium text-blue-700 hover:underline" to={`/supplier-quality/scars/${r.id}`}>{r.scar_no}</Link> },
        { title: 'Request', render: (_, r) => <div><span className="text-gray-900">{r.title}</span><div className="text-[11.5px] text-gray-500">{SCAR_SOURCE[r.source] ?? r.source}{r.source_ref ? ` · ${r.source_ref}` : ''}{r.material_name ? ` · ${r.material_name}` : ''}</div></div> },
        ...(hideSupplier ? [] : [{ title: 'Supplier', width: 220, render: (_: unknown, r: Scar) => <Link className="text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${r.supplier_id}?tab=scars`}>{r.supplier_name}</Link> }]),
        { title: 'Severity', width: 100, render: (_, r) => <SeverityTag severity={r.severity} /> },
        { title: 'Status', width: 210, render: (_, r) => <ScarTag status={r.status} /> },
        { title: 'Owner', width: 140, ellipsis: true, render: (_, r) => r.owner_name ?? <span className="text-gray-400">—</span> },
        { title: 'Due', width: 170, render: (_, r) => <span className={r.overdue ? 'font-semibold text-red-700' : ''}>{fmtDate(r.due_date)}{r.days_left !== null ? ` · ${dueWords(r.days_left).toLowerCase()}` : ''}</span> },
      ]} />
  );
}
