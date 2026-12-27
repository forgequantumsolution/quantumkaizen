import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Spin } from 'antd';
import {
  ArrowRight, Award, Beaker, Cylinder, Droplets, FlaskConical, LayoutGrid, UserCheck, type LucideIcon,
} from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';
import { useLabOverview, type LabOverview } from '@/lib/api/labInventory';
import { extractErr } from './shared';
import ColumnTiles from '../columns/ColumnTiles';

type Tone = 'neutral' | 'red' | 'amber';
interface Stat {
  label: string;
  value: number;
  /** Colour used when the value is above zero; a zero is always neutral. */
  tone: Tone;
}
interface CardDef {
  to: string;
  title: string;
  note: string;
  icon: LucideIcon;
  permission: string;
  total: number;
  stats: Stat[];
}

const expiry = (t: { expired: number; expiring_30d: number }): Stat[] => [
  { label: 'Expired', value: t.expired, tone: 'red' },
  { label: 'Expiring in 30 days', value: t.expiring_30d, tone: 'amber' },
];

/** The counts cover live stock only: consumed, disposed, rejected, discarded and retired items are left out by the server. */
const cards = (o: LabOverview): CardDef[] => [
  {
    to: '/lims/resources/reagents', title: 'Reagents', note: 'Lots in quarantine or in use', icon: FlaskConical, permission: 'reagent.read',
    total: o.reagents.total, stats: [...expiry(o.reagents), { label: 'In quarantine', value: o.reagents.in_quarantine, tone: 'amber' }],
  },
  {
    to: '/lims/resources/reference-standards', title: 'Reference Standards', note: 'In quarantine or released', icon: Award, permission: 'ref_standard.read',
    total: o.reference_standards.total,
    stats: [...expiry(o.reference_standards), { label: 'In quarantine', value: o.reference_standards.in_quarantine, tone: 'amber' }],
  },
  {
    to: '/lims/resources/working-standards', title: 'Working Standards', note: 'Pending verification or released', icon: Beaker, permission: 'working_standard.read',
    total: o.working_standards.total,
    stats: [...expiry(o.working_standards), { label: 'Pending verification', value: o.working_standards.pending_verification, tone: 'amber' }],
  },
  {
    to: '/lims/resources/solutions', title: 'Solutions', note: 'Prepared and in use', icon: Droplets, permission: 'solution.read',
    total: o.solutions.total, stats: expiry(o.solutions),
  },
  {
    to: '/lims/resources/columns', title: 'Columns', note: 'Not retired', icon: Cylinder, permission: 'lab_column.read',
    total: o.columns.total,
    stats: [
      { label: 'Near end of life (80 % or more)', value: o.columns.near_end_of_life, tone: 'amber' },
      { label: 'Quarantined', value: o.columns.quarantined, tone: 'amber' },
      { label: 'In use on a test', value: o.columns.in_use, tone: 'neutral' },
    ],
  },
  {
    to: '/lims/resources/authorisations', title: 'Analyst Authorisation', note: 'Authorisations not revoked', icon: UserCheck, permission: 'analyst_auth.read',
    total: o.authorisations.total, stats: expiry(o.authorisations),
  },
];

const TONE: Record<Tone, string> = { neutral: 'text-gray-900', red: 'text-red-700', amber: 'text-amber-700' };

export default function ResourcesOverviewPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const { data, isLoading, error } = useLabOverview();

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!data) body = <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The overview could not be loaded.')}</div>;
  else {
    body = (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {cards(data).map((c) => <OverviewCard key={c.to} card={c} linked={hasPermission(c.permission)} />)}
      </div>
    );
  }

  return (
    <PageContainer>
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><LayoutGrid size={22} className="text-gray-500" />Lab Resources</h1>
        <p className="text-xs text-gray-500 mt-0.5">What is expired, about to expire or waiting on someone, across everything a test depends on.</p>
      </div>
      {body}
      <ColumnTiles />
    </PageContainer>
  );
}

function OverviewCard({ card, linked }: { card: CardDef; linked: boolean }) {
  const Icon = card.icon;
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center shrink-0"><Icon size={17} /></span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-900 truncate">{card.title}</div>
            <div className="text-[11px] text-gray-500 truncate">{card.note}</div>
          </div>
        </div>
        <div className="text-2xl font-bold text-gray-900 tabular-nums leading-none">{card.total}</div>
      </div>
      <dl className="mt-4 space-y-1.5">
        {card.stats.map((s) => (
          <div key={s.label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-gray-600">{s.label}</dt>
            <dd className={cn('font-semibold tabular-nums', s.value > 0 ? TONE[s.tone] : 'text-gray-400')}>{s.value}</dd>
          </div>
        ))}
      </dl>
      {linked && (
        <div className="mt-4 pt-3 border-t border-gray-100 text-xs font-medium text-gold-700 inline-flex items-center gap-1 w-full">
          Open {card.title} <ArrowRight size={12} />
        </div>
      )}
    </>
  );
  const cls = 'block rounded-xl border border-gray-200 bg-white p-4 shadow-sm';
  return linked
    ? <Link to={card.to} className={cn(cls, 'transition-shadow hover:shadow-md hover:border-gray-300')}>{inner}</Link>
    : <div className={cls}>{inner}</div>;
}
