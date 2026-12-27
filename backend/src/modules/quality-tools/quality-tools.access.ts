/**
 * Who may reach the quality tools of a ticket, and which tools it has.
 *
 * Every route goes through `openTicket`. A user must be able to read the
 * ticket itself (its workflow type's read key, and its site) to read its
 * companion data, and must hold the type's update key to change it. The
 * tools exist only while the ticket's own licensed sub-module is available:
 * off → refused; read-only → reading only.
 */
import { prisma } from '../../lib/prisma';
import { Forbidden, HttpError, NotFound } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { wfTypeKey } from '../../lib/rbac-workflow-types';
import { moduleDef, moduleForWorkflowType } from '../../lib/modules/registry';
import { moduleState } from '../../lib/modules/state';
import type { ModuleState } from '../../lib/modules/status';
import { getEffectivePermissionKeys, resolveSiteScope, ticketReadScope } from '../../middleware/permissions';
import { PANELS, kindForModule, sectionEditable, type Kind, type Panel, type Section, type TicketState } from './quality-tools.rules';

export const SIGN_KEY = 'quality_tools.sign';
export const OVERRIDE_KEY = 'quality_tools.override';

export interface TicketAccess {
  userId: string;
  ticket: { id: string; number: string; title: string; siteId: string | null; createdAt: Date };
  typeId: string;
  typeName: string;
  moduleKey: string;
  moduleState: ModuleState;
  /** Null when the ticket's record type has no quality tools. */
  kind: Kind | null;
  state: TicketState;
  keys: Set<string>;
  canEdit: boolean;
  canSign: boolean;
  canOverride: boolean;
}

/** The workflow type of a ticket, and so the kind of record it is. No permission check: for the engine and jobs. */
export const ticketKind = async (ticketId: string) => {
  const t = await prisma.ticket.findFirst({
    where: { id: ticketId, isDeleted: false },
    select: {
      id: true, uniqueId: true, title: true, siteId: true, createdAt: true,
      flows: { orderBy: { createdAt: 'asc' }, take: 1, select: { isCompleted: true, isRejected: true, workflow: { select: { typeId: true, type: { select: { name: true } } } } } },
    },
  });
  if (!t) return null;
  const flow = t.flows[0];
  const typeName = flow?.workflow.type?.name ?? null;
  const moduleKey = typeName ? moduleForWorkflowType(typeName) : null;
  return {
    ticket: { id: t.id, number: t.uniqueId, title: t.title, siteId: t.siteId, createdAt: t.createdAt },
    typeId: flow?.workflow.typeId ?? null,
    typeName,
    moduleKey,
    kind: kindForModule(moduleKey),
    state: { completed: !!flow?.isCompleted, rejected: !!flow?.isRejected } as TicketState,
  };
};

/** The ticket, if this user may read it. Says which tools it has, without refusing a ticket that has none. */
export const readTicket = async (ticketId: string, userId: string): Promise<TicketAccess> => {
  const found = await ticketKind(ticketId);
  if (!found) throw NotFound('Ticket not found');
  const keys = await getEffectivePermissionKeys(userId);
  if (!found.typeId || !ticketReadScope(keys).typeIds.includes(found.typeId)) throw Forbidden('You do not have access to this record.');
  // Same site boundary as the ticket page: another site's ticket is "not found".
  const site = await resolveSiteScope(userId);
  if (!site.all && found.ticket.siteId && !site.siteIds.includes(found.ticket.siteId)) throw NotFound('Ticket not found');

  const moduleKey = found.moduleKey ?? 'qms.custom';
  const state = found.kind ? await moduleState(moduleKey) : 'on';
  const canEdit = !!found.kind && state === 'on' && keys.has(wfTypeKey(found.typeId, 'update'));
  return {
    userId,
    ticket: found.ticket,
    typeId: found.typeId,
    typeName: found.typeName ?? '',
    moduleKey,
    moduleState: state,
    kind: found.kind,
    state: found.state,
    keys,
    canEdit,
    canSign: canEdit && keys.has(SIGN_KEY),
    canOverride: canEdit && keys.has(OVERRIDE_KEY),
  };
};

export type ToolAccess = TicketAccess & { kind: Kind };

export interface Need {
  /** The panel the route belongs to: refused on a record kind that does not have it. */
  panel?: Panel;
  /** The part of the record being changed. Implies the update permission and a module that is not read-only. */
  section?: Section;
  sign?: boolean;
  override?: boolean;
}

const moduleRefusal = (a: TicketAccess, writing: boolean): HttpError | null => {
  const name = moduleDef(a.moduleKey)?.name ?? a.moduleKey;
  if (a.moduleState === 'off') return new HttpError(403, `${name} is not available.`, { code: 'MODULE_DISABLED', module: a.moduleKey });
  if (a.moduleState === 'read_only' && writing) {
    return new HttpError(403, `${name} is read-only because its licence has expired. Records can be viewed, not changed.`, { code: 'MODULE_READ_ONLY', module: a.moduleKey });
  }
  return null;
};

/** `readTicket`, then the checks for a quality-tools route. */
export const openTicket = async (ticketId: string, userId: string, need: Need = {}): Promise<ToolAccess> => {
  const a = await readTicket(ticketId, userId);
  if (!a.kind) throw refuse('QUALITY_TOOLS_NOT_APPLICABLE', 'This type of record has no quality tools.', 404);
  if (need.panel && !PANELS[a.kind].includes(need.panel)) throw refuse('QUALITY_TOOLS_NOT_APPLICABLE', 'This tool is not part of this type of record.', 404);
  const writing = !!need.section || !!need.sign || !!need.override;
  const refused = moduleRefusal(a, writing);
  if (refused) throw refused;
  if (writing) {
    if (!a.keys.has(wfTypeKey(a.typeId, 'update'))) throw Forbidden('You do not have permission to change this record.');
    if (need.sign && !a.keys.has(SIGN_KEY)) throw Forbidden('You do not have permission to sign quality tools on a record.');
    if (need.override && !a.keys.has(OVERRIDE_KEY)) throw Forbidden('You do not have permission to override a classification.');
    if (need.section && !sectionEditable(need.section, a.state)) {
      throw refuse('RECORD_CLOSED', a.state.rejected ? 'This record was rejected: nothing on it can be changed.' : 'This record is closed: this part can no longer be changed.', 409);
    }
  }
  return a as ToolAccess;
};
