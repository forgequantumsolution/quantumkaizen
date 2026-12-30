/**
 * BullMQ worker — separate Node entry point.
 *
 *   npm run worker
 *
 * Boots two BullMQ Workers:
 *   - `sla-sweep`         processes `check-sla-timers` jobs (cron: SLA_SWEEP_CRON)
 *   - `approval-deadline` processes `check-approval-deadlines` jobs (cron: APPROVAL_DEADLINE_CRON)
 *
 * At boot, the worker schedules **repeating** jobs against each queue using
 * BullMQ's `Queue.add(..., { repeat: { pattern } })` API. Repeat keys are
 * fixed strings so re-running the worker won't accumulate duplicates.
 *
 * Graceful behaviour when REDIS_URL is unset:
 *   - logs a clear message
 *   - exits with code 0 (so a `restart on failure` orchestrator doesn't loop)
 *
 * Graceful shutdown:
 *   - SIGINT / SIGTERM → close both Workers + both Queues + Redis → exit 0
 *
 * In production the worker runs as a separate Render service (or k8s Deployment),
 * NOT inside the API process. The API never touches Redis.
 */
import { Worker, type Job } from 'bullmq';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { runAsSystem } from '../lib/audit-context';
import { checkSlaTimers } from './sweeps/checkSlaTimers';
import { checkApprovalDeadlines } from './sweeps/checkApprovalDeadlines';
import {
  APPROVAL_DEADLINE_JOB,
  APPROVAL_DEADLINE_QUEUE,
  AUDIT_SCHEDULE_JOB,
  AUDIT_SCHEDULE_QUEUE,
  closeAll,
  getApprovalDeadlineQueue,
  getAuditScheduleQueue,
  getConnection,
  getSlaSweepQueue,
  SLA_SWEEP_JOB,
  SLA_SWEEP_QUEUE,
} from './queue';
import { spawnDueAudits } from './sweeps/spawnDueAudits';
import { flagOverdueReviews } from './sweeps/flagOverdueReviews';
import { applyDueEffectivity } from './sweeps/applyDueEffectivity';
import { flagExpiringCertifications } from './sweeps/flagExpiringCertifications';
import { flagDueStabilityPulls } from './sweeps/flagDueStabilityPulls';
import { refreshCalibrationStatus } from './sweeps/refreshCalibrationStatus';
import { flagExpiringSupplierCertificates } from './sweeps/flagExpiringSupplierCertificates';
import { flagInspectionCommitments } from './sweeps/flagInspectionCommitments';
import { runOjtSweep } from '../modules/lms/ojt-sweep.service';
import { runTrainingSweep } from '../modules/lms/training-sweep.service';
import { moduleActive } from '../lib/modules/state';
import { sendLicenseExpiryNotices } from '../lib/modules/expiry-notice';
import { flushAlerts, installProcessErrorHandlers, reportError } from '../lib/errorReporter';
import { startWorkerMetricsServer } from './worker-metrics';

const log = (msg: string, extra?: Record<string, unknown>) => {
  // eslint-disable-next-line no-console
  console.info(`[worker] ${msg}`, extra ? JSON.stringify(extra) : '');
};
const err = (msg: string, extra?: Record<string, unknown>) => {
  // eslint-disable-next-line no-console
  console.error(`[worker] ${msg}`, extra ? JSON.stringify(extra) : '');
};

installProcessErrorHandlers();

(async () => {
  const conn = getConnection();
  if (!conn) {
    log('REDIS_URL not set — worker not starting. Set REDIS_URL or use `npm run sla:sweep` for ad-hoc runs.');
    process.exit(0);
  }

  log(`booting; SLA cron=${env.SLA_SWEEP_CRON} approval cron=${env.APPROVAL_DEADLINE_CRON}`);

  // ── Schedule repeating jobs (idempotent — same `repeat.key` won't duplicate) ──
  const slaQueue = getSlaSweepQueue();
  const approvalQueue = getApprovalDeadlineQueue();
  const auditScheduleQueue = getAuditScheduleQueue();
  if (!slaQueue || !approvalQueue || !auditScheduleQueue) {
    err('Queue construction failed despite Redis connection present — bailing.');
    process.exit(1);
  }

  await slaQueue.add(
    SLA_SWEEP_JOB,
    {},
    {
      repeat: { pattern: env.SLA_SWEEP_CRON, key: 'sla-sweep-cron' },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  );
  await approvalQueue.add(
    APPROVAL_DEADLINE_JOB,
    {},
    {
      repeat: { pattern: env.APPROVAL_DEADLINE_CRON, key: 'approval-deadline-cron' },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  );
  await auditScheduleQueue.add(
    AUDIT_SCHEDULE_JOB,
    {},
    {
      repeat: { pattern: env.AUDIT_SCHEDULE_CRON, key: 'audit-schedule-cron' },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  );

  // ── Workers ──
  const slaWorker = new Worker(
    SLA_SWEEP_QUEUE,
    async (job: Job) => {
      log(`processing ${job.name} id=${job.id}`);
      // Unattended work still has to be attributable: without a context every
      // row the sweep touches would be audited as 'system' with no indication
      // of which job did it.
      return runAsSystem(`job:${SLA_SWEEP_QUEUE}`, () => checkSlaTimers());
    },
    { connection: conn, concurrency: 1 },
  );
  slaWorker.on('completed', (job, result) =>
    log(`sla job ${job.id} complete`, result as Record<string, unknown>),
  );
  slaWorker.on('failed', (job, e) => {
    err(`sla job ${job?.id} failed`, { error: e.message });
    reportError(e, { kind: 'job', job: SLA_SWEEP_QUEUE });
  });

  const approvalWorker = new Worker(
    APPROVAL_DEADLINE_QUEUE,
    async (job: Job) => {
      log(`processing ${job.name} id=${job.id}`);
      return runAsSystem(`job:${APPROVAL_DEADLINE_QUEUE}`, () => checkApprovalDeadlines());
    },
    { connection: conn, concurrency: 1 },
  );
  approvalWorker.on('completed', (job, result) =>
    log(`approval-deadline job ${job.id} complete`, result as Record<string, unknown>),
  );
  approvalWorker.on('failed', (job, e) => {
    err(`approval-deadline job ${job?.id} failed`, { error: e.message });
    reportError(e, { kind: 'job', job: APPROVAL_DEADLINE_QUEUE });
  });

  const auditScheduleWorker = new Worker(
    AUDIT_SCHEDULE_QUEUE,
    async (job: Job) => {
      log(`processing ${job.name} id=${job.id}`);
      return runAsSystem(`job:${AUDIT_SCHEDULE_QUEUE}`, async () => {
        // A sweep runs only while its module is fully available: an unlicensed,
        // switched-off or read-only module creates no new records.
        const when = async <T>(module: string, sweep: () => Promise<T>) => ((await moduleActive(module)) ? sweep() : ('skipped: module not available' as const));
        const result = (await moduleActive('audit')) ? await spawnDueAudits() : {};
        // Piggyback the DMS review + LIMS certification-expiry sweeps on the tick.
        const review = await when('dms', flagOverdueReviews);
        // Document versions whose scheduled effective date has come. A failure here must not stop the other sweeps.
        const effectivity = await when('dms', applyDueEffectivity).catch((e: Error) => `failed: ${e.message}`);
        const certs = await when('lims', flagExpiringCertifications);
        const stability = await when('lims.stability', flagDueStabilityPulls);
        // Calibration is an independent module but shares the daily tick.
        const calibration = await when('calibration', refreshCalibrationStatus);
        // Supplier certificate expiry notices (60 / 30 / 7 days). A failure here must not stop the other sweeps.
        const supplierCerts = await when('supplier', flagExpiringSupplierCertificates).catch((e: Error) => `failed: ${e.message}`);
        // Inspection commitment reminders to their owners (14 / 7 / 1 days, then while overdue). A failure here must not stop the other sweeps.
        const inspectionCommitments = await when('inspection', flagInspectionCommitments).catch((e: Error) => `failed: ${e.message}`);
        // On-the-job training: expire qualifications that have run out; expiry (60 / 30 / 7 days), overdue and acknowledgement notices. A failure here must not stop the other sweeps.
        const ojt = await when('lms', () => runOjtSweep()).catch((e: Error) => `failed: ${e.message}`);
        // Training: reminders, overdue and manager notices, re-certification, effectiveness checks. A failure here must not stop the other sweeps.
        const training = await when('lms', () => runTrainingSweep()).catch((e: Error) => `failed: ${e.message}`);
        // Licence expiry is a platform notice: it runs whatever the module states are.
        const licence = await sendLicenseExpiryNotices().catch((e: Error) => `failed: ${e.message}`);
        return { ...result, review, effectivity, certs, stability, calibration, supplierCerts, inspectionCommitments, ojt, training, licence };
      });
    },
    { connection: conn, concurrency: 1 },
  );
  auditScheduleWorker.on('completed', (job, result) =>
    log(`audit-schedule job ${job.id} complete`, result as Record<string, unknown>),
  );
  auditScheduleWorker.on('failed', (job, e) => {
    err(`audit-schedule job ${job?.id} failed`, { error: e.message });
    reportError(e, { kind: 'job', job: AUDIT_SCHEDULE_QUEUE });
  });

  // Optional metrics listener (WORKER_METRICS_PORT): the worker has no HTTP server otherwise.
  const metricsServer = startWorkerMetricsServer(log);

  log('workers running; press Ctrl+C to stop');

  // ── Graceful shutdown ──
  const shutdown = async (signal: string) => {
    log(`received ${signal}, shutting down…`);
    await slaWorker.close();
    await approvalWorker.close();
    await auditScheduleWorker.close();
    await closeAll();
    metricsServer?.close();
    await prisma.$disconnect();
    log('shutdown complete');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
})().catch((e) => {
  err('boot failed', { error: e instanceof Error ? e.message : String(e) });
  reportError(e, { kind: 'job', job: 'worker-boot' });
  void flushAlerts(2000).finally(() => process.exit(1));
});
