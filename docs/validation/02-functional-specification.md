# Functional Specification

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 02 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose and reading guide

This document describes how the system meets each requirement of the User Requirements Specification (01). It is written for QA, CSV and IT staff. It names the module, the screen (with its address in the web application) and, where it helps a reviewer find the evidence, the server file.

- Each section has an id `FS-<area>-n`. The requirements it covers are listed under the heading. The traceability matrix (08) gives the same mapping per requirement.
- "The server refuses" means the request is rejected by the server whatever the screen shows. A refusal carries an HTTP status (400 invalid input, 401 not signed in or wrong signature credential, 403 not permitted, 409 conflict with the current state) and, in most cases, a short code that the tests in 06 quote.
- **Limits** at the end of each section state what the function does not do. They refer to KNOWN-GAPS.md. A section is not a claim that its requirements are fully met; the status of each requirement is in 01.
- This specification was written from the source code. It has not been confirmed by testing.

## 2. System overview

### 2.1 Components

| Component | What it is | Source |
|---|---|---|
| Web application | Single-page application in the browser (React). Holds no data of its own. | `client/` |
| API server | Node.js 20 application (Express). All rules, permission checks and signatures are enforced here. | `backend/src/` |
| Background worker | Separate process for scheduled work (due-time sweep, approval deadlines, audit schedule, daily refresh jobs). Needs Redis. | `backend/src/jobs/worker.ts` |
| Database | PostgreSQL 16. Holds all records, the audit trail, signatures and every uploaded file. Accessed through Prisma. | `backend/prisma/schema.prisma`, `backend/prisma/migrations/` |
| Redis | Queue for the worker. Holds no GxP records. | |

There is no file store outside the database. Uploaded document files, training content, laboratory raw data files and the organisation logo are stored in database columns (KG-064). One database backup therefore contains everything.

### 2.2 Modules

| Module | Main menu | Web address prefix |
|---|---|---|
| Quality events (CAPA, Change Control, Deviation and customer-defined workflow types) | one menu entry per workflow type | `/modules/<typeId>`, `/tickets/<id>` |
| Audit management | Audit | `/audit/...` |
| Document management | Documents | `/dms/...` |
| Training | Training | `/lms/...` |
| Laboratory | Laboratory | `/lims/...` |
| Calibration | Calibration | `/calibration/...` |
| Risk management | Risk | `/risk/...` |
| Integrations | Integrations | `/integrations`; interface address `/api/integrations/erp/...` |
| Administration | Settings | `/settings`, `/admin/audit-trail`, `/workflows`, `/forms` |

### 2.3 One installation, one organisation

An installation serves one organisation with one or more sites ("Facilities"). There is no separation of several customers inside one database.

---

## 3. Platform: access control

### FS-ACC-1 Accounts, passwords and sign-in

Covers URS-ACC-001 to 006, 010, 016, 018.

- **Accounts.** Users are created by an administrator under Settings > Master Data > User Management (permission `user.create`). The e-mail address is unique. The server refuses a new user whose e-mail address or employee id is already held by any user, active or deactivated.
- **Deactivation.** Users are deactivated, not deleted; the record and its history remain. A deactivated user is refused at sign-in.
- **Sign-in.** Screen `/login`. The server compares the password with a bcrypt hash; the password itself is not stored (`backend/src/lib/password.ts`). On success the server issues a signed session token that the browser sends with every request.
- **Password rule.** At least 10 characters with upper case, lower case, digit and symbol, checked on the server when a password is set or changed (`backend/src/lib/password-policy.ts`; unit-tested).
- **Lockout.** After `LOGIN_MAX_ATTEMPTS` wrong passwords in a row (default 5) the account is locked for `LOGIN_LOCK_MINUTES` (default 15). While locked, the correct password is also refused. Failed attempts and the lock are recorded as security events (FS-ATR-3).
- **Password expiry.** If `PASSWORD_MAX_AGE_DAYS` is greater than 0, sign-in with an older password is refused with an instruction to change it; the sign-in page then offers a change-password form. The default is 0 (no expiry).
- **Self-registration.** Off unless `ALLOW_SELF_REGISTRATION=true`. A self-registered account has no role and no permissions until an administrator grants them.

**Limits.** No forced change of a password set by an administrator, no password history, no change-password form on the profile page (KG-014). A deactivated user's open session continues until its token expires, and signing out only removes the token from the browser (KG-013). The installation seed creates an administrator with a fixed password that must be changed at once (KG-016).

### FS-ACC-2 Permissions

Covers URS-ACC-007 to 009, 017.

- **Model.** A permission is a key of the form `<object>.<action>` (for example `document.approve`). The catalogue is in `backend/src/lib/rbac-catalog.ts`. A user's effective permissions are the union of: role permissions, department permissions and per-user grants, minus per-user denies. A deny always wins (`backend/src/lib/effective-permissions.ts`).
- **Administration.** Settings > Master Data > Roles, and Access Control (a matrix of module by action for role, department or user).
- **Enforcement.** Each API function names the permission it needs (`requirePermission` in `backend/src/middleware/permissions.ts`). A request without it is refused with HTTP 403 and the name of the missing permission. Effective permissions are read from the database and held for up to 30 seconds in each server process, so a change of role or grant takes effect within about 30 seconds without a new sign-in.
- **Quality events per type.** Each workflow type has its own five permissions (`wf_type.<typeId>.read`, `.create`, `.update`, `.transition`, `.delete`), so access to CAPA can be granted without access to Change Control.
- **User interface.** Menus, tabs and pages are hidden when the user lacks the read permission; a page opened by its address shows "no access".
- **SUPER_ADMIN.** The role SUPER_ADMIN passes every permission check and some second-person rules. It must be held only by named administrators and must not be used for GxP work.

**Limits.** A small number of functions require sign-in but no specific permission (KG-018).

### FS-ACC-3 Site restriction

Covers URS-ACC-011.

A user is assigned to one site. Without the permission `site.view_all`, lists and single-record reads of quality-event records are limited to the user's site; a record of another site is answered as not found.

**Limits.** The restriction applies to quality-event records. Documents, training, laboratory, calibration and risk records are not restricted by site (KG-021).

### FS-ACC-4 Access review

Covers URS-ACC-012.

Settings > Master Data > Access Control shows, for any permission, which users hold it and through which role, department or direct grant (`/api/access`, permission `role.read`). The matrix can be exported.

**Limits.** There is no function that records a periodic access review as performed and signed; the review is a customer procedure that uses this screen as its source (KG-019).

### FS-ACC-5 Session control, multi-factor authentication and single sign-on (In progress)

Covers URS-ACC-013 to 015.

All three functions exist only in the uncommitted working copy and are not released.

- **Session timeout.** A session ends after `SESSION_IDLE_TIMEOUT_MINUTES` without activity (default 30 in production) and at the latest after the maximum length `JWT_EXPIRES_IN`. The browser warns before the end and renews the token while the user is active (`backend/src/lib/session-policy.ts`, `POST /api/auth/refresh`).
- **Multi-factor authentication.** A user can enrol an authenticator app under Profile > "Sign-in security". Sign-in then asks for a time-based one-time code after the password; recovery codes are issued once. An administrator with `user.update` can reset a user's second factor. `MFA_REQUIRED=true` asks every user to enrol (`backend/src/modules/auth/mfa.service.ts`).
- **Single sign-on.** OpenID Connect with the customer's identity provider. The sign-in page shows a single sign-on button when `SSO_OIDC_*` settings are present. The user is matched to an existing active account by e-mail; accounts and roles are never created by single sign-on. `SSO_PASSWORD_LOGIN=admins_only` limits password sign-in to administrators (`backend/src/modules/auth/sso.service.ts`).

**Limits.** KG-010, KG-011, KG-013. No SAML. Not tested against a real identity provider.

---

## 4. Platform: audit trail

### FS-ATR-1 Capture

Covers URS-ATR-001, 002, 009, 010, 011, 013.

- **Automatic capture.** Every create, update and delete that the server performs through its data layer is intercepted, and an entry is written for each changed field with old and new value (`backend/src/lib/audit-prisma-extension.ts`). In addition, functions write explicit entries for business actions (approve, release, sign, export) through `recordAudit` (`backend/src/lib/audit.ts`).
- **Content of an entry.** Record type and id, action, field, old value, new value, reason where given, user id, user name, employee id, role and department at the time, server time stamp, session id, network address, and a criticality.
- **Secrets.** Fields that hold password hashes, signature credentials, tokens and keys are excluded from capture.
- **Reason for change.** Required by the server in specific steps, for example changing an entered laboratory result (at least 10 characters), rejecting a document, putting a record on hold, and every signed decision.
- **System actor.** Work done by the background worker runs under a named system actor (`job:<queue name>`), not under a person.

**Limits.** Some changes are made in ways the automatic capture does not see (KG-040). A reason is not required for every change (KG-044). The entry is written after the change, not in the same database transaction, so a failure in between leaves a change without an entry and the user is not told (KG-045). Interface (ERP) actions are not attributed to a named interface actor (KG-049). Read, print and download are recorded only in two places (KG-042).

### FS-ATR-2 Protection and integrity check

Covers URS-ATR-003, 004.

- **No update, no delete.** Database triggers on the tables `AuditTrailEntry`, `ESignature` and `AuditTrailReview` refuse every UPDATE and DELETE, whoever issues it through the application's database account. The application has no function to edit or delete an entry.
- **Hash chain.** Entries are sealed in the background (every 30 seconds by default) into a chain of SHA-256 hashes, per day. Each entry's hash covers its content and the hash before it. A user with the audit trail permission can run the check from the Audit Trail screen (`/admin/audit-trail`, `GET /api/audit-trail/chain`); it reports whether the chain is intact and, if not, the first entry that does not match.

**Limits.** The check runs only on demand; nothing runs it on a schedule or raises an alarm (KG-041). A database administrator with rights to disable triggers is outside this control; the hash chain is what makes such an alteration detectable, within the limits listed in KG-046.

### FS-ATR-3 Security events

Covers URS-ATR-005.

Recorded as audit trail entries: successful sign-in, failed sign-in with reason (unknown user, wrong password, locked, inactive), account lock, password change, and user, role and access changes made through the administration screens.

**Limits.** That every change of a role's permissions is captured was not confirmed from the code (KG-020). Failed electronic-signature attempts are not recorded (KG-036).

### FS-ATR-4 Viewing and export

Covers URS-ATR-006, 007, 012.

Screen `/admin/audit-trail` (permission `audit_trail.read`). Filters: date range, user, module, record type, record id, action, criticality. The history of one record is obtained by filtering on record type and id; several record pages also show their own history. Export to CSV is available; each export is itself recorded.

**Limits.** Viewing is recorded for controlled documents and certificates of analysis only, and not in every path (KG-042).

### FS-ATR-5 Periodic review

Covers URS-ATR-008.

Laboratory > Data Review (`/lims/data-review`) lets an authorised user record an audit-trail review for a module and period: number of entries, outcome and findings, signed with the user's password (permission `audit_review.sign`). Review records cannot be changed or deleted (database trigger).

**Limits.** The function belongs to the Laboratory module and needs its licence (KG-004). The review record does not store the id of its signature (KG-038).

---

## 5. Platform: electronic signature

### FS-ESG-1 Signing

Covers URS-ESG-001, 002, 005, 006, 009.

- **How a signature is made.** At a signed step the screen asks for the user's password and a reason. The server checks that the password belongs to the signed-in user (`verifySigner` in `backend/src/lib/lims-kit.ts`; equivalent checks in the document, training and risk modules). The signer is always the signed-in user; a signature cannot be made in another person's name.
- **What is stored.** Signer id, printed name, date and time (server), meaning (for example "Batch released (QA)"), reason, and the type and id of the signed record (table `ESignature`).
- **Refusals.** No credential: `SIGNATURE_REQUIRED`. Reason shorter than 10 characters where one is required: `SIGNATURE_REASON_TOO_SHORT`. Wrong password: HTTP 401, `SIGNATURE_INVALID_CREDENTIALS`; the step is not performed.
- **Where signatures are used.** Document approval; course publication and exam submission; laboratory test review, sample disposition, investigation closure, certificate issue and revocation, batch usage decision and release, formula approval, reagent release, analyst authorisation, stability protocol approval, monitoring results, retained-sample destruction (two signatures); risk assessment approval and risk acceptance; module switch and licence install.

**Limits.** Quality-event approvals and transitions are not signed (KG-030). Calibration signatures are recorded without asking for a credential (KG-031). The signature uses one component, the password, at each signing; there is no separate signature PIN (KG-015, KG-035). The signature and the change it authorises are not saved in one transaction (KG-032). A wrong credential is not recorded as a security event and does not count towards lockout (KG-036). Several approval steps are unsigned or carry no reason (KG-037).

### FS-ESG-2 Protection and linking

Covers URS-ESG-003, 004, 010.

Signature rows cannot be updated or deleted (database trigger, FS-ATR-2). A signature refers to its record by record type and id.

**Limits.** The link is the id only; the signature does not contain a hash of the signed content, so it does not by itself show that the record is unchanged since signing. That evidence comes from the audit trail and from the locking of signed records (KG-033). A general signing address (`POST /api/audit/signatures`) lets any signed-in user create a signature row for any record id with their own password, outside a defined step (KG-034).

### FS-ESG-3 Second-person rules

Covers URS-ESG-007.

Where the code enforces a second person, the server compares the signed-in user with the person who performed the earlier step and refuses with a code. Enforced: test review (`REVIEWER_IS_ANALYST`), certificate issue (`COA_SAME_PERSON`), batch release (`RELEASE_SAME_PERSON`), formula approval and stability protocol approval (`APPROVER_IS_AUTHOR`), reagent release (`SOD_FOUR_EYES`), analyst authorisation (`SOD_SELF_AUTHORISATION`), retained-sample destruction (`WITNESS_IS_SAME_PERSON`), quality-event approval by the record creator, due-time extension, risk acceptance approval.

**Limits.** Not enforced in: document approval, audit register approval, calibration review and approval, specification approval, grading of written answers, risk assessment approval (KG-039). SUPER_ADMIN bypasses the quality-event rule.

### FS-ESG-4 Display

Covers URS-ESG-008.

Signed records show their signatures (name, date and time, meaning) on the record page. The certificate of analysis, the audit report and the analytical record print them.

**Limits.** Not every printout or export shows the signatures (KG-050).

---

## 6. Platform: licensing and module toggles (In progress)

Everything in this chapter exists only in the uncommitted working copy and is not released (KG-001).

### FS-LIC-1 Module state

Covers URS-LIC-001, 008, 011.

- **Registry.** The list of modules and sub-modules, and the API addresses and permissions that belong to each, is fixed in `backend/src/lib/modules/registry.ts`.
- **State.** Each module is `on`, `read_only` or `off`, with a reason: not licensed, expired, disabled, parent off, parent read-only (`backend/src/lib/modules/status.ts`). A module is `on` only when it is licensed, not expired beyond the grace period, and switched on. A sub-module is never more available than its parent.
- **Core.** Sign-in, user administration, the audit trail screen and the "Modules and licence" screen belong to no licensed module and stay available with no licence or an expired licence.
- **Evaluation mode.** With `LICENSE_REQUIRED` not `true` and `NODE_ENV` not `production`, an installation without a licence runs with all modules on (KG-006).

### FS-LIC-2 Licence

Covers URS-LIC-002, 003, 009, 010, 013.

- **Format.** A text of the form `QKL1.<payload>.<signature>`, signed by the supplier with an Ed25519 key. The server verifies it with the supplier's public key built into the software; no internet connection is used (`backend/src/lib/modules/license.ts`). An altered licence is refused (`LICENSE_INVALID`).
- **Binding.** The licence names a deployment id; a licence for another installation is refused (`LICENSE_WRONG_DEPLOYMENT`). The id is shown on the screen.
- **Install.** Settings > "Modules and licence" (`/settings?section=modules`), "Install a licence": the user pastes the licence, sees a preview of what will change per module, then signs with password and a reason of at least 10 characters (permission `license.manage`). Earlier licences are kept and listed under "History".
- **Limits in the licence.** Number of active users and of sites. When reached, creating or reactivating a user, or creating a site, is refused with HTTP 409. Existing users are not affected.
- **Expiry warning.** The server reports modules that expire within 30 days.

**Limits.** KG-002 (signature not saved together with the change), KG-007 (warning display not confirmed, no e-mail), KG-008.

### FS-LIC-3 Enforcement

Covers URS-LIC-004, 007, 012, 014.

- **Server.** A gate in front of all API functions (`backend/src/middleware/moduleGate.ts`) refuses requests to a module that is off: HTTP 403 with `MODULE_NOT_LICENSED` or `MODULE_DISABLED`. For a read-only module it lets reads through and refuses changes with `MODULE_READ_ONLY`.
- **Permissions.** Permissions of an unavailable module are removed from every user's effective permissions, so its functions are refused and its menus hidden.
- **User interface.** The menu entry disappears; a page opened by its address shows a notice instead of the page.
- **Read-only after expiry.** Records remain viewable and exportable; nothing can be created, changed or signed.
- **Background jobs.** The worker checks the module state before each job and skips jobs of a module that is not fully available.
- **Links between modules.** Defined behaviour exists for the risk release gate, the risk trigger and the raising of a CAPA from another module when the target module is unavailable.

**Limits.** Quality-event records are restricted through permissions, not by address (KG-005). Dependencies between modules are not checked beyond parent and sub-module, and commands run by hand ignore module state (KG-003).

### FS-LIC-4 Switching a module

Covers URS-LIC-005, 006.

On the same screen a user with `module.manage` switches a licensed module off or on. Each change needs the password and a reason of at least 10 characters and is written to the audit trail with a signature. Switching off deletes nothing; the data is untouched and available again when the module is switched on.

**Limits.** KG-002.

---

## 7. Platform: security

### FS-SEC-1 Configuration and transport

Covers URS-SEC-001, 002, 004, 006, 010.

- **Encryption in transit** is provided by the customer's reverse proxy or load balancer. The delivered container configuration listens on plain HTTP (KG-060).
- **Headers and origin.** The server sets standard security headers (helmet) and accepts browser requests only from the address in `CORS_ORIGIN`.
- **Secrets** are read from the environment at start (`backend/src/config/env.ts`). The server does not start without a database address and a token signing key of the minimum length.
- **Input validation.** Every API function validates its input against a schema; invalid input is refused with HTTP 400 "Validation failed" and changes nothing.
- **Time.** All time stamps come from the server clock. Synchronising that clock is the customer's responsibility (KG-048).

**Limits.** Permissive defaults (KG-061). Fixed seed password (KG-016).

### FS-SEC-2 Rate limiting, logging and health checks (In progress)

Covers URS-SEC-003, 005.

Uncommitted working copy: a request limit on sign-in addresses and a general limit on `/api` (refusal code `RATE_LIMITED`); structured JSON logs with passwords and tokens removed; `/health/live` and `/health/ready`; an optional `/metrics` address protected by `METRICS_TOKEN`.

An error reporter that posts alerts to a webhook is also in the working copy; see `docs/operations/monitoring-and-alerting.md`, written by its developer.

**Limits.** KG-012, KG-062. The monitoring system, alert rules and response are the customer's.

### FS-SEC-3 Public verification pages

Covers URS-SEC-007.

Three pages work without sign-in, each reached through a code printed as a QR code: certificate of analysis (`/verify/coa/<token>`), training certificate (`/verify/certificate/<token>`) and calibration label (`/verify/instrument/<token>`). Each returns a fixed, limited set of fields.

**Limits.** KG-063.

### FS-SEC-4 Security and performance testing

Covers URS-SEC-008, 009.

Not done. No penetration test (KG-070) and no load test (KG-071) exist. PQ-12 asks the customer to observe response times under normal use.

---

## 8. Platform: backup and recovery

### FS-BKP-1 Backup and restore

Covers URS-BKP-001 to 007.

- Because all records and files are in the database, a backup is one database dump.
- `scripts/backup.sh` writes a compressed dump (`pg_dump`, custom format), a SHA-256 checksum file and a manifest (times, versions, row counts of key tables, last migration), and removes sets older than the retention period.
- `scripts/restore.sh` verifies the checksum, refuses to run without an explicit confirmation of the target database name, restores, and prints row counts for comparison with the manifest.
- The procedure, the restore test and the evidence form are in `docs/operations/backup-and-restore.md`. Schedule, off-site copy, recovery objectives and the periodic restore test are the customer's.
- The VPS deployment script takes a dump before each upgrade and refuses to upgrade if it fails.

**Limits.** The scripts were checked for shell syntax only and have never been run; no restore has been tested (KG-080). The pre-upgrade dump exists in one deployment path only (KG-081).

---

## 9. Quality events

The quality-event module is a configurable workflow engine. CAPA, Change Control, Deviation and any further type are workflow types that the customer configures. The configuration is part of the customer's validated state.

### FS-QMS-1 Workflow configuration

Covers URS-QMS-001 to 003.

- **Types.** Settings > Master Data > Workflow Categories.
- **Workflows.** `/workflows`, builder at `/workflows/<id>/builder` (permission `workflow.update`): stages, actions per stage, target stage of each action, who may perform it (roles or users), approval policy, due time, forms.
- **Versioning.** Saving a changed workflow creates a new version. Records in progress stay on the version they were raised on; new records use the latest version.

**Limits.** A new version is effective at once; there is no review and approval step (KG-101). Deviation and Change Control are not delivered as ready-made workflows (KG-100).

### FS-QMS-2 Record life cycle

Covers URS-QMS-004 to 006, 010, 015 to 018, 020.

- **Raise.** From the module page `/modules/<typeId>`. Only on an active workflow. The record receives a unique sequential number.
- **Stage actions.** On the record page `/tickets/<id>`. The server refuses an action when the user is not among the allowed roles or users, when a required form of the stage has not been submitted, when the record is on hold, or when a risk criterion blocks it (FS-RISK-3).
- **Hold.** With a mandatory reason; resume lifts it.
- **Time line.** Every action with user and time.
- **Delete.** Marks the record as deleted with user and time; the row stays.
- **Child records.** A CAPA (or other type) can be raised from a record or a finding and stays linked both ways.

**Limits.** Closed and rejected records can still be edited (KG-108).

### FS-QMS-3 Approvals

Covers URS-QMS-007 to 009.

An approval policy on an action defines who must approve: one approver, any of a group, a required number, or a sequence. The creator of the record is refused as approver unless the policy allows it. Each decision is recorded with user, time and remarks.

**Limits.** Approvals are not electronic signatures (KG-030). Defects in some approval modes (KG-102). A rejection needs no reason (KG-103).

### FS-QMS-4 Due times, escalation and notification

Covers URS-QMS-011 to 014.

- Due times per stage, counted in business hours of a business calendar (`/admin/business-calendars`), with warning thresholds.
- The worker sweeps timers (every 15 minutes by default), marks warnings and breaches, and applies the escalation matrix (Settings > Master Data > Escalation Matrix): reassignment and an in-application notification (bell).
- An extension is requested with a reason and decided by another person with `sla.timer.extend.approve`.

**Limits.** Needs the worker and Redis; nothing reports that the worker is not running (KG-105). Hold does not move the deadline (KG-104). No screen to decide an extension (KG-106). No e-mail (KG-107).

### FS-QMS-5 Forms

Covers URS-QMS-019.

Forms are built under `/forms` and bound to workflow stages as optional or required. A submitted form is stored with the record and shown on it.

**Limits.** Deleting a form template deletes its submissions (KG-109).

---

## 10. Audit management

### FS-AUD-1 Audit register

Covers URS-AUD-001, 002, 010.

Audit > Register (`/audit/register`). A register entry holds scope, audit type, standard, auditor and a named approver. States: draft, pending approval, approved, rejected. Only a draft or rejected entry can be edited. Only the named approver can approve or reject; rejection needs a reason.

**Limits.** The approver may be the creator (KG-039). Creation and submission are not in the audit trail (KG-040).

### FS-AUD-2 Programme, findings, non-conformance, CAPA

Covers URS-AUD-003 to 006.

Approval creates a programme (`/audit/program`). It is started, findings are recorded with severity, and it is completed with a summary and score; no finding can be added afterwards. A finding other than an observation can be promoted to a non-conformance (`/audit/non-conformance`), and a CAPA raised from it (`/audit/capa`).

**Limits.** Findings are physically deleted (KG-110). A non-conformance can be closed while its CAPA is open (KG-111). CAPA status can be set freely, without effectiveness check or signature (KG-112).

### FS-AUD-3 Schedule, report, master data

Covers URS-AUD-007 to 009.

Schedule rules (`/audit/schedule`) create draft registers at their frequency (worker, daily; or "run now"). The audit report (`/audit/register/<id>/report`) is a printable page. Master data: audit types, focus areas, standards and clauses.

**Limits.** KG-105.

---

## 11. Document management

### FS-DMS-1 Document life cycle

Covers URS-DMS-001 to 006, 011, 012.

- **Create.** `/dms/new`: number `DOC-<year>-NNNN`, type, title, owner; content as text or as an uploaded file (up to 8 MB).
- **States.** Draft → in review ("Submit for Review") → effective ("Approve & Sign", with password) → retired ("Retire"). "Reject" returns to draft with a mandatory reason.
- **Versions.** The effective version is locked. "Revise" creates the next version as a draft. Earlier versions remain viewable under Version History.
- **Delete.** Only a draft; it is marked as deleted.

**Limits.** A second function can make a document effective without review or signature (KG-120). Content can be changed while in review (KG-122). The author can approve (KG-039). Revision of a file-based document and labelling of superseded versions (KG-121). Retirement needs no reason or signature (KG-126).

### FS-DMS-2 Periodic review

Covers URS-DMS-007.

Each effective document has a review due date (default 365 days after approval). The list can be filtered by "Review Due"; a daily worker job flags overdue reviews; "Mark Reviewed" records the review and sets the next date.

**Limits.** No reminder to the owner (KG-123). KG-105.

### FS-DMS-3 Read and understood

Covers URS-DMS-008.

Readers are assigned to an effective document; each acknowledges on the document page; the page lists who has and has not. If a training course of type document acknowledgement is linked, the acknowledgement completes it (FS-LMS-2).

**Limits.** The acknowledgement is a click, not a signature (KG-124).

### FS-DMS-4 Viewing and printing

Covers URS-DMS-009, 010.

Opening a document is recorded. "Print / PDF" prints the document with a footer stating that printed copies are uncontrolled.

**Limits.** No controlled-copy numbering, watermark or print log (KG-125, KG-042).

---

## 12. Training

### FS-LMS-1 Courses

Covers URS-LMS-001 to 003, 012.

Training > Courses (`/lms/admin/courses`). A course has modules and lessons with content. States: draft → in review → published (with password) → retired. A course in review or published cannot be edited; a change needs "new version".

**Limits.** Content limits (KG-130). Review cannot be rejected; retirement unsigned (KG-131). A new version does not copy exams (KG-132). Classroom sessions not implemented (KG-136). An earlier, simpler Training module is still present at `/training` (KG-137).

### FS-LMS-2 Assignment and training matrix

Covers URS-LMS-004, 008, 009, 011.

Assignments (`/lms/admin/assignments`) to users, roles, departments or sites. The training matrix (`/lms/admin/matrix`) defines required courses per role, department, site or job function; "sync" enrols everyone who matches, and a new user is enrolled on creation. Learners work from My Training (`/lms/my`).

**Limits.** No scheduled job for expiry, overdue status or reminders; re-assignment happens when sync is run (KG-134). Completion through document acknowledgement is not in the audit trail (KG-135).

### FS-LMS-3 Exams, grading, certificates

Covers URS-LMS-005 to 007, 013.

Exams are graded on the server; correct answers are not sent to the browser. Pass mark and number of attempts are enforced. Submission is signed with the password where the exam requires it. Written answers go to Results (`/lms/admin/grading`). A pass on the final exam issues a certificate `CERT-<year>-NNNN` with expiry date and a QR code for public verification.

**Limits.** Time limit not enforced by the server, and other exam limits (KG-133). A learner with the grading permission can grade their own attempt (KG-039). KG-032.

### FS-LMS-4 Reports

Covers URS-LMS-010.

Reports (`/lms/admin/reports`, permission `lms_report.read`): compliance per course and user, transcript per user, CSV export of enrolments.

---

## 13. Laboratory

### FS-LIMS-1 Master data, methods, test definitions, specifications

Covers URS-LIMS-001 to 004.

Laboratory > Configuration (`/lims/config`): products, analytes, units, sampling points, customers, suppliers, laboratories, equipment, storage, methods, test definitions, panels, specifications. A specification version is a draft until approved; approval supersedes the previous approved version for the same product, stage, grade and market; an approved version cannot be edited or deleted; "revise" copies it into a new draft.

**Limits.** Methods are created as approved (KG-140). Draft test definitions can be assigned (KG-141). Specification approval is unsigned and may be done by the author (KG-142).

### FS-LIMS-2 Samples and chain of custody

Covers URS-LIMS-005 to 007.

Samples (`/lims/samples`). Registration gives a sample number `SMP-<year>-NNNN` and an analytical reference number from an atomic counter, checks that the batch belongs to the product, and calculates the number of containers to sample from the sampling plan. Receipt is recorded against a checklist; an incomplete or failed checklist cannot be accepted. Every movement adds a custody entry; entries have no edit or delete function. Aliquots are linked to their parent.

### FS-LIMS-3 Testing

Covers URS-LIMS-008 to 014.

- **Assignment** copies the limits of the current approved specification onto the test, so later specification changes do not alter tests in progress.
- **Start and entry checks.** Method approved and validation not expired; analyst authorised for the method; instrument in service and not past its calibration due date. Each refusal has its own code.
- **Evaluation.** A numeric result is rounded half up to the decimals of the specification and classified pass, out of trend (inside specification, outside alert limits) or out of specification.
- **Change of a result** needs a reason of at least 10 characters; the earlier value stays in the history.
- **Calculations.** Where an approved formula is bound to the method, a typed-in result is refused (`FORMULA_REQUIRED`); the result comes from the calculation, and the formula version, inputs, steps and unrounded value are stored (`backend/src/lib/lims-calc.ts`; unit-tested). Formulas are versioned and approved with signature by a person other than the author.
- **Review.** By a second person with signature; refused for the analyst, for an incomplete test, and for an instrument test without a raw data file. A reviewed test is locked.

**Limits.** KG-143 (no specification), KG-144 (checks are conditional), KG-145 (text results), KG-146 (six calculation types), KG-147 (reviewer check).

### FS-LIMS-4 Disposition and investigations

Covers URS-LIMS-015 to 017.

- **Disposition.** Release or rejection of a sample with signature. Release is refused while a test is unreviewed, a result is out of specification, or an investigation is open.
- **Investigations.** Laboratory > Investigations (`/lims/oos`). An out-of-specification or out-of-trend result opens one automatically. Phases with a checklist; closure with classification and signature; closing as laboratory error returns the test for repeat. A CAPA can be raised and stays linked.

**Limits.** A second, unsigned function can set a sample to released (KG-148). Investigation limits (KG-149).

### FS-LIMS-5 Quality-control charts and stability

Covers URS-LIMS-018, 019.

Control results are plotted against target mean and standard deviation and flagged by control rules (`/lims/qc`; statistics unit-tested). Stability studies (`/lims/stability`): protocol approved by a second person with signature; pull schedule generated from conditions and time points; a pull registers a stability sample; chamber excursions are recorded and closed with signature.

**Limits.** A rejected control result does not block testing (KG-150). The "pull due" flag needs the worker (KG-105).

### FS-LIMS-6 Certificate of analysis, batches, retained samples

Covers URS-LIMS-020 to 023.

- **Certificate** (`/lims/coa`): generated from reviewed results, issued with signature by a person other than its creator, revocable with signature, verifiable through its QR code.
- **Batches** (`/lims/batches`): registration checks dates, shelf life, supplier status and duplicates; a new batch is in quarantine; a change needs a signature.
- **Release** (`/lims/release`): readiness is shown and re-checked; a quality-control usage decision and a quality-assurance release by two different persons, each signed.
- **Retained samples** (`/lims/retained`): quantity, location, retention date; withdrawals; destruction only after the retention date, with the signatures of the user and a witness.

**Limits.** Certificate issue does not check for out-of-specification results or disposition (KG-151).

### FS-LIMS-7 Laboratory resources and analyst authorisation

Covers URS-LIMS-024, 025.

Laboratory > Resources (`/lims/resources`): reagents, reference and working standards, solutions (from approved recipes), columns; quarantine, release by a second person with signature, expiry and stock. Analyst authorisations per method, for a period, granted by another person with signature, revocable.

**Limits.** Resources are not linked to the tests they are used in (KG-152).

### FS-LIMS-8 Monitoring, logbook, files, reports

Covers URS-LIMS-026 to 031.

- **Monitoring** (`/lims/monitoring`): environmental and water results per sampling point with signature, evaluated against alert and action limits; an action-level result opens an excursion. Media fills.
- **Equipment logbook** (`/lims/equipment/<id>`): entries without edit or delete; use in a test is logged automatically; calibration records with due date; a failed calibration sets the equipment out of service.
- **Raw data files**: stored with SHA-256; duplicates refused; withdrawn with reason but never deleted; locked with the reviewed test.
- **Reports** (`/lims/reports`, `/lims/samples/<id>/record`): analytical record, product quality review with capability indices, turnaround time, workload.
- **Instrument result import**: In progress and incomplete; not usable (KG-155).

**Limits.** Fixed monitoring limits (KG-153). File limits and unlogged downloads (KG-154). Laboratory equipment is separate from the Calibration module (KG-156).

---

## 14. Calibration

### FS-CAL-1 Register, plans, providers

Covers URS-CAL-001, 002, 014.

Instruments (`/calibration/instruments`) with unique code, category, criticality, location, serial number. One active plan per instrument with points, tolerances and interval; a change is a new plan version. Providers and reference standards under Calibration > Configuration.

### FS-CAL-2 Calibration event

Covers URS-CAL-003 to 005, 010, 011, 015.

Events (`/calibration/events`): scheduled → in progress → submitted → reviewed → approved. As-found readings are required for every point. The server calculates each error and the pass or fail result, with the tolerance limit counted as pass. A reference standard that is not valid at the time of use prevents submission. Approval sets the next due date from the interval. A daily worker job sets "due soon" and "overdue" and schedules the next periodic event.

**Limits.** Approval can skip review (KG-160). Signatures without credential and without second-person rule (KG-031, KG-039). KG-105.

### FS-CAL-3 Out of tolerance and instrument status

Covers URS-CAL-006 to 008, 016.

Out of Tolerance (`/calibration/oot`): impact assessment with disposition and justification, approved by quality assurance; where configured, a failed calibration cannot be approved without it. A failed calibration sets the instrument out of service; return to service needs a later pass. A deviation, CAPA or risk can be raised from the assessment.

**Limits.** The assessment is raised by hand and its approval does not check submission (KG-161). Instrument status does not block use in other modules (KG-162). Records raised from here bypass the workflow engine (KG-165).

### FS-CAL-4 Checks, labels, certificate, measurement system analysis

Covers URS-CAL-009, 012, 013.

In-use checks (`/calibration/checks`) with a result calculated from limits; a failed check can set the instrument out of service. Instrument label with QR code for public verification. Gauge repeatability and reproducibility studies with a calculated result.

**Limits.** The certificate is not shown in the user interface (KG-163). Study approval unsigned (KG-164).

---

## 15. Risk management

### FS-RISK-1 Frameworks, registers, scoring

Covers URS-RISK-001 to 003, 011.

Risk > Configuration (`/risk/config`): frameworks with factors, rating levels, score formula, risk levels and matrix. Risks (`/risk/risks`) are numbered `RISK-<year>-NNNN` in registers. The server calculates score and level from the ratings and sets the next review date from the level.

**Limits.** Risks and controls can be physically deleted (KG-043).

### FS-RISK-2 Assessment, controls, acceptance, review

Covers URS-RISK-004 to 007.

Assessments (`/risk/assessments`) line by line, approved with password. Controls (`/risk/controls`) with verification of effectiveness. Acceptance of residual risk with justification and password, and with a second person's approval where the risk level requires it. Reviews (`/risk/reviews`) with outcome.

**Limits.** The author can approve an assessment (KG-039). Control verification is unsigned (KG-170). A status function can set "accepted" without the acceptance step (KG-171).

### FS-RISK-3 Release gate, triggers, analytics

Covers URS-RISK-008 to 010.

A quality-event action and the issue of a certificate of analysis are refused while a linked risk is at an unacceptable level. Trigger rules raise risks from events in other modules. Heat map and analytics on Risk > Overview (`/risk/dashboard`).

**Limits.** The override permission is not checked and batch release is not gated (KG-172). Few triggers, silent on failure (KG-173).

---

## 16. Integrations

### FS-INT-1 ERP interface

Covers URS-INT-001 to 005.

Address `/api/integrations/erp/`. Authentication by a secret key in the header `X-Api-Key`, compared in constant time; with no `ERP_API_KEY` configured the interface answers "not found". `POST goods-receipt` creates a quarantined batch; a repeated message creates nothing; the same batch number with another goods receipt number is refused. `GET batch-status` returns status only. The interface cannot release or approve anything.

Instrument result import and outgoing webhooks are In progress and incomplete (KG-155).

**Limits.** Interface actions are not attributed to a named interface actor in the audit trail (KG-049).
