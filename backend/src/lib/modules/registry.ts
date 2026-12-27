/**
 * The module registry: the one place that says what belongs to a module.
 * The API gate, the permission filter, the job scheduler and the client all
 * read this. Adding a module means adding one entry here.
 *
 * A key with a dot is a sub-module ("lims.stability" belongs to "lims") and is
 * never more available than its parent.
 */
export interface ModuleDef {
  key: string;
  name: string;
  description: string;
  /** API path prefixes this module owns, matched on whole path segments. */
  routes?: string[];
  /** Permission-key prefixes (the part before the first dot) this module owns. */
  permissionPrefixes?: string[];
  /** Single permission keys that belong here although their prefix belongs elsewhere. */
  permissionKeys?: string[];
  /** Workflow-type names (case-insensitive) whose tickets belong to this module. */
  workflowTypes?: string[];
  /** Client paths this module owns, so the client can block a direct URL. */
  clientPaths?: string[];
}

/** Always on: sign-in, users, roles, sites, audit trail, e-signature, the workflow engine. */
export const CORE = 'core';

export const MODULES: ModuleDef[] = [
  {
    key: 'qms', name: 'Quality events',
    description: 'Quality records run through configurable workflows: CAPA, change control, deviation and custom record types.',
    // The built-in tools on those records (/api/quality-tools) check the record's own sub-module per request.
    permissionPrefixes: ['quality_tools'],
  },
  { key: 'qms.capa', name: 'CAPA', description: 'Corrective and preventive action records.', workflowTypes: ['capa'] },
  { key: 'qms.change_control', name: 'Change control', description: 'Change requests, impact assessment and approval.', workflowTypes: ['change control'] },
  { key: 'qms.deviation', name: 'Deviations', description: 'Deviation and incident records.', workflowTypes: ['deviation', 'deviations'] },
  { key: 'qms.custom', name: 'Custom record types', description: 'Any other workflow type the organisation has configured.' },
  {
    key: 'audit', name: 'Audit management',
    description: 'Audit programmes, schedules, execution and findings.',
    routes: ['/api/audit', '/api/audit_schedules', '/api/get_complete_iso_standards', '/api/add_iso_standard', '/api/update_iso_standard', '/api/delete_iso_standard', '/api/get_audit_schedules_with_info', '/api/get_audit_schedule_filters', '/api/update_audit_date'],
    permissionPrefixes: ['audit', 'audit_finding', 'audit_master', 'audit_program', 'audit_register', 'audit_schedule', 'audit_type', 'iso_standard', 'focus_area'],
    workflowTypes: ['audit'],
    clientPaths: ['/audit'],
  },
  {
    key: 'dms', name: 'Document management',
    description: 'Controlled documents, approval, periodic review and read-and-understood.',
    routes: ['/api/dms'], permissionPrefixes: ['document'], workflowTypes: ['document review'], clientPaths: ['/dms'],
  },
  {
    key: 'lms', name: 'Training',
    description: 'Courses, assignments, exams, certificates and the training matrix.',
    routes: ['/api/lms', '/api/training', '/api/public/lms'],
    permissionPrefixes: ['lms_assessment', 'lms_course', 'lms_enrollment', 'lms_matrix', 'lms_my', 'lms_ojt', 'lms_report', 'lms_session', 'training'],
    clientPaths: ['/lms'],
  },
  {
    key: 'lims', name: 'Laboratory (LIMS)',
    description: 'Samples, testing, specifications, OOS/OOT, QC, certificates of analysis, batches and lab inventory.',
    routes: [
      '/api/lims', '/api/samples', '/api/lims-master', '/api/test-definitions', '/api/spec-versions', '/api/testing', '/api/oos', '/api/qc', '/api/coa',
      '/api/lims-analytics', '/api/lab-inventory', '/api/batches', '/api/retained-samples', '/api/calc-formulas', '/api/equipment-logs',
      // '/api/audit-reviews' (periodic audit-trail review of every module) is a
      // platform function and is not gated by the Laboratory licence. The
      // LIMS-specific data review stays here, under /api/lims-analytics.
      '/api/lims-reports', '/api/lims-files', '/api/public/coa',
    ],
    permissionPrefixes: [
      // 'audit_review' and 'data_review' are platform permissions (audit-trail review), not Laboratory ones.
      'analyst_auth', 'analyte', 'batch', 'calc_formula', 'certification', 'coa', 'customer', 'equipment', 'lab', 'lab_column',
      'lims_dashboard', 'method', 'oos', 'product', 'qc', 'reagent', 'ref_standard', 'result', 'retained', 'sample', 'solution', 'solution_recipe', 'spec_version',
      'specification', 'storage', 'test_definition', 'test_panel', 'unit', 'working_standard', 'worklist',
    ],
    clientPaths: ['/lims'],
  },
  {
    key: 'lims.stability', name: 'Stability studies', description: 'Stability protocols, pull schedules and chamber excursions.',
    routes: ['/api/stability'], permissionPrefixes: ['stability'], clientPaths: ['/lims/stability'],
  },
  {
    key: 'lims.monitoring', name: 'Environmental and water monitoring', description: 'Sampling points, monitoring results, excursions and media fills.',
    routes: ['/api/monitoring'], permissionPrefixes: ['monitoring', 'sampling_point'], clientPaths: ['/lims/monitoring'],
  },
  {
    key: 'lims.batch_release', name: 'Batch release', description: 'Batch disposition and release by the authorised person.',
    routes: ['/api/batch-releases'], permissionKeys: ['batch.release', 'batch.qc_decide'],
  },
  {
    key: 'calibration', name: 'Calibration',
    description: 'Instruments, calibration events, out-of-tolerance assessments, in-use checks and MSA.',
    routes: ['/api/calibration', '/api/public/calibration'],
    permissionPrefixes: ['calibration', 'calibration_analytics', 'calibration_check', 'calibration_config', 'calibration_event', 'calibration_instrument', 'calibration_oot', 'calibration_plan', 'calibration_provider', 'calibration_standard', 'msa_study'],
    clientPaths: ['/calibration'],
  },
  {
    key: 'risk', name: 'Risk management',
    description: 'Risk registers, assessments, controls and reviews.',
    routes: ['/api/risk'],
    permissionPrefixes: ['risk', 'risk_appetite', 'risk_assessment', 'risk_category', 'risk_control', 'risk_framework', 'risk_library', 'risk_link', 'risk_profile', 'risk_register', 'risk_review', 'risk_trigger', 'fmea'],
    clientPaths: ['/risk'],
  },
  {
    key: 'supplier', name: 'Supplier qualification',
    description: 'Supplier qualification, the approved supplier list, certificates, quality agreements, corrective action requests and scorecards.',
    routes: ['/api/supplier-quality'], permissionPrefixes: ['supplier_quality'], clientPaths: ['/supplier-quality'],
  },
  {
    key: 'complaint', name: 'Market complaints',
    description: 'Complaint intake, classification, investigation, reportability, response to the complainant, closure and trending.',
    routes: ['/api/complaints'], permissionPrefixes: ['complaint', 'complaint_analytics'], clientPaths: ['/complaints'],
  },
  {
    key: 'recall', name: 'Product recall',
    description: 'Recall decision, affected batches, distribution list, notifications, quantity reconciliation, effectiveness checks and mock recalls.',
    routes: ['/api/recalls'], permissionPrefixes: ['recall', 'recall_analytics'], clientPaths: ['/recalls'],
  },
  {
    key: 'inspection', name: 'Inspection management',
    description: 'Regulatory inspections and customer audits: the request log, observations, the response and its commitments, the commitment tracker and readiness.',
    routes: ['/api/inspections'], permissionPrefixes: ['reg_inspection', 'reg_inspection_analytics'], clientPaths: ['/inspections'],
  },
  {
    key: 'integration', name: 'Integrations', description: 'ERP interface and other system connections.',
    routes: ['/api/integrations'], permissionPrefixes: ['instrument_import', 'webhook'],
  },
];

export const MODULE_KEYS = MODULES.map((m) => m.key);
export const moduleDef = (key: string): ModuleDef | undefined => MODULES.find((m) => m.key === key);
export const parentOf = (key: string): string | null => (key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : null);
export const childrenOf = (key: string): string[] => MODULE_KEYS.filter((k) => parentOf(k) === key);

// ── Lookups, built once ──────────────────────────────────────────────────────

const byPrefix = new Map<string, string>();
const byExactKey = new Map<string, string>();
const byWorkflowType = new Map<string, string>();
// Longest route first, so "/api/public/coa" wins over a shorter prefix.
const routeTable: [string, string][] = [];
for (const m of MODULES) {
  m.permissionPrefixes?.forEach((p) => byPrefix.set(p, m.key));
  m.permissionKeys?.forEach((k) => byExactKey.set(k, m.key));
  m.workflowTypes?.forEach((t) => byWorkflowType.set(t, m.key));
  m.routes?.forEach((r) => routeTable.push([r, m.key]));
}
routeTable.sort((a, b) => b[0].length - a[0].length);

/** The module that owns an API path, or null when the path belongs to the platform. */
export const moduleForPath = (path: string): string | null => {
  for (const [prefix, key] of routeTable) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return key;
  }
  return null;
};

/** The module a workflow type's tickets belong to. Unknown types are custom record types. */
export const moduleForWorkflowType = (typeName: string): string => byWorkflowType.get(typeName.trim().toLowerCase()) ?? 'qms.custom';

/**
 * The module that owns a static permission key, or null for a platform key.
 * Dynamic keys (`wf_type.<id>.*`, finding types) are resolved by the caller,
 * which knows the workflow type names.
 */
export const moduleForPermission = (key: string): string | null => {
  const exact = byExactKey.get(key);
  if (exact) return exact;
  const dot = key.indexOf('.');
  return byPrefix.get(dot === -1 ? key : key.slice(0, dot)) ?? null;
};
