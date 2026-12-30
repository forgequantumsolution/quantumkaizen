import { useRef, useState, type ReactNode } from 'react';
import { App, Button, Select, Table } from 'antd';
import { Download, Paperclip, Upload } from 'lucide-react';
import ReasonDialog from './ReasonDialog';
import { Pill, extractErr } from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import {
  LIMS_FILE_MAX_BYTES, downloadLimsFile, fileToBase64, formatBytes, useLimsFiles, useUploadLimsFile, useWithdrawLimsFile,
  type LimsFile, type LimsFileEntity, type LimsFileKind,
} from '@/lib/api/limsFiles';

const KIND_LABELS: Record<LimsFileKind, string> = { RAW_DATA: 'Raw data', ATTACHMENT: 'Attachment' };

interface RecordFilesProps {
  entityType: LimsFileEntity;
  entityId: string;
  /** The record is closed (for example a reviewed test): files can be read but not added or withdrawn. */
  locked?: boolean;
  title?: string;
  /** A line under the title, for example what the reviewer needs. */
  hint?: ReactNode;
}

/**
 * The files kept with a record. Nothing is ever deleted: a file that should not
 * count is withdrawn with a reason and stays in the list, struck through.
 */
export default function RecordFiles({ entityType, entityId, locked, title = 'Files', hint }: RecordFilesProps) {
  const { message } = App.useApp();
  const canChange = useHasPermission('result.enter') && !locked;
  const { data, isLoading, error } = useLimsFiles(entityType, entityId);
  const uploadMut = useUploadLimsFile();
  const withdrawMut = useWithdrawLimsFile();
  const files = data?.data ?? [];
  const activeCount = files.filter((f) => f.status === 'ACTIVE').length;

  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<LimsFileKind>('RAW_DATA');
  const [withdrawing, setWithdrawing] = useState<LimsFile | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const onPick = async (file: File) => {
    if (file.size === 0) return message.error('The file is empty.');
    if (file.size > LIMS_FILE_MAX_BYTES) return message.error(`The file is ${formatBytes(file.size)}; the limit is ${formatBytes(LIMS_FILE_MAX_BYTES)}.`);
    try {
      const content_base64 = await fileToBase64(file);
      await uploadMut.mutateAsync({
        entity_type: entityType, entity_id: entityId, kind,
        file_name: file.name, mime_type: file.type || 'application/octet-stream', content_base64,
      });
      message.success(`${file.name} uploaded`);
    } catch (e) { message.error(extractErr(e, 'Upload failed')); }
  };

  const onDownload = async (f: LimsFile) => {
    setDownloadingId(f.id);
    try { await downloadLimsFile(f); }
    catch (e) { message.error(extractErr(e, 'Download failed')); }
    finally { setDownloadingId(null); }
  };

  const onWithdraw = async (reason: string) => {
    if (!withdrawing) return;
    try {
      await withdrawMut.mutateAsync({ id: withdrawing.id, reason });
      message.success(`${withdrawing.file_name} withdrawn`);
      setWithdrawing(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <div className="mt-3 rounded-md border border-gray-200 bg-gray-50/50 p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="text-[12px] font-semibold text-gray-700 flex items-center gap-1.5">
          <Paperclip size={13} className="text-gray-500" />{title} ({activeCount})
        </div>
        {canChange && (
          <div className="flex items-center gap-2">
            <Select
              size="small" value={kind} onChange={setKind} style={{ width: 120 }}
              options={(Object.keys(KIND_LABELS) as LimsFileKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] }))}
            />
            <Button size="small" icon={<Upload size={12} />} loading={uploadMut.isPending} onClick={() => inputRef.current?.click()}>Upload</Button>
          </div>
        )}
      </div>
      {hint && <div className="text-[11px] text-gray-500 mb-2">{hint}</div>}

      {error ? (
        <div className="text-[12px] text-red-700">{extractErr(error, 'The files could not be loaded.')}</div>
      ) : !isLoading && files.length === 0 ? (
        <div className="text-[12px] text-gray-500">No files yet.</div>
      ) : (
        <Table<LimsFile>
          size="small" rowKey="id" loading={isLoading} dataSource={files} pagination={false}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: 'File',
              render: (_: unknown, f) => (
                <div>
                  <span className={f.status === 'WITHDRAWN' ? 'line-through text-gray-400' : 'text-gray-900'}>{f.file_name}</span>
                  {f.status === 'WITHDRAWN' && f.withdrawn_reason && (
                    <div className="text-[11px] text-gray-500">Withdrawn{f.withdrawn_at ? ` ${formatDateTime(f.withdrawn_at)}` : ''}: {f.withdrawn_reason}</div>
                  )}
                </div>
              ),
            },
            { title: 'Kind', width: 100, render: (_: unknown, f) => KIND_LABELS[f.kind] ?? f.kind },
            { title: 'Size', width: 90, align: 'right', render: (_: unknown, f) => formatBytes(f.size) },
            { title: 'SHA-256', width: 130, render: (_: unknown, f) => <span className="font-mono text-xs text-gray-600" title={f.sha256}>{f.sha256.slice(0, 12)}</span> },
            {
              title: 'Uploaded', width: 200,
              render: (_: unknown, f) => <span className="text-xs text-gray-600">{f.uploaded_by ?? '—'} · {formatDateTime(f.uploaded_at)}</span>,
            },
            { title: 'Status', width: 100, render: (_: unknown, f) => (f.status === 'ACTIVE' ? <Pill tone="green">Active</Pill> : <Pill tone="gray">Withdrawn</Pill>) },
            {
              title: '', width: 170, align: 'right',
              render: (_: unknown, f) => (
                <span className="inline-flex items-center gap-1">
                  <Button size="small" icon={<Download size={12} />} loading={downloadingId === f.id} onClick={() => onDownload(f)}>Download</Button>
                  {canChange && f.status === 'ACTIVE' && <Button size="small" danger onClick={() => setWithdrawing(f)}>Withdraw</Button>}
                </span>
              ),
            },
          ]}
        />
      )}

      <input
        ref={inputRef} type="file" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPick(f); e.target.value = ''; }}
      />
      <ReasonDialog
        open={!!withdrawing}
        title="Withdraw file"
        description={withdrawing && <>The file <b>{withdrawing.file_name}</b> stays in the list, marked as withdrawn with your reason. It no longer counts as raw data.</>}
        confirmLabel="Withdraw" danger
        loading={withdrawMut.isPending}
        onCancel={() => setWithdrawing(null)}
        onConfirm={onWithdraw}
      />
    </div>
  );
}
