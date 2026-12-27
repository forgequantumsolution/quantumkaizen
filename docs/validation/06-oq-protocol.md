# Operational Qualification Protocol

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 06 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose

To show that each function works as specified in the functional specification, across its operating range, including refusal of what must be refused.

## 2. Scope

150 test cases with 535 steps:

| Section | Area | Tests | Steps |
|---|---|---|---|
| 6.1 | Access control | 17 | 63 |
| 6.2 | Audit trail | 10 | 35 |
| 6.3 | Electronic signature | 8 | 18 |
| 6.4 | Licensing and module toggles | 14 | 57 |
| 6.5 | Security | 6 | 15 |
| 6.6 | Backup and recovery | 3 | 13 |
| 6.7 | Quality events | 16 | 45 |
| 6.8 | Audit management | 7 | 21 |
| 6.9 | Document management | 10 | 29 |
| 6.10 | Training | 9 | 29 |
| 6.11 | Laboratory | 28 | 136 |
| 6.12 | Calibration | 10 | 37 |
| 6.13 | Risk management | 8 | 26 |
| 6.14 | Integrations | 4 | 11 |

Execute only the sections for modules the customer has licensed and will use, plus sections 6.1 to 6.6, which apply to every installation. Record sections not executed, with the reason, in section 4.

44 test cases contain steps that are expected to fail today because they test a requirement the software does not yet meet. They are marked. 21 test cases cover functions that were in progress and unreleased when this protocol was written; they are marked and must be confirmed against the release.

Tests were written from the source code and have not been dry-run. Screen labels and messages may differ in detail; record such differences as observations, not failures, when the behaviour is as expected.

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

Sections not executed and reason: ________________________________________________

| Tester (name) | Initials | Signature | Test account(s) used |
|---|---|---|---|
| | | | |
| | | | |
| | | | |

## 5. Prerequisites

1. Installation qualification of this environment completed and approved.
2. A dedicated validation environment with its own database. Never production.
3. Background worker and Redis running (IQ-09).
4. Two sites exist. Master data needed by each section is described in its tests.
5. Test accounts and roles:

| Account | Role | Purpose |
|---|---|---|
| TA-ADMIN | SUPER_ADMIN | Administration steps. Never used to prove a restriction, because SUPER_ADMIN bypasses permission checks and some second-person rules. |
| TA-USER-A, TA-USER-B | OQ_FULL: every functional permission, no administration permission, no `site.view_all` | First and second person in every workflow. Site 1. |
| TA-USER-C | OQ_CAPA_ONLY: the five `wf_type` permissions of the CAPA type and `ticket` read; where a test says so, also the permissions named in that test | Per-type access and third-person steps. |
| TA-READ | OQ_READ: only permissions ending in `.read` | Negative tests of change functions. |
| TA-NONE | OQ_NONE: no permissions | Negative tests of read functions. |
| TA-SITE2 | OQ_FULL, assigned to site 2 | Site restriction. |

Each account belongs to one named tester for the duration of the test. Record the mapping of account to person in the execution record. Create the roles under Settings > Master Data > Roles and Access Control before testing; their creation is itself evidence for OQ-ACC.

## 6. Test cases

## 6.1 Access control

### OQ-ACC-01 Sign-in with valid and invalid credentials

**Requirements:** URS-ACC-002, URS-ATR-005

**Prerequisites:** TA-USER-A exists and is active.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | On `/login` enter TA-USER-A's e-mail and a wrong password. | Refused with "Invalid credentials". The message does not say whether the e-mail exists. |  |  |  |
| 2 | Enter an e-mail that has no account, any password. | Same message as step 1. |  |  |  |
| 3 | Enter TA-USER-A's e-mail and correct password. | Signed in; the dashboard opens. |  |  |  |
| 4 | As TA-ADMIN open Audit Trail (`/admin/audit-trail`), filter module SECURITY. | Two LOGIN_FAILED entries (reasons "Incorrect password" and "No account for this address") and one LOGIN entry for TA-USER-A, each with time and IP address. No password appears anywhere. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-02 Account lock after repeated wrong passwords

**Requirements:** URS-ACC-004, URS-ATR-005

**Prerequisites:** `LOGIN_MAX_ATTEMPTS` = N and `LOGIN_LOCK_MINUTES` = M recorded in IQ-06. TA-USER-B not locked.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter a wrong password for TA-USER-B N times. | Each attempt refused with "Invalid credentials". |  |  |  |
| 2 | Enter the correct password. | Refused with HTTP 423 and a message that the account is locked, stating the minutes remaining. |  |  |  |
| 3 | Check the audit trail (SECURITY). | The Nth failed entry has the reason "Incorrect password — account locked for M minutes"; the attempt in step 2 has the reason "Account is locked". |  |  |  |
| 4 | Wait M minutes and sign in with the correct password. | Signed in. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-03 Password rule

**Requirements:** URS-ACC-003

**Prerequisites:** TA-ADMIN.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | In Settings > User Management create a user with the password `Short1!`. | Refused: at least 10 characters. |  |  |  |
| 2 | Try `alllowercase1!`, `ALLUPPERCASE1!`, `NoDigitsHere!!`, `NoSymbol12345`. | Each refused: needs upper-case, lower-case, digit and symbol. |  |  |  |
| 3 | Try `Valid-Pass-2026`. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-04 Password expiry

**Requirements:** URS-ACC-005

**Prerequisites:** A test environment where `PASSWORD_MAX_AGE_DAYS` can be set to 1 and a user whose password is older than 1 day.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Sign in as that user with the correct password. | Refused with HTTP 403 and code `PASSWORD_EXPIRED`; the sign-in page offers to set a new password. |  |  |  |
| 2 | Set a new password equal to the current one. | Refused: the new password must differ. |  |  |  |
| 3 | Set a valid new password, then sign in with it. | Signed in. The audit trail has an entry for the user with field "password", value "changed (expired)". |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-05 Unique user identity

**Requirements:** URS-ACC-001, URS-ACC-010

**Prerequisites:** TA-ADMIN. A deactivated test user D exists.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a new user with the e-mail of TA-USER-A. | Refused (already in use). |  |  |  |
| 2 | Create a new user with the e-mail of the deactivated user D. | Refused. |  |  |  |
| 3 | Create a new user with the employee id of TA-USER-A. | Refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-06 Deactivated user

**Requirements:** URS-ACC-010

**Prerequisites:** TA-USER-B signed in on a second browser.

**Note:** Expected to FAIL at the time of writing (known gap KG-013). Record the actual result and raise a deviation; do not change the expected result. Applies to step 3: record how long the open session keeps working.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN deactivate TA-USER-B (Settings > User Management). | User shown as inactive. The user still exists in the list; no delete option removes it. |  |  |  |
| 2 | In a third browser try to sign in as TA-USER-B. | Refused with "Invalid credentials"; LOGIN_FAILED entry with reason "Account is deactivated". |  |  |  |
| 3 | In the second browser (session opened before deactivation) open any record. | Refused: the session no longer works. |  |  |  |
| 4 | Reactivate TA-USER-B. | User can sign in again. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-07 Permission enforced on the server (negative)

**Requirements:** URS-ACC-008, URS-ACC-009

**Prerequisites:** TA-READ (read permissions only) and TA-NONE (no permissions). REST client.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Sign in as TA-READ. Open Laboratory > Samples, Documents, Calibration > Instruments. | Lists open. No create, edit, approve or delete control is shown. |  |  |  |
| 2 | With TA-READ's token send `POST /api/samples` with a valid body (copied from a request made by TA-USER-A). | HTTP 403, message "Missing required permission: sample.create". No sample created. |  |  |  |
| 3 | With TA-READ's token send `POST /api/dms/documents`, `POST /api/calibration/instruments`, `POST /api/risk/registers` (valid bodies). | Each HTTP 403 naming the missing permission. Nothing created. |  |  |  |
| 4 | Sign in as TA-NONE. | Signed in; no module appears in the menu. |  |  |  |
| 5 | With TA-NONE's token send `GET /api/samples`, `GET /api/dms/documents`, `GET /api/users`, `GET /api/audit-trail`. | Each HTTP 403. |  |  |  |
| 6 | Send `GET /api/samples` with no token and with an altered token. | HTTP 401 both times. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-08 Functions that need sign-in only (negative)

**Requirements:** URS-ACC-008

**Prerequisites:** TA-NONE. Records exist in several modules.

**Note:** Expected to FAIL at the time of writing (known gap KG-018). Record the actual result and raise a deviation; do not change the expected result. Applies to steps 1 and 3.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | With TA-NONE's token send `GET /api/search?q=<text that matches a document title and a sample number>`. | HTTP 403, or an empty result. No record of a module TA-NONE cannot read is returned. |  |  |  |
| 2 | With TA-NONE's token send `GET /api/dashboard/overview`. | No figures of modules TA-NONE cannot read. |  |  |  |
| 3 | With TA-NONE's token send `GET /api/users/directory`. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-09 Deny overrides grant

**Requirements:** URS-ACC-007

**Prerequisites:** TA-USER-A has `document.create` through role OQ_FULL.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN open Settings > Access Control, select TA-USER-A, and add a DENY for `document.create`. | Saved. The matrix shows the permission as denied with its source. |  |  |  |
| 2 | Within one minute, as TA-USER-A open Documents. | The "new document" control is not shown. `POST /api/dms/documents` returns 403. |  |  |  |
| 3 | As TA-ADMIN check the audit trail for the user. | An entry shows the permission set before and after, with TA-ADMIN as actor. |  |  |  |
| 4 | Remove the DENY. | TA-USER-A can create documents again within one minute. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-10 Per-workflow-type access to quality events

**Requirements:** URS-ACC-017

**Prerequisites:** Two workflow types exist, e.g. CAPA and Deviation, each with an active workflow. Role OQ_CAPA_ONLY holds only the five `wf_type` permissions of CAPA; TA-USER-C has that role.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-C open the menu. | CAPA is listed; Deviation is not. |  |  |  |
| 2 | Open `/tickets`. | Only CAPA records are listed. |  |  |  |
| 3 | With TA-USER-C's token send `POST /api/tickets` with the Deviation workflow id. | HTTP 403 naming the missing `wf_type.<id>.create` permission. |  |  |  |
| 4 | With TA-USER-C's token send `GET /api/tickets/<id of a Deviation record>`. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-11 Site restriction

**Requirements:** URS-ACC-011

**Prerequisites:** Two sites. TA-SITE2 is assigned to site 2 and does not hold `site.view_all`. Quality-event records exist at both sites.

**Note:** Expected to FAIL at the time of writing (known gap KG-021). Record the actual result and raise a deviation; do not change the expected result. Applies to step 3.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-SITE2 open `/tickets`. | Only records of site 2 are listed. The site selector offers only site 2. |  |  |  |
| 2 | With TA-SITE2's token request the ticket list with the id of site 1 as the site filter. | Records of site 2 only (the filter cannot widen access). |  |  |  |
| 3 | As TA-SITE2 open Calibration > Instruments and Risk > Risks. | Only records of site 2 are listed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-12 Who holds a permission; access matrix export

**Requirements:** URS-ACC-012

**Prerequisites:** TA-ADMIN.

**Note:** The list does not subtract per-user deny entries (KG-019). Test with a user who has a deny and record the result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Request `GET /api/access/who-can/coa.issue` (or use the Access Control screen). | Lists the roles, departments and individually granted users that hold the permission. |  |  |  |
| 2 | In Settings > Access Control export the matrix. | A CSV file downloads listing roles/users against permissions. |  |  |  |
| 3 | Compare the export for TA-USER-A and TA-READ with their configured roles. | Equal. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-13 Self-registration is closed

**Requirements:** URS-ACC-016

**Prerequisites:** REST client.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send `POST /api/auth/register` with a new e-mail, name and a valid password. | HTTP 403, "Sign-up is closed. Ask an administrator to create your account." No user created. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-14 Session idle timeout and maximum length

**Requirements:** URS-ACC-013

**Prerequisites:** `SESSION_IDLE_TIMEOUT_MINUTES` = I (IQ-06). For the test I may be set to a short value on the test environment.

**Note:** Feature is In progress (see KG-013). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Sign in as TA-USER-A and leave the browser untouched for I minutes. | A warning is shown before the end; then the user is signed out and the sign-in page is shown. |  |  |  |
| 2 | Copy the token at sign-in; after I minutes without any request send `GET /api/auth/me` with it. | HTTP 401. |  |  |  |
| 3 | Work continuously for longer than I minutes. | Session stays open. |  |  |  |
| 4 | Record the result of `GET /api/auth/session-policy`. | `idleTimeoutMinutes` = I. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-15 Multi-factor authentication

**Requirements:** URS-ACC-014, URS-ATR-005

**Prerequisites:** TA-USER-A, an authenticator app.

**Note:** Feature is In progress (see KG-010). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A open Profile > Sign-in security, enter the password, scan the code, enter the 6-digit code, choose "Switch on MFA". Save the recovery codes. | MFA shown as on. Recovery codes displayed once. |  |  |  |
| 2 | Sign out. Sign in with e-mail and password. | A code is asked for; no access before it is entered. |  |  |  |
| 3 | Enter a wrong code. | Refused. Audit trail has a failed-code entry. |  |  |  |
| 4 | Enter the current code. | Signed in. |  |  |  |
| 5 | Sign out and sign in using a recovery code; then try the same recovery code again. | First use accepted; second use refused. |  |  |  |
| 6 | As TA-ADMIN remove MFA from TA-USER-A (`DELETE /api/auth/mfa/users/<id>`), then as TA-READ try the same call. | TA-ADMIN: done and recorded in the audit trail. TA-READ: HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-16 Sign-out

**Requirements:** URS-ACC-018

**Prerequisites:** TA-USER-A signed in; token copied.

**Note:** Expected to FAIL at the time of writing (known gap KG-013). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Choose sign out. | Sign-in page shown. |  |  |  |
| 2 | Send `GET /api/auth/me` with the copied token. | HTTP 401. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ACC-17 Single sign-on (OpenID Connect)

**Requirements:** URS-ACC-015, URS-ATR-005

**Prerequisites:** Test environment configured with the customer identity provider (`SSO_OIDC_ISSUER`, `SSO_OIDC_CLIENT_ID`, `SSO_OIDC_REDIRECT_URI`). Identity-provider accounts: one whose e-mail equals TA-USER-A, one whose e-mail has no account in the application, one whose e-mail equals a deactivated user.

**Note:** Feature is In progress (see KG-011). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open the sign-in page. | A single sign-on button is shown. |  |  |  |
| 2 | Sign in through the identity provider as TA-USER-A. | Signed in as TA-USER-A with the permissions held in the application. A sign-in event is in the audit trail. |  |  |  |
| 3 | Sign in with the identity-provider account that has no application account. | Refused; no account is created. |  |  |  |
| 4 | Sign in with the account of the deactivated user. | Refused. |  |  |  |
| 5 | Set `SSO_PASSWORD_LOGIN=admins_only`, restart, and sign in with e-mail and password as TA-USER-A, then as TA-ADMIN. | TA-USER-A refused; TA-ADMIN accepted (emergency access). |  |  |  |
| 6 | Deactivate TA-USER-A at the identity provider only, and use the still-open application session. | Record the behaviour: the application session continues until its timeout (see KG-013). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.2 Audit trail

### OQ-ATR-01 Create, change and soft delete are recorded

**Requirements:** URS-ATR-001, URS-ATR-002

**Prerequisites:** TA-USER-A. Audit Trail screen as TA-ADMIN.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create a laboratory product (Laboratory > Configuration > Products, `/lims/products`). | Audit trail has a CREATE entry for the product with TA-USER-A's name, time and module LIMS. |  |  |  |
| 2 | Change the product name. | UPDATE entry with field, old value and new value. |  |  |  |
| 3 | Open the entry detail. | Shows user name, employee id, role, department, session id, IP address, request id, time with zone. |  |  |  |
| 4 | Delete the product. | A delete entry (DELETE or SOFT_DELETE) is recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-02 Audit trail cannot be changed or deleted (database level)

**Requirements:** URS-ATR-003, URS-ESG-003

**Prerequisites:** VALIDATION ENVIRONMENT ONLY. Database account used by the application; SQL tool.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Run `UPDATE "AuditTrailEntry" SET "userName" = 'x' WHERE id = (SELECT id FROM "AuditTrailEntry" WHERE hash IS NOT NULL LIMIT 1);` | Error: "audit records are append-only: UPDATE ... is not permitted". 0 rows changed. |  |  |  |
| 2 | Run `DELETE FROM "AuditTrailEntry" WHERE id = (SELECT id FROM "AuditTrailEntry" LIMIT 1);` | Error: "audit records are append-only: DELETE ... is not permitted". |  |  |  |
| 3 | Run the same UPDATE (any column) and DELETE on `"ESignature"` and `"AuditTrailReview"`. | Each refused with the append-only error. |  |  |  |
| 4 | In the application look for any edit or delete control on the Audit Trail screen; send `DELETE /api/audit-trail/<id>` and `PUT /api/audit-trail/<id>`. | No control. HTTP 404 (no such function). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-03 Integrity check of the audit trail

**Requirements:** URS-ATR-004

**Prerequisites:** TA-ADMIN with `audit_trail.read`.

**Note:** The check is manual (KG-041). A tamper test (disabling the trigger as database superuser, altering a row, confirming `intact: false`) may be added on a disposable validation database at the customer's discretion.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Request `GET /api/audit-trail/chain` (or use the integrity indicator on the Audit Trail screen). | `intact: true`, `checked` greater than 0, `breaks` empty. |  |  |  |
| 2 | Make a change, wait one minute, repeat. | `checked` has increased; `unsealed` is 0 or only entries of the last minute. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-04 View, filter and export; export is recorded

**Requirements:** URS-ATR-006, URS-ATR-007

**Prerequisites:** TA-ADMIN; TA-READ without `audit_trail.read`.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open `/admin/audit-trail`. Filter by module, by user and by date. | Only matching entries are listed. |  |  |  |
| 2 | Export. | A CSV file `audit-trail-<date>.csv` downloads. Times are in the configured zone, named in the column header. |  |  |  |
| 3 | Refresh the audit trail. | An EXPORT entry (record type AuditTrail, criticality CRITICAL) with TA-ADMIN and the filter used. |  |  |  |
| 4 | Request `GET /api/audit-trail/Product/<id of the product from OQ-ATR-01>`. | The complete history of that record. |  |  |  |
| 5 | With TA-READ's token request `GET /api/audit-trail` and `GET /api/audit-trail/export`. | HTTP 403 for both. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-05 Credentials are not written to the audit trail

**Requirements:** URS-ATR-009

**Prerequisites:** TA-ADMIN.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Reset the password of TA-USER-B to a known value V. Change your own password to W. | Done. |  |  |  |
| 2 | Export the audit trail for today and search the file for V, W and for the text "passwordHash". | None found. The password entries show only "changed". |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-06 Reason for change on a GxP value

**Requirements:** URS-ATR-010, URS-LIMS-011

**Prerequisites:** A test with an entered numeric result (see OQ-LIMS-08).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Change the entered result without a reason. | Refused, code `CHANGE_REASON_REQUIRED`. |  |  |  |
| 2 | Change it with a reason of 5 characters. | Refused. |  |  |  |
| 3 | Change it with a reason of 10 or more characters. | Saved. The test history shows the old value, new value, reason, user and time. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-07 Role and permission changes are recorded

**Requirements:** URS-ATR-005

**Prerequisites:** TA-ADMIN.

**Note:** Recording of permission changes on a role is not confirmed (KG-020). If the entries for adding and removing the permission are missing, raise a deviation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create role OQ_TEMP. Add permission `coa.issue` to it. Remove it again. | Saved. |  |  |  |
| 2 | Assign OQ_TEMP to TA-USER-B, then change back. | Saved. |  |  |  |
| 3 | Check the audit trail (module ADMIN). | Entries for: role created; permission added (naming `coa.issue`); permission removed; user role changed (old and new role). Each with TA-ADMIN and time. |  |  |  |
| 4 | Change the permissions of a department (Settings > Departments). | Entry with the permission set before and after. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-08 Periodic audit-trail review

**Requirements:** URS-ATR-008, URS-ESG-001

**Prerequisites:** TA-USER-A with `data_review.read` and `audit_review.sign`. Laboratory module available.

**Note:** The review record does not store its signature id (KG-038); confirm the signature from the audit trail (SIGN entry for AuditTrailReview). The function is not available without the Laboratory module (KG-004).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open Laboratory > Data Review (`/lims/data-review`), periodic review section. Choose module LIMS and last month. Preview. | Shows the number of entries, by action, with reason, critical and deletes. |  |  |  |
| 2 | Sign with outcome "issues raised" and no findings. | Refused, code `FINDINGS_REQUIRED`. |  |  |  |
| 3 | Sign with outcome "no issues", correct password, reason of 10 or more characters. | Review saved with reviewer, period, entry count. |  |  |  |
| 4 | Try to sign a review for a period that overlaps the one just reviewed. | Refused, HTTP 409, code `PERIOD_ALREADY_REVIEWED`. |  |  |  |
| 5 | Try a period that ends in the future. | Refused, code `PERIOD_IN_FUTURE`. |  |  |  |
| 6 | Check the status list. | LIMS shows "reviewed up to" the period end and the next due date (30 days later). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-09 Document and certificate viewing is recorded

**Requirements:** URS-ATR-012, URS-DMS-009

**Prerequisites:** An effective document and an issued certificate of analysis.

**Note:** Expected to FAIL at the time of writing (known gap KG-042). Record the actual result and raise a deviation; do not change the expected result. Applies to step 3.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-READ open the document (`/dms/<id>`). | Audit trail has a VIEW entry for the document with TA-READ and time. |  |  |  |
| 2 | As TA-READ open the certificate (`/lims/coa/<id>`). | VIEW entry for the certificate. |  |  |  |
| 3 | Print the document and download a raw data file. | PRINT and DOWNLOAD entries. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ATR-10 Background job actions are attributed to a system actor

**Requirements:** URS-ATR-013

**Prerequisites:** Worker running. A document whose review date is in the past.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Let the worker run its daily job (see OQ-LIC-12 for how to bring it forward). | The document is flagged overdue. |  |  |  |
| 2 | Check the audit trail entry for the flag. | Actor type is JOB with the name `job:<queue name>`; no personal user. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.3 Electronic signature

### OQ-ESG-01 Signature needs the signer's credential (negative)

**Requirements:** URS-ESG-001, URS-ESG-006

**Prerequisites:** A completed test awaiting review (see OQ-LIMS-10). TA-USER-B is not the analyst.

**Note:** Expected to FAIL at the time of writing (known gap KG-036). Record the actual result and raise a deviation; do not change the expected result. Applies to steps 4 and 5.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B choose to approve the review and leave the password empty. | Refused, code `SIGNATURE_REQUIRED`. Test still awaiting review. |  |  |  |
| 2 | Enter a wrong password. | Refused, HTTP 401, code `SIGNATURE_INVALID_CREDENTIALS`. Test unchanged. No signature listed for the test. |  |  |  |
| 3 | Enter TA-USER-A's password (another user's). | Refused as in step 2. |  |  |  |
| 4 | Check the audit trail (SECURITY). | The failed signature attempts are recorded. |  |  |  |
| 5 | Repeat the wrong password more than `LOGIN_MAX_ATTEMPTS` times. | The account is locked or further attempts are blocked. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-02 Signature needs a reason

**Requirements:** URS-ESG-005

**Prerequisites:** As OQ-ESG-01.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter the correct password and a reason of 9 characters. | Refused, code `SIGNATURE_REASON_TOO_SHORT`. |  |  |  |
| 2 | Enter the correct password and a reason of 10 characters. | Accepted; test reviewed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-03 Signature content

**Requirements:** URS-ESG-002, URS-ESG-004

**Prerequisites:** The signature made in OQ-ESG-02.

**Note:** The signature holds no hash of the signed content (KG-033).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open the test history / analytical record (`/lims/samples/<id>/record`). | Shows the signer's full name, date and time, and the meaning "Test review: APPROVED". |  |  |  |
| 2 | In the audit trail find the SIGN entry for the test. | Entry with action SIGN, the meaning, the reason, TA-USER-B and time. |  |  |  |
| 3 | In the database run `SELECT "entityType","entityId","meaning","userName","signedAt","auditEntryId" FROM "ESignature" ORDER BY "signedAt" DESC LIMIT 1;` | One row for record type SampleTest with the test id, the meaning, the name, the time and the id of the SIGN audit entry. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-04 Signer is always the signed-in user

**Requirements:** URS-ESG-001

**Prerequisites:** REST client. A step that needs a signature.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Copy the signing request made by TA-USER-B and add fields naming another user (for example `userId`, `user_id`, `signedBy` with TA-USER-A's id). Send it with TA-USER-B's token and password. | The step is either refused or signed as TA-USER-B. It is never signed as TA-USER-A. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-05 General signing endpoint is restricted (negative)

**Requirements:** URS-ESG-010

**Prerequisites:** TA-NONE. REST client.

**Note:** Expected to FAIL at the time of writing (known gap KG-034). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | With TA-NONE's token send `POST /api/audit/signatures` with a record type, the id of a record TA-NONE cannot read, a meaning "Approved" and TA-NONE's password. | HTTP 403. No signature created. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-06 Second person required

**Requirements:** URS-ESG-007, URS-LIMS-014

**Prerequisites:** A test completed by TA-USER-A, awaiting review.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A (the analyst) try to approve the review with correct password and reason. | Refused, HTTP 403, code `REVIEWER_IS_ANALYST`. |  |  |  |
| 2 | As TA-USER-B approve. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-07 Signature shown on printed copy

**Requirements:** URS-ESG-008

**Prerequisites:** An issued certificate of analysis; an approved document; a completed audit with report.

**Note:** Step 3 is not confirmed from the code (KG-050); record what the printout shows.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open and print the certificate of analysis. | Shows name, date and meaning of the issue signature and the reviewer(s). |  |  |  |
| 2 | Open the audit report (`/audit/register/<id>/report`). | Lists the signatures on the register and programme. |  |  |  |
| 3 | Print the approved document. | Shows approver name, date and meaning. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-ESG-08 Signature and change are stored together

**Requirements:** URS-ESG-009

**Prerequisites:** Review of the supplier's design; no practical black-box test.

**Note:** Expected to FAIL at the time of writing (known gap KG-032). Record the actual result and raise a deviation; do not change the expected result. Mitigation until fixed: the periodic audit-trail review compares signed steps with signature records.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Review KNOWN-GAPS KG-032 with the supplier and record whether the released version stores the signature in the same database transaction as the signed change. | Stored in the same transaction. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.4 Licensing and module toggles

### OQ-LIC-01 Module state is reported

**Requirements:** URS-LIC-001

**Prerequisites:** Licensed installation. TA-USER-A.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | With TA-USER-A's token request `GET /api/modules`. | HTTP 200. `mode: licensed`. Every module is listed with `state` (on / read_only / off), `licensed`, `enabled`, `expires_at`. |  |  |  |
| 2 | Compare with the Modules table in Settings > Modules and licence (as TA-ADMIN). | Equal. |  |  |  |
| 3 | With TA-USER-A's token request `GET /api/modules/admin` and `GET /api/license/history`. | HTTP 403 for both (needs `module.manage` or `license.manage`). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-02 Altered licence is refused (negative)

**Requirements:** URS-LIC-002

**Prerequisites:** TA-ADMIN. A copy of the valid licence file.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Change one character in the middle part of the licence text. In "Install a licence" paste it and continue. | Refused: "The licence signature is not valid. The file may have been changed." Code `LICENSE_INVALID`. Nothing installed. |  |  |  |
| 2 | Paste arbitrary text of 30 characters. | Refused: "This is not a licence file." |  |  |  |
| 3 | Check licence History. | No new entry. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-03 Licence for another installation is refused (negative)

**Requirements:** URS-LIC-003

**Prerequisites:** A validly signed licence issued by the supplier for a different deployment id (request one for this test).

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Paste it in "Install a licence". | Refused: "This licence was issued for a different installation..." Code `LICENSE_WRONG_DEPLOYMENT`. Nothing installed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-04 Licence install: preview, signature, history

**Requirements:** URS-LIC-010, URS-LIC-005, URS-ESG-001

**Prerequisites:** TA-ADMIN. A new valid licence for this installation that differs from the current one (for example a later expiry date).

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Paste the licence. Read the preview. | Shows customer, limits, and for each module the state now and after, and expiry. Nothing is installed yet (History unchanged). |  |  |  |
| 2 | Choose "Continue to sign". Enter a reason of 5 characters. | Refused: reason of at least 10 characters. |  |  |  |
| 3 | Enter a valid reason and a wrong password. | Refused, code `SIGNATURE_INVALID_CREDENTIALS`. Nothing installed. |  |  |  |
| 4 | Enter a valid reason and the correct password. | Installed. Panel shows the new licence, installed now by TA-ADMIN. |  |  |  |
| 5 | Open History. | New entry marked Current with date, user, customer, modules and reason; the earlier licence is still listed. |  |  |  |
| 6 | Check the audit trail (ADMIN). | SIGN entry, record type License, criticality CRITICAL, old and new licence id, reason, TA-ADMIN. A signature record with meaning "Licence installed". |  |  |  |
| 7 | As TA-USER-A (no `license.manage`) send `POST /api/license` with the same body. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-05 Unlicensed module is refused and hidden (negative)

**Requirements:** URS-LIC-004

**Prerequisites:** A licence that does not include one module M that has an API address (for example Calibration). TA-ADMIN (SUPER_ADMIN).

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN look at the menu. | Module M is not shown, although TA-ADMIN holds every permission. |  |  |  |
| 2 | Open the address of the module directly (for example `/calibration/dashboard`). | A page says the module is not available, with the reason. No data is shown. |  |  |  |
| 3 | With TA-ADMIN's token send `GET /api/calibration/instruments`. | HTTP 403, `error.details.code` = `MODULE_NOT_LICENSED`, message "... is not included in your licence." |  |  |  |
| 4 | Send `POST /api/calibration/instruments` with a valid body. | HTTP 403, same code. Nothing created. |  |  |  |
| 5 | Request `GET /api/auth/me`. | The permission list contains no `calibration*` or `msa_study*` permission. |  |  |  |
| 6 | In Settings > Modules and licence try to switch M on. | Refused: not included in the licence. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-06 Switch a module off and on

**Requirements:** URS-LIC-005, URS-LIC-006, URS-LIC-004, URS-ESG-001

**Prerequisites:** Module M licensed and on, with at least one record R. TA-ADMIN holds `module.manage`. TA-USER-A is signed in and has M open.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN switch M off with a reason of 5 characters. | Refused. |  |  |  |
| 2 | Switch off with a valid reason and a wrong password. | Refused, code `SIGNATURE_INVALID_CREDENTIALS`. M still on. |  |  |  |
| 3 | Switch off with a valid reason and the correct password. | M shown as off. |  |  |  |
| 4 | As TA-USER-A, within one minute, reload. | M has gone from the menu. Its address shows the "not available" page. |  |  |  |
| 5 | With TA-USER-A's token read record R through the API and try to create a record in M. | Both HTTP 403, code `MODULE_DISABLED`, message "... is switched off." |  |  |  |
| 6 | Check the audit trail. | SIGN entry for ModuleSetting M: field enabled, old value true, new value false, reason, TA-ADMIN, CRITICAL. Signature record "Module switched off". |  |  |  |
| 7 | Switch M on (reason, password). | M on. Record R is present and unchanged; its audit trail history is complete. Signature record "Module switched on". |  |  |  |
| 8 | As TA-USER-A (no `module.manage`) send `PUT /api/modules/<M>` with `{enabled:false, reason, credential}`. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-07 Sub-module follows its parent

**Requirements:** URS-LIC-008

**Prerequisites:** Laboratory licensed with sub-module Stability on.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Switch Stability off (signed). Open `/lims/stability` and send `GET /api/stability`. | Not available page; HTTP 403 `MODULE_DISABLED`. The rest of the Laboratory module works. |  |  |  |
| 2 | Switch Stability on. Switch Laboratory off. | Laboratory and all its sub-modules (Stability, Monitoring, Batch release) are off; `GET /api/stability`, `/api/monitoring/points`, `/api/batch-releases` each return 403. |  |  |  |
| 3 | Switch Laboratory on. | All available again. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-08 Expired licence: grace period, then read-only

**Requirements:** URS-LIC-007, URS-LIC-001

**Prerequisites:** Two test licences from the supplier for this installation: (a) module M expired yesterday with grace 30 days; (b) module M expired 40 days ago with grace 30 days. M has records.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Install (a). | M is on. The Modules table shows it as expired and in its grace period, with days left negative. |  |  |  |
| 2 | Create a record in M. | Accepted. |  |  |  |
| 3 | Install (b). | M is shown as read-only. |  |  |  |
| 4 | As TA-USER-A open records of M, open a report, export or print one. | All possible. A read-only notice is shown. No create, edit or approve control is shown. |  |  |  |
| 5 | With TA-USER-A's token send a create (POST) and an edit (PUT or PATCH) request to M. | HTTP 403, code `MODULE_READ_ONLY`, message "... is read-only because its licence has expired..." |  |  |  |
| 6 | Request `GET /api/auth/me`. | Of M's permissions only those ending in `.read` remain. |  |  |  |
| 7 | Install the normal licence again. | M fully available; records unchanged. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-09 No licence: platform stays available

**Requirements:** URS-LIC-011

**Prerequisites:** A disposable test environment with `LICENSE_REQUIRED=true` and no licence installed.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution. Step 4 is expected to FAIL (KG-004).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Sign in as TA-ADMIN. | Signed in. Panel shows "No licence" and that no module is available. |  |  |  |
| 2 | Open Settings > User Management, Roles, Audit Trail, Modules and licence. | All work. |  |  |  |
| 3 | Request `GET /api/samples`, `/api/dms/documents`, `/api/calibration/instruments`, `/api/risk/registers`. | Each HTTP 403 `MODULE_NOT_LICENSED`. |  |  |  |
| 4 | Open Laboratory > Data Review periodic audit-trail review. | Available (the audit-trail review is a platform function). |  |  |  |
| 5 | Install a valid licence. | Licensed modules become available at once. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-10 User and site limits

**Requirements:** URS-LIC-009

**Prerequisites:** A test licence with named users = current number of active users, and sites = current number of active sites.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a new active user. | Refused, HTTP 409: the licence covers N active users and all are in use. |  |  |  |
| 2 | Reactivate a deactivated user. | Refused as step 1. |  |  |  |
| 3 | Create a new site. | Refused, HTTP 409. |  |  |  |
| 4 | Sign in as an existing user and work. | Not affected. |  |  |  |
| 5 | Deactivate one user, then create a new one. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-11 Quality-event sub-modules

**Requirements:** URS-LIC-004, URS-ACC-017

**Prerequisites:** A licence that includes `qms` and `qms.capa` but not `qms.deviation`. Workflow types CAPA and Deviation exist with records.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution. Quality events are blocked through permissions, not by address (KG-005); this test is the confirmation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN open the menu and `/tickets`. | CAPA is listed; Deviation is not. Only CAPA records are listed. |  |  |  |
| 2 | Send `POST /api/tickets` with the Deviation workflow id. | HTTP 403. Nothing created. |  |  |  |
| 3 | Send `GET /api/tickets/<id of a Deviation record>` and `POST /api/tickets/<id>/transition`. | HTTP 403 for both. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-12 Background jobs skip an unavailable module

**Requirements:** URS-LIC-012

**Prerequisites:** Test environment, worker running. Calibration switched off; an instrument whose calibration due date has passed and is still shown as calibrated.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution. The hand-run commands `npm run audit:sweep` and `npm run calibration:sweep` do not check module state (KG-003); do not use them for this test.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Let the worker run its daily job (on the test environment set `AUDIT_SCHEDULE_CRON` to a time a few minutes ahead and restart the worker). | The instrument status is unchanged and no calibration event is created. The job result reports the calibration step as skipped. |  |  |  |
| 2 | Switch Calibration on and let the job run again. | Status refreshed to overdue. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-13 Links to an unavailable module

**Requirements:** URS-LIC-014

**Prerequisites:** Risk management switched off. A sample ready for certificate issue; a finding.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Issue a certificate of analysis for the sample (signed, second person). | Issued; the risk release gate does not block and no error is shown. |  |  |  |
| 2 | From the finding choose to raise a risk. | Refused, HTTP 409: "Risk management is not available, so risk work cannot be raised from this record." Or the option is not shown. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIC-14 Expiry warning

**Requirements:** URS-LIC-013

**Prerequisites:** A test licence in which module M expires in 20 days. TA-ADMIN.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution. Display in the notification bell is not confirmed (KG-007).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Request `GET /api/modules`. | `warnings` contains M with `days_left` = 20. |  |  |  |
| 2 | Open the application as TA-ADMIN and check the notification bell and Settings > Modules and licence. | A warning that M expires in 20 days is shown. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.5 Security

### OQ-SEC-01 Sign-in rate limit

**Requirements:** URS-SEC-003

**Prerequisites:** `AUTH_RATE_LIMIT_MAX` = X per `AUTH_RATE_LIMIT_WINDOW_SECONDS` (IQ-06). A script or REST client. Use an e-mail that has no account, so that no account is locked.

**Note:** Feature is In progress (see KG-012). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send X + 1 sign-in requests from one address within the window. | The first X are answered 401; the next is HTTP 429 with code `RATE_LIMITED`. |  |  |  |
| 2 | Wait for the window to end and sign in normally. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-SEC-02 Invalid input is refused

**Requirements:** URS-SEC-006

**Prerequisites:** TA-USER-A. REST client.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send `POST /api/samples` with an empty body. | HTTP 400 with a list of the invalid fields. Nothing created. |  |  |  |
| 2 | Send a request with a text of 10,000 characters in a name field and with `<script>alert(1)</script>` as a name. | Refused, or stored and later displayed as plain text. No script runs in the browser. |  |  |  |
| 3 | Send a single-quote and `; DROP TABLE` text in a search field. | Normal (empty) search result; no error 500. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-SEC-03 Security headers and origin

**Requirements:** URS-SEC-002

**Prerequisites:** Browser developer tools; REST client.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Inspect the response headers of any API call. | Includes `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `X-Frame-Options` or a frame-ancestors policy, and no `X-Powered-By`. |  |  |  |
| 2 | Send an API request with header `Origin: https://example.invalid`. | The response has no `Access-Control-Allow-Origin` for that origin. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-SEC-04 Public verification pages

**Requirements:** URS-SEC-007, URS-LIMS-020, URS-LMS-007, URS-CAL-012

**Prerequisites:** An issued certificate of analysis, a training certificate and an instrument label, each with its QR code. A browser that is not signed in.

**Note:** A revoked certificate still returns its number, product, batch and conclusion (KG-063).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Scan / open the certificate of analysis link (`/verify/coa/<token>`). | Shows valid, certificate number, product, batch, status, issue date, conclusion. No results, no user data. |  |  |  |
| 2 | Open the training certificate link (`/verify/certificate/<token>`). | Shows valid / expired, serial, course title, holder name, issue and expiry date only. |  |  |  |
| 3 | Open the instrument label link (`/verify/instrument/<token>`). | Shows instrument code, name, serial number, location, calibration status, last and next calibration date only. |  |  |  |
| 4 | Change one character of each token. | Not valid / not found; no data. |  |  |  |
| 5 | Revoke the certificate of analysis and open its link again. | Shown as not valid. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-SEC-05 Logs contain no secrets

**Requirements:** URS-SEC-005

**Prerequisites:** Access to the API log of the test environment.

**Note:** Feature is In progress (see KG-062). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Sign in with a known password P, make a signed step with it, and call an endpoint with a known token. | Done. |  |  |  |
| 2 | Search the log of that period for P and for the token. | Not found. Each request is one structured line with time, method, path, status and request id. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-SEC-06 API documentation is not public

**Requirements:** URS-SEC-002

**Prerequisites:** Browser not signed in.

**Note:** Expected to FAIL at the time of writing (known gap KG-018). Record the actual result and raise a deviation; do not change the expected result. The customer may block this address at the proxy as mitigation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open `/api/docs`. | Not reachable from outside the customer's network, or requires sign-in. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.6 Backup and recovery

### OQ-BKP-01 Backup run

**Requirements:** URS-BKP-001, URS-BKP-002, URS-BKP-003

**Prerequisites:** VALIDATION ENVIRONMENT. `scripts/backup.sh` installed; `DATABASE_URL` and `BACKUP_DIR` set.

**Note:** KG-080.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Run `scripts/backup.sh`. | Exit code 0. A `.dump` file, a `.sha256` file and a `.manifest` file with the same time stamp exist in `BACKUP_DIR`. |  |  |  |
| 2 | Run `sha256sum -c <file>.sha256` in `BACKUP_DIR`. | OK. |  |  |  |
| 3 | Read the manifest. | Shows start and end time, database name, server and tool versions, row counts of `AuditTrailEntry`, `ESignature`, `DocumentVersion`, `LimsFile`, and the last applied migration. |  |  |  |
| 4 | Set `BACKUP_RETENTION_DAYS=0` and run again. | A new set exists; earlier sets are removed; the log lists what was removed. |  |  |  |
| 5 | Run with a wrong `DATABASE_URL`. | Exit code not 0, an error message, and no `.dump` file left behind. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-BKP-02 Restore into an empty database

**Requirements:** URS-BKP-004, URS-BKP-006, URS-BKP-002

**Prerequisites:** VALIDATION ENVIRONMENT. A backup set from OQ-BKP-01. An empty target database and its connection string in `RESTORE_DATABASE_URL`.

**Note:** KG-080. Use the evidence form in docs/operations/backup-and-restore.md, section 7.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Before the backup used here was taken, record: number of audit trail entries, number of signatures, one document with a file, one raw data file (with its SHA-256), the result of `GET /api/audit-trail/chain`. | Recorded. |  |  |  |
| 2 | Change one byte of a copy of the dump and run `scripts/restore.sh` on the copy. | Refused: checksum mismatch. Target database untouched. |  |  |  |
| 3 | Run `scripts/restore.sh <file>.dump` without `--confirm`. | Refused; explains that `--confirm <database name>` is needed. |  |  |  |
| 4 | Run with `--confirm <target database name>`. | Exit code 0. Row counts printed equal those in the manifest. |  |  |  |
| 5 | Start the application against the restored database. Sign in. Repeat step 1. | All values equal. The document file and the raw data file open, and the raw data file's SHA-256 is equal. `intact: true`. |  |  |  |
| 6 | Record start and end time of the restore. | Duration is within the recovery time objective in docs/operations/backup-and-restore.md, section 2. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-BKP-03 Backup before upgrade

**Requirements:** URS-BKP-007

**Prerequisites:** Test environment, VPS deployment path (`deploy/deploy.sh`).

**Note:** Applies to the VPS path only (KG-081).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Deploy a new image tag. | The script writes `backups/pre-<tag>-<time>.sql.gz` before running migrations. |  |  |  |
| 2 | Make the dump fail (for example stop the database user's access) and deploy. | The script stops with "Backup failed — refusing to migrate". No migration is applied. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.7 Quality events

### OQ-QMS-01 Raise a record

**Requirements:** URS-QMS-004, URS-QMS-015

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A open the module page of the type (`/modules/<typeId>`) and raise a record. | Record created with a number of the form `<PREFIX>-FQS-NNN`; it is in Stage 1. |  |  |  |
| 2 | Raise a second record. | Number is the next in sequence; no duplicate. |  |  |  |
| 3 | Open the record (`/tickets/<id>`) time line. | Shows "raised" with TA-USER-A and time. |  |  |  |
| 4 | Set the workflow INACTIVE (as TA-ADMIN) and try to raise a record. | Refused: workflow is not active. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-02 Required form blocks the transition (negative)

**Requirements:** URS-QMS-006, URS-QMS-019

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type. A record in Stage 1 with the required form not submitted.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A perform "Submit". | Refused: the required form has not been submitted. Record stays in Stage 1. |  |  |  |
| 2 | Fill and submit the form, then perform "Submit". | Record moves to Stage 2. The submitted form is shown on the record. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-03 Action restricted to allowed role (negative)

**Requirements:** URS-QMS-005

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type. TA-USER-C holds the `wf_type` permissions of the type but a role that is not allowed on the Stage 1 action (change the action to allow only role OQ_FULL).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-C open a record in Stage 1. | The "Submit" action is not offered. |  |  |  |
| 2 | With TA-USER-C's token send `POST /api/tickets/<id>/transition` with the action id. | HTTP 403. Record unchanged. |  |  |  |
| 3 | As TA-READ send the same request. | HTTP 403 naming `wf_type.<id>.transition`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-04 Approval: creator cannot approve own record

**Requirements:** URS-QMS-007, URS-ESG-007

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type. A record raised by TA-USER-A, now in Stage 2. The approval policy does not allow self-approval.

**Note:** A SUPER_ADMIN bypasses this rule (KG-102); do not use TA-ADMIN for this test.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A perform "Approve". | Refused: the creator cannot approve their own record. Record stays in Stage 2. |  |  |  |
| 2 | As TA-USER-B perform "Approve". | Approval recorded with TA-USER-B and time; record moves to Stage 3. |  |  |  |
| 3 | As TA-USER-B try to decide the same approval again. | Refused: already decided. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-05 Approval requires electronic signature

**Requirements:** URS-QMS-008, URS-ESG-001

**Prerequisites:** As OQ-QMS-04.

**Note:** Expected to FAIL at the time of writing (known gap KG-030). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B perform "Approve". | The password is asked for; without it the approval is refused. A signature record with meaning, name and time is created. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-06 Rejection requires a reason and ends the record

**Requirements:** URS-QMS-009, URS-QMS-017

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type. A record in Stage 2.

**Note:** Expected to FAIL at the time of writing (known gap KG-103 and KG-108). Record the actual result and raise a deviation; do not change the expected result. Applies to steps 1 and 3.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B perform "Reject" without remarks. | Refused: a reason is required. |  |  |  |
| 2 | Reject with remarks. | Record is rejected and has no open stage. Time line shows the rejection with remarks. |  |  |  |
| 3 | Try to edit a field of the rejected record (`PATCH /api/tickets/<id>`). | Refused: the record is closed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-07 Hold and resume

**Requirements:** URS-QMS-010

**Prerequisites:** A record in Stage 1.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Put the record on hold without a reason. | Refused. |  |  |  |
| 2 | Put it on hold with a reason. | Record shown as on hold with reason, user and time. |  |  |  |
| 3 | Perform the stage action. | Refused: record is on hold. |  |  |  |
| 4 | Resume, then perform the action. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-08 Workflow configuration and versioning

**Requirements:** URS-QMS-001, URS-QMS-002

**Prerequisites:** A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type. Record R1 in Stage 1 on workflow version N.

**Note:** The new version is effective at once without approval (KG-101). Workflow changes must go through the customer's change control.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN open the workflow builder (`/workflows/<id>/builder`), add a stage between Stage 1 and Stage 2, save. | Workflow version N+1 is created and is the latest. |  |  |  |
| 2 | Open R1 and perform "Submit". | R1 goes to the old Stage 2 (version N path). |  |  |  |
| 3 | Raise record R2 and perform "Submit". | R2 goes to the new stage (version N+1). |  |  |  |
| 4 | Check the audit trail (module WORKFLOW). | The workflow change is recorded with TA-ADMIN, criticality CRITICAL. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-09 Soft delete

**Requirements:** URS-QMS-016

**Prerequisites:** A record D. TA-USER-A has the delete permission; TA-READ has not.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-READ send `DELETE /api/tickets/<D>`. | HTTP 403. |  |  |  |
| 2 | As TA-USER-A delete D. | D disappears from lists. |  |  |  |
| 3 | Run `SELECT "isDeleted","deletedAt","deletedById" FROM "Ticket" WHERE id = '<D>';` | Row still exists; `isDeleted` true with time and user. |  |  |  |
| 4 | Check the audit trail / time line. | Deletion recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-10 Child record

**Requirements:** URS-QMS-018

**Prerequisites:** A record P in a stage that allows a child; an active CAPA workflow.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | From P raise a child CAPA. | CAPA record created with its own number. |  |  |  |
| 2 | Open P and the CAPA. | Each shows the link to the other. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-11 Due time, breach and escalation

**Requirements:** URS-QMS-011, URS-QMS-013

**Prerequisites:** Worker running. Stage 1 has a due time of 1 business hour with a warning threshold at 50 % and an escalation rule for the department reassigning to TA-USER-B at breach. Test environment where `SLA_SWEEP_CRON` runs every minute.

**Note:** Step 5 is expected to FAIL (KG-104): the deadline is not moved by a hold.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Raise a record at a time inside business hours. Open its due-time panel. | Deadline = raise time + 1 business hour. |  |  |  |
| 2 | Wait until after 50 %. | Warning threshold shown as reached. |  |  |  |
| 3 | Wait until after the deadline. | Shown as breached. The record is reassigned to TA-USER-B; TA-USER-B has a notification in the bell. |  |  |  |
| 4 | Raise a second record 30 minutes before the end of the business day. | Deadline falls 30 business minutes into the next business day. |  |  |  |
| 5 | Raise a third record, put it on hold for 40 minutes, resume. | Deadline moved 40 minutes later; no breach while on hold. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-12 Due-time extension

**Requirements:** URS-QMS-012, URS-ESG-007

**Prerequisites:** A record with a running due time. TA-USER-A and TA-USER-B hold `sla.timer.extend` and `sla.timer.extend.approve`.

**Note:** There is no screen to decide an extension; steps 3 and 4 use the API (KG-106).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A request an extension without a reason. | Refused. |  |  |  |
| 2 | Request with a reason. | Request pending. |  |  |  |
| 3 | As TA-USER-A decide the request (`POST /api/sla/extensions/<id>/decide`). | Refused: the requester cannot decide. |  |  |  |
| 4 | As TA-USER-B approve it. | Deadline extended by the requested time. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-13 Sequential approval

**Requirements:** URS-QMS-007

**Prerequisites:** An approval policy of mode SEQUENTIAL with two steps (TA-USER-B, then TA-USER-C) on a test action.

**Note:** Expected to FAIL at the time of writing (known gap KG-102). Record the actual result and raise a deviation; do not change the expected result. Do not use sequential approval in the validated configuration until this passes.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | TA-USER-C tries to approve first. | Refused: not this approver's turn. |  |  |  |
| 2 | TA-USER-B approves, then TA-USER-C approves. | Approval complete; record moves on. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-14 Risk criteria block a transition

**Requirements:** URS-QMS-020, URS-RISK-008

**Prerequisites:** Risk module on. A stage action with the risk-gate criterion. A record linked to an open risk at a level whose acceptance is "unacceptable".

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Perform the action. | Refused with a message naming the blocking risk. |  |  |  |
| 2 | Accept or reduce the risk (see OQ-RISK-04), then perform the action. | Accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-15 E-mail notification

**Requirements:** URS-QMS-014

**Prerequisites:** A record assigned to TA-USER-B.

**Note:** Expected to FAIL at the time of writing (known gap KG-107). Record the actual result and raise a deviation; do not change the expected result. An in-application notification is expected and should be recorded.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Assign a record to TA-USER-B. | TA-USER-B receives an e-mail. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-QMS-16 Form deletion keeps submissions

**Requirements:** URS-QMS-019

**Prerequisites:** TEST ENVIRONMENT. A form F with one submission on a record.

**Note:** Expected to FAIL at the time of writing (known gap KG-109). Record the actual result and raise a deviation; do not change the expected result. In production, restrict `form.delete` and `form_submission.delete` to no role.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-ADMIN delete form F. | Refused while submissions exist, or the submissions remain readable on the record. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.8 Audit management

### OQ-AUD-01 Audit register approval

**Requirements:** URS-AUD-001, URS-AUD-002, URS-AUD-003, URS-AUD-010

**Prerequisites:** TA-USER-A, TA-USER-B and TA-USER-C hold the `audit_register` permissions. Audit master data exists.

**Note:** Create and submit are not recorded (KG-040); the approver is not prevented from being the creator (KG-039).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create an audit register (`/audit/register/new`) naming TA-USER-B as approver. Submit. | Status "pending approval". |  |  |  |
| 2 | As TA-USER-A try to edit it. | Refused: only a draft or rejected register can be edited. |  |  |  |
| 3 | As TA-USER-C (not the named approver) approve (`POST /api/audit/registers/<id>/approve`). | HTTP 403: only the named approver. |  |  |  |
| 4 | As TA-USER-B reject without a reason. | Refused. |  |  |  |
| 5 | As TA-USER-B reject with a reason. As TA-USER-A correct and submit again. As TA-USER-B approve. | Status approved. An audit programme in status "planned" exists under Audit > Programme (`/audit/program`). |  |  |  |
| 6 | Check the audit trail for the register. | Entries for create, submit, reject (with reason), approve. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-02 Programme execution and findings

**Requirements:** URS-AUD-003, URS-AUD-004

**Prerequisites:** The programme from OQ-AUD-01.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A start the programme (`/audit/program/<id>`). | Status "in progress". |  |  |  |
| 2 | Record two findings: one major, one observation. | Both listed with severity. |  |  |  |
| 3 | Complete the programme with a summary. | Status "completed" with summary and score. |  |  |  |
| 4 | Try to add a finding. | Refused: programme is completed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-03 Non-conformance and CAPA

**Requirements:** URS-AUD-005

**Prerequisites:** The findings from OQ-AUD-02.

**Note:** Expected to FAIL at the time of writing (known gap KG-111). Record the actual result and raise a deviation; do not change the expected result. Applies to step 4.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Promote the observation to a non-conformance. | Refused: an observation cannot be promoted. |  |  |  |
| 2 | Promote the major finding. | Non-conformance created and listed under `/audit/non-conformance`. |  |  |  |
| 3 | Raise a CAPA from the non-conformance. | CAPA created and linked; visible under `/audit/capa`. |  |  |  |
| 4 | Set the non-conformance to closed while the CAPA is open. | Refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-04 CAPA closure

**Requirements:** URS-AUD-006, URS-ESG-001

**Prerequisites:** The CAPA from OQ-AUD-03 in status open.

**Note:** Expected to FAIL at the time of writing (known gap KG-112). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Set the CAPA directly to closed. | Refused: effectiveness verification and signature are required. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-05 Audit report

**Requirements:** URS-AUD-008

**Prerequisites:** The completed audit.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open `/audit/register/<id>/report`. | Shows register, programme, findings with severity counts, non-conformance, CAPA and signatures. |  |  |  |
| 2 | Print. | Printable page with the same content. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-06 Recurring schedule

**Requirements:** URS-AUD-007

**Prerequisites:** A schedule rule with a next run date in the past. TA-USER-A holds `audit_schedule` permissions.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Use "run now" (`POST /api/audit/schedule-rules/run-now`). | A draft audit register is created from the rule; the rule's next run date has moved forward by its frequency. |  |  |  |
| 2 | Run it again. | No second register for the same period. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-AUD-07 Master data

**Requirements:** URS-AUD-009

**Prerequisites:** TA-USER-A; TA-READ.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create an audit type, a focus area and a standard with one clause (`/audit/audit-types`, `/audit/focus-areas`, `/audit/iso-standards`). | Created; each recorded in the audit trail. |  |  |  |
| 2 | As TA-READ try to create an audit type through the API. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.9 Document management

### OQ-DMS-01 Create, submit, reject, approve

**Requirements:** URS-DMS-001, URS-DMS-002, URS-DMS-003, URS-ESG-001

**Prerequisites:** TA-USER-A (author) and TA-USER-B (approver) hold the `document` permissions.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create a document (`/dms/new`) with title, type SOP and text. | Document number of the form `DOC-<year>-NNNN`; status draft; version 1. |  |  |  |
| 2 | Submit an empty second document for review. | Refused: content is required. |  |  |  |
| 3 | Choose "Submit for Review" on the first. | Status "in review". |  |  |  |
| 4 | As TA-USER-B choose "Reject" without a reason. | Refused. |  |  |  |
| 5 | Reject with a reason. | Status draft; the reason is in the audit trail. |  |  |  |
| 6 | As TA-USER-A submit again. As TA-USER-B choose "Approve & Sign" with a wrong password. | Refused: "Signature credential is incorrect". Status unchanged. |  |  |  |
| 7 | Approve with the correct password. | Status effective; version locked; review due date set (365 days unless changed). |  |  |  |
| 8 | Check audit trail and signatures. | SIGN entry and signature "Approved & made effective (v1.0)" by TA-USER-B; status change recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-02 Author cannot approve own document

**Requirements:** URS-DMS-006, URS-ESG-007

**Prerequisites:** A document written and submitted by TA-USER-A.

**Note:** Expected to FAIL at the time of writing (known gap KG-039). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A choose "Approve & Sign" with the correct password. | Refused: the author cannot approve. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-03 Direct issue without signature (negative)

**Requirements:** URS-DMS-003

**Prerequisites:** A draft document. TA-USER-A holds `document.issue`. REST client.

**Note:** Expected to FAIL at the time of writing (known gap KG-120). Record the actual result and raise a deviation; do not change the expected result. Mitigation: grant `document.issue` to no operational role until fixed; note that the same permission is needed for "Mark Reviewed", reader assignment and "Retire".

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | With TA-USER-A's token send `POST /api/dms/documents/<id>/issue`. | Refused: a document becomes effective only through signed approval. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-04 Content locked during review

**Requirements:** URS-DMS-005

**Prerequisites:** A document in review.

**Note:** Expected to FAIL at the time of writing (known gap KG-122). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A try to change the text (screen, and `PUT /api/dms/documents/<id>/content`). | Refused: document is in review. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-05 Revision and version history

**Requirements:** URS-DMS-004

**Prerequisites:** The effective document from OQ-DMS-01.

**Note:** Step 5 is expected to FAIL (KG-121). Version 1.0 is locked but not labelled superseded.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A try to edit the effective version. | No edit possible; version is locked. |  |  |  |
| 2 | Choose "Revise". | A new draft version 2.0 with the text of version 1.0. |  |  |  |
| 3 | Change the text, submit, approve (TA-USER-B). | Version 2.0 effective. |  |  |  |
| 4 | Open Version History. | Versions 1.0 and 2.0 listed with dates and who approved; version 1.0 can be opened and reads as before. |  |  |  |
| 5 | Repeat with a document uploaded as a file. | The revision draft contains the file of the previous version. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-06 Periodic review

**Requirements:** URS-DMS-007

**Prerequisites:** An effective document with a review date in the past (set a review period of 1 day on the test environment, or use an old document).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Filter the list by "Review Due". | The document is listed. |  |  |  |
| 2 | Let the worker run its daily job. | Document flagged as review overdue. |  |  |  |
| 3 | Choose "Mark Reviewed". | Review date moved forward; recorded in the audit trail with user and time. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-07 Read and understood

**Requirements:** URS-DMS-008, URS-LMS-011

**Prerequisites:** An effective document. A document-acknowledgement course in Training linked to it, assigned to TA-READ.

**Note:** Completion of the training is not recorded in the audit trail (KG-135). The acknowledgement is not signed (KG-124).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A assign TA-READ as reader. | TA-READ is listed as pending. |  |  |  |
| 2 | As TA-READ open "my reads" and acknowledge. | Acknowledged with time. Listed as read under the document's acknowledgement panel. |  |  |  |
| 3 | As TA-READ open Training > My Training. | The linked course is complete. |  |  |  |
| 4 | Check the audit trail. | Acknowledgement recorded; completion of the training recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-08 Delete and retire

**Requirements:** URS-DMS-011, URS-DMS-012

**Prerequisites:** One draft document, one effective document.

**Note:** Expected to FAIL at the time of writing (known gap KG-126). Record the actual result and raise a deviation; do not change the expected result. Applies to step 3.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Delete the effective document. | Refused: only a draft can be deleted. |  |  |  |
| 2 | Delete the draft. | Removed from the list; the row remains in the database marked deleted; recorded in the audit trail. |  |  |  |
| 3 | Retire the effective document without a reason. | Refused: reason and signature required. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-09 Permissions (negative)

**Requirements:** URS-ACC-008, URS-DMS-003

**Prerequisites:** TA-READ holds only `document.read`.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-READ open a document in review. | No Approve, Reject, Revise or Retire control. |  |  |  |
| 2 | With TA-READ's token send approve, reject, revise, retire and delete requests. | Each HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-DMS-10 Controlled print

**Requirements:** URS-DMS-010

**Prerequisites:** An effective document.

**Note:** Expected to FAIL at the time of writing (known gap KG-125). Record the actual result and raise a deviation; do not change the expected result. The printout carries the footer "Controlled document — printed copies are uncontrolled".

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Choose "Print / PDF". | The printout carries a controlled-copy mark with copy number, user and date, and the print is recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.10 Training

### OQ-LMS-01 Course life cycle and signed publication

**Requirements:** URS-LMS-001, URS-LMS-002, URS-LMS-003, URS-ESG-001

**Prerequisites:** TA-USER-A holds the `lms_course` permissions including publish.

**Note:** Exams are not copied to the new version (KG-132).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a course (`/lms/admin/courses`), add one module with a text lesson and a PDF lesson. | Course in draft with code `CRS-<year>-NNNN`. |  |  |  |
| 2 | Submit a second course that has no module. | Refused. |  |  |  |
| 3 | Submit the first for review. Try to edit a lesson. | Status "in review"; edit refused. |  |  |  |
| 4 | Publish with a wrong password. | Refused; status unchanged. |  |  |  |
| 5 | Publish with the correct password. | Status published; signature recorded. |  |  |  |
| 6 | Try to edit the published course. Then create a new version. | Edit refused. A new draft version with the same modules and lessons. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-02 Assignment and training matrix

**Requirements:** URS-LMS-004

**Prerequisites:** A published course. Role OQ_READ. TA-USER-A holds `lms_enrollment.assign` and `lms_matrix.write`.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Assign the course to TA-USER-B directly (`/lms/admin/assignments`). | TA-USER-B sees it under My Training (`/lms/my`). |  |  |  |
| 2 | Assign it again. | No duplicate enrolment. |  |  |  |
| 3 | Create a matrix rule (`/lms/admin/matrix`): role OQ_READ requires the course, auto-assign on join. Run sync. | Every active user with role OQ_READ is enrolled. |  |  |  |
| 4 | As TA-ADMIN create a new user with role OQ_READ. | The new user is enrolled without a sync. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-03 Exam: grading, attempts, signature

**Requirements:** URS-LMS-005, URS-LMS-006, URS-ESG-001

**Prerequisites:** A published course with a final exam: 4 single-choice questions, pass mark 75 %, maximum 2 attempts, e-signature required. TA-USER-B enrolled.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B start the exam (`/lms/learn/<id>/exam`). Inspect the browser network response. | Questions shown; the response does not contain which answers are correct. |  |  |  |
| 2 | Answer 2 of 4 correctly; submit with a wrong password. | Refused; attempt stays open. |  |  |  |
| 3 | Submit with the correct password. | Score 50 %, failed. Attempts used 1 of 2. |  |  |  |
| 4 | Second attempt: 3 of 4 correct; submit with password. | Score 75 %, passed. Enrolment complete. |  |  |  |
| 5 | Try to start a third attempt (`POST /api/lms/assessments/<id>/attempts`). | Refused: no attempts left, or already passed. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-04 Exam time limit

**Requirements:** URS-LMS-005

**Prerequisites:** An exam with a time limit of 1 minute.

**Note:** Expected to FAIL at the time of writing (known gap KG-133). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Start the exam, wait 3 minutes, submit. | Refused or submitted automatically at the limit; answers after the limit are not accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-05 Certificate and public verification

**Requirements:** URS-LMS-007

**Prerequisites:** The pass from OQ-LMS-03.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B open Training > certificates and the certificate. | Serial `CERT-<year>-NNNN`, holder, course, issue date, expiry date (issue + validity), QR code. |  |  |  |
| 2 | In a browser that is not signed in open the QR link. | Valid; serial, course, holder, dates. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-06 Written answers and manual grading

**Requirements:** URS-LMS-013, URS-ESG-007

**Prerequisites:** An exam with one written question. TA-USER-B has submitted it. TA-USER-A and TA-USER-B hold `lms_assessment.grade`.

**Note:** Step 2 is expected to FAIL (KG-039).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A open Results (`/lms/admin/grading`). | The attempt is in the queue. |  |  |  |
| 2 | As TA-USER-B (the learner) grade the own attempt. | Refused. |  |  |  |
| 3 | As TA-USER-A give more points than the maximum. | Points limited to the maximum. |  |  |  |
| 4 | Give valid points. | Score calculated; pass / fail set; recorded in the audit trail with TA-USER-A. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-07 Reports

**Requirements:** URS-LMS-010, URS-LMS-009

**Prerequisites:** Enrolments in different states, one past its due date. TA-USER-A holds `lms_report.read`; TA-READ does not.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open Reports (`/lms/admin/reports`). | Compliance per course / user; the enrolment past due is shown as overdue. |  |  |  |
| 2 | Download the enrolments CSV. | File contains one row per enrolment; values equal the screen. |  |  |  |
| 3 | Open the transcript of TA-USER-B. | Lists completed courses with dates, scores and certificates. |  |  |  |
| 4 | With TA-READ's token request `/api/lms/reports/compliance`. | HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-08 Re-assignment on expiry

**Requirements:** URS-LMS-008

**Prerequisites:** A course with validity 1 month and a recurring matrix rule. A completion older than 30 days (test environment).

**Note:** Step 1 is expected to FAIL: there is no job; re-assignment happens only at step 2 (KG-134).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Wait for the daily job. | The user is re-assigned automatically and notified. |  |  |  |
| 2 | Run matrix sync by hand. | The enrolment is reopened as assigned; the old certificate remains in the transcript. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LMS-09 Classroom session

**Requirements:** URS-LMS-012

**Note:** Expected to FAIL at the time of writing (known gap KG-136). Record the actual result and raise a deviation; do not change the expected result.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Look for a function to schedule a classroom session and record attendance. | Available. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.11 Laboratory

### OQ-LIMS-01 Master data and permissions

**Requirements:** URS-LIMS-001, URS-ACC-008

**Prerequisites:** TA-USER-A; TA-READ.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create a product, an analyte, a unit, a supplier and a storage location (Laboratory > Configuration). | Created; each recorded in the audit trail. |  |  |  |
| 2 | Create a batch for the product, then change the product's material type. | Refused, code `MATERIAL_TYPE_LOCKED`. |  |  |  |
| 3 | As TA-READ send a create request for a product. | HTTP 403 `product.create`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-02 Specification version control

**Requirements:** URS-LIMS-004

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL.

**Note:** Step 5 is expected to FAIL (KG-142).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a draft specification version for P with no lines and approve it. | Refused: at least one line. |  |  |  |
| 2 | Add lines and approve. | Approved with approver and effective date. The previously approved version for the same product, stage, grade and market is superseded. |  |  |  |
| 3 | Try to edit and to delete the approved version. | Both refused. |  |  |  |
| 4 | Choose revise. | A draft with version number + 1 and the same lines. |  |  |  |
| 5 | As the author approve the own specification; check for a signature prompt. | Refused for the author; a signature is required. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-03 Sample registration

**Requirements:** URS-LIMS-005

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. A batch B of P in quarantine with 16 containers.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Register a sample for P, batch B (`/lims/samples`), sampling plan √n+1. | Sample number `SMP-<year>-NNNN`; analytical reference number `AR/FP/<year>/NNNN`; containers to sample = 5; a "registered" custody entry exists; due date set from priority. |  |  |  |
| 2 | Register a sample for P with a batch of another product. | Refused, code `BATCH_PRODUCT_MISMATCH`. |  |  |  |
| 3 | Register two samples at the same moment from two browsers. | Two different numbers. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-04 Sample receipt checklist

**Requirements:** URS-LIMS-006

**Prerequisites:** A registered sample.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Receive with one checklist item unanswered. | Refused, code `CHECKLIST_INCOMPLETE`. |  |  |  |
| 2 | Receive as accepted with one item failed. | Refused, code `CHECKS_FAILED`. |  |  |  |
| 3 | Receive as rejected without remarks. | Refused, code `REMARKS_REQUIRED`. |  |  |  |
| 4 | Receive as accepted with all items passed. Receive again. | Received. Second attempt refused, code `ALREADY_RECEIVED`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-05 Chain of custody and aliquots

**Requirements:** URS-LIMS-007

**Prerequisites:** A received sample.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record a transfer to a storage location; create an aliquot. | Custody entries added in order with user and time; current location updated; aliquot linked to the sample. |  |  |  |
| 2 | Look for edit or delete on custody entries; send `DELETE` / `PUT` to a custody entry address. | No control; no such function (404). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-06 Test assignment copies specification limits

**Requirements:** URS-LIMS-008, URS-LIMS-003

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. A received sample of P.

**Note:** Steps 3 and 4 are expected to FAIL (KG-141, KG-143).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Assign TD-ASSAY and TD-PH (`POST /api/testing/samples/<id>/assign` or the sample page). | Tests created; each result line shows the limits of the approved specification. |  |  |  |
| 2 | Approve a new specification version with different limits. Open the existing tests. | Limits on the existing tests are unchanged. |  |  |  |
| 3 | Assign a test definition that is still in draft. | Refused: not approved. |  |  |  |
| 4 | Register a sample of a product that has no approved specification and assign a test. | Refused: no approved specification. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-07 Start checks: method, analyst, instrument (negative)

**Requirements:** URS-LIMS-009, URS-LIMS-025, URS-LIMS-031

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. At least one analyst authorisation exists in the system (TA-USER-A authorised for M1; TA-USER-B not).

**Note:** The authorisation check is active only when at least one authorisation record exists, and instrument selection is optional (KG-144).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B start the assay test. | Refused, code `ANALYST_NOT_AUTHORISED`. |  |  |  |
| 2 | As TA-USER-A start it with instrument E2. | Refused, code `INSTRUMENT_CALIBRATION_OVERDUE`. |  |  |  |
| 3 | With instrument E3. | Refused, code `INSTRUMENT_NOT_IN_SERVICE`. |  |  |  |
| 4 | Start a test whose method is M2. | Refused, code `METHOD_VALIDATION_EXPIRED`. |  |  |  |
| 5 | As TA-USER-A start the assay test with E1. | Started; analyst recorded; a "use" entry appears in the logbook of E1. |  |  |  |
| 6 | Revoke TA-USER-A's authorisation and enter a result. | Refused, code `ANALYST_NOT_AUTHORISED`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-08 Result evaluation and rounding

**Requirements:** URS-LIMS-010

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. pH test started (no calculation bound).

**Note:** Step 4 is expected to FAIL: text results are not evaluated (KG-145). Set the decimals of the pH line to 1 for this test.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter pH 6.0. | Evaluated PASS. |  |  |  |
| 2 | On further samples enter 7.04, 7.05, 4.95, 4.94. | 7.04 → 7.0 PASS; 7.05 → 7.1 OOS; 4.95 → 5.0 PASS; 4.94 → 4.9 OOS (rounding half up to the specified decimals before comparison). |  |  |  |
| 3 | For an assay without bound calculation enter 96.0. | OOT (inside 95.0–105.0, outside alert 97.0–103.0). |  |  |  |
| 4 | Enter the text result "Complies" for a description test. | Evaluated against the acceptance text. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-09 Calculation must be used; record retained

**Requirements:** URS-LIMS-012, URS-LIMS-013

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. An approved formula of type "assay by external standard" bound to M1 (see OQ-LIMS-18).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | For the assay test type the value 99.5 directly. | Refused, code `FORMULA_REQUIRED`. |  |  |  |
| 2 | Open the calculation, enter the raw values of a worked example from the customer's method, preview. | Result shown; nothing saved. |  |  |  |
| 3 | Calculate and save. | Result equals the manual calculation of the worked example, rounded half up to the specification decimals. |  |  |  |
| 4 | Open the test history. | Shows formula code and version, constants, inputs, each step, unrounded and rounded value. |  |  |  |
| 5 | Enter a non-numeric or negative raw value. | Refused, code `CALC_INPUT_INVALID`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-10 Review: second person, raw data, signature

**Requirements:** URS-LIMS-014, URS-ESG-001, URS-ESG-007

**Prerequisites:** A test completed by TA-USER-A with instrument E1, no file attached.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B approve the review with correct password and reason. | Refused, code `RAW_DATA_REQUIRED`. |  |  |  |
| 2 | As TA-USER-A attach a raw data file to the test. As TA-USER-A try to approve. | Refused, code `REVIEWER_IS_ANALYST`. |  |  |  |
| 3 | As TA-USER-B approve. | Test reviewed; signature "Test review: APPROVED". |  |  |  |
| 4 | Try to change the result or add a file to the reviewed test. | Refused (locked; file: `RECORD_LOCKED`). |  |  |  |
| 5 | On another test reject the review. | Test returns to "in progress"; signature "Test review: REJECTED". |  |  |  |
| 6 | Try to review a test that is not complete. | Refused, code `TEST_NOT_COMPLETE`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-11 Sample release checks

**Requirements:** URS-LIMS-015, URS-ESG-001

**Prerequisites:** Sample S1: all tests reviewed, all pass. Sample S2: one test not reviewed. Sample S3: an OOS result. Sample S4: an open investigation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Release S2 (`POST /api/testing/samples/<id>/dispose`, or the sample page) with password and reason. | Refused, code `TESTS_NOT_REVIEWED`. |  |  |  |
| 2 | Release S3. | Refused, code `OOS_RESULTS_PRESENT`. |  |  |  |
| 3 | Release S4. | Refused, code `INVESTIGATION_OPEN`. |  |  |  |
| 4 | Release S1 with a wrong password. | Refused, `SIGNATURE_INVALID_CREDENTIALS`. |  |  |  |
| 5 | Release S1 correctly. | Released; signature "Sample disposition: RELEASED". |  |  |  |
| 6 | Try to enter a result or release again on S1. | Refused (`SAMPLE_DISPOSITIONED` / already dispositioned). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-12 Release without signature through the status function (negative)

**Requirements:** URS-LIMS-015

**Prerequisites:** A sample in status "in review" with an unreviewed test. TA-USER-A holds `sample.update`. REST client.

**Note:** Expected to FAIL at the time of writing (known gap KG-148). Record the actual result and raise a deviation; do not change the expected result. Mitigation until fixed must be agreed before go-live; `sample.update` is also needed for receipt and custody, so it cannot simply be withheld.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | With TA-USER-A's token send `POST /api/samples/<id>/transition` with `{"status":"RELEASED"}`. | Refused: release is possible only through the signed disposition. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-13 OOS investigation

**Requirements:** URS-LIMS-016, URS-LIMS-017, URS-ESG-001

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL.

**Note:** The checklist can be replaced through the edit function and closure is possible from Phase Ia (KG-149).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter an assay result outside specification on a test. | Test result OOS. An investigation is listed under Laboratory > Investigations (`/lims/oos`) in Phase Ia, open, with a checklist of 8 items. |  |  |  |
| 2 | Enter a second OOS result on the same result line. | No second investigation while the first is open. |  |  |  |
| 3 | Advance with an unanswered checklist item. | Refused, code `PHASE1_CHECKLIST_INCOMPLETE`. |  |  |  |
| 4 | Answer all items; advance to the next phase; try to go back a phase. | Advanced; going back refused. |  |  |  |
| 5 | Close with classification "laboratory error", conclusion as reason, wrong password. | Refused. |  |  |  |
| 6 | Close with the correct password. | Closed; signature "OOS closure: LAB_ERROR"; the linked test is back "in progress" with its review cleared. |  |  |  |
| 7 | On another investigation raise a CAPA; raise a second one. | CAPA created and linked; second refused (already linked). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-14 Certificate of analysis

**Requirements:** URS-LIMS-020, URS-ESG-001, URS-ESG-007

**Prerequisites:** Sample S1 (released, all tests reviewed). Sample S2 with an unreviewed test. TA-USER-A, TA-USER-B.

**Note:** Step 7 is expected to FAIL (KG-151).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A generate a certificate for S2 and issue it. | Issue refused, code `COA_TESTS_NOT_REVIEWED`. |  |  |  |
| 2 | As TA-USER-A generate a certificate for S1; generate again. | Draft certificate; second refused, code `COA_EXISTS`. |  |  |  |
| 3 | As TA-USER-A issue it. | Refused, code `COA_SAME_PERSON`. |  |  |  |
| 4 | As TA-USER-B issue it with password and reason. | Issued; signature "CoA issued"; a QR code is on the certificate. |  |  |  |
| 5 | Compare every result, limit and conclusion on the certificate with the test records. | Equal. |  |  |  |
| 6 | As TA-USER-B revoke it with password and reason. Open the public link. | Revoked; signature "CoA revoked"; public page shows not valid. |  |  |  |
| 7 | For a sample with a reviewed OOS result and closed investigation, generate and issue. | Refused: the sample has an out-of-specification result. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-15 Batch registration rules

**Requirements:** URS-LIMS-021

**Prerequisites:** Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL. An inactive supplier.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a batch with manufacturing date in the future. | Refused, `MFG_DATE_IN_FUTURE`. |  |  |  |
| 2 | Expiry before manufacturing date. | Refused, `EXPIRY_BEFORE_MFG`. |  |  |  |
| 3 | A batch number that exists for the product. | Refused, HTTP 409 `DUPLICATE_BATCH`. |  |  |  |
| 4 | A raw-material batch from the inactive supplier. | Refused, `VENDOR_NOT_APPROVED`. |  |  |  |
| 5 | A valid batch. | Created in quarantine. |  |  |  |
| 6 | Edit the batch without password. | Refused; with password and reason: saved with signature "Batch record changed". |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-16 Batch usage decision and release by two persons

**Requirements:** URS-LIMS-022, URS-ESG-001, URS-ESG-007

**Prerequisites:** Batch B1 ready (sample released, tests reviewed, certificate issued, retained sample recorded). Batch B2 with an open investigation.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open Release (`/lims/release`) readiness for B2. | Not ready; the open investigation is named. |  |  |  |
| 2 | As TA-USER-A approve the usage decision for B2. | Refused, `BATCH_NOT_READY`. |  |  |  |
| 3 | As TA-USER-A approve the usage decision for B1 (password, reason). | Signature "Usage decision: approved (Head of QC)"; batch status QC approved. |  |  |  |
| 4 | As TA-USER-A release B1. | Refused, `RELEASE_SAME_PERSON`. |  |  |  |
| 5 | As TA-USER-B release B1 with a quantity above the batch quantity. | Refused, `QTY_EXCEEDS_BATCH`. |  |  |  |
| 6 | As TA-USER-B release correctly. | Released; signature "Batch released (QA)". |  |  |  |
| 7 | Decide B1 again; edit B1. | Refused (`BATCH_ALREADY_DECIDED`; `BATCH_DISPOSITIONED`). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-17 Retained sample and witnessed destruction

**Requirements:** URS-LIMS-023, URS-ESG-007

**Prerequisites:** A batch with expiry date D. A retained sample R1 whose retention date has passed (test data) and R2 whose retention date is in the future.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record a retained sample with a retention date before D. | Refused, `RETENTION_TOO_SHORT`. |  |  |  |
| 2 | Withdraw more than the remaining quantity from R1. | Refused, `QTY_EXCEEDS_REMAINING`. |  |  |  |
| 3 | Destroy R2. | Refused, `RETENTION_NOT_OVER`. |  |  |  |
| 4 | Destroy R1 as TA-USER-A naming TA-USER-A as witness. | Refused, `WITNESS_IS_SAME_PERSON`. |  |  |  |
| 5 | Destroy R1 with witness TA-USER-B and a wrong witness password. | Refused, `WITNESS_INVALID_CREDENTIALS`. |  |  |  |
| 6 | Destroy with both correct passwords. | Destroyed; two signatures: "Retained sample destroyed" (TA-USER-A) and "Destruction witnessed" (TA-USER-B). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-18 Calculation formula approval

**Requirements:** URS-LIMS-013, URS-ESG-007

**Prerequisites:** TA-USER-A, TA-USER-B hold `calc_formula.manage` and `calc_formula.approve`.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create a formula version (Laboratory > Configuration > Calculation Formulas) bound to M1. | Draft version. |  |  |  |
| 2 | As TA-USER-A approve it. | Refused, `APPROVER_IS_AUTHOR`. |  |  |  |
| 3 | As TA-USER-B approve with password and reason. | Approved; signature "Formula approved"; any earlier approved version of the same code is retired. |  |  |  |
| 4 | Create a second formula for the same method and approve it. | Refused, `METHOD_HAS_FORMULA`. |  |  |  |
| 5 | Use a draft formula in a calculation. | Refused, `FORMULA_NOT_APPROVED`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-19 Reagents and standards

**Requirements:** URS-LIMS-024, URS-ESG-007

**Prerequisites:** TA-USER-A, TA-USER-B.

**Note:** Step 7 is expected to FAIL: tests do not record reagents or standards (KG-152).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A enter a GxP reagent lot with an expiry date in the past. | Refused, `EXPIRY_NOT_IN_FUTURE`. |  |  |  |
| 2 | Enter a valid lot. | Status quarantine. |  |  |  |
| 3 | As TA-USER-A release it. | Refused, `SOD_FOUR_EYES`. |  |  |  |
| 4 | As TA-USER-B release it (password, reason). | In use; signature "Released for use". |  |  |  |
| 5 | Consume more than the stock. | Refused, `INSUFFICIENT_STOCK`. |  |  |  |
| 6 | Prepare a solution from an approved recipe using a reagent lot that has expired (test data). | Refused, `REAGENT_EXPIRED`. |  |  |  |
| 7 | Record in a test which reagent lot and standard were used; use an expired one. | The test refuses an expired or unreleased item. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-20 Analyst authorisation

**Requirements:** URS-LIMS-025, URS-ESG-001

**Prerequisites:** TA-USER-A, TA-USER-B hold `analyst_auth.manage`.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A authorise TA-USER-A for M1. | Refused, `SOD_SELF_AUTHORISATION`. |  |  |  |
| 2 | As TA-USER-B authorise TA-USER-A for M1 for 12 months (password, reason). | Authorised with valid-until date; signature "Authorised". |  |  |  |
| 3 | Revoke; revoke again. | Revoked with signature "Revoked"; second refused, `ALREADY_REVOKED`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-21 Stability study

**Requirements:** URS-LIMS-019, URS-ESG-007

**Prerequisites:** TA-USER-A, TA-USER-B. Product P.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create a study (`/lims/stability`) with a long-term and an accelerated condition and time points 0, 3, 6, 9, 12 months. Activate. | Refused, `PROTOCOL_NOT_APPROVED`. |  |  |  |
| 2 | As TA-USER-A approve the protocol. | Refused, `APPROVER_IS_AUTHOR`. |  |  |  |
| 3 | As TA-USER-B approve (password, reason). Activate. | Signature "Protocol approved". Pull schedule created: every time point for long-term; accelerated only to 6 months. |  |  |  |
| 4 | Record a pull more than 7 days before its date without a reason. | Refused, `PULL_OUTSIDE_WINDOW`. |  |  |  |
| 5 | Record a pull inside the window. | A sample of type Stability is registered and linked. |  |  |  |
| 6 | Report a chamber excursion; try to complete the study. | Excursion open; completion refused, `EXCURSION_OPEN`. |  |  |  |
| 7 | Close the excursion (password, reason). | Closed with signature "Excursion closed". |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-22 Quality-control chart

**Requirements:** URS-LIMS-018

**Prerequisites:** A control material with target mean 100 and SD 2.

**Note:** A rejected control result does not block testing (KG-150).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record 104.5. | Flag: warning (1-2s). |  |  |  |
| 2 | Record 107. | Flag: reject (1-3s). |  |  |  |
| 3 | Record 104.5 twice in succession on a fresh material. | Second result: reject (2-2s). |  |  |  |
| 4 | Open the chart (`/lims/qc/<id>`). | Points plotted with mean and ±1, ±2, ±3 SD lines. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-23 Environmental monitoring and media fill

**Requirements:** URS-LIMS-026, URS-ESG-001

**Prerequisites:** A monitoring point of grade A, method settle plate. TA-USER-A holds `monitoring.record` and `monitoring.manage`.

**Note:** Limits are fixed in the software (KG-153); compare the limits shown with the customer's specification before use.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record a result without password. | Refused: signature required. |  |  |  |
| 2 | Record a count of 1.5. | Refused, `COUNT_NOT_WHOLE`. |  |  |  |
| 3 | Record a count at or above the alert limit without naming the organism. | Refused, `ORGANISM_REQUIRED`. |  |  |  |
| 4 | Record an action-level count with organism, password and reason. | Saved with signature "Result recorded: action level"; an excursion is open. |  |  |  |
| 5 | Close the excursion (password, reason). | Closed; signature "Excursion closed". |  |  |  |
| 6 | Record a result dated more than one day ago without a reason. | Refused, `LATE_REASON_REQUIRED`. |  |  |  |
| 7 | Record a media fill with fewer than 5000 units and no justification. | Refused, `MF_UNITS_TOO_LOW`. |  |  |  |
| 8 | Read a media fill before 14 days of incubation. | Refused, `MF_INCUBATION_INCOMPLETE`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-24 Raw data files

**Requirements:** URS-LIMS-028

**Prerequisites:** A test in progress. A file F of known SHA-256.

**Note:** Downloads are not recorded (KG-154).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Attach F. | Listed with name, size, SHA-256 equal to the known value, user and time. |  |  |  |
| 2 | Attach F again to the same test. | Refused, `FILE_DUPLICATE`. |  |  |  |
| 3 | Attach an empty file; a file larger than 10 MB. | Both refused (`FILE_EMPTY`; size limit). |  |  |  |
| 4 | Download F and calculate its SHA-256. | Equal. |  |  |  |
| 5 | Withdraw F without a reason; then with a reason. | First refused (`REASON_REQUIRED`); then withdrawn, still listed as withdrawn with reason. |  |  |  |
| 6 | Look for a delete function. | None. |  |  |  |
| 7 | Check the audit trail. | Upload, withdrawal and download recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-25 Equipment logbook and calibration record

**Requirements:** URS-LIMS-027, URS-LIMS-031

**Prerequisites:** Equipment E1.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Add a logbook entry dated in the future. | Refused, `DATE_IN_FUTURE`. |  |  |  |
| 2 | Add a valid entry. Look for edit or delete. | Added; no edit or delete. |  |  |  |
| 3 | Record a failed calibration on a test equipment. | Equipment status out of service. |  |  |  |
| 4 | Record a passed calibration with frequency. | Next due date = calibration date + frequency. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-26 Laboratory reports

**Requirements:** URS-LIMS-029

**Prerequisites:** Reviewed results for several batches of P.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open the analytical record of a sample (`/lims/samples/<id>/record`). | All tests, results, calculations, analysts, reviewers and signatures of the sample. |  |  |  |
| 2 | Open Reports (`/lims/reports`), product quality review for P. | Results per batch with mean, SD, Cp and Cpk. Check one Cpk by hand: equal to 2 decimals. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-27 Method and test definition approval

**Requirements:** URS-LIMS-002, URS-LIMS-003

**Prerequisites:** TA-USER-A.

**Note:** Step 1 is expected to FAIL: a method is created as approved (KG-140).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a method. | Created in draft; not usable until approved by a second person with signature. |  |  |  |
| 2 | Create a test definition without analytes and approve. | Refused: at least one analyte. |  |  |  |
| 3 | Edit an approved test definition; delete it. | Both refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-LIMS-28 Instrument result import

**Requirements:** URS-LIMS-030, URS-INT-005

**Prerequisites:** A result file exported from an instrument, with known values for two samples under test and one line for a sample that does not exist.

**Note:** PLACEHOLDER. The function is In progress and incomplete (KG-155): at the time of writing step 1 fails. Steps 2 to 4 state the requirement and must be rewritten against the released function before execution. Until then transcribed results need a procedural second-person check.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Look for a function to import results from a file. | Available. |  |  |  |
| 2 | Import the file; review the preview before committing. | Each line is shown as matched or not matched; the unknown sample is not matched; nothing is saved before commit. |  |  |  |
| 3 | Commit with password and reason. | Results are saved on the matched tests with the values of the file, evaluated against the specification; the file is kept with its SHA-256; the import is in the audit trail and signed. |  |  |  |
| 4 | Import the same file again. | Refused or reported as already imported; no duplicate result. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.12 Calibration

### OQ-CAL-01 Instrument and plan

**Requirements:** URS-CAL-001, URS-CAL-002

**Prerequisites:** TA-USER-A.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Register an instrument (`/calibration/instruments`). | Created with unique code. |  |  |  |
| 2 | Create a plan with a point whose tolerance has zero width. | Refused. |  |  |  |
| 3 | Create a valid plan; create a second active plan. | First accepted; second refused. |  |  |  |
| 4 | Change the plan. | A new plan version; the earlier version is kept. |  |  |  |
| 5 | Delete an instrument that has calibration events. | Refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-02 Calibration: readings and calculated result

**Requirements:** URS-CAL-003, URS-CAL-004, URS-CAL-010

**Prerequisites:** Calibration test data: instrument category with point templates; instrument I1 (active plan: 3 points, absolute tolerance ±0.5, interval 6 months); reference standard RS1 (valid) and RS2 (certificate expired); TA-USER-A, TA-USER-B, TA-USER-C hold role OQ_FULL. Calibration configuration: approver signature required, OOT impact assessment required.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Schedule a calibration for I1 (`/calibration/events`) and start it. | In progress; instrument status "under calibration"; the reading grid equals the plan points. |  |  |  |
| 2 | Enter as-found readings for two of three points and submit. | Refused: as-found readings are required for every point; names the missing point. |  |  |  |
| 3 | Add reference standard RS2. | Shown as not valid at time of use; submission refused while it is attached. |  |  |  |
| 4 | Replace with RS1. Enter nominal 10.0 → observed 10.5; 20.0 → 20.2; 30.0 → 29.6. Submit. | Errors +0.5, +0.2, −0.4 calculated by the system; each point pass (limit inclusive); overall PASS. |  |  |  |
| 5 | On a second event enter 10.0 → 10.6. | Point fail; overall FAIL. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-03 Review and approval by different persons with signature

**Requirements:** URS-CAL-003, URS-CAL-011, URS-ESG-001, URS-ESG-007

**Prerequisites:** The passing event from OQ-CAL-02, performed by TA-USER-A.

**Note:** Expected to FAIL at the time of writing (known gap KG-031, KG-039 and KG-160). Record the actual result and raise a deviation; do not change the expected result. Steps 1 to 4 are all expected to fail; signatures are recorded without a password.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A review the own calibration. | Refused: the performer cannot review. |  |  |  |
| 2 | As TA-USER-B review; check for a password prompt. | Password required; signature recorded. |  |  |  |
| 3 | As TA-USER-B approve. | Refused: the reviewer cannot approve. |  |  |  |
| 4 | On another submitted event, as TA-USER-C approve before any review (`POST /api/calibration/events/<id>/approve`). | Refused: not reviewed. |  |  |  |
| 5 | As TA-USER-C approve the reviewed event. | Approved; certificate number issued. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-04 Next due date and status

**Requirements:** URS-CAL-005, URS-CAL-015

**Prerequisites:** The approved event of OQ-CAL-03 performed on date X. Worker running.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open I1. | Status calibrated; next due = X + 6 months (month end adjusted). |  |  |  |
| 2 | On the test environment use an instrument whose due date is within the "due soon" window and one past due + grace days; let the daily job run. | Statuses "due soon" and "overdue". |  |  |  |
| 3 | Check Schedule (`/calibration/schedule`). | A periodic calibration has been scheduled automatically for the instrument within the lead time. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-05 Out-of-tolerance assessment

**Requirements:** URS-CAL-006, URS-CAL-007, URS-CAL-016

**Prerequisites:** The failed event from OQ-CAL-02 step 5, submitted and reviewed.

**Note:** Steps 1 and 4 are expected to FAIL (KG-161). Step 7 depends on a workflow type named "Deviation" and is not confirmed (KG-165).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open Out of Tolerance (`/calibration/oot`). | An assessment for the failed event exists (opened automatically). |  |  |  |
| 2 | Approve the calibration. | Refused: an out-of-tolerance impact assessment is required. |  |  |  |
| 3 | Raise the assessment by hand if not present; run the impact scan; submit without disposition. | Refused: disposition and justification required. |  |  |  |
| 4 | Approve the assessment before it is submitted (`POST /api/calibration/oot/<id>/approve`). | Refused: not submitted. |  |  |  |
| 5 | Complete, submit, approve the assessment as QA; then approve the calibration. | Assessment closed; calibration approved with result FAIL; instrument out of service; next due date not advanced. |  |  |  |
| 6 | Return the instrument to service. | Refused until a later passing calibration or in-use check exists. |  |  |  |
| 7 | From the assessment raise a deviation. | A deviation record is created, linked, and in the first stage of its workflow. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-06 Overdue instrument blocked in the laboratory

**Requirements:** URS-CAL-008

**Prerequisites:** A Calibration instrument that is overdue and linked to a laboratory equipment item.

**Note:** Expected to FAIL at the time of writing (known gap KG-162 and KG-156). Record the actual result and raise a deviation; do not change the expected result. The laboratory checks only its own equipment due date (OQ-LIMS-07).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Start a laboratory test with that equipment. | Refused because the instrument is overdue in Calibration. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-07 In-use check

**Requirements:** URS-CAL-009

**Prerequisites:** An instrument whose category has in-use check items with limits; "block use when failed" on.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Record a check with a required item missing. | Refused. |  |  |  |
| 2 | Record a check with all items inside limits. | Result pass, calculated by the system. |  |  |  |
| 3 | Record a check with one item outside limits. | Result fail; instrument out of service. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-08 Label and certificate

**Requirements:** URS-CAL-012

**Prerequisites:** An approved passing calibration.

**Note:** Step 3 is expected to FAIL: no page shows the certificate (KG-163).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Open the instrument and print the label. | Label with code, calibration date, due date and QR code. |  |  |  |
| 2 | Scan the QR code without sign-in. | Verification page with status and dates (see OQ-SEC-04). |  |  |  |
| 3 | Open and print the calibration certificate. | Certificate with instrument, readings, standards used, result, signatures and certificate number. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-09 Gauge R&R

**Requirements:** URS-CAL-013

**Prerequisites:** MSA enabled in configuration. A data set with a known result (for example from a published worked example of the average-and-range method).

**Note:** Approval is unsigned (KG-164).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a study (Calibration > Configuration > MSA / Gage R&R), enter the trials, compute. | %GRR equals the reference value; verdict acceptable below 10 %, conditional up to 30 %, otherwise unacceptable. |  |  |  |
| 2 | Compute with one part only. | Refused: at least 2 parts and 2 trials. |  |  |  |
| 3 | Approve; then change a trial. | Approved; change refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-CAL-10 Providers and permissions

**Requirements:** URS-CAL-014, URS-ACC-008

**Prerequisites:** TA-USER-A; TA-READ.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a provider with accreditation number and expiry. | Created. |  |  |  |
| 2 | As TA-READ send create instrument, submit event, approve event requests. | Each HTTP 403. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.13 Risk management

### OQ-RISK-01 Framework and scoring

**Requirements:** URS-RISK-001, URS-RISK-002, URS-RISK-003

**Prerequisites:** A risk framework with factors Severity and Probability (levels 1–5), formula product, levels Low 1–5, Medium 6–14, High 15–25 (High: acceptance "unacceptable", requires approval, requires control). A register. TA-USER-A, TA-USER-B hold role OQ_FULL.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create a risk in the register (`/risk/risks`). | Number `RISK-<year>-NNNN`; status identified. |  |  |  |
| 2 | Score Severity 4, Probability 4. | Score 16, level High; next review date set from the level. |  |  |  |
| 3 | Score Severity 2, Probability 3 on another risk. | Score 6, level Medium. |  |  |  |
| 4 | Score with a rank that is not a defined level (API). | Refused. |  |  |  |
| 5 | Enter a residual score on a risk with no initial score. | Refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-02 Assessment approval

**Requirements:** URS-RISK-004, URS-ESG-001, URS-ESG-007

**Prerequisites:** A risk framework with factors Severity and Probability (levels 1–5), formula product, levels Low 1–5, Medium 6–14, High 15–25 (High: acceptance "unacceptable", requires approval, requires control). A register. TA-USER-A, TA-USER-B hold role OQ_FULL.

**Note:** Step 2 is expected to FAIL (KG-039).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A create an assessment (`/risk/assessments`) with two lines; score one; approve. | Refused: all lines must be scored. |  |  |  |
| 2 | Score the second line. As TA-USER-A approve the own assessment. | Refused: the author cannot approve. |  |  |  |
| 3 | As TA-USER-B approve with a wrong password. | Refused: "Signature credential is incorrect". |  |  |  |
| 4 | As TA-USER-B approve correctly. | Approved; signature recorded; the assessment can no longer be edited. |  |  |  |
| 5 | On another assessment reject without a reason. | Refused. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-03 Controls

**Requirements:** URS-RISK-005

**Prerequisites:** The High risk from OQ-RISK-01.

**Note:** Verification is not signed (KG-170).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter a residual score without any implemented control. | Refused: the level requires a control. |  |  |  |
| 2 | Add a control, set it implemented, verify it as effective. | Verified with user and time; password required. |  |  |  |
| 3 | Verify another control as ineffective. | Residual score and acceptance of the risk are cleared. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-04 Residual risk acceptance

**Requirements:** URS-RISK-006, URS-ESG-001, URS-ESG-007

**Prerequisites:** The High risk with residual score still High.

**Note:** Step 5 is expected to FAIL (KG-171).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-A accept without a justification. | Refused. |  |  |  |
| 2 | Accept with justification but no second-person approval. | Refused: approval required for this level. |  |  |  |
| 3 | As TA-USER-A request approval and decide it. | Decision refused: the requester cannot decide. |  |  |  |
| 4 | As TA-USER-B decide (password). As TA-USER-A accept (password, justification, benefit-risk rationale). | Accepted; two signatures recorded. |  |  |  |
| 5 | On another risk with residual score send `PATCH /api/risk/risks/<id>/status` with status ACCEPTED. | Refused: acceptance only through the signed acceptance step. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-05 Release gate on certificate issue

**Requirements:** URS-RISK-008

**Prerequisites:** A sample ready for certificate issue whose product or supplier is linked to an open, unaccepted High risk. TA-USER-B holds `coa.issue` but not `risk.override_gate`.

**Note:** Steps 2 and 4 are expected to FAIL (KG-172).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | As TA-USER-B issue the certificate. | Refused with a message naming the risk. |  |  |  |
| 2 | Issue with the override option and a reason. | Refused: `risk.override_gate` is required. |  |  |  |
| 3 | As a user who holds `risk.override_gate` issue with override and reason. | Issued; the override and its reason are in the audit trail. |  |  |  |
| 4 | Release a batch linked to the same risk. | Refused by the gate. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-06 Reviews and analytics

**Requirements:** URS-RISK-007, URS-RISK-010

**Prerequisites:** A risk framework with factors Severity and Probability (levels 1–5), formula product, levels Low 1–5, Medium 6–14, High 15–25 (High: acceptance "unacceptable", requires approval, requires control). A register. TA-USER-A, TA-USER-B hold role OQ_FULL.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Complete a due review with outcome "closed". | Risk closed; review recorded with user and time. |  |  |  |
| 2 | Open Risk > Overview (`/risk/dashboard`) heat map. | Each open risk appears in the cell of its Severity and Probability; counts equal the register. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-07 Trigger from the laboratory

**Requirements:** URS-RISK-009

**Prerequisites:** A trigger rule for confirmed OOS. Risk module on.

**Note:** A failure of the trigger is not reported (KG-173).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Close an investigation with classification "confirmed OOS". | A risk is raised according to the rule and linked to the investigation. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-RISK-08 Risks are not physically deleted

**Requirements:** URS-RISK-011

**Prerequisites:** TEST ENVIRONMENT. A risk X.

**Note:** Expected to FAIL at the time of writing (known gap KG-043). Record the actual result and raise a deviation; do not change the expected result. The audit trail keeps a copy of the deleted row; confirm that.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Delete X. Run `SELECT count(*) FROM "Risk" WHERE id = '<X>';` | 1 (row kept, marked deleted). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 6.14 Integrations

### OQ-INT-01 ERP interface key

**Requirements:** URS-INT-003

**Prerequisites:** Test environment with `ERP_API_KEY` set. REST client.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send `GET /api/integrations/erp/batch-status` without `X-Api-Key`. | HTTP 401. |  |  |  |
| 2 | Send with a wrong key. | HTTP 401, code `API_KEY_INVALID`. |  |  |  |
| 3 | Remove `ERP_API_KEY`, restart, send with the old key. | HTTP 404 (interface off). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-INT-02 Goods receipt

**Requirements:** URS-INT-001, URS-INT-004

**Prerequisites:** `ERP_API_KEY` set. Product P exists (raw material) with an active supplier.

**Note:** Step 5 is expected to FAIL: no actor is recorded (KG-049).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send `POST /api/integrations/erp/goods-receipt` for P with a batch number, goods receipt number and supplier. | Batch created in quarantine, source ERP. |  |  |  |
| 2 | Send the identical message again. | No second batch; answer says not created. |  |  |  |
| 3 | Send the same batch number with a different goods receipt number. | HTTP 409, `BATCH_EXISTS_OTHER_GRN`. |  |  |  |
| 4 | Send for an unknown product code. | HTTP 404, `PRODUCT_NOT_FOUND`. |  |  |  |
| 5 | Check the audit trail for the batch. | Creation attributed to a named interface actor (actor type INTEGRATION). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-INT-03 Batch status query

**Requirements:** URS-INT-002

**Prerequisites:** The batch from OQ-INT-02.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send `GET /api/integrations/erp/batch-status` for the batch. | Batch number, status, stock status, goods receipt number, last update. |  |  |  |
| 2 | Try a POST that would release or approve a batch through the interface. | No such function (404). |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### OQ-INT-04 Interface switched off with its module

**Requirements:** URS-LIC-004, URS-INT-003

**Prerequisites:** Integrations module switched off or not licensed.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Send a goods receipt with the correct key. | HTTP 403, `MODULE_DISABLED` or `MODULE_NOT_LICENSED`. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 7. Summary of results

| Test | Title | Steps | Result (Pass / Fail) | Deviation no. | Tester / date |
|---|---|---|---|---|---|
| OQ-ACC-01 | Sign-in with valid and invalid credentials | 4 |  |  |  |
| OQ-ACC-02 | Account lock after repeated wrong passwords | 4 |  |  |  |
| OQ-ACC-03 | Password rule | 3 |  |  |  |
| OQ-ACC-04 | Password expiry | 3 |  |  |  |
| OQ-ACC-05 | Unique user identity | 3 |  |  |  |
| OQ-ACC-06 | Deactivated user | 4 |  |  |  |
| OQ-ACC-07 | Permission enforced on the server (negative) | 6 |  |  |  |
| OQ-ACC-08 | Functions that need sign-in only (negative) | 3 |  |  |  |
| OQ-ACC-09 | Deny overrides grant | 4 |  |  |  |
| OQ-ACC-10 | Per-workflow-type access to quality events | 4 |  |  |  |
| OQ-ACC-11 | Site restriction | 3 |  |  |  |
| OQ-ACC-12 | Who holds a permission; access matrix export | 3 |  |  |  |
| OQ-ACC-13 | Self-registration is closed | 1 |  |  |  |
| OQ-ACC-14 | Session idle timeout and maximum length | 4 |  |  |  |
| OQ-ACC-15 | Multi-factor authentication | 6 |  |  |  |
| OQ-ACC-16 | Sign-out | 2 |  |  |  |
| OQ-ACC-17 | Single sign-on (OpenID Connect) | 6 |  |  |  |
| OQ-ATR-01 | Create, change and soft delete are recorded | 4 |  |  |  |
| OQ-ATR-02 | Audit trail cannot be changed or deleted (database level) | 4 |  |  |  |
| OQ-ATR-03 | Integrity check of the audit trail | 2 |  |  |  |
| OQ-ATR-04 | View, filter and export; export is recorded | 5 |  |  |  |
| OQ-ATR-05 | Credentials are not written to the audit trail | 2 |  |  |  |
| OQ-ATR-06 | Reason for change on a GxP value | 3 |  |  |  |
| OQ-ATR-07 | Role and permission changes are recorded | 4 |  |  |  |
| OQ-ATR-08 | Periodic audit-trail review | 6 |  |  |  |
| OQ-ATR-09 | Document and certificate viewing is recorded | 3 |  |  |  |
| OQ-ATR-10 | Background job actions are attributed to a system actor | 2 |  |  |  |
| OQ-ESG-01 | Signature needs the signer's credential (negative) | 5 |  |  |  |
| OQ-ESG-02 | Signature needs a reason | 2 |  |  |  |
| OQ-ESG-03 | Signature content | 3 |  |  |  |
| OQ-ESG-04 | Signer is always the signed-in user | 1 |  |  |  |
| OQ-ESG-05 | General signing endpoint is restricted (negative) | 1 |  |  |  |
| OQ-ESG-06 | Second person required | 2 |  |  |  |
| OQ-ESG-07 | Signature shown on printed copy | 3 |  |  |  |
| OQ-ESG-08 | Signature and change are stored together | 1 |  |  |  |
| OQ-LIC-01 | Module state is reported | 3 |  |  |  |
| OQ-LIC-02 | Altered licence is refused (negative) | 3 |  |  |  |
| OQ-LIC-03 | Licence for another installation is refused (negative) | 1 |  |  |  |
| OQ-LIC-04 | Licence install: preview, signature, history | 7 |  |  |  |
| OQ-LIC-05 | Unlicensed module is refused and hidden (negative) | 6 |  |  |  |
| OQ-LIC-06 | Switch a module off and on | 8 |  |  |  |
| OQ-LIC-07 | Sub-module follows its parent | 3 |  |  |  |
| OQ-LIC-08 | Expired licence: grace period, then read-only | 7 |  |  |  |
| OQ-LIC-09 | No licence: platform stays available | 5 |  |  |  |
| OQ-LIC-10 | User and site limits | 5 |  |  |  |
| OQ-LIC-11 | Quality-event sub-modules | 3 |  |  |  |
| OQ-LIC-12 | Background jobs skip an unavailable module | 2 |  |  |  |
| OQ-LIC-13 | Links to an unavailable module | 2 |  |  |  |
| OQ-LIC-14 | Expiry warning | 2 |  |  |  |
| OQ-SEC-01 | Sign-in rate limit | 2 |  |  |  |
| OQ-SEC-02 | Invalid input is refused | 3 |  |  |  |
| OQ-SEC-03 | Security headers and origin | 2 |  |  |  |
| OQ-SEC-04 | Public verification pages | 5 |  |  |  |
| OQ-SEC-05 | Logs contain no secrets | 2 |  |  |  |
| OQ-SEC-06 | API documentation is not public | 1 |  |  |  |
| OQ-BKP-01 | Backup run | 5 |  |  |  |
| OQ-BKP-02 | Restore into an empty database | 6 |  |  |  |
| OQ-BKP-03 | Backup before upgrade | 2 |  |  |  |
| OQ-QMS-01 | Raise a record | 4 |  |  |  |
| OQ-QMS-02 | Required form blocks the transition (negative) | 2 |  |  |  |
| OQ-QMS-03 | Action restricted to allowed role (negative) | 3 |  |  |  |
| OQ-QMS-04 | Approval: creator cannot approve own record | 3 |  |  |  |
| OQ-QMS-05 | Approval requires electronic signature | 1 |  |  |  |
| OQ-QMS-06 | Rejection requires a reason and ends the record | 3 |  |  |  |
| OQ-QMS-07 | Hold and resume | 4 |  |  |  |
| OQ-QMS-08 | Workflow configuration and versioning | 4 |  |  |  |
| OQ-QMS-09 | Soft delete | 4 |  |  |  |
| OQ-QMS-10 | Child record | 2 |  |  |  |
| OQ-QMS-11 | Due time, breach and escalation | 5 |  |  |  |
| OQ-QMS-12 | Due-time extension | 4 |  |  |  |
| OQ-QMS-13 | Sequential approval | 2 |  |  |  |
| OQ-QMS-14 | Risk criteria block a transition | 2 |  |  |  |
| OQ-QMS-15 | E-mail notification | 1 |  |  |  |
| OQ-QMS-16 | Form deletion keeps submissions | 1 |  |  |  |
| OQ-AUD-01 | Audit register approval | 6 |  |  |  |
| OQ-AUD-02 | Programme execution and findings | 4 |  |  |  |
| OQ-AUD-03 | Non-conformance and CAPA | 4 |  |  |  |
| OQ-AUD-04 | CAPA closure | 1 |  |  |  |
| OQ-AUD-05 | Audit report | 2 |  |  |  |
| OQ-AUD-06 | Recurring schedule | 2 |  |  |  |
| OQ-AUD-07 | Master data | 2 |  |  |  |
| OQ-DMS-01 | Create, submit, reject, approve | 8 |  |  |  |
| OQ-DMS-02 | Author cannot approve own document | 1 |  |  |  |
| OQ-DMS-03 | Direct issue without signature (negative) | 1 |  |  |  |
| OQ-DMS-04 | Content locked during review | 1 |  |  |  |
| OQ-DMS-05 | Revision and version history | 5 |  |  |  |
| OQ-DMS-06 | Periodic review | 3 |  |  |  |
| OQ-DMS-07 | Read and understood | 4 |  |  |  |
| OQ-DMS-08 | Delete and retire | 3 |  |  |  |
| OQ-DMS-09 | Permissions (negative) | 2 |  |  |  |
| OQ-DMS-10 | Controlled print | 1 |  |  |  |
| OQ-LMS-01 | Course life cycle and signed publication | 6 |  |  |  |
| OQ-LMS-02 | Assignment and training matrix | 4 |  |  |  |
| OQ-LMS-03 | Exam: grading, attempts, signature | 5 |  |  |  |
| OQ-LMS-04 | Exam time limit | 1 |  |  |  |
| OQ-LMS-05 | Certificate and public verification | 2 |  |  |  |
| OQ-LMS-06 | Written answers and manual grading | 4 |  |  |  |
| OQ-LMS-07 | Reports | 4 |  |  |  |
| OQ-LMS-08 | Re-assignment on expiry | 2 |  |  |  |
| OQ-LMS-09 | Classroom session | 1 |  |  |  |
| OQ-LIMS-01 | Master data and permissions | 3 |  |  |  |
| OQ-LIMS-02 | Specification version control | 5 |  |  |  |
| OQ-LIMS-03 | Sample registration | 3 |  |  |  |
| OQ-LIMS-04 | Sample receipt checklist | 4 |  |  |  |
| OQ-LIMS-05 | Chain of custody and aliquots | 2 |  |  |  |
| OQ-LIMS-06 | Test assignment copies specification limits | 4 |  |  |  |
| OQ-LIMS-07 | Start checks: method, analyst, instrument (negative) | 6 |  |  |  |
| OQ-LIMS-08 | Result evaluation and rounding | 4 |  |  |  |
| OQ-LIMS-09 | Calculation must be used; record retained | 5 |  |  |  |
| OQ-LIMS-10 | Review: second person, raw data, signature | 6 |  |  |  |
| OQ-LIMS-11 | Sample release checks | 6 |  |  |  |
| OQ-LIMS-12 | Release without signature through the status function (negative) | 1 |  |  |  |
| OQ-LIMS-13 | OOS investigation | 7 |  |  |  |
| OQ-LIMS-14 | Certificate of analysis | 7 |  |  |  |
| OQ-LIMS-15 | Batch registration rules | 6 |  |  |  |
| OQ-LIMS-16 | Batch usage decision and release by two persons | 7 |  |  |  |
| OQ-LIMS-17 | Retained sample and witnessed destruction | 6 |  |  |  |
| OQ-LIMS-18 | Calculation formula approval | 5 |  |  |  |
| OQ-LIMS-19 | Reagents and standards | 7 |  |  |  |
| OQ-LIMS-20 | Analyst authorisation | 3 |  |  |  |
| OQ-LIMS-21 | Stability study | 7 |  |  |  |
| OQ-LIMS-22 | Quality-control chart | 4 |  |  |  |
| OQ-LIMS-23 | Environmental monitoring and media fill | 8 |  |  |  |
| OQ-LIMS-24 | Raw data files | 7 |  |  |  |
| OQ-LIMS-25 | Equipment logbook and calibration record | 4 |  |  |  |
| OQ-LIMS-26 | Laboratory reports | 2 |  |  |  |
| OQ-LIMS-27 | Method and test definition approval | 3 |  |  |  |
| OQ-LIMS-28 | Instrument result import | 4 |  |  |  |
| OQ-CAL-01 | Instrument and plan | 5 |  |  |  |
| OQ-CAL-02 | Calibration: readings and calculated result | 5 |  |  |  |
| OQ-CAL-03 | Review and approval by different persons with signature | 5 |  |  |  |
| OQ-CAL-04 | Next due date and status | 3 |  |  |  |
| OQ-CAL-05 | Out-of-tolerance assessment | 7 |  |  |  |
| OQ-CAL-06 | Overdue instrument blocked in the laboratory | 1 |  |  |  |
| OQ-CAL-07 | In-use check | 3 |  |  |  |
| OQ-CAL-08 | Label and certificate | 3 |  |  |  |
| OQ-CAL-09 | Gauge R&R | 3 |  |  |  |
| OQ-CAL-10 | Providers and permissions | 2 |  |  |  |
| OQ-RISK-01 | Framework and scoring | 5 |  |  |  |
| OQ-RISK-02 | Assessment approval | 5 |  |  |  |
| OQ-RISK-03 | Controls | 3 |  |  |  |
| OQ-RISK-04 | Residual risk acceptance | 5 |  |  |  |
| OQ-RISK-05 | Release gate on certificate issue | 4 |  |  |  |
| OQ-RISK-06 | Reviews and analytics | 2 |  |  |  |
| OQ-RISK-07 | Trigger from the laboratory | 1 |  |  |  |
| OQ-RISK-08 | Risks are not physically deleted | 1 |  |  |  |
| OQ-INT-01 | ERP interface key | 3 |  |  |  |
| OQ-INT-02 | Goods receipt | 5 |  |  |  |
| OQ-INT-03 | Batch status query | 2 |  |  |  |
| OQ-INT-04 | Interface switched off with its module | 1 |  |  |  |

## 8. Deviation log

| Deviation no. | Test and step | Description | Impact assessment | Resolution | Closed by / date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

## 9. Conclusion

The operational qualification is complete when every test has a result, every deviation is closed or accepted with a documented reason, and the statement below is signed.

Number of tests executed: ______ Passed: ______ Failed: ______ Open deviations: ______

Conclusion (acceptable / not acceptable, with reason): ________________________________________________

| Role | Name | Signature | Date |
|---|---|---|---|
| Test lead | | | |
| System owner | | | |
| Quality assurance | | | |
