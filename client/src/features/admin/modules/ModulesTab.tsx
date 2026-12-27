// Modules and licence: what this installation is licensed for, the on/off
// switch for each licensed module, and installing a licence.
// Every change is signed with a password and a reason, because it changes what
// a validated system does.
import { useState } from 'react';
import { Spin, Switch, Modal, Input, Tag, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { KeyRound, Upload, Copy, Users, MapPin, History, ShieldCheck, CornerDownRight, Info } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import {
  useModulesAdmin, useToggleModule, usePreviewLicense, useInstallLicense, useLicenseHistory, apiMessage,
  type ModuleStatus, type LicensePreview, type Signature, type ModuleState,
} from '@/lib/api/modules';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

const STATE: Record<ModuleState, { label: string; color: string }> = {
  on: { label: 'On', color: 'green' },
  read_only: { label: 'Read-only', color: 'gold' },
  off: { label: 'Off', color: 'default' },
};
const REASON: Record<string, string> = {
  not_licensed: 'Not in your licence',
  expired: 'Licence expired',
  disabled: 'Switched off',
  parent_off: 'Its module is off',
  parent_read_only: 'Its module is read-only',
};

function expiry(m: ModuleStatus): { text: string; tone: string } {
  if (!m.licensed) return { text: '—', tone: 'text-gray-400' };
  if (m.days_left === null || !m.expires_at) return { text: 'Does not expire', tone: 'text-gray-600' };
  if (m.days_left < 0) return { text: `Expired ${day(m.expires_at)}${m.in_grace ? ' · in grace period' : ''}`, tone: 'text-red-700 font-medium' };
  return { text: `${day(m.expires_at)} · ${m.days_left} d left`, tone: m.days_left <= 30 ? 'text-amber-700 font-medium' : 'text-gray-600' };
}

/** Password and reason, asked for before any change is made. */
function SignModal({ title, intro, okText, danger, busy, onSign, onClose }: {
  title: string; intro: React.ReactNode; okText: string; danger?: boolean; busy: boolean; onSign: (s: Signature) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [credential, setCredential] = useState('');
  const ready = reason.trim().length >= 10 && credential.length > 0;
  return (
    <Modal open title={title} okText={okText} okButtonProps={{ danger, disabled: !ready, loading: busy }} onOk={() => onSign({ reason: reason.trim(), credential })} onCancel={onClose} destroyOnHidden>
      <div className="space-y-3 pt-1">
        <div className="text-sm text-gray-700">{intro}</div>
        <label className="block text-[13px] font-medium text-gray-800">Reason
          <Input.TextArea className="mt-1" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this change is being made (at least 10 characters)" maxLength={500} />
        </label>
        <label className="block text-[13px] font-medium text-gray-800">Your password, to sign
          <Input.Password className="mt-1" value={credential} onChange={(e) => setCredential(e.target.value)} autoComplete="current-password" />
        </label>
        <p className="text-[12px] text-gray-500">This is recorded in the audit trail with your name, the time and the reason.</p>
      </div>
    </Modal>
  );
}

function Meter({ icon: Icon, label, used, limit }: { icon: typeof Users; label: string; used: number; limit: number | null }) {
  const over = limit !== null && used >= limit;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
      <div className="flex items-center gap-2 text-[12px] text-gray-600"><Icon size={14} />{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{used}<span className="text-sm font-normal text-gray-500"> of {limit ?? 'unlimited'}</span></div>
      {limit !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} /></div>
      )}
      {over && <div className="mt-1 text-[11px] font-medium text-red-700">Limit reached: no more can be added</div>}
    </div>
  );
}

export default function ModulesTab() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canToggle = hasPermission('module.manage');
  const canLicense = hasPermission('license.manage');
  const { data: d, isLoading, isError, refetch } = useModulesAdmin();
  const toggle = useToggleModule();
  const preview = usePreviewLicense();
  const install = useInstallLicense();
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useLicenseHistory(canLicense && historyOpen);

  const [pending, setPending] = useState<{ module: ModuleStatus; enabled: boolean } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState<LicensePreview | null>(null);
  const [signing, setSigning] = useState(false);

  if (isLoading) return <div className="flex justify-center py-24"><Spin /></div>;
  if (isError || !d) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-700">
        Modules and licence could not be loaded. <button type="button" onClick={() => refetch()} className="font-medium text-blue-700 hover:underline">Try again</button>
      </div>
    );
  }

  const closeUpload = () => { setUploadOpen(false); setText(''); setChecked(null); setSigning(false); preview.reset(); };
  const readFile = (file?: File) => { if (file) file.text().then((t) => { setText(t.trim()); setChecked(null); }); };
  const check = () => preview.mutate(text.trim(), { onSuccess: setChecked, onError: () => setChecked(null) });

  return (
    <div className="space-y-4">
      {/* ── Licence ── */}
      <section className="rounded-lg border border-gray-200 bg-white">
        <header className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3">
          <KeyRound size={16} className="text-gray-500" />
          <h2 className="text-sm font-semibold text-gray-900">Licence</h2>
          {d.mode === 'licensed' && <Tag color="green" className="!m-0">Licensed</Tag>}
          {d.mode === 'evaluation' && <Tag color="blue" className="!m-0">Evaluation</Tag>}
          {d.mode === 'unlicensed' && <Tag color="red" className="!m-0">No licence</Tag>}
          <div className="ml-auto flex items-center gap-2">
            {canLicense && <button type="button" onClick={() => setHistoryOpen(true)} className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-[13px] text-gray-700 hover:bg-gray-50"><History size={14} />History</button>}
            {canLicense && <button type="button" onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 rounded-md bg-gray-900 px-2.5 py-1.5 text-[13px] font-medium text-white hover:bg-gray-800"><Upload size={14} />Install a licence</button>}
          </div>
        </header>
        <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-3">
          <div className="text-[13px] text-gray-700">
            {d.license ? (
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Licensed to</dt><dd className="font-medium text-gray-900">{d.license.customer}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Issued</dt><dd>{day(d.license.issued_at)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Installed</dt><dd>{d.license.installed_at ? `${day(d.license.installed_at)}${d.license.installed_by ? ` by ${d.license.installed_by}` : ''}` : '—'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-gray-500">Grace period after expiry</dt><dd>{d.license.grace_days} days</dd></div>
              </dl>
            ) : d.mode === 'evaluation' ? (
              <p>No licence is installed. This installation runs in <b>evaluation mode</b>: every module is available. A production installation needs a licence.</p>
            ) : (
              <p className="text-red-700"><b>No valid licence is installed</b>, so no module is available. Install a licence to continue.</p>
            )}
            <div className="mt-3 rounded-md bg-gray-50 px-3 py-2">
              <div className="text-[11px] uppercase tracking-wide text-gray-500">Deployment id</div>
              <div className="mt-0.5 flex items-center gap-2">
                <code className="truncate text-[12px] text-gray-900">{d.deployment_id ?? '—'}</code>
                {d.deployment_id && <button type="button" aria-label="Copy deployment id" title="Copy" className="text-gray-500 hover:text-gray-900" onClick={() => navigator.clipboard.writeText(d.deployment_id!).then(() => toast.success('Deployment id copied'))}><Copy size={13} /></button>}
              </div>
              <div className="mt-1 text-[11px] text-gray-500">Send this to the vendor when you ask for a licence. A licence works only on the installation it was issued for.</div>
            </div>
          </div>
          <Meter icon={Users} label="Active users" used={d.usage.named_users.used} limit={d.usage.named_users.limit} />
          <Meter icon={MapPin} label="Sites" used={d.usage.sites.used} limit={d.usage.sites.limit} />
        </div>
      </section>

      {/* ── Modules ── */}
      <section className="rounded-lg border border-gray-200 bg-white">
        <header className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
          <ShieldCheck size={16} className="text-gray-500" />
          <h2 className="text-sm font-semibold text-gray-900">Modules</h2>
          <span className="text-[12px] text-gray-500">Switching a module off hides it and blocks its use. No data is deleted, and switching it on brings everything back.</span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-2 text-left font-semibold">Module</th>
                <th className="px-3 py-2 text-left font-semibold">Status</th>
                <th className="px-3 py-2 text-left font-semibold">Licence</th>
                <th className="px-4 py-2 text-right font-semibold">Switch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {d.modules.map((m) => {
                const e = expiry(m);
                const blocked = !m.licensed ? 'Not included in your licence' : !canToggle ? 'You do not have permission to switch modules' : null;
                return (
                  <tr key={m.key} className={m.state === 'off' ? 'bg-gray-50/60' : ''}>
                    <td className="px-4 py-2.5">
                      <div className={`flex items-start gap-2 ${m.parent ? 'pl-5' : ''}`}>
                        {m.parent && <CornerDownRight size={13} className="mt-0.5 shrink-0 text-gray-400" />}
                        <div className="min-w-0">
                          <div className={`font-medium ${m.state === 'off' ? 'text-gray-500' : 'text-gray-900'}`}>{m.name}</div>
                          <div className="text-[12px] text-gray-500">{m.description}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Tag color={STATE[m.state].color} className="!m-0">{STATE[m.state].label}</Tag>
                      {m.reason && <span className="ml-2 text-[12px] text-gray-500">{REASON[m.reason]}</span>}
                    </td>
                    <td className={`px-3 py-2.5 whitespace-nowrap text-[12px] ${e.tone}`}>{m.licensed ? e.text : <span className="text-gray-400">Not licensed</span>}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Tooltip title={blocked ?? undefined}>
                        <Switch size="small" checked={m.licensed && m.enabled} disabled={!!blocked} aria-label={`${m.name}: switch ${m.enabled ? 'off' : 'on'}`} onChange={(v) => setPending({ module: m, enabled: v })} />
                      </Tooltip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="flex items-start gap-2 border-t border-gray-100 px-4 py-2.5 text-[12px] text-gray-500">
          <Info size={13} className="mt-0.5 shrink-0" />
          Sign-in, users, roles, sites, the audit trail, electronic signatures and the workflow engine are part of the platform and are always on. When a licence expires its module becomes read-only after the grace period, so records stay available.
        </p>
      </section>

      {pending && (
        <SignModal
          title={`Switch ${pending.enabled ? 'on' : 'off'}: ${pending.module.name}`}
          okText={pending.enabled ? 'Sign and switch on' : 'Sign and switch off'}
          danger={!pending.enabled}
          busy={toggle.isPending}
          intro={pending.enabled
            ? <>{pending.module.name} will be available again to everyone who has permission to use it.</>
            : <>{pending.module.name}{d.modules.some((x) => x.parent === pending.module.key) ? ' and its sub-modules' : ''} will disappear from every user’s menus and its functions will be blocked. No data is deleted.</>}
          onClose={() => setPending(null)}
          onSign={(s) => toggle.mutate({ key: pending.module.key, enabled: pending.enabled, ...s }, {
            onSuccess: () => { toast.success(`${pending.module.name} switched ${pending.enabled ? 'on' : 'off'}`); setPending(null); },
            onError: (e) => toast.error(apiMessage(e, 'The module could not be switched.')),
          })}
        />
      )}

      {/* ── Install a licence: paste or choose, check, then sign ── */}
      <Modal open={uploadOpen && !signing} title="Install a licence" width={680} onCancel={closeUpload} destroyOnHidden
        footer={[
          <button key="c" type="button" onClick={closeUpload} className="rounded-md border border-gray-200 px-3 py-1.5 text-[13px] text-gray-700 hover:bg-gray-50">Cancel</button>,
          checked
            ? <button key="i" type="button" onClick={() => setSigning(true)} className="ml-2 rounded-md bg-gray-900 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-gray-800">Continue to sign</button>
            : <button key="p" type="button" disabled={text.trim().length < 20 || preview.isPending} onClick={check} className="ml-2 rounded-md bg-gray-900 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-gray-800 disabled:opacity-50">{preview.isPending ? 'Checking…' : 'Check licence'}</button>,
        ]}>
        <div className="space-y-3">
          <p className="text-sm text-gray-700">Paste the licence text from the vendor, or choose the licence file. Nothing changes until you sign on the next step.</p>
          <Input.TextArea rows={4} value={text} onChange={(e) => { setText(e.target.value); setChecked(null); preview.reset(); }} placeholder="QKL1.…" className="font-mono !text-[12px]" aria-label="Licence text" />
          <input type="file" accept=".txt,.lic,text/plain" aria-label="Licence file" onChange={(e) => readFile(e.target.files?.[0])} className="block text-[12px] text-gray-600" />
          {preview.isError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{apiMessage(preview.error, 'The licence could not be checked.')}</p>}
          {checked && (
            <div className="rounded-md border border-gray-200">
              <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-gray-100 bg-gray-50 px-3 py-2 text-[12px] text-gray-700">
                <span>Licensed to <b>{checked.customer}</b></span>
                <span>Issued {day(checked.issued_at)}</span>
                <span>Users: {checked.limits.named_users ?? 'unlimited'} (in use {checked.usage.named_users.used})</span>
                <span>Sites: {checked.limits.sites ?? 'unlimited'} (in use {checked.usage.sites.used})</span>
              </div>
              {checked.losing_access.length > 0 && (
                <p role="alert" className="border-b border-red-100 bg-red-50 px-3 py-2 text-[13px] text-red-800"><b>This licence does not include {checked.losing_access.join(', ')}</b>, which {checked.losing_access.length === 1 ? 'is' : 'are'} in use today. Installing it will switch {checked.losing_access.length === 1 ? 'it' : 'them'} off. No data is deleted.</p>
              )}
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-wide text-gray-500"><tr><th className="px-3 py-1.5 text-left font-semibold">Module</th><th className="px-3 py-1.5 text-left font-semibold">Now</th><th className="px-3 py-1.5 text-left font-semibold">After</th><th className="px-3 py-1.5 text-left font-semibold">Expires</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {checked.changes.map((c) => (
                      <tr key={c.module} className={c.before !== c.after ? 'bg-amber-50/60' : ''}>
                        <td className={`px-3 py-1.5 ${c.parent ? 'pl-7' : ''}`}>{c.name}</td>
                        <td className="px-3 py-1.5">{STATE[c.before].label}</td>
                        <td className="px-3 py-1.5 font-medium">{STATE[c.after].label}</td>
                        <td className="px-3 py-1.5 text-gray-600">{!c.licensed ? 'Not licensed' : c.expires_at ? day(c.expires_at) : 'Does not expire'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>
      {signing && checked && (
        <SignModal
          title="Install this licence" okText="Sign and install" busy={install.isPending}
          intro={<>The licence for <b>{checked.customer}</b> will replace the current one. Module availability changes at once for every user.</>}
          onClose={() => setSigning(false)}
          onSign={(s) => install.mutate({ license: text.trim(), ...s }, {
            onSuccess: () => { toast.success('Licence installed'); closeUpload(); },
            onError: (e) => toast.error(apiMessage(e, 'The licence could not be installed.')),
          })}
        />
      )}

      <Modal open={historyOpen} title="Licence history" width={720} footer={null} onCancel={() => setHistoryOpen(false)} destroyOnHidden>
        {history.isLoading ? <div className="flex justify-center py-10"><Spin /></div> : !history.data?.length ? <p className="py-6 text-center text-sm text-gray-500">No licence has been installed yet.</p> : (
          <table className="w-full text-[12.5px]">
            <thead className="text-[11px] uppercase tracking-wide text-gray-500"><tr><th className="px-2 py-1.5 text-left font-semibold">Installed</th><th className="px-2 py-1.5 text-left font-semibold">By</th><th className="px-2 py-1.5 text-left font-semibold">Licensed to</th><th className="px-2 py-1.5 text-left font-semibold">Modules</th><th className="px-2 py-1.5 text-left font-semibold">Reason</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {history.data.map((h) => (
                <tr key={h.id}>
                  <td className="px-2 py-1.5 whitespace-nowrap">{day(h.uploadedAt)} {h.isCurrent && <Tag color="green" className="!ml-1 !mr-0">Current</Tag>}</td>
                  <td className="px-2 py-1.5">{h.uploadedByName ?? '—'}</td>
                  <td className="px-2 py-1.5">{h.customer}</td>
                  <td className="px-2 py-1.5">{h.modules.length}</td>
                  <td className="px-2 py-1.5 text-gray-600">{h.reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>
    </div>
  );
}
