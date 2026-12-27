// Print log of one document: every print and download, who made it, of which
// version, and what was stamped on it.
import { Table } from 'antd';
import { usePrintLog, type PrintLogEntry } from '../api';
import { Card, Empty, PanelState, Tag, dayTime } from './shared';

const FORMAT: Record<PrintLogEntry['format'], string> = { PDF: 'Stamped PDF', IMAGE: 'Stamped PDF (image)', HTML: 'Browser print, stamped', ORIGINAL: 'Original file' };

export default function PrintLogPanel({ documentId }: { documentId: string }) {
  const { data, isLoading, error, refetch } = usePrintLog(documentId);
  const rows = data?.items ?? [];
  return (
    <Card title="Print log" sub="Recorded by the server before a copy is handed over. Entries cannot be edited or removed." flush>
      {isLoading || error ? <PanelState loading={isLoading} error={error} onRetry={() => refetch()} /> : rows.length === 0 ? (
        <Empty title="Nothing printed or downloaded yet" hint="Use Print or Download at the top of the page. Each one is listed here." />
      ) : (
        <Table<PrintLogEntry>
          size="small" rowKey="id" dataSource={rows} pagination={rows.length > 25 ? { pageSize: 25, showSizeChanger: false } : false} scroll={{ x: 900 }}
          columns={[
            { title: 'When', width: 160, render: (_, r) => dayTime(r.created_at) },
            { title: 'By', dataIndex: 'user_name', width: 170 },
            { title: 'Action', width: 100, render: (_, r) => (r.action === 'PRINT' ? 'Printed' : 'Downloaded') },
            { title: 'Version', width: 80, render: (_, r) => `v${r.version_label}` },
            { title: 'Copy', width: 150, render: (_, r) => (r.copy_number ? <Tag tone="info">Controlled copy no. {r.copy_number}</Tag> : r.stamped ? <Tag tone="neutral">Uncontrolled</Tag> : <Tag tone="warn">Not stamped</Tag>) },
            { title: 'Format', width: 170, render: (_, r) => FORMAT[r.format] },
            { title: 'Stamped as', dataIndex: 'stamp_text', ellipsis: true, render: (v: string) => <span title={v}>{v}</span> },
          ]}
        />
      )}
    </Card>
  );
}
