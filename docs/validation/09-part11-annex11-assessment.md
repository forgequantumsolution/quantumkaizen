# 21 CFR Part 11 and EU GMP Annex 11 Assessment

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 09 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer QA) | ____________________ Date: __________ |

## 1. Purpose and limits

This is the supplier's clause-by-clause self-assessment of the software against 21 CFR Part 11 (Subparts B and C) and EU GMP Annex 11 (2011).

- It assesses the **software as found in the source code**. It is not a statement that an installation complies. Compliance is achieved by the customer's validated installation together with the customer's procedures.
- Nothing has been tested. "Met" means the control was found in the code and no gap was found by reading it.
- The clause text is paraphrased. The regulation is the authority.
- This is not legal advice and not a certificate.

## 2. Assessment values

| Value | Meaning |
|---|---|
| Met | A technical control for the clause was found in the code, with no known gap. Still to be proven by the customer's OQ. |
| Partly met | A control exists but has a known gap, or covers only some modules. The gap is named. |
| Not met | The software has no control for a clause that needs a technical control. |
| Customer responsibility | The clause is met by procedure, organisation or infrastructure, not by software. Where the software supports it, that is said. |
| In progress | The control exists only in unreleased code. Counted as not met until released and tested. |

## 3. Summary

| | Met | Partly met | Not met | Customer responsibility |
|---|---|---|---|---|
| 21 CFR Part 11 (26 clauses assessed; 2 further clauses not applicable) | 1 | 14 | 3 | 8 |
| EU GMP Annex 11 (34 clauses and sub-clauses assessed) | 1 | 16 | 5 | 12 |

"Met" is rare because most clauses touch a function with at least one known gap, and because nothing has been tested.

The clauses rated **Not met**:

| Clause | Reason in one line |
|---|---|
| Part 11 §11.10(a) | No validation has been executed; this package is unexecuted. |
| Part 11 §11.70 | Signatures are linked to records by id only, and signature and change are not saved together. |
| Part 11 §11.300(d) | Failed signature attempts are not recorded and trigger nothing. |
| Annex 11 §4.1 | Validation documents exist as drafts; no executed evidence. |
| Annex 11 §4.6 | No documented process for assessing quality and performance across life-cycle stages. |
| Annex 11 §7.2 | Backup and restore have never been tested. |
| Annex 11 §11 | The system has never been through a periodic evaluation; no function supports one. |
| Annex 11 §17 | No archiving function. |

## 4. 21 CFR Part 11

### 4.1 Subpart B: electronic records

| Clause | Requirement (paraphrased) | Assessment | Evidence in the code, or the gap |
|---|---|---|---|
| 11.10(a) | Validation of the system to ensure accuracy, reliability, consistent intended performance, and the ability to discern invalid or altered records | **Not met** | No validation has been executed (KG-073). Automated tests cover laboratory calculations and some sign-in functions only (KG-072). Altered audit trail records are detectable through the hash chain (`backend/src/lib/audit-seal.ts`; `GET /api/audit-trail/chain`), but only when the check is run by hand (KG-041). The customer meets this clause by executing documents 05 to 07. |
| 11.10(b) | Ability to generate accurate and complete copies of records in human-readable and electronic form for inspection | **Partly met** | Screens show records in readable form. Printable reports exist for the audit report, the analytical record, the certificate of analysis and documents; the audit trail and training enrolments export to CSV. There is no general export of every record type with its audit trail and signatures, and not every printout shows signatures (KG-050, KG-051). |
| 11.10(c) | Protection of records to enable accurate and ready retrieval throughout the retention period | **Partly met** | Records are kept in the database and most are never physically deleted (soft delete). Some record types are physically deleted (KG-043, KG-109, KG-110). No retention rules and no archive (KG-051). Backup scripts are supplied but untested (KG-080). |
| 11.10(d) | Limiting system access to authorised individuals | **Partly met** | Individual accounts, password rule, lockout, permission check on the server (`backend/src/modules/auth/auth.service.ts`, `backend/src/middleware/permissions.ts`). Gaps: a deactivated user's open session continues until it expires and there is no server sign-out (KG-013); no forced change of an administrator-set password (KG-014); a few functions need sign-in only (KG-018); session timeout and MFA are In progress (KG-010). |
| 11.10(e) | Secure, computer-generated, time-stamped audit trails that record date and time of operator entries and actions that create, modify or delete records; changes must not obscure previous entries; retained as long as the record; available for review and copying | **Partly met** | Automatic capture with old and new value, user and server time (`backend/src/lib/audit-prisma-extension.ts`, `backend/src/lib/audit.ts`); entries protected against update and delete by database triggers (`backend/prisma/migrations/20260723120000_audit_trail_alcoa_phase0/migration.sql`, function `qk_audit_immutable`); viewing and CSV export (`/admin/audit-trail`). Gaps: some changes are not captured (KG-040); the entry is written after the change, not with it (KG-045); a reason is required only in specific steps (KG-044); calibration changes may be recorded twice (KG-047); no retention control (KG-051). |
| 11.10(f) | Operational system checks to enforce permitted sequencing of steps and events | **Partly met** | State checks in every module refuse steps out of order (for example release before review: `backend/src/modules/sample-testing/`, `backend/src/modules/batch-release/`; workflow stage actions: `backend/src/modules/ticket/`). Known bypasses: document made effective without review (KG-120), calibration approved without review (KG-160), sample released through a second function (KG-148), risk accepted through a status function (KG-171), audit CAPA status set freely (KG-112), closed quality-event records editable (KG-108). |
| 11.10(g) | Authority checks to ensure that only authorised individuals can use the system, sign a record, access the operation or device, alter a record, or perform the operation | **Partly met** | Permission check per API function; per-workflow-type permissions; action restricted to configured roles or users. Gaps: a general signing address without permission check (KG-034); SUPER_ADMIN bypasses checks; the risk override permission is not checked (KG-172); second-person rules missing in several steps (KG-039); site restriction covers quality events only (KG-021). |
| 11.10(h) | Device (terminal) checks to determine the validity of the source of data input or operational instruction | **Customer responsibility** | Not applicable to the software as built: data is entered by signed-in users through a browser, and no instrument is connected (KG-155). The ERP interface authenticates the sending system by a secret key (`backend/src/modules/integration/erp.routes.ts`). If the customer restricts use to certain workstations or networks, that is done in the customer's network. |
| 11.10(i) | Persons who develop, maintain or use the system have the education, training and experience for their tasks | **Customer responsibility** | Users: customer training records (the Training module can hold them). Supplier staff: the repository holds no training records of developers; the customer covers this in the supplier assessment. |
| 11.10(j) | Written policies holding individuals accountable for actions initiated under their electronic signatures | **Customer responsibility** | Customer policy. |
| 11.10(k)(1) | Controls over distribution of, access to and use of system documentation | **Customer responsibility** | Customer document control. The supplier's documents are files in the source repository under version control (git). |
| 11.10(k)(2) | Revision and change control procedures for system documentation, with an audit trail of changes | **Partly met** | Supplier side: git history records every change to code and documents. There was no release process, version tag or change log before this package (KG-074); `docs/operations/release-and-upgrade.md` and `CHANGELOG.md` define one but have not yet been used. Customer side: customer change control. |
| 11.30 | Controls for open systems (encryption, digital signature standards) | **Customer responsibility** | The system is intended to run as a closed system inside the customer's network or a controlled hosting environment. If it is reachable over a public network, the customer must provide TLS (KG-060). The software does not encrypt record content itself. |
| 11.50(a) | Signed records contain the printed name of the signer, date and time, and the meaning of the signature | **Partly met** | Stored for every signature: name, time, meaning, reason (table `ESignature`; `backend/src/lib/lims-kit.ts`, `backend/src/modules/audit/compliance.service.ts`). Gap: steps that should be signed are not signed at all in quality events (KG-030) and several other places (KG-037). |
| 11.50(b) | These items are subject to the same controls as records and included in any human-readable form (display or printout) | **Partly met** | Signature rows are protected against update and delete by database trigger and shown on record pages. Not every printout or export includes them (KG-050). |
| 11.70 | Signatures are linked to their records so that they cannot be excised, copied or otherwise transferred to falsify a record | **Not met** | The link is the record type and id only; the signature holds no hash of the signed content (KG-033). The signature and the change it authorises are saved in separate steps (KG-032). A general address lets a signed-in user create a signature row against any record id (KG-034). The signature row itself cannot be altered or deleted, and signed records are locked in most modules, but that does not amount to the linkage the clause asks for. |

### 4.2 Subpart C: electronic signatures

| Clause | Requirement (paraphrased) | Assessment | Evidence in the code, or the gap |
|---|---|---|---|
| 11.100(a) | Each signature is unique to one individual and not reused or reassigned | **Partly met** | The signer is always the signed-in user; accounts are unique by e-mail, and e-mail and employee id cannot be reused after deactivation (`backend/src/modules/user/user.service.ts`). Calibration signatures are recorded without proving identity at signing (KG-031). |
| 11.100(b) | Identity of the individual is verified before the signature is assigned | **Customer responsibility** | Customer account-creation procedure. |
| 11.100(c) | Certification to the agency that electronic signatures are the legally binding equivalent of handwritten signatures | **Customer responsibility** | Customer letter to FDA and per-user declarations (checked in IQ-15). |
| 11.200(a)(1) | Non-biometric signatures use at least two distinct identification components (for example id and password) | **Partly met** | The user id comes from the signed-in session and the password is entered at each signing. This follows the pattern of 11.200(a)(1)(i) for signings within a continuous session, but the first signing of a session also asks for the password only, not both components. There is no separate signature PIN (KG-015, KG-035). Calibration and quality-event steps ask for no component (KG-030, KG-031). |
| 11.200(a)(2) | Used only by their genuine owners | **Customer responsibility** | Customer policy; supported by individual accounts and lockout. |
| 11.200(a)(3) | Attempted use by anyone other than the owner requires collaboration of two or more individuals | **Partly met** | Passwords are stored as bcrypt hashes and cannot be read by administrators. An administrator can reset a user's password, and the user is not forced to change it afterwards (KG-014), so one administrator alone could sign as that user until the user changes the password. The reset is recorded in the audit trail. |
| 11.200(b) | Biometric signatures | Not applicable | No biometric signature. |
| 11.300(a) | Uniqueness of each combined id code and password | **Met** | Unique e-mail address enforced by the database; no reuse after deactivation. |
| 11.300(b) | Id code and password issuances are periodically checked, recalled or revised (for example password ageing) | **Partly met** | Password expiry exists (`PASSWORD_MAX_AGE_DAYS`) but is off by default; no password history; no forced change after reset (KG-014). Periodic account review is a customer procedure (KG-019). |
| 11.300(c) | Loss management: deauthorise lost, stolen or compromised tokens, cards or passwords and issue replacements under controls | **Partly met** | An administrator can deactivate an account or reset a password at once. An open session of that account is not ended (KG-013). MFA device reset by an administrator is In progress (KG-010). |
| 11.300(d) | Transaction safeguards to prevent unauthorised use of passwords and id codes, and to detect and report attempts at unauthorised use immediately and urgently to security and management | **Not met** | Failed sign-in attempts are recorded and lock the account (`backend/src/modules/auth/auth.service.ts`), but no released function alerts anyone. Failed signature attempts are not recorded and do not lock (KG-036). A counter of refused sign-ins and an alerting hook are In progress and need the customer's monitoring system to raise the alert (KG-062). |
| 11.300(e) | Initial and periodic testing of devices that bear or generate id code or password information | Not applicable today | No tokens or cards. If MFA is used, the authenticator app is the user's device; the customer decides how to treat it. |

## 5. EU GMP Annex 11

### 5.1 General

| Clause | Requirement (paraphrased) | Assessment | Evidence in the code, or the gap |
|---|---|---|---|
| 1 | Risk management applied throughout the life cycle, taking into account patient safety, data integrity and product quality | **Customer responsibility** | Document 03 is a proposed functional risk assessment for the customer to review and own. |
| 2 | Personnel: close cooperation between process owner, system owner, qualified persons and IT; appropriate qualification, access level and defined responsibilities | **Customer responsibility** | Roles are named in document 04. |
| 3.1 | Formal agreements with suppliers and service providers, with clear responsibilities | **Customer responsibility** | Contract and quality agreement between customer and supplier. None is part of this package. |
| 3.2 | Supplier competence and reliability; need for an audit based on risk | **Customer responsibility** | The customer should audit the supplier. Facts relevant to that audit are stated openly in KNOWN-GAPS.md: no released version, very limited automated testing, no executed validation, no penetration test (KG-070 to KG-074). |
| 3.3 | Documentation supplied with commercial off-the-shelf products reviewed to check that user requirements are fulfilled | **Customer responsibility** | Documents 01, 02 and 08 are provided for that review. |
| 3.4 | Quality system and audit information on suppliers or developers available to inspectors on request | **Partly met** | Available: source repository history, this package, the release procedure. Not available: a supplier quality manual, development SOPs, or a certificate of a quality system; none is held in the repository and none is claimed. |

### 5.2 Project phase

| Clause | Requirement (paraphrased) | Assessment | Evidence in the code, or the gap |
|---|---|---|---|
| 4.1 | Validation documentation and reports cover the relevant life-cycle steps; standards, protocols, acceptance criteria and records justified by risk assessment | **Not met** | Documents exist as unexecuted drafts (KG-073). No report exists. |
| 4.2 | Validation documentation includes change control records and reports on deviations observed during validation | **Customer responsibility** | Deviation logs are part of protocols 05 to 07. Nothing has been recorded yet. |
| 4.3 | Up-to-date listing (inventory) of systems and their GMP functionality; for critical systems a system description | **Customer responsibility** | Document 02, chapter 2, is a system description the customer can use. |
| 4.4 | User requirements specification describes required functions, based on documented risk assessment and GMP impact; traceable throughout the life cycle | **Partly met** | Documents 01, 03 and 08 provide requirements, risk assessment and traceability as supplier templates. They become the customer's only when reviewed and approved by the customer. |
| 4.5 | The regulated user ensures that the system has been developed in accordance with an appropriate quality management system; supplier assessed | **Partly met** | Development uses version control and a build pipeline with unit tests and a secret scan (`.github/workflows/ci.yml`). The pipeline runs for the `main` branch only, tolerates type errors in the server build, and does not fail on known vulnerabilities in dependencies (KG-072). There is no documented development procedure, no code review record and no released version (KG-074). |
| 4.6 | For bespoke or customised systems, a process that ensures formal assessment and reporting of quality and performance measures for all life-cycle stages | **Not met** | No such process is documented. Customer-specific workflows and forms are configuration, which the customer validates. |
| 4.7 | Evidence of appropriate test methods and test scenarios; parameter limits, data limits and error handling considered; automated testing tools assessed | **Partly met** | Protocol 06 contains positive, negative and boundary tests. They are unexecuted. Automated tests are few (KG-072). No load test (KG-071). |
| 4.8 | If data are transferred to another data format or system, validation includes checks that data are not altered in value or meaning | **Customer responsibility** | Applies to migration of the customer's legacy data and to the ERP interface. The software has no data migration tool; a migration is a customer project with its own verification. |

### 5.3 Operational phase

| Clause | Requirement (paraphrased) | Assessment | Evidence in the code, or the gap |
|---|---|---|---|
| 5 | Data: built-in checks for the correct and secure entry and processing of data exchanged electronically with other systems | **Partly met** | ERP interface: secret key, input validation, repeat-safe goods receipt (`backend/src/modules/integration/erp.routes.ts`). Records created by the interface are not attributed to a named interface actor (KG-049). No instrument interface exists (KG-155). |
| 6 | Accuracy checks: for critical data entered manually, an additional check on accuracy (second operator or validated electronic means) | **Partly met** | Laboratory: range evaluation against specification, enforced calculation, second-person review with signature (`backend/src/modules/sample-testing/`, `backend/src/lib/lims-calc.ts`). Calibration: system-calculated result, but review can be skipped and is unsigned (KG-160, KG-031). Quality events and audit management: no second check of entered data beyond the configured approval. |
| 7.1 | Data secured by physical and electronic means against damage; stored data checked for accessibility, readability and accuracy; access ensured throughout the retention period | **Partly met** | All data is in one database; append-only protection for audit trail and signatures; SHA-256 on laboratory raw data files (`backend/src/modules/lims-file/`). No scheduled check of readability, no retention control (KG-051). Physical security is the customer's. |
| 7.2 | Regular back-ups of all relevant data; integrity and accuracy of backup data and the ability to restore checked during validation and monitored periodically | **Not met** | Scripts and a procedure are supplied (`scripts/backup.sh`, `scripts/restore.sh`, `docs/operations/backup-and-restore.md`) but have never been run, and no restore has been tested (KG-080). Met only after the customer executes OQ-BKP-01, OQ-BKP-02 and the periodic restore test. |
| 8.1 | Clear printed copies of electronically stored data can be obtained | **Partly met** | Printable pages for the main records (see 11.10(b)). Not for every record type. |
| 8.2 | For records supporting batch release, printouts indicate whether any data has been changed since original entry | **Partly met** | The analytical record of a sample (`/lims/samples/<id>/record`; `client/src/features/lims/AnalyticalRecordPage.tsx`) lists every changed result with its previous value and the reason, and the product quality review states the number of results changed after first entry. No such indication was found on the certificate of analysis or on the batch release page; the reviewer must consult the analytical record. |
| 9 | Audit trail: record of all GMP-relevant changes and deletions with documented reason; available, convertible to a generally intelligible form, and regularly reviewed | **Partly met** | As 11.10(e). Review function exists with signature (`backend/src/modules/audit-review/`), but it is part of the Laboratory module and needs its licence (KG-004), and a reason is not required for every change (KG-044). |
| 10 | Change and configuration management: changes made in a controlled manner in accordance with a defined procedure | **Partly met** | Configuration changes (roles, workflows, master data) are recorded in the audit trail; workflows are versioned. A workflow change is effective at once without approval (KG-101). Software changes: procedure defined in `docs/operations/release-and-upgrade.md`, not yet practised (KG-074). The customer's change control governs both. |
| 11 | Periodic evaluation to confirm the system remains in a valid state and GMP-compliant (functionality, deviation records, incidents, problems, upgrade history, performance, reliability, security, validation status reports) | **Not met** | Never performed, and no function supports it. It is a customer procedure; document 04, section 12, lists what to review. |
| 12.1 | Physical and/or logical controls to restrict access to authorised persons | **Partly met** | As 11.10(d). |
| 12.2 | Extent of security controls depends on the criticality of the system | **Customer responsibility** | Customer decision; see IQ-05 and IQ-06 for the settings available. |
| 12.3 | Creation, change and cancellation of access authorisations recorded | **Partly met** | User, role and grant changes are written to the audit trail. That every change of a role's permissions is captured was not confirmed (KG-020). |
| 12.4 | Data and document management systems record the identity of operators entering, changing, confirming or deleting data, including date and time | **Partly met** | As 11.10(e). |
| 13 | Incident management: all incidents reported and assessed; root cause of critical incidents identified; corrective and preventive action | **Customer responsibility** | Customer procedure; the quality-event module can hold the records. The supplier has no published incident or support procedure. Browser errors are sent to the server log (`/api/client-errors`); an error reporter with alerting is In progress (KG-062). |
| 14(a) | Electronic signatures have the same impact as handwritten signatures within the company | **Customer responsibility** | Customer policy. |
| 14(b) | Electronic signatures are permanently linked to their respective record | **Partly met** | As 11.70: the signature row is permanent and refers to its record, but by id only (KG-033, KG-032). |
| 14(c) | Electronic signatures include the time and date they were applied | **Met** | Server time stamp on every signature row. |
| 15 | Batch release: only qualified persons can certify release; clearly identified and recorded using an electronic signature | **Partly met** | Batch release needs the permission for release and a password signature, by a person other than the one who gave the usage decision (`backend/src/modules/batch-release/`). The system has no concept of "Qualified Person"; the customer must grant the release permission only to QPs. Batch release is not blocked by the risk gate (KG-172). |
| 16 | Business continuity: arrangements for continued support of critical processes in the event of breakdown; time to bring alternatives into use based on risk; documented and tested | **Customer responsibility** | Customer plan. The software has no high-availability feature of its own. When a licence expires, modules become read-only rather than unavailable (In progress, KG-001), and no emergency licence procedure is written (KG-007). |
| 17 | Archiving: data may be archived; checked for accessibility, readability and integrity; ability to retrieve ensured after relevant changes to the system | **Not met** | No archiving function (KG-051). |

## 6. What this means for a customer

1. The software has the technical base that Part 11 and Annex 11 expect: individual accounts, server-side permission checks, an automatic audit trail that the application cannot alter, password-based signatures with name, time and meaning, and versioned documents and specifications.
2. It has gaps that an inspector would raise, in particular: unsigned approvals in the quality-event and calibration modules, functions that bypass a signed step, the way signatures are linked to records, missing second-person rules, and session control.
3. None of it has been proven by executed tests.

A customer who intends to use the system for GxP records should, before go-live: obtain a released version in which the items marked In progress are complete; decide for each known gap whether a procedure can cover it; execute IQ, OQ and PQ; and record the residual risk they accept.
