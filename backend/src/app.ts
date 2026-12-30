import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error';
import { auditContext } from './middleware/audit-context';
import { requestId, requestLogger } from './middleware/request-logger';
import { apiLimiter } from './middleware/rate-limit';
import { metricsMiddleware } from './lib/metrics';
import healthRoutes from './modules/health/health.routes';
import clientErrorRoutes from './modules/client-error/client-error.routes';
import authRoutes from './modules/auth/auth.routes';
import userRoutes from './modules/user/user.routes';
import departmentRoutes from './modules/department/department.routes';
import siteRoutes from './modules/site/site.routes';
import roleRoutes from './modules/role/role.routes';
import permissionRoutes from './modules/permission/permission.routes';
import organizationRoutes from './modules/organization/organization.routes';
import workflowRoutes from './modules/workflow/workflow.routes';
import workflowLookupRoutes from './modules/workflow/lookups/lookups.routes';
import ticketRoutes, { myWorkRouter } from './modules/ticket/ticket.routes';
import dynamicFormRoutes from './modules/dynamic-form/dynamic-form.routes';
import formSubmissionRoutes from './modules/dynamic-form/submission.routes';
import auditRoutes from './modules/audit/audit.routes';
import findingRoutes from './modules/finding/finding.routes';
import dmsRoutes from './modules/dms/dms.routes';
import trainingRoutes from './modules/training/training.routes';
import lmsRoutes from './modules/lms/lms.routes';
import lmsPublicRoutes from './modules/lms/lms.public.routes';
import limsRoutes from './modules/lims/lims.routes';
import calibrationRoutes, { calibrationPublicRouter } from './modules/calibration/calibration.routes';
import sampleRoutes from './modules/sample/sample.routes';
import limsMasterRoutes from './modules/lims-master/lims-master.routes';
import testDefinitionRoutes from './modules/test-definition/test-definition.routes';
import specVersionRoutes from './modules/spec-version/spec-version.routes';
import sampleTestingRoutes from './modules/sample-testing/sample-testing.routes';
import oosRoutes from './modules/oos/oos.routes';
import qcRoutes from './modules/qc/qc.routes';
import stabilityRoutes from './modules/stability/stability.routes';
import coaRoutes from './modules/coa/coa.routes';
import coaPublicRoutes from './modules/coa/coa.public.routes';
import limsAnalyticsRoutes from './modules/lims-analytics/lims-analytics.routes';
import labInventoryRoutes from './modules/lab-inventory/lab-inventory.routes';
import batchRoutes from './modules/batch/batch.routes';
import batchReleaseRouter from './modules/batch-release/batch-release.routes';
import retainedSampleRouter from './modules/retained-sample/retained-sample.routes';
import calcFormulaRouter from './modules/calc-formula/calc-formula.routes';
import monitoringRouter from './modules/monitoring/monitoring.routes';
import equipmentLogRouter from './modules/equipment-log/equipment-log.routes';
import auditReviewRouter from './modules/audit-review/audit-review.routes';
import limsReportRouter from './modules/lims-report/lims-report.routes';
import erpRouter from './modules/integration/erp.routes';
import webhookRouter from './modules/integration/webhook.routes';
import instrumentImportRouter from './modules/integration/instrument-import.routes';
import limsFileRouter from './modules/lims-file/lims-file.routes';
import navCountsRoutes from './modules/nav-counts/nav-counts.routes';
import navGroupRoutes from './modules/nav-group/nav-group.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import { moduleRouter, licenseRouter } from './modules/module-admin/module-admin.routes';
import { moduleGate } from './middleware/moduleGate';
import searchRoutes from './modules/search/search.routes';
import accessRoutes from './modules/access/access.routes';
import recordLinkRoutes from './modules/record-link/record-link.routes';
import riskRoutes from './modules/risk/risk.routes';
import riskAnalyticsRoutes from './modules/risk/risk-analytics.routes';
import riskAssessmentRoutes from './modules/risk/risk-assessment.routes';
import riskControlRoutes from './modules/risk/risk-control.routes';
import complaintRoutes from './modules/complaint/complaint.routes';
import recallRoutes from './modules/recall/recall.routes';
import supplierQualityRoutes from './modules/supplier-quality/supplier-quality.routes';
import inspectionRoutes from './modules/inspection/inspection.routes';
import qualityToolsRoutes from './modules/quality-tools/quality-tools.routes';
import {
  workflowScopedPolicyRouter as approvalWorkflowScopedRouter,
  policyRouter as approvalPolicyRouter,
  instanceRouter as approvalInstanceRouter,
  ticketScopedInstanceRouter as approvalTicketScopedRouter,
} from './modules/approval/approval.routes';
import {
  workflowScopedPolicyRouter as slaWorkflowScopedRouter,
  policyRouter as slaPolicyRouter,
  thresholdRouter as slaThresholdRouter,
  timerRouter as slaTimerRouter,
  extensionRouter as slaExtensionRouter,
  ticketScopedSlaRouter,
} from './modules/sla/sla.routes';
import businessCalendarRoutes from './modules/business-calendar/business-calendar.routes';
import escalationRoutes from './modules/escalation/escalation.routes';
import notificationRoutes from './modules/notification/notification.routes';
import {
  workflowScopedBindingRouter as stageFormWorkflowScopedRouter,
  bindingRouter as stageFormBindingRouter,
  ticketScopedFormsRouter as stageFormTicketScopedRouter,
  ticketScopedSubmissionRouter as ticketScopedFormSubmissionRouter,
} from './modules/stage-form/stage-form.routes';
import { mountOpenApi } from './openapi';
import { prisma } from './lib/prisma';
import { asyncHandler } from './lib/asyncHandler';

export const buildApp = () => {
  const app = express();

  // Required for a truthful client IP in the audit trail when running behind
  // the Render/Netlify/nginx proxies — without it every entry records the
  // proxy's address.
  // TRUST_PROXY: 'true' (default, every hop trusted), 'false', or the number of
  // proxies in front of the API. Rate limiting counts by client address, so in
  // production this should be the real hop count, not 'true'.
  const trustProxy = env.TRUST_PROXY.trim().toLowerCase();
  app.set('trust proxy', trustProxy === 'true' ? true : trustProxy === 'false' ? false : /^\d+$/.test(trustProxy) ? Number(trustProxy) : env.TRUST_PROXY);

  // Request id, timing and the request log come first so that every request is
  // counted and logged, including ones refused further down.
  app.use(requestId);
  app.use(metricsMiddleware);
  app.use(requestLogger());

  app.use(helmet());
  // Support a comma-separated list of allowed origins. A bare '*' reflects any
  // origin (note: browsers reject a literal '*' when credentials are sent, so
  // `true` — which echoes the request origin — is used instead).
  const corsOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: corsOrigins.includes('*') ? true : corsOrigins,
      credentials: true,
    })
  );
  // Error reports from the web application. Ahead of the general JSON parser:
  // this route reads its own body, capped at 8 KB, behind its own rate limit.
  app.use('/api/client-errors', clientErrorRoutes);
  app.use(express.json({ limit: '15mb' })); // raised for DMS inline document uploads
  app.use(express.urlencoded({ extended: true }));

  // Opens the audit context for every request — mounted before the routers so
  // unauthenticated traffic (failed logins above all) still carries an IP,
  // user agent and correlation id. requireAuth stamps identity on afterwards.
  app.use(auditContext);
  // Liveness, readiness and metrics: outside /api and outside the rate limiter.
  app.use(healthRoutes);
  // General rate limit for the whole API (RATE_LIMIT_* in config/env.ts). The
  // sign-in endpoints carry a stricter one of their own (auth.routes.ts).
  app.use('/api', apiLimiter);
  // Module licensing and toggles: refuses the API of a module that is not
  // available. Ahead of every module's routes; which paths belong to which
  // module is in lib/modules/registry.ts.
  app.use('/api', moduleGate);

  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', timestamp: new Date().toISOString() });
    })
  );

  app.use('/api/public/coa', coaPublicRoutes); // LIMS 2.0 — public CoA QR verify (no auth) — must precede the '/api' catch-all
  app.use('/api/public/lms', lmsPublicRoutes);
  app.use('/api/public/calibration', calibrationPublicRouter); // Calibration — public label QR verify (no auth)
  app.use('/api/integrations/erp', erpRouter); // ERP interface — its own API key, no user session; must precede the '/api' catch-all
  app.use('/api/integrations/webhooks', webhookRouter); // outbound webhooks — endpoints and delivery log (admin)
  app.use('/api/integrations/instrument-import', instrumentImportRouter); // LIMS — results from an instrument file
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/departments', departmentRoutes);
  app.use('/api/sites', siteRoutes);
  app.use('/api/roles', roleRoutes);
  app.use('/api/permissions', permissionRoutes);
  app.use('/api/access', accessRoutes); // access-control analysis (who-can reverse lookup)
  app.use('/api/organization', organizationRoutes);
  app.use('/api/workflows', workflowRoutes);
  app.use('/api/workflow-lookups', workflowLookupRoutes);
  app.use('/api/tickets', ticketRoutes);
  app.use('/api/my-work', myWorkRouter);
  app.use('/api/records', recordLinkRoutes); // connected records across every module
  app.use('/api/forms', dynamicFormRoutes);
  app.use('/api/form-submissions', formSubmissionRoutes);
  app.use('/api', auditRoutes); // ISO standards + audit schedules
  app.use('/api', findingRoutes); // generic findings → child tickets (CAPA/Deviation)
  app.use('/api/dms', dmsRoutes); // controlled document management
  app.use('/api/training', trainingRoutes); // training & competency
  app.use('/api/lms', lmsRoutes); // LMS — learning management (courses, content)
  app.use('/api/lims', limsRoutes); // LIMS — lab registry (+ more)
  app.use('/api/calibration', calibrationRoutes); // Calibration & Measuring Equipment — independent module
  app.use('/api/samples', sampleRoutes); // LIMS — sample lifecycle
  app.use('/api/lims-master', limsMasterRoutes); // LIMS 2.0 — master data
  app.use('/api/test-definitions', testDefinitionRoutes); // LIMS 2.0 — test defs + panels
  app.use('/api/spec-versions', specVersionRoutes); // LIMS 2.0 — versioned specs
  app.use('/api/testing', sampleTestingRoutes); // LIMS 2.0 — tests, worklists, results, disposition
  app.use('/api/oos', oosRoutes); // LIMS 2.0 — OOS/OOT investigations
  app.use('/api/qc', qcRoutes); // LIMS 2.0 — QC (Levey-Jennings / Westgard)
  app.use('/api/stability', stabilityRoutes); // LIMS 2.0 — stability (ICH Q1A)
  app.use('/api/coa', coaRoutes); // LIMS 2.0 — certificate of analysis
  app.use('/api/lims-analytics', limsAnalyticsRoutes); // LIMS 2.0 — dashboard, TAT, workload, data-review
  app.use('/api/lab-inventory', labInventoryRoutes); // LIMS 3.0 — reagents, standards, solutions, columns, analyst authorisation
  app.use('/api/batches', batchRoutes); // LIMS 3.0 — batches (lots) of a product
  app.use('/api/batch-releases', batchReleaseRouter);
  app.use('/api/retained-samples', retainedSampleRouter);
  app.use('/api/calc-formulas', calcFormulaRouter);
  app.use('/api/monitoring', monitoringRouter);
  app.use('/api/equipment-logs', equipmentLogRouter);
  app.use('/api/audit-reviews', auditReviewRouter);
  app.use('/api/lims-reports', limsReportRouter);
  app.use('/api/lims-files', limsFileRouter);
  // Risk Management (QRM). All four routers share the /api/risk base; the more
  // specific literal prefixes (analytics, assessments, controls/libraries) are
  // mounted before the generic frameworks/registers/risks router.
  app.use('/api/risk', riskAnalyticsRoutes);  // /analytics/*
  app.use('/api/risk', riskAssessmentRoutes); // /assessments
  app.use('/api/risk', riskControlRoutes);    // /controls, /hazard-library, /control-library
  app.use('/api/risk', riskRoutes);           // /frameworks, /categories, /registers, /risks, /heatmap, /summary
  app.use('/api/complaints', complaintRoutes); // Market complaints: intake, investigation, reportability, closure, trending
  app.use('/api/recalls', recallRoutes);       // Product recall and mock recall: batches, distribution, reconciliation
  app.use('/api/supplier-quality', supplierQualityRoutes); // Supplier qualification: ASL, certificates, SCARs, scorecards
  app.use('/api/inspections', inspectionRoutes); // Regulatory inspections: request log, observations, response, commitments, readiness
  app.use('/api/quality-tools', qualityToolsRoutes); // Investigation, impact and effectiveness tools on CAPA / change / deviation tickets
  app.use('/api/nav-counts', navCountsRoutes); // sidebar notification badges (FQS-QK-UIUX-003 §4)
  app.use('/api/nav-groups', navGroupRoutes); // sidebar accordion grouping (docs/sidebar-module-grouping-plan.md)
  app.use('/api/modules', moduleRouter); // module availability and the on/off switches
  app.use('/api/license', licenseRouter); // product licence
  app.use('/api/dashboard', dashboardRoutes); // Quality Command Center — role-aware, org-scoped overview
  app.use('/api/search', searchRoutes); // global cross-module search (FQS-QK-UIUX-003 §4)

  // Phase 3 — Approval module. Mounted as four routers so we don't have to
  // collide path-namespaces with the existing workflow + ticket routers.
  app.use('/api/workflows', approvalWorkflowScopedRouter);   // /:id/approval-policies (LIST + POST)
  app.use('/api/approval-policies', approvalPolicyRouter);    // /:id (GET, PATCH, DELETE)
  app.use('/api/approvals', approvalInstanceRouter);          // /:instanceId (GET)
  app.use('/api/tickets', approvalTicketScopedRouter);        // /:id/approvals (GET)

  // Phase 3 — SLA module. Same multi-router pattern.
  app.use('/api/workflows', slaWorkflowScopedRouter);   // /:id/sla-policies (GET)
  app.use('/api/sla-policies', slaPolicyRouter);         // POST, /:id GET/PATCH/DELETE, /:id/thresholds POST
  app.use('/api/sla-thresholds', slaThresholdRouter);    // /:id DELETE
  app.use('/api/sla/timers', slaTimerRouter);            // GET, /:id/extend POST
  app.use('/api/sla/extensions', slaExtensionRouter);    // /:id/decide POST
  app.use('/api/tickets', ticketScopedSlaRouter);        // /:id/sla (GET)

  // Phase 3 — Business calendars admin.
  app.use('/api/business-calendars', businessCalendarRoutes);

  // Escalation matrix admin (per-department reassignment ladders).
  app.use('/api/escalation-rules', escalationRoutes);

  // Per-user notification feed (bell + panel).
  app.use('/api/notifications', notificationRoutes);

  // Phase 3.5 — StageFormBinding admin + ticket-scoped reads + workflow-bound
  // form submission. See docs/WORKFLOW_PHASE_3_5_PLAN.md §4.
  app.use('/api/workflows', stageFormWorkflowScopedRouter);  // /:id/stage-form-bindings
  app.use('/api/stage-form-bindings', stageFormBindingRouter); // /:id (GET/PATCH/DELETE)
  app.use('/api/tickets', stageFormTicketScopedRouter);       // /:id/stage-forms
  app.use('/api/tickets', ticketScopedFormSubmissionRouter);  // /:id/forms/:formId/submissions

  // OpenAPI / Swagger UI — public, mounted under /api so the Vite proxy serves
  // it through the frontend dev server too (http://localhost:3000/api/docs).
  app.use('/api', mountOpenApi());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
