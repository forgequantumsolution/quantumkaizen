/** Detail-page tabs: version history with compare, and time spent per stage. */
import { useMemo, useState } from 'react';
import { Button, Card, EmptyState, Modal, Select, Spinner } from '@/components/ui';
import { History, Timer } from 'lucide-react';
import { useWorkflow, useWorkflowInsights, useWorkflowVersions, type WorkflowDetailResponse } from '@/lib/api/workflow';
import { formatDateTime } from '@/lib/utils';
import { deserializeFlow } from './builder/builder.serializer';
import { ChangeList } from './builder/dialogs';
import { useNames } from './builder/inspector/pickers';
import { diffWorkflows } from './builder/lib/diff';
import { formatHours } from './builder/lib/wording';

const Loading = () => (
  <div className="flex justify-center py-12">
    <Spinner />
  </div>
);

const Failed = ({ what, retry }: { what: string; retry: () => void }) => (
  <Card>
    <p className="text-sm text-red-700">{what} could not be loaded.</p>
    <Button variant="outline" size="sm" className="mt-3" onClick={retry}>
      Try again
    </Button>
  </Card>
);

export function VersionHistory({ workflowId, siteId }: { workflowId: string; siteId: string | null }) {
  const { data, isLoading, isError, refetch } = useWorkflowVersions(workflowId);
  const [pair, setPair] = useState<{ before: string; after: string } | null>(null);
  if (isLoading) return <Loading />;
  if (isError || !data) return <Failed what="Version history" retry={() => void refetch()} />;
  const items = [...data.items].sort((a, b) => b.version - a.version);
  if (items.length === 0)
    return (
      <Card>
        <EmptyState icon={History} title="No versions yet" description="Each time the workflow is published, a version is kept here." />
      </Card>
    );

  return (
    <>
      <Card noPadding>
        <ol className="divide-y divide-gray-100">
          {items.map((v, i) => {
            const previous = items[i + 1];
            return (
              <li key={v.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
                <div className="flex-1 min-w-[220px]">
                  <p className="text-sm font-semibold text-gray-900">
                    Version {v.version}
                    {v.isLatestVersion && <span className="ml-2 text-xs font-medium text-green-800">Latest</span>}
                    {v.id === workflowId && !v.isLatestVersion && (
                      <span className="ml-2 text-xs font-medium text-gray-600">You are viewing this one</span>
                    )}
                  </p>
                  <p className="text-sm text-gray-800 mt-0.5 break-words">{v.changeReason ?? 'No reason recorded'}</p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {v.createdBy?.name ?? 'Unknown'} · {formatDateTime(v.createdAt)} · {v.openTickets} open{' '}
                    {v.openTickets === 1 ? 'ticket' : 'tickets'}
                  </p>
                </div>
                {previous && (
                  <Button variant="outline" size="sm" onClick={() => setPair({ before: previous.id, after: v.id })}>
                    What changed
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      </Card>
      {pair && (
        <CompareDialog
          pair={pair}
          versions={items.map((v) => ({ value: v.id, label: `Version ${v.version}` }))}
          siteId={siteId}
          onChange={setPair}
          onClose={() => setPair(null)}
        />
      )}
    </>
  );
}

const graphOf = (d: WorkflowDetailResponse) => deserializeFlow(d.flow_json.nodes, d.flow_json.edges);

function CompareDialog({
  pair,
  versions,
  siteId,
  onChange,
  onClose,
}: {
  pair: { before: string; after: string };
  versions: { value: string; label: string }[];
  siteId: string | null;
  onChange: (p: { before: string; after: string }) => void;
  onClose: () => void;
}) {
  const before = useWorkflow(pair.before);
  const after = useWorkflow(pair.after);
  const names = useNames(siteId);
  const changes = useMemo(
    () => (before.data && after.data ? diffWorkflows(graphOf(before.data), graphOf(after.data), names) : null),
    [before.data, after.data, names],
  );
  return (
    <Modal isOpen onClose={onClose} title="Compare versions" size="lg">
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <Select
          label="From"
          aria-label="From version"
          value={pair.before}
          options={versions}
          onChange={(e) => onChange({ ...pair, before: e.target.value })}
        />
        <Select
          label="To"
          aria-label="To version"
          value={pair.after}
          options={versions}
          onChange={(e) => onChange({ ...pair, after: e.target.value })}
        />
      </div>
      {before.isError || after.isError ? (
        <p className="text-sm text-red-700">One of these versions could not be loaded.</p>
      ) : !changes ? (
        <Loading />
      ) : changes.length === 0 ? (
        <p className="text-sm text-gray-700">These versions are the same.</p>
      ) : (
        <ChangeList changes={changes} />
      )}
    </Modal>
  );
}

export function StageInsights({ workflowId }: { workflowId: string }) {
  const { data, isLoading, isError, refetch } = useWorkflowInsights(workflowId);
  if (isLoading) return <Loading />;
  if (isError || !data) return <Failed what="Time per stage" retry={() => void refetch()} />;
  const { stages } = data;
  if (!stages.some((s) => s.visits > 0 || s.openCount > 0))
    return (
      <Card>
        <EmptyState icon={Timer} title="No tickets yet" description="Time per stage appears once tickets have used this workflow." />
      </Card>
    );
  const longest = Math.max(...stages.map((s) => s.avgHours ?? 0));
  return (
    <Card noPadding>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="text-left px-4 py-3 text-sm text-gray-600">
            How long tickets stay in each stage. The longest bar is where work waits most.
          </caption>
          <thead>
            <tr className="text-left text-xs text-gray-600 border-y border-gray-200">
              <th scope="col" className="px-4 py-2 font-medium">Stage</th>
              <th scope="col" className="px-4 py-2 font-medium w-2/5">Average time</th>
              <th scope="col" className="px-4 py-2 font-medium text-right">Times used</th>
              <th scope="col" className="px-4 py-2 font-medium text-right">Open now</th>
              <th scope="col" className="px-4 py-2 font-medium text-right">Overdue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {stages.map((s) => (
              <tr key={s.canonicalId}>
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-gray-900">{s.name}</th>
                <td className="px-4 py-2.5">
                  {s.avgHours == null ? (
                    <span className="text-gray-600">No data</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2" aria-hidden>
                        <div
                          className="h-2 rounded-r bg-gold-500"
                          style={{ width: longest ? `${(s.avgHours / longest) * 100}%` : 0 }}
                        />
                      </div>
                      <span className="w-20 text-right tabular-nums text-gray-900">{formatHours(s.avgHours)}</span>
                    </div>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">{s.visits}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{s.openCount}</td>
                <td className={`px-4 py-2.5 text-right tabular-nums ${s.overdueCount ? 'text-red-700 font-semibold' : ''}`}>
                  {s.overdueCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
