// What every quality record page (complaint, recall) reads the same way: the
// server's own error message, a record's history, signatures and files, and the
// pickers for records owned by other modules.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

type ApiError = { response?: { status?: number; data?: { error?: { message?: string; details?: Record<string, unknown> } } } };

/** The message the server sent with a refused request. */
export const apiError = (e: unknown, fallback: string): string => {
  const err = (e as ApiError)?.response?.data?.error;
  // Field errors from validation arrive as { field: [messages] }: show the first.
  const first = err?.details && err.message === 'Validation failed'
    ? Object.values(err.details).flat().find((m): m is string => typeof m === 'string')
    : undefined;
  return first ?? err?.message ?? fallback;
};
export const apiStatus = (e: unknown): number | undefined => (e as ApiError)?.response?.status;

/** A request that fails because the feature is not set up, not licensed or not permitted will fail again: do not retry it. */
export const retryUnlessRefused = (count: number, e: unknown) => {
  const s = apiStatus(e);
  if (s && ((s >= 400 && s < 500) || s === 503)) return false;
  return count < 2;
};

export interface HistoryEntry { id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null; user_name: string; user_role: string | null; created_at: string }
export interface SignatureEntry { id: string; meaning: string; user_name: string; signed_at: string; invalidated_at: string | null; reason: string | null }
export interface RecordFile { id: string; file_name: string; mime_type: string; size: number; sha256: string; status: 'ACTIVE' | 'WITHDRAWN'; withdrawn_reason: string | null; withdrawn_at: string | null; uploaded_by: string | null; uploaded_at: string }
export interface LinkedRecord { id: string; entity_type: string; entity_id: string; relation: string; created_at: string; number: string | null; title: string | null; state: string | null; record_type: string | null; path: string }
/** One open move of a record: what it is called, whether it is signed, and what the record still lacks. */
export interface Move { to: string; label: string; signed: boolean; reason_required: boolean; permitted: boolean; missing: string[] }
export interface Lookup<T> { available: boolean; data: T[] }
export interface LookupOption { id: string; number?: string; title?: string; name?: string; state?: string | null; type?: string | null }

/** `base` is the record's own address, e.g. "/complaints/<id>". */
export const useRecordHistory = (base: string, enabled = true) =>
  useQuery<{ data: HistoryEntry[] }>({ queryKey: ['record', base, 'history'], queryFn: () => api.get(`${base}/history`).then((r) => r.data), enabled, retry: retryUnlessRefused });

export const useRecordSignatures = (base: string, enabled = true) =>
  useQuery<{ data: SignatureEntry[] }>({ queryKey: ['record', base, 'signatures'], queryFn: () => api.get(`${base}/signatures`).then((r) => r.data), enabled, retry: retryUnlessRefused });

export const useRecordFiles = (base: string, enabled = true) =>
  useQuery<{ data: RecordFile[] }>({ queryKey: ['record', base, 'files'], queryFn: () => api.get(`${base}/files`).then((r) => r.data), enabled, retry: retryUnlessRefused });

export const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });

export const useUploadRecordFile = (base: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) =>
      api.post(`${base}/files`, { file_name: file.name, mime_type: file.type || 'application/octet-stream', content_base64: await fileToBase64(file) }).then((r) => r.data as RecordFile),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['record', base] }),
  });
};

export const useWithdrawRecordFile = (base: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fileId: string; reason: string }) => api.post(`${base}/files/${v.fileId}/withdraw`, { reason: v.reason }).then((r) => r.data as RecordFile),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['record', base] }),
  });
};

/** Fetch a file with the session's token and hand it to the browser as a download. */
export const downloadRecordFile = async (base: string, file: Pick<RecordFile, 'id' | 'file_name'>) => {
  const res = await api.get(`${base}/files/${file.id}/download`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.file_name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/** A picker's options. `available: false` means the owning module cannot be read: fall back to typing. */
export const useLookup = <T = LookupOption>(url: string, params: Record<string, string | undefined>, enabled = true) =>
  useQuery<Lookup<T>>({
    queryKey: ['lookup', url, params],
    queryFn: () => api.get(url, { params }).then((r) => r.data),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
