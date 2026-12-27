# URS data. Status: I implemented, P partly, G in progress, N not implemented,
# C customer responsibility, S supplied but not verified.
# (module, number, requirement, status, gaps, fs_section, risk_id)
STATUS = {
    'I': 'Implemented',
    'P': 'Partly implemented',
    'G': 'In progress',
    'N': 'Not implemented',
    'C': 'Customer responsibility',
    'S': 'Supplied, not verified',
}

MODULE_TITLES = [
    ('ACC', 'Platform: access control'),
    ('ATR', 'Platform: audit trail'),
    ('ESG', 'Platform: electronic signature'),
    ('LIC', 'Platform: licensing and module toggles'),
    ('SEC', 'Platform: security'),
    ('BKP', 'Platform: backup and recovery'),
    ('QMS', 'Quality events (CAPA, Change Control, Deviation and other workflow types)'),
    ('AUD', 'Audit management'),
    ('DMS', 'Document management'),
    ('LMS', 'Training (LMS)'),
    ('LIMS', 'Laboratory (LIMS)'),
    ('CAL', 'Calibration'),
    ('RISK', 'Risk management'),
    ('INT', 'Integrations'),
]

U = []
def u(mod, n, text, status, gaps, fs, ra):
    U.append(dict(id=f'URS-{mod}-{n:03d}', mod=mod, text=text, status=status, gaps=gaps, fs=f'FS-{mod}-{fs}', ra=f'RA-{ra:02d}'))

# ── ACC ──
u('ACC', 1, 'Each user shall have an individual account identified by a unique e-mail address. An e-mail address or employee id shall not be reused for another person, including after the account is deactivated.', 'I', '', 1, 1)
u('ACC', 2, 'Access shall require sign-in with e-mail address and password. Passwords shall be stored only as a one-way hash.', 'I', '', 1, 1)
u('ACC', 3, 'A new password shall have at least 10 characters and contain an upper-case letter, a lower-case letter, a digit and a symbol.', 'I', '', 1, 1)
u('ACC', 4, 'An account shall be locked after a configurable number of consecutive wrong passwords (default 5) for a configurable time (default 15 minutes). A locked account shall refuse the correct password until the lock ends.', 'I', '', 1, 1)
u('ACC', 5, 'Password expiry shall be configurable. When a password is older than the configured age, sign-in shall be refused until the password is changed.', 'P', 'KG-014', 1, 1)
u('ACC', 6, 'A user shall be forced to change a password set by an administrator (new account or reset) at the next sign-in.', 'N', 'KG-014', 1, 1)
u('ACC', 7, 'Permissions shall be granted through roles, through departments and through per-user grant and deny entries. A per-user deny shall override every grant.', 'I', '', 2, 2)
u('ACC', 8, 'Every function that reads or changes GxP records shall check the user\'s permission on the server. A request without the permission shall be refused with HTTP 403 and shall change nothing.', 'P', 'KG-018', 2, 2)
u('ACC', 9, 'The user interface shall not show menus, tabs or pages for functions the user has no permission to use.', 'I', '', 2, 2)
u('ACC', 10, 'User accounts shall be deactivated, never deleted. A deactivated user shall not be able to sign in or continue to use an open session.', 'P', 'KG-013', 1, 1)
u('ACC', 11, 'A user without the "view all sites" permission shall see only the records of the site the user is assigned to.', 'P', 'KG-021', 3, 2)
u('ACC', 12, 'An administrator shall be able to list who holds a given permission and to export the access matrix for periodic access review.', 'P', 'KG-019', 4, 2)
u('ACC', 13, 'A session shall end after a configurable period without activity and after a configurable maximum length.', 'G', 'KG-013', 5, 3)
u('ACC', 14, 'Users shall be able to protect sign-in with a second factor (authenticator app, time-based one-time code). The organisation shall be able to make it mandatory.', 'G', 'KG-010', 5, 3)
u('ACC', 15, 'Sign-in through the company identity provider (SAML or OpenID Connect single sign-on).', 'G', 'KG-011', 5, 3)
u('ACC', 16, 'Self-registration shall be disabled unless the organisation switches it on. A self-registered account shall have no permissions until an administrator assigns a role.', 'I', '', 1, 1)
u('ACC', 17, 'Access to quality-event records shall be granted separately for each workflow type (for example CAPA without Change Control) and separately for read, create, update, delete and transition.', 'I', '', 2, 2)
u('ACC', 18, 'Signing out shall end the session on the server so that the session token can no longer be used.', 'N', 'KG-013', 1, 1)

# ── ATR ──
u('ATR', 1, 'Creation, change and deletion of GxP records and of configuration shall be recorded automatically in an audit trail with the record, the field, the old value and the new value.', 'P', 'KG-040', 1, 4)
u('ATR', 2, 'Each audit trail entry shall record who made the change (name, employee id, role and department at that time), when (server date and time with time zone), and from where (session id, IP address, request id).', 'I', '', 1, 4)
u('ATR', 3, 'Audit trail entries shall not be changeable or deletable by any user or by the application, including administrators.', 'I', '', 2, 5)
u('ATR', 4, 'Alteration or removal of audit trail entries made outside the application shall be detectable, and an authorised user shall be able to run the check and see the result.', 'P', 'KG-041', 2, 5)
u('ATR', 5, 'Security events shall be recorded: successful sign-in, failed sign-in (including the reason), account lock, password change, and changes to roles and permissions.', 'P', 'KG-020', 3, 6)
u('ATR', 6, 'Authorised users shall be able to view, filter and export the audit trail in a readable form. Each export shall itself be recorded.', 'I', '', 4, 6)
u('ATR', 7, 'The change history of a single record shall be viewable from the audit trail by record type and record id.', 'I', '', 4, 6)
u('ATR', 8, 'A periodic review of the audit trail shall be recordable per module and period, with the number of entries reviewed, the outcome and findings, signed electronically. A period shall not be reviewable twice.', 'P', 'KG-004, KG-038', 5, 6)
u('ATR', 9, 'Passwords, signature credentials, tokens and other secrets shall never be written to the audit trail.', 'I', '', 1, 4)
u('ATR', 10, 'A change to a GxP record after its first entry shall require a reason, and the reason shall be stored in the audit trail.', 'P', 'KG-044', 1, 4)
u('ATR', 11, 'If the audit trail entry for a change cannot be written, the user shall be told; a change shall not be left silently without its entry.', 'P', 'KG-045', 1, 4)
u('ATR', 12, 'Viewing of controlled documents and certificates of analysis shall be recorded.', 'P', 'KG-042', 4, 6)
u('ATR', 13, 'Actions performed by background jobs and interfaces shall be recorded under a named system actor, not under a person.', 'P', 'KG-049', 1, 4)

# ── ESG ──
u('ESG', 1, 'An electronic signature shall require the signer to enter a secret credential at the moment of signing. The signer shall always be the signed-in user.', 'P', 'KG-030, KG-031, KG-035', 1, 7)
u('ESG', 2, 'Each signature shall record the printed name of the signer, the date and time, and the meaning of the signature.', 'I', '', 1, 7)
u('ESG', 3, 'Signature records shall not be changeable or deletable by any user or by the application.', 'I', '', 2, 8)
u('ESG', 4, 'A signature shall be linked to the record it signs so that it cannot be removed, copied or transferred to another record, and so that a later change to the record is evident.', 'P', 'KG-033', 2, 8)
u('ESG', 5, 'A signature shall carry a reason of at least 10 characters where the signed step is a decision (release, reject, approve, close).', 'P', 'KG-037', 1, 7)
u('ESG', 6, 'A wrong signature credential shall refuse the step, shall leave the record unchanged, and shall be recorded as a security event.', 'P', 'KG-036', 1, 7)
u('ESG', 7, 'Steps that need a second person (review, approval, release, verification) shall refuse the person who performed the preceding step.', 'P', 'KG-039', 3, 9)
u('ESG', 8, 'Signed records shall show the signer, date and meaning on screen and on printed or exported copies.', 'P', 'KG-050', 4, 8)
u('ESG', 9, 'A signature and the change it authorises shall be saved together: either both are stored or neither.', 'N', 'KG-032', 1, 7)
u('ESG', 10, 'A signature shall be creatable only as part of a defined step by a user who is permitted to perform that step.', 'P', 'KG-034', 2, 8)

# ── LIC ──
u('LIC', 1, 'A module shall be usable only when it is licensed, its licence has not expired beyond the grace period, and it is switched on.', 'G', 'KG-001', 1, 10)
u('LIC', 2, 'A licence shall be a file signed by the supplier. The system shall verify it without an internet connection and shall refuse a file that has been altered.', 'G', 'KG-001', 2, 10)
u('LIC', 3, 'A licence shall be bound to one installation. A licence issued for another installation shall be refused.', 'G', 'KG-001', 2, 10)
u('LIC', 4, 'For a module that is not licensed or is switched off, the server shall refuse every request to the module, and the user interface shall hide the module.', 'G', 'KG-001, KG-005', 3, 10)
u('LIC', 5, 'A user with the module-management permission shall be able to switch a licensed module off and on. Each change shall require an electronic signature and a reason and shall be recorded in the audit trail.', 'G', 'KG-001, KG-002', 4, 10)
u('LIC', 6, 'Switching a module off shall delete no data. Switching it on again shall make all its records available as before.', 'G', 'KG-001', 4, 10)
u('LIC', 7, 'When a module licence has expired and the grace period is over, the module shall become read-only: records can be viewed and exported, but not created or changed.', 'G', 'KG-001', 3, 10)
u('LIC', 8, 'A sub-module shall never be more available than its parent module.', 'G', 'KG-001, KG-003', 1, 10)
u('LIC', 9, 'When the licensed number of active users or sites is reached, creating or reactivating a further user or creating a further site shall be refused. Existing users and sites shall not be affected.', 'G', 'KG-001', 2, 10)
u('LIC', 10, 'Installing a licence shall show what will change before it is applied, shall require an electronic signature and a reason, and shall keep a history of all installed licences.', 'G', 'KG-001, KG-002', 2, 10)
u('LIC', 11, 'Sign-in, user administration, the audit trail and the licence screen shall remain available when no licence is installed or all licences have expired.', 'G', 'KG-001, KG-004', 1, 10)
u('LIC', 12, 'Background jobs shall not create or change records of a module that is not fully available.', 'G', 'KG-001', 3, 10)
u('LIC', 13, 'Administrators shall be warned from 30 days before a module licence expires.', 'G', 'KG-001, KG-007', 2, 10)
u('LIC', 14, 'A function that links to another module shall behave in a defined way when that module is not available (do nothing, or refuse with a clear message).', 'G', 'KG-001, KG-003', 3, 10)

# ── SEC ──
u('SEC', 1, 'All traffic between browser and server shall be encrypted (TLS).', 'C', 'KG-060', 1, 11)
u('SEC', 2, 'The server shall send standard security headers and shall accept browser requests only from the configured web address.', 'P', 'KG-061', 1, 11)
u('SEC', 3, 'Sign-in and the whole API shall be rate limited.', 'G', 'KG-012', 2, 11)
u('SEC', 4, 'Secrets (database password, token signing key, interface keys) shall be supplied through configuration, not stored in the software. The server shall not start with missing or malformed mandatory configuration.', 'P', 'KG-016', 1, 11)
u('SEC', 5, 'The server shall write structured logs that contain no passwords or tokens, and shall provide liveness and readiness checks.', 'G', 'KG-062', 2, 11)
u('SEC', 6, 'Input to every API function shall be validated; invalid input shall be refused without changing data.', 'I', '', 1, 11)
u('SEC', 7, 'Public verification pages (certificate of analysis, training certificate, calibration label) shall show only the data needed to verify the item.', 'P', 'KG-063', 3, 11)
u('SEC', 8, 'An independent penetration test shall have been performed and its findings resolved.', 'N', 'KG-070', 4, 11)
u('SEC', 9, 'Performance shall have been demonstrated with realistic data volumes and user numbers.', 'N', 'KG-071', 4, 11)
u('SEC', 10, 'Server clocks shall be synchronised to a reliable time source.', 'C', '', 1, 11)

# ── BKP ──
u('BKP', 1, 'The complete database, which contains all records, the audit trail, signatures and all uploaded files, shall be backed up on a schedule.', 'S', 'KG-080', 1, 12)
u('BKP', 2, 'Each backup shall have a checksum, and the checksum shall be verified before a restore.', 'S', 'KG-080', 1, 12)
u('BKP', 3, 'Backups shall be kept for a configurable retention period and removed after it.', 'S', 'KG-080', 1, 12)
u('BKP', 4, 'A written restore procedure shall exist and shall be tested periodically with recorded evidence.', 'C', 'KG-080', 1, 12)
u('BKP', 5, 'Recovery time and recovery point objectives shall be defined and shown to be met.', 'C', 'KG-080', 1, 12)
u('BKP', 6, 'After a restore the audit trail shall be complete to the time of the backup and its integrity check shall pass.', 'S', 'KG-080', 1, 12)
u('BKP', 7, 'A backup shall be taken before each software upgrade.', 'P', 'KG-081', 1, 12)

# ── QMS ──
u('QMS', 1, 'The organisation shall be able to configure workflow types (CAPA, Change Control, Deviation and others), each with stages, actions per stage, transitions and the roles or users allowed to perform each action.', 'P', 'KG-100', 1, 13)
u('QMS', 2, 'Workflows shall be versioned. A record already in progress shall continue on the workflow version it was raised on; new records shall use the latest version.', 'I', '', 1, 13)
u('QMS', 3, 'A changed workflow shall be reviewed and approved before it becomes effective.', 'N', 'KG-101', 1, 13)
u('QMS', 4, 'A record shall be raised only on an active workflow and shall receive a unique sequential number.', 'I', '', 2, 14)
u('QMS', 5, 'A stage action shall be performable only by the roles or users configured for it.', 'I', '', 2, 14)
u('QMS', 6, 'A stage action shall be refused while a form that is required at that stage has not been submitted.', 'I', '', 2, 14)
u('QMS', 7, 'Approval policies shall be definable per stage action (single approver, any of, a required number, sequential). The creator of a record shall not approve it unless the policy explicitly allows it.', 'P', 'KG-102', 3, 15)
u('QMS', 8, 'Approvals and closing transitions of quality-event records shall be signed electronically.', 'N', 'KG-030', 3, 15)
u('QMS', 9, 'Rejecting a record or an approval shall require a reason.', 'N', 'KG-103', 3, 15)
u('QMS', 10, 'A record shall be placeable on hold with a mandatory reason and resumable; while on hold no stage action shall be possible.', 'I', '', 2, 14)
u('QMS', 11, 'Due times shall be definable per stage using a business calendar; warning thresholds and breaches shall be detected.', 'P', 'KG-104, KG-105', 4, 16)
u('QMS', 12, 'An extension of a due time shall be requested with a reason and decided by a different person.', 'P', 'KG-106', 4, 16)
u('QMS', 13, 'Overdue records shall be escalated according to an escalation matrix, and the new assignee shall be notified in the application.', 'P', 'KG-105', 4, 16)
u('QMS', 14, 'Users shall be notified by e-mail of assignments, approvals and overdue records.', 'N', 'KG-107', 4, 16)
u('QMS', 15, 'Each record shall show a time line of every action performed on it, with user and time.', 'I', '', 2, 14)
u('QMS', 16, 'Records shall not be physically deleted; a deleted record shall remain in the database marked as deleted with user and time.', 'I', '', 2, 14)
u('QMS', 17, 'A closed or rejected record shall not be editable.', 'N', 'KG-108', 2, 14)
u('QMS', 18, 'A child record (for example a CAPA from a deviation or from a finding) shall be raisable from a parent record and shall stay linked to it.', 'I', '', 2, 14)
u('QMS', 19, 'Forms shall be configurable and attachable to stages. Submitted forms shall be retained with the record.', 'P', 'KG-109', 5, 17)
u('QMS', 20, 'A stage action shall be blockable while a linked risk is at an unacceptable level.', 'I', '', 2, 14)

# ── AUD ──
u('AUD', 1, 'An audit shall be planned in an audit register with scope, auditor and approver, and shall pass through draft, pending approval, and approved or rejected. Rejection shall require a reason.', 'I', '', 1, 18)
u('AUD', 2, 'Only the approver named on the register shall be able to approve or reject it.', 'P', 'KG-039', 1, 18)
u('AUD', 3, 'Approval shall create an audit programme that can be started and completed, with a summary and score on completion.', 'I', '', 2, 18)
u('AUD', 4, 'Findings shall be recorded against a programme with severity; findings shall not be added to a completed or cancelled programme.', 'P', 'KG-110', 2, 19)
u('AUD', 5, 'A finding (other than an observation) shall be promotable to a non-conformance, and a CAPA shall be raisable from it and stay linked.', 'P', 'KG-111', 2, 19)
u('AUD', 6, 'A CAPA shall be closable only after effectiveness verification by an authorised person, signed electronically.', 'N', 'KG-112', 2, 19)
u('AUD', 7, 'Recurring audits shall be generated from schedule rules as draft registers.', 'P', 'KG-105', 3, 18)
u('AUD', 8, 'An audit report shall be producible showing register, programme, findings, non-conformances, CAPAs and signatures.', 'I', '', 3, 18)
u('AUD', 9, 'Standards, clauses, audit types and focus areas shall be maintainable as master data.', 'I', '', 3, 18)
u('AUD', 10, 'Creation, change, submission and deletion of audit registers and CAPAs shall be recorded in the audit trail.', 'P', 'KG-040', 1, 18)

# ── DMS ──
u('DMS', 1, 'A controlled document shall be created with a unique document number, type, title and owner.', 'I', '', 1, 20)
u('DMS', 2, 'A document shall pass through draft, in review, effective and retired. A reviewer shall be able to return it to draft with a mandatory reason.', 'I', '', 1, 20)
u('DMS', 3, 'Making a document effective shall require approval with an electronic signature.', 'P', 'KG-120', 1, 20)
u('DMS', 4, 'An effective version shall be locked. A revision shall create a new version; all earlier versions shall be retained and viewable.', 'P', 'KG-121', 1, 20)
u('DMS', 5, 'The content of a document shall not be changeable while it is in review.', 'N', 'KG-122', 1, 20)
u('DMS', 6, 'The author of a document shall not be its approver.', 'N', 'KG-039', 1, 20)
u('DMS', 7, 'Each effective document shall have a periodic review date. Overdue reviews shall be flagged, and a completed review shall be recorded.', 'P', 'KG-105, KG-123', 2, 21)
u('DMS', 8, 'Users shall be assignable to read an effective document and shall acknowledge that they have read and understood it.', 'P', 'KG-124', 3, 21)
u('DMS', 9, 'Opening a document shall be recorded with user and time.', 'P', 'KG-042', 4, 21)
u('DMS', 10, 'Printed copies shall be identified as controlled or uncontrolled, with a watermark and print record.', 'N', 'KG-125', 4, 21)
u('DMS', 11, 'Only a draft document shall be deletable, and deletion shall keep the record marked as deleted.', 'I', '', 1, 20)
u('DMS', 12, 'Retiring a document shall require a reason and an electronic signature.', 'N', 'KG-126', 1, 20)

# ── LMS ──
u('LMS', 1, 'Courses shall be buildable from modules and lessons with content (video, slides, PDF, images, text, links, references to controlled documents).', 'P', 'KG-130', 1, 22)
u('LMS', 2, 'A course shall pass through draft, in review, published and retired. Publishing shall require an electronic signature.', 'P', 'KG-131', 1, 22)
u('LMS', 3, 'A published course shall not be editable; a change shall require a new version.', 'P', 'KG-132', 1, 22)
u('LMS', 4, 'Courses shall be assignable to users, roles, departments and sites. A training matrix shall assign required courses by role, department, site or job function, including automatically when a user joins or changes role.', 'I', '', 2, 22)
u('LMS', 5, 'Exams shall support single-choice, multiple-choice, true/false and written questions, a pass mark, a maximum number of attempts, random selection and order of questions, and a time limit.', 'P', 'KG-133', 3, 23)
u('LMS', 6, 'Submission of an exam shall be signed electronically where the exam is configured to require it.', 'P', 'KG-032', 3, 23)
u('LMS', 7, 'Passing the final exam shall issue a certificate with a unique serial number and expiry date. A certificate shall be verifiable by a third party without an account.', 'I', '', 3, 23)
u('LMS', 8, 'Training shall be re-assigned automatically when its validity ends.', 'P', 'KG-134', 2, 22)
u('LMS', 9, 'Overdue training shall be identified and reported, and the user and manager notified.', 'P', 'KG-134', 2, 22)
u('LMS', 10, 'Compliance reports, a per-user transcript and a CSV export of enrolments shall be available to authorised users.', 'I', '', 4, 23)
u('LMS', 11, 'Acknowledging a controlled document shall complete the linked document-acknowledgement training.', 'P', 'KG-135', 2, 22)
u('LMS', 12, 'Classroom sessions shall be schedulable and attendance recordable.', 'N', 'KG-136', 1, 22)
u('LMS', 13, 'Written answers shall be graded by an authorised person other than the learner, and the grade shall be recorded.', 'P', 'KG-039', 3, 23)

# ── LIMS ──
u('LIMS', 1, 'Master data shall be maintainable: products and materials, analytes, units, sampling points, customers, suppliers, laboratories, equipment and storage locations.', 'I', '', 1, 24)
u('LIMS', 2, 'Test methods shall carry an approval status and a validation status with expiry, and shall be approved by an authorised second person.', 'P', 'KG-140', 1, 24)
u('LIMS', 3, 'Only an approved test definition shall be assignable to a sample.', 'P', 'KG-141', 1, 24)
u('LIMS', 4, 'Specifications shall be versioned. Approval shall supersede the previous approved version; an approved version shall not be editable; a revision shall create a new draft version.', 'P', 'KG-142', 1, 24)
u('LIMS', 5, 'A sample shall be registered with a unique sample number and analytical reference number, linked to product and batch, with the number of containers to sample calculated from the sampling plan.', 'I', '', 2, 25)
u('LIMS', 6, 'Receipt of a sample in the laboratory shall be recorded against a checklist; a sample with a failed check shall not be accepted.', 'I', '', 2, 25)
u('LIMS', 7, 'Chain of custody shall be recorded as entries that cannot be edited or removed; aliquots shall be traceable to the parent sample.', 'I', '', 2, 25)
u('LIMS', 8, 'When tests are assigned, the limits of the current approved specification shall be copied to the test. A sample shall not be testable without an approved specification.', 'P', 'KG-143', 3, 26)
u('LIMS', 9, 'A test shall not start, and results shall not be entered, when the method is not approved or its validation has expired, the analyst is not authorised for the method, or the instrument is out of service or overdue for calibration.', 'P', 'KG-144', 3, 26)
u('LIMS', 10, 'Each numeric result shall be evaluated automatically against the specification as pass, out of trend or out of specification, after rounding to the specified number of decimals.', 'P', 'KG-145', 3, 26)
u('LIMS', 11, 'Changing an entered result shall require a reason of at least 10 characters, and the previous value shall be retained with the user and time.', 'I', '', 3, 26)
u('LIMS', 12, 'Where an approved calculation is bound to a method, the result shall be obtained through the calculation and not typed in; the inputs, formula version and unrounded value shall be retained.', 'I', '', 3, 26)
u('LIMS', 13, 'Calculation formulas shall be versioned and approved with an electronic signature by a person other than the author before use.', 'P', 'KG-146', 3, 26)
u('LIMS', 14, 'Completed tests shall be reviewed by a second person with an electronic signature. The reviewer shall not be the analyst. A test run on an instrument shall not be approved without attached raw data.', 'P', 'KG-147', 3, 27)
u('LIMS', 15, 'A sample shall be released or rejected only with an electronic signature, and released only when all tests are reviewed, no result is out of specification and no investigation is open.', 'P', 'KG-148', 4, 27)
u('LIMS', 16, 'An out-of-specification or out-of-trend result shall open an investigation automatically. The investigation shall follow phases with a checklist and shall be closed with a classification and an electronic signature.', 'P', 'KG-149', 4, 28)
u('LIMS', 17, 'A CAPA shall be raisable from an investigation and stay linked to it.', 'I', '', 4, 28)
u('LIMS', 18, 'Quality-control results shall be charted against target mean and standard deviation and evaluated with control rules.', 'P', 'KG-150', 5, 29)
u('LIMS', 19, 'Stability studies shall have a protocol approved by a second person with an electronic signature, a pull schedule generated from conditions and time points, pulls recorded within a window, chamber excursions recorded and closed, and a trend report.', 'I', '', 5, 29)
u('LIMS', 20, 'A certificate of analysis shall be generated from reviewed results, issued with an electronic signature by a person other than its creator, revocable with a signature, and verifiable by a third party. A certificate shall not be issued for a sample with an out-of-specification result or an open investigation.', 'P', 'KG-151', 6, 30)
u('LIMS', 21, 'Batches shall be registered with checks on dates, shelf life, supplier status and duplicates, and shall start in quarantine.', 'I', '', 6, 31)
u('LIMS', 22, 'A batch shall receive a quality-control usage decision and a quality-assurance release by two different persons, each with an electronic signature, and only when the batch is ready (tests reviewed, no open investigation, certificate issued, components approved, in date).', 'I', '', 6, 31)
u('LIMS', 23, 'Retained samples shall be recorded with quantity, location and retention date; withdrawals shall be recorded; destruction shall be allowed only after the retention date and shall be signed by the destroyer and a witness.', 'I', '', 6, 31)
u('LIMS', 24, 'Reagents, reference standards, working standards, solutions and columns shall be managed with quarantine, release by a second person, expiry and stock; an expired or unreleased item shall not be usable in a test.', 'P', 'KG-152', 7, 32)
u('LIMS', 25, 'Analysts shall be authorised per method for a limited period by another person, with an electronic signature; authorisation shall be revocable.', 'I', '', 7, 32)
u('LIMS', 26, 'Environmental and water monitoring results shall be recorded against sampling points and evaluated against alert and action limits; an action-level result shall open an excursion; media fills shall be recorded and evaluated.', 'P', 'KG-153', 8, 33)
u('LIMS', 27, 'Each instrument shall have a logbook whose entries cannot be edited or deleted; use in a test shall be logged automatically.', 'I', '', 8, 33)
u('LIMS', 28, 'Raw data files shall be attachable to records with a checksum; a file shall be withdrawable with a reason but never deleted; files of an approved test shall be locked.', 'P', 'KG-154', 8, 33)
u('LIMS', 29, 'Reports shall be available: analytical record per sample, product quality review with capability indices, turnaround time and workload.', 'I', '', 8, 33)
u('LIMS', 30, 'Results shall be importable directly from laboratory instruments or instrument data systems.', 'G', 'KG-155', 8, 34)
u('LIMS', 31, 'Laboratory equipment shall carry a calibration record and due date; a failed calibration shall take the equipment out of service.', 'P', 'KG-156', 8, 33)

# ── CAL ──
u('CAL', 1, 'Instruments shall be registered with a unique code, category, criticality, location and serial number.', 'I', '', 1, 35)
u('CAL', 2, 'Each instrument shall have one active calibration plan with calibration points, tolerances and interval. A changed plan shall be a new version.', 'I', '', 1, 35)
u('CAL', 3, 'A calibration shall pass through scheduled, in progress, submitted, reviewed and approved. Approval shall not be possible without review.', 'P', 'KG-160', 2, 35)
u('CAL', 4, 'The system shall calculate the error and the pass or fail result of each point and of the calibration from the readings entered; as-found readings shall be mandatory for every point.', 'I', '', 2, 35)
u('CAL', 5, 'On approval the next due date shall be calculated from the plan interval. Instruments shall be shown as due soon or overdue.', 'P', 'KG-105', 2, 35)
u('CAL', 6, 'A failed or conditional calibration shall require an out-of-tolerance impact assessment, with disposition and justification, approved by quality assurance, before the calibration can be approved.', 'P', 'KG-161', 3, 36)
u('CAL', 7, 'A failed calibration shall take the instrument out of service. Return to service shall require a later passing calibration or in-use check.', 'I', '', 3, 36)
u('CAL', 8, 'An instrument that is overdue or out of service shall be blocked from use in other modules.', 'N', 'KG-162', 3, 36)
u('CAL', 9, 'In-use verification checks shall be recordable per instrument with a result calculated by the system; a failed check shall take the instrument out of service where configured.', 'I', '', 4, 35)
u('CAL', 10, 'Reference standards used in a calibration shall be recorded, and a standard that is not valid at the time of use shall prevent submission.', 'I', '', 2, 35)
u('CAL', 11, 'Performing, reviewing and approving a calibration shall be signed electronically by different persons.', 'N', 'KG-031, KG-039', 2, 37)
u('CAL', 12, 'A calibration certificate and an instrument label with a verification code shall be producible; the label shall be verifiable by scanning.', 'P', 'KG-163', 4, 37)
u('CAL', 13, 'Measurement system analysis (gauge repeatability and reproducibility) shall be recordable and calculated by the system.', 'P', 'KG-164', 4, 35)
u('CAL', 14, 'Calibration service providers and their accreditation shall be maintainable.', 'I', '', 1, 35)
u('CAL', 15, 'Periodic calibrations shall be scheduled automatically ahead of the due date.', 'P', 'KG-105', 2, 35)
u('CAL', 16, 'A deviation, CAPA or risk shall be raisable from an out-of-tolerance assessment and stay linked.', 'P', 'KG-165', 3, 36)

# ── RISK ──
u('RISK', 1, 'Risk frameworks shall be configurable: factors, rating levels, score formula, risk levels and matrix.', 'I', '', 1, 38)
u('RISK', 2, 'Risks shall be recorded in registers with unique numbers, category and owner.', 'I', '', 1, 38)
u('RISK', 3, 'The risk score and risk level shall be calculated by the system from the ratings according to the framework.', 'I', '', 1, 38)
u('RISK', 4, 'Risk assessments shall be recordable line by line and approved with an electronic signature by a person other than the author.', 'P', 'KG-039', 2, 39)
u('RISK', 5, 'Risk controls shall be recordable and their effectiveness verified by an authorised person with an electronic signature.', 'P', 'KG-170', 2, 39)
u('RISK', 6, 'Residual risk shall be accepted only with a justification and an electronic signature, and with second-person approval where the risk level requires it.', 'P', 'KG-171', 2, 39)
u('RISK', 7, 'Periodic risk reviews shall be scheduled from the risk level and recorded with an outcome.', 'I', '', 2, 39)
u('RISK', 8, 'Issue of a certificate of analysis, approval of a change and release of a batch shall be blockable while a linked risk is unacceptable; an override shall require a specific permission, a reason and an electronic signature.', 'P', 'KG-172', 3, 40)
u('RISK', 9, 'Risks shall be raisable from events in other modules according to trigger rules.', 'P', 'KG-173', 3, 40)
u('RISK', 10, 'A heat map and risk analytics shall be available.', 'I', '', 3, 38)
u('RISK', 11, 'Risks and risk controls shall not be physically deletable.', 'N', 'KG-043', 1, 38)

# ── INT ──
u('INT', 1, 'An ERP system shall be able to report a goods receipt, which creates a quarantined batch. Repeating the same message shall not create a second batch.', 'I', '', 1, 41)
u('INT', 2, 'An ERP system shall be able to query the status of a batch.', 'I', '', 1, 41)
u('INT', 3, 'The ERP interface shall require a secret key and shall be switched off when no key is configured.', 'I', '', 1, 41)
u('INT', 4, 'Records created through an interface shall be attributed to that interface in the audit trail.', 'P', 'KG-049', 1, 41)
u('INT', 5, 'Connectors to laboratory instruments and outgoing notifications to other systems (webhooks) shall be available.', 'G', 'KG-155', 1, 34)
