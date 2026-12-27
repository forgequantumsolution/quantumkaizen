# Performance Qualification Protocol

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 07 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose

To show that the system, as configured by the customer, supports the customer's own processes when used by trained users following approved procedures.

## 2. How to use this protocol

The supplier cannot write the customer's PQ. The scenarios below are a frame. For each one the customer must add: the SOP it follows, the real workflow, form, specification or course used, the roles of the people who execute it, and the acceptance criteria of that SOP. Scenarios for modules that are not used are removed.

Execute in the production environment before go-live with records marked as PQ records (or in a validation environment that is an exact copy of the production configuration), using real user accounts with production roles, not the OQ test accounts.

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

## 5. Prerequisites

1. Operational qualification completed; all deviations closed or accepted.
2. Production configuration (roles, access matrix, workflows, forms, master data) entered and approved under change control.
3. Users trained on the SOPs; training records available.
4. Supporting procedures approved (IQ-15).

## 6. Scenarios

### PQ-01 Deviation to CAPA to closure

**Requirements:** URS-QMS-004, URS-QMS-005, URS-QMS-006, URS-QMS-007, URS-QMS-015, URS-QMS-018

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data. Deviation and CAPA workflows configured and approved by the customer.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | A production user raises a deviation with the customer's form and attaches evidence. | Record number issued; first stage; owner notified in the application. |  |  |  |
| 2 | QA assesses, completes the required form and approves. | Record moves according to the customer's workflow; approval recorded. |  |  |  |
| 3 | A CAPA is raised from the deviation and worked through all stages to closure, including the effectiveness check. | CAPA linked to the deviation; each stage performed by the role named in the SOP. |  |  |  |
| 4 | QA reviews the time line and audit trail of both records. | Complete and in agreement with what was done. No action by an unexpected user. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-02 Change control

**Requirements:** URS-QMS-004, URS-QMS-006, URS-QMS-007, URS-QMS-020

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data. Change Control workflow configured by the customer.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Raise a change request, complete impact assessment, obtain the approvals named in the SOP, implement and close. | Each step possible only for the role named in the SOP; record closed. |  |  |  |
| 2 | Where the customer uses the risk gate: link an unacceptable risk and attempt approval. | Blocked until the risk is treated or accepted. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-03 Document life cycle with training

**Requirements:** URS-DMS-001, URS-DMS-002, URS-DMS-003, URS-DMS-004, URS-DMS-008, URS-LMS-011

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | An author writes an SOP and submits it. The approver named in the SOP approves it with signature. | Document effective, version locked. |  |  |  |
| 2 | Readers are assigned and acknowledge. | Acknowledgements recorded; linked training shown complete. |  |  |  |
| 3 | The author revises the SOP; the new version is approved. | New version effective; previous version in the history; readers re-assigned according to the SOP. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-04 Training course to certificate

**Requirements:** URS-LMS-004, URS-LMS-005, URS-LMS-007, URS-LMS-010

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | A trainer publishes a course with an exam. The training matrix assigns it to a role. | All users of the role see the course under My Training. |  |  |  |
| 2 | A user completes the course and passes the exam. | Certificate issued; verification link works. |  |  |  |
| 3 | The training coordinator opens the compliance report. | Shows the user as compliant and others as pending or overdue. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-05 Sample from registration to batch release

**Requirements:** URS-LIMS-005, URS-LIMS-006, URS-LIMS-008, URS-LIMS-009, URS-LIMS-010, URS-LIMS-014, URS-LIMS-015, URS-LIMS-020, URS-LIMS-022

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data. Customer product, specification, methods, formulas and analyst authorisations in place.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Register a batch and a sample; receive the sample. | Numbers issued; receipt recorded. |  |  |  |
| 2 | An authorised analyst runs all tests on calibrated instruments and enters results with raw data. | Results evaluated against the specification. |  |  |  |
| 3 | A second analyst reviews; QC releases the sample; a certificate is generated and issued by a second person. | Signatures recorded; certificate verifiable. |  |  |  |
| 4 | Head of QC gives the usage decision; QA releases the batch. | Batch released; two different signers. |  |  |  |
| 5 | Compare every result and calculation on the certificate with an independent manual calculation. | Equal. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-06 Out-of-specification result

**Requirements:** URS-LIMS-016, URS-LIMS-017, URS-LIMS-015

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Enter a result outside specification for a test sample. | Investigation opened automatically. |  |  |  |
| 2 | Attempt to release the sample. | Refused. |  |  |  |
| 3 | Complete the investigation according to the OOS SOP and close it with signature; raise a CAPA. | Closed with classification; CAPA linked. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-07 Calibration cycle

**Requirements:** URS-CAL-003, URS-CAL-004, URS-CAL-005, URS-CAL-006, URS-CAL-007

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Calibrate an instrument that is due, with readings in tolerance; review and approve. | Result pass; next due date according to the plan. |  |  |  |
| 2 | Calibrate an instrument with one as-found reading out of tolerance; raise and complete the impact assessment; approve. | Assessment closed before approval; instrument status according to the result. |  |  |  |
| 3 | Compare calculated errors and pass/fail with manual calculation. | Equal. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-08 Internal audit cycle

**Requirements:** URS-AUD-001, URS-AUD-003, URS-AUD-004, URS-AUD-005, URS-AUD-008

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Plan an audit, obtain approval, execute the programme, record findings, promote one to a non-conformance, raise a CAPA, complete, print the report. | Each step as in the audit SOP; report complete. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-09 Risk assessment

**Requirements:** URS-RISK-003, URS-RISK-004, URS-RISK-006

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Create an assessment with the customer's framework, score lines, approve with signature; accept a residual risk. | Scores equal manual calculation; signatures recorded. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-10 Periodic audit-trail review and access review

**Requirements:** URS-ATR-008, URS-ATR-006, URS-ACC-012

**Prerequisites:** Performed by trained end users in their normal roles, following the customer's approved SOPs, in the production environment (or a validated copy) with the customer's own configuration and master data.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | QA performs the monthly audit-trail review for each module in use according to the SOP and signs it. | Review recorded for each module. |  |  |  |
| 2 | The system owner exports the access matrix and performs the access review according to the SOP. | Review record filed outside the system. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-11 Backup and restore test

**Requirements:** URS-BKP-004, URS-BKP-005, URS-BKP-006

**Prerequisites:** IT, following docs/operations/backup-and-restore.md, section 6.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Restore the latest production backup into the restore-test environment and complete the evidence form. | All checks on the form pass; recovery time and recovery point within the stated objectives. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-12 Normal load

**Requirements:** URS-SEC-009

**Prerequisites:** The expected number of concurrent users working for an agreed period.

**Note:** No load test exists from the supplier (KG-071).

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Users work through their normal tasks at the same time. Record response times of the list pages and of saving a record. | Within the customer's acceptance limit (to be set in the validation plan). No error 500, no lost entry. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

### PQ-13 Module configuration under change control

**Requirements:** URS-LIC-005, URS-LIC-010

**Prerequisites:** System owner and QA.

**Note:** Feature is In progress (see KG-001). Confirm this script against the released version before execution.

| Step | Action | Expected result | Actual result | Pass / Fail | Tester / date |
|---|---|---|---|---|---|
| 1 | Raise a change control for a licence renewal or a module switch, perform it with signature, and verify afterwards that IQ-07 still matches the approved configuration. | Change recorded in the audit trail and in the change control; configuration equals the approved one. |  |  |  |

Test result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________

## 7. Summary of results

| Test | Title | Steps | Result (Pass / Fail) | Deviation no. | Tester / date |
|---|---|---|---|---|---|
| PQ-01 | Deviation to CAPA to closure | 4 |  |  |  |
| PQ-02 | Change control | 2 |  |  |  |
| PQ-03 | Document life cycle with training | 3 |  |  |  |
| PQ-04 | Training course to certificate | 3 |  |  |  |
| PQ-05 | Sample from registration to batch release | 5 |  |  |  |
| PQ-06 | Out-of-specification result | 3 |  |  |  |
| PQ-07 | Calibration cycle | 3 |  |  |  |
| PQ-08 | Internal audit cycle | 1 |  |  |  |
| PQ-09 | Risk assessment | 1 |  |  |  |
| PQ-10 | Periodic audit-trail review and access review | 2 |  |  |  |
| PQ-11 | Backup and restore test | 1 |  |  |  |
| PQ-12 | Normal load | 1 |  |  |  |
| PQ-13 | Module configuration under change control | 1 |  |  |  |

## 8. Deviation log

| Deviation no. | Test and step | Description | Impact assessment | Resolution | Closed by / date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

## 9. Conclusion

The performance qualification is complete when every test has a result, every deviation is closed or accepted with a documented reason, and the statement below is signed.

Number of tests executed: ______ Passed: ______ Failed: ______ Open deviations: ______

Conclusion (acceptable / not acceptable, with reason): ________________________________________________

| Role | Name | Signature | Date |
|---|---|---|---|
| Test lead | | | |
| System owner | | | |
| Quality assurance | | | |
