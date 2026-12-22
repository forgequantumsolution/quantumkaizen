/**
 * LIMS — reports built from records already in the system. Backend: /api/lims-reports.
 * Read-only: nothing here changes a record.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CalcRecord } from '@/lib/api/testing';

// ── Product quality review ──
export interface PqrAttribute {
  test: string;
  analyte: string;
  unit: string | null;
  lower: number | null;
  upper: number | null;
  points: { batch_no: string; mfg_date: string; value: number; evaluation: string }[];
  n: number;
  min: number;
  max: number;
  mean: number;
  sd: number | null;
  rsd_pct: number | null;
  capability: { cpk: number; cp: number | null } | null;
  oos: number;
  oot: number;
}

export interface PqrReport {
  product: { id: string; code: string; name: string; strength: string | null; dosage_form: string | null; shelf_life_months: number | null; markets: string | null };
  period: { from: string; to: string };
  batches: {
    total: number; released: number; qc_approved: number; rejected: number; in_progress: number;
    rows: {
      id: string; batch_no: string; mfg_date: string; exp_date: string; size: number; unit: string; status: string;
      samples: string[]; coa: string[]; release_certificates: string[]; retained: number;
    }[];
  };
  attributes: PqrAttribute[];
  investigations: {
    total: number; oos: number; oot: number; open: number; confirmed: number; lab_error: number;
    rows: { id: string; code: string; kind: string; title: string; status: string; classification: string | null; batch_no: string | null; opened_at: string; closed_at: string | null; capa: string | null }[];
  };
  stability: { id: string; code: string; title: string; batch_no: string | null; status: string; start_date: string | null; pulls: number; excursions: number; open_excursions: number }[];
  monitoring_excursions: { id: string; code: string; point: string; parameter: string; value: number; unit: string; batch_no: string | null; status: string | null; deviation_ref: string | null; sampled_at: string }[];
  data_integrity: { results_changed_after_entry: number };
  notes: string[];
}

export interface PqrParams { product_id: string; from: string; to: string }

export const usePqr = (params: PqrParams | null) =>
  useQuery<PqrReport>({
    queryKey: ['lims-reports', 'pqr', params],
    queryFn: () => api.get('/lims-reports/pqr', { params }).then((r) => r.data),
    enabled: !!params,
    retry: false,
  });

// ── Analytical work record ──
export interface RecordSignature { id: string; meaning: string; by: string | null; at: string }

export interface RecordResult {
  id: string;
  analyte_name: string;
  unit: string | null;
  numeric_value: number | null;
  text_value: string | null;
  evaluation: string;
  min_value: number | null;
  max_value: number | null;
  alert_min: number | null;
  alert_max: number | null;
  decimals: number | null;
  calculation: string | null;
  calc_record: CalcRecord | null;
  entered_at: string | null;
  changes: { numeric_value: number | null; text_value: string | null; evaluation: string | null; reason: string | null; changed_by: string | null; changed_at: string }[];
}

export interface RecordTest {
  id: string;
  test_name: string;
  status: string;
  overall_result: string | null;
  review_status: string | null;
  technique: string | null;
  method: { code: string; name: string; sop_ref: string | null; version: string | number | null; pharmacopoeia_ref: string | null } | null;
  instrument: { code: string; name: string; calibration_due_at: string | null } | null;
  analyst: string | null;
  started_at: string | null;
  completed_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  results: RecordResult[];
  raw_data: { id: string; file_name: string; size: number | null; sha256: string | null; status: string; withdrawn_reason: string | null; uploaded_by: string | null; uploaded_at: string }[];
  signatures: RecordSignature[];
}

export interface AnalyticalRecord {
  organisation: { name: string; address: string | null; licence_no: string | null } | null;
  sample: {
    id: string; sample_number: string; ar_number: string | null; product_name: string; batch_no: string | null; sample_type: string | null; status: string; disposition: string | null;
    quantity: number | null; unit: string | null; collected_at: string | null; received_at: string | null; due_at: string | null;
    sampling_plan: string | null; containers_total: number | null; containers_sampled: number | null;
    receipt: { status: string | null; at: string | null; temperature_c: number | null; remarks: string | null; checklist: unknown };
    signatures: RecordSignature[];
  };
  tests: RecordTest[];
  investigations: { id: string; code: string; kind: string; title: string; phase: string | null; status: string; classification: string | null; conclusion: string | null; opened_at: string; closed_at: string | null }[];
  certificates: { id: string; coa_number: string; status: string; signatures: RecordSignature[] }[];
  generated_at: string;
}

export const useAnalyticalRecord = (sampleId: string | undefined) =>
  useQuery<AnalyticalRecord>({
    queryKey: ['lims-reports', 'analytical-record', sampleId ?? ''],
    queryFn: () => api.get(`/lims-reports/analytical-record/${sampleId}`).then((r) => r.data),
    enabled: !!sampleId,
    retry: false,
    // Always the record as it stands now.
    staleTime: 0,
  });
