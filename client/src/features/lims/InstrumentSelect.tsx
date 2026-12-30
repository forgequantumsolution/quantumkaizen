// Picks an instrument from the Equipment register. One that cannot be used shows why.
import { Select } from 'antd';
import { useEquipment } from '@/lib/api/lims';

export default function InstrumentSelect({ value, onChange, size, className }: { value?: string; onChange: (id: string | undefined) => void; size?: 'small'; className?: string }) {
  const { data, isLoading } = useEquipment({ status: 'ACTIVE' });
  return (
    <Select
      allowClear showSearch optionFilterProp="label" size={size} className={className} loading={isLoading} popupMatchSelectWidth={false}
      placeholder="Instrument, if used" aria-label="Instrument" value={value} onChange={(v) => onChange(v)}
      options={(data?.data ?? []).map((e) => {
        const why = e.calibration_overdue ? 'calibration overdue' : !e.calibration_due_at && e.calibration_frequency_days ? 'not calibrated' : null;
        return { value: e.id, label: `${e.code} — ${e.name}${why ? ` (${why})` : ''}`, disabled: !!why };
      })}
    />
  );
}
