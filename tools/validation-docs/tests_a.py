# Platform tests: IQ, OQ for ACC / ATR / ESG / LIC / SEC / BKP, and PQ.
T = []
def t(tid, title, urs, pre, steps, note=''):
    T.append(dict(id=tid, title=title, urs=[f'URS-{x}' for x in urs], pre=pre, steps=steps, note=note))

GAP = 'Expected to FAIL at the time of writing (known gap {}). Record the actual result and raise a deviation; do not change the expected result.'
DRAFT = 'Feature is In progress (see {}). Confirm this script against the released version before execution.'

# ═════════════ IQ ═════════════
t('IQ-01', 'Record the environment', ['SEC-004'], 'Access to the servers of the environment being qualified.', [
    ('Record for each server: host name, operating system and version, CPU, memory, disk.', 'Values recorded and equal to or above the customer\'s approved infrastructure specification.'),
    ('Record the versions of Docker (if used), Node.js and PostgreSQL (`node --version`, `psql --version` or `SELECT version();`).', 'Node.js major version 20; PostgreSQL major version 16 (the versions the supplier builds and tests with: backend/Dockerfile, docker-compose.prod.yml). Any other version is a deviation.'),
])
t('IQ-02', 'Identify the installed software version', ['SEC-004'], 'Release notes for the release being installed.', [
    ('Record the release version and git commit id from the release notes.', 'Recorded.'),
    ('Record the image tags (or commit id of the build) actually running for the API, worker and web application (`docker inspect` or the deployment record).', 'Tags / commit id equal those in the release notes for all three components.'),
    ('Record the SHA-256 digest of each image or build archive.', 'Digests equal those in the release notes.'),
], 'The supplier has not yet published a versioned release (KG-074). Until it does, record the commit id and treat the absence of a release version as a deviation.')
t('IQ-03', 'Database schema is at the released level', ['BKP-001'], 'Shell access to the API container or host. Run on the environment being qualified only.', [
    ('Run `npx prisma migrate status --schema prisma/schema.prisma` in the API container.', '"Database schema is up to date". No pending and no failed migration.'),
    ('Record the name of the last applied migration.', 'Equals the last migration named in the release notes.'),
])
t('IQ-04', 'Audit trail protection is installed in the database', ['ATR-003', 'ESG-003'], 'Database read access with a query tool.', [
    ('Run: `SELECT tgname, tgrelid::regclass AS table_name, tgenabled FROM pg_trigger WHERE tgname LIKE \'%append_only\';`', 'Three rows: `AuditTrailEntry_append_only`, `ESignature_append_only`, `AuditTrailReview_append_only`, each with `tgenabled` = `O` (enabled).'),
    ('Run: `SELECT proname FROM pg_proc WHERE proname IN (\'qk_audit_immutable\', \'qk_audit_seal_or_immutable\');`', 'Both functions are listed.'),
])
t('IQ-05', 'Mandatory configuration', ['SEC-004', 'SEC-002'], 'Read access to the environment configuration of the API (values of secrets are not to be copied into this record).', [
    ('Confirm `NODE_ENV` = `production`.', 'Yes.'),
    ('Confirm `JWT_SECRET` is set, is at least 32 random characters, and is unique to this environment (record only its length).', 'Length 32 or more. Not the value used in any other environment.'),
    ('Confirm `CORS_ORIGIN` is the address of the web application and does not contain `*`.', 'Exact web address(es) only.'),
    ('Confirm `ALLOW_SELF_REGISTRATION` is unset or `false`.', 'Unset or `false`.'),
    ('Confirm `DATABASE_URL` points to the database of this environment and uses a database account that is not a superuser.', 'Correct database; account is not a superuser (`SELECT rolsuper FROM pg_roles WHERE rolname = current_user;` returns `f`).'),
], 'The server accepts a 16-character `JWT_SECRET` and a `*` origin (KG-061); this test sets the stricter requirement.')
t('IQ-06', 'Sign-in security configuration', ['ACC-004', 'ACC-005', 'ACC-013', 'ACC-014', 'SEC-003'], 'As IQ-05.', [
    ('Record `LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`, `PASSWORD_MAX_AGE_DAYS`.', 'Equal to the customer\'s password SOP. `PASSWORD_MAX_AGE_DAYS` is not 0 unless the SOP says passwords do not expire.'),
    ('Record `JWT_EXPIRES_IN`, `SESSION_IDLE_TIMEOUT_MINUTES`, `SESSION_IDLE_WARNING_SECONDS`.', 'Equal to the customer\'s session SOP. `JWT_EXPIRES_IN` is not longer than one working day.'),
    ('Record `MFA_REQUIRED`, and confirm `MFA_ENCRYPTION_KEY` is set (length only) if MFA is to be used.', 'As decided in the validation plan; key length 32 or more.'),
    ('Record `TRUST_PROXY`, `RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`.', '`TRUST_PROXY` equals the number of reverse proxies in front of the API (not `true`). Rate limiting enabled.'),
], DRAFT.format('KG-010, KG-012, KG-013') + ' The supplied `render.yaml` sets `JWT_EXPIRES_IN` to 7 days; that value fails this test.')
t('IQ-07', 'Licence configuration and installed licence', ['LIC-001', 'LIC-002', 'LIC-003'], 'TA-ADMIN account. Licence file received from the supplier for this installation.', [
    ('Confirm `LICENSE_REQUIRED` is `true` or unset with `NODE_ENV=production`, and `LICENSE_PUBLIC_KEY` is unset.', 'As stated.'),
    ('Open Settings > Modules and licence (`/settings?section=modules`). Record the Deployment id.', 'A deployment id is shown. It equals the id the licence was ordered for.'),
    ('Record the licence panel: status tag, "Licensed to", installed date and by whom, grace period.', 'Tag "Licensed". Customer name correct.'),
    ('Record, for every module in the Modules table, the Licence column and the on/off state.', 'Equals the validated module configuration listed in the validation plan, section 5.'),
], DRAFT.format('KG-001'))
t('IQ-08', 'Health checks', ['SEC-005'], 'Network access to the API.', [
    ('Request `GET /health/live`.', 'HTTP 200, body `status: ok`.'),
    ('Request `GET /health/ready`.', 'HTTP 200, body `status: ok`, `checks.database: ok`.'),
    ('Request `GET /metrics` without a token.', 'HTTP 404 if `METRICS_TOKEN` is not set; HTTP 401 if it is set.'),
    ('Confirm the customer\'s monitoring polls `/health/ready` and raises an alert on failure. Record the monitoring tool and alert recipient.', 'Recorded.'),
], DRAFT.format('KG-062') + ' The older `GET /health` endpoint also answers 200 when the database is reachable.')
t('IQ-09', 'Background worker and Redis', ['QMS-011', 'QMS-013', 'AUD-007', 'DMS-007', 'CAL-005', 'CAL-015'], 'Shell access.', [
    ('Confirm `REDIS_URL` is set for the worker and the worker process is running.', 'Worker running. Its log does not contain the message that Redis is not configured.'),
    ('Record `SLA_SWEEP_CRON`, `APPROVAL_DEADLINE_CRON`, `AUDIT_SCHEDULE_CRON`.', 'Recorded; equal to the supplier defaults (every 15 minutes, every 30 minutes, daily 01:00) or the customer\'s approved values.'),
    ('Confirm the customer\'s monitoring raises an alert when the worker process stops.', 'Recorded.'),
], 'Without the worker none of the scheduled functions run and the application does not report it (KG-105).')
t('IQ-10', 'Encryption in transit', ['SEC-001'], 'A browser on the user network.', [
    ('Open the web application address with `http://`.', 'Redirected to `https://` or refused.'),
    ('Open with `https://` and inspect the certificate.', 'Valid certificate issued to the customer\'s host name, TLS 1.2 or higher.'),
    ('Confirm ports 4000 and 8080 of the application host are not reachable from the user network except through the TLS proxy.', 'Not reachable.'),
])
t('IQ-11', 'Default administrator password changed; no shared accounts', ['ACC-001', 'ACC-002'], 'TA-ADMIN.', [
    ('Attempt to sign in as the seeded administrator account (named in the supplier\'s installation instructions) with the password from the supplier\'s installation instructions.', 'Sign-in refused ("Invalid credentials"), or the account is deactivated.'),
    ('In Settings > User Management list all active users.', 'Every active account belongs to one named person. No generic or shared account.'),
], 'The seed creates this account with a fixed password and does not force a change (KG-016).')
t('IQ-12', 'No demonstration data', ['SEC-004'], 'TA-ADMIN. Database read access.', [
    ('Run: `SELECT count(*) FROM "Ticket" WHERE "uniqueId" LIKE \'DEMO-%\';`', '0.'),
    ('Use the global search for `DEMO-` and `SMOKE`.', 'No result.'),
    ('Confirm from the installation record that no `db:seed:*-data` or `db:seed:*-dashboard` script was run.', 'Confirmed.'),
], 'KG-075.')
t('IQ-13', 'Backup installed and scheduled', ['BKP-001', 'BKP-002', 'BKP-003', 'BKP-007'], 'Shell access to the backup host.', [
    ('Confirm `scripts/backup.sh` and `scripts/restore.sh` are installed, executable only by the backup account, and that `pg_dump --version` major version is equal to or higher than the database server.', 'As stated.'),
    ('Record the schedule (cron or scheduler entry), `BACKUP_DIR`, `BACKUP_RETENTION_DAYS` and the off-site copy mechanism.', 'Equal to the values in the completed form of docs/operations/backup-and-restore.md, section 2.'),
    ('Confirm the newest backup set exists and `sha256sum -c` (or `shasum -a 256 -c`) of its `.sha256` file passes.', 'Backup of the last scheduled run exists; checksum OK.'),
], 'KG-080.')
t('IQ-14', 'Time synchronisation', ['SEC-010', 'ATR-002'], 'Shell access.', [
    ('On each server confirm time synchronisation is active (`timedatectl` or `chronyc tracking`).', 'Synchronised to the customer\'s approved time source.'),
    ('Compare server time with a reference clock.', 'Difference below the customer\'s limit (suggested: 5 seconds).'),
    ('Record `AUDIT_REPORT_TZ` and the organisation time zone in Settings > Organization Profile.', 'Equal to the site time zone.'),
])
t('IQ-15', 'Supporting documents available', ['BKP-004'], '—', [
    ('Confirm the following are approved and available to users: user access SOP, password and electronic-signature SOP, backup and restore SOP, audit-trail review SOP, change control SOP covering this system, incident SOP, business continuity plan.', 'All listed with document number and version.'),
    ('Confirm each user of electronic signatures has signed the declaration that their electronic signature is the legally binding equivalent of their handwritten signature (21 CFR 11.100(c)).', 'Declarations on file.'),
])

# ═════════════ OQ: ACC ═════════════
t('OQ-ACC-01', 'Sign-in with valid and invalid credentials', ['ACC-002', 'ATR-005'], 'TA-USER-A exists and is active.', [
    ('On `/login` enter TA-USER-A\'s e-mail and a wrong password.', 'Refused with "Invalid credentials". The message does not say whether the e-mail exists.'),
    ('Enter an e-mail that has no account, any password.', 'Same message as step 1.'),
    ('Enter TA-USER-A\'s e-mail and correct password.', 'Signed in; the dashboard opens.'),
    ('As TA-ADMIN open Audit Trail (`/admin/audit-trail`), filter module SECURITY.', 'Two LOGIN_FAILED entries (reasons "Incorrect password" and "No account for this address") and one LOGIN entry for TA-USER-A, each with time and IP address. No password appears anywhere.'),
])
t('OQ-ACC-02', 'Account lock after repeated wrong passwords', ['ACC-004', 'ATR-005'], '`LOGIN_MAX_ATTEMPTS` = N and `LOGIN_LOCK_MINUTES` = M recorded in IQ-06. TA-USER-B not locked.', [
    ('Enter a wrong password for TA-USER-B N times.', 'Each attempt refused with "Invalid credentials".'),
    ('Enter the correct password.', 'Refused with HTTP 423 and a message that the account is locked, stating the minutes remaining.'),
    ('Check the audit trail (SECURITY).', 'The Nth failed entry has the reason "Incorrect password — account locked for M minutes"; the attempt in step 2 has the reason "Account is locked".'),
    ('Wait M minutes and sign in with the correct password.', 'Signed in.'),
])
t('OQ-ACC-03', 'Password rule', ['ACC-003'], 'TA-ADMIN.', [
    ('In Settings > User Management create a user with the password `Short1!`.', 'Refused: at least 10 characters.'),
    ('Try `alllowercase1!`, `ALLUPPERCASE1!`, `NoDigitsHere!!`, `NoSymbol12345`.', 'Each refused: needs upper-case, lower-case, digit and symbol.'),
    ('Try `Valid-Pass-2026`.', 'Accepted.'),
])
t('OQ-ACC-04', 'Password expiry', ['ACC-005'], 'A test environment where `PASSWORD_MAX_AGE_DAYS` can be set to 1 and a user whose password is older than 1 day.', [
    ('Sign in as that user with the correct password.', 'Refused with HTTP 403 and code `PASSWORD_EXPIRED`; the sign-in page offers to set a new password.'),
    ('Set a new password equal to the current one.', 'Refused: the new password must differ.'),
    ('Set a valid new password, then sign in with it.', 'Signed in. The audit trail has an entry for the user with field "password", value "changed (expired)".'),
])
t('OQ-ACC-05', 'Unique user identity', ['ACC-001', 'ACC-010'], 'TA-ADMIN. A deactivated test user D exists.', [
    ('Create a new user with the e-mail of TA-USER-A.', 'Refused (already in use).'),
    ('Create a new user with the e-mail of the deactivated user D.', 'Refused.'),
    ('Create a new user with the employee id of TA-USER-A.', 'Refused.'),
])
t('OQ-ACC-06', 'Deactivated user', ['ACC-010'], 'TA-USER-B signed in on a second browser.', [
    ('As TA-ADMIN deactivate TA-USER-B (Settings > User Management).', 'User shown as inactive. The user still exists in the list; no delete option removes it.'),
    ('In a third browser try to sign in as TA-USER-B.', 'Refused with "Invalid credentials"; LOGIN_FAILED entry with reason "Account is deactivated".'),
    ('In the second browser (session opened before deactivation) open any record.', 'Refused: the session no longer works.'),
    ('Reactivate TA-USER-B.', 'User can sign in again.'),
], GAP.format('KG-013') + ' Applies to step 3: record how long the open session keeps working.')
t('OQ-ACC-07', 'Permission enforced on the server (negative)', ['ACC-008', 'ACC-009'], 'TA-READ (read permissions only) and TA-NONE (no permissions). REST client.', [
    ('Sign in as TA-READ. Open Laboratory > Samples, Documents, Calibration > Instruments.', 'Lists open. No create, edit, approve or delete control is shown.'),
    ('With TA-READ\'s token send `POST /api/samples` with a valid body (copied from a request made by TA-USER-A).', 'HTTP 403, message "Missing required permission: sample.create". No sample created.'),
    ('With TA-READ\'s token send `POST /api/dms/documents`, `POST /api/calibration/instruments`, `POST /api/risk/registers` (valid bodies).', 'Each HTTP 403 naming the missing permission. Nothing created.'),
    ('Sign in as TA-NONE.', 'Signed in; no module appears in the menu.'),
    ('With TA-NONE\'s token send `GET /api/samples`, `GET /api/dms/documents`, `GET /api/users`, `GET /api/audit-trail`.', 'Each HTTP 403.'),
    ('Send `GET /api/samples` with no token and with an altered token.', 'HTTP 401 both times.'),
])
t('OQ-ACC-08', 'Functions that need sign-in only (negative)', ['ACC-008'], 'TA-NONE. Records exist in several modules.', [
    ('With TA-NONE\'s token send `GET /api/search?q=<text that matches a document title and a sample number>`.', 'HTTP 403, or an empty result. No record of a module TA-NONE cannot read is returned.'),
    ('With TA-NONE\'s token send `GET /api/dashboard/overview`.', 'No figures of modules TA-NONE cannot read.'),
    ('With TA-NONE\'s token send `GET /api/users/directory`.', 'HTTP 403.'),
], GAP.format('KG-018') + ' Applies to steps 1 and 3.')
t('OQ-ACC-09', 'Deny overrides grant', ['ACC-007'], 'TA-USER-A has `document.create` through role OQ_FULL.', [
    ('As TA-ADMIN open Settings > Access Control, select TA-USER-A, and add a DENY for `document.create`.', 'Saved. The matrix shows the permission as denied with its source.'),
    ('Within one minute, as TA-USER-A open Documents.', 'The "new document" control is not shown. `POST /api/dms/documents` returns 403.'),
    ('As TA-ADMIN check the audit trail for the user.', 'An entry shows the permission set before and after, with TA-ADMIN as actor.'),
    ('Remove the DENY.', 'TA-USER-A can create documents again within one minute.'),
])
t('OQ-ACC-10', 'Per-workflow-type access to quality events', ['ACC-017'], 'Two workflow types exist, e.g. CAPA and Deviation, each with an active workflow. Role OQ_CAPA_ONLY holds only the five `wf_type` permissions of CAPA; TA-USER-C has that role.', [
    ('As TA-USER-C open the menu.', 'CAPA is listed; Deviation is not.'),
    ('Open `/tickets`.', 'Only CAPA records are listed.'),
    ('With TA-USER-C\'s token send `POST /api/tickets` with the Deviation workflow id.', 'HTTP 403 naming the missing `wf_type.<id>.create` permission.'),
    ('With TA-USER-C\'s token send `GET /api/tickets/<id of a Deviation record>`.', 'HTTP 403.'),
])
t('OQ-ACC-11', 'Site restriction', ['ACC-011'], 'Two sites. TA-SITE2 is assigned to site 2 and does not hold `site.view_all`. Quality-event records exist at both sites.', [
    ('As TA-SITE2 open `/tickets`.', 'Only records of site 2 are listed. The site selector offers only site 2.'),
    ('With TA-SITE2\'s token request the ticket list with the id of site 1 as the site filter.', 'Records of site 2 only (the filter cannot widen access).'),
    ('As TA-SITE2 open Calibration > Instruments and Risk > Risks.', 'Only records of site 2 are listed.'),
], GAP.format('KG-021') + ' Applies to step 3.')
t('OQ-ACC-12', 'Who holds a permission; access matrix export', ['ACC-012'], 'TA-ADMIN.', [
    ('Request `GET /api/access/who-can/coa.issue` (or use the Access Control screen).', 'Lists the roles, departments and individually granted users that hold the permission.'),
    ('In Settings > Access Control export the matrix.', 'A CSV file downloads listing roles/users against permissions.'),
    ('Compare the export for TA-USER-A and TA-READ with their configured roles.', 'Equal.'),
], 'The list does not subtract per-user deny entries (KG-019). Test with a user who has a deny and record the result.')
t('OQ-ACC-13', 'Self-registration is closed', ['ACC-016'], 'REST client.', [
    ('Send `POST /api/auth/register` with a new e-mail, name and a valid password.', 'HTTP 403, "Sign-up is closed. Ask an administrator to create your account." No user created.'),
])
t('OQ-ACC-14', 'Session idle timeout and maximum length', ['ACC-013'], '`SESSION_IDLE_TIMEOUT_MINUTES` = I (IQ-06). For the test I may be set to a short value on the test environment.', [
    ('Sign in as TA-USER-A and leave the browser untouched for I minutes.', 'A warning is shown before the end; then the user is signed out and the sign-in page is shown.'),
    ('Copy the token at sign-in; after I minutes without any request send `GET /api/auth/me` with it.', 'HTTP 401.'),
    ('Work continuously for longer than I minutes.', 'Session stays open.'),
    ('Record the result of `GET /api/auth/session-policy`.', '`idleTimeoutMinutes` = I.'),
], DRAFT.format('KG-013'))
t('OQ-ACC-15', 'Multi-factor authentication', ['ACC-014', 'ATR-005'], 'TA-USER-A, an authenticator app.', [
    ('As TA-USER-A open Profile > Sign-in security, enter the password, scan the code, enter the 6-digit code, choose "Switch on MFA". Save the recovery codes.', 'MFA shown as on. Recovery codes displayed once.'),
    ('Sign out. Sign in with e-mail and password.', 'A code is asked for; no access before it is entered.'),
    ('Enter a wrong code.', 'Refused. Audit trail has a failed-code entry.'),
    ('Enter the current code.', 'Signed in.'),
    ('Sign out and sign in using a recovery code; then try the same recovery code again.', 'First use accepted; second use refused.'),
    ('As TA-ADMIN remove MFA from TA-USER-A (`DELETE /api/auth/mfa/users/<id>`), then as TA-READ try the same call.', 'TA-ADMIN: done and recorded in the audit trail. TA-READ: HTTP 403.'),
], DRAFT.format('KG-010'))
t('OQ-ACC-16', 'Sign-out', ['ACC-018'], 'TA-USER-A signed in; token copied.', [
    ('Choose sign out.', 'Sign-in page shown.'),
    ('Send `GET /api/auth/me` with the copied token.', 'HTTP 401.'),
], GAP.format('KG-013'))

# ═════════════ OQ: ATR ═════════════
t('OQ-ATR-01', 'Create, change and soft delete are recorded', ['ATR-001', 'ATR-002'], 'TA-USER-A. Audit Trail screen as TA-ADMIN.', [
    ('As TA-USER-A create a laboratory product (Laboratory > Configuration > Products, `/lims/products`).', 'Audit trail has a CREATE entry for the product with TA-USER-A\'s name, time and module LIMS.'),
    ('Change the product name.', 'UPDATE entry with field, old value and new value.'),
    ('Open the entry detail.', 'Shows user name, employee id, role, department, session id, IP address, request id, time with zone.'),
    ('Delete the product.', 'A delete entry (DELETE or SOFT_DELETE) is recorded.'),
])
t('OQ-ATR-02', 'Audit trail cannot be changed or deleted (database level)', ['ATR-003', 'ESG-003'], 'VALIDATION ENVIRONMENT ONLY. Database account used by the application; SQL tool.', [
    ('Run `UPDATE "AuditTrailEntry" SET "userName" = \'x\' WHERE id = (SELECT id FROM "AuditTrailEntry" WHERE hash IS NOT NULL LIMIT 1);`', 'Error: "audit records are append-only: UPDATE ... is not permitted". 0 rows changed.'),
    ('Run `DELETE FROM "AuditTrailEntry" WHERE id = (SELECT id FROM "AuditTrailEntry" LIMIT 1);`', 'Error: "audit records are append-only: DELETE ... is not permitted".'),
    ('Run the same UPDATE (any column) and DELETE on `"ESignature"` and `"AuditTrailReview"`.', 'Each refused with the append-only error.'),
    ('In the application look for any edit or delete control on the Audit Trail screen; send `DELETE /api/audit-trail/<id>` and `PUT /api/audit-trail/<id>`.', 'No control. HTTP 404 (no such function).'),
])
t('OQ-ATR-03', 'Integrity check of the audit trail', ['ATR-004'], 'TA-ADMIN with `audit_trail.read`.', [
    ('Request `GET /api/audit-trail/chain` (or use the integrity indicator on the Audit Trail screen).', '`intact: true`, `checked` greater than 0, `breaks` empty.'),
    ('Make a change, wait one minute, repeat.', '`checked` has increased; `unsealed` is 0 or only entries of the last minute.'),
], 'The check is manual (KG-041). A tamper test (disabling the trigger as database superuser, altering a row, confirming `intact: false`) may be added on a disposable validation database at the customer\'s discretion.')
t('OQ-ATR-04', 'View, filter and export; export is recorded', ['ATR-006', 'ATR-007'], 'TA-ADMIN; TA-READ without `audit_trail.read`.', [
    ('Open `/admin/audit-trail`. Filter by module, by user and by date.', 'Only matching entries are listed.'),
    ('Export.', 'A CSV file `audit-trail-<date>.csv` downloads. Times are in the configured zone, named in the column header.'),
    ('Refresh the audit trail.', 'An EXPORT entry (record type AuditTrail, criticality CRITICAL) with TA-ADMIN and the filter used.'),
    ('Request `GET /api/audit-trail/Product/<id of the product from OQ-ATR-01>`.', 'The complete history of that record.'),
    ('With TA-READ\'s token request `GET /api/audit-trail` and `GET /api/audit-trail/export`.', 'HTTP 403 for both.'),
])
t('OQ-ATR-05', 'Credentials are not written to the audit trail', ['ATR-009'], 'TA-ADMIN.', [
    ('Reset the password of TA-USER-B to a known value V. Change your own password to W.', 'Done.'),
    ('Export the audit trail for today and search the file for V, W and for the text "passwordHash".', 'None found. The password entries show only "changed".'),
])
t('OQ-ATR-06', 'Reason for change on a GxP value', ['ATR-010', 'LIMS-011'], 'A test with an entered numeric result (see OQ-LIMS-08).', [
    ('Change the entered result without a reason.', 'Refused, code `CHANGE_REASON_REQUIRED`.'),
    ('Change it with a reason of 5 characters.', 'Refused.'),
    ('Change it with a reason of 10 or more characters.', 'Saved. The test history shows the old value, new value, reason, user and time.'),
])
t('OQ-ATR-07', 'Role and permission changes are recorded', ['ATR-005'], 'TA-ADMIN.', [
    ('Create role OQ_TEMP. Add permission `coa.issue` to it. Remove it again.', 'Saved.'),
    ('Assign OQ_TEMP to TA-USER-B, then change back.', 'Saved.'),
    ('Check the audit trail (module ADMIN).', 'Entries for: role created; permission added (naming `coa.issue`); permission removed; user role changed (old and new role). Each with TA-ADMIN and time.'),
    ('Change the permissions of a department (Settings > Departments).', 'Entry with the permission set before and after.'),
], 'Recording of permission changes on a role is not confirmed (KG-020). If the entries for adding and removing the permission are missing, raise a deviation.')
t('OQ-ATR-08', 'Periodic audit-trail review', ['ATR-008', 'ESG-001'], 'TA-USER-A with `data_review.read` and `audit_review.sign`. Laboratory module available.', [
    ('Open Laboratory > Data Review (`/lims/data-review`), periodic review section. Choose module LIMS and last month. Preview.', 'Shows the number of entries, by action, with reason, critical and deletes.'),
    ('Sign with outcome "issues raised" and no findings.', 'Refused, code `FINDINGS_REQUIRED`.'),
    ('Sign with outcome "no issues", correct password, reason of 10 or more characters.', 'Review saved with reviewer, period, entry count.'),
    ('Try to sign a review for a period that overlaps the one just reviewed.', 'Refused, HTTP 409, code `PERIOD_ALREADY_REVIEWED`.'),
    ('Try a period that ends in the future.', 'Refused, code `PERIOD_IN_FUTURE`.'),
    ('Check the status list.', 'LIMS shows "reviewed up to" the period end and the next due date (30 days later).'),
], 'The review record does not store its signature id (KG-038); confirm the signature from the audit trail (SIGN entry for AuditTrailReview). The function is not available without the Laboratory module (KG-004).')
t('OQ-ATR-09', 'Document and certificate viewing is recorded', ['ATR-012', 'DMS-009'], 'An effective document and an issued certificate of analysis.', [
    ('As TA-READ open the document (`/dms/<id>`).', 'Audit trail has a VIEW entry for the document with TA-READ and time.'),
    ('As TA-READ open the certificate (`/lims/coa/<id>`).', 'VIEW entry for the certificate.'),
    ('Print the document and download a raw data file.', 'PRINT and DOWNLOAD entries.'),
], GAP.format('KG-042') + ' Applies to step 3.')
t('OQ-ATR-10', 'Background job actions are attributed to a system actor', ['ATR-013'], 'Worker running. A document whose review date is in the past.', [
    ('Let the worker run its daily job (see OQ-LIC-12 for how to bring it forward).', 'The document is flagged overdue.'),
    ('Check the audit trail entry for the flag.', 'Actor type is JOB with the name `job:<queue name>`; no personal user.'),
])

# ═════════════ OQ: ESG ═════════════
t('OQ-ESG-01', 'Signature needs the signer\'s credential (negative)', ['ESG-001', 'ESG-006'], 'A completed test awaiting review (see OQ-LIMS-10). TA-USER-B is not the analyst.', [
    ('As TA-USER-B choose to approve the review and leave the password empty.', 'Refused, code `SIGNATURE_REQUIRED`. Test still awaiting review.'),
    ('Enter a wrong password.', 'Refused, HTTP 401, code `SIGNATURE_INVALID_CREDENTIALS`. Test unchanged. No signature listed for the test.'),
    ('Enter TA-USER-A\'s password (another user\'s).', 'Refused as in step 2.'),
    ('Check the audit trail (SECURITY).', 'The failed signature attempts are recorded.'),
    ('Repeat the wrong password more than `LOGIN_MAX_ATTEMPTS` times.', 'The account is locked or further attempts are blocked.'),
], GAP.format('KG-036') + ' Applies to steps 4 and 5.')
t('OQ-ESG-02', 'Signature needs a reason', ['ESG-005'], 'As OQ-ESG-01.', [
    ('Enter the correct password and a reason of 9 characters.', 'Refused, code `SIGNATURE_REASON_TOO_SHORT`.'),
    ('Enter the correct password and a reason of 10 characters.', 'Accepted; test reviewed.'),
])
t('OQ-ESG-03', 'Signature content', ['ESG-002', 'ESG-004'], 'The signature made in OQ-ESG-02.', [
    ('Open the test history / analytical record (`/lims/samples/<id>/record`).', 'Shows the signer\'s full name, date and time, and the meaning "Test review: APPROVED".'),
    ('In the audit trail find the SIGN entry for the test.', 'Entry with action SIGN, the meaning, the reason, TA-USER-B and time.'),
    ('In the database run `SELECT "entityType","entityId","meaning","userName","signedAt","auditEntryId" FROM "ESignature" ORDER BY "signedAt" DESC LIMIT 1;`', 'One row for record type SampleTest with the test id, the meaning, the name, the time and the id of the SIGN audit entry.'),
], 'The signature holds no hash of the signed content (KG-033).')
t('OQ-ESG-04', 'Signer is always the signed-in user', ['ESG-001'], 'REST client. A step that needs a signature.', [
    ('Copy the signing request made by TA-USER-B and add fields naming another user (for example `userId`, `user_id`, `signedBy` with TA-USER-A\'s id). Send it with TA-USER-B\'s token and password.', 'The step is either refused or signed as TA-USER-B. It is never signed as TA-USER-A.'),
])
t('OQ-ESG-05', 'General signing endpoint is restricted (negative)', ['ESG-010'], 'TA-NONE. REST client.', [
    ('With TA-NONE\'s token send `POST /api/audit/signatures` with a record type, the id of a record TA-NONE cannot read, a meaning "Approved" and TA-NONE\'s password.', 'HTTP 403. No signature created.'),
], GAP.format('KG-034'))
t('OQ-ESG-06', 'Second person required', ['ESG-007', 'LIMS-014'], 'A test completed by TA-USER-A, awaiting review.', [
    ('As TA-USER-A (the analyst) try to approve the review with correct password and reason.', 'Refused, HTTP 403, code `REVIEWER_IS_ANALYST`.'),
    ('As TA-USER-B approve.', 'Accepted.'),
])
t('OQ-ESG-07', 'Signature shown on printed copy', ['ESG-008'], 'An issued certificate of analysis; an approved document; a completed audit with report.', [
    ('Open and print the certificate of analysis.', 'Shows name, date and meaning of the issue signature and the reviewer(s).'),
    ('Open the audit report (`/audit/register/<id>/report`).', 'Lists the signatures on the register and programme.'),
    ('Print the approved document.', 'Shows approver name, date and meaning.'),
], 'Step 3 is not confirmed from the code (KG-050); record what the printout shows.')
t('OQ-ESG-08', 'Signature and change are stored together', ['ESG-009'], 'Review of the supplier\'s design; no practical black-box test.', [
    ('Review KNOWN-GAPS KG-032 with the supplier and record whether the released version stores the signature in the same database transaction as the signed change.', 'Stored in the same transaction.'),
], GAP.format('KG-032') + ' Mitigation until fixed: the periodic audit-trail review compares signed steps with signature records.')

# ═════════════ OQ: LIC ═════════════
L = DRAFT.format('KG-001')
t('OQ-LIC-01', 'Module state is reported', ['LIC-001'], 'Licensed installation. TA-USER-A.', [
    ('With TA-USER-A\'s token request `GET /api/modules`.', 'HTTP 200. `mode: licensed`. Every module is listed with `state` (on / read_only / off), `licensed`, `enabled`, `expires_at`.'),
    ('Compare with the Modules table in Settings > Modules and licence (as TA-ADMIN).', 'Equal.'),
    ('With TA-USER-A\'s token request `GET /api/modules/admin` and `GET /api/license/history`.', 'HTTP 403 for both (needs `module.manage` or `license.manage`).'),
], L)
t('OQ-LIC-02', 'Altered licence is refused (negative)', ['LIC-002'], 'TA-ADMIN. A copy of the valid licence file.', [
    ('Change one character in the middle part of the licence text. In "Install a licence" paste it and continue.', 'Refused: "The licence signature is not valid. The file may have been changed." Code `LICENSE_INVALID`. Nothing installed.'),
    ('Paste arbitrary text of 30 characters.', 'Refused: "This is not a licence file."'),
    ('Check licence History.', 'No new entry.'),
], L)
t('OQ-LIC-03', 'Licence for another installation is refused (negative)', ['LIC-003'], 'A validly signed licence issued by the supplier for a different deployment id (request one for this test).', [
    ('Paste it in "Install a licence".', 'Refused: "This licence was issued for a different installation..." Code `LICENSE_WRONG_DEPLOYMENT`. Nothing installed.'),
], L)
t('OQ-LIC-04', 'Licence install: preview, signature, history', ['LIC-010', 'LIC-005', 'ESG-001'], 'TA-ADMIN. A new valid licence for this installation that differs from the current one (for example a later expiry date).', [
    ('Paste the licence. Read the preview.', 'Shows customer, limits, and for each module the state now and after, and expiry. Nothing is installed yet (History unchanged).'),
    ('Choose "Continue to sign". Enter a reason of 5 characters.', 'Refused: reason of at least 10 characters.'),
    ('Enter a valid reason and a wrong password.', 'Refused, code `SIGNATURE_INVALID_CREDENTIALS`. Nothing installed.'),
    ('Enter a valid reason and the correct password.', 'Installed. Panel shows the new licence, installed now by TA-ADMIN.'),
    ('Open History.', 'New entry marked Current with date, user, customer, modules and reason; the earlier licence is still listed.'),
    ('Check the audit trail (ADMIN).', 'SIGN entry, record type License, criticality CRITICAL, old and new licence id, reason, TA-ADMIN. A signature record with meaning "Licence installed".'),
    ('As TA-USER-A (no `license.manage`) send `POST /api/license` with the same body.', 'HTTP 403.'),
], L)
t('OQ-LIC-05', 'Unlicensed module is refused and hidden (negative)', ['LIC-004'], 'A licence that does not include one module M that has an API address (for example Calibration). TA-ADMIN (SUPER_ADMIN).', [
    ('As TA-ADMIN look at the menu.', 'Module M is not shown, although TA-ADMIN holds every permission.'),
    ('Open the address of the module directly (for example `/calibration/dashboard`).', 'A page says the module is not available, with the reason. No data is shown.'),
    ('With TA-ADMIN\'s token send `GET /api/calibration/instruments`.', 'HTTP 403, `error.details.code` = `MODULE_NOT_LICENSED`, message "... is not included in your licence."'),
    ('Send `POST /api/calibration/instruments` with a valid body.', 'HTTP 403, same code. Nothing created.'),
    ('Request `GET /api/auth/me`.', 'The permission list contains no `calibration*` or `msa_study*` permission.'),
    ('In Settings > Modules and licence try to switch M on.', 'Refused: not included in the licence.'),
], L)
t('OQ-LIC-06', 'Switch a module off and on', ['LIC-005', 'LIC-006', 'LIC-004', 'ESG-001'], 'Module M licensed and on, with at least one record R. TA-ADMIN holds `module.manage`. TA-USER-A is signed in and has M open.', [
    ('As TA-ADMIN switch M off with a reason of 5 characters.', 'Refused.'),
    ('Switch off with a valid reason and a wrong password.', 'Refused, code `SIGNATURE_INVALID_CREDENTIALS`. M still on.'),
    ('Switch off with a valid reason and the correct password.', 'M shown as off.'),
    ('As TA-USER-A, within one minute, reload.', 'M has gone from the menu. Its address shows the "not available" page.'),
    ('With TA-USER-A\'s token read record R through the API and try to create a record in M.', 'Both HTTP 403, code `MODULE_DISABLED`, message "... is switched off."'),
    ('Check the audit trail.', 'SIGN entry for ModuleSetting M: field enabled, old value true, new value false, reason, TA-ADMIN, CRITICAL. Signature record "Module switched off".'),
    ('Switch M on (reason, password).', 'M on. Record R is present and unchanged; its audit trail history is complete. Signature record "Module switched on".'),
    ('As TA-USER-A (no `module.manage`) send `PUT /api/modules/<M>` with `{enabled:false, reason, credential}`.', 'HTTP 403.'),
], L)
t('OQ-LIC-07', 'Sub-module follows its parent', ['LIC-008'], 'Laboratory licensed with sub-module Stability on.', [
    ('Switch Stability off (signed). Open `/lims/stability` and send `GET /api/stability`.', 'Not available page; HTTP 403 `MODULE_DISABLED`. The rest of the Laboratory module works.'),
    ('Switch Stability on. Switch Laboratory off.', 'Laboratory and all its sub-modules (Stability, Monitoring, Batch release) are off; `GET /api/stability`, `/api/monitoring/points`, `/api/batch-releases` each return 403.'),
    ('Switch Laboratory on.', 'All available again.'),
], L)
t('OQ-LIC-08', 'Expired licence: grace period, then read-only', ['LIC-007', 'LIC-001'], 'Two test licences from the supplier for this installation: (a) module M expired yesterday with grace 30 days; (b) module M expired 40 days ago with grace 30 days. M has records.', [
    ('Install (a).', 'M is on. The Modules table shows it as expired and in its grace period, with days left negative.'),
    ('Create a record in M.', 'Accepted.'),
    ('Install (b).', 'M is shown as read-only.'),
    ('As TA-USER-A open records of M, open a report, export or print one.', 'All possible. A read-only notice is shown. No create, edit or approve control is shown.'),
    ('With TA-USER-A\'s token send a create (POST) and an edit (PUT or PATCH) request to M.', 'HTTP 403, code `MODULE_READ_ONLY`, message "... is read-only because its licence has expired..."'),
    ('Request `GET /api/auth/me`.', 'Of M\'s permissions only those ending in `.read` remain.'),
    ('Install the normal licence again.', 'M fully available; records unchanged.'),
], L)
t('OQ-LIC-09', 'No licence: platform stays available', ['LIC-011'], 'A disposable test environment with `LICENSE_REQUIRED=true` and no licence installed.', [
    ('Sign in as TA-ADMIN.', 'Signed in. Panel shows "No licence" and that no module is available.'),
    ('Open Settings > User Management, Roles, Audit Trail, Modules and licence.', 'All work.'),
    ('Request `GET /api/samples`, `/api/dms/documents`, `/api/calibration/instruments`, `/api/risk/registers`.', 'Each HTTP 403 `MODULE_NOT_LICENSED`.'),
    ('Open Laboratory > Data Review periodic audit-trail review.', 'Available (the audit-trail review is a platform function).'),
    ('Install a valid licence.', 'Licensed modules become available at once.'),
], L + ' Step 4 is expected to FAIL (KG-004).')
t('OQ-LIC-10', 'User and site limits', ['LIC-009'], 'A test licence with named users = current number of active users, and sites = current number of active sites.', [
    ('Create a new active user.', 'Refused, HTTP 409: the licence covers N active users and all are in use.'),
    ('Reactivate a deactivated user.', 'Refused as step 1.'),
    ('Create a new site.', 'Refused, HTTP 409.'),
    ('Sign in as an existing user and work.', 'Not affected.'),
    ('Deactivate one user, then create a new one.', 'Accepted.'),
], L)
t('OQ-LIC-11', 'Quality-event sub-modules', ['LIC-004', 'ACC-017'], 'A licence that includes `qms` and `qms.capa` but not `qms.deviation`. Workflow types CAPA and Deviation exist with records.', [
    ('As TA-ADMIN open the menu and `/tickets`.', 'CAPA is listed; Deviation is not. Only CAPA records are listed.'),
    ('Send `POST /api/tickets` with the Deviation workflow id.', 'HTTP 403. Nothing created.'),
    ('Send `GET /api/tickets/<id of a Deviation record>` and `POST /api/tickets/<id>/transition`.', 'HTTP 403 for both.'),
], L + ' Quality events are blocked through permissions, not by address (KG-005); this test is the confirmation.')
t('OQ-LIC-12', 'Background jobs skip an unavailable module', ['LIC-012'], 'Test environment, worker running. Calibration switched off; an instrument whose calibration due date has passed and is still shown as calibrated.', [
    ('Let the worker run its daily job (on the test environment set `AUDIT_SCHEDULE_CRON` to a time a few minutes ahead and restart the worker).', 'The instrument status is unchanged and no calibration event is created. The job result reports the calibration step as skipped.'),
    ('Switch Calibration on and let the job run again.', 'Status refreshed to overdue.'),
], L + ' The hand-run commands `npm run audit:sweep` and `npm run calibration:sweep` do not check module state (KG-003); do not use them for this test.')
t('OQ-LIC-13', 'Links to an unavailable module', ['LIC-014'], 'Risk management switched off. A sample ready for certificate issue; a finding.', [
    ('Issue a certificate of analysis for the sample (signed, second person).', 'Issued; the risk release gate does not block and no error is shown.'),
    ('From the finding choose to raise a risk.', 'Refused, HTTP 409: "Risk management is not available, so risk work cannot be raised from this record." Or the option is not shown.'),
], L)
t('OQ-LIC-14', 'Expiry warning', ['LIC-013'], 'A test licence in which module M expires in 20 days. TA-ADMIN.', [
    ('Request `GET /api/modules`.', '`warnings` contains M with `days_left` = 20.'),
    ('Open the application as TA-ADMIN and check the notification bell and Settings > Modules and licence.', 'A warning that M expires in 20 days is shown.'),
], L + ' Display in the notification bell is not confirmed (KG-007).')

# ═════════════ OQ: SEC ═════════════
t('OQ-SEC-01', 'Sign-in rate limit', ['SEC-003'], '`AUTH_RATE_LIMIT_MAX` = X per `AUTH_RATE_LIMIT_WINDOW_SECONDS` (IQ-06). A script or REST client. Use an e-mail that has no account, so that no account is locked.', [
    ('Send X + 1 sign-in requests from one address within the window.', 'The first X are answered 401; the next is HTTP 429 with code `RATE_LIMITED`.'),
    ('Wait for the window to end and sign in normally.', 'Accepted.'),
], DRAFT.format('KG-012'))
t('OQ-SEC-02', 'Invalid input is refused', ['SEC-006'], 'TA-USER-A. REST client.', [
    ('Send `POST /api/samples` with an empty body.', 'HTTP 400 with a list of the invalid fields. Nothing created.'),
    ('Send a request with a text of 10,000 characters in a name field and with `<script>alert(1)</script>` as a name.', 'Refused, or stored and later displayed as plain text. No script runs in the browser.'),
    ('Send a single-quote and `; DROP TABLE` text in a search field.', 'Normal (empty) search result; no error 500.'),
])
t('OQ-SEC-03', 'Security headers and origin', ['SEC-002'], 'Browser developer tools; REST client.', [
    ('Inspect the response headers of any API call.', 'Includes `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `X-Frame-Options` or a frame-ancestors policy, and no `X-Powered-By`.'),
    ('Send an API request with header `Origin: https://example.invalid`.', 'The response has no `Access-Control-Allow-Origin` for that origin.'),
])
t('OQ-SEC-04', 'Public verification pages', ['SEC-007', 'LIMS-020', 'LMS-007', 'CAL-012'], 'An issued certificate of analysis, a training certificate and an instrument label, each with its QR code. A browser that is not signed in.', [
    ('Scan / open the certificate of analysis link (`/verify/coa/<token>`).', 'Shows valid, certificate number, product, batch, status, issue date, conclusion. No results, no user data.'),
    ('Open the training certificate link (`/verify/certificate/<token>`).', 'Shows valid / expired, serial, course title, holder name, issue and expiry date only.'),
    ('Open the instrument label link (`/verify/instrument/<token>`).', 'Shows instrument code, name, serial number, location, calibration status, last and next calibration date only.'),
    ('Change one character of each token.', 'Not valid / not found; no data.'),
    ('Revoke the certificate of analysis and open its link again.', 'Shown as not valid.'),
], 'A revoked certificate still returns its number, product, batch and conclusion (KG-063).')
t('OQ-SEC-05', 'Logs contain no secrets', ['SEC-005'], 'Access to the API log of the test environment.', [
    ('Sign in with a known password P, make a signed step with it, and call an endpoint with a known token.', 'Done.'),
    ('Search the log of that period for P and for the token.', 'Not found. Each request is one structured line with time, method, path, status and request id.'),
], DRAFT.format('KG-062'))
t('OQ-SEC-06', 'API documentation is not public', ['SEC-002'], 'Browser not signed in.', [
    ('Open `/api/docs`.', 'Not reachable from outside the customer\'s network, or requires sign-in.'),
], GAP.format('KG-018') + ' The customer may block this address at the proxy as mitigation.')

# ═════════════ OQ: BKP ═════════════
t('OQ-BKP-01', 'Backup run', ['BKP-001', 'BKP-002', 'BKP-003'], 'VALIDATION ENVIRONMENT. `scripts/backup.sh` installed; `DATABASE_URL` and `BACKUP_DIR` set.', [
    ('Run `scripts/backup.sh`.', 'Exit code 0. A `.dump` file, a `.sha256` file and a `.manifest` file with the same time stamp exist in `BACKUP_DIR`.'),
    ('Run `sha256sum -c <file>.sha256` in `BACKUP_DIR`.', 'OK.'),
    ('Read the manifest.', 'Shows start and end time, database name, server and tool versions, row counts of `AuditTrailEntry`, `ESignature`, `DocumentVersion`, `LimsFile`, and the last applied migration.'),
    ('Set `BACKUP_RETENTION_DAYS=0` and run again.', 'A new set exists; earlier sets are removed; the log lists what was removed.'),
    ('Run with a wrong `DATABASE_URL`.', 'Exit code not 0, an error message, and no `.dump` file left behind.'),
], 'KG-080.')
t('OQ-BKP-02', 'Restore into an empty database', ['BKP-004', 'BKP-006', 'BKP-002'], 'VALIDATION ENVIRONMENT. A backup set from OQ-BKP-01. An empty target database and its connection string in `RESTORE_DATABASE_URL`.', [
    ('Before the backup used here was taken, record: number of audit trail entries, number of signatures, one document with a file, one raw data file (with its SHA-256), the result of `GET /api/audit-trail/chain`.', 'Recorded.'),
    ('Change one byte of a copy of the dump and run `scripts/restore.sh` on the copy.', 'Refused: checksum mismatch. Target database untouched.'),
    ('Run `scripts/restore.sh <file>.dump` without `--confirm`.', 'Refused; explains that `--confirm <database name>` is needed.'),
    ('Run with `--confirm <target database name>`.', 'Exit code 0. Row counts printed equal those in the manifest.'),
    ('Start the application against the restored database. Sign in. Repeat step 1.', 'All values equal. The document file and the raw data file open, and the raw data file\'s SHA-256 is equal. `intact: true`.'),
    ('Record start and end time of the restore.', 'Duration is within the recovery time objective in docs/operations/backup-and-restore.md, section 2.'),
], 'KG-080. Use the evidence form in docs/operations/backup-and-restore.md, section 7.')
t('OQ-BKP-03', 'Backup before upgrade', ['BKP-007'], 'Test environment, VPS deployment path (`deploy/deploy.sh`).', [
    ('Deploy a new image tag.', 'The script writes `backups/pre-<tag>-<time>.sql.gz` before running migrations.'),
    ('Make the dump fail (for example stop the database user\'s access) and deploy.', 'The script stops with "Backup failed — refusing to migrate". No migration is applied.'),
], 'Applies to the VPS path only (KG-081).')

# ═════════════ PQ ═════════════
PQP = 'Performed by trained end users in their normal roles, following the customer\'s approved SOPs, in the production environment (or a validated copy) with the customer\'s own configuration and master data.'
t('PQ-01', 'Deviation to CAPA to closure', ['QMS-004', 'QMS-005', 'QMS-006', 'QMS-007', 'QMS-015', 'QMS-018'], PQP + ' Deviation and CAPA workflows configured and approved by the customer.', [
    ('A production user raises a deviation with the customer\'s form and attaches evidence.', 'Record number issued; first stage; owner notified in the application.'),
    ('QA assesses, completes the required form and approves.', 'Record moves according to the customer\'s workflow; approval recorded.'),
    ('A CAPA is raised from the deviation and worked through all stages to closure, including the effectiveness check.', 'CAPA linked to the deviation; each stage performed by the role named in the SOP.'),
    ('QA reviews the time line and audit trail of both records.', 'Complete and in agreement with what was done. No action by an unexpected user.'),
])
t('PQ-02', 'Change control', ['QMS-004', 'QMS-006', 'QMS-007', 'QMS-020'], PQP + ' Change Control workflow configured by the customer.', [
    ('Raise a change request, complete impact assessment, obtain the approvals named in the SOP, implement and close.', 'Each step possible only for the role named in the SOP; record closed.'),
    ('Where the customer uses the risk gate: link an unacceptable risk and attempt approval.', 'Blocked until the risk is treated or accepted.'),
])
t('PQ-03', 'Document life cycle with training', ['DMS-001', 'DMS-002', 'DMS-003', 'DMS-004', 'DMS-008', 'LMS-011'], PQP, [
    ('An author writes an SOP and submits it. The approver named in the SOP approves it with signature.', 'Document effective, version locked.'),
    ('Readers are assigned and acknowledge.', 'Acknowledgements recorded; linked training shown complete.'),
    ('The author revises the SOP; the new version is approved.', 'New version effective; previous version in the history; readers re-assigned according to the SOP.'),
])
t('PQ-04', 'Training course to certificate', ['LMS-004', 'LMS-005', 'LMS-007', 'LMS-010'], PQP, [
    ('A trainer publishes a course with an exam. The training matrix assigns it to a role.', 'All users of the role see the course under My Training.'),
    ('A user completes the course and passes the exam.', 'Certificate issued; verification link works.'),
    ('The training coordinator opens the compliance report.', 'Shows the user as compliant and others as pending or overdue.'),
])
t('PQ-05', 'Sample from registration to batch release', ['LIMS-005', 'LIMS-006', 'LIMS-008', 'LIMS-009', 'LIMS-010', 'LIMS-014', 'LIMS-015', 'LIMS-020', 'LIMS-022'], PQP + ' Customer product, specification, methods, formulas and analyst authorisations in place.', [
    ('Register a batch and a sample; receive the sample.', 'Numbers issued; receipt recorded.'),
    ('An authorised analyst runs all tests on calibrated instruments and enters results with raw data.', 'Results evaluated against the specification.'),
    ('A second analyst reviews; QC releases the sample; a certificate is generated and issued by a second person.', 'Signatures recorded; certificate verifiable.'),
    ('Head of QC gives the usage decision; QA releases the batch.', 'Batch released; two different signers.'),
    ('Compare every result and calculation on the certificate with an independent manual calculation.', 'Equal.'),
])
t('PQ-06', 'Out-of-specification result', ['LIMS-016', 'LIMS-017', 'LIMS-015'], PQP, [
    ('Enter a result outside specification for a test sample.', 'Investigation opened automatically.'),
    ('Attempt to release the sample.', 'Refused.'),
    ('Complete the investigation according to the OOS SOP and close it with signature; raise a CAPA.', 'Closed with classification; CAPA linked.'),
])
t('PQ-07', 'Calibration cycle', ['CAL-003', 'CAL-004', 'CAL-005', 'CAL-006', 'CAL-007'], PQP, [
    ('Calibrate an instrument that is due, with readings in tolerance; review and approve.', 'Result pass; next due date according to the plan.'),
    ('Calibrate an instrument with one as-found reading out of tolerance; raise and complete the impact assessment; approve.', 'Assessment closed before approval; instrument status according to the result.'),
    ('Compare calculated errors and pass/fail with manual calculation.', 'Equal.'),
])
t('PQ-08', 'Internal audit cycle', ['AUD-001', 'AUD-003', 'AUD-004', 'AUD-005', 'AUD-008'], PQP, [
    ('Plan an audit, obtain approval, execute the programme, record findings, promote one to a non-conformance, raise a CAPA, complete, print the report.', 'Each step as in the audit SOP; report complete.'),
])
t('PQ-09', 'Risk assessment', ['RISK-003', 'RISK-004', 'RISK-006'], PQP, [
    ('Create an assessment with the customer\'s framework, score lines, approve with signature; accept a residual risk.', 'Scores equal manual calculation; signatures recorded.'),
])
t('PQ-10', 'Periodic audit-trail review and access review', ['ATR-008', 'ATR-006', 'ACC-012'], PQP, [
    ('QA performs the monthly audit-trail review for each module in use according to the SOP and signs it.', 'Review recorded for each module.'),
    ('The system owner exports the access matrix and performs the access review according to the SOP.', 'Review record filed outside the system.'),
])
t('PQ-11', 'Backup and restore test', ['BKP-004', 'BKP-005', 'BKP-006'], 'IT, following docs/operations/backup-and-restore.md, section 6.', [
    ('Restore the latest production backup into the restore-test environment and complete the evidence form.', 'All checks on the form pass; recovery time and recovery point within the stated objectives.'),
])
t('PQ-12', 'Normal load', ['SEC-009'], 'The expected number of concurrent users working for an agreed period.', [
    ('Users work through their normal tasks at the same time. Record response times of the list pages and of saving a record.', 'Within the customer\'s acceptance limit (to be set in the validation plan). No error 500, no lost entry.'),
], 'No load test exists from the supplier (KG-071).')
t('PQ-13', 'Module configuration under change control', ['LIC-005', 'LIC-010'], 'System owner and QA.', [
    ('Raise a change control for a licence renewal or a module switch, perform it with signature, and verify afterwards that IQ-07 still matches the approved configuration.', 'Change recorded in the audit trail and in the change control; configuration equals the approved one.'),
], DRAFT.format('KG-001'))
