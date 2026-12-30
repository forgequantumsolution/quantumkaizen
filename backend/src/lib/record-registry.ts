/**
 * Every record type that can be connected to another, or hold files shown in
 * the DMS records library. Builds on the risk link registry (how a record is
 * found, named and opened) and adds what connecting needs: which permission
 * lets a person change the record, its site, and its status.
 *
 * Adding a type is one entry here. See docs/MODULE-interconnection-plan.md.
 */
import { prisma } from './prisma';
import { canSeeEntity, linkableEntities, type LinkableEntity } from './risk-entity-registry';
import { typeIdFromKey, wfTypeKey } from './rbac-workflow-types';
import { getEffectivePermissionKeys, resolveSiteScope, type SiteScope } from '../middleware/permissions';

export type ModuleGroup = 'Laboratory' | 'Quality events' | 'Documents' | 'Risk' | 'Audit' | 'Suppliers' | 'Complaints and recalls' | 'Inspections' | 'Calibration' | 'Training';

export interface RecordType extends LinkableEntity {
  group: ModuleGroup;
  /** Permission to change the record, and so to connect it. Null: cannot be connected from its own side. */
  write: string | null;
  /** Rows of the owning table. */
  delegate: Delegate;
  /** Column holding the site, for types limited to the caller's sites. */
  site?: { nullIsShared: boolean };
  status?: boolean;
  /** False for types that only hold files (a product, a certificate). */
  linkable: boolean;
}
// The registry walks many differently typed Prisma delegates the same way.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Delegate = { findMany: (args: any) => Promise<Record<string, unknown>[]> };
const d = (x: unknown) => x as Delegate;

type Extra = Omit<RecordType, keyof LinkableEntity>;
const EXTRA: Record<string, Extra> = {
  Capa: { group: 'Quality events', write: 'capa.update', delegate: d(prisma.capa), status: true, linkable: true },
  ActionItem: { group: 'Quality events', write: 'action_item.update', delegate: d(prisma.actionItem), status: true, linkable: true },
  NonConformance: { group: 'Audit', write: 'non_conformance.update', delegate: d(prisma.nonConformance), status: true, linkable: true },
  Finding: { group: 'Quality events', write: null, delegate: d(prisma.finding), linkable: true },
  AuditFinding: { group: 'Audit', write: 'audit_finding.update', delegate: d(prisma.auditFinding), status: true, linkable: true },
  AuditRegister: { group: 'Audit', write: 'audit_register.update', delegate: d(prisma.auditRegister), status: true, linkable: true },
  Document: { group: 'Documents', write: 'document.update', delegate: d(prisma.document), status: true, linkable: true },
  Ticket: { group: 'Quality events', write: null, delegate: d(prisma.ticket), site: { nullIsShared: false }, linkable: true },
  Supplier: { group: 'Suppliers', write: 'supplier.update', delegate: d(prisma.supplier), linkable: true },
  Equipment: { group: 'Laboratory', write: 'equipment.update', delegate: d(prisma.equipment), linkable: true },
  Sample: { group: 'Laboratory', write: 'sample.update', delegate: d(prisma.sample), status: true, linkable: true },
  OosInvestigation: { group: 'Laboratory', write: 'oos.update', delegate: d(prisma.oosInvestigation), status: true, linkable: true },
  StabilityStudy: { group: 'Laboratory', write: 'stability.update', delegate: d(prisma.stabilityStudy), status: true, linkable: true },
  Coa: { group: 'Laboratory', write: 'coa.create', delegate: d(prisma.coa), status: true, linkable: true },
  LmsCourse: { group: 'Training', write: 'lms_course.write', delegate: d(prisma.lmsCourse), status: true, linkable: true },
  Risk: { group: 'Risk', write: 'risk.update', delegate: d(prisma.risk), status: true, linkable: true },
  RiskAssessment: { group: 'Risk', write: 'risk_assessment.update', delegate: d(prisma.riskAssessment), status: true, linkable: true },
};

const own = (o: {
  type: string; label: string; permission: string; route: ((id: string) => string) | null; number: string; title: string; softDelete?: boolean;
} & Extra): RecordType => {
  const { number, title, softDelete, ...rest } = o;
  const scope = softDelete ? { isDeleted: false } : {};
  const select = { id: true, [number]: true, [title]: true };
  const ref = (r: Record<string, unknown>) => ({ number: String(r[number] ?? ''), title: String(r[title] ?? '') });
  const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });
  return {
    ...rest,
    find: async (id) => {
      const [row] = await o.delegate.findMany({ where: { ...scope, id }, select, take: 1 });
      return row ? ref(row) : null;
    },
    search: async (q, take) =>
      (await o.delegate.findMany({ where: { ...scope, OR: [{ [number]: contains(q) }, { [title]: contains(q) }] }, select, take, orderBy: { createdAt: 'desc' } }))
        .map((r) => ({ id: String(r.id), ...ref(r) })),
  };
};

const TYPES: RecordType[] = [
  ...linkableEntities().map((e) => {
    const extra = EXTRA[e.type];
    if (!extra) throw new Error(`Record type ${e.type} has no entry in lib/record-registry.ts`);
    return { ...e, ...extra };
  }),
  own({ type: 'Batch', label: 'Batch', permission: 'batch.read', route: (id) => `/lims/batches?batch=${id}`, number: 'batchNo', title: 'batchNo', softDelete: true, group: 'Laboratory', write: 'batch.update', delegate: d(prisma.batch), status: true, linkable: true }),
  own({ type: 'Complaint', label: 'Complaint', permission: 'complaint.read', route: (id) => `/complaints/${id}`, number: 'complaintNo', title: 'productName', group: 'Complaints and recalls', write: 'complaint.update', delegate: d(prisma.complaint), site: { nullIsShared: false }, status: true, linkable: true }),
  own({ type: 'Recall', label: 'Recall', permission: 'recall.read', route: (id) => `/recalls/${id}`, number: 'recallNo', title: 'title', group: 'Complaints and recalls', write: 'recall.update', delegate: d(prisma.recall), site: { nullIsShared: false }, status: true, linkable: true }),
  own({ type: 'Inspection', label: 'Inspection', permission: 'reg_inspection.read', route: (id) => `/inspections/${id}`, number: 'inspectionNo', title: 'title', group: 'Inspections', write: 'reg_inspection.update', delegate: d(prisma.inspection), site: { nullIsShared: false }, status: true, linkable: true }),
  own({ type: 'SupplierCorrectiveAction', label: 'Supplier corrective action', permission: 'supplier_quality.read', route: (id) => `/supplier-quality/scars/${id}`, number: 'scarNo', title: 'title', group: 'Suppliers', write: 'supplier_quality.scar', delegate: d(prisma.supplierCorrectiveAction), site: { nullIsShared: true }, status: true, linkable: true }),
  own({ type: 'CalibrationInstrument', label: 'Calibration instrument', permission: 'calibration_instrument.read', route: (id) => `/calibration/instruments/${id}`, number: 'code', title: 'name', softDelete: true, group: 'Calibration', write: 'calibration_instrument.update', delegate: d(prisma.calibrationInstrument), status: true, linkable: true }),
  own({ type: 'CalibrationEvent', label: 'Calibration', permission: 'calibration_event.read', route: (id) => `/calibration/events/${id}`, number: 'eventNo', title: 'eventNo', softDelete: true, group: 'Calibration', write: 'calibration_event.update', delegate: d(prisma.calibrationEvent), status: true, linkable: true }),
  // These hold files and reports but are not connected by hand.
  own({ type: 'Product', label: 'Product', permission: 'product.read', route: () => '/lims/products', number: 'code', title: 'name', softDelete: true, group: 'Laboratory', write: null, delegate: d(prisma.product), linkable: false }),
  own({ type: 'LabColumn', label: 'Column', permission: 'lab_column.read', route: (id) => `/lims/resources/columns/${id}`, number: 'code', title: 'chemistry', softDelete: true, group: 'Laboratory', write: null, delegate: d(prisma.labColumn), linkable: false }),
  own({ type: 'RiskRegister', label: 'Risk register', permission: 'risk_register.read', route: () => '/risk/registers', number: 'registerNumber', title: 'name', group: 'Risk', write: null, delegate: d(prisma.riskRegister), linkable: false }),
];

const BY_TYPE = new Map(TYPES.map((t) => [t.type, t]));
export const recordTypes = () => TYPES;
export const recordType = (type: string) => BY_TYPE.get(type);

export interface Viewer { userId: string; keys: Set<string>; sites: SiteScope }
export const viewerOf = async (userId: string): Promise<Viewer> => {
  const [keys, sites] = await Promise.all([getEffectivePermissionKeys(userId), resolveSiteScope(userId)]);
  return { userId, keys, sites };
};

const siteAllows = async (t: RecordType, id: string, v: Viewer) => {
  if (!t.site || v.sites.all) return true;
  const [row] = await t.delegate.findMany({ where: { id }, select: { siteId: true }, take: 1 });
  if (!row) return false;
  return row.siteId ? v.sites.siteIds.includes(String(row.siteId)) : t.site.nullIsShared;
};

/** May this person open the record? Permission of its module (per workflow type for tickets) and site. */
export const canReadRecord = async (t: RecordType, id: string, v: Viewer): Promise<boolean> =>
  (await canSeeEntity(t, id, v.keys)) && siteAllows(t, id, v);

/** May this person change the record, and so connect it to another? */
export const canWriteRecord = async (t: RecordType, id: string, v: Viewer): Promise<boolean> => {
  if (!(await canReadRecord(t, id, v))) return false;
  if (t.type === 'Ticket') {
    const key = await t.permissionFor?.(id);
    const typeId = key ? typeIdFromKey(key) : null;
    return !!typeId && v.keys.has(wfTypeKey(typeId, 'update'));
  }
  return !!t.write && v.keys.has(t.write);
};
