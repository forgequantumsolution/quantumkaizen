/**
 * LIMS — import results from an instrument file. Backend: /api/integrations/instrument-import.
 * inspect → preview (a dry run, writes nothing) → commit (e-signed).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const MAPPING_FIELDS = ['sample_number', 'test', 'parameter', 'value', 'unit', 'instrument', 'analysed_at', 'analyst'] as const;
export type MappingField = (typeof MAPPING_FIELDS)[number];
export type ColumnMapping = Partial<Record<MappingField, string | null>>;

export type Delimiter = ',' | ';' | '\t' | '|';
export type DecimalSeparator = '.' | ',';

export type RowStatus =
  | 'matched' | 'incomplete' | 'sample_not_found' | 'test_not_found' | 'ambiguous' | 'locked' | 'already_has_result'
  | 'value_not_numeric' | 'unit_mismatch' | 'instrument_not_found' | 'duplicate_in_file' | 'blocked';
export type RowOutcome = 'IMPORTED' | 'SKIPPED' | 'FAILED';
export type ImportStatus = 'COMMITTING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';

/** The file being imported: an uploaded file (its bytes, base64) or pasted text. */
export interface ImportFileBody {
  file_name?: string;
  content_base64?: string;
  content_text?: string;
  delimiter?: Delimiter;
  has_header?: boolean;
  instrument_type?: string | null;
}

export interface FileFacts {
  name: string;
  source: 'UPLOAD' | 'PASTE';
  sha256: string;
  size: number;
  encoding: string;
  delimiter: Delimiter;
  headers: string[];
  row_count: number;
}

export interface PreviousImport {
  id: string;
  code: string;
  file_name: string;
  imported_by: string | null;
  imported_at: string;
  rows_imported: number;
  status: ImportStatus;
}

export interface InspectResult {
  file: FileFacts;
  sample_rows: { line: number; cells: string[] }[];
  suggested_mapping: ColumnMapping;
  mapping_from_import: string | null;
  suggested_decimal: DecimalSeparator;
  /** False until the database migration for imports has been applied: a file can be checked but not imported. */
  set_up: boolean;
  previous_imports: PreviousImport[];
}

export interface PreviewRow {
  line: number;
  status: RowStatus;
  message: string | null;
  sample_number: string;
  test: string | null;
  parameter: string | null;
  raw_value: string;
  numeric_value: number | null;
  unit: string | null;
  expected_unit: string | null;
  instrument: string | null;
  analysed_at: string | null;
  analyst: string | null;
  matched_test: string | null;
  matched_parameter: string | null;
  sample_id: string | null;
  sample_test_id: string | null;
  result_id: string | null;
}

export interface PreviewResult {
  file: FileFacts;
  mapping: ColumnMapping;
  decimal: DecimalSeparator;
  set_up: boolean;
  previous_imports: PreviousImport[];
  counts: { total: number } & Record<RowStatus, number>;
  rows: PreviewRow[];
}

export interface PreviewBody extends ImportFileBody {
  mapping: ColumnMapping;
  decimal?: DecimalSeparator;
}

export interface CommitBody extends PreviewBody {
  expected_sha256: string;
  credential: string;
  reason: string;
}

export interface CommittedRow extends PreviewRow {
  outcome: RowOutcome;
  evaluation: string | null;
}

export interface CommitResult {
  id: string;
  code: string;
  status: ImportStatus;
  file: FileFacts;
  counts: { total: number; matched: number; imported: number; skipped: number; failed: number };
  out_of_spec: number;
  out_of_trend: number;
  rows: CommittedRow[];
}

export interface ImportRecord {
  id: string;
  code: string;
  file_name: string;
  file_sha256: string;
  file_size: number;
  encoding: string;
  source: 'UPLOAD' | 'PASTE';
  instrument_type: string | null;
  mapping: ColumnMapping;
  status: ImportStatus;
  counts: { total: number; matched: number; imported: number; skipped: number; failed: number };
  reason: string | null;
  imported_by: string | null;
  imported_at: string;
  completed_at: string | null;
}

export interface ImportRecordRow {
  line: number;
  status: RowStatus;
  outcome: RowOutcome;
  message: string | null;
  sample_number: string | null;
  test: string | null;
  parameter: string | null;
  raw_value: string | null;
  numeric_value: number | null;
  unit: string | null;
  instrument: string | null;
  analysed_at: string | null;
  analyst: string | null;
  evaluation: string | null;
  sample_id: string | null;
}

export interface ImportTemplates {
  set_up: boolean;
  instrument_types: string[];
  data: { instrument_type: string; mapping: ColumnMapping; last_used_at: string; last_used_by: string | null; from_import: string }[];
}

const BASE = '/integrations/instrument-import';
const keys = {
  all: ['instrument-import'] as const,
  list: ['instrument-import', 'list'] as const,
  detail: (id: string) => ['instrument-import', 'detail', id] as const,
  templates: ['instrument-import', 'templates'] as const,
};

export const useImportTemplates = (enabled = true) =>
  useQuery<ImportTemplates>({ queryKey: keys.templates, queryFn: () => api.get(`${BASE}/templates`).then((r) => r.data), enabled });

export const useInspectFile = () =>
  useMutation<InspectResult, unknown, ImportFileBody>({ mutationFn: (body) => api.post(`${BASE}/inspect`, body).then((r) => r.data) });

export const usePreviewImport = () =>
  useMutation<PreviewResult, unknown, PreviewBody>({ mutationFn: (body) => api.post(`${BASE}/preview`, body).then((r) => r.data) });

/** Results change sample tests, worklists and investigations, so everything LIMS-side is refreshed. */
export const useCommitImport = () => {
  const qc = useQueryClient();
  return useMutation<CommitResult, unknown, CommitBody>({
    mutationFn: (body) => api.post(`${BASE}/commit`, body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries(),
  });
};

export const useImportRecords = (enabled = true) =>
  useQuery<{ data: ImportRecord[] }>({ queryKey: keys.list, queryFn: () => api.get(`${BASE}/imports`).then((r) => r.data), enabled });

export const useImportRecord = (id: string | undefined) =>
  useQuery<ImportRecord & { rows: ImportRecordRow[] }>({
    queryKey: keys.detail(id ?? ''),
    queryFn: () => api.get(`${BASE}/imports/${id}`).then((r) => r.data),
    enabled: !!id,
  });

/** The file exactly as it was received, fetched with the session token. */
export async function downloadImportFile(rec: Pick<ImportRecord, 'id' | 'file_name'>): Promise<void> {
  const res = await api.get(`${BASE}/imports/${rec.id}/file`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = rec.file_name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
