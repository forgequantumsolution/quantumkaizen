// Reconciliation per batch and overall, as calculated by the server:
// distributed = returned + destroyed at the consignee + not accounted for.
import { Table } from 'antd';
import { fmtQty } from '@/components/record/RecordParts';
import type { BatchReconciled, RecallDetail } from '../api';

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

export default function ReconciliationTable({ reconciliation: rec }: { reconciliation: RecallDetail['reconciliation'] }) {
  if (!rec.batches.length) return <p className="text-sm text-gray-600">Add the affected batches to see the reconciliation.</p>;
  const num = (v: number) => <span className="tabular-nums">{fmtQty(v)}</span>;
  return (
    <>
      <Table<BatchReconciled>
        size="small" rowKey="id" pagination={false} dataSource={rec.batches} scroll={{ x: 'max-content' }}
        columns={[
          { title: 'Batch', dataIndex: 'batch_no', render: (v: string) => <span className="font-medium text-gray-900">{v}</span> },
          { title: 'Unit', dataIndex: 'unit' },
          { title: 'Manufactured', dataIndex: 'manufactured', align: 'right', render: num },
          { title: 'In stock', dataIndex: 'in_stock', align: 'right', render: num },
          { title: 'Distributed', dataIndex: 'distributed', align: 'right', render: num },
          { title: 'Traced to consignees', align: 'right', render: (_, b) => <span className="tabular-nums">{fmtQty(b.traced)} <span className="text-gray-500">({pct(b.traced_pct)})</span></span> },
          { title: 'Returned', dataIndex: 'returned', align: 'right', render: num },
          { title: 'Destroyed', dataIndex: 'destroyed', align: 'right', render: num },
          { title: 'Accounted for', align: 'right', render: (_, b) => <span className="tabular-nums">{fmtQty(b.accounted)} <span className="text-gray-500">({pct(b.accounted_pct)})</span></span> },
          { title: 'Not accounted for', align: 'right', render: (_, b) => <span className={`tabular-nums ${b.unaccounted > 0 ? 'font-semibold text-red-700' : 'text-gray-700'}`}>{fmtQty(b.unaccounted)}</span> },
        ]}
        summary={() => rec.overall && (
          <Table.Summary.Row className="bg-gray-50 font-semibold">
            <Table.Summary.Cell index={0}>All batches</Table.Summary.Cell>
            <Table.Summary.Cell index={1}>{rec.overall.unit}</Table.Summary.Cell>
            <Table.Summary.Cell index={2} />
            <Table.Summary.Cell index={3} />
            <Table.Summary.Cell index={4} align="right">{num(rec.overall.distributed)}</Table.Summary.Cell>
            <Table.Summary.Cell index={5} align="right">{num(rec.overall.traced)} ({pct(rec.overall.traced_pct)})</Table.Summary.Cell>
            <Table.Summary.Cell index={6} align="right">{num(rec.overall.returned)}</Table.Summary.Cell>
            <Table.Summary.Cell index={7} align="right">{num(rec.overall.destroyed)}</Table.Summary.Cell>
            <Table.Summary.Cell index={8} align="right">{num(rec.overall.accounted)} ({pct(rec.overall.accounted_pct)})</Table.Summary.Cell>
            <Table.Summary.Cell index={9} align="right">{num(rec.overall.unaccounted)}</Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
      {rec.mixed_units && <p className="mt-2 text-[12px] text-amber-800">The batches use different units, so no overall total is shown. Use one unit for every batch to get a total.</p>}
      {rec.batches.some((b) => b.over_returned > 0) && <p className="mt-2 text-[12px] text-amber-800">More stock has come back from at least one consignee than was shipped to it. Check the distribution list; the percentage accounted for is capped at 100%.</p>}
    </>
  );
}
