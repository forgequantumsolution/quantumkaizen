/**
 * Connected records: what a record is joined to across every module, linking
 * two records by hand, and raising a CAPA, change control or deviation from any
 * record. A person only ever sees the records they may open.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { BadRequest, Forbidden, NotFound } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { isMissingTable } from '../../lib/feature-setup';
import { describeTickets } from '../../lib/record-lookups';
import { canReadRecord, canWriteRecord, recordType, recordTypes, viewerOf, type RecordType, type Viewer } from '../../lib/record-registry';
import { typeIdFromKey } from '../../lib/rbac-workflow-types';
import { writeTrail } from '../audit/compliance.service';
import { raiseTicket } from '../workflow/engine/orchestrator';
import { derivedLinks } from './record-link.edges';

export const MIGRATION = '20261229180000_record_links';

/** relation → how it reads from the source's side, and from the target's. */
export const RELATIONS: Record<string, [string, string]> = {
  RELATED: ['Related', 'Related'],
  RAISED_FROM: ['Raised from this', 'Record it came from'],
  EVIDENCE: ['Evidence for this', 'Used as evidence for'],
  GOVERNED_BY: ['Procedure followed', 'Used by'],
};

export const RecordParams = z.object({ type: z.string().min(1).max(60), id: z.string().min(1).max(64) });
export const SearchQuery = z.object({ type: z.string().min(1).max(60), q: z.string().trim().max(100).default('') });
export const LinkBody = z.object({
  target_type: z.string().min(1).max(60),
  target_id: z.string().min(1).max(64),
  relation: z.enum(['RELATED', 'EVIDENCE', 'GOVERNED_BY']).default('RELATED'),
  note: z.string().trim().max(500).nullish(),
});
export const RemoveBody = z.object({ reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.').max(500) });
export const RaiseBody = z.object({
  workflow_id: z.string().min(1),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).nullish(),
  due_date: z.string().datetime().nullish(),
});

const typeOf = (name: string, mustLink = true): RecordType => {
  const t = recordType(name);
  if (!t || (mustLink && !t.linkable)) throw BadRequest(`"${name}" is not a record type that can be connected.`);
  return t;
};

/** The record, when the person may open it. Otherwise "not found", so its existence is not given away. */
const open = async (name: string, id: string, v: Viewer) => {
  const t = typeOf(name);
  const ref = await t.find(id);
  if (!ref || !(await canReadRecord(t, id, v))) throw NotFound(`${t.label} not found`);
  return { t, ref };
};
const openToChange = async (name: string, id: string, v: Viewer) => {
  const r = await open(name, id, v);
  if (!(await canWriteRecord(r.t, id, v))) throw Forbidden(`You do not have permission to change this ${r.t.label.toLowerCase()}`);
  return r;
};

const statuses = async (type: string, ids: string[]): Promise<Map<string, { state: string | null; label: string | null }>> => {
  if (type === 'Ticket') return new Map([...(await describeTickets(ids))].map(([id, t]) => [id, { state: t.state, label: t.type }]));
  const t = recordType(type);
  if (!t?.status) return new Map();
  const rows = await t.delegate.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
  return new Map(rows.map((r) => [String(r.id), { state: r.status ? String(r.status) : null, label: null }]));
};

interface Joined { type: string; id: string; relation: string; link_id: string | null; note: string | null }

const manualLinks = async (type: string, id: string): Promise<{ ready: boolean; links: Joined[] }> => {
  try {
    const rows = await prisma.recordLink.findMany({
      where: { OR: [{ sourceType: type, sourceId: id }, { targetType: type, targetId: id }] },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
    return {
      ready: true,
      links: rows.map((r) => {
        const out = r.sourceType === type && r.sourceId === id;
        const words = RELATIONS[r.relation] ?? RELATIONS.RELATED!;
        return { type: out ? r.targetType : r.sourceType, id: out ? r.targetId : r.sourceId, relation: words[out ? 0 : 1], link_id: r.id, note: r.note };
      }),
    };
  } catch (e) {
    // The table comes with a migration. Until it is applied the page still shows the links the data itself holds.
    if (isMissingTable(e)) return { ready: false, links: [] };
    throw e;
  }
};

/** Record types with an active workflow this person may raise. */
const raisable = async (v: Viewer, from: string) => {
  const typeIds = [...v.keys].filter((k) => k.endsWith('.create')).map(typeIdFromKey).filter((x): x is string => !!x);
  if (!typeIds.length) return [];
  const rows = await prisma.workflow.findMany({
    where: { typeId: { in: typeIds }, isLatestVersion: true, isDeleted: false, workflowStatus: 'ACTIVE', type: { isDeleted: false } },
    select: { id: true, name: true, siteId: true, type: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  const rank = (n: string) => { const i = ['capa', 'change control', 'deviation', 'deviations'].indexOf(n.toLowerCase()); return i < 0 ? 9 : i; };
  return rows
    // Audits are planned, not raised. An OOS has its own Raise CAPA, which also fills the CAPA form.
    .filter((w) => w.type && !/^audit$/i.test(w.type.name) && !(from === 'OosInvestigation' && /^capa$/i.test(w.type.name)))
    .filter((w) => !w.siteId || v.sites.all || v.sites.siteIds.includes(w.siteId))
    .map((w) => ({ workflow_id: w.id, workflow_name: w.name, type_name: w.type!.name }))
    .sort((a, b) => rank(a.type_name) - rank(b.type_name) || a.type_name.localeCompare(b.type_name));
};

export const connections = async (type: string, id: string, userId: string) => {
  const v = await viewerOf(userId);
  const { t, ref } = await open(type, id, v);
  const [derived, manual, canLink] = await Promise.all([derivedLinks(type, id), manualLinks(type, id), canWriteRecord(t, id, v)]);

  // One row per record. A link the data itself holds wins over the same link made by hand.
  const seen = new Map<string, Joined>();
  for (const l of [...derived.map((x) => ({ ...x, link_id: null, note: null })), ...manual.links]) {
    const key = `${l.type}:${l.id}`;
    if (key !== `${type}:${id}` && !seen.has(key) && recordType(l.type)) seen.set(key, l);
  }

  const byType = new Map<string, Joined[]>();
  for (const l of seen.values()) byType.set(l.type, [...(byType.get(l.type) ?? []), l]);

  const groups = await Promise.all([...byType].map(async ([name, links]) => {
    const rt = recordType(name)!;
    const state = await statuses(name, links.map((l) => l.id));
    return Promise.all(links.map(async (l) => {
      const r = await rt.find(l.id);
      if (!r || !(await canReadRecord(rt, l.id, v))) return null;
      const s = state.get(l.id);
      return {
        type: name, type_label: s?.label ?? rt.label, group: rt.group, id: l.id, number: r.number, title: r.title === r.number ? null : r.title,
        route: rt.route ? rt.route(l.id) : null, state: s?.state ?? null, relation: l.relation, note: l.note, link_id: l.link_id,
      };
    }));
  }));

  return {
    record: { type, id, number: ref.number, title: ref.title },
    can_link: canLink && manual.ready,
    ready: manual.ready,
    raise: canLink && manual.ready ? await raisable(v, type) : [],
    data: groups.flat().filter((x): x is NonNullable<typeof x> => x !== null),
  };
};

/** The kinds of record this person can look up when linking. */
export const listTypes = async (userId: string) => {
  const { keys } = await viewerOf(userId);
  const anyTicket = [...keys].some((k) => k.startsWith('wf_type.') && k.endsWith('.read'));
  return {
    data: recordTypes()
      .filter((t) => t.linkable && t.type !== 'Finding' && (t.type === 'Ticket' ? anyTicket : keys.has(t.permission)))
      .map((t) => ({ type: t.type, label: t.type === 'Ticket' ? 'CAPA, change control, deviation (tickets)' : t.type === 'Document' ? 'Controlled document (DMS)' : t.type === 'Capa' ? 'CAPA (audit)' : t.label, group: t.group })),
  };
};

export const search = async (type: string, q: string, userId: string) => {
  const t = typeOf(type);
  const v = await viewerOf(userId);
  // More than are shown, because some may be records this person cannot open.
  const hits = await t.search(q, 60);
  const ok = await Promise.all(hits.map((h) => canReadRecord(t, h.id, v)));
  return { data: hits.filter((_, i) => ok[i]).slice(0, 20).map((h) => ({ id: h.id, number: h.number, title: h.title === h.number ? null : h.title })) };
};

const trailBoth = async (a: [string, string, string], b: [string, string, string], action: 'linked' | 'unlinked', reason: string | undefined, userId: string) => {
  const line = (x: [string, string, string]) => `${typeOf(x[0]).label} ${x[2]}`;
  for (const [self, other] of [[a, b], [b, a]] as const) {
    await writeTrail({
      entityType: self[0], entityId: self[1], action: 'UPDATE', field: 'connected records',
      ...(action === 'linked' ? { newValue: line(other) } : { oldValue: line(other) }), reason,
    }, userId);
  }
};

export const link = async (type: string, id: string, body: z.infer<typeof LinkBody>, userId: string) => {
  const v = await viewerOf(userId);
  const a = await openToChange(type, id, v);
  if (type === body.target_type && id === body.target_id) throw BadRequest('A record cannot be linked to itself.');
  const b = await open(body.target_type, body.target_id, v);
  const exists = await prisma.recordLink.findFirst({
    where: { OR: [
      { sourceType: type, sourceId: id, targetType: body.target_type, targetId: body.target_id },
      { sourceType: body.target_type, sourceId: body.target_id, targetType: type, targetId: id },
    ] }, select: { id: true },
  });
  if (exists || (await derivedLinks(type, id)).some((l) => l.type === body.target_type && l.id === body.target_id)) {
    throw refuse('ALREADY_LINKED', `${b.ref.number} is already connected to this record.`, 409);
  }
  const row = await prisma.recordLink.create({
    data: { sourceType: type, sourceId: id, targetType: body.target_type, targetId: body.target_id, relation: body.relation, note: body.note || null, createdById: userId },
    select: { id: true },
  });
  await trailBoth([type, id, a.ref.number], [body.target_type, body.target_id, b.ref.number], 'linked', body.note || undefined, userId);
  return row;
};

export const unlink = async (linkId: string, reason: string, userId: string) => {
  const row = await prisma.recordLink.findUnique({ where: { id: linkId } });
  if (!row) throw NotFound('Link not found');
  const v = await viewerOf(userId);
  const ends = [[row.sourceType, row.sourceId], [row.targetType, row.targetId]] as const;
  // Either record's editor may remove the link.
  const may = await Promise.all(ends.map(([t, id]) => canWriteRecord(typeOf(t), id, v)));
  if (!may.some(Boolean)) throw NotFound('Link not found');
  const [a, b] = await Promise.all(ends.map(async ([t, id]) => [t, id, (await typeOf(t).find(id))?.number ?? id] as [string, string, string]));
  await prisma.recordLink.delete({ where: { id: linkId } });
  await trailBoth(a!, b!, 'unlinked', reason, userId);
};

/** Raise a ticket (CAPA, change control, deviation…) from a record and connect the two. */
export const raise = async (type: string, id: string, body: z.infer<typeof RaiseBody>, userId: string) => {
  const v = await viewerOf(userId);
  const { t, ref } = await openToChange(type, id, v);
  const wf = (await raisable(v, type)).find((w) => w.workflow_id === body.workflow_id);
  if (!wf) throw Forbidden('You cannot raise this kind of record from here');
  // Checked before the ticket exists, so a missing table cannot leave one behind without its link.
  await prisma.recordLink.count({ where: { id: '' } });
  const [src] = t.site ? await t.delegate.findMany({ where: { id }, select: { siteId: true }, take: 1 }) : [];
  const ticket = await raiseTicket({
    workflowId: wf.workflow_id,
    title: body.title,
    description: body.description || `Raised from ${t.label} ${ref.number}${ref.title && ref.title !== ref.number ? `: ${ref.title}` : ''}.`,
    dueDate: body.due_date ?? null,
    siteId: src?.siteId ? String(src.siteId) : null,
    customFields: { source_type: type, source_id: id, source_number: ref.number },
  }, { id: userId });
  await prisma.recordLink.create({ data: { sourceType: type, sourceId: id, targetType: 'Ticket', targetId: ticket.ticketId, relation: 'RAISED_FROM', createdById: userId } });
  await trailBoth([type, id, ref.number], ['Ticket', ticket.ticketId, ticket.uniqueId], 'linked', `${wf.type_name} raised from this record`, userId);
  return { ticket_id: ticket.ticketId, number: ticket.uniqueId, route: `/tickets/${ticket.ticketId}`, type_name: wf.type_name };
};

