import { useState } from 'react';
import { Alert, Button, DatePicker, Input, Select, Table, Tooltip, message } from 'antd';
import type { Dayjs } from 'dayjs';
import { Download, History, ShieldCheck, ShieldAlert } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import { buildTrailColumns } from '@/components/shared/EntityAuditTrail';
import AuditEntryDrawer from '@/components/shared/AuditEntryDrawer';
import PeriodicReviewSection from '@/features/lims/PeriodicReviewSection';
import {
  downloadTrailCsv,
  useAuditTrailList,
  useChainStatus,
  useTrailFacets,
  type TrailFilters,
  type TrailRow,
} from '@/lib/api/auditTrail';
import { usePageFilter } from '@/store/usePageFilter';
import PageToolbar from '@/components/layout/PageToolbar';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

const { RangePicker } = DatePicker;
const PAGE_SIZE = 25;

/**
 * System-wide audit trail viewer.
 *
 * The read surface for everything the trail captures: who changed what, when,
 * from where, and why — across every module, including security events.
 */
export default function AuditTrailPage() {
  const canRead = useHasPermission('audit_trail.read');
  const canExport = useHasPermission('audit_trail.export');
  const canReview = useHasPermission('data_review.read');

  const [entityType, setEntityType] = usePageFilter<string | undefined>('admin.audit-trail.audit-trail', 'entityType', undefined);
  const [module, setModule] = usePageFilter<string | undefined>('admin.audit-trail.audit-trail', 'module', undefined);
  const [action, setAction] = usePageFilter<string | undefined>('admin.audit-trail.audit-trail', 'action', undefined);
  const [criticality, setCriticality] = usePageFilter<string | undefined>('admin.audit-trail.audit-trail', 'criticality', undefined);
  const [user, setUser] = usePageFilter<string>('admin.audit-trail.audit-trail', 'user', '');
  const [search, setSearch] = usePageFilter<string>('admin.audit-trail.audit-trail', 'search', '');
  const [range, setRange] = usePageFilter<[Dayjs | null, Dayjs | null] | null>('admin.audit-trail.audit-trail', 'range', null);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState<TrailRow | null>(null);

  const filters: TrailFilters = {
    entity_type: entityType,
    module,
    action,
    criticality,
    user: user || undefined,
    search: search || undefined,
    from: range?.[0]?.startOf('day').toISOString(),
    to: range?.[1]?.endOf('day').toISOString(),
    page,
    page_size: PAGE_SIZE,
  };

  const { data, isLoading } = useAuditTrailList(filters, canRead);
  const { data: facets } = useTrailFacets(canRead);
  const { data: chain } = useChainStatus(canRead);

  // Any filter change invalidates the current page number.
  const on = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const reset = () => {
    setEntityType(undefined); setModule(undefined); setAction(undefined);
    setCriticality(undefined); setUser(''); setSearch(''); setRange(null); setPage(1);
  };

  const doExport = async () => {
    setExporting(true);
    try {
      await downloadTrailCsv({ ...filters, page: undefined, page_size: undefined });
      message.success('Export downloaded — this export has itself been recorded');
    } catch {
      message.error('Export failed');
    } finally {
      setExporting(false);
    }
  };

  if (!canRead) {
    return (
      <PageContainer>
        <PageToolbar icon={History} title="Audit Trail" />
        <div className="bg-white rounded-xl border border-gray-200 py-16 text-center">
          <ShieldCheck size={32} className="mx-auto text-gray-300 mb-3" />
          <div className="text-sm font-medium text-gray-700">No access to the audit trail</div>
          <div className="text-xs text-gray-500 mt-1">
            Requires the <code>audit_trail.read</code> permission.
          </div>
        </div>
      </PageContainer>
    );
  }

  const status = chain?.data;

  return (
    <PageContainer>
      <PageToolbar
        icon={History} title="Audit Trail" description="Every recorded action across the system: who did it, when, and what changed."
        meta={data?.meta ? `${data.meta.total.toLocaleString('en-IN')} entries` : undefined}
      >
        <FilterBar
          inline title="Filter the audit trail" searchPlaceholder="Search record, value or reason"
          search={search} onSearchChange={on(setSearch)}
          activeCount={[module, entityType, action, criticality, user, range?.[0]].filter(Boolean).length}
          onClear={reset}
        >
          <FilterField label="Module">
            <Select
              allowClear placeholder="Module" className="w-full" value={module}
              onChange={on(setModule)}
              options={(facets?.data.modules ?? []).map((m) => ({ value: m, label: m }))}
            />
          </FilterField>
          <FilterField label="Record type">
            <Select
              allowClear showSearch placeholder="Record type" className="w-full" value={entityType}
              onChange={on(setEntityType)}
              options={(facets?.data.entity_types ?? []).map((e) => ({ value: e, label: e }))}
            />
          </FilterField>
          <FilterField label="Action">
            <Select
              allowClear showSearch placeholder="Action" className="w-full" value={action}
              onChange={on(setAction)}
              options={(facets?.data.actions ?? []).map((a) => ({
                value: a, label: a.replace(/_/g, ' '),
              }))}
            />
          </FilterField>
          <FilterField label="Criticality">
            <Select
              allowClear placeholder="Criticality" className="w-full" value={criticality}
              onChange={on(setCriticality)}
              options={[
                { value: 'CRITICAL', label: 'Critical only' },
                { value: 'NORMAL', label: 'Normal' },
              ]}
            />
          </FilterField>
          <FilterField label="User">
            <Input
              allowClear placeholder="User" className="w-full" value={user}
              onChange={(e) => on(setUser)(e.target.value)}
            />
          </FilterField>
          <FilterField label="Date">
            <RangePicker className="w-full"
              value={range as never}
              onChange={(v) => on(setRange)(v as [Dayjs | null, Dayjs | null] | null)}
            />
          </FilterField>
        </FilterBar>
        {canExport && (
          <Tooltip title="Exports are themselves recorded in the trail">
            <Button icon={<Download size={14} />} loading={exporting} onClick={doExport}>
              Export CSV
            </Button>
          </Tooltip>
        )}
      </PageToolbar>

      {status && (
        <Alert
          type={status.intact ? 'success' : 'warning'}
          showIcon
          icon={status.intact ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
          className="mb-4"
          message={
            status.intact
              ? `Integrity verified — ${status.checked.toLocaleString('en-IN')} entries chained, none altered`
              : `Integrity check found ${status.breaks.length} discontinuit${status.breaks.length === 1 ? 'y' : 'ies'}`
          }
          description={
            status.unsealed > 0
              ? `${status.unsealed} recent entr${status.unsealed === 1 ? 'y is' : 'ies are'} awaiting the next chain seal (runs every 30 seconds).`
              : undefined
          }
        />
      )}

      {/* Periodic, signed review of the audit trail of every module. A platform
          function: available without the Laboratory licence. */}
      {canReview && <PeriodicReviewSection />}


      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <Table<TrailRow>
          rowKey="id"
          size="small"
          loading={isLoading}
          dataSource={data?.data ?? []}
          columns={buildTrailColumns({ showRecord: true })}
          // Fixed layout + per-column widths keeps every row the same height and
          // stops long ids from pushing neighbouring cells out of their column.
          tableLayout="fixed"
          onRow={(record) => ({
            onClick: () => setSelected(record),
            className: 'cursor-pointer',
          })}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.meta.total ?? 0,
            showSizeChanger: false,
            onChange: setPage,
          }}
        />
      </div>

      <AuditEntryDrawer row={selected} open={!!selected} onClose={() => setSelected(null)} />
    </PageContainer>
  );
}

