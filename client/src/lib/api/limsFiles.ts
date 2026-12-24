/**
 * LIMS — files kept with a record (raw data, attachments). Backend: /api/lims-files.
 * Files are never deleted: one that should not count is withdrawn with a reason and stays listed.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type LimsFileEntity = 'SampleTest';
export type LimsFileKind = 'RAW_DATA' | 'ATTACHMENT';
export type LimsFileStatus = 'ACTIVE' | 'WITHDRAWN';

export interface LimsFile {
  id: string;
  entity_type: string;
  entity_id: string;
  kind: LimsFileKind;
  file_name: string;
  mime_type: string;
  size: number;
  sha256: string;
  status: LimsFileStatus;
  withdrawn_reason: string | null;
  withdrawn_at: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
}

export interface UploadLimsFileBody {
  entity_type: LimsFileEntity;
  entity_id: string;
  kind: LimsFileKind;
  file_name: string;
  mime_type: string;
  content_base64: string;
}

/** The server refuses anything larger. */
export const LIMS_FILE_MAX_BYTES = 10 * 1024 * 1024;

export const limsFileKeys = {
  all: ['lims-files'] as const,
  list: (entityType: string, entityId: string) => ['lims-files', entityType, entityId] as const,
};

export const useLimsFiles = (entityType: LimsFileEntity, entityId: string | undefined) =>
  useQuery<{ data: LimsFile[] }>({
    queryKey: limsFileKeys.list(entityType, entityId ?? ''),
    queryFn: () => api.get('/lims-files', { params: { entity_type: entityType, entity_id: entityId } }).then((r) => r.data),
    enabled: !!entityId,
  });

export const useUploadLimsFile = () => {
  const qc = useQueryClient();
  return useMutation<LimsFile, unknown, UploadLimsFileBody>({
    mutationFn: (b) => api.post('/lims-files', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: limsFileKeys.all }),
  });
};

export const useWithdrawLimsFile = () => {
  const qc = useQueryClient();
  return useMutation<LimsFile, unknown, { id: string; reason: string }>({
    mutationFn: ({ id, reason }) => api.post(`/lims-files/${id}/withdraw`, { reason }).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: limsFileKeys.all }),
  });
};

/** Read a file as base64 (without the `data:…;base64,` prefix). */
export const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result ?? '');
      resolve(s.slice(s.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });

/**
 * Fetch the file with the session token and hand it to the browser as a download.
 * A plain link would not carry the Bearer header.
 */
export async function downloadLimsFile(file: Pick<LimsFile, 'id' | 'file_name'>): Promise<void> {
  try {
    const res = await api.get(`/lims-files/${file.id}/download`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.file_name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    // With responseType 'blob' the error body is a Blob too: unwrap it so the caller sees the server's message.
    const data = (err as { response?: { data?: unknown } })?.response?.data;
    if (data instanceof Blob) {
      try { (err as { response: { data: unknown } }).response.data = JSON.parse(await data.text()); } catch { /* not JSON: keep as is */ }
    }
    throw err;
  }
}

export const formatBytes = (n: number): string => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};
