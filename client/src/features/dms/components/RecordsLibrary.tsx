// DMS → Records: every file kept on any record and every report
// produced, in one list. Files stay with their record; this is where to find them.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Table } from 'antd';
import toast from 'react-hot-toast';
import { Download, Eye, FileText, Paperclip, FlaskConical, Search } from 'lucide-react';
import { Button, Modal, Select } from '@/components/ui';
import { ErrorState, fmtDateTime, StatusTag } from '@/components/record/RecordParts';
import { apiError } from '@/components/record/recordApi';
import { fetchLibraryFile, useRecordsLibrary, type LibraryFile } from '@/lib/api/records';
import { usePageFilter } from '@/store/usePageFilter';
import { HeaderActions } from '@/components/layout/ModuleHeader';

const KIND = { REPORT: { label: 'Report', icon: FileText }, ATTACHMENT: { label: 'Attachment', icon: Paperclip }, RAW_DATA: { label: 'Raw data', icon: FlaskConical } } as const;
const size = (n: number | null) => (n === null ? '—' : n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const canView = (f: LibraryFile) => f.store === 'FILE' && /^(application\/pdf|text\/html|image\/(png|jpe?g|gif|webp))/.test(f.mime_type ?? '');

export default function RecordsLibrary() {
  const [kind, setKind] = usePageFilter<string>('dms.records-library', 'kind', '');
  const [group, setGroup] = usePageFilter<string>('dms.records-library', 'group', '');
  const [search, setSearch] = usePageFilter<string>('dms.records-library', 'search', '');
  const [term, setTerm] = useState(search);
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<LibraryFile | null>(null);
  useEffect(() => { const t = setTimeout(() => { setSearch(term.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [term, setSearch]);
  const q = useRecordsLibrary({ kind: kind || undefined, group: group || undefined, search: search || undefined, page });

  const download = async (f: LibraryFile) => {
    try {
      const url = URL.createObjectURL(await fetchLibraryFile(f.id));
      const a = document.createElement('a');
      a.href = url; a.download = f.file_name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast.error(apiError(e, 'The file could not be downloaded.')); }
  };

  if (q.isError) return <ErrorState error={q.error} what="The records library" onRetry={() => q.refetch()} />;
  const filtered = !!(kind || group || search);
  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <HeaderActions>
        <div className="relative w-48">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
          <input value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search files" placeholder="Search file name, person or ticket number" className="input-base !pl-9" />
        </div>
        <div className="w-32"><Select aria-label="Kind of file" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} options={[{ value: '', label: 'All kinds' }, ...Object.entries(KIND).map(([value, k]) => ({ value, label: k.label }))]} /></div>
        <div className="w-40"><Select aria-label="Module" value={group} onChange={(e) => { setGroup(e.target.value); setPage(1); }} options={[{ value: '', label: 'All modules' }, ...(q.data?.groups ?? []).map((g) => ({ value: g, label: g }))]} /></div>
      </HeaderActions>
      <Table<LibraryFile>
        size="small" rowKey={(f) => `${f.store}:${f.id}`} loading={q.isLoading} dataSource={q.data?.data ?? []} scroll={{ x: 'max-content' }}
        pagination={{ current: page, pageSize: q.data?.page_size ?? 25, total: q.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => `${n} file${n === 1 ? '' : 's'}`, className: '!px-3' }}
        locale={{ emptyText: <p className="py-10 text-[13px] text-gray-500">{filtered ? 'No file matches these filters.' : 'No files yet. Attachments and reports from every module appear here on their own.'}</p> }}
        columns={[
          { title: 'File', render: (_, f) => { const Icon = KIND[f.kind]?.icon ?? Paperclip; return <span className={`flex max-w-[380px] items-center gap-2 ${f.status === 'WITHDRAWN' ? 'text-gray-400 line-through' : 'text-gray-900'}`}><Icon size={14} className="shrink-0 text-gray-400" aria-hidden /><span className="truncate" title={f.file_name}>{f.file_name}</span></span>; } },
          { title: 'Kind', render: (_, f) => <span className="flex items-center gap-1.5">{KIND[f.kind]?.label ?? f.kind}{f.status === 'WITHDRAWN' && <StatusTag tone="neutral">Withdrawn</StatusTag>}</span> },
          {
            title: 'Belongs to', render: (_, f) => (f.record ? (
              <span className="block max-w-[280px]">
                {f.record.route ? <Link to={f.record.route} className="font-medium text-blue-700 hover:underline">{f.record.number}</Link> : <span className="font-medium text-gray-900">{f.record.number}</span>}
                <span className="block truncate text-[12px] text-gray-500" title={f.record.title ?? undefined}>{f.record.type_label}{f.record.title ? ` · ${f.record.title}` : ''}</span>
              </span>
            ) : '—') },
          { title: 'Added by', render: (_, f) => f.uploaded_by ?? '—' },
          { title: 'Added on', render: (_, f) => <span className="whitespace-nowrap">{fmtDateTime(f.uploaded_at)}</span> },
          { title: 'Size', align: 'right', render: (_, f) => <span className="whitespace-nowrap">{size(f.size)}</span> },
          {
            title: '', align: 'right', render: (_, f) => (f.store === 'TICKET_DOC'
              ? f.record?.route && <Link to={f.record.route} className="text-[13px] text-blue-700 hover:underline">Open ticket</Link>
              : (
                <span className="flex justify-end gap-1">
                  {canView(f) && <Button size="sm" variant="ghost" icon={<Eye size={14} />} aria-label={`View ${f.file_name}`} title="View" onClick={() => setViewing(f)} />}
                  <Button size="sm" variant="ghost" icon={<Download size={14} />} aria-label={`Download ${f.file_name}`} title="Download" onClick={() => download(f)} />
                </span>
              )) },
        ]}
      />
      {viewing && <Viewer file={viewing} onClose={() => setViewing(null)} onDownload={() => download(viewing)} />}
    </div>
  );
}

function Viewer({ file, onClose, onDownload }: { file: LibraryFile; onClose: () => void; onDownload: () => void }) {
  const [src, setSrc] = useState<{ url?: string; html?: string } | null>(null);
  const [error, setError] = useState('');
  const mime = file.mime_type ?? '';
  useEffect(() => {
    let url: string | undefined; let gone = false;
    fetchLibraryFile(file.id).then(async (blob) => {
      if (mime.startsWith('text/html')) { const html = await blob.text(); if (!gone) setSrc({ html }); return; }
      if (gone) return;
      url = URL.createObjectURL(new Blob([blob], { type: mime }));
      setSrc({ url });
    }).catch((e) => !gone && setError(apiError(e, 'The file could not be opened.')));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [file.id, mime]);
  return (
    <Modal isOpen onClose={onClose} title={file.file_name} size="xl" footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button icon={<Download size={14} />} onClick={onDownload}>Download</Button></>}>
      <div className="h-[65vh]">
        {error ? <p role="alert" className="py-10 text-center text-sm text-red-700">{error}</p>
          : !src ? <p role="status" className="py-10 text-center text-sm text-gray-500">Opening…</p>
            // An empty sandbox: a stored page can be looked at but can never run anything.
            : src.html !== undefined ? <iframe title={file.file_name} sandbox="" srcDoc={src.html} className="h-full w-full rounded border border-gray-200 bg-white" />
              : mime.startsWith('image/') ? <img src={src.url} alt={file.file_name} className="mx-auto max-h-full max-w-full object-contain" />
                : <iframe title={file.file_name} src={src.url} className="h-full w-full rounded border border-gray-200" />}
      </div>
    </Modal>
  );
}
