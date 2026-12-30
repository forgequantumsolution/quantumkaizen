import { GitBranch } from 'lucide-react';
import type { DecisionNodeData } from '../builder.types';
import type { NodeComponentProps } from './types';

export default function DecisionNode({ data, selected }: NodeComponentProps<DecisionNodeData>) {
  return (
    <div
      className="wf-node-card"
      style={{
        minWidth: 198,
        borderRadius: 12,
        borderStyle: 'solid',
        borderWidth: '1px 1px 1px 4px',
        borderColor: `${selected ? '#C9A84C' : '#FCD34D'} ${selected ? '#C9A84C' : '#FCD34D'} ${selected ? '#C9A84C' : '#FCD34D'} ${'#D97706'}`,
        background: '#FFFDF5',
        boxShadow: selected
          ? '0 0 0 3px rgba(201,168,76,0.22)'
          : '0 4px 12px rgba(217,119,6,0.10)',
        overflow: 'hidden',
      }}
    >
      <div
        className="px-3 py-2 text-[11px] font-semibold tracking-wide uppercase text-amber-800"
        style={{ background: 'linear-gradient(135deg,#FEF3C7 0%,#FFFBEB 100%)' }}
      >
        <div className="flex items-center gap-1.5">
          <GitBranch size={13} />
          <span>Choose a path</span>
        </div>
      </div>
      <div className="px-3 py-2.5">
        <div className="text-sm font-semibold text-gray-900">{data.label || 'Choose a path'}</div>
        <div className="text-xs text-amber-700 mt-0.5">
          {data.branchCount} possible paths
        </div>
      </div>
    </div>
  );
}
