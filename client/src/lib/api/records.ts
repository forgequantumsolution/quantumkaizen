// Connected records (any module to any module) and the DMS records library.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused } from '@/components/record/recordApi';

export interface ConnectedRecord {
  type: string; type_label: string; group: string; id: string; number: string; title: string | null; route: string | null;
  state: string | null; relation: string; note: string | null;
  /** Set for links made by hand; null for links that follow from the data. */
  link_id: string | null;
}
export interface RaiseOption { workflow_id: string; workflow_name: string; type_name: string }
export interface Connections {
  record: { type: string; id: string; number: string; title: string };
  can_link: boolean; ready: boolean; raise: RaiseOption[]; data: ConnectedRecord[];
}
export interface RecordTypeOption { type: string; label: string; group: string }
export interface RecordHit { id: string; number: string; title: string | null }

const path = (type: string, id: string) => `/records/${type}/${id}`;

export const useConnections = (type: string, id: string | undefined) =>
  useQuery<Connections>({ queryKey: ['connections', type, id], queryFn: () => api.get(`${path(type, id!)}/connections`).then((r) => r.data), enabled: !!id, retry: retryUnlessRefused });

export const useRecordTypes = (enabled: boolean) =>
  useQuery<{ data: RecordTypeOption[] }>({ queryKey: ['record-types'], queryFn: () => api.get('/records/types').then((r) => r.data), enabled, staleTime: 300_000 });

export const useRecordSearch = (type: string, q: string) =>
  useQuery<{ data: RecordHit[] }>({ queryKey: ['record-search', type, q], queryFn: () => api.get('/records/search', { params: { type, q } }).then((r) => r.data), enabled: !!type, placeholderData: (prev, query) => (query?.queryKey[1] === type ? prev : undefined) });

/** A link shows on both records, so every open connections list is read again. */
const useConnectionChange = <V, R>(run: (v: V) => Promise<R>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSuccess: () => qc.invalidateQueries({ queryKey: ['connections'] }) });
};
export const useLinkRecord = (type: string, id: string) =>
  useConnectionChange((v: { target_type: string; target_id: string; relation: string; note?: string }) => api.post(`${path(type, id)}/links`, v).then((r) => r.data));
export const useUnlinkRecord = () =>
  useConnectionChange((v: { id: string; reason: string }) => api.post(`/records/links/${v.id}/remove`, { reason: v.reason }));
export const useRaiseFrom = (type: string, id: string) =>
  useConnectionChange((v: { workflow_id: string; title: string; description?: string; due_date?: string }) => api.post(`${path(type, id)}/raise`, v).then((r) => r.data as { number: string; route: string; type_name: string }));

export interface LibraryFile {
  id: string; store: 'FILE' | 'TICKET_DOC'; kind: 'REPORT' | 'ATTACHMENT' | 'RAW_DATA'; file_name: string; mime_type: string | null; size: number | null;
  sha256: string | null; status: string; uploaded_by: string | null; uploaded_at: string;
  record: { type: string; type_label: string; group: string; number: string; title: string | null; route: string | null } | null;
}
export interface LibraryQuery { kind?: string; group?: string; search?: string; page: number }
export const useRecordsLibrary = (q: LibraryQuery) =>
  useQuery<{ data: LibraryFile[]; total: number; page_size: number; groups: string[] }>({
    queryKey: ['dms-records', q], queryFn: () => api.get('/dms/records', { params: q }).then((r) => r.data), placeholderData: (p) => p, retry: retryUnlessRefused,
  });
export const fetchLibraryFile = (id: string) => api.get(`/dms/records/${id}/download`, { responseType: 'blob' }).then((r) => r.data as Blob);
