# Pharma feature completion plan

Written 2026-12-27. Goal: close every feature gap found in the module-by-module
review, so each module stands beside TrackWise, AmpleLogic and Veeva on features,
with one consistent user interface and one code structure.

This plan covers features. Validation, secret rotation and real SAP / chromatography
connectors are tracked in `MODULE-LICENSING-and-production-readiness-plan.md`.

## 1. What is being built

| # | Work | Type | Wave |
|---|---|---|---|
| 1 | Document management: controlled copies, watermark, templates, change requests | Upgrade | A |
| 2 | Market complaints | New module | A |
| 3 | Product recall (with mock recall) | New module | A |
| 4 | Supplier qualification | New module | A |
| 5 | CAPA / change control / deviation: built-in investigation and impact tools | Upgrade | B |
| 6 | Annual product quality review (APQR) | Dropped 2026-12-27 at the owner's request; not built | — |
| 7 | Electronic logbooks | Dropped 2026-12-27 at the owner's request; not built | — |
| 8 | Regulatory inspection management | New module | B |
| 9 | Training: on-the-job training sign-off | Upgrade | B |
| 10 | LIMS: column and consumable usage log | Upgrade | B |
| 11 | Electronic batch record (master record, execution, review by exception) | Dropped 2026-12-27 at the owner's request; not built | — |
| 12 | Part 11 / Annex 11 hardening: close the control gaps listed in `docs/validation/KNOWN-GAPS.md` | Upgrade | B (first) |

Waves run in order. Inside a wave the items are independent and are built in parallel.
Wave C (the electronic batch record) was dropped on 2026-12-27, so the plan ends with wave B.

## 2. Scope of each item

### 1. Document management upgrade
- **Controlled copies:** request, approve, issue a numbered copy to a named holder, record
  retrieval or destruction; reconciliation list of copies outstanding per document.
- **Watermark and print control:** every PDF served carries document number, version,
  status, "Controlled copy no. N — issued to …" or "Uncontrolled when printed", who printed
  and when; obsolete and draft versions are stamped as such; each print is recorded.
- **Templates:** document types with a template file, numbering rule, review period,
  required approvers and required training.
- **Document change request:** reason, affected documents, link to a change control
  record; approval opens the revision; on "effective", training is assigned and the
  previous version is retired on the effective date.
- **Distribution:** by department, role and site; effective-date scheduling.

### 2. Market complaints
Intake (source, product, batch, reporter, country), classification (critical / major /
minor; quality, adverse event, counterfeit), acknowledgement and due dates by class,
investigation with batch record and retained-sample check, link to deviation / CAPA /
recall, regulatory reportability decision with deadline, response letter, closure,
trending by product, defect and market.

### 3. Product recall
Recall decision and classification (class I–III), depth (wholesale / retail / patient),
batches and distribution list, notifications sent and acknowledged, quantity
reconciliation (distributed, returned, accounted for, percentage), authority
notification deadlines, effectiveness checks, closure report. A **mock recall** runs the
same flow, is flagged as an exercise, and records the time taken to trace.

### 4. Supplier qualification
Supplier and material master (extends the existing `Supplier` record), risk class,
qualification steps (questionnaire, documents, audit, trial batches), approved supplier
list with status (approved, conditional, suspended, disqualified) per material and site,
certificates with expiry reminders, quality agreement tracking, supplier audits linked to
the Audit module, supplier corrective action requests, scorecard (rejections, complaints,
on-time delivery, audit findings), periodic requalification.

### 5. CAPA / change control / deviation tools
These records keep running on the workflow engine. Added as built-in panels on the
record, not as free-text fields:
- **Investigation:** 5-why, fishbone (6M), fault tree notes, root cause category.
- **Deviation:** classification rule (critical / major / minor) from impact questions,
  batch impact list, immediate action, recurrence check (similar records in 12 months).
- **Change control:** impact assessment checklist across documents, training, validation,
  regulatory filings, suppliers; action plan with owners; post-implementation review.
- **CAPA:** action plan with owners and due dates, effectiveness check plan, criteria and
  result, reopening when the check fails.

### 6. APQR
Not being built (owner's decision, 2026-12-27). The existing LIMS product quality report stays as it is.

### 7. Electronic logbooks
Not being built (owner's decision, 2026-12-27). The existing LIMS equipment log stays as it is.

### 8. Inspection management
Inspection record (authority, scope, dates, inspectors), request log during the
inspection (asked, by whom, provided, when), observations with classification, response
and commitments with due dates linked to CAPA, commitment tracker, readiness checklist.

### 9. On-the-job training
Task-based qualification: trainee performs under supervision N times, trainer signs each
observation, qualification granted with expiry; feeds the training matrix and blocks
task assignment where the code already checks training.

### 10. Column and consumable usage
Column register (serial, chemistry, dedicated product), injection count per use from
test entry, performance checks (plates, tailing), end-of-life rule; same pattern for
reference standard and reagent consumption where missing.

### 11. Electronic batch record

**Dropped 2026-12-27 at the owner's request. Not built; the scope below is kept for reference only.**
Master batch record designer (stages, steps, parameters with limits, materials,
equipment, in-process checks, signatures), version control and approval; batch execution
with step-by-step entry, limit checks raising deviations, material and equipment
verification (logbook status, calibration status, training status of the operator),
second-person verification; review by exception; link to batch release.

### 12. Part 11 / Annex 11 hardening
The validation review (`docs/validation/09-part11-annex11-assessment.md`) found controls
that are missing in existing modules. These are fixed before more features are added on top:
- signature bound to the record content (hash) and saved in the same transaction as the change;
- failed signature attempts recorded, counted toward lockout and notified;
- every approval signed: quality-event approvals, calibration approval, sample release,
  risk acceptance; no status change that skips the signed step;
- second-person rule (approver is not the author) wherever a review exists;
- no editing of closed records; no physical delete of GxP records;
- session ends on deactivation and on sign-out; forced password change after a reset;
  password history;
- audit entry written in the same transaction as the change; reason required on every
  GxP edit;
- audit-trail review available without the Laboratory licence;
- archiving and retention rules; general record export.

## 3. Code structure (same for every item)

**Backend** — `backend/src/modules/<name>/`
- `<name>.schema.ts` (zod), `<name>.service.ts`, `<name>.controller.ts`, `<name>.routes.ts`,
  `<name>-analytics.service.ts` for the board.
- Tables in `prisma/schema.prisma` with one additive migration per item. Every table has
  `siteId`, created/updated by and at; no hard delete of a GxP record.
- Record numbers from the existing numbering helper; status changes through one
  `transition()` function per module that checks the allowed move, the permission and the
  e-signature (`lib/lims-kit.ts`), and writes the audit trail (`lib/audit.ts`).
- Guards: `requirePermission` on every route; site scope through `resolveSiteScope`.
- Registered in `lib/modules/registry.ts` (licence and switch), `lib/rbac-catalog.ts`
  (permissions), and mounted in `app.ts`.
- Links to other modules through explicit link tables or the existing ticket link, never
  by copying data.
- Unit tests for the pure rules (classification, due dates, reconciliation, transitions).

**Client** — `client/src/features/<name>/`
- `api.ts` (types and TanStack Query hooks), `<Name>ListPage.tsx`, `<Name>DetailPage.tsx`,
  `<Name>Dashboard.tsx`, `components/`.
- Lazy routes in `App.tsx`; a sidebar entry with its permission; pages wrapped by the
  existing `ModuleGuard`.

## 4. UI and UX rules (same for every item)

- **Header:** `ModuleHeader` with title, filters on one line, actions on the right.
- **Board:** each module opens on a dashboard built from `components/dashboard/kit.tsx`:
  KPI strip, charts, worklist of what is late or waiting for the user.
- **List:** filterable table with saved status tabs, record number, status tag, owner,
  due date with overdue highlighting, export.
- **Record page:** header with number, status and next actions; a stage stepper; tabs for
  details, investigation or content, linked records, attachments, signatures, history.
- **Signing:** one dialog everywhere — reason and password.
- **States:** every screen has loading, empty (with the first action) and error states.
- **Language:** plain labels, sentence case, no internal codes shown to users.
- **Colours:** status colours from the kit only (good, warning, bad); no new palette.
- **Access:** an action the user cannot perform is hidden; a blocked one explains why.
- **Width:** usable from 1280 px wide; tables scroll inside their card.

## 5. Order of work and checks

Each item is finished only when: typecheck and unit tests pass, the migration has been
reviewed and applied, the screens have been opened in a browser against real data, and
permissions and the module switch have been checked.

| Wave | Items | Status |
|---|---|---|
| A | 1 DMS upgrade, 2 Complaints, 3 Recall, 4 Supplier qualification | Built, migrations applied, screens opened with demo data 2026-12-27. Not yet exercised: creating, signing and status changes through the screens |
| B | 12 Hardening, 8 Inspections, 5 QMS tools, 9 OJT, 10 Column usage (6 APQR and 7 Logbooks dropped) | Built, migrations applied, screens opened with demo data 2026-12-27. Not yet exercised: creating, signing and status changes through the screens. Hardening is partial (see `docs/validation/KNOWN-GAPS.md`, which still needs updating for it) |
| C | 11 Electronic batch record | Dropped 2026-12-27 at the owner's request; not built |

## 6. Limits to be honest about

- Features are not validation: each new module adds to the validation scope.
- Thresholds, classifications and deadlines ship with sensible defaults that QA must
  confirm per site and market.
- Regulatory reporting deadlines differ by country; the system tracks the deadline that
  is configured, it does not decide reportability.
