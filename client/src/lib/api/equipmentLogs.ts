/**
 * LIMS — instrument logbook. Backend: /api/equipment-logs.
 * Lines are append-only: there is no edit and no delete.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type LogKind = 'USE' | 'CLEANING' | 'MAINTENANCE' | 'CALIBRATION' | 'BREAKDOWN' | 'OTHER';
export const LOG_KINDS: LogKind[] = ['USE', 'CLEANING', 'MAINTENANCE', 'CALIBRATION', 'BREAKDOWN', 'OTHER'];
export const LOG_KIND_META: Record<LogKind, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'gray' }> = {
  USE: { label: 'Use', tone: 'blue' },
  CLEANING: { label: 'Cleaning', tone: 'green' },
  MAINTENANCE: { label: 'Maintenance', tone: 'amber' },
  CALIBRATION: { label: 'Calibration', tone: 'green' },
  BREAKDOWN: { label: 'Breakdown', tone: 'red' },
  OTHER: { label: 'Other', tone: 'gray' },
};

export interface EquipmentLog {
  id: string;
  equipment_id: string;
  kind: LogKind;
  description: string;
  reference: string | null;
  /** Set on the line written automatically when the instrument is bound to a test. */
  sample_test_id: string | null;
  started_at: string;
  ended_at: string | null;
  by: string | null;
  created_at: string;
}

export interface EquipmentLogBody {
  equipment_id: string;
  kind: LogKind;
  description: string;
  reference?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
}

const keys = {
  all: ['equipment-logs'] as const,
  list: (equipmentId: string, kind?: LogKind) => ['equipment-logs', equipmentId, kind ?? 'ALL'] as const,
};

export const useEquipmentLogs = (equipmentId: string | undefined, kind?: LogKind) =>
  useQuery<{ data: EquipmentLog[] }>({
    queryKey: keys.list(equipmentId ?? '', kind),
    queryFn: () => api.get('/equipment-logs', { params: { equipment_id: equipmentId, kind } }).then((r) => r.data),
    enabled: !!equipmentId,
  });

export const useAddEquipmentLog = () => {
  const qc = useQueryClient();
  return useMutation<EquipmentLog, unknown, EquipmentLogBody>({
    mutationFn: (b) => api.post('/equipment-logs', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};
