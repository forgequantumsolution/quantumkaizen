// Columns on the lab-resources overview: by status, near end of life, flagged.
// Shows nothing when the user cannot read columns or the feature is not set up.
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Cylinder } from 'lucide-react';
import { Donut, GOOD, NEUTRAL, SERIES_1, VIOLET, WARN, Widget } from '@/components/dashboard/kit';
import { useHasPermission } from '@/stores/authStore';
import { useColumnOverview, type ColumnOverview, type ColumnStatus } from './api';

const COLOUR: Record<ColumnStatus, string> = { NEW: SERIES_1, QUALIFIED: VIOLET, IN_USE: GOOD, UNDER_OBSERVATION: WARN, RETIRED: NEUTRAL };

function Rows({ rows, empty, detail }: { rows: ColumnOverview['flagged']; empty: string; detail: (r: ColumnOverview['flagged'][number]) => string }) {
  if (!rows.length) return <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">{empty}</div>;
  return (
    <ul className="divide-y divide-gray-100">
      {rows.slice(0, 6).map((r) => (
        <li key={r.id}>
          <Link to={`/lims/resources/columns/${r.id}`} className="flex items-baseline gap-3 px-4 py-2 text-[12px] hover:bg-gray-50">
            <span className="shrink-0 font-medium text-blue-700">{r.code}</span>
            <span className="min-w-0 flex-1 truncate text-gray-700" title={detail(r)}>{detail(r)}</span>
            <span className="shrink-0 text-gray-500">{r.status_name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function ColumnTiles() {
  const canRead = useHasPermission('lab_column.read');
  const { data } = useColumnOverview(canRead);
  if (!canRead || !data) return null;
  return (
    <div className="mt-6">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900"><Cylinder size={15} className="text-gray-500" />Columns</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Widget title="Columns by status" icon={Cylinder} to="/lims/resources/columns">
          <Donut unit="columns" empty="No columns registered yet" data={data.by_status.map((s) => ({ name: s.name, value: s.count, color: COLOUR[s.status] ?? NEUTRAL }))} />
        </Widget>
        <Widget title={`End of life near (${data.near_end_of_life_count})`} sub="At the warning level or past a life limit" icon={AlertTriangle} to="/lims/resources/columns?life=1" flush>
          <Rows rows={data.near_end_of_life} empty="No column is near its end of life" detail={(r) => `${r.life_pct}% of life used · ${r.reasons.join('; ')}`} />
        </Widget>
        <Widget title={`Performance flagged (${data.flagged_count})`} sub="A run outside a limit, or a steady drift" icon={Activity} to="/lims/resources/columns?flagged=1" flush>
          <Rows rows={data.flagged} empty="No column is flagged" detail={(r) => r.performance_reasons.join('; ')} />
        </Widget>
      </div>
    </div>
  );
}
