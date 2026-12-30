// A written result, with the analyst's judgement against the specification's wording when it has one.
import { Input, Select } from 'antd';
import { isJudged, savedVerdict, type Result, type ResultEdits } from '@/lib/api/testing';

export default function TextResultInput({ result: r, edit, onChange }: { result: Result; edit?: ResultEdits[string]; onChange: (edit: ResultEdits[string]) => void }) {
  const text = edit?.text_value ?? r.text_value ?? '';
  const complies = edit ? edit.complies : savedVerdict(r);
  return (
    <div className="space-y-1">
      <Input size="small" aria-label={`Result for ${r.analyte_name}`} value={text} onChange={(e) => onChange({ text_value: e.target.value, complies })} />
      {isJudged(r) && (
        <Select<'yes' | 'no'>
          size="small" className="w-full" aria-label={`Does ${r.analyte_name} comply?`} placeholder="Does it comply?" value={complies === undefined ? undefined : complies ? 'yes' : 'no'}
          status={complies === false ? 'error' : undefined}
          onChange={(v) => onChange({ text_value: text, complies: v === 'yes' })}
          options={[{ value: 'yes', label: 'Complies' }, { value: 'no', label: 'Does not comply' }]}
        />
      )}
      {complies === false && r.evaluation !== 'OOS' && <div className="text-[10px] text-state-oos">⚠ Out of spec — will raise an investigation</div>}
    </div>
  );
}
