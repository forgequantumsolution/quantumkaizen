# Quantum Kaizen Validation Package

Status: draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed.

## 1. What this package is

A set of supplier documents that a regulated customer can use as the starting point for validating Quantum Kaizen under their own quality system. It is written for the customer's QA, computerised system validation (CSV) and IT teams.

**What it is not:**

- It is not evidence that the software has been validated. No protocol in this package has been executed, by the supplier or by anyone else.
- It is not a certificate of compliance with 21 CFR Part 11 or EU GMP Annex 11.
- It does not replace the customer's validation. Under GxP rules the regulated user is responsible for validating the system for its intended use.

Every statement about what the software does was written from a reading of the source code. Where a function is missing, partial or unfinished, the documents say so. The full list is in [KNOWN-GAPS.md](KNOWN-GAPS.md). Read that file first.

## 2. Contents

| No. | File | Content | Who uses it |
|---|---|---|---|
| | [KNOWN-GAPS.md](KNOWN-GAPS.md) | What is not implemented, partly implemented or not verified. 110 items with the file where each can be seen. | Everyone, first |
| 01 | [01-user-requirements-specification.md](01-user-requirements-specification.md) | 190 numbered requirements (platform and each module), each with its status in the code | QA, process owners |
| 02 | [02-functional-specification.md](02-functional-specification.md) | How each requirement is met: module, screen, server behaviour, limits | QA, CSV |
| 03 | [03-risk-assessment.md](03-risk-assessment.md) | Functional risk assessment: 41 functions rated for GxP impact, severity, probability and detectability, giving the testing rigour | QA, CSV |
| 04 | [04-validation-plan.md](04-validation-plan.md) | Validation plan template: scope, approach, roles, deliverables, acceptance criteria | CSV lead |
| 05 | [05-iq-protocol.md](05-iq-protocol.md) | Installation qualification: 15 test cases | IT, CSV |
| 06 | [06-oq-protocol.md](06-oq-protocol.md) | Operational qualification: 150 test cases, 535 steps | CSV, testers |
| 07 | [07-pq-protocol.md](07-pq-protocol.md) | Performance qualification: 13 scenario frames for the customer to complete | Process owners |
| 08 | [08-traceability-matrix.md](08-traceability-matrix.md) | Requirement → functional specification → risk → test case | QA, CSV |
| 09 | [09-part11-annex11-assessment.md](09-part11-annex11-assessment.md) | Clause-by-clause assessment against 21 CFR Part 11 and EU GMP Annex 11 | QA |

Related operating documents:

| File | Content |
|---|---|
| [../operations/backup-and-restore.md](../operations/backup-and-restore.md) | Backup scope, schedule, restore procedure, restore test and evidence form |
| [../operations/release-and-upgrade.md](../operations/release-and-upgrade.md) | Versioning, change log, upgrade and rollback, what the customer needs for change control |
| [../../CHANGELOG.md](../../CHANGELOG.md) | Change log |
| `scripts/backup.sh`, `scripts/restore.sh` | Backup and restore scripts (delivered untested, KG-080) |

Documents 01, 03, 05, 06, 07, 08 and KNOWN-GAPS.md share numbering: `URS-<area>-nnn` for requirements, `FS-<area>-n` for specification sections, `RA-nn` for risk items, `IQ-nn`, `OQ-<area>-nn`, `PQ-nn` for tests and `KG-nnn` for known gaps.

## 3. Software category (GAMP 5) and what follows from it

The supplier's proposed classification, for the customer to confirm:

| Part of the system | GAMP 5 software category | Reasoning |
|---|---|---|
| Operating system, PostgreSQL, Node.js, Redis, container runtime, web server or proxy | 1 (infrastructure software) | Established, commercially available layered software. Qualified by recording version and correct installation (IQ). |
| Quantum Kaizen modules used as delivered: document management, training, laboratory, calibration, risk, audit management, platform functions | 4 (configured product) | A product whose behaviour the customer sets through configuration: roles and access matrix, master data, specifications, plans, frameworks, module switches. The customer does not change code. |
| Quality-event workflows and forms built by the customer in the workflow and form builders | 4, with rigour approaching 5 | The workflow (stages, actions, approvers, due times, required forms) is designed by the customer. It is configuration in the technical sense, but it defines a business process that did not exist before, so each workflow needs its own specification and its own testing, like bespoke work. |
| Customer-specific code changes, interfaces written for one customer, data migration scripts | 5 (custom application) | Not part of the product. Needs full life-cycle validation by whoever writes them. None is included in this package. |

**A qualification of this classification.** Category 4 normally lets a customer rely on the supplier's development and testing and concentrate their own effort on configuration. That reliance needs a mature product: released versions, a supplier quality system, supplier test evidence. At the time of writing Quantum Kaizen has none of these in a form a customer can audit: there is no versioned release (KG-074), automated tests cover little of the GxP behaviour (KG-072), and no supplier test report exists (KG-073). The risk assessment (03) therefore rates probability of failure higher than is usual for a category 4 product, and the OQ (06) tests standard functions in more depth than a mature category 4 product would need. The customer should not reduce that testing on the basis of the category alone. A supplier audit is recommended before the validation plan is approved.

## 4. How a customer uses the package

1. **Read KNOWN-GAPS.md.** Decide whether the gaps in the modules you intend to use are acceptable with procedural controls. If a gap is not acceptable, agree a fix and a release with the supplier before going further.
2. **Assess the supplier** (audit or questionnaire). The facts you will need are in KNOWN-GAPS.md, section F, and in the assessment of Annex 11 clauses 3 and 4.5 in document 09.
3. **Fix the scope.** Decide which modules you license and use. Remove the others from documents 01, 06 and 07.
4. **Make the URS yours.** Review document 01 against your processes and SOPs. Delete, change and add requirements. Approve it under your document control.
5. **Review the risk assessment** (03) with process owners. Change ratings where your use differs. Record your decision for each known gap in its residual-risk table.
6. **Complete the validation plan** (04): names, environments, schedule, acceptance criteria.
7. **Obtain a released version.** Validation must be executed on a defined release with a version number, release notes and build identifiers, not on a development copy. Items marked "In progress" must be finished or excluded. Re-check documents 01, 02 and 06 against the release notes.
8. **Configure** a validation environment as you will run production: roles, access matrix, sites, workflows, forms, master data. Put the configuration under change control and write a configuration specification.
9. **Execute IQ** (05) on the validation environment.
10. **Execute OQ** (06). Tests marked "Expected to FAIL" confirm known gaps: execute them, record the result, raise the deviation, and link it to your decision from step 5.
11. **Complete and execute PQ** (07) with your SOPs, your workflows and your trained users.
12. **Update the traceability matrix** (08) with results and deviation numbers.
13. **Write the validation report**: what was done, deviations and their resolution, residual risk accepted, conditions of release for use. The supplier does not provide the report; a list of what it must contain is in 04, section 10.
14. **Execute IQ on production**, then release the system for use under your change control.

## 5. What the customer must still do

The package cannot do these for the customer:

| Area | Customer task |
|---|---|
| Validation | Own, approve and execute every document here; write the validation report |
| Supplier assessment | Audit or assess the supplier; agree a quality agreement and support terms |
| Configuration | Specify, approve and test every workflow, form, role, access matrix, specification, calibration plan and risk framework. The supplier does not deliver ready-made Deviation or Change Control workflows (KG-100) |
| Procedures | SOPs for user access and periodic access review, passwords and electronic signatures, audit-trail review, backup and restore, change control, incident handling, business continuity, periodic evaluation, system administration |
| Part 11 formalities | The certification to FDA under §11.100(c) and each user's signature declaration; identity verification before accounts are issued |
| Infrastructure | Servers, network, TLS, database service, time synchronisation, monitoring and alerting, backup storage and off-site copy, all qualified under the customer's infrastructure procedures |
| Backup | Schedule the backup, test the restore, define recovery time and recovery point objectives and show they are met |
| Security | Penetration test of the installed system (none has been done by the supplier, KG-070); performance test with realistic volumes (KG-071) |
| Training | Train users and administrators; keep the records |
| Data migration | Any transfer of existing records into the system, with verification |
| Operation | Periodic audit-trail review, periodic access review, periodic restore test, periodic evaluation of the validated state, change control for every upgrade and every configuration change |
| Gaps | A documented decision for each known gap that affects a function in use |

## 6. Maintenance of this package

The package describes the software on the date and commit stated at the top. It must be revised for every release that changes a function described here (see `docs/operations/release-and-upgrade.md`, section 6). Documents 01, 03, 05, 06, 07, 08 and the known-gaps list were produced from one set of data so that their numbering agrees; when one is changed, the others that quote the same ids must be changed with it and the traceability matrix re-checked.

## 7. Abbreviations

| Term | Meaning |
|---|---|
| CAPA | Corrective and preventive action |
| CSV | Computerised system validation |
| FS | Functional specification |
| GAMP 5 | ISPE GAMP 5: A Risk-Based Approach to Compliant GxP Computerized Systems (second edition) |
| IQ, OQ, PQ | Installation, operational, performance qualification |
| MFA | Multi-factor authentication |
| OOS, OOT | Out of specification, out of trend |
| RPO, RTO | Recovery point objective, recovery time objective |
| URS | User requirements specification |
