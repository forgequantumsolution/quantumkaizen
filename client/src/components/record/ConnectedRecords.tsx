// "Connected records": everything a record is joined to across the modules, with
// the two things people do from here: link a record that exists, or raise a new
// CAPA, change control or deviation. The same panel on every record page.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, Link2, Plus, Search, Unlink } from 'lucide-react';
import { Button, Input, Modal, Select, Textarea } from '@/components/ui';
import { cn } from '@/lib/utils';
import {
  useConnections, useLinkRecord, useRaiseFrom, useRecordSearch, useRecordTypes, useUnlinkRecord,
  type ConnectedRecord, type RaiseOption, type RecordHit,
} from '@/lib/api/records';
import { apiError, apiStatus } from './recordApi';
import { ReasonModal, StatusTag, words, type Tone } from './RecordParts';

const RELATIONS = [
  { value: 'RELATED', label: 'Related record' },
  { value: 'EVIDENCE', label: 'Evidence for this record' },
  { value: 'GOVERNED_BY', label: 'Procedure followed' },
];
const tone = (state: string): Tone =>
  /reject|fail|cancel|withdraw|revoke/i.test(state) ? 'bad' : /close|complete|release|effective|issued|approved|verified/i.test(state) ? 'good' : 'info';
const fail = (e: unknown, what: string) => toast.error(apiError(e, what));

export interface ConnectedRecordsProps { type: string; id: string; className?: string }

export default function ConnectedRecords({ type, id, className }: ConnectedRecordsProps) {
  const q = useConnections(type, id);
  const [linking, setLinking] = useState(false);
  const [raising, setRaising] = useState(false);
  const [removing, setRemoving] = useState<ConnectedRecord | null>(null);
  const unlink = useUnlinkRecord();
  // The module is off, or this person may not open the record: the page itself says so.
  if (apiStatus(q.error) === 403 || apiStatus(q.error) === 404) return null;

  const c = q.data;
  const groups = [...new Set(c?.data.map((x) => x.group) ?? [])];

  return (
    <section className={cn('@container rounded-xl border border-gray-200 bg-white', className)} aria-label="Connected records">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Link2 size={15} className="text-gray-400" aria-hidden />Connected records
          {!!c?.data.length && <span className="rounded-full bg-gray-100 px-2 text-[11px] font-medium leading-5 text-gray-600">{c.data.length}</span>}
        </h3>
        {c?.can_link && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={<Link2 size={13} />} onClick={() => setLinking(true)}>Link</Button>
            {c.raise.length > 0 && <Button size="sm" icon={<Plus size={13} />} onClick={() => setRaising(true)}>Raise</Button>}
          </div>
        )}
      </header>

      {q.isLoading ? <p role="status" className="px-4 py-6 text-center text-xs text-gray-500">Loading…</p>
        : q.isError ? (
          <div className="px-4 py-5 text-center text-xs text-gray-600">
            The connected records could not be loaded. <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => q.refetch()}>Try again</button>
          </div>
        ) : c!.data.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-gray-500">
            {c!.can_link ? 'Nothing connected yet. Link a CAPA, change control, document or any other record.' : 'Nothing connected yet.'}
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {groups.map((g) => (
              <div key={g} className="px-4 py-3">
                <h4 className="mb-1.5 text-[11px] font-semibold text-gray-500">{g}</h4>
                <ul className="space-y-0.5">
                  {c!.data.filter((x) => x.group === g).map((x) => <Row key={`${x.type}:${x.id}`} item={x} onRemove={c!.can_link && x.link_id ? () => setRemoving(x) : undefined} />)}
                </ul>
              </div>
            ))}
          </div>
        )}
      {c && !c.ready && <p className="border-t border-gray-100 px-4 py-2 text-[11px] text-gray-500">Linking by hand starts once your administrator applies the pending database update.</p>}

      {linking && <LinkModal type={type} id={id} onClose={() => setLinking(false)} />}
      {raising && c && <RaiseModal type={type} id={id} number={c.record.number} title={c.record.title} choices={c.raise} onClose={() => setRaising(false)} />}
      <ReasonModal
        open={!!removing} title={`Unlink ${removing?.number ?? ''}`} okText="Unlink" busy={unlink.isPending}
        intro="Only the link is removed; both records stay. The reason is kept in the history of both."
        onCancel={() => setRemoving(null)}
        onOk={(reason) => removing && unlink.mutate({ id: removing.link_id!, reason }, { onSuccess: () => { toast.success('Unlinked'); setRemoving(null); }, onError: (e) => fail(e, 'The link could not be removed.') })}
      />
    </section>
  );
}

function Row({ item, onRemove }: { item: ConnectedRecord; onRemove?: () => void }) {
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[13px] font-semibold text-blue-700 group-hover:underline">{item.number}</span>
        <span className="text-[12px] text-gray-500">{item.type_label}</span>
        {item.state && <StatusTag tone={tone(item.state)}>{words(item.state)}</StatusTag>}
      </span>
      {item.title && <span className="block truncate text-[13px] text-gray-700" title={item.title}>{item.title}</span>}
      <span className="block text-[11px] text-gray-500">{item.relation}{item.note ? ` · ${item.note}` : ''}</span>
    </>
  );
  return (
    <li className="-mx-2 flex items-start gap-1 rounded-md px-2 py-1.5 hover:bg-gray-50">
      {item.route ? <Link to={item.route} className="group min-w-0 flex-1">{body}</Link> : <div className="min-w-0 flex-1">{body}</div>}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Unlink ${item.number}`} title="Unlink" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600">
          <Unlink size={14} />
        </button>
      )}
    </li>
  );
}

function LinkModal({ type, id, onClose }: { type: string; id: string; onClose: () => void }) {
  const types = useRecordTypes(true);
  const [target, setTarget] = useState('');
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<RecordHit | null>(null);
  const [relation, setRelation] = useState('RELATED');
  const [note, setNote] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(term.trim()), 250); return () => clearTimeout(t); }, [term]);
  const hits = useRecordSearch(target, q);
  const link = useLinkRecord(type, id);
  const rows = (hits.data?.data ?? []).filter((h) => !(target === type && h.id === id));

  const chooseType = (t: string) => {
    setTarget(t); setPicked(null); setTerm(''); setQ('');
    setRelation(t === 'Document' ? 'GOVERNED_BY' : 'RELATED');
  };
  const save = () => picked && link.mutate({ target_type: target, target_id: picked.id, relation, note: note.trim() || undefined }, {
    onSuccess: () => { toast.success(`${picked.number} linked`); onClose(); }, onError: (e) => fail(e, 'The record could not be linked.'),
  });

  return (
    <Modal isOpen onClose={onClose} title="Link a record" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!picked} isLoading={link.isPending}>Link record</Button></>}>
      <div className="space-y-4">
        <Select label="Kind of record" placeholder={types.isLoading ? 'Loading…' : 'Choose what to link'} value={target} onChange={(e) => chooseType(e.target.value)} options={(types.data?.data ?? []).map((t) => ({ value: t.type, label: t.label }))} />
        {target && (
          <div>
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-gray-400" aria-hidden />
              <input value={term} onChange={(e) => { setTerm(e.target.value); setPicked(null); }} aria-label="Search by number or title" placeholder="Search by number or title" className="input-base !pl-9" autoFocus />
            </div>
            <ul className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-gray-200 p-1" aria-label="Matching records">
              {hits.isLoading ? <li className="px-3 py-4 text-center text-xs text-gray-500">Searching…</li>
                : hits.isError ? <li className="px-3 py-4 text-center text-xs text-red-700">The search did not work. Try again.</li>
                  : rows.length === 0 ? <li className="px-3 py-4 text-center text-xs text-gray-500">No matching record you can open.</li>
                    : rows.map((h) => (
                      <li key={h.id}>
                        <button type="button" aria-pressed={picked?.id === h.id} onClick={() => setPicked(h)} className={cn('flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[13px] hover:bg-gray-100', picked?.id === h.id && 'bg-gold/10 hover:bg-gold/20')}>
                          <span className="min-w-0 flex-1"><span className="font-semibold text-gray-900">{h.number}</span>{h.title && <span className="block truncate text-gray-600">{h.title}</span>}</span>
                          {picked?.id === h.id && <Check size={14} className="shrink-0 text-gold" aria-hidden />}
                        </button>
                      </li>
                    ))}
            </ul>
          </div>
        )}
        {picked && (
          <>
            <Select label="How it is connected" value={relation} onChange={(e) => setRelation(e.target.value)} options={RELATIONS} />
            <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </>
        )}
      </div>
    </Modal>
  );
}

function RaiseModal({ type, id, number, title: recordTitle, choices, onClose }: { type: string; id: string; number: string; title: string; choices: RaiseOption[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [workflow, setWorkflow] = useState(choices[0]?.workflow_id ?? '');
  const [title, setTitle] = useState(recordTitle && recordTitle !== number ? `${recordTitle} (${number})`.slice(0, 200) : number);
  const [description, setDescription] = useState('');
  const [due, setDue] = useState('');
  const raise = useRaiseFrom(type, id);
  const twice = new Set(choices.map((c) => c.type_name).filter((n, i, all) => all.indexOf(n) !== i));

  const save = () => raise.mutate(
    { workflow_id: workflow, title: title.trim(), description: description.trim() || undefined, due_date: due ? new Date(due).toISOString() : undefined },
    { onSuccess: (r) => { toast.success(`${r.number} raised and connected`); onClose(); navigate(r.route); }, onError: (e) => fail(e, 'The record could not be raised.') },
  );
  return (
    <Modal isOpen onClose={onClose} title={`Raise from ${number}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!workflow || title.trim().length < 3} isLoading={raise.isPending}>Raise and open</Button></>}>
      <div className="space-y-4">
        <Select label="What to raise" value={workflow} onChange={(e) => setWorkflow(e.target.value)} options={choices.map((c) => ({ value: c.workflow_id, label: twice.has(c.type_name) ? `${c.type_name}: ${c.workflow_name}` : c.type_name }))} />
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        <Textarea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} placeholder={`Left empty, it says it was raised from ${number}.`} />
        <Input label="Due date (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        <p className="text-xs text-gray-500">The new record and {number} will show each other under Connected records.</p>
      </div>
    </Modal>
  );
}
