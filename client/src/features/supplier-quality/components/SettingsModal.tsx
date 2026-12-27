// Module settings: years between qualifications by risk class, scorecard
// weights and certificate notice days. A change is signed, because it alters
// how every later due date and score is worked out.
import { useEffect, useState } from 'react';
import { InputNumber, Spin } from 'antd';
import { useConfig, useUpdateConfig, type Config, type RiskClass, type ScoreWeights } from '../api';
import { Labelled, LoadError, RISK_CLASS, SCORE_COMPONENT, SignModal } from './shared';

const RISKS: RiskClass[] = ['CRITICAL', 'MAJOR', 'MINOR'];
const WEIGHTS: (keyof ScoreWeights)[] = ['quality', 'delivery', 'complaints', 'scar', 'audit'];

export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const { data, isLoading, error } = useConfig();
  const save = useUpdateConfig();
  const [form, setForm] = useState<Pick<Config, 'requal_years' | 'score_weights' | 'cert_notice_days'> | null>(null);
  useEffect(() => { if (data && !form) setForm({ requal_years: { ...data.requal_years }, score_weights: { ...data.score_weights }, cert_notice_days: [...data.cert_notice_days] }); }, [data, form]);

  const total = form ? WEIGHTS.reduce((a, k) => a + (form.score_weights[k] ?? 0), 0) : 0;
  const days = form?.cert_notice_days ?? [];
  const ready = !!form && total > 0 && days.length > 0 && days.every((d) => Number.isInteger(d) && d > 0) && RISKS.every((r) => form.requal_years[r] >= 0.5);

  return (
    <SignModal
      title="Supplier qualification settings" okText="Save and sign" busy={save.isPending} error={save.error} ready={ready}
      intro="These settings apply to every supplier from now on. Dates and scores already recorded are not changed."
      onClose={onClose}
      onSign={(sig) => form && save.mutate({ ...form, ...sig }, { onSuccess: onClose })}
    >
      {isLoading && <div className="py-6 text-center"><Spin /></div>}
      {error ? <LoadError error={error} what="The settings" /> : null}
      {form && (
        <div className="space-y-4">
          <fieldset>
            <legend className="text-[13px] font-semibold text-gray-900">Years between qualifications</legend>
            <div className="mt-1 grid grid-cols-3 gap-3">
              {RISKS.map((r) => (
                <Labelled key={r} label={RISK_CLASS[r]!} hint={`Default ${data!.defaults.requal_years[r]}`}>
                  <InputNumber className="w-full" min={0.5} max={20} step={0.5} value={form.requal_years[r]} onChange={(v) => setForm({ ...form, requal_years: { ...form.requal_years, [r]: v ?? 0 } })} />
                </Labelled>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-[13px] font-semibold text-gray-900">Scorecard weights</legend>
            <p className="text-[12px] text-gray-500">Relative weights; they need not add up to 100. A part with no data in a period is left out and the rest are scaled up. Total now: {total}.</p>
            <div className="mt-1 grid grid-cols-3 gap-3">
              {WEIGHTS.map((k) => (
                <Labelled key={k} label={SCORE_COMPONENT[k]!} hint={`Default ${data!.defaults.score_weights[k]}`}>
                  <InputNumber className="w-full" min={0} max={100} value={form.score_weights[k]} onChange={(v) => setForm({ ...form, score_weights: { ...form.score_weights, [k]: v ?? 0 } })} />
                </Labelled>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-[13px] font-semibold text-gray-900">Certificate expiry notices, days before expiry</legend>
            <div className="mt-1 grid grid-cols-3 gap-3">
              {[0, 1, 2].map((i) => (
                <Labelled key={i} label={`Notice ${i + 1}`} hint={`Default ${data!.defaults.cert_notice_days[i] ?? '—'}`}>
                  <InputNumber className="w-full" min={1} max={365} precision={0} value={days[i]} onChange={(v) => { const next = [...days]; if (v) next[i] = v; else next.splice(i, 1); setForm({ ...form, cert_notice_days: next }); }} />
                </Labelled>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </SignModal>
  );
}
