# Installation Qualification Protocol

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 05 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose

To show that the system is installed in the environment as specified: the right software version, the right database level, the required configuration, and the supporting services and procedures.

Run this protocol once for each environment that is qualified (validation and production). Repeat the tests named in docs/operations/release-and-upgrade.md, section 7, after each upgrade.

## 2. Scope and limits

The supplier provides the application as container images or as a build from source. The servers, network, TLS, database service, monitoring and backup storage are the customer's (or the hosting provider's) and are qualified under the customer's infrastructure procedures. This protocol checks only the points where the application depends on them.

No command in this protocol changes data. Queries are read-only.

## 3. Execution rules

1. Execute each step as written. Write what you observed in "Actual result"; do not write "as expected".
2. Mark each step Pass or Fail. A step passes only when the actual result equals the expected result.
3. Attach evidence (screenshot or export with date and time visible) for every step marked with a refusal or a signature, and for every failed step. Write the evidence reference in "Actual result".
4. Do not change an expected result. If you believe it is wrong, mark the step Fail and raise a deviation.
5. Each failed step gets a deviation number in the deviation log at the end. The test is closed only when the deviation is resolved or accepted.
6. Initial and date each step. Corrections: single line through, initials, date, reason.
7. Some tests carry a note "Expected to FAIL". These confirm a gap listed in KNOWN-GAPS.md. Execute them anyway: the result shows whether the gap is still present in the version under test.
8. Tests marked "In progress" or "PLACEHOLDER" describe functions that were not released when this protocol was written. Confirm or rewrite them against the released version, under document control, before execution.
9. Steps that use a REST client replay a request the screen sends, with the session token of another test account. The refusal code is in the response body at `error.details.code`.
10. Tests marked TEST ENVIRONMENT or VALIDATION ENVIRONMENT must never be run on production.

## 4. Execution record

| | |
|---|---|
| Environment name and address | |
| Software release and commit id | |
| Database name and server | |
| Browser and version | |
| Execution start date | |
| Execution end date | |

| Tester (name) | Initials | Signature | Test account(s) used |
|---|---|---|---|
| | | | |
| | | | |
| | | | |

## 5. Test cases

### IQ-01 Record the environment

**Requirements:** URS-SEC-004

**Prerequisites:** Access to the servers of the environment being qualified.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record for each server: host name, operating system and version, CPU, memory, disk. | Values recorded and equal to or above the customer's approved infrastructure specification. |  |  |  |
| 2 | Record the versions of Docker (if used), Node.js and PostgreSQL (`node --version`, `psql --version` or `SELECT version();`). | Node.js major version 20; PostgreSQL major version 16 (the versions the supplier builds and tests with: backend/Dockerfile, docker-compose.prod.yml). Any other version is a deviation. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-02 Identify the installed software version

**Requirements:** URS-SEC-004

**Prerequisites:** Release notes for the release being installed.

**Note:** The supplier has not yet published a versioned release (KG-074). Until it does, record the commit id and treat the absence of a release version as a deviation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record the release version and git commit id from the release notes. | Recorded. |  |  |  |
| 2 | Record the image tags (or commit id of the build) actually running for the API, worker and web application (`docker inspect` or the deployment record). | Tags / commit id equal those in the release notes for all three components. |  |  |  |
| 3 | Record the SHA-256 digest of each image or build archive. | Digests equal those in the release notes. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-03 Database schema is at the released level

**Requirements:** URS-BKP-001

**Prerequisites:** Shell access to the API container or host. Run on the environment being qualified only.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Run `npx prisma migrate status --schema prisma/schema.prisma` in the API container. | "Database schema is up to date". No pending and no failed migration. |  |  |  |
| 2 | Record the name of the last applied migration. | Equals the last migration named in the release notes. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-04 Audit trail protection is installed in the database

**Requirements:** URS-ATR-003, URS-ESG-003

**Prerequisites:** Database read access with a query tool.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Run: `SELECT tgname, tgrelid::regclass AS table_name, tgenabled FROM pg_trigger WHERE tgname LIKE '%append_only';` | Three rows: `AuditTrailEntry_append_only`, `ESignature_append_only`, `AuditTrailReview_append_only`, each with `tgenabled` = `O` (enabled). |  |  |  |
| 2 | Run: `SELECT proname FROM pg_proc WHERE proname IN ('qk_audit_immutable', 'qk_audit_seal_or_immutable');` | Both functions are listed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-05 Mandatory configuration

**Requirements:** URS-SEC-004, URS-SEC-002

**Prerequisites:** Read access to the environment configuration of the API (values of secrets are not to be copied into this record).

**Note:** The server accepts a 16-character `JWT_SECRET` and a `*` origin (KG-061); this test sets the stricter requirement.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Confirm `NODE_ENV` = `production`. | Yes. |  |  |  |
| 2 | Confirm `JWT_SECRET` is set, is at least 32 random characters, and is unique to this environment (record only its length). | Length 32 or more. Not the value used in any other environment. |  |  |  |
| 3 | Confirm `CORS_ORIGIN` is the address of the web application and does not contain `*`. | Exact web address(es) only. |  |  |  |
| 4 | Confirm `ALLOW_SELF_REGISTRATION` is unset or `false`. | Unset or `false`. |  |  |  |
| 5 | Confirm `DATABASE_URL` points to the database of this environment and uses a database account that is not a superuser. | Correct database; account is not a superuser (`SELECT rolsuper FROM pg_roles WHERE rolname = current_user;` returns `f`). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-06 Sign-in security configuration

**Requirements:** URS-ACC-004, URS-ACC-005, URS-ACC-013, URS-ACC-014, URS-SEC-003

**Prerequisites:** As IQ-05.

**Note:** Feature is In progress (see KG-010, KG-012, KG-013). Confirm this script against the released version before execution. The supplied `render.yaml` sets `JWT_EXPIRES_IN` to 7 days; that value fails this test.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`, `PASSWORD_MAX_AGE_DAYS`. | Equal to the customer's password SOP. `PASSWORD_MAX_AGE_DAYS` is not 0 unless the SOP says passwords do not expire. |  |  |  |
| 2 | Record `JWT_EXPIRES_IN`, `SESSION_IDLE_TIMEOUT_MINUTES`, `SESSION_IDLE_WARNING_SECONDS`. | Equal to the customer's session SOP. `JWT_EXPIRES_IN` is not longer than one working day. |  |  |  |
| 3 | Record `MFA_REQUIRED`, and confirm `MFA_ENCRYPTION_KEY` is set (length only) if MFA is to be used. | As decided in the validation plan; key length 32 or more. |  |  |  |
| 4 | Record `TRUST_PROXY`, `RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`. | `TRUST_PROXY` equals the number of reverse proxies in front of the API (not `true`). Rate limiting enabled. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-07 Licence configuration and installed licence

**Requirements:** URS-LIC-001, URS-LIC-002, URS-LIC-003

**Prerequisites:** TA-ADMIN account. Licence file received from the supplier for this installation.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Confirm `LICENSE_REQUIRED` is `true` or unset with `NODE_ENV=production`, and `LICENSE_PUBLIC_KEY` is unset. | As stated. |  |  |  |
| 2 | Open Settings > Modules and licence (`/settings?section=modules`). Record the Deployment id. | A deployment id is shown. It equals the id the licence was ordered for. |  |  |  |
| 3 | Record the licence panel: status tag, "Licensed to", installed date and by whom, grace period. | Tag "Licensed". Customer name correct. |  |  |  |
| 4 | Record, for every module in the Modules table, the Licence column and the on/off state. | Equals the validated module configuration listed in the validation plan, section 5. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-08 Health checks

**Requirements:** URS-SEC-005

**Prerequisites:** Network access to the API.

**Note:** Feature is In progress (see KG-062). Confirm this script against the released version before execution. The older `GET /health` endpoint also answers 200 when the database is reachable.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Request `GET /health/live`. | HTTP 200, body `status: ok`. |  |  |  |
| 2 | Request `GET /health/ready`. | HTTP 200, body `status: ok`, `checks.database: ok`. |  |  |  |
| 3 | Request `GET /metrics` without a token. | HTTP 404 if `METRICS_TOKEN` is not set; HTTP 401 if it is set. |  |  |  |
| 4 | Confirm the customer's monitoring polls `/health/ready` and raises an alert on failure. Record the monitoring tool and alert recipient. | Recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-09 Background worker and Redis

**Requirements:** URS-QMS-011, URS-QMS-013, URS-AUD-007, URS-DMS-007, URS-CAL-005, URS-CAL-015

**Prerequisites:** Shell access.

**Note:** Without the worker none of the scheduled functions run and the application does not report it (KG-105).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Confirm `REDIS_URL` is set for the worker and the worker process is running. | Worker running. Its log does not contain the message that Redis is not configured. |  |  |  |
| 2 | Record `SLA_SWEEP_CRON`, `APPROVAL_DEADLINE_CRON`, `AUDIT_SCHEDULE_CRON`. | Recorded; equal to the supplier defaults (every 15 minutes, every 30 minutes, daily 01:00) or the customer's approved values. |  |  |  |
| 3 | Confirm the customer's monitoring raises an alert when the worker process stops. | Recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-10 Encryption in transit

**Requirements:** URS-SEC-001

**Prerequisites:** A browser on the user network.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open the web application address with `http://`. | Redirected to `https://` or refused. |  |  |  |
| 2 | Open with `https://` and inspect the certificate. | Valid certificate issued to the customer's host name, TLS 1.2 or higher. |  |  |  |
| 3 | Confirm ports 4000 and 8080 of the application host are not reachable from the user network except through the TLS proxy. | Not reachable. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-11 Default administrator password changed; no shared accounts

**Requirements:** URS-ACC-001, URS-ACC-002

**Prerequisites:** TA-ADMIN.

**Note:** The seed creates this account with a fixed password and does not force a change (KG-016).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Attempt to sign in as the seeded administrator account (named in the supplier's installation instructions) with the password from the supplier's installation instructions. | Sign-in refused ("Invalid credentials"), or the account is deactivated. |  |  |  |
| 2 | In Settings > User Management list all active users. | Every active account belongs to one named person. No generic or shared account. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-12 No demonstration data

**Requirements:** URS-SEC-004

**Prerequisites:** TA-ADMIN. Database read access.

**Note:** KG-075.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Run: `SELECT count(*) FROM "Ticket" WHERE "uniqueId" LIKE 'DEMO-%';` | 0. |  |  |  |
| 2 | Use the global search for `DEMO-` and `SMOKE`. | No result. |  |  |  |
| 3 | Confirm from the installation record that no `db:seed:*-data` or `db:seed:*-dashboard` script was run. | Confirmed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-13 Backup installed and scheduled

**Requirements:** URS-BKP-001, URS-BKP-002, URS-BKP-003, URS-BKP-007

**Prerequisites:** Shell access to the backup host.

**Note:** KG-080.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Confirm `scripts/backup.sh` and `scripts/restore.sh` are installed, executable only by the backup account, and that `pg_dump --version` major version is equal to or higher than the database server. | As stated. |  |  |  |
| 2 | Record the schedule (cron or scheduler entry), `BACKUP_DIR`, `BACKUP_RETENTION_DAYS` and the off-site copy mechanism. | Equal to the values in the completed form of docs/operations/backup-and-restore.md, section 2. |  |  |  |
| 3 | Confirm the newest backup set exists and `sha256sum -c` (or `shasum -a 256 -c`) of its `.sha256` file passes. | Backup of the last scheduled run exists; checksum OK. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-14 Time synchronisation

**Requirements:** URS-SEC-010, URS-ATR-002

**Prerequisites:** Shell access.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | On each server confirm time synchronisation is active (`timedatectl` or `chronyc tracking`). | Synchronised to the customer's approved time source. |  |  |  |
| 2 | Compare server time with a reference clock. | Difference below the customer's limit (suggested: 5 seconds). |  |  |  |
| 3 | Record `AUDIT_REPORT_TZ` and the organisation time zone in Settings > Organization Profile. | Equal to the site time zone. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### IQ-15 Supporting documents available

**Requirements:** URS-BKP-004

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Confirm the following are approved and available to users: user access SOP, password and electronic-signature SOP, backup and restore SOP, audit-trail review SOP, change control SOP covering this system, incident SOP, business continuity plan. | All listed with document number and version. |  |  |  |
| 2 | Confirm each user of electronic signatures has signed the declaration that their electronic signature is the legally binding equivalent of their handwritten signature (21 CFR 11.100(c)). | Declarations on file. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6. Summary of results

| Test | Title | Steps | Result (Pass / Fail) | Deviation no. | Tester / date |
|---|---|---|---|---|---|
| IQ-01 | Record the environment | 2 |  |  |  |
| IQ-02 | Identify the installed software version | 3 |  |  |  |
| IQ-03 | Database schema is at the released level | 2 |  |  |  |
| IQ-04 | Audit trail protection is installed in the database | 2 |  |  |  |
| IQ-05 | Mandatory configuration | 5 |  |  |  |
| IQ-06 | Sign-in security configuration | 4 |  |  |  |
| IQ-07 | Licence configuration and installed licence | 4 |  |  |  |
| IQ-08 | Health checks | 4 |  |  |  |
| IQ-09 | Background worker and Redis | 3 |  |  |  |
| IQ-10 | Encryption in transit | 3 |  |  |  |
| IQ-11 | Default administrator password changed; no shared accounts | 2 |  |  |  |
| IQ-12 | No demonstration data | 3 |  |  |  |
| IQ-13 | Backup installed and scheduled | 3 |  |  |  |
| IQ-14 | Time synchronisation | 3 |  |  |  |
| IQ-15 | Supporting documents available | 2 |  |  |  |

## 7. Deviation log

| Deviation no. | Test and step | Description | Impact assessment | Resolution | Closed by / date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

## 8. Conclusion

The installation qualification is complete when every test has a result, every deviation is closed or accepted with a documented reason, and the statement below is signed.

Number of tests executed: ______ Passed: ______ Failed: ______ Open deviations: ______

Conclusion (acceptable / not acceptable, with reason): ________________________________________________

| Role | Name | Signature | Date |
|---|---|---|---|
| Test lead | | | |
| System owner | | | |
| Quality assurance | | | |
