# Functional Risk Assessment

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 03 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose and method

This assessment ranks each function of the system by the risk its failure poses to patient safety, product quality and data integrity, and sets the depth of testing from that rank. The method follows the two-step approach of GAMP 5 (second edition), Appendix M3.

The ratings are the supplier's proposal. They reflect what was found in the code, including the known gaps. The customer must review them against their own processes and products; a function that is low risk for one site may be high for another.

**Step 1: risk class** from severity and probability.

| Severity \ Probability | Low | Medium | High |
|---|---|---|---|
| High | Class 2 | Class 1 | Class 1 |
| Medium | Class 3 | Class 2 | Class 1 |
| Low | Class 3 | Class 3 | Class 2 |

**Step 2: risk priority** from risk class and detectability.

| Risk class \ Detectability | High | Medium | Low |
|---|---|---|---|
| Class 1 | Medium | High | High |
| Class 2 | Low | Medium | High |
| Class 3 | Low | Low | Medium |

**Definitions**

| Term | High | Medium | Low |
|---|---|---|---|
| Severity | Failure can lead to a wrong quality decision (release, approval, disposition) or to loss or falsification of a GxP record | Failure delays or weakens a quality process without a wrong decision | No effect on GxP records or decisions |
| Probability | New or untested code, a known gap in the function, or complex logic | Established code with no automated test | Simple function, or one protected by automated tests or by the database |
| Detectability | A failure would be seen at once by the user or stops the work | A failure would be found by a later review step | A failure is unlikely to be noticed in routine use |

**GxP impact**: Direct = the function creates, changes or decides on a GxP record. Indirect = it supports a GxP process. None = no GxP relevance.

**Testing rigour** by priority:

| Priority | Testing |
|---|---|
| High | Positive, negative and boundary tests of every requirement |
| Medium | Positive tests and the main negative tests |
| Low | Positive test of the main function, or supplier evidence |

Probability is rated higher than usual for most functions because the system has very few automated tests (KG-072) and has never been through formal testing (KG-073).

## 2. Assessment

| ID | Function | GxP impact | What can go wrong | Severity | Probability | Class | Detectability | Priority | Basis for the rating and existing controls |
|---|---|---|---|---|---|---|---|---|---|
| RA-01 | Sign-in and account control | Direct | A person uses another person's account, or a former employee keeps access; actions are attributed to the wrong person. | High | Medium | 1 | Medium | **High** | Lockout and password rule exist. No forced password change, no server sign-out, deactivated user keeps an open session (KG-013, KG-014). |
| RA-02 | Permission checks and site restriction | Direct | A user reads or changes records they are not authorised for. | High | Medium | 1 | Low | **High** | Checked on the server for almost all functions; a few need sign-in only (KG-018). No automated test of permissions (KG-072). |
| RA-03 | Session timeout, MFA, single sign-on | Indirect | An unattended session is used by someone else; weak sign-in is exploited. | Medium | High | 1 | Medium | **High** | In progress or not implemented (KG-010, KG-011, KG-013). |
| RA-04 | Audit trail capture | Direct | A change to a GxP record is not recorded, or is recorded without who, when or why. | High | Medium | 1 | Low | **High** | Automatic capture at the data layer plus hand-written entries; known gaps (KG-040, KG-044, KG-045). |
| RA-05 | Audit trail protection and integrity check | Direct | Entries are altered or removed without trace. | High | Low | 2 | Medium | **Medium** | Database triggers refuse update and delete; hash chain detects tampering; the check is manual (KG-041). |
| RA-06 | Security events, audit trail viewing, export and periodic review | Direct | Misuse is not noticed because events are missing or the review cannot be performed or evidenced. | Medium | Medium | 2 | Medium | **Medium** | Events recorded; review function exists but is tied to the Laboratory licence (KG-004); role permission changes unconfirmed (KG-020). |
| RA-07 | Electronic signature execution | Direct | A step is signed without the signer proving identity, or the signature is not stored with the change. | High | High | 1 | Medium | **High** | Credential check exists in most modules but not Calibration or quality events; not atomic (KG-030, KG-031, KG-032, KG-036). |
| RA-08 | Electronic signature protection, linking and display | Direct | A signature is attached to the wrong record, altered, or not shown on a copy. | High | Medium | 1 | Low | **High** | Signature rows are protected by database trigger; linking by id only; open signing endpoint (KG-033, KG-034, KG-050). |
| RA-09 | Second-person rules | Direct | The same person performs and approves a step. | High | High | 1 | Low | **High** | Enforced in the steps listed in KG-039 and missing in the others. |
| RA-10 | Licensing and module toggles | Indirect | Users lose access to GxP records; a switched-off module can still be changed; a change of availability is not attributable. | High | Medium | 1 | High | **Medium** | New, untested code (KG-001). Design keeps expired modules readable. A wrong state is visible to users quickly. |
| RA-11 | Platform security configuration | Indirect | Data is exposed or altered through a configuration weakness or an attack. | High | Medium | 1 | Low | **High** | Customer supplies TLS; permissive defaults (KG-060, KG-061); no penetration test (KG-070). |
| RA-12 | Backup and restore | Direct | Records are lost or cannot be restored within the required time. | High | Medium | 1 | Low | **High** | Scripts supplied but never run (KG-080). Failure shows only when a restore is needed, hence periodic restore test. |
| RA-13 | Workflow configuration and versioning | Direct | A quality process runs on an unapproved or wrong workflow. | High | Medium | 1 | Medium | **High** | Versioning protects records in progress; a change is effective at once without approval (KG-101). Configuration is the customer's validated content (KG-100). |
| RA-14 | Quality-event record life cycle | Direct | A record moves stage without the required data or by the wrong person; a closed record is changed. | High | Medium | 1 | Medium | **High** | Engine checks action access and required forms; closed records editable (KG-108). |
| RA-15 | Quality-event approvals | Direct | A record is approved by the wrong person, without signature, or the approval cannot complete. | High | High | 1 | Medium | **High** | No signature (KG-030); approval mode defects (KG-102); reason optional (KG-103). |
| RA-16 | Due times, escalation, notification | Indirect | An overdue quality event is not noticed. | Medium | High | 1 | Medium | **High** | Needs worker and Redis (KG-105); hold defect (KG-104); no e-mail (KG-107). |
| RA-17 | Forms | Direct | Submitted form data is lost or changed. | High | Low | 2 | Medium | **Medium** | Submissions are stored and audited; deleting a template deletes its submissions (KG-109). |
| RA-18 | Audit planning, approval, programme, schedule and report | Indirect | An audit is performed without approval or is missed. | Medium | Medium | 2 | Medium | **Medium** | Named approver enforced; some actions not in audit trail (KG-040). |
| RA-19 | Findings, non-conformances and CAPA in the Audit module | Direct | A non-conformance is closed without effective corrective action. | High | High | 1 | Medium | **High** | Status changes are unrestricted and unsigned (KG-111, KG-112). |
| RA-20 | Document life cycle and approval | Direct | An unapproved or wrong document version becomes effective. | High | High | 1 | Medium | **High** | Signed approval exists; direct issue without signature; content editable in review; no author / approver separation (KG-120, KG-122, KG-039). |
| RA-21 | Periodic review, read-and-understood, viewing and printing of documents | Indirect | Staff work from an outdated or uncontrolled copy; a review is missed. | Medium | Medium | 2 | Medium | **Medium** | Review flag and acknowledgement exist; no reminders, no controlled print (KG-123, KG-125). |
| RA-22 | Training content, assignment and matrix | Indirect | A person performs a GxP task without the required training. | Medium | Medium | 2 | Medium | **Medium** | Matrix and auto-assignment exist; no overdue job or notification; classroom not implemented (KG-134, KG-136). |
| RA-23 | Exams, grading, certificates and training reports | Indirect | Training is recorded as passed when it was not. | Medium | Medium | 2 | Medium | **Medium** | Automatic grading on the server; time limit not enforced; grading without second-person rule (KG-133). |
| RA-24 | Laboratory master data, methods, test definitions and specifications | Direct | Testing is done against a wrong or unapproved limit or method. | High | High | 1 | Low | **High** | Specification versions are locked after approval; approval unsigned; methods and test definitions have weak approval (KG-140, KG-141, KG-142). |
| RA-25 | Sample registration, receipt and chain of custody | Direct | A sample is mixed up or its history is incomplete. | High | Low | 2 | Medium | **Medium** | Unique numbering from an atomic counter; append-only custody; receipt checklist. |
| RA-26 | Test assignment, start checks, result entry, evaluation and calculation | Direct | A wrong result or a wrong pass/fail decision is recorded. | High | Medium | 1 | Low | **High** | Calculations and statistics have unit tests (32 cases); start checks are conditional; no-specification case passes; text results not evaluated (KG-143, KG-144, KG-145). |
| RA-27 | Result review and sample disposition | Direct | A sample is released with unreviewed or failing results. | High | High | 1 | Medium | **High** | Signed review and disposition with release checks exist; an unsigned function can also release (KG-148). |
| RA-28 | OOS / OOT investigation | Direct | An out-of-specification result is not investigated or is closed without adequate investigation. | High | Medium | 1 | Medium | **High** | Automatic opening, signed closure; silent failure of auto-open and weak checklist control (KG-149). |
| RA-29 | Quality-control charts and stability studies | Direct | A stability pull is missed or a trend is wrong; a control failure is ignored. | Medium | Medium | 2 | Medium | **Medium** | Protocol approval signed by a second person; statistics unit-tested; control rules informative (KG-150); due-pull flag needs the worker (KG-105). |
| RA-30 | Certificate of analysis | Direct | A certificate is issued with wrong or non-compliant results, or a revoked certificate is relied on. | High | Medium | 1 | Medium | **High** | Signed issue by a second person; public verification; issue does not check OOS results or disposition (KG-151). |
| RA-31 | Batch registration, usage decision, release and retained samples | Direct | A batch is released when it is not ready. | High | Medium | 1 | Medium | **High** | Readiness re-checked at release; two signed decisions by different persons; witnessed destruction. |
| RA-32 | Laboratory resources and analyst authorisation | Direct | An expired reagent or standard or an unauthorised analyst is used. | High | High | 1 | Low | **High** | Life cycle and second-person release exist; items are not linked to tests (KG-152); authorisation enforced conditionally (KG-144). |
| RA-33 | Monitoring, equipment logbook, raw data files, laboratory reports and equipment calibration status | Direct | An excursion is not acted on; raw data is lost or altered. | High | Medium | 1 | Medium | **High** | Signed result entry, excursions, append-only logbook, checksum on files; fixed limits; downloads not logged (KG-153, KG-154). |
| RA-34 | Instrument result import and outgoing integration | Direct once released; none today | Today: a transcription error when results are typed in. Once file import is released: a result is attached to the wrong sample or test, or a value is misread (decimal separator, unit). | High | Medium | 1 | Medium | **High** | In progress and incomplete (KG-155). Until released and qualified, manual transcription is the residual risk and needs a procedural second check. |
| RA-35 | Calibration register, plans, events, checks and scheduling | Direct | A calibration result or due date is wrong; a calibration is missed. | High | Medium | 1 | Medium | **High** | Pass/fail and due date calculated by the system; no unit tests for these calculations; review can be skipped (KG-160); refresh needs the worker (KG-105). |
| RA-36 | Out-of-tolerance handling and instrument status | Direct | Product measured with a failed instrument is not assessed; an overdue instrument is used. | High | High | 1 | Low | **High** | Assessment must be raised by hand; status does not block other modules (KG-161, KG-162). |
| RA-37 | Calibration signatures, certificate and label | Direct | A calibration record is signed without identity check; no certificate can be produced. | High | High | 1 | Medium | **High** | Signatures without credential (KG-031); certificate not displayed (KG-163). |
| RA-38 | Risk frameworks, registers, scoring and analytics | Indirect | A risk is scored or ranked wrongly. | Medium | Medium | 2 | Medium | **Medium** | Scoring from framework definition on the server; no unit tests; risks can be physically deleted (KG-043). |
| RA-39 | Risk assessment approval, controls, acceptance and review | Indirect | An unacceptable risk is accepted without authority. | Medium | High | 1 | Medium | **High** | Signed acceptance with second-person approval exists; a status function bypasses it (KG-171). |
| RA-40 | Risk release gate and triggers | Direct | A blocked release proceeds without authorised override. | High | Medium | 1 | Medium | **High** | Gate on certificate issue and workflow transitions; override permission not checked; batch release not gated (KG-172). |
| RA-41 | ERP interface | Indirect | A batch is created wrongly or twice, or by an unauthorised system. | Medium | Low | 3 | Medium | **Low** | Secret key compared in constant time, repeat-safe, rate limited, can only create quarantined batches; actor not named (KG-049). |

Priority High: 29 functions. Medium: 11. Low: 1.

## 3. Requirements and tests per function

| ID | Priority | Requirements | Test cases |
|---|---|---|---|
| RA-01 | High | URS-ACC-001, URS-ACC-002, URS-ACC-003, URS-ACC-004, URS-ACC-005, URS-ACC-006, URS-ACC-010, URS-ACC-016, URS-ACC-018 | IQ-06, IQ-11, OQ-ACC-01, OQ-ACC-02, OQ-ACC-03, OQ-ACC-04, OQ-ACC-05, OQ-ACC-06, OQ-ACC-13, OQ-ACC-16 |
| RA-02 | High | URS-ACC-007, URS-ACC-008, URS-ACC-009, URS-ACC-011, URS-ACC-012, URS-ACC-017 | OQ-ACC-07, OQ-ACC-08, OQ-ACC-09, OQ-ACC-10, OQ-ACC-11, OQ-ACC-12, OQ-CAL-10, OQ-DMS-09, OQ-LIC-11, OQ-LIMS-01, PQ-10 |
| RA-03 | High | URS-ACC-013, URS-ACC-014, URS-ACC-015 | IQ-06, OQ-ACC-14, OQ-ACC-15, OQ-ACC-17 |
| RA-04 | High | URS-ATR-001, URS-ATR-002, URS-ATR-009, URS-ATR-010, URS-ATR-011, URS-ATR-013 | IQ-14, OQ-ATR-01, OQ-ATR-05, OQ-ATR-06, OQ-ATR-10 |
| RA-05 | Medium | URS-ATR-003, URS-ATR-004 | IQ-04, OQ-ATR-02, OQ-ATR-03 |
| RA-06 | Medium | URS-ATR-005, URS-ATR-006, URS-ATR-007, URS-ATR-008, URS-ATR-012 | OQ-ACC-01, OQ-ACC-02, OQ-ACC-15, OQ-ACC-17, OQ-ATR-04, OQ-ATR-07, OQ-ATR-08, OQ-ATR-09, PQ-10 |
| RA-07 | High | URS-ESG-001, URS-ESG-002, URS-ESG-005, URS-ESG-006, URS-ESG-009 | OQ-ATR-08, OQ-AUD-04, OQ-CAL-03, OQ-DMS-01, OQ-ESG-01, OQ-ESG-02, OQ-ESG-03, OQ-ESG-04, OQ-ESG-08, OQ-LIC-04, OQ-LIC-06, OQ-LIMS-10, OQ-LIMS-11, OQ-LIMS-13, OQ-LIMS-14, OQ-LIMS-16, OQ-LIMS-20, OQ-LIMS-23, OQ-LMS-01, OQ-LMS-03, OQ-QMS-05, OQ-RISK-02, OQ-RISK-04 |
| RA-08 | High | URS-ESG-003, URS-ESG-004, URS-ESG-008, URS-ESG-010 | IQ-04, OQ-ATR-02, OQ-ESG-03, OQ-ESG-05, OQ-ESG-07 |
| RA-09 | High | URS-ESG-007 | OQ-CAL-03, OQ-DMS-02, OQ-ESG-06, OQ-LIMS-10, OQ-LIMS-14, OQ-LIMS-16, OQ-LIMS-17, OQ-LIMS-18, OQ-LIMS-19, OQ-LIMS-21, OQ-LMS-06, OQ-QMS-04, OQ-QMS-12, OQ-RISK-02, OQ-RISK-04 |
| RA-10 | Medium | URS-LIC-001, URS-LIC-002, URS-LIC-003, URS-LIC-004, URS-LIC-005, URS-LIC-006, URS-LIC-007, URS-LIC-008, URS-LIC-009, URS-LIC-010, URS-LIC-011, URS-LIC-012, URS-LIC-013, URS-LIC-014 | IQ-07, OQ-INT-04, OQ-LIC-01, OQ-LIC-02, OQ-LIC-03, OQ-LIC-04, OQ-LIC-05, OQ-LIC-06, OQ-LIC-07, OQ-LIC-08, OQ-LIC-09, OQ-LIC-10, OQ-LIC-11, OQ-LIC-12, OQ-LIC-13, OQ-LIC-14, PQ-13 |
| RA-11 | High | URS-SEC-001, URS-SEC-002, URS-SEC-003, URS-SEC-004, URS-SEC-005, URS-SEC-006, URS-SEC-007, URS-SEC-008, URS-SEC-009, URS-SEC-010 | IQ-01, IQ-02, IQ-05, IQ-06, IQ-08, IQ-10, IQ-12, IQ-14, OQ-SEC-01, OQ-SEC-02, OQ-SEC-03, OQ-SEC-04, OQ-SEC-05, OQ-SEC-06, PQ-12 |
| RA-12 | High | URS-BKP-001, URS-BKP-002, URS-BKP-003, URS-BKP-004, URS-BKP-005, URS-BKP-006, URS-BKP-007 | IQ-03, IQ-13, IQ-15, OQ-BKP-01, OQ-BKP-02, OQ-BKP-03, PQ-11 |
| RA-13 | High | URS-QMS-001, URS-QMS-002, URS-QMS-003 | OQ-QMS-08 |
| RA-14 | High | URS-QMS-004, URS-QMS-005, URS-QMS-006, URS-QMS-010, URS-QMS-015, URS-QMS-016, URS-QMS-017, URS-QMS-018, URS-QMS-020 | OQ-QMS-01, OQ-QMS-02, OQ-QMS-03, OQ-QMS-06, OQ-QMS-07, OQ-QMS-09, OQ-QMS-10, OQ-QMS-14, PQ-01, PQ-02 |
| RA-15 | High | URS-QMS-007, URS-QMS-008, URS-QMS-009 | OQ-QMS-04, OQ-QMS-05, OQ-QMS-06, OQ-QMS-13, PQ-01, PQ-02 |
| RA-16 | High | URS-QMS-011, URS-QMS-012, URS-QMS-013, URS-QMS-014 | IQ-09, OQ-QMS-11, OQ-QMS-12, OQ-QMS-15 |
| RA-17 | Medium | URS-QMS-019 | OQ-QMS-02, OQ-QMS-16 |
| RA-18 | Medium | URS-AUD-001, URS-AUD-002, URS-AUD-003, URS-AUD-007, URS-AUD-008, URS-AUD-009, URS-AUD-010 | IQ-09, OQ-AUD-01, OQ-AUD-02, OQ-AUD-05, OQ-AUD-06, OQ-AUD-07, PQ-08 |
| RA-19 | High | URS-AUD-004, URS-AUD-005, URS-AUD-006 | OQ-AUD-02, OQ-AUD-03, OQ-AUD-04, PQ-08 |
| RA-20 | High | URS-DMS-001, URS-DMS-002, URS-DMS-003, URS-DMS-004, URS-DMS-005, URS-DMS-006, URS-DMS-011, URS-DMS-012 | OQ-DMS-01, OQ-DMS-02, OQ-DMS-03, OQ-DMS-04, OQ-DMS-05, OQ-DMS-08, OQ-DMS-09, PQ-03 |
| RA-21 | Medium | URS-DMS-007, URS-DMS-008, URS-DMS-009, URS-DMS-010 | IQ-09, OQ-ATR-09, OQ-DMS-06, OQ-DMS-07, OQ-DMS-10, PQ-03 |
| RA-22 | Medium | URS-LMS-001, URS-LMS-002, URS-LMS-003, URS-LMS-004, URS-LMS-008, URS-LMS-009, URS-LMS-011, URS-LMS-012 | OQ-DMS-07, OQ-LMS-01, OQ-LMS-02, OQ-LMS-07, OQ-LMS-08, OQ-LMS-09, PQ-03, PQ-04 |
| RA-23 | Medium | URS-LMS-005, URS-LMS-006, URS-LMS-007, URS-LMS-010, URS-LMS-013 | OQ-LMS-03, OQ-LMS-04, OQ-LMS-05, OQ-LMS-06, OQ-LMS-07, OQ-SEC-04, PQ-04 |
| RA-24 | High | URS-LIMS-001, URS-LIMS-002, URS-LIMS-003, URS-LIMS-004 | OQ-LIMS-01, OQ-LIMS-02, OQ-LIMS-06, OQ-LIMS-27 |
| RA-25 | Medium | URS-LIMS-005, URS-LIMS-006, URS-LIMS-007 | OQ-LIMS-03, OQ-LIMS-04, OQ-LIMS-05, PQ-05 |
| RA-26 | High | URS-LIMS-008, URS-LIMS-009, URS-LIMS-010, URS-LIMS-011, URS-LIMS-012, URS-LIMS-013 | OQ-ATR-06, OQ-LIMS-06, OQ-LIMS-07, OQ-LIMS-08, OQ-LIMS-09, OQ-LIMS-18, PQ-05 |
| RA-27 | High | URS-LIMS-014, URS-LIMS-015 | OQ-ESG-06, OQ-LIMS-10, OQ-LIMS-11, OQ-LIMS-12, PQ-05, PQ-06 |
| RA-28 | High | URS-LIMS-016, URS-LIMS-017 | OQ-LIMS-13, PQ-06 |
| RA-29 | Medium | URS-LIMS-018, URS-LIMS-019 | OQ-LIMS-21, OQ-LIMS-22 |
| RA-30 | High | URS-LIMS-020 | OQ-LIMS-14, OQ-SEC-04, PQ-05 |
| RA-31 | High | URS-LIMS-021, URS-LIMS-022, URS-LIMS-023 | OQ-LIMS-15, OQ-LIMS-16, OQ-LIMS-17, PQ-05 |
| RA-32 | High | URS-LIMS-024, URS-LIMS-025 | OQ-LIMS-07, OQ-LIMS-19, OQ-LIMS-20 |
| RA-33 | High | URS-LIMS-026, URS-LIMS-027, URS-LIMS-028, URS-LIMS-029, URS-LIMS-031 | OQ-LIMS-07, OQ-LIMS-23, OQ-LIMS-24, OQ-LIMS-25, OQ-LIMS-26 |
| RA-34 | High | URS-LIMS-030, URS-INT-005 | OQ-LIMS-28 |
| RA-35 | High | URS-CAL-001, URS-CAL-002, URS-CAL-003, URS-CAL-004, URS-CAL-005, URS-CAL-009, URS-CAL-010, URS-CAL-013, URS-CAL-014, URS-CAL-015 | IQ-09, OQ-CAL-01, OQ-CAL-02, OQ-CAL-03, OQ-CAL-04, OQ-CAL-07, OQ-CAL-09, OQ-CAL-10, PQ-07 |
| RA-36 | High | URS-CAL-006, URS-CAL-007, URS-CAL-008, URS-CAL-016 | OQ-CAL-05, OQ-CAL-06, PQ-07 |
| RA-37 | High | URS-CAL-011, URS-CAL-012 | OQ-CAL-03, OQ-CAL-08, OQ-SEC-04 |
| RA-38 | Medium | URS-RISK-001, URS-RISK-002, URS-RISK-003, URS-RISK-010, URS-RISK-011 | OQ-RISK-01, OQ-RISK-06, OQ-RISK-08, PQ-09 |
| RA-39 | High | URS-RISK-004, URS-RISK-005, URS-RISK-006, URS-RISK-007 | OQ-RISK-02, OQ-RISK-03, OQ-RISK-04, OQ-RISK-06, PQ-09 |
| RA-40 | High | URS-RISK-008, URS-RISK-009 | OQ-QMS-14, OQ-RISK-05, OQ-RISK-07 |
| RA-41 | Low | URS-INT-001, URS-INT-002, URS-INT-003, URS-INT-004 | OQ-INT-01, OQ-INT-02, OQ-INT-03, OQ-INT-04 |

## 4. Residual risk

A function whose tests fail, or whose requirement is "Not implemented" or "Partly implemented", carries residual risk that testing cannot remove. For each such item the customer must record one of: a procedural control (SOP), a decision not to use the function, or a dated commitment from the supplier. KNOWN-GAPS.md is the starting list. The validation report must state the residual risk that is accepted and who accepted it.

| Known gap | Decision (procedural control / not used / wait for fix) | Reference | Accepted by / date |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
