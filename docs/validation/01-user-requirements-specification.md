# User Requirements Specification

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 01 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose

This document lists the requirements that a regulated user is expected to place on Quantum Kaizen. It is a supplier template. The customer must review it, remove requirements for modules they do not use, add their own, and approve the result as their URS.

Every requirement was written against the source code. The column "Status" says what was found there. It is not a test result: nothing in this package has been executed (see KNOWN-GAPS.md, KG-073).

## 2. Status values

| Status | Meaning |
|---|---|
| Implemented | The function was found in the committed source code. |
| Partly implemented | Part of the requirement is met. The known-gap column names what is missing. |
| In progress | Code exists in the uncommitted working copy and is not released. It may change. |
| Not implemented | Nothing in the code meets the requirement. |
| Customer responsibility | Met by the customer's infrastructure or procedures, not by the software. |
| Supplied, not verified | Delivered with this package (scripts) but never run. |

A requirement that is not "Implemented" stays in this list on purpose. The customer decides for each one whether to accept the gap with a procedural control, wait for the supplier, or not use the function.

## 3. Numbering

`URS-<area>-nnn`. Areas: ACC (Platform: access control), ATR (Platform: audit trail), ESG (Platform: electronic signature), LIC (Platform: licensing and module toggles), SEC (Platform: security), BKP (Platform: backup and recovery), QMS (Quality events (CAPA, Change Control, Deviation and other workflow types)), AUD (Audit management), DMS (Document management), LMS (Training (LMS)), LIMS (Laboratory (LIMS)), CAL (Calibration), RISK (Risk management), INT (Integrations).

## 4. Summary

| Area | Requirements | Implemented | Partly | In progress | Not implemented | Customer | Supplied, not verified |
|---|---|---|---|---|---|---|---|
| Platform: access control | 18 | 8 | 5 | 3 | 2 | 0 | 0 |
| Platform: audit trail | 13 | 5 | 8 | 0 | 0 | 0 | 0 |
| Platform: electronic signature | 10 | 2 | 7 | 0 | 1 | 0 | 0 |
| Platform: licensing and module toggles | 14 | 0 | 0 | 14 | 0 | 0 | 0 |
| Platform: security | 10 | 1 | 3 | 2 | 2 | 2 | 0 |
| Platform: backup and recovery | 7 | 0 | 1 | 0 | 0 | 2 | 4 |
| Quality events (CAPA, Change Control, Deviation and other workflow types) | 20 | 9 | 6 | 0 | 5 | 0 | 0 |
| Audit management | 10 | 4 | 5 | 0 | 1 | 0 | 0 |
| Document management | 12 | 3 | 5 | 0 | 4 | 0 | 0 |
| Training (LMS) | 13 | 3 | 9 | 0 | 1 | 0 | 0 |
| Laboratory (LIMS) | 31 | 14 | 16 | 1 | 0 | 0 | 0 |
| Calibration | 16 | 7 | 7 | 0 | 2 | 0 | 0 |
| Risk management | 11 | 5 | 5 | 0 | 1 | 0 | 0 |
| Integrations | 5 | 3 | 1 | 1 | 0 | 0 | 0 |
| **Total** | 190 | 64 | 78 | 21 | 19 | 4 | 4 |

## 5. Requirements

### 5.1 Platform: access control

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-ACC-001 | Each user shall have an individual account identified by a unique e-mail address. An e-mail address or employee id shall not be reused for another person, including after the account is deactivated. | Implemented | — |
| URS-ACC-002 | Access shall require sign-in with e-mail address and password. Passwords shall be stored only as a one-way hash. | Implemented | — |
| URS-ACC-003 | A new password shall have at least 10 characters and contain an upper-case letter, a lower-case letter, a digit and a symbol. | Implemented | — |
| URS-ACC-004 | An account shall be locked after a configurable number of consecutive wrong passwords (default 5) for a configurable time (default 15 minutes). A locked account shall refuse the correct password until the lock ends. | Implemented | — |
| URS-ACC-005 | Password expiry shall be configurable. When a password is older than the configured age, sign-in shall be refused until the password is changed. | Partly implemented | KG-014 |
| URS-ACC-006 | A user shall be forced to change a password set by an administrator (new account or reset) at the next sign-in. | Not implemented | KG-014 |
| URS-ACC-007 | Permissions shall be granted through roles, through departments and through per-user grant and deny entries. A per-user deny shall override every grant. | Implemented | — |
| URS-ACC-008 | Every function that reads or changes GxP records shall check the user's permission on the server. A request without the permission shall be refused with HTTP 403 and shall change nothing. | Partly implemented | KG-018 |
| URS-ACC-009 | The user interface shall not show menus, tabs or pages for functions the user has no permission to use. | Implemented | — |
| URS-ACC-010 | User accounts shall be deactivated, never deleted. A deactivated user shall not be able to sign in or continue to use an open session. | Partly implemented | KG-013 |
| URS-ACC-011 | A user without the "view all sites" permission shall see only the records of the site the user is assigned to. | Partly implemented | KG-021 |
| URS-ACC-012 | An administrator shall be able to list who holds a given permission and to export the access matrix for periodic access review. | Partly implemented | KG-019 |
| URS-ACC-013 | A session shall end after a configurable period without activity and after a configurable maximum length. | In progress | KG-013 |
| URS-ACC-014 | Users shall be able to protect sign-in with a second factor (authenticator app, time-based one-time code). The organisation shall be able to make it mandatory. | In progress | KG-010 |
| URS-ACC-015 | Sign-in through the company identity provider (SAML or OpenID Connect single sign-on). | In progress | KG-011 |
| URS-ACC-016 | Self-registration shall be disabled unless the organisation switches it on. A self-registered account shall have no permissions until an administrator assigns a role. | Implemented | — |
| URS-ACC-017 | Access to quality-event records shall be granted separately for each workflow type (for example CAPA without Change Control) and separately for read, create, update, delete and transition. | Implemented | — |
| URS-ACC-018 | Signing out shall end the session on the server so that the session token can no longer be used. | Not implemented | KG-013 |

### 5.2 Platform: audit trail

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-ATR-001 | Creation, change and deletion of GxP records and of configuration shall be recorded automatically in an audit trail with the record, the field, the old value and the new value. | Partly implemented | KG-040 |
| URS-ATR-002 | Each audit trail entry shall record who made the change (name, employee id, role and department at that time), when (server date and time with time zone), and from where (session id, IP address, request id). | Implemented | — |
| URS-ATR-003 | Audit trail entries shall not be changeable or deletable by any user or by the application, including administrators. | Implemented | — |
| URS-ATR-004 | Alteration or removal of audit trail entries made outside the application shall be detectable, and an authorised user shall be able to run the check and see the result. | Partly implemented | KG-041 |
| URS-ATR-005 | Security events shall be recorded: successful sign-in, failed sign-in (including the reason), account lock, password change, and changes to roles and permissions. | Partly implemented | KG-020 |
| URS-ATR-006 | Authorised users shall be able to view, filter and export the audit trail in a readable form. Each export shall itself be recorded. | Implemented | — |
| URS-ATR-007 | The change history of a single record shall be viewable from the audit trail by record type and record id. | Implemented | — |
| URS-ATR-008 | A periodic review of the audit trail shall be recordable per module and period, with the number of entries reviewed, the outcome and findings, signed electronically. A period shall not be reviewable twice. | Partly implemented | KG-004, KG-038 |
| URS-ATR-009 | Passwords, signature credentials, tokens and other secrets shall never be written to the audit trail. | Implemented | — |
| URS-ATR-010 | A change to a GxP record after its first entry shall require a reason, and the reason shall be stored in the audit trail. | Partly implemented | KG-044 |
| URS-ATR-011 | If the audit trail entry for a change cannot be written, the user shall be told; a change shall not be left silently without its entry. | Partly implemented | KG-045 |
| URS-ATR-012 | Viewing of controlled documents and certificates of analysis shall be recorded. | Partly implemented | KG-042 |
| URS-ATR-013 | Actions performed by background jobs and interfaces shall be recorded under a named system actor, not under a person. | Partly implemented | KG-049 |

### 5.3 Platform: electronic signature

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-ESG-001 | An electronic signature shall require the signer to enter a secret credential at the moment of signing. The signer shall always be the signed-in user. | Partly implemented | KG-030, KG-031, KG-035 |
| URS-ESG-002 | Each signature shall record the printed name of the signer, the date and time, and the meaning of the signature. | Implemented | — |
| URS-ESG-003 | Signature records shall not be changeable or deletable by any user or by the application. | Implemented | — |
| URS-ESG-004 | A signature shall be linked to the record it signs so that it cannot be removed, copied or transferred to another record, and so that a later change to the record is evident. | Partly implemented | KG-033 |
| URS-ESG-005 | A signature shall carry a reason of at least 10 characters where the signed step is a decision (release, reject, approve, close). | Partly implemented | KG-037 |
| URS-ESG-006 | A wrong signature credential shall refuse the step, shall leave the record unchanged, and shall be recorded as a security event. | Partly implemented | KG-036 |
| URS-ESG-007 | Steps that need a second person (review, approval, release, verification) shall refuse the person who performed the preceding step. | Partly implemented | KG-039 |
| URS-ESG-008 | Signed records shall show the signer, date and meaning on screen and on printed or exported copies. | Partly implemented | KG-050 |
| URS-ESG-009 | A signature and the change it authorises shall be saved together: either both are stored or neither. | Not implemented | KG-032 |
| URS-ESG-010 | A signature shall be creatable only as part of a defined step by a user who is permitted to perform that step. | Partly implemented | KG-034 |

### 5.4 Platform: licensing and module toggles

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-LIC-001 | A module shall be usable only when it is licensed, its licence has not expired beyond the grace period, and it is switched on. | In progress | KG-001 |
| URS-LIC-002 | A licence shall be a file signed by the supplier. The system shall verify it without an internet connection and shall refuse a file that has been altered. | In progress | KG-001 |
| URS-LIC-003 | A licence shall be bound to one installation. A licence issued for another installation shall be refused. | In progress | KG-001 |
| URS-LIC-004 | For a module that is not licensed or is switched off, the server shall refuse every request to the module, and the user interface shall hide the module. | In progress | KG-001, KG-005 |
| URS-LIC-005 | A user with the module-management permission shall be able to switch a licensed module off and on. Each change shall require an electronic signature and a reason and shall be recorded in the audit trail. | In progress | KG-001, KG-002 |
| URS-LIC-006 | Switching a module off shall delete no data. Switching it on again shall make all its records available as before. | In progress | KG-001 |
| URS-LIC-007 | When a module licence has expired and the grace period is over, the module shall become read-only: records can be viewed and exported, but not created or changed. | In progress | KG-001 |
| URS-LIC-008 | A sub-module shall never be more available than its parent module. | In progress | KG-001, KG-003 |
| URS-LIC-009 | When the licensed number of active users or sites is reached, creating or reactivating a further user or creating a further site shall be refused. Existing users and sites shall not be affected. | In progress | KG-001 |
| URS-LIC-010 | Installing a licence shall show what will change before it is applied, shall require an electronic signature and a reason, and shall keep a history of all installed licences. | In progress | KG-001, KG-002 |
| URS-LIC-011 | Sign-in, user administration, the audit trail and the licence screen shall remain available when no licence is installed or all licences have expired. | In progress | KG-001, KG-004 |
| URS-LIC-012 | Background jobs shall not create or change records of a module that is not fully available. | In progress | KG-001 |
| URS-LIC-013 | Administrators shall be warned from 30 days before a module licence expires. | In progress | KG-001, KG-007 |
| URS-LIC-014 | A function that links to another module shall behave in a defined way when that module is not available (do nothing, or refuse with a clear message). | In progress | KG-001, KG-003 |

### 5.5 Platform: security

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-SEC-001 | All traffic between browser and server shall be encrypted (TLS). | Customer responsibility | KG-060 |
| URS-SEC-002 | The server shall send standard security headers and shall accept browser requests only from the configured web address. | Partly implemented | KG-061 |
| URS-SEC-003 | Sign-in and the whole API shall be rate limited. | In progress | KG-012 |
| URS-SEC-004 | Secrets (database password, token signing key, interface keys) shall be supplied through configuration, not stored in the software. The server shall not start with missing or malformed mandatory configuration. | Partly implemented | KG-016 |
| URS-SEC-005 | The server shall write structured logs that contain no passwords or tokens, and shall provide liveness and readiness checks. | In progress | KG-062 |
| URS-SEC-006 | Input to every API function shall be validated; invalid input shall be refused without changing data. | Implemented | — |
| URS-SEC-007 | Public verification pages (certificate of analysis, training certificate, calibration label) shall show only the data needed to verify the item. | Partly implemented | KG-063 |
| URS-SEC-008 | An independent penetration test shall have been performed and its findings resolved. | Not implemented | KG-070 |
| URS-SEC-009 | Performance shall have been demonstrated with realistic data volumes and user numbers. | Not implemented | KG-071 |
| URS-SEC-010 | Server clocks shall be synchronised to a reliable time source. | Customer responsibility | — |

### 5.6 Platform: backup and recovery

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-BKP-001 | The complete database, which contains all records, the audit trail, signatures and all uploaded files, shall be backed up on a schedule. | Supplied, not verified | KG-080 |
| URS-BKP-002 | Each backup shall have a checksum, and the checksum shall be verified before a restore. | Supplied, not verified | KG-080 |
| URS-BKP-003 | Backups shall be kept for a configurable retention period and removed after it. | Supplied, not verified | KG-080 |
| URS-BKP-004 | A written restore procedure shall exist and shall be tested periodically with recorded evidence. | Customer responsibility | KG-080 |
| URS-BKP-005 | Recovery time and recovery point objectives shall be defined and shown to be met. | Customer responsibility | KG-080 |
| URS-BKP-006 | After a restore the audit trail shall be complete to the time of the backup and its integrity check shall pass. | Supplied, not verified | KG-080 |
| URS-BKP-007 | A backup shall be taken before each software upgrade. | Partly implemented | KG-081 |

### 5.7 Quality events (CAPA, Change Control, Deviation and other workflow types)

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-QMS-001 | The organisation shall be able to configure workflow types (CAPA, Change Control, Deviation and others), each with stages, actions per stage, transitions and the roles or users allowed to perform each action. | Partly implemented | KG-100 |
| URS-QMS-002 | Workflows shall be versioned. A record already in progress shall continue on the workflow version it was raised on; new records shall use the latest version. | Implemented | — |
| URS-QMS-003 | A changed workflow shall be reviewed and approved before it becomes effective. | Not implemented | KG-101 |
| URS-QMS-004 | A record shall be raised only on an active workflow and shall receive a unique sequential number. | Implemented | — |
| URS-QMS-005 | A stage action shall be performable only by the roles or users configured for it. | Implemented | — |
| URS-QMS-006 | A stage action shall be refused while a form that is required at that stage has not been submitted. | Implemented | — |
| URS-QMS-007 | Approval policies shall be definable per stage action (single approver, any of, a required number, sequential). The creator of a record shall not approve it unless the policy explicitly allows it. | Partly implemented | KG-102 |
| URS-QMS-008 | Approvals and closing transitions of quality-event records shall be signed electronically. | Not implemented | KG-030 |
| URS-QMS-009 | Rejecting a record or an approval shall require a reason. | Not implemented | KG-103 |
| URS-QMS-010 | A record shall be placeable on hold with a mandatory reason and resumable; while on hold no stage action shall be possible. | Implemented | — |
| URS-QMS-011 | Due times shall be definable per stage using a business calendar; warning thresholds and breaches shall be detected. | Partly implemented | KG-104, KG-105 |
| URS-QMS-012 | An extension of a due time shall be requested with a reason and decided by a different person. | Partly implemented | KG-106 |
| URS-QMS-013 | Overdue records shall be escalated according to an escalation matrix, and the new assignee shall be notified in the application. | Partly implemented | KG-105 |
| URS-QMS-014 | Users shall be notified by e-mail of assignments, approvals and overdue records. | Not implemented | KG-107 |
| URS-QMS-015 | Each record shall show a time line of every action performed on it, with user and time. | Implemented | — |
| URS-QMS-016 | Records shall not be physically deleted; a deleted record shall remain in the database marked as deleted with user and time. | Implemented | — |
| URS-QMS-017 | A closed or rejected record shall not be editable. | Not implemented | KG-108 |
| URS-QMS-018 | A child record (for example a CAPA from a deviation or from a finding) shall be raisable from a parent record and shall stay linked to it. | Implemented | — |
| URS-QMS-019 | Forms shall be configurable and attachable to stages. Submitted forms shall be retained with the record. | Partly implemented | KG-109 |
| URS-QMS-020 | A stage action shall be blockable while a linked risk is at an unacceptable level. | Implemented | — |

### 5.8 Audit management

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-AUD-001 | An audit shall be planned in an audit register with scope, auditor and approver, and shall pass through draft, pending approval, and approved or rejected. Rejection shall require a reason. | Implemented | — |
| URS-AUD-002 | Only the approver named on the register shall be able to approve or reject it. | Partly implemented | KG-039 |
| URS-AUD-003 | Approval shall create an audit programme that can be started and completed, with a summary and score on completion. | Implemented | — |
| URS-AUD-004 | Findings shall be recorded against a programme with severity; findings shall not be added to a completed or cancelled programme. | Partly implemented | KG-110 |
| URS-AUD-005 | A finding (other than an observation) shall be promotable to a non-conformance, and a CAPA shall be raisable from it and stay linked. | Partly implemented | KG-111 |
| URS-AUD-006 | A CAPA shall be closable only after effectiveness verification by an authorised person, signed electronically. | Not implemented | KG-112 |
| URS-AUD-007 | Recurring audits shall be generated from schedule rules as draft registers. | Partly implemented | KG-105 |
| URS-AUD-008 | An audit report shall be producible showing register, programme, findings, non-conformances, CAPAs and signatures. | Implemented | — |
| URS-AUD-009 | Standards, clauses, audit types and focus areas shall be maintainable as master data. | Implemented | — |
| URS-AUD-010 | Creation, change, submission and deletion of audit registers and CAPAs shall be recorded in the audit trail. | Partly implemented | KG-040 |

### 5.9 Document management

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-DMS-001 | A controlled document shall be created with a unique document number, type, title and owner. | Implemented | — |
| URS-DMS-002 | A document shall pass through draft, in review, effective and retired. A reviewer shall be able to return it to draft with a mandatory reason. | Implemented | — |
| URS-DMS-003 | Making a document effective shall require approval with an electronic signature. | Partly implemented | KG-120 |
| URS-DMS-004 | An effective version shall be locked. A revision shall create a new version; all earlier versions shall be retained and viewable. | Partly implemented | KG-121 |
| URS-DMS-005 | The content of a document shall not be changeable while it is in review. | Not implemented | KG-122 |
| URS-DMS-006 | The author of a document shall not be its approver. | Not implemented | KG-039 |
| URS-DMS-007 | Each effective document shall have a periodic review date. Overdue reviews shall be flagged, and a completed review shall be recorded. | Partly implemented | KG-105, KG-123 |
| URS-DMS-008 | Users shall be assignable to read an effective document and shall acknowledge that they have read and understood it. | Partly implemented | KG-124 |
| URS-DMS-009 | Opening a document shall be recorded with user and time. | Partly implemented | KG-042 |
| URS-DMS-010 | Printed copies shall be identified as controlled or uncontrolled, with a watermark and print record. | Not implemented | KG-125 |
| URS-DMS-011 | Only a draft document shall be deletable, and deletion shall keep the record marked as deleted. | Implemented | — |
| URS-DMS-012 | Retiring a document shall require a reason and an electronic signature. | Not implemented | KG-126 |

### 5.10 Training (LMS)

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-LMS-001 | Courses shall be buildable from modules and lessons with content (video, slides, PDF, images, text, links, references to controlled documents). | Partly implemented | KG-130 |
| URS-LMS-002 | A course shall pass through draft, in review, published and retired. Publishing shall require an electronic signature. | Partly implemented | KG-131 |
| URS-LMS-003 | A published course shall not be editable; a change shall require a new version. | Partly implemented | KG-132 |
| URS-LMS-004 | Courses shall be assignable to users, roles, departments and sites. A training matrix shall assign required courses by role, department, site or job function, including automatically when a user joins or changes role. | Implemented | — |
| URS-LMS-005 | Exams shall support single-choice, multiple-choice, true/false and written questions, a pass mark, a maximum number of attempts, random selection and order of questions, and a time limit. | Partly implemented | KG-133 |
| URS-LMS-006 | Submission of an exam shall be signed electronically where the exam is configured to require it. | Partly implemented | KG-032 |
| URS-LMS-007 | Passing the final exam shall issue a certificate with a unique serial number and expiry date. A certificate shall be verifiable by a third party without an account. | Implemented | — |
| URS-LMS-008 | Training shall be re-assigned automatically when its validity ends. | Partly implemented | KG-134 |
| URS-LMS-009 | Overdue training shall be identified and reported, and the user and manager notified. | Partly implemented | KG-134 |
| URS-LMS-010 | Compliance reports, a per-user transcript and a CSV export of enrolments shall be available to authorised users. | Implemented | — |
| URS-LMS-011 | Acknowledging a controlled document shall complete the linked document-acknowledgement training. | Partly implemented | KG-135 |
| URS-LMS-012 | Classroom sessions shall be schedulable and attendance recordable. | Not implemented | KG-136 |
| URS-LMS-013 | Written answers shall be graded by an authorised person other than the learner, and the grade shall be recorded. | Partly implemented | KG-039 |

### 5.11 Laboratory (LIMS)

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-LIMS-001 | Master data shall be maintainable: products and materials, analytes, units, sampling points, customers, suppliers, laboratories, equipment and storage locations. | Implemented | — |
| URS-LIMS-002 | Test methods shall carry an approval status and a validation status with expiry, and shall be approved by an authorised second person. | Partly implemented | KG-140 |
| URS-LIMS-003 | Only an approved test definition shall be assignable to a sample. | Partly implemented | KG-141 |
| URS-LIMS-004 | Specifications shall be versioned. Approval shall supersede the previous approved version; an approved version shall not be editable; a revision shall create a new draft version. | Partly implemented | KG-142 |
| URS-LIMS-005 | A sample shall be registered with a unique sample number and analytical reference number, linked to product and batch, with the number of containers to sample calculated from the sampling plan. | Implemented | — |
| URS-LIMS-006 | Receipt of a sample in the laboratory shall be recorded against a checklist; a sample with a failed check shall not be accepted. | Implemented | — |
| URS-LIMS-007 | Chain of custody shall be recorded as entries that cannot be edited or removed; aliquots shall be traceable to the parent sample. | Implemented | — |
| URS-LIMS-008 | When tests are assigned, the limits of the current approved specification shall be copied to the test. A sample shall not be testable without an approved specification. | Partly implemented | KG-143 |
| URS-LIMS-009 | A test shall not start, and results shall not be entered, when the method is not approved or its validation has expired, the analyst is not authorised for the method, or the instrument is out of service or overdue for calibration. | Partly implemented | KG-144 |
| URS-LIMS-010 | Each numeric result shall be evaluated automatically against the specification as pass, out of trend or out of specification, after rounding to the specified number of decimals. | Partly implemented | KG-145 |
| URS-LIMS-011 | Changing an entered result shall require a reason of at least 10 characters, and the previous value shall be retained with the user and time. | Implemented | — |
| URS-LIMS-012 | Where an approved calculation is bound to a method, the result shall be obtained through the calculation and not typed in; the inputs, formula version and unrounded value shall be retained. | Implemented | — |
| URS-LIMS-013 | Calculation formulas shall be versioned and approved with an electronic signature by a person other than the author before use. | Partly implemented | KG-146 |
| URS-LIMS-014 | Completed tests shall be reviewed by a second person with an electronic signature. The reviewer shall not be the analyst. A test run on an instrument shall not be approved without attached raw data. | Partly implemented | KG-147 |
| URS-LIMS-015 | A sample shall be released or rejected only with an electronic signature, and released only when all tests are reviewed, no result is out of specification and no investigation is open. | Partly implemented | KG-148 |
| URS-LIMS-016 | An out-of-specification or out-of-trend result shall open an investigation automatically. The investigation shall follow phases with a checklist and shall be closed with a classification and an electronic signature. | Partly implemented | KG-149 |
| URS-LIMS-017 | A CAPA shall be raisable from an investigation and stay linked to it. | Implemented | — |
| URS-LIMS-018 | Quality-control results shall be charted against target mean and standard deviation and evaluated with control rules. | Partly implemented | KG-150 |
| URS-LIMS-019 | Stability studies shall have a protocol approved by a second person with an electronic signature, a pull schedule generated from conditions and time points, pulls recorded within a window, chamber excursions recorded and closed, and a trend report. | Implemented | — |
| URS-LIMS-020 | A certificate of analysis shall be generated from reviewed results, issued with an electronic signature by a person other than its creator, revocable with a signature, and verifiable by a third party. A certificate shall not be issued for a sample with an out-of-specification result or an open investigation. | Partly implemented | KG-151 |
| URS-LIMS-021 | Batches shall be registered with checks on dates, shelf life, supplier status and duplicates, and shall start in quarantine. | Implemented | — |
| URS-LIMS-022 | A batch shall receive a quality-control usage decision and a quality-assurance release by two different persons, each with an electronic signature, and only when the batch is ready (tests reviewed, no open investigation, certificate issued, components approved, in date). | Implemented | — |
| URS-LIMS-023 | Retained samples shall be recorded with quantity, location and retention date; withdrawals shall be recorded; destruction shall be allowed only after the retention date and shall be signed by the destroyer and a witness. | Implemented | — |
| URS-LIMS-024 | Reagents, reference standards, working standards, solutions and columns shall be managed with quarantine, release by a second person, expiry and stock; an expired or unreleased item shall not be usable in a test. | Partly implemented | KG-152 |
| URS-LIMS-025 | Analysts shall be authorised per method for a limited period by another person, with an electronic signature; authorisation shall be revocable. | Implemented | — |
| URS-LIMS-026 | Environmental and water monitoring results shall be recorded against sampling points and evaluated against alert and action limits; an action-level result shall open an excursion; media fills shall be recorded and evaluated. | Partly implemented | KG-153 |
| URS-LIMS-027 | Each instrument shall have a logbook whose entries cannot be edited or deleted; use in a test shall be logged automatically. | Implemented | — |
| URS-LIMS-028 | Raw data files shall be attachable to records with a checksum; a file shall be withdrawable with a reason but never deleted; files of an approved test shall be locked. | Partly implemented | KG-154 |
| URS-LIMS-029 | Reports shall be available: analytical record per sample, product quality review with capability indices, turnaround time and workload. | Implemented | — |
| URS-LIMS-030 | Results shall be importable directly from laboratory instruments or instrument data systems. | In progress | KG-155 |
| URS-LIMS-031 | Laboratory equipment shall carry a calibration record and due date; a failed calibration shall take the equipment out of service. | Partly implemented | KG-156 |

### 5.12 Calibration

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-CAL-001 | Instruments shall be registered with a unique code, category, criticality, location and serial number. | Implemented | — |
| URS-CAL-002 | Each instrument shall have one active calibration plan with calibration points, tolerances and interval. A changed plan shall be a new version. | Implemented | — |
| URS-CAL-003 | A calibration shall pass through scheduled, in progress, submitted, reviewed and approved. Approval shall not be possible without review. | Partly implemented | KG-160 |
| URS-CAL-004 | The system shall calculate the error and the pass or fail result of each point and of the calibration from the readings entered; as-found readings shall be mandatory for every point. | Implemented | — |
| URS-CAL-005 | On approval the next due date shall be calculated from the plan interval. Instruments shall be shown as due soon or overdue. | Partly implemented | KG-105 |
| URS-CAL-006 | A failed or conditional calibration shall require an out-of-tolerance impact assessment, with disposition and justification, approved by quality assurance, before the calibration can be approved. | Partly implemented | KG-161 |
| URS-CAL-007 | A failed calibration shall take the instrument out of service. Return to service shall require a later passing calibration or in-use check. | Implemented | — |
| URS-CAL-008 | An instrument that is overdue or out of service shall be blocked from use in other modules. | Not implemented | KG-162 |
| URS-CAL-009 | In-use verification checks shall be recordable per instrument with a result calculated by the system; a failed check shall take the instrument out of service where configured. | Implemented | — |
| URS-CAL-010 | Reference standards used in a calibration shall be recorded, and a standard that is not valid at the time of use shall prevent submission. | Implemented | — |
| URS-CAL-011 | Performing, reviewing and approving a calibration shall be signed electronically by different persons. | Not implemented | KG-031, KG-039 |
| URS-CAL-012 | A calibration certificate and an instrument label with a verification code shall be producible; the label shall be verifiable by scanning. | Partly implemented | KG-163 |
| URS-CAL-013 | Measurement system analysis (gauge repeatability and reproducibility) shall be recordable and calculated by the system. | Partly implemented | KG-164 |
| URS-CAL-014 | Calibration service providers and their accreditation shall be maintainable. | Implemented | — |
| URS-CAL-015 | Periodic calibrations shall be scheduled automatically ahead of the due date. | Partly implemented | KG-105 |
| URS-CAL-016 | A deviation, CAPA or risk shall be raisable from an out-of-tolerance assessment and stay linked. | Partly implemented | KG-165 |

### 5.13 Risk management

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-RISK-001 | Risk frameworks shall be configurable: factors, rating levels, score formula, risk levels and matrix. | Implemented | — |
| URS-RISK-002 | Risks shall be recorded in registers with unique numbers, category and owner. | Implemented | — |
| URS-RISK-003 | The risk score and risk level shall be calculated by the system from the ratings according to the framework. | Implemented | — |
| URS-RISK-004 | Risk assessments shall be recordable line by line and approved with an electronic signature by a person other than the author. | Partly implemented | KG-039 |
| URS-RISK-005 | Risk controls shall be recordable and their effectiveness verified by an authorised person with an electronic signature. | Partly implemented | KG-170 |
| URS-RISK-006 | Residual risk shall be accepted only with a justification and an electronic signature, and with second-person approval where the risk level requires it. | Partly implemented | KG-171 |
| URS-RISK-007 | Periodic risk reviews shall be scheduled from the risk level and recorded with an outcome. | Implemented | — |
| URS-RISK-008 | Issue of a certificate of analysis, approval of a change and release of a batch shall be blockable while a linked risk is unacceptable; an override shall require a specific permission, a reason and an electronic signature. | Partly implemented | KG-172 |
| URS-RISK-009 | Risks shall be raisable from events in other modules according to trigger rules. | Partly implemented | KG-173 |
| URS-RISK-010 | A heat map and risk analytics shall be available. | Implemented | — |
| URS-RISK-011 | Risks and risk controls shall not be physically deletable. | Not implemented | KG-043 |

### 5.14 Integrations

| ID | Requirement | Status | Known gap |
|---|---|---|---|
| URS-INT-001 | An ERP system shall be able to report a goods receipt, which creates a quarantined batch. Repeating the same message shall not create a second batch. | Implemented | — |
| URS-INT-002 | An ERP system shall be able to query the status of a batch. | Implemented | — |
| URS-INT-003 | The ERP interface shall require a secret key and shall be switched off when no key is configured. | Implemented | — |
| URS-INT-004 | Records created through an interface shall be attributed to that interface in the audit trail. | Partly implemented | KG-049 |
| URS-INT-005 | Connectors to laboratory instruments and outgoing notifications to other systems (webhooks) shall be available. | In progress | KG-155 |
