/**
 * LIMS 2.0 — L4 OOS/OOT investigation. Raised (often automatically) from an
 * out-of-spec result and progressed through Phase 1A (lab investigation) →
 * Phase 1B → Phase 2, then closed with a classification and optional CAPA link.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { writeTrail } from '../audit/compliance.service';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { createCapa } from '../audit/capa.service';
import { raiseTicket as engineRaiseTicket } from '../workflow/engine/orchestrator';
import type { OpenInvestigationInput, UpdateInvestigationInput, AdvancePhaseInput, CloseInvestigationInput, CreateCapaFromOosInput, ListInvestigationQuery } from './oos.schema';
import { maybeAutoTrigger } from '../risk/risk-trigger.service';
import { emitEvent } from '../integration/webhook.dispatch';

const PHASES = ['PHASE_1A', 'PHASE_1B', 'PHASE_2', 'CLOSED'];

const nextCode = () => nextNumber('OOS', { perYear: true, existing: async (p) => (await prisma.oosInvestigation.findMany({ where: { code: { startsWith: p } }, select: { code: true } })).map((c) => c.code) });

const serialize = (o: Prisma.OosInvestigationGetPayload<object>) => ({
  id: o.id, code: o.code, kind: o.kind, title: o.title, phase1_checklist: o.phase1Checklist ?? [], sample_id: o.sampleId, sample_test_id: o.sampleTestId, result_id: o.resultId,
  phase: o.phase, status: o.status, classification: o.classification, hypothesis: o.hypothesis,
  investigation_summary: o.investigationSummary, retest_required: o.retestRequired, resample_required: o.resampleRequired,
  conclusion: o.conclusion, capa_id: o.capaId, opened_at: o.openedAt, closed_at: o.closedAt, created_at: o.createdAt, updated_at: o.updatedAt,
});

/** Phase Ia laboratory checks, answered before the investigation may move on. */
const PHASE1_CHECKS: Array<[string, string]> = [
  ['calculation', 'Calculations and data transcription checked'],
  ['method', 'Correct method and version followed'],
  ['instrument', 'Instrument in calibration and performing (system suitability met)'],
  ['standards', 'Reference and working standards valid and correctly prepared'],
  ['reagents', 'Reagents, solutions and mobile phase within expiry and correctly prepared'],
  ['sample_prep', 'Sample preparation (weighing, dilution, glassware) checked'],
  ['analyst', 'Analyst trained and authorised for the method'],
  ['sample_integrity', 'Sample identity, storage and integrity confirmed'],
];
type Check = { key: string; label: string; ok: boolean | null; note?: string | null };

/** Called automatically from result entry, and manually via the controller. */
export const openInvestigation = async (input: OpenInvestigationInput, userId?: string) => {
  // De-dupe: don't open a second open investigation for the same result.
  if (input.result_id) {
    const existing = await prisma.oosInvestigation.findFirst({ where: { resultId: input.result_id, status: { not: 'CLOSED' } } });
    if (existing) return serialize(existing);
  }
  const code = await nextCode();
  const o = await prisma.oosInvestigation.create({
    data: {
      code, title: input.title, sampleId: input.sample_id ?? null, sampleTestId: input.sample_test_id ?? null,
      resultId: input.result_id ?? null, phase: 'PHASE_1A', status: 'OPEN', openedById: userId ?? null,
      kind: input.kind ?? 'OOS', phase1Checklist: PHASE1_CHECKS.map(([key, label]) => ({ key, label, ok: null, note: null })),
    },
  });
  await writeTrail({ entityType: 'OosInvestigation', entityId: o.id, action: 'CREATE', newValue: code }, userId);
  // Outbound webhooks: not awaited, never fails the result entry that raised this.
  void emitEvent('oos.raised', { investigation_id: o.id, code, kind: o.kind, title: o.title, sample_id: o.sampleId, sample_test_id: o.sampleTestId, result_id: o.resultId, opened_at: o.openedAt });
  return serialize(o);
};

export const listInvestigations = async (q: ListInvestigationQuery) => {
  const where: Prisma.OosInvestigationWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.phase) where.phase = q.phase;
  if (q.kind) where.kind = q.kind;
  if (q.sample_id) where.sampleId = q.sample_id;
  if (q.search) where.OR = [{ code: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }];
  const rows = await prisma.oosInvestigation.findMany({ where, orderBy: { createdAt: 'desc' }, take: q.page_size ?? 200 });
  return { data: rows.map(serialize) };
};

const get = async (id: string) => {
  const o = await prisma.oosInvestigation.findUnique({ where: { id } });
  if (!o) throw NotFound('Investigation not found');
  return o;
};

// Enrich with the linked QMS CAPA's number/status + the CAPA workflow ticket (soft
// cross-module reads) so the LIMS UI can show labels + links in one call.
const withCapa = async (o: Prisma.OosInvestigationGetPayload<object>) => {
  const base = serialize(o);
  const sample = o.sampleId ? await prisma.sample.findUnique({ where: { id: o.sampleId }, select: { sampleNumber: true } }) : null;
  const capa = o.capaId
    ? await prisma.capa.findUnique({ where: { id: o.capaId }, select: { id: true, capaNumber: true, status: true } })
    : null;
  return {
    ...base,
    sample_number: sample?.sampleNumber ?? null,
    capa: capa ? { id: capa.id, capa_number: capa.capaNumber, status: capa.status } : null,
    capa_ticket: o.capaTicketId ? { id: o.capaTicketId, unique_id: o.capaTicketUniqueId } : null,
  };
};

export const getInvestigation = async (id: string) => withCapa(await get(id));

// Resolve the active CAPA workflow (latest version of WorkflowType "CAPA").
const findActiveCapaWorkflow = async () =>
  prisma.workflow.findFirst({
    where: { type: { name: 'CAPA' }, isLatestVersion: true, isDeleted: false, workflowStatus: 'ACTIVE' },
    orderBy: { version: 'desc' },
    select: { id: true },
  });

// The CAPA workflow's initial-stage required form binding (+ its schema), so the
// LIMS can collect & pre-fill the initiation data when raising a CAPA from an OOS.
const getCapaInitiationBinding = async () => {
  const wf = await findActiveCapaWorkflow();
  if (!wf) return null;
  const stage = await prisma.workflowStage.findFirst({
    where: { workflowId: wf.id, isInitialStage: true, isDeleted: false },
    select: { id: true },
  });
  if (!stage) return null;
  const binding = await prisma.stageFormBinding.findFirst({
    where: { stageId: stage.id, isActive: true, isDeleted: false },
    orderBy: { position: 'asc' },
    select: {
      id: true, formId: true,
      form: {
        select: {
          id: true, title: true, versionId: true,
          sections: {
            orderBy: { position: 'asc' },
            select: { name: true, fields: { orderBy: { position: 'asc' }, select: { name: true, label: true, typeName: true, required: true, options: true } } },
          },
        },
      },
    },
  });
  if (!binding) return null;
  return { workflowId: wf.id, stageId: stage.id, binding };
};

// Public: the initiation form schema (for the Raise-CAPA modal). null if none.
export const getCapaInitForm = async () => {
  const init = await getCapaInitiationBinding();
  if (!init) return { form: null };
  const f = init.binding.form;
  return {
    form: {
      form_id: f.id,
      title: f.title,
      sections: f.sections.map((s) => ({
        name: s.name,
        fields: s.fields.map((fl) => ({
          name: fl.name, label: fl.label, type: fl.typeName ?? 'text', required: fl.required,
          options: Array.isArray(fl.options) ? fl.options : [],
        })),
      })),
    },
  };
};

/**
 * LIMS → QMS bridge. From an OOS investigation, raise BOTH:
 *  - a standalone CAPA record (audit module), and
 *  - a ticket on the CAPA workflow (so it appears in the team's CAPA workflow),
 * linking both back to the investigation. The workflow ticket is best-effort:
 * a missing / non-ACTIVE CAPA workflow must not block CAPA creation.
 */
export const createCapaForInvestigation = async (
  id: string,
  input: CreateCapaFromOosInput,
  userId?: string,
) => {
  const o = await get(id);
  if (o.capaId) throw Conflict('This investigation already has a linked CAPA');

  const capa = await createCapa(
    {
      title: input.title ?? o.title,
      type: input.type ?? 'CORRECTIVE',
      description: `Raised from OOS investigation ${o.code}${o.title ? ` — ${o.title}` : ''}.`,
      owner_id: input.owner_id ?? null,
      due_date: input.due_date ?? null,
      source: 'OOS',
      source_ref: o.code,
    },
    userId,
  );

  // Also raise a CAPA workflow ticket so it shows in the team's CAPA workflow, and
  // pre-fill its initiation-stage form from the data captured in the modal.
  let ticket: { ticketId: string; uniqueId: string } | null = null;
  try {
    const init = await getCapaInitiationBinding();
    const wf = init ? { id: init.workflowId } : await findActiveCapaWorkflow();
    if (!wf) throw new Error('no ACTIVE CAPA workflow found');
    if (!userId) throw new Error('no actor to raise the CAPA ticket');
    const t = await engineRaiseTicket(
      {
        workflowId: wf.id,
        title: input.title ?? `CAPA — ${o.title}`,
        description: input.description ?? `Raised from OOS investigation ${o.code}. Linked CAPA record ${capa.capa_number}.`,
        dueDate: input.due_date ?? null,
        customFields: {
          oos_investigation_id: o.id,
          oos_code: o.code,
          capa_record_id: capa.id,
          capa_record_number: capa.capa_number,
          sample_id: o.sampleId,
        },
      },
      { id: userId },
    );
    ticket = { ticketId: t.ticketId, uniqueId: t.uniqueId };

    // Fill the initiation stage's required form so the ticket isn't blocked there.
    if (init && input.init_responses && Object.keys(input.init_responses).length > 0) {
      await prisma.formSubmission.create({
        data: {
          formId: init.binding.formId,
          versionId: init.binding.form.versionId,
          status: 'SUBMITTED',
          responses: input.init_responses as Prisma.InputJsonValue,
          meta: { source: 'oos', oos_code: o.code } as Prisma.InputJsonValue,
          submittedById: userId,
          submittedAt: new Date(),
          ticketId: t.ticketId,
          stageId: init.stageId,
          flowId: t.flowId,
          bindingId: init.binding.id,
        },
      });
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[oos] CAPA record ${capa.capa_number} created but workflow ticket/initiation form was not fully set up:`,
      e instanceof Error ? e.message : e,
    );
  }

  const updated = await prisma.oosInvestigation.update({
    where: { id },
    data: {
      capaId: capa.id,
      capaTicketId: ticket?.ticketId ?? null,
      capaTicketUniqueId: ticket?.uniqueId ?? null,
      status: o.status === 'OPEN' ? 'IN_PROGRESS' : o.status,
    },
  });
  await writeTrail(
    { entityType: 'OosInvestigation', entityId: id, action: 'UPDATE', field: 'capaId', newValue: `${capa.capa_number}${ticket ? ` / ${ticket.uniqueId}` : ''}` },
    userId,
  );
  return {
    investigation: await withCapa(updated),
    capa: { id: capa.id, capa_number: capa.capa_number },
    capa_ticket: ticket ? { id: ticket.ticketId, unique_id: ticket.uniqueId } : null,
  };
};

export const updateInvestigation = async (id: string, input: UpdateInvestigationInput, userId?: string) => {
  const o = await get(id);
  if (o.status === 'CLOSED') throw BadRequest('Investigation is closed');
  const u = await prisma.oosInvestigation.update({
    where: { id },
    data: {
      title: input.title ?? o.title, hypothesis: input.hypothesis ?? o.hypothesis,
      investigationSummary: input.investigation_summary ?? o.investigationSummary,
      retestRequired: input.retest_required ?? o.retestRequired, resampleRequired: input.resample_required ?? o.resampleRequired,
      classification: input.classification ?? o.classification, status: o.status === 'OPEN' ? 'IN_PROGRESS' : o.status,
      ...(input.phase1_checklist ? { phase1Checklist: input.phase1_checklist } : {}),
    },
  });
  await writeTrail({ entityType: 'OosInvestigation', entityId: id, action: 'UPDATE' }, userId);
  return serialize(u);
};

/** Every Phase Ia check must be answered (yes or no) before the investigation moves on or closes. */
const assertPhase1Done = (o: { phase1Checklist: Prisma.JsonValue | null }) => {
  const list = (o.phase1Checklist ?? []) as unknown as Check[];
  // Investigations opened before the checklist existed have none: they are not held back.
  const open = list.filter((c) => c.ok === null || c.ok === undefined);
  if (open.length) throw refuse('PHASE1_CHECKLIST_INCOMPLETE', `Answer the ${open.length} remaining Phase Ia laboratory check${open.length === 1 ? '' : 's'} first.`);
};

export const advancePhase = async (id: string, input: AdvancePhaseInput, userId?: string) => {
  const o = await get(id);
  if (o.status === 'CLOSED') throw BadRequest('Investigation is closed');
  const cur = PHASES.indexOf(o.phase);
  const next = PHASES.indexOf(input.phase);
  if (next < 0 || next <= cur) throw BadRequest(`Cannot move from ${o.phase} to ${input.phase}`);
  if (input.phase === 'CLOSED') throw refuse('USE_CLOSE', 'Close the investigation with the signed closing step.');
  assertPhase1Done(o);
  const u = await prisma.oosInvestigation.update({ where: { id }, data: { phase: input.phase, status: 'IN_PROGRESS', investigationSummary: input.investigation_summary ?? o.investigationSummary } });
  await writeTrail({ entityType: 'OosInvestigation', entityId: id, action: 'TRANSITION', field: 'phase', oldValue: o.phase, newValue: input.phase, reason: input.remarks ?? undefined }, userId);
  return serialize(u);
};

export const closeInvestigation = async (id: string, input: CloseInvestigationInput, userId?: string) => {
  const o = await get(id);
  if (o.status === 'CLOSED') throw BadRequest('Already closed');
  assertPhase1Done(o);
  const conclusion = input.conclusion ?? o.conclusion;
  // The conclusion is what is being signed, so it is the signature reason.
  const signer = await verifySigner({ credential: input.credential, reason: conclusion }, userId);
  const u = await prisma.oosInvestigation.update({
    where: { id },
    data: { status: 'CLOSED', phase: 'CLOSED', classification: input.classification, conclusion, capaId: input.capa_id ?? o.capaId, closedById: signer.userId, closedAt: new Date() },
  });
  await commitSignature({ entityType: 'OosInvestigation', entityId: id, meaning: `${o.kind} closure: ${input.classification}`, reason: conclusion }, signer);
  // A laboratory error or an invalidated result means the original value does not
  // stand: the test is handed back for a retest. The original value is kept in the
  // result history when the new one is entered.
  if (o.sampleTestId && (input.classification === 'LAB_ERROR' || input.classification === 'INVALIDATED')) {
    const t = await prisma.sampleTest.findUnique({ where: { id: o.sampleTestId }, select: { status: true, sample: { select: { disposition: true } } } });
    if (t && !t.sample.disposition && t.status !== 'CANCELLED') {
      await prisma.sampleTest.update({ where: { id: o.sampleTestId }, data: { status: 'IN_PROGRESS', completedAt: null, overallResult: null, reviewStatus: 'PENDING', reviewedById: null, reviewedAt: null } });
      await writeTrail({ entityType: 'SampleTest', entityId: o.sampleTestId, action: 'TRANSITION', field: 'status', oldValue: t.status, newValue: 'IN_PROGRESS', reason: `Retest after ${o.code} (${input.classification})` }, userId);
    }
  }
  await writeTrail({ entityType: 'OosInvestigation', entityId: id, action: 'TRANSITION', field: 'classification', newValue: input.classification, reason: input.conclusion ?? undefined }, userId);

  // A confirmed OOS is a product-quality risk by definition — the one inbound
  // trigger the plan recommends shipping with autoCreate on. Whether it fires
  // is still a configured RiskTriggerRule, not a hardcoded decision, and it is
  // best-effort: the closure is the record of truth, the risk is derived.
  await maybeAutoTrigger(
    {
      triggerType: 'OosInvestigation',
      triggerId: id,
      attributes: { classification: input.classification },
      relation: 'CAUSED_BY',
      seed: {
        title: `${o.code} — ${o.title}`,
        description: input.conclusion ?? o.conclusion ?? null,
        cause: o.hypothesis ?? null,
        consequence: o.investigationSummary ?? null,
      },
    },
    userId,
  );
  return serialize(u);
};
