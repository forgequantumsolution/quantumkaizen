/** Where a form version is in use, and whether publishing may still change it. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/**
 * True once records depend on this version, so its content must never change:
 * somebody has started answering it, an audit uses it as its checklist, or a
 * workflow it is attached to has tickets. Publishing then makes a new version.
 */
export const isFormUsed = async (formId: string): Promise<boolean> => {
  const [submission, register, binding, assigned] = await Promise.all([
    prisma.formSubmission.findFirst({ where: { formId }, select: { id: true } }),
    prisma.auditRegister.findFirst({ where: { checklistFormId: formId }, select: { id: true } }),
    prisma.stageFormBinding.findFirst({
      where: {
        formId,
        isDeleted: false,
        workflow: { flows: { some: { ticket: { isDeleted: false } } } },
      },
      select: { id: true },
    }),
    // Audits can also name checklists per team member, held as JSON.
    prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "AuditRegister"
      WHERE jsonb_typeof("checklistAssignments") = 'array'
        AND "checklistAssignments" @> ${JSON.stringify([{ checklist_form_id: formId }])}::jsonb
      LIMIT 1`),
  ]);
  return !!(submission || register || binding || assigned.length);
};

export interface FormPlaces {
  workflows: Array<{ id: string; name: string }>;
  audit_masters: Array<{ id: string; name: string }>;
}

/** Set-ups that keep handing out this version until somebody changes them. */
export const formPlaces = async (formId: string): Promise<FormPlaces> => {
  const [bindings, masters] = await Promise.all([
    prisma.stageFormBinding.findMany({
      where: { formId, isDeleted: false, workflow: { workflowStatus: 'ACTIVE', isLatestVersion: true, isDeleted: false } },
      select: { workflow: { select: { id: true, name: true } } },
    }),
    prisma.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
      SELECT "id", "name" FROM "AuditMaster"
      WHERE "isActive" AND ("defaultChecklistFormId" = ${formId}
        OR (jsonb_typeof("checklistForms") = 'array'
            AND "checklistForms" @> ${JSON.stringify([{ id: formId }])}::jsonb))
      ORDER BY "name"`),
  ]);
  return {
    workflows: [...new Map(bindings.map((b) => [b.workflow.id, b.workflow])).values()],
    audit_masters: masters,
  };
};
