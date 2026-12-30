import { useEffect, useMemo, useState } from 'react';
import { App, Button, InputNumber, Select, Table } from 'antd';
import { Plus, UserCheck } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './SignDialog';
import { EMPTY, F, ListHeader, Pill, StatusCell, extractErr, statusOptions, type StatusMeta } from './shared';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { formatDate } from '@/lib/utils';
import { useMethods } from '@/lib/api/lims';
import { useUserDirectory } from '@/features/admin/users/hooks';
import {
  useAuthorisations, useGrantAuthorisation, useRevokeAuthorisation,
  type AnalystAuthorisation, type AuthorisationStatus,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const AUTHORISATION_STATUS: Record<AuthorisationStatus, StatusMeta> = {
  AUTHORISED: { label: 'Authorised', tone: 'green' },
  EXPIRED: { label: 'Expired', tone: 'red' },
  REVOKED: { label: 'Revoked', tone: 'gray' },
};

const EXPIRING_SOON_DAYS = 30;
const isExpiringSoon = (a: AnalystAuthorisation) => a.status === 'AUTHORISED' && a.days_left <= EXPIRING_SOON_DAYS;

export default function AuthorisationsPage() {
  const { message } = App.useApp();
  const canManage = useHasPermission('analyst_auth.manage');
  // Granting needs the method list, which has its own permission.
  const canReadMethods = useHasPermission('method.read');

  // This list has no server-side search or status filter (only user_id / method_id), so filter here.
  const [search, setSearch] = usePageFilter<string>('lims.resources.authorisations', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.authorisations', 'status', undefined);
  const { data, isLoading } = useAuthorisations();
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.data ?? []).filter((a) =>
      (!status || a.status === status)
      && (!q || [a.user_name, a.method_code, a.method_name].some((v) => v.toLowerCase().includes(q))));
  }, [data, search, status]);

  const [grantOpen, setGrantOpen] = useState(false);
  const [revoking, setRevoking] = useState<AnalystAuthorisation | null>(null);
  const revokeMut = useRevokeAuthorisation();

  const onRevoke = async (v: SignValues) => {
    if (!revoking) return;
    try {
      await revokeMut.mutateAsync({ id: revoking.id, ...v });
      message.success(`Authorisation of ${revoking.user_name} for ${revoking.method_code} revoked`);
      setRevoking(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={UserCheck}
        title="Analyst Authorisation"
        subtitle={`Who may run which test method, and until when. Rows with ${EXPIRING_SOON_DAYS} or fewer days left are highlighted.`}
        search={search} onSearch={setSearch} searchPlaceholder="Search analyst / method…"
        status={status} onStatus={setStatus} statuses={statusOptions(AUTHORISATION_STATUS)}
        action={canManage && canReadMethods && <Button type="primary" icon={<Plus size={14} />} onClick={() => setGrantOpen(true)}>Authorise</Button>}
      />

      <Table<AnalystAuthorisation>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No authorisations match.')}
        rowClassName={(a) => (isExpiringSoon(a) ? '[&>td]:!bg-amber-50' : '')}
        columns={[
          { title: 'Analyst', dataIndex: 'user_name', width: 200 },
          {
            title: 'Method', width: 280,
            render: (_: unknown, a) => <span><span className="font-mono text-xs text-gray-500">{a.method_code}</span> {a.method_name}</span>,
          },
          { title: 'Status', width: 120, render: (_: unknown, a) => <StatusCell status={a.status} meta={AUTHORISATION_STATUS} /> },
          { title: 'Authorised', width: 120, render: (_: unknown, a) => formatDate(a.authorised_at) },
          { title: 'Valid until', width: 120, render: (_: unknown, a) => formatDate(a.valid_until) },
          {
            title: 'Days left', width: 130, align: 'right',
            render: (_: unknown, a) => {
              if (a.status === 'REVOKED') return '—';
              if (a.days_left <= 0) return <span className="text-red-700">Lapsed</span>;
              return isExpiringSoon(a) ? <Pill tone="amber">{a.days_left} day{a.days_left === 1 ? '' : 's'}</Pill> : a.days_left;
            },
          },
          { title: 'Granted by', dataIndex: 'granted_by_name', width: 170, render: (v: string | null) => v ?? '—' },
          {
            title: '', width: 100, align: 'right',
            render: (_: unknown, a) => (canManage && a.status !== 'REVOKED'
              ? <Button size="small" danger onClick={() => setRevoking(a)}>Revoke</Button>
              : null),
          },
        ]}
      />

      {canManage && canReadMethods && <GrantDialog open={grantOpen} onClose={() => setGrantOpen(false)} />}
      <SignDialog
        open={!!revoking}
        title="Revoke authorisation"
        description={revoking && `You are signing that ${revoking.user_name} is no longer authorised to run ${revoking.method_code} — ${revoking.method_name}.`}
        confirmLabel="Sign & revoke"
        danger
        loading={revokeMut.isPending}
        onCancel={() => setRevoking(null)}
        onConfirm={onRevoke}
      />
    </PageContainer>
  );
}

/** Grant or renew: the server keeps one record per analyst and method, so granting again renews it. */
function GrantDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const grantMut = useGrantAuthorisation();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const { data: directory, isLoading: usersLoading } = useUserDirectory();
  const { data: methodData, isLoading: methodsLoading } = useMethods();
  const users = (directory?.items ?? []).filter((u) => u.id !== currentUserId);
  const methods = (methodData?.data ?? []).filter((m) => m.is_active);

  const [userId, setUserId] = useState<string | undefined>();
  const [methodId, setMethodId] = useState<string | undefined>();
  const [months, setMonths] = useState<number | null>(12);

  useEffect(() => {
    if (open) { setUserId(undefined); setMethodId(undefined); setMonths(12); }
  }, [open]);

  const monthsOk = months != null && Number.isInteger(months) && months >= 1 && months <= 60;

  const submit = async (v: SignValues) => {
    if (!userId || !methodId || !monthsOk || months == null) return;
    try {
      const a = await grantMut.mutateAsync({ user_id: userId, method_id: methodId, months, ...v });
      message.success(`${a.user_name} authorised for ${a.method_code} until ${formatDate(a.valid_until)}`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={open}
      title="Authorise analyst"
      description="You are signing that this analyst is trained and authorised to run the method. You cannot authorise yourself."
      confirmLabel="Sign & authorise"
      confirmDisabled={!userId || !methodId || !monthsOk}
      loading={grantMut.isPending}
      onCancel={onClose}
      onConfirm={submit}
    >
      <F label="Analyst *">
        <Select
          value={userId} onChange={setUserId} loading={usersLoading} showSearch optionFilterProp="label" className="w-full"
          placeholder="Choose an analyst"
          options={users.map((u) => ({ value: u.id, label: u.designation ? `${u.name} — ${u.designation}` : u.name }))}
        />
      </F>
      <F label="Test method *" hint="Only active methods are listed.">
        <Select
          value={methodId} onChange={setMethodId} loading={methodsLoading} showSearch optionFilterProp="label" className="w-full"
          placeholder="Choose a method"
          options={methods.map((m) => ({ value: m.id, label: `${m.code} — ${m.name}` }))}
        />
      </F>
      <F label="Valid for (months) *" hint="1 to 60 months from today. An existing authorisation for the same analyst and method is replaced.">
        <InputNumber value={months} onChange={setMonths} min={1} max={60} precision={0} style={{ width: 160 }} />
      </F>
    </SignDialog>
  );
}
