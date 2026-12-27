// "Quality tools" widgets placed under the CAPA, change control and deviation
// boards: overdue actions, effectiveness checks due, deviations by
// classification and the root cause Pareto. Figures come from the tools
// recorded on the tickets this user may read; the board above them is built
// from the tickets themselves.
import { AlarmClock, BarChart3, ListChecks, PieChart } from 'lucide-react';
import { BAD, GOOD, NEUTRAL, SERIES_1, WARN, Donut, Widget, plural, Bars, BoardSkeleton } from '@/components/dashboard/kit';
import { apiError, apiStatus } from '@/components/record/recordApi';
import { useToolsOverview, type Kind, type Overview } from './api';

const ROW = 'grid grid-cols-1 md:grid-cols-2 min-[1400px]:grid-cols-3 gap-4';
const CLASS: Record<string, { name: string; color: string }> = {
  CRITICAL: { name: 'Critical', color: BAD }, MAJOR: { name: 'Major', color: WARN }, MINOR: { name: 'Minor', color: GOOD }, NOT_CLASSIFIED: { name: 'Not classified', color: NEUTRAL },
};
const Nothing = ({ children }: { children: string }) => <div className="flex h-[160px] items-center justify-center px-4 text-center text-sm text-gray-400">{children}</div>;

function OverdueActions({ d, what }: { d: Overview['overdue_actions']; what: string }) {
  const owners = Object.entries(d.rows.reduce<Record<string, number>>((m, a) => { const k = a.owner_name ?? 'No owner'; m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 7);
  return (
    <Widget title="Overdue actions by owner" sub={d.count ? `${plural(d.count, 'action')} past the due date` : `No ${what} is overdue`} icon={AlarmClock}>
      <Bars rows={owners.map(([k, v]) => [k, v] as const)} empty="Nothing is overdue." />
    </Widget>
  );
}

function ChecksDue({ d }: { d: Overview['effectiveness_due'] }) {
  const late = d.rows.filter((c) => c.overdue).length;
  return (
    <Widget title="Effectiveness checks due" sub={d.count ? `${plural(d.count, 'check')} overdue or due in 14 days` : 'No check is due'} icon={ListChecks}>
      <Donut unit="checks" empty="No effectiveness check is due in the next 14 days." data={[{ name: 'Overdue', value: late, color: BAD }, { name: 'Due in 14 days', value: d.rows.length - late, color: SERIES_1 }]} />
    </Widget>
  );
}
/** Categories from the most to the least frequent, with the running share of all investigations. */
function Pareto({ rows, total, className }: { rows: Overview['root_causes']; total: number; className?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  let running = 0;
  return (
    <Widget title="Root cause categories" sub={total ? `Pareto of ${plural(total, 'investigation')} with a root cause category` : 'From the investigations on these records'} icon={BarChart3} className={className}>
      {max === 0 ? <Nothing>No investigation has a root cause category yet.</Nothing> : (
        <ul className="space-y-2">
          {rows.slice(0, 8).map((r) => {
            running += r.value;
            const cumulative = Math.round((running / total) * 100);
            return (
              <li key={r.key} className="grid grid-cols-[minmax(0,9rem)_1fr_1.5rem_3rem] items-center gap-2 text-xs" title={`${r.label}: ${r.value} (${cumulative}% cumulative)`}>
                <span className="truncate text-gray-700">{r.label}</span>
                <span className="h-3.5 rounded bg-gray-100"><span className="block h-full rounded" style={{ width: `${(r.value / max) * 100}%`, minWidth: 4, background: SERIES_1 }} /></span>
                <span className="text-right font-medium text-gray-900 tabular-nums">{r.value}</span>
                <span className="text-right text-[11px] text-gray-500 tabular-nums">{cumulative}%</span>
              </li>
            );
          })}
          <li className="pt-1 text-right text-[11px] text-gray-500">Count · cumulative share</li>
        </ul>
      )}
    </Widget>
  );
}

export default function QualityToolsWidgets({ kind }: { kind: Kind }) {
  const { data, error, isLoading } = useToolsOverview(kind);
  if (isLoading) return <div className="mt-4"><BoardSkeleton kpis={0} rows={1} label="Loading quality tools" /></div>;
  if (error || !data) {
    // A stated refusal (not set up, not permitted) is shown once, quietly; the board above still works.
    const status = apiStatus(error);
    if (status !== 503 && status !== 403) return null;
    return <p className="mt-4 rounded-lg border border-gray-200 bg-white px-4 py-3 text-[12px] text-gray-600">Quality tools figures are not shown: {apiError(error, 'not available')}.</p>;
  }
  const classes = data.deviation_classes.filter((c) => c.value > 0).map((c) => ({ name: CLASS[c.key]?.name ?? c.key, value: c.value, color: CLASS[c.key]?.color ?? NEUTRAL }));
  return (
    <section aria-label="Quality tools" className="mt-4 space-y-2">
      <h2 className="text-[13px] font-semibold text-gray-900">Quality tools</h2>
      <div className={ROW}>
        {kind === 'deviation' && (
          <Widget title="Deviations by classification" sub="From the classification questions, with QA overrides" icon={PieChart}>
            <Donut data={classes} unit="deviations" empty="No deviation has been classified with the built-in tool yet." />
          </Widget>
        )}
        {kind === 'capa' && <ChecksDue d={data.effectiveness_due} />}
        <OverdueActions d={data.overdue_actions} what={kind === 'deviation' ? 'immediate action' : kind === 'capa' ? 'CAPA action' : 'implementation action'} />
        {kind !== 'change' && <Pareto rows={data.root_causes} total={data.investigations} className="md:col-span-2 min-[1400px]:col-span-1" />}
      </div>
    </section>
  );
}
