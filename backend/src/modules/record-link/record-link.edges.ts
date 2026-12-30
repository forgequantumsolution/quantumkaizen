/**
 * Connections that already follow from the data: a sample's OOS, an OOS's CAPA,
 * a complaint's recall. Nothing is stored twice. Each edge joins two record
 * types and can be walked from either end.
 */
import { prisma } from '../../lib/prisma';
import { isMissingTable } from '../../lib/feature-setup';

export interface Ref { type: string; id: string; relation: string }
type Ids = Promise<(string | null | undefined)[]>;
interface Edge {
  a: string; b: string;
  /** What b is, seen from a; and what a is, seen from b. */
  ab: string; ba: string;
  fromA: (id: string) => Ids; fromB: (id: string) => Ids;
}

/** The most connections one edge contributes: a supplier can have thousands of batches. */
const take = 25;
const newest = { take, orderBy: { createdAt: 'desc' as const } };

const EDGES: Edge[] = [
  { a: 'Batch', b: 'Sample', ab: 'Sample of this batch', ba: 'Batch sampled',
    fromA: async (id) => (await prisma.sample.findMany({ where: { batchId: id, isDeleted: false }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.sample.findUnique({ where: { id }, select: { batchId: true } }))?.batchId] },
  { a: 'Sample', b: 'OosInvestigation', ab: 'Investigation of this sample', ba: 'Sample investigated',
    fromA: async (id) => (await prisma.oosInvestigation.findMany({ where: { sampleId: id }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.oosInvestigation.findUnique({ where: { id }, select: { sampleId: true } }))?.sampleId] },
  { a: 'Batch', b: 'OosInvestigation', ab: 'Investigation on this batch', ba: 'Batch affected',
    fromA: async (id) => (await prisma.oosInvestigation.findMany({ where: { sample: { batchId: id } }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.oosInvestigation.findUnique({ where: { id }, select: { sample: { select: { batchId: true } } } }))?.sample?.batchId] },
  { a: 'Sample', b: 'Coa', ab: 'Certificate for this sample', ba: 'Sample certified',
    fromA: async (id) => (await prisma.coa.findMany({ where: { sampleId: id, isDeleted: false }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.coa.findUnique({ where: { id }, select: { sampleId: true } }))?.sampleId] },
  { a: 'Batch', b: 'Coa', ab: 'Certificate for this batch', ba: 'Batch certified',
    fromA: async (id) => (await prisma.coa.findMany({ where: { sample: { batchId: id }, isDeleted: false }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.coa.findUnique({ where: { id }, select: { sample: { select: { batchId: true } } } }))?.sample?.batchId] },
  { a: 'StabilityStudy', b: 'Sample', ab: 'Pulled for this study', ba: 'Stability study',
    fromA: async (id) => (await prisma.stabilityPull.findMany({ where: { studyId: id, sampleId: { not: null } }, select: { sampleId: true }, take })).map((x) => x.sampleId),
    fromB: async (id) => (await prisma.stabilityPull.findMany({ where: { sampleId: id }, select: { studyId: true }, take })).map((x) => x.studyId) },
  { a: 'Supplier', b: 'Batch', ab: 'Supplied batch', ba: 'Supplier of this batch',
    fromA: async (id) => (await prisma.batch.findMany({ where: { supplierId: id, isDeleted: false }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.batch.findUnique({ where: { id }, select: { supplierId: true } }))?.supplierId] },
  { a: 'Supplier', b: 'SupplierCorrectiveAction', ab: 'Corrective action request', ba: 'Supplier',
    fromA: async (id) => (await prisma.supplierCorrectiveAction.findMany({ where: { supplierId: id }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.supplierCorrectiveAction.findUnique({ where: { id }, select: { supplierId: true } }))?.supplierId] },
  { a: 'OosInvestigation', b: 'Capa', ab: 'CAPA raised from this', ba: 'Investigation it came from',
    fromA: async (id) => [(await prisma.oosInvestigation.findUnique({ where: { id }, select: { capaId: true } }))?.capaId],
    fromB: async (id) => (await prisma.oosInvestigation.findMany({ where: { capaId: id }, select: { id: true }, ...newest })).map((x) => x.id) },
  { a: 'OosInvestigation', b: 'Ticket', ab: 'CAPA workflow ticket', ba: 'Investigation it came from',
    fromA: async (id) => [(await prisma.oosInvestigation.findUnique({ where: { id }, select: { capaTicketId: true } }))?.capaTicketId],
    fromB: async (id) => (await prisma.oosInvestigation.findMany({ where: { capaTicketId: id }, select: { id: true }, ...newest })).map((x) => x.id) },
  { a: 'Capa', b: 'Ticket', ab: 'Workflow ticket', ba: 'CAPA record',
    fromA: async (id) => [(await prisma.capa.findUnique({ where: { id }, select: { workflowTicketId: true } }))?.workflowTicketId],
    fromB: async (id) => (await prisma.capa.findMany({ where: { workflowTicketId: id }, select: { id: true }, ...newest })).map((x) => x.id) },
  { a: 'Capa', b: 'NonConformance', ab: 'Non-conformance it came from', ba: 'CAPA raised from this',
    fromA: async (id) => [(await prisma.capa.findUnique({ where: { id }, select: { nonConformanceId: true } }))?.nonConformanceId],
    fromB: async (id) => (await prisma.capa.findMany({ where: { nonConformanceId: id }, select: { id: true }, take })).map((x) => x.id) },
  { a: 'Capa', b: 'AuditRegister', ab: 'Audit it came from', ba: 'CAPA from this audit',
    fromA: async (id) => [(await prisma.capa.findUnique({ where: { id }, select: { nonConformance: { select: { finding: { select: { program: { select: { registerId: true } } } } } } } }))?.nonConformance?.finding.program.registerId],
    fromB: async (id) => (await prisma.capa.findMany({ where: { nonConformance: { finding: { program: { registerId: id } } } }, select: { id: true }, ...newest })).map((x) => x.id) },
  { a: 'AuditRegister', b: 'Ticket', ab: 'Workflow ticket', ba: 'Audit',
    fromA: async (id) => [(await prisma.auditRegister.findUnique({ where: { id }, select: { workflowTicketId: true } }))?.workflowTicketId],
    fromB: async (id) => (await prisma.auditRegister.findMany({ where: { workflowTicketId: id }, select: { id: true }, take })).map((x) => x.id) },
  // Parent and child tickets.
  { a: 'Ticket', b: 'Ticket', ab: 'Raised from this', ba: 'Parent record',
    fromA: async (id) => (await prisma.ticket.findMany({ where: { parentTicketId: id, isDeleted: false }, select: { id: true }, ...newest })).map((x) => x.id),
    fromB: async (id) => [(await prisma.ticket.findUnique({ where: { id }, select: { parentTicketId: true } }))?.parentTicketId] },
  { a: 'Complaint', b: 'Ticket', ab: 'Linked to this complaint', ba: 'Complaint',
    fromA: async (id) => (await prisma.complaintLink.findMany({ where: { complaintId: id, entityType: 'TICKET' }, select: { entityId: true }, take })).map((x) => x.entityId),
    fromB: async (id) => (await prisma.complaintLink.findMany({ where: { entityType: 'TICKET', entityId: id }, select: { complaintId: true }, take })).map((x) => x.complaintId) },
  { a: 'Complaint', b: 'Recall', ab: 'Recall', ba: 'Complaint',
    fromA: async (id) => (await prisma.complaintLink.findMany({ where: { complaintId: id, entityType: 'RECALL' }, select: { entityId: true }, take })).map((x) => x.entityId),
    fromB: async (id) => (await prisma.complaintLink.findMany({ where: { entityType: 'RECALL', entityId: id }, select: { complaintId: true }, take })).map((x) => x.complaintId) },
  { a: 'Complaint', b: 'Batch', ab: 'Batch complained about', ba: 'Complaint about this batch',
    fromA: async (id) => [(await prisma.complaint.findUnique({ where: { id }, select: { batchId: true } }))?.batchId],
    fromB: async (id) => (await prisma.complaint.findMany({ where: { batchId: id }, select: { id: true }, ...newest })).map((x) => x.id) },
  { a: 'Recall', b: 'Ticket', ab: 'Linked to this recall', ba: 'Recall',
    fromA: async (id) => (await prisma.recallLink.findMany({ where: { recallId: id, entityType: 'TICKET' }, select: { entityId: true }, take })).map((x) => x.entityId),
    fromB: async (id) => (await prisma.recallLink.findMany({ where: { entityType: 'TICKET', entityId: id }, select: { recallId: true }, take })).map((x) => x.recallId) },
  { a: 'Recall', b: 'Batch', ab: 'Batch recalled', ba: 'Recall of this batch',
    fromA: async (id) => (await prisma.recallBatch.findMany({ where: { recallId: id }, select: { batchId: true }, take })).map((x) => x.batchId),
    fromB: async (id) => (await prisma.recallBatch.findMany({ where: { batchId: id }, select: { recallId: true }, take })).map((x) => x.recallId) },
  { a: 'SupplierCorrectiveAction', b: 'Ticket', ab: 'CAPA ticket', ba: 'Supplier corrective action',
    fromA: async (id) => [(await prisma.supplierCorrectiveAction.findUnique({ where: { id }, select: { capaTicketId: true } }))?.capaTicketId],
    fromB: async (id) => (await prisma.supplierCorrectiveAction.findMany({ where: { capaTicketId: id }, select: { id: true }, take })).map((x) => x.id) },
  { a: 'Supplier', b: 'AuditRegister', ab: 'Audit of this supplier', ba: 'Supplier audited',
    fromA: async (id) => (await prisma.supplierAuditLink.findMany({ where: { supplierId: id, removedAt: null }, select: { auditRegisterId: true }, take })).map((x) => x.auditRegisterId),
    fromB: async (id) => (await prisma.supplierAuditLink.findMany({ where: { auditRegisterId: id, removedAt: null }, select: { supplierId: true }, take })).map((x) => x.supplierId) },
  { a: 'Inspection', b: 'Ticket', ab: 'Work for a commitment', ba: 'Inspection commitment',
    fromA: async (id) => (await prisma.inspectionCommitment.findMany({ where: { inspectionId: id, ticketId: { not: null } }, select: { ticketId: true }, take })).map((x) => x.ticketId),
    fromB: async (id) => (await prisma.inspectionCommitment.findMany({ where: { ticketId: id }, select: { inspectionId: true }, take })).map((x) => x.inspectionId) },
  { a: 'Inspection', b: 'Document', ab: 'Provided to the inspector', ba: 'Provided at this inspection',
    fromA: async (id) => (await prisma.inspectionRequest.findMany({ where: { inspectionId: id, documentId: { not: null } }, select: { documentId: true }, take })).map((x) => x.documentId),
    fromB: async (id) => (await prisma.inspectionRequest.findMany({ where: { documentId: id }, select: { inspectionId: true }, take })).map((x) => x.inspectionId) },
  { a: 'CalibrationEvent', b: 'Ticket', ab: 'Ticket raised from this calibration', ba: 'Calibration it came from',
    fromA: async (id) => {
      const e = await prisma.calibrationEvent.findUnique({ where: { id }, select: { ticketId: true, oot: { select: { deviationTicketId: true, capaTicketId: true } } } });
      return [e?.ticketId, e?.oot?.deviationTicketId, e?.oot?.capaTicketId];
    },
    fromB: async (id) => (await prisma.calibrationEvent.findMany({ where: { OR: [{ ticketId: id }, { oot: { OR: [{ deviationTicketId: id }, { capaTicketId: id }] } }] }, select: { id: true }, take })).map((x) => x.id) },
  { a: 'CalibrationInstrument', b: 'Equipment', ab: 'Laboratory equipment', ba: 'Calibration record of this equipment',
    fromA: async (id) => [(await prisma.calibrationInstrument.findUnique({ where: { id }, select: { limsEquipmentId: true } }))?.limsEquipmentId],
    fromB: async (id) => (await prisma.calibrationInstrument.findMany({ where: { limsEquipmentId: id, isDeleted: false }, select: { id: true }, take })).map((x) => x.id) },
  { a: 'Document', b: 'Ticket', ab: 'Change control for this document', ba: 'Document changed',
    fromA: async (id) => {
      const items = await prisma.documentChangeRequestItem.findMany({ where: { documentId: id }, select: { changeRequestId: true }, take });
      return (await prisma.documentChangeRequest.findMany({ where: { id: { in: items.map((i) => i.changeRequestId) }, ticketId: { not: null } }, select: { ticketId: true } })).map((x) => x.ticketId);
    },
    fromB: async (id) => {
      const dcrs = await prisma.documentChangeRequest.findMany({ where: { ticketId: id }, select: { id: true }, take });
      return (await prisma.documentChangeRequestItem.findMany({ where: { changeRequestId: { in: dcrs.map((x) => x.id) } }, select: { documentId: true }, take })).map((x) => x.documentId);
    } },
  { a: 'Document', b: 'LmsCourse', ab: 'Training on this document', ba: 'Document taught',
    fromA: async (id) => (await prisma.lmsCourse.findMany({ where: { documentId: id, isDeleted: false, isLatestVersion: true }, select: { id: true }, take })).map((x) => x.id),
    fromB: async (id) => [(await prisma.lmsCourse.findUnique({ where: { id }, select: { documentId: true } }))?.documentId] },
  { a: 'Document', b: 'Risk', ab: 'Risk this document controls', ba: 'Document that controls it',
    fromA: async (id) => (await prisma.riskControl.findMany({ where: { documentId: id }, select: { riskId: true }, take })).map((x) => x.riskId),
    fromB: async (id) => (await prisma.riskControl.findMany({ where: { riskId: id }, select: { documentId: true }, take })).map((x) => x.documentId) },
];

/** Risks and assessments keep their own link table; read it from both ends. */
const riskLinks = async (type: string, id: string): Promise<Ref[]> => {
  const [towards, away] = await Promise.all([
    prisma.riskLink.findMany({ where: { entityType: type, entityId: id }, select: { riskId: true, assessmentId: true }, ...newest }),
    type === 'Risk' || type === 'RiskAssessment'
      ? prisma.riskLink.findMany({ where: type === 'Risk' ? { riskId: id } : { assessmentId: id }, select: { entityType: true, entityId: true }, ...newest })
      : [],
  ]);
  return [
    ...towards.flatMap((l): Ref[] => [
      ...(l.riskId ? [{ type: 'Risk', id: l.riskId, relation: 'Risk linked to this' }] : []),
      ...(l.assessmentId ? [{ type: 'RiskAssessment', id: l.assessmentId, relation: 'Assessment of this' }] : []),
    ]),
    ...away.map((l): Ref => ({ type: l.entityType, id: l.entityId, relation: 'Linked to this risk' })),
  ];
};

/** A module whose tables are not in the database yet contributes nothing instead of failing the page. */
const orNone = async <T>(p: Promise<T[]>): Promise<T[]> => p.catch((e) => { if (isMissingTable(e)) return []; throw e; });

export const derivedLinks = async (type: string, id: string): Promise<Ref[]> => {
  const walks: Promise<Ref[]>[] = [orNone(riskLinks(type, id))];
  const add = (to: string, relation: string, ids: () => Ids) =>
    walks.push(orNone(ids()).then((list) => list.filter((x): x is string => !!x).map((x) => ({ type: to, id: x, relation }))));
  for (const e of EDGES) {
    if (e.a === type) add(e.b, e.ab, () => e.fromA(id));
    if (e.b === type) add(e.a, e.ba, () => e.fromB(id));
  }
  return (await Promise.all(walks)).flat();
};
