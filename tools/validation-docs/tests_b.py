# Module OQ tests.
from tests_a import t, GAP, DRAFT

# ═════════════ QMS ═════════════
QPRE = 'A test workflow type "OQ Deviation" with an ACTIVE workflow of at least three stages: Stage 1 (action "Submit" open to OQ_FULL), Stage 2 (action "Approve" with an approval policy of mode SINGLE, approver role OQ_FULL; action "Reject" with behaviour REJECT), Stage 3 (final). A required form bound to Stage 1. TA-USER-A and TA-USER-B hold all five `wf_type` permissions of the type.'
t('OQ-QMS-01', 'Raise a record', ['QMS-004', 'QMS-015'], QPRE, [
    ('As TA-USER-A open the module page of the type (`/modules/<typeId>`) and raise a record.', 'Record created with a number of the form `<PREFIX>-FQS-NNN`; it is in Stage 1.'),
    ('Raise a second record.', 'Number is the next in sequence; no duplicate.'),
    ('Open the record (`/tickets/<id>`) time line.', 'Shows "raised" with TA-USER-A and time.'),
    ('Set the workflow INACTIVE (as TA-ADMIN) and try to raise a record.', 'Refused: workflow is not active.'),
])
t('OQ-QMS-02', 'Required form blocks the transition (negative)', ['QMS-006', 'QMS-019'], QPRE + ' A record in Stage 1 with the required form not submitted.', [
    ('As TA-USER-A perform "Submit".', 'Refused: the required form has not been submitted. Record stays in Stage 1.'),
    ('Fill and submit the form, then perform "Submit".', 'Record moves to Stage 2. The submitted form is shown on the record.'),
])
t('OQ-QMS-03', 'Action restricted to allowed role (negative)', ['QMS-005'], QPRE + ' TA-USER-C holds the `wf_type` permissions of the type but a role that is not allowed on the Stage 1 action (change the action to allow only role OQ_FULL).', [
    ('As TA-USER-C open a record in Stage 1.', 'The "Submit" action is not offered.'),
    ('With TA-USER-C\'s token send `POST /api/tickets/<id>/transition` with the action id.', 'HTTP 403. Record unchanged.'),
    ('As TA-READ send the same request.', 'HTTP 403 naming `wf_type.<id>.transition`.'),
])
t('OQ-QMS-04', 'Approval: creator cannot approve own record', ['QMS-007', 'ESG-007'], QPRE + ' A record raised by TA-USER-A, now in Stage 2. The approval policy does not allow self-approval.', [
    ('As TA-USER-A perform "Approve".', 'Refused: the creator cannot approve their own record. Record stays in Stage 2.'),
    ('As TA-USER-B perform "Approve".', 'Approval recorded with TA-USER-B and time; record moves to Stage 3.'),
    ('As TA-USER-B try to decide the same approval again.', 'Refused: already decided.'),
], 'A SUPER_ADMIN bypasses this rule (KG-102); do not use TA-ADMIN for this test.')
t('OQ-QMS-05', 'Approval requires electronic signature', ['QMS-008', 'ESG-001'], 'As OQ-QMS-04.', [
    ('As TA-USER-B perform "Approve".', 'The password is asked for; without it the approval is refused. A signature record with meaning, name and time is created.'),
], GAP.format('KG-030'))
t('OQ-QMS-06', 'Rejection requires a reason and ends the record', ['QMS-009', 'QMS-017'], QPRE + ' A record in Stage 2.', [
    ('As TA-USER-B perform "Reject" without remarks.', 'Refused: a reason is required.'),
    ('Reject with remarks.', 'Record is rejected and has no open stage. Time line shows the rejection with remarks.'),
    ('Try to edit a field of the rejected record (`PATCH /api/tickets/<id>`).', 'Refused: the record is closed.'),
], GAP.format('KG-103 and KG-108') + ' Applies to steps 1 and 3.')
t('OQ-QMS-07', 'Hold and resume', ['QMS-010'], 'A record in Stage 1.', [
    ('Put the record on hold without a reason.', 'Refused.'),
    ('Put it on hold with a reason.', 'Record shown as on hold with reason, user and time.'),
    ('Perform the stage action.', 'Refused: record is on hold.'),
    ('Resume, then perform the action.', 'Accepted.'),
])
t('OQ-QMS-08', 'Workflow configuration and versioning', ['QMS-001', 'QMS-002'], QPRE + ' Record R1 in Stage 1 on workflow version N.', [
    ('As TA-ADMIN open the workflow builder (`/workflows/<id>/builder`), add a stage between Stage 1 and Stage 2, save.', 'Workflow version N+1 is created and is the latest.'),
    ('Open R1 and perform "Submit".', 'R1 goes to the old Stage 2 (version N path).'),
    ('Raise record R2 and perform "Submit".', 'R2 goes to the new stage (version N+1).'),
    ('Check the audit trail (module WORKFLOW).', 'The workflow change is recorded with TA-ADMIN, criticality CRITICAL.'),
], 'The new version is effective at once without approval (KG-101). Workflow changes must go through the customer\'s change control.')
t('OQ-QMS-09', 'Soft delete', ['QMS-016'], 'A record D. TA-USER-A has the delete permission; TA-READ has not.', [
    ('As TA-READ send `DELETE /api/tickets/<D>`.', 'HTTP 403.'),
    ('As TA-USER-A delete D.', 'D disappears from lists.'),
    ('Run `SELECT "isDeleted","deletedAt","deletedById" FROM "Ticket" WHERE id = \'<D>\';`', 'Row still exists; `isDeleted` true with time and user.'),
    ('Check the audit trail / time line.', 'Deletion recorded.'),
])
t('OQ-QMS-10', 'Child record', ['QMS-018'], 'A record P in a stage that allows a child; an active CAPA workflow.', [
    ('From P raise a child CAPA.', 'CAPA record created with its own number.'),
    ('Open P and the CAPA.', 'Each shows the link to the other.'),
])
t('OQ-QMS-11', 'Due time, breach and escalation', ['QMS-011', 'QMS-013'], 'Worker running. Stage 1 has a due time of 1 business hour with a warning threshold at 50 % and an escalation rule for the department reassigning to TA-USER-B at breach. Test environment where `SLA_SWEEP_CRON` runs every minute.', [
    ('Raise a record at a time inside business hours. Open its due-time panel.', 'Deadline = raise time + 1 business hour.'),
    ('Wait until after 50 %.', 'Warning threshold shown as reached.'),
    ('Wait until after the deadline.', 'Shown as breached. The record is reassigned to TA-USER-B; TA-USER-B has a notification in the bell.'),
    ('Raise a second record 30 minutes before the end of the business day.', 'Deadline falls 30 business minutes into the next business day.'),
    ('Raise a third record, put it on hold for 40 minutes, resume.', 'Deadline moved 40 minutes later; no breach while on hold.'),
], 'Step 5 is expected to FAIL (KG-104): the deadline is not moved by a hold.')
t('OQ-QMS-12', 'Due-time extension', ['QMS-012', 'ESG-007'], 'A record with a running due time. TA-USER-A and TA-USER-B hold `sla.timer.extend` and `sla.timer.extend.approve`.', [
    ('As TA-USER-A request an extension without a reason.', 'Refused.'),
    ('Request with a reason.', 'Request pending.'),
    ('As TA-USER-A decide the request (`POST /api/sla/extensions/<id>/decide`).', 'Refused: the requester cannot decide.'),
    ('As TA-USER-B approve it.', 'Deadline extended by the requested time.'),
], 'There is no screen to decide an extension; steps 3 and 4 use the API (KG-106).')
t('OQ-QMS-13', 'Sequential approval', ['QMS-007'], 'An approval policy of mode SEQUENTIAL with two steps (TA-USER-B, then TA-USER-C) on a test action.', [
    ('TA-USER-C tries to approve first.', 'Refused: not this approver\'s turn.'),
    ('TA-USER-B approves, then TA-USER-C approves.', 'Approval complete; record moves on.'),
], GAP.format('KG-102') + ' Do not use sequential approval in the validated configuration until this passes.')
t('OQ-QMS-14', 'Risk criteria block a transition', ['QMS-020', 'RISK-008'], 'Risk module on. A stage action with the risk-gate criterion. A record linked to an open risk at a level whose acceptance is "unacceptable".', [
    ('Perform the action.', 'Refused with a message naming the blocking risk.'),
    ('Accept or reduce the risk (see OQ-RISK-04), then perform the action.', 'Accepted.'),
])
t('OQ-QMS-15', 'E-mail notification', ['QMS-014'], 'A record assigned to TA-USER-B.', [
    ('Assign a record to TA-USER-B.', 'TA-USER-B receives an e-mail.'),
], GAP.format('KG-107') + ' An in-application notification is expected and should be recorded.')
t('OQ-QMS-16', 'Form deletion keeps submissions', ['QMS-019'], 'TEST ENVIRONMENT. A form F with one submission on a record.', [
    ('As TA-ADMIN delete form F.', 'Refused while submissions exist, or the submissions remain readable on the record.'),
], GAP.format('KG-109') + ' In production, restrict `form.delete` and `form_submission.delete` to no role.')

# ═════════════ AUD ═════════════
t('OQ-AUD-01', 'Audit register approval', ['AUD-001', 'AUD-002', 'AUD-003', 'AUD-010'], 'TA-USER-A, TA-USER-B and TA-USER-C hold the `audit_register` permissions. Audit master data exists.', [
    ('As TA-USER-A create an audit register (`/audit/register/new`) naming TA-USER-B as approver. Submit.', 'Status "pending approval".'),
    ('As TA-USER-A try to edit it.', 'Refused: only a draft or rejected register can be edited.'),
    ('As TA-USER-C (not the named approver) approve (`POST /api/audit/registers/<id>/approve`).', 'HTTP 403: only the named approver.'),
    ('As TA-USER-B reject without a reason.', 'Refused.'),
    ('As TA-USER-B reject with a reason. As TA-USER-A correct and submit again. As TA-USER-B approve.', 'Status approved. An audit programme in status "planned" exists under Audit > Programme (`/audit/program`).'),
    ('Check the audit trail for the register.', 'Entries for create, submit, reject (with reason), approve.'),
], 'Create and submit are not recorded (KG-040); the approver is not prevented from being the creator (KG-039).')
t('OQ-AUD-02', 'Programme execution and findings', ['AUD-003', 'AUD-004'], 'The programme from OQ-AUD-01.', [
    ('As TA-USER-A start the programme (`/audit/program/<id>`).', 'Status "in progress".'),
    ('Record two findings: one major, one observation.', 'Both listed with severity.'),
    ('Complete the programme with a summary.', 'Status "completed" with summary and score.'),
    ('Try to add a finding.', 'Refused: programme is completed.'),
])
t('OQ-AUD-03', 'Non-conformance and CAPA', ['AUD-005'], 'The findings from OQ-AUD-02.', [
    ('Promote the observation to a non-conformance.', 'Refused: an observation cannot be promoted.'),
    ('Promote the major finding.', 'Non-conformance created and listed under `/audit/non-conformance`.'),
    ('Raise a CAPA from the non-conformance.', 'CAPA created and linked; visible under `/audit/capa`.'),
    ('Set the non-conformance to closed while the CAPA is open.', 'Refused.'),
], GAP.format('KG-111') + ' Applies to step 4.')
t('OQ-AUD-04', 'CAPA closure', ['AUD-006', 'ESG-001'], 'The CAPA from OQ-AUD-03 in status open.', [
    ('Set the CAPA directly to closed.', 'Refused: effectiveness verification and signature are required.'),
], GAP.format('KG-112'))
t('OQ-AUD-05', 'Audit report', ['AUD-008'], 'The completed audit.', [
    ('Open `/audit/register/<id>/report`.', 'Shows register, programme, findings with severity counts, non-conformance, CAPA and signatures.'),
    ('Print.', 'Printable page with the same content.'),
])
t('OQ-AUD-06', 'Recurring schedule', ['AUD-007'], 'A schedule rule with a next run date in the past. TA-USER-A holds `audit_schedule` permissions.', [
    ('Use "run now" (`POST /api/audit/schedule-rules/run-now`).', 'A draft audit register is created from the rule; the rule\'s next run date has moved forward by its frequency.'),
    ('Run it again.', 'No second register for the same period.'),
])
t('OQ-AUD-07', 'Master data', ['AUD-009'], 'TA-USER-A; TA-READ.', [
    ('As TA-USER-A create an audit type, a focus area and a standard with one clause (`/audit/audit-types`, `/audit/focus-areas`, `/audit/iso-standards`).', 'Created; each recorded in the audit trail.'),
    ('As TA-READ try to create an audit type through the API.', 'HTTP 403.'),
])

# ═════════════ DMS ═════════════
t('OQ-DMS-01', 'Create, submit, reject, approve', ['DMS-001', 'DMS-002', 'DMS-003', 'ESG-001'], 'TA-USER-A (author) and TA-USER-B (approver) hold the `document` permissions.', [
    ('As TA-USER-A create a document (`/dms/new`) with title, type SOP and text.', 'Document number of the form `DOC-<year>-NNNN`; status draft; version 1.'),
    ('Submit an empty second document for review.', 'Refused: content is required.'),
    ('Choose "Submit for Review" on the first.', 'Status "in review".'),
    ('As TA-USER-B choose "Reject" without a reason.', 'Refused.'),
    ('Reject with a reason.', 'Status draft; the reason is in the audit trail.'),
    ('As TA-USER-A submit again. As TA-USER-B choose "Approve & Sign" with a wrong password.', 'Refused: "Signature credential is incorrect". Status unchanged.'),
    ('Approve with the correct password.', 'Status effective; version locked; review due date set (365 days unless changed).'),
    ('Check audit trail and signatures.', 'SIGN entry and signature "Approved & made effective (v1.0)" by TA-USER-B; status change recorded.'),
])
t('OQ-DMS-02', 'Author cannot approve own document', ['DMS-006', 'ESG-007'], 'A document written and submitted by TA-USER-A.', [
    ('As TA-USER-A choose "Approve & Sign" with the correct password.', 'Refused: the author cannot approve.'),
], GAP.format('KG-039'))
t('OQ-DMS-03', 'Direct issue without signature (negative)', ['DMS-003'], 'A draft document. TA-USER-A holds `document.issue`. REST client.', [
    ('With TA-USER-A\'s token send `POST /api/dms/documents/<id>/issue`.', 'Refused: a document becomes effective only through signed approval.'),
], GAP.format('KG-120') + ' Mitigation: grant `document.issue` to no operational role until fixed; note that the same permission is needed for "Mark Reviewed", reader assignment and "Retire".')
t('OQ-DMS-04', 'Content locked during review', ['DMS-005'], 'A document in review.', [
    ('As TA-USER-A try to change the text (screen, and `PUT /api/dms/documents/<id>/content`).', 'Refused: document is in review.'),
], GAP.format('KG-122'))
t('OQ-DMS-05', 'Revision and version history', ['DMS-004'], 'The effective document from OQ-DMS-01.', [
    ('As TA-USER-A try to edit the effective version.', 'No edit possible; version is locked.'),
    ('Choose "Revise".', 'A new draft version 2.0 with the text of version 1.0.'),
    ('Change the text, submit, approve (TA-USER-B).', 'Version 2.0 effective.'),
    ('Open Version History.', 'Versions 1.0 and 2.0 listed with dates and who approved; version 1.0 can be opened and reads as before.'),
    ('Repeat with a document uploaded as a file.', 'The revision draft contains the file of the previous version.'),
], 'Step 5 is expected to FAIL (KG-121). Version 1.0 is locked but not labelled superseded.')
t('OQ-DMS-06', 'Periodic review', ['DMS-007'], 'An effective document with a review date in the past (set a review period of 1 day on the test environment, or use an old document).', [
    ('Filter the list by "Review Due".', 'The document is listed.'),
    ('Let the worker run its daily job.', 'Document flagged as review overdue.'),
    ('Choose "Mark Reviewed".', 'Review date moved forward; recorded in the audit trail with user and time.'),
])
t('OQ-DMS-07', 'Read and understood', ['DMS-008', 'LMS-011'], 'An effective document. A document-acknowledgement course in Training linked to it, assigned to TA-READ.', [
    ('As TA-USER-A assign TA-READ as reader.', 'TA-READ is listed as pending.'),
    ('As TA-READ open "my reads" and acknowledge.', 'Acknowledged with time. Listed as read under the document\'s acknowledgement panel.'),
    ('As TA-READ open Training > My Training.', 'The linked course is complete.'),
    ('Check the audit trail.', 'Acknowledgement recorded; completion of the training recorded.'),
], 'Completion of the training is not recorded in the audit trail (KG-135). The acknowledgement is not signed (KG-124).')
t('OQ-DMS-08', 'Delete and retire', ['DMS-011', 'DMS-012'], 'One draft document, one effective document.', [
    ('Delete the effective document.', 'Refused: only a draft can be deleted.'),
    ('Delete the draft.', 'Removed from the list; the row remains in the database marked deleted; recorded in the audit trail.'),
    ('Retire the effective document without a reason.', 'Refused: reason and signature required.'),
], GAP.format('KG-126') + ' Applies to step 3.')
t('OQ-DMS-09', 'Permissions (negative)', ['ACC-008', 'DMS-003'], 'TA-READ holds only `document.read`.', [
    ('As TA-READ open a document in review.', 'No Approve, Reject, Revise or Retire control.'),
    ('With TA-READ\'s token send approve, reject, revise, retire and delete requests.', 'Each HTTP 403.'),
])
t('OQ-DMS-10', 'Controlled print', ['DMS-010'], 'An effective document.', [
    ('Choose "Print / PDF".', 'The printout carries a controlled-copy mark with copy number, user and date, and the print is recorded.'),
], GAP.format('KG-125') + ' The printout carries the footer "Controlled document — printed copies are uncontrolled".')

# ═════════════ LMS ═════════════
t('OQ-LMS-01', 'Course life cycle and signed publication', ['LMS-001', 'LMS-002', 'LMS-003', 'ESG-001'], 'TA-USER-A holds the `lms_course` permissions including publish.', [
    ('Create a course (`/lms/admin/courses`), add one module with a text lesson and a PDF lesson.', 'Course in draft with code `CRS-<year>-NNNN`.'),
    ('Submit a second course that has no module.', 'Refused.'),
    ('Submit the first for review. Try to edit a lesson.', 'Status "in review"; edit refused.'),
    ('Publish with a wrong password.', 'Refused; status unchanged.'),
    ('Publish with the correct password.', 'Status published; signature recorded.'),
    ('Try to edit the published course. Then create a new version.', 'Edit refused. A new draft version with the same modules and lessons.'),
], 'Exams are not copied to the new version (KG-132).')
t('OQ-LMS-02', 'Assignment and training matrix', ['LMS-004'], 'A published course. Role OQ_READ. TA-USER-A holds `lms_enrollment.assign` and `lms_matrix.write`.', [
    ('Assign the course to TA-USER-B directly (`/lms/admin/assignments`).', 'TA-USER-B sees it under My Training (`/lms/my`).'),
    ('Assign it again.', 'No duplicate enrolment.'),
    ('Create a matrix rule (`/lms/admin/matrix`): role OQ_READ requires the course, auto-assign on join. Run sync.', 'Every active user with role OQ_READ is enrolled.'),
    ('As TA-ADMIN create a new user with role OQ_READ.', 'The new user is enrolled without a sync.'),
])
t('OQ-LMS-03', 'Exam: grading, attempts, signature', ['LMS-005', 'LMS-006', 'ESG-001'], 'A published course with a final exam: 4 single-choice questions, pass mark 75 %, maximum 2 attempts, e-signature required. TA-USER-B enrolled.', [
    ('As TA-USER-B start the exam (`/lms/learn/<id>/exam`). Inspect the browser network response.', 'Questions shown; the response does not contain which answers are correct.'),
    ('Answer 2 of 4 correctly; submit with a wrong password.', 'Refused; attempt stays open.'),
    ('Submit with the correct password.', 'Score 50 %, failed. Attempts used 1 of 2.'),
    ('Second attempt: 3 of 4 correct; submit with password.', 'Score 75 %, passed. Enrolment complete.'),
    ('Try to start a third attempt (`POST /api/lms/assessments/<id>/attempts`).', 'Refused: no attempts left, or already passed.'),
])
t('OQ-LMS-04', 'Exam time limit', ['LMS-005'], 'An exam with a time limit of 1 minute.', [
    ('Start the exam, wait 3 minutes, submit.', 'Refused or submitted automatically at the limit; answers after the limit are not accepted.'),
], GAP.format('KG-133'))
t('OQ-LMS-05', 'Certificate and public verification', ['LMS-007'], 'The pass from OQ-LMS-03.', [
    ('As TA-USER-B open Training > certificates and the certificate.', 'Serial `CERT-<year>-NNNN`, holder, course, issue date, expiry date (issue + validity), QR code.'),
    ('In a browser that is not signed in open the QR link.', 'Valid; serial, course, holder, dates.'),
])
t('OQ-LMS-06', 'Written answers and manual grading', ['LMS-013', 'ESG-007'], 'An exam with one written question. TA-USER-B has submitted it. TA-USER-A and TA-USER-B hold `lms_assessment.grade`.', [
    ('As TA-USER-A open Results (`/lms/admin/grading`).', 'The attempt is in the queue.'),
    ('As TA-USER-B (the learner) grade the own attempt.', 'Refused.'),
    ('As TA-USER-A give more points than the maximum.', 'Points limited to the maximum.'),
    ('Give valid points.', 'Score calculated; pass / fail set; recorded in the audit trail with TA-USER-A.'),
], 'Step 2 is expected to FAIL (KG-039).')
t('OQ-LMS-07', 'Reports', ['LMS-010', 'LMS-009'], 'Enrolments in different states, one past its due date. TA-USER-A holds `lms_report.read`; TA-READ does not.', [
    ('Open Reports (`/lms/admin/reports`).', 'Compliance per course / user; the enrolment past due is shown as overdue.'),
    ('Download the enrolments CSV.', 'File contains one row per enrolment; values equal the screen.'),
    ('Open the transcript of TA-USER-B.', 'Lists completed courses with dates, scores and certificates.'),
    ('With TA-READ\'s token request `/api/lms/reports/compliance`.', 'HTTP 403.'),
])
t('OQ-LMS-08', 'Re-assignment on expiry', ['LMS-008'], 'A course with validity 1 month and a recurring matrix rule. A completion older than 30 days (test environment).', [
    ('Wait for the daily job.', 'The user is re-assigned automatically and notified.'),
    ('Run matrix sync by hand.', 'The enrolment is reopened as assigned; the old certificate remains in the transcript.'),
], 'Step 1 is expected to FAIL: there is no job; re-assignment happens only at step 2 (KG-134).')
t('OQ-LMS-09', 'Classroom session', ['LMS-012'], '—', [
    ('Look for a function to schedule a classroom session and record attendance.', 'Available.'),
], GAP.format('KG-136'))

# ═════════════ LIMS ═════════════
LP = 'Laboratory test data set: product P (finished product) with analytes "Assay" and "pH"; method M1 (approved, validated) and M2 (approved, validation expired); test definition TD-ASSAY (approved, method M1) and TD-PH; approved specification version for P: Assay 95.0–105.0 (alert 97.0–103.0, 1 decimal), pH 5.0–7.0; equipment E1 (active, calibration due in future), E2 (calibration due date in the past), E3 (out of service). TA-USER-A and TA-USER-B hold role OQ_FULL.'
t('OQ-LIMS-01', 'Master data and permissions', ['LIMS-001', 'ACC-008'], 'TA-USER-A; TA-READ.', [
    ('As TA-USER-A create a product, an analyte, a unit, a supplier and a storage location (Laboratory > Configuration).', 'Created; each recorded in the audit trail.'),
    ('Create a batch for the product, then change the product\'s material type.', 'Refused, code `MATERIAL_TYPE_LOCKED`.'),
    ('As TA-READ send a create request for a product.', 'HTTP 403 `product.create`.'),
])
t('OQ-LIMS-02', 'Specification version control', ['LIMS-004'], LP, [
    ('Create a draft specification version for P with no lines and approve it.', 'Refused: at least one line.'),
    ('Add lines and approve.', 'Approved with approver and effective date. The previously approved version for the same product, stage, grade and market is superseded.'),
    ('Try to edit and to delete the approved version.', 'Both refused.'),
    ('Choose revise.', 'A draft with version number + 1 and the same lines.'),
    ('As the author approve the own specification; check for a signature prompt.', 'Refused for the author; a signature is required.'),
], 'Step 5 is expected to FAIL (KG-142).')
t('OQ-LIMS-03', 'Sample registration', ['LIMS-005'], LP + ' A batch B of P in quarantine with 16 containers.', [
    ('Register a sample for P, batch B (`/lims/samples`), sampling plan √n+1.', 'Sample number `SMP-<year>-NNNN`; analytical reference number `AR/FP/<year>/NNNN`; containers to sample = 5; a "registered" custody entry exists; due date set from priority.'),
    ('Register a sample for P with a batch of another product.', 'Refused, code `BATCH_PRODUCT_MISMATCH`.'),
    ('Register two samples at the same moment from two browsers.', 'Two different numbers.'),
])
t('OQ-LIMS-04', 'Sample receipt checklist', ['LIMS-006'], 'A registered sample.', [
    ('Receive with one checklist item unanswered.', 'Refused, code `CHECKLIST_INCOMPLETE`.'),
    ('Receive as accepted with one item failed.', 'Refused, code `CHECKS_FAILED`.'),
    ('Receive as rejected without remarks.', 'Refused, code `REMARKS_REQUIRED`.'),
    ('Receive as accepted with all items passed. Receive again.', 'Received. Second attempt refused, code `ALREADY_RECEIVED`.'),
])
t('OQ-LIMS-05', 'Chain of custody and aliquots', ['LIMS-007'], 'A received sample.', [
    ('Record a transfer to a storage location; create an aliquot.', 'Custody entries added in order with user and time; current location updated; aliquot linked to the sample.'),
    ('Look for edit or delete on custody entries; send `DELETE` / `PUT` to a custody entry address.', 'No control; no such function (404).'),
])
t('OQ-LIMS-06', 'Test assignment copies specification limits', ['LIMS-008', 'LIMS-003'], LP + ' A received sample of P.', [
    ('Assign TD-ASSAY and TD-PH (`POST /api/testing/samples/<id>/assign` or the sample page).', 'Tests created; each result line shows the limits of the approved specification.'),
    ('Approve a new specification version with different limits. Open the existing tests.', 'Limits on the existing tests are unchanged.'),
    ('Assign a test definition that is still in draft.', 'Refused: not approved.'),
    ('Register a sample of a product that has no approved specification and assign a test.', 'Refused: no approved specification.'),
], 'Steps 3 and 4 are expected to FAIL (KG-141, KG-143).')
t('OQ-LIMS-07', 'Start checks: method, analyst, instrument (negative)', ['LIMS-009', 'LIMS-025', 'LIMS-031'], LP + ' At least one analyst authorisation exists in the system (TA-USER-A authorised for M1; TA-USER-B not).', [
    ('As TA-USER-B start the assay test.', 'Refused, code `ANALYST_NOT_AUTHORISED`.'),
    ('As TA-USER-A start it with instrument E2.', 'Refused, code `INSTRUMENT_CALIBRATION_OVERDUE`.'),
    ('With instrument E3.', 'Refused, code `INSTRUMENT_NOT_IN_SERVICE`.'),
    ('Start a test whose method is M2.', 'Refused, code `METHOD_VALIDATION_EXPIRED`.'),
    ('As TA-USER-A start the assay test with E1.', 'Started; analyst recorded; a "use" entry appears in the logbook of E1.'),
    ('Revoke TA-USER-A\'s authorisation and enter a result.', 'Refused, code `ANALYST_NOT_AUTHORISED`.'),
], 'The authorisation check is active only when at least one authorisation record exists, and instrument selection is optional (KG-144).')
t('OQ-LIMS-08', 'Result evaluation and rounding', ['LIMS-010'], LP + ' pH test started (no calculation bound).', [
    ('Enter pH 6.0.', 'Evaluated PASS.'),
    ('On further samples enter 7.04, 7.05, 4.95, 4.94.', '7.04 → 7.0 PASS; 7.05 → 7.1 OOS; 4.95 → 5.0 PASS; 4.94 → 4.9 OOS (rounding half up to the specified decimals before comparison).'),
    ('For an assay without bound calculation enter 96.0.', 'OOT (inside 95.0–105.0, outside alert 97.0–103.0).'),
    ('Enter the text result "Complies" for a description test.', 'Evaluated against the acceptance text.'),
], 'Step 4 is expected to FAIL: text results are not evaluated (KG-145). Set the decimals of the pH line to 1 for this test.')
t('OQ-LIMS-09', 'Calculation must be used; record retained', ['LIMS-012', 'LIMS-013'], LP + ' An approved formula of type "assay by external standard" bound to M1 (see OQ-LIMS-18).', [
    ('For the assay test type the value 99.5 directly.', 'Refused, code `FORMULA_REQUIRED`.'),
    ('Open the calculation, enter the raw values of a worked example from the customer\'s method, preview.', 'Result shown; nothing saved.'),
    ('Calculate and save.', 'Result equals the manual calculation of the worked example, rounded half up to the specification decimals.'),
    ('Open the test history.', 'Shows formula code and version, constants, inputs, each step, unrounded and rounded value.'),
    ('Enter a non-numeric or negative raw value.', 'Refused, code `CALC_INPUT_INVALID`.'),
])
t('OQ-LIMS-10', 'Review: second person, raw data, signature', ['LIMS-014', 'ESG-001', 'ESG-007'], 'A test completed by TA-USER-A with instrument E1, no file attached.', [
    ('As TA-USER-B approve the review with correct password and reason.', 'Refused, code `RAW_DATA_REQUIRED`.'),
    ('As TA-USER-A attach a raw data file to the test. As TA-USER-A try to approve.', 'Refused, code `REVIEWER_IS_ANALYST`.'),
    ('As TA-USER-B approve.', 'Test reviewed; signature "Test review: APPROVED".'),
    ('Try to change the result or add a file to the reviewed test.', 'Refused (locked; file: `RECORD_LOCKED`).'),
    ('On another test reject the review.', 'Test returns to "in progress"; signature "Test review: REJECTED".'),
    ('Try to review a test that is not complete.', 'Refused, code `TEST_NOT_COMPLETE`.'),
])
t('OQ-LIMS-11', 'Sample release checks', ['LIMS-015', 'ESG-001'], 'Sample S1: all tests reviewed, all pass. Sample S2: one test not reviewed. Sample S3: an OOS result. Sample S4: an open investigation.', [
    ('Release S2 (`POST /api/testing/samples/<id>/dispose`, or the sample page) with password and reason.', 'Refused, code `TESTS_NOT_REVIEWED`.'),
    ('Release S3.', 'Refused, code `OOS_RESULTS_PRESENT`.'),
    ('Release S4.', 'Refused, code `INVESTIGATION_OPEN`.'),
    ('Release S1 with a wrong password.', 'Refused, `SIGNATURE_INVALID_CREDENTIALS`.'),
    ('Release S1 correctly.', 'Released; signature "Sample disposition: RELEASED".'),
    ('Try to enter a result or release again on S1.', 'Refused (`SAMPLE_DISPOSITIONED` / already dispositioned).'),
])
t('OQ-LIMS-12', 'Release without signature through the status function (negative)', ['LIMS-015'], 'A sample in status "in review" with an unreviewed test. TA-USER-A holds `sample.update`. REST client.', [
    ('With TA-USER-A\'s token send `POST /api/samples/<id>/transition` with `{"status":"RELEASED"}`.', 'Refused: release is possible only through the signed disposition.'),
], GAP.format('KG-148') + ' Mitigation until fixed must be agreed before go-live; `sample.update` is also needed for receipt and custody, so it cannot simply be withheld.')
t('OQ-LIMS-13', 'OOS investigation', ['LIMS-016', 'LIMS-017', 'ESG-001'], LP, [
    ('Enter an assay result outside specification on a test.', 'Test result OOS. An investigation is listed under Laboratory > Investigations (`/lims/oos`) in Phase Ia, open, with a checklist of 8 items.'),
    ('Enter a second OOS result on the same result line.', 'No second investigation while the first is open.'),
    ('Advance with an unanswered checklist item.', 'Refused, code `PHASE1_CHECKLIST_INCOMPLETE`.'),
    ('Answer all items; advance to the next phase; try to go back a phase.', 'Advanced; going back refused.'),
    ('Close with classification "laboratory error", conclusion as reason, wrong password.', 'Refused.'),
    ('Close with the correct password.', 'Closed; signature "OOS closure: LAB_ERROR"; the linked test is back "in progress" with its review cleared.'),
    ('On another investigation raise a CAPA; raise a second one.', 'CAPA created and linked; second refused (already linked).'),
], 'The checklist can be replaced through the edit function and closure is possible from Phase Ia (KG-149).')
t('OQ-LIMS-14', 'Certificate of analysis', ['LIMS-020', 'ESG-001', 'ESG-007'], 'Sample S1 (released, all tests reviewed). Sample S2 with an unreviewed test. TA-USER-A, TA-USER-B.', [
    ('As TA-USER-A generate a certificate for S2 and issue it.', 'Issue refused, code `COA_TESTS_NOT_REVIEWED`.'),
    ('As TA-USER-A generate a certificate for S1; generate again.', 'Draft certificate; second refused, code `COA_EXISTS`.'),
    ('As TA-USER-A issue it.', 'Refused, code `COA_SAME_PERSON`.'),
    ('As TA-USER-B issue it with password and reason.', 'Issued; signature "CoA issued"; a QR code is on the certificate.'),
    ('Compare every result, limit and conclusion on the certificate with the test records.', 'Equal.'),
    ('As TA-USER-B revoke it with password and reason. Open the public link.', 'Revoked; signature "CoA revoked"; public page shows not valid.'),
    ('For a sample with a reviewed OOS result and closed investigation, generate and issue.', 'Refused: the sample has an out-of-specification result.'),
], 'Step 7 is expected to FAIL (KG-151).')
t('OQ-LIMS-15', 'Batch registration rules', ['LIMS-021'], LP + ' An inactive supplier.', [
    ('Create a batch with manufacturing date in the future.', 'Refused, `MFG_DATE_IN_FUTURE`.'),
    ('Expiry before manufacturing date.', 'Refused, `EXPIRY_BEFORE_MFG`.'),
    ('A batch number that exists for the product.', 'Refused, HTTP 409 `DUPLICATE_BATCH`.'),
    ('A raw-material batch from the inactive supplier.', 'Refused, `VENDOR_NOT_APPROVED`.'),
    ('A valid batch.', 'Created in quarantine.'),
    ('Edit the batch without password.', 'Refused; with password and reason: saved with signature "Batch record changed".'),
])
t('OQ-LIMS-16', 'Batch usage decision and release by two persons', ['LIMS-022', 'ESG-001', 'ESG-007'], 'Batch B1 ready (sample released, tests reviewed, certificate issued, retained sample recorded). Batch B2 with an open investigation.', [
    ('Open Release (`/lims/release`) readiness for B2.', 'Not ready; the open investigation is named.'),
    ('As TA-USER-A approve the usage decision for B2.', 'Refused, `BATCH_NOT_READY`.'),
    ('As TA-USER-A approve the usage decision for B1 (password, reason).', 'Signature "Usage decision: approved (Head of QC)"; batch status QC approved.'),
    ('As TA-USER-A release B1.', 'Refused, `RELEASE_SAME_PERSON`.'),
    ('As TA-USER-B release B1 with a quantity above the batch quantity.', 'Refused, `QTY_EXCEEDS_BATCH`.'),
    ('As TA-USER-B release correctly.', 'Released; signature "Batch released (QA)".'),
    ('Decide B1 again; edit B1.', 'Refused (`BATCH_ALREADY_DECIDED`; `BATCH_DISPOSITIONED`).'),
])
t('OQ-LIMS-17', 'Retained sample and witnessed destruction', ['LIMS-023', 'ESG-007'], 'A batch with expiry date D. A retained sample R1 whose retention date has passed (test data) and R2 whose retention date is in the future.', [
    ('Record a retained sample with a retention date before D.', 'Refused, `RETENTION_TOO_SHORT`.'),
    ('Withdraw more than the remaining quantity from R1.', 'Refused, `QTY_EXCEEDS_REMAINING`.'),
    ('Destroy R2.', 'Refused, `RETENTION_NOT_OVER`.'),
    ('Destroy R1 as TA-USER-A naming TA-USER-A as witness.', 'Refused, `WITNESS_IS_SAME_PERSON`.'),
    ('Destroy R1 with witness TA-USER-B and a wrong witness password.', 'Refused, `WITNESS_INVALID_CREDENTIALS`.'),
    ('Destroy with both correct passwords.', 'Destroyed; two signatures: "Retained sample destroyed" (TA-USER-A) and "Destruction witnessed" (TA-USER-B).'),
])
t('OQ-LIMS-18', 'Calculation formula approval', ['LIMS-013', 'ESG-007'], 'TA-USER-A, TA-USER-B hold `calc_formula.manage` and `calc_formula.approve`.', [
    ('As TA-USER-A create a formula version (Laboratory > Configuration > Calculation Formulas) bound to M1.', 'Draft version.'),
    ('As TA-USER-A approve it.', 'Refused, `APPROVER_IS_AUTHOR`.'),
    ('As TA-USER-B approve with password and reason.', 'Approved; signature "Formula approved"; any earlier approved version of the same code is retired.'),
    ('Create a second formula for the same method and approve it.', 'Refused, `METHOD_HAS_FORMULA`.'),
    ('Use a draft formula in a calculation.', 'Refused, `FORMULA_NOT_APPROVED`.'),
])
t('OQ-LIMS-19', 'Reagents and standards', ['LIMS-024', 'ESG-007'], 'TA-USER-A, TA-USER-B.', [
    ('As TA-USER-A enter a GxP reagent lot with an expiry date in the past.', 'Refused, `EXPIRY_NOT_IN_FUTURE`.'),
    ('Enter a valid lot.', 'Status quarantine.'),
    ('As TA-USER-A release it.', 'Refused, `SOD_FOUR_EYES`.'),
    ('As TA-USER-B release it (password, reason).', 'In use; signature "Released for use".'),
    ('Consume more than the stock.', 'Refused, `INSUFFICIENT_STOCK`.'),
    ('Prepare a solution from an approved recipe using a reagent lot that has expired (test data).', 'Refused, `REAGENT_EXPIRED`.'),
    ('Record in a test which reagent lot and standard were used; use an expired one.', 'The test refuses an expired or unreleased item.'),
], 'Step 7 is expected to FAIL: tests do not record reagents or standards (KG-152).')
t('OQ-LIMS-20', 'Analyst authorisation', ['LIMS-025', 'ESG-001'], 'TA-USER-A, TA-USER-B hold `analyst_auth.manage`.', [
    ('As TA-USER-A authorise TA-USER-A for M1.', 'Refused, `SOD_SELF_AUTHORISATION`.'),
    ('As TA-USER-B authorise TA-USER-A for M1 for 12 months (password, reason).', 'Authorised with valid-until date; signature "Authorised".'),
    ('Revoke; revoke again.', 'Revoked with signature "Revoked"; second refused, `ALREADY_REVOKED`.'),
])
t('OQ-LIMS-21', 'Stability study', ['LIMS-019', 'ESG-007'], 'TA-USER-A, TA-USER-B. Product P.', [
    ('As TA-USER-A create a study (`/lims/stability`) with a long-term and an accelerated condition and time points 0, 3, 6, 9, 12 months. Activate.', 'Refused, `PROTOCOL_NOT_APPROVED`.'),
    ('As TA-USER-A approve the protocol.', 'Refused, `APPROVER_IS_AUTHOR`.'),
    ('As TA-USER-B approve (password, reason). Activate.', 'Signature "Protocol approved". Pull schedule created: every time point for long-term; accelerated only to 6 months.'),
    ('Record a pull more than 7 days before its date without a reason.', 'Refused, `PULL_OUTSIDE_WINDOW`.'),
    ('Record a pull inside the window.', 'A sample of type Stability is registered and linked.'),
    ('Report a chamber excursion; try to complete the study.', 'Excursion open; completion refused, `EXCURSION_OPEN`.'),
    ('Close the excursion (password, reason).', 'Closed with signature "Excursion closed".'),
])
t('OQ-LIMS-22', 'Quality-control chart', ['LIMS-018'], 'A control material with target mean 100 and SD 2.', [
    ('Record 104.5.', 'Flag: warning (1-2s).'),
    ('Record 107.', 'Flag: reject (1-3s).'),
    ('Record 104.5 twice in succession on a fresh material.', 'Second result: reject (2-2s).'),
    ('Open the chart (`/lims/qc/<id>`).', 'Points plotted with mean and ±1, ±2, ±3 SD lines.'),
], 'A rejected control result does not block testing (KG-150).')
t('OQ-LIMS-23', 'Environmental monitoring and media fill', ['LIMS-026', 'ESG-001'], 'A monitoring point of grade A, method settle plate. TA-USER-A holds `monitoring.record` and `monitoring.manage`.', [
    ('Record a result without password.', 'Refused: signature required.'),
    ('Record a count of 1.5.', 'Refused, `COUNT_NOT_WHOLE`.'),
    ('Record a count at or above the alert limit without naming the organism.', 'Refused, `ORGANISM_REQUIRED`.'),
    ('Record an action-level count with organism, password and reason.', 'Saved with signature "Result recorded: action level"; an excursion is open.'),
    ('Close the excursion (password, reason).', 'Closed; signature "Excursion closed".'),
    ('Record a result dated more than one day ago without a reason.', 'Refused, `LATE_REASON_REQUIRED`.'),
    ('Record a media fill with fewer than 5000 units and no justification.', 'Refused, `MF_UNITS_TOO_LOW`.'),
    ('Read a media fill before 14 days of incubation.', 'Refused, `MF_INCUBATION_INCOMPLETE`.'),
], 'Limits are fixed in the software (KG-153); compare the limits shown with the customer\'s specification before use.')
t('OQ-LIMS-24', 'Raw data files', ['LIMS-028'], 'A test in progress. A file F of known SHA-256.', [
    ('Attach F.', 'Listed with name, size, SHA-256 equal to the known value, user and time.'),
    ('Attach F again to the same test.', 'Refused, `FILE_DUPLICATE`.'),
    ('Attach an empty file; a file larger than 10 MB.', 'Both refused (`FILE_EMPTY`; size limit).'),
    ('Download F and calculate its SHA-256.', 'Equal.'),
    ('Withdraw F without a reason; then with a reason.', 'First refused (`REASON_REQUIRED`); then withdrawn, still listed as withdrawn with reason.'),
    ('Look for a delete function.', 'None.'),
    ('Check the audit trail.', 'Upload, withdrawal and download recorded.'),
], 'Downloads are not recorded (KG-154).')
t('OQ-LIMS-25', 'Equipment logbook and calibration record', ['LIMS-027', 'LIMS-031'], 'Equipment E1.', [
    ('Add a logbook entry dated in the future.', 'Refused, `DATE_IN_FUTURE`.'),
    ('Add a valid entry. Look for edit or delete.', 'Added; no edit or delete.'),
    ('Record a failed calibration on a test equipment.', 'Equipment status out of service.'),
    ('Record a passed calibration with frequency.', 'Next due date = calibration date + frequency.'),
])
t('OQ-LIMS-26', 'Laboratory reports', ['LIMS-029'], 'Reviewed results for several batches of P.', [
    ('Open the analytical record of a sample (`/lims/samples/<id>/record`).', 'All tests, results, calculations, analysts, reviewers and signatures of the sample.'),
    ('Open Reports (`/lims/reports`), product quality review for P.', 'Results per batch with mean, SD, Cp and Cpk. Check one Cpk by hand: equal to 2 decimals.'),
])
t('OQ-LIMS-27', 'Method and test definition approval', ['LIMS-002', 'LIMS-003'], 'TA-USER-A.', [
    ('Create a method.', 'Created in draft; not usable until approved by a second person with signature.'),
    ('Create a test definition without analytes and approve.', 'Refused: at least one analyte.'),
    ('Edit an approved test definition; delete it.', 'Both refused.'),
], 'Step 1 is expected to FAIL: a method is created as approved (KG-140).')
t('OQ-LIMS-28', 'Instrument result import', ['LIMS-030', 'INT-005'], 'A result file exported from an instrument, with known values for two samples under test and one line for a sample that does not exist.', [
    ('Look for a function to import results from a file.', 'Available.'),
    ('Import the file; review the preview before committing.', 'Each line is shown as matched or not matched; the unknown sample is not matched; nothing is saved before commit.'),
    ('Commit with password and reason.', 'Results are saved on the matched tests with the values of the file, evaluated against the specification; the file is kept with its SHA-256; the import is in the audit trail and signed.'),
    ('Import the same file again.', 'Refused or reported as already imported; no duplicate result.'),
], 'PLACEHOLDER. The function is In progress and incomplete (KG-155): at the time of writing step 1 fails. Steps 2 to 4 state the requirement and must be rewritten against the released function before execution. Until then transcribed results need a procedural second-person check.')

# ═════════════ CAL ═════════════
CP = 'Calibration test data: instrument category with point templates; instrument I1 (active plan: 3 points, absolute tolerance ±0.5, interval 6 months); reference standard RS1 (valid) and RS2 (certificate expired); TA-USER-A, TA-USER-B, TA-USER-C hold role OQ_FULL. Calibration configuration: approver signature required, OOT impact assessment required.'
t('OQ-CAL-01', 'Instrument and plan', ['CAL-001', 'CAL-002'], 'TA-USER-A.', [
    ('Register an instrument (`/calibration/instruments`).', 'Created with unique code.'),
    ('Create a plan with a point whose tolerance has zero width.', 'Refused.'),
    ('Create a valid plan; create a second active plan.', 'First accepted; second refused.'),
    ('Change the plan.', 'A new plan version; the earlier version is kept.'),
    ('Delete an instrument that has calibration events.', 'Refused.'),
])
t('OQ-CAL-02', 'Calibration: readings and calculated result', ['CAL-003', 'CAL-004', 'CAL-010'], CP, [
    ('Schedule a calibration for I1 (`/calibration/events`) and start it.', 'In progress; instrument status "under calibration"; the reading grid equals the plan points.'),
    ('Enter as-found readings for two of three points and submit.', 'Refused: as-found readings are required for every point; names the missing point.'),
    ('Add reference standard RS2.', 'Shown as not valid at time of use; submission refused while it is attached.'),
    ('Replace with RS1. Enter nominal 10.0 → observed 10.5; 20.0 → 20.2; 30.0 → 29.6. Submit.', 'Errors +0.5, +0.2, −0.4 calculated by the system; each point pass (limit inclusive); overall PASS.'),
    ('On a second event enter 10.0 → 10.6.', 'Point fail; overall FAIL.'),
])
t('OQ-CAL-03', 'Review and approval by different persons with signature', ['CAL-003', 'CAL-011', 'ESG-001', 'ESG-007'], 'The passing event from OQ-CAL-02, performed by TA-USER-A.', [
    ('As TA-USER-A review the own calibration.', 'Refused: the performer cannot review.'),
    ('As TA-USER-B review; check for a password prompt.', 'Password required; signature recorded.'),
    ('As TA-USER-B approve.', 'Refused: the reviewer cannot approve.'),
    ('On another submitted event, as TA-USER-C approve before any review (`POST /api/calibration/events/<id>/approve`).', 'Refused: not reviewed.'),
    ('As TA-USER-C approve the reviewed event.', 'Approved; certificate number issued.'),
], GAP.format('KG-031, KG-039 and KG-160') + ' Steps 1 to 4 are all expected to fail; signatures are recorded without a password.')
t('OQ-CAL-04', 'Next due date and status', ['CAL-005', 'CAL-015'], 'The approved event of OQ-CAL-03 performed on date X. Worker running.', [
    ('Open I1.', 'Status calibrated; next due = X + 6 months (month end adjusted).'),
    ('On the test environment use an instrument whose due date is within the "due soon" window and one past due + grace days; let the daily job run.', 'Statuses "due soon" and "overdue".'),
    ('Check Schedule (`/calibration/schedule`).', 'A periodic calibration has been scheduled automatically for the instrument within the lead time.'),
])
t('OQ-CAL-05', 'Out-of-tolerance assessment', ['CAL-006', 'CAL-007', 'CAL-016'], 'The failed event from OQ-CAL-02 step 5, submitted and reviewed.', [
    ('Open Out of Tolerance (`/calibration/oot`).', 'An assessment for the failed event exists (opened automatically).'),
    ('Approve the calibration.', 'Refused: an out-of-tolerance impact assessment is required.'),
    ('Raise the assessment by hand if not present; run the impact scan; submit without disposition.', 'Refused: disposition and justification required.'),
    ('Approve the assessment before it is submitted (`POST /api/calibration/oot/<id>/approve`).', 'Refused: not submitted.'),
    ('Complete, submit, approve the assessment as QA; then approve the calibration.', 'Assessment closed; calibration approved with result FAIL; instrument out of service; next due date not advanced.'),
    ('Return the instrument to service.', 'Refused until a later passing calibration or in-use check exists.'),
    ('From the assessment raise a deviation.', 'A deviation record is created, linked, and in the first stage of its workflow.'),
], 'Steps 1 and 4 are expected to FAIL (KG-161). Step 7 depends on a workflow type named "Deviation" and is not confirmed (KG-165).')
t('OQ-CAL-06', 'Overdue instrument blocked in the laboratory', ['CAL-008'], 'A Calibration instrument that is overdue and linked to a laboratory equipment item.', [
    ('Start a laboratory test with that equipment.', 'Refused because the instrument is overdue in Calibration.'),
], GAP.format('KG-162 and KG-156') + ' The laboratory checks only its own equipment due date (OQ-LIMS-07).')
t('OQ-CAL-07', 'In-use check', ['CAL-009'], 'An instrument whose category has in-use check items with limits; "block use when failed" on.', [
    ('Record a check with a required item missing.', 'Refused.'),
    ('Record a check with all items inside limits.', 'Result pass, calculated by the system.'),
    ('Record a check with one item outside limits.', 'Result fail; instrument out of service.'),
])
t('OQ-CAL-08', 'Label and certificate', ['CAL-012'], 'An approved passing calibration.', [
    ('Open the instrument and print the label.', 'Label with code, calibration date, due date and QR code.'),
    ('Scan the QR code without sign-in.', 'Verification page with status and dates (see OQ-SEC-04).'),
    ('Open and print the calibration certificate.', 'Certificate with instrument, readings, standards used, result, signatures and certificate number.'),
], 'Step 3 is expected to FAIL: no page shows the certificate (KG-163).')
t('OQ-CAL-09', 'Gauge R&R', ['CAL-013'], 'MSA enabled in configuration. A data set with a known result (for example from a published worked example of the average-and-range method).', [
    ('Create a study (Calibration > Configuration > MSA / Gage R&R), enter the trials, compute.', '%GRR equals the reference value; verdict acceptable below 10 %, conditional up to 30 %, otherwise unacceptable.'),
    ('Compute with one part only.', 'Refused: at least 2 parts and 2 trials.'),
    ('Approve; then change a trial.', 'Approved; change refused.'),
], 'Approval is unsigned (KG-164).')
t('OQ-CAL-10', 'Providers and permissions', ['CAL-014', 'ACC-008'], 'TA-USER-A; TA-READ.', [
    ('Create a provider with accreditation number and expiry.', 'Created.'),
    ('As TA-READ send create instrument, submit event, approve event requests.', 'Each HTTP 403.'),
])

# ═════════════ RISK ═════════════
RP = 'A risk framework with factors Severity and Probability (levels 1–5), formula product, levels Low 1–5, Medium 6–14, High 15–25 (High: acceptance "unacceptable", requires approval, requires control). A register. TA-USER-A, TA-USER-B hold role OQ_FULL.'
t('OQ-RISK-01', 'Framework and scoring', ['RISK-001', 'RISK-002', 'RISK-003'], RP, [
    ('Create a risk in the register (`/risk/risks`).', 'Number `RISK-<year>-NNNN`; status identified.'),
    ('Score Severity 4, Probability 4.', 'Score 16, level High; next review date set from the level.'),
    ('Score Severity 2, Probability 3 on another risk.', 'Score 6, level Medium.'),
    ('Score with a rank that is not a defined level (API).', 'Refused.'),
    ('Enter a residual score on a risk with no initial score.', 'Refused.'),
])
t('OQ-RISK-02', 'Assessment approval', ['RISK-004', 'ESG-001', 'ESG-007'], RP, [
    ('As TA-USER-A create an assessment (`/risk/assessments`) with two lines; score one; approve.', 'Refused: all lines must be scored.'),
    ('Score the second line. As TA-USER-A approve the own assessment.', 'Refused: the author cannot approve.'),
    ('As TA-USER-B approve with a wrong password.', 'Refused: "Signature credential is incorrect".'),
    ('As TA-USER-B approve correctly.', 'Approved; signature recorded; the assessment can no longer be edited.'),
    ('On another assessment reject without a reason.', 'Refused.'),
], 'Step 2 is expected to FAIL (KG-039).')
t('OQ-RISK-03', 'Controls', ['RISK-005'], 'The High risk from OQ-RISK-01.', [
    ('Enter a residual score without any implemented control.', 'Refused: the level requires a control.'),
    ('Add a control, set it implemented, verify it as effective.', 'Verified with user and time; password required.'),
    ('Verify another control as ineffective.', 'Residual score and acceptance of the risk are cleared.'),
], 'Verification is not signed (KG-170).')
t('OQ-RISK-04', 'Residual risk acceptance', ['RISK-006', 'ESG-001', 'ESG-007'], 'The High risk with residual score still High.', [
    ('As TA-USER-A accept without a justification.', 'Refused.'),
    ('Accept with justification but no second-person approval.', 'Refused: approval required for this level.'),
    ('As TA-USER-A request approval and decide it.', 'Decision refused: the requester cannot decide.'),
    ('As TA-USER-B decide (password). As TA-USER-A accept (password, justification, benefit-risk rationale).', 'Accepted; two signatures recorded.'),
    ('On another risk with residual score send `PATCH /api/risk/risks/<id>/status` with status ACCEPTED.', 'Refused: acceptance only through the signed acceptance step.'),
], 'Step 5 is expected to FAIL (KG-171).')
t('OQ-RISK-05', 'Release gate on certificate issue', ['RISK-008'], 'A sample ready for certificate issue whose product or supplier is linked to an open, unaccepted High risk. TA-USER-B holds `coa.issue` but not `risk.override_gate`.', [
    ('As TA-USER-B issue the certificate.', 'Refused with a message naming the risk.'),
    ('Issue with the override option and a reason.', 'Refused: `risk.override_gate` is required.'),
    ('As a user who holds `risk.override_gate` issue with override and reason.', 'Issued; the override and its reason are in the audit trail.'),
    ('Release a batch linked to the same risk.', 'Refused by the gate.'),
], 'Steps 2 and 4 are expected to FAIL (KG-172).')
t('OQ-RISK-06', 'Reviews and analytics', ['RISK-007', 'RISK-010'], RP, [
    ('Complete a due review with outcome "closed".', 'Risk closed; review recorded with user and time.'),
    ('Open Risk > Overview (`/risk/dashboard`) heat map.', 'Each open risk appears in the cell of its Severity and Probability; counts equal the register.'),
])
t('OQ-RISK-07', 'Trigger from the laboratory', ['RISK-009'], 'A trigger rule for confirmed OOS. Risk module on.', [
    ('Close an investigation with classification "confirmed OOS".', 'A risk is raised according to the rule and linked to the investigation.'),
], 'A failure of the trigger is not reported (KG-173).')
t('OQ-RISK-08', 'Risks are not physically deleted', ['RISK-011'], 'TEST ENVIRONMENT. A risk X.', [
    ('Delete X. Run `SELECT count(*) FROM "Risk" WHERE id = \'<X>\';`', '1 (row kept, marked deleted).'),
], GAP.format('KG-043') + ' The audit trail keeps a copy of the deleted row; confirm that.')

# ═════════════ INT ═════════════
t('OQ-INT-01', 'ERP interface key', ['INT-003'], 'Test environment with `ERP_API_KEY` set. REST client.', [
    ('Send `GET /api/integrations/erp/batch-status` without `X-Api-Key`.', 'HTTP 401.'),
    ('Send with a wrong key.', 'HTTP 401, code `API_KEY_INVALID`.'),
    ('Remove `ERP_API_KEY`, restart, send with the old key.', 'HTTP 404 (interface off).'),
])
t('OQ-INT-02', 'Goods receipt', ['INT-001', 'INT-004'], '`ERP_API_KEY` set. Product P exists (raw material) with an active supplier.', [
    ('Send `POST /api/integrations/erp/goods-receipt` for P with a batch number, goods receipt number and supplier.', 'Batch created in quarantine, source ERP.'),
    ('Send the identical message again.', 'No second batch; answer says not created.'),
    ('Send the same batch number with a different goods receipt number.', 'HTTP 409, `BATCH_EXISTS_OTHER_GRN`.'),
    ('Send for an unknown product code.', 'HTTP 404, `PRODUCT_NOT_FOUND`.'),
    ('Check the audit trail for the batch.', 'Creation attributed to a named interface actor (actor type INTEGRATION).'),
], 'Step 5 is expected to FAIL: no actor is recorded (KG-049).')
t('OQ-INT-03', 'Batch status query', ['INT-002'], 'The batch from OQ-INT-02.', [
    ('Send `GET /api/integrations/erp/batch-status` for the batch.', 'Batch number, status, stock status, goods receipt number, last update.'),
    ('Try a POST that would release or approve a batch through the interface.', 'No such function (404).'),
])
t('OQ-INT-04', 'Interface switched off with its module', ['LIC-004', 'INT-003'], 'Integrations module switched off or not licensed.', [
    ('Send a goods receipt with the correct key.', 'HTTP 403, `MODULE_DISABLED` or `MODULE_NOT_LICENSED`.'),
], DRAFT.format('KG-001'))

t('OQ-ACC-17', 'Single sign-on (OpenID Connect)', ['ACC-015', 'ATR-005'], 'Test environment configured with the customer identity provider (`SSO_OIDC_ISSUER`, `SSO_OIDC_CLIENT_ID`, `SSO_OIDC_REDIRECT_URI`). Identity-provider accounts: one whose e-mail equals TA-USER-A, one whose e-mail has no account in the application, one whose e-mail equals a deactivated user.', [
    ('Open the sign-in page.', 'A single sign-on button is shown.'),
    ('Sign in through the identity provider as TA-USER-A.', 'Signed in as TA-USER-A with the permissions held in the application. A sign-in event is in the audit trail.'),
    ('Sign in with the identity-provider account that has no application account.', 'Refused; no account is created.'),
    ('Sign in with the account of the deactivated user.', 'Refused.'),
    ('Set `SSO_PASSWORD_LOGIN=admins_only`, restart, and sign in with e-mail and password as TA-USER-A, then as TA-ADMIN.', 'TA-USER-A refused; TA-ADMIN accepted (emergency access).'),
    ('Deactivate TA-USER-A at the identity provider only, and use the still-open application session.', 'Record the behaviour: the application session continues until its timeout (see KG-013).'),
], DRAFT.format('KG-011'))
