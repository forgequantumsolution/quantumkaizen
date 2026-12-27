# Validation Plan

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 04 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by | ____________________ Date: __________ |
| Reviewed by (system owner) | ____________________ Date: __________ |
| Approved by (QA) | ____________________ Date: __________ |

This is a template. Text in square brackets, and every blank, is for the customer to complete. The plan becomes valid only when approved under the customer's quality system.

## 1. Purpose

To define how [customer name] will validate Quantum Kaizen for its intended use at [site(s)], what will be produced, who is responsible, and the criteria for releasing the system for GxP use.

## 2. System description

Quantum Kaizen is a web-based quality platform: a browser application, an API server, a background worker, a PostgreSQL database and Redis. All records, the audit trail, electronic signatures and uploaded files are held in the database. A fuller description is in 02-functional-specification.md, chapter 2.

| Item | Value |
|---|---|
| Software release to be validated | [version, commit id, image digests from the release notes] |
| Hosting | [customer data centre / named hosting provider] |
| Environments | [development] / validation / production |
| Number of users, sites | [ ] |

## 3. Scope

### 3.1 Modules in scope

Mark each module as in scope or not used. A module not used is switched off or not licensed, and its OQ section is not executed.

| Module | In scope (yes / no) | Intended use at the customer | GxP records held |
|---|---|---|---|
| Platform (access control, audit trail, electronic signature, licensing, security, backup) | yes (always) | | Audit trail, signatures, user and role records |
| Quality events: CAPA | | | |
| Quality events: Change Control | | | |
| Quality events: Deviation | | | |
| Quality events: other workflow types [list] | | | |
| Audit management | | | |
| Document management | | | |
| Training | | | |
| Laboratory | | | |
| Calibration | | | |
| Risk management | | | |
| ERP interface | | | |

### 3.2 Out of scope

- Qualification of infrastructure (servers, network, database service, identity provider). Covered by [customer infrastructure qualification reference].
- Functions marked "In progress" in the URS that are not part of the release being validated: [list].
- Functions the customer has decided not to use because of a known gap: [list with KG numbers].
- Migration of legacy data: [covered by separate plan / not applicable].

## 4. Regulations and guidance

[Delete what does not apply.] 21 CFR Part 11; 21 CFR Parts 210, 211; EU GMP Volume 4, Annex 11 and Chapter 4; Schedule M (India); ICH Q9, Q10; PIC/S PI 011 and PI 041; MHRA GxP Data Integrity Guidance; ISPE GAMP 5 (second edition); [customer SOPs for computerised system validation].

## 5. Software category and approach

Classification and its reasoning are in README.md, section 3: infrastructure category 1; delivered modules category 4; customer-built workflows and forms category 4 with rigour approaching 5.

The approach is risk-based. Depth of testing follows the priority in 03-risk-assessment.md. Because the supplier has no released version history, little automated testing and no supplier test report, this plan does **not** reduce testing by relying on supplier evidence. [State the outcome of the supplier assessment and whether it changes this.]

## 6. Roles and responsibilities

| Role | Name | Responsibilities |
|---|---|---|
| System owner | | Owns the system; approves the plan and the report; ensures procedures and training |
| Process owner(s) | | Define requirements per module; approve URS; execute or witness PQ |
| Quality assurance | | Approves all validation documents; approves deviations; releases the system for use |
| Validation (CSV) lead | | Maintains this plan; coordinates execution; writes the report |
| IT / infrastructure | | Installs and operates environments; executes IQ; backup and restore |
| Testers | | Execute OQ and PQ; trained in good documentation practice and in this plan |
| Supplier (Quantum Kaizen) | | Provides the release, release notes, this package, licence files; answers deviations that are software defects; does not approve customer documents |

No person approves their own work. Testers are not the people who configured the function under test, where staffing allows; exceptions are recorded.

## 7. Deliverables

| Deliverable | Source | Customer action | Reference no. |
|---|---|---|---|
| Supplier assessment report | Customer | Write | |
| User requirements specification | Template 01 | Adapt, approve | |
| Functional specification | Template 02 | Review, accept | |
| Configuration specification (roles, access matrix, workflows, forms, master data, module switches, server settings) | Customer | Write, approve | |
| Functional risk assessment | Template 03 | Review, adapt, approve | |
| Validation plan | This template | Complete, approve | |
| IQ protocol and executed record | Template 05 | Approve, execute for each environment | |
| OQ protocol and executed record | Template 06 | Approve, execute | |
| PQ protocol and executed record | Template 07 | Complete, approve, execute | |
| Traceability matrix | Template 08 | Update with results | |
| Part 11 / Annex 11 assessment | Template 09 | Review, complete the customer-responsibility clauses | |
| Known-gap decisions (residual risk) | KNOWN-GAPS.md and 03, section 4 | Decide, approve | |
| SOPs (see section 9) | Customer | Write, approve, train | |
| Training records | Customer | Keep | |
| Validation report | Customer | Write, approve | |

## 8. Environments and test conduct

- OQ is executed in a validation environment with its own database, installed from the same release as production and qualified by IQ. Tests marked TEST ENVIRONMENT or VALIDATION ENVIRONMENT are never run on production.
- Production receives its own IQ. PQ is executed on production before go-live [or on a validation environment proven to have identical configuration; state which].
- Test data is created for the purpose. Demonstration data shipped with the software is not used and must not be present (IQ-12).
- Test accounts are individual, as described in 06, section 5.
- Good documentation practice applies: contemporaneous entries, actual results written out, evidence attached, corrections by single line with initials, date and reason.
- A test step fails when the actual result differs from the expected result. Every failure is a deviation.

### 8.1 Deviations

| Class | Definition | Handling |
|---|---|---|
| Critical | Affects patient safety, product quality or data integrity and has no workaround | Must be corrected and retested before release |
| Major | Affects a GxP function but an approved procedural control exists | Documented control, QA approval, planned correction |
| Minor | No effect on GxP function (wording, layout) | Recorded; corrected at the next opportunity |

Tests that are expected to fail because of a known gap are handled the same way: the deviation is raised, classified, and resolved by the decision recorded for that gap.

### 8.2 Retest and regression

After a software correction, the failed test and the tests of the same risk item (03, section 3) are repeated on the new version, and IQ-02 and IQ-03 are repeated.

## 9. Procedures required before release

| Procedure | Covers | SOP no. |
|---|---|---|
| User access management | Request, approval, creation, change, deactivation; identity check; periodic access review (the system has no review record, KG-019); control of the SUPER_ADMIN role | |
| Passwords and electronic signatures | Rules, confidentiality, signature declaration, action on compromise; forced change after reset is procedural (KG-014) | |
| Audit-trail review | Frequency per module, what is reviewed, running the integrity check (KG-041), recording the review | |
| Backup and restore | Schedule, off-site copy, restore test, evidence (docs/operations/backup-and-restore.md) | |
| Change control | Software upgrades and configuration changes, including workflow changes, which take effect at once in the system (KG-101), and module switches | |
| Incident and deviation handling | System incidents, security incidents, supplier contact | |
| Business continuity | Paper or alternative process while the system is unavailable; reconciliation afterwards | |
| Periodic evaluation | See section 12 | |
| System administration | Monitoring of the worker process (KG-105), licences and their expiry, server settings | |
| Procedural controls for accepted gaps | One entry per accepted known gap | |

## 10. Acceptance criteria and validation report

The system is released for GxP use when:

1. All deliverables of section 7 are approved.
2. IQ, OQ and PQ are executed and reviewed.
3. No critical deviation is open. Every major deviation has an approved procedural control and a planned correction.
4. Every known gap that touches a function in scope has a documented, QA-approved decision.
5. Procedures of section 9 are effective and users are trained.
6. A restore of a backup has been tested successfully (OQ-BKP-02 or PQ-11).
7. The validation report is approved by the system owner and QA.

The validation report states: the release validated; the documents produced with their numbers; a summary of IQ, OQ and PQ results; every deviation with class and resolution; the residual risks accepted and by whom; the functions excluded from use; conditions and restrictions of use; and the statement of release.

## 11. Schedule

| Activity | Planned start | Planned end | Owner |
|---|---|---|---|
| Supplier assessment | | | |
| URS and risk assessment approved | | | |
| Configuration specified and built | | | |
| IQ validation environment | | | |
| OQ | | | |
| SOPs and training | | | |
| IQ production | | | |
| PQ | | | |
| Validation report and release | | | |

## 12. Maintaining the validated state

| Activity | Frequency | Record |
|---|---|---|
| Change control for every software upgrade (docs/operations/release-and-upgrade.md) and configuration change, with impact assessment and regression test | Each change | Change record |
| Audit-trail review, including the integrity check | [per SOP] | Review record |
| Access review | [at least yearly] | Review record |
| Restore test | [at least yearly, and after a change of backup method or database version] | Evidence form |
| Review of incidents and deviations | [per SOP] | |
| Periodic evaluation: changes since last evaluation, incidents, open deviations, audit-trail and access review results, restore test results, performance, security patches and vulnerabilities, supplier status, continued suitability of procedures, validation status | [1 to 3 years by risk] | Periodic evaluation report |
| Licence expiry check | [monthly] | Administration log |

## 13. Retirement

When the system is retired, records must stay readable for their retention period. The software has no archive or bulk export function (KG-051). The retirement plan must provide for keeping a restorable database with a working copy of the software, or for exporting the records to a readable form, with verification.
