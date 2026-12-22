# Porting the Quantum Kairoz LIMS into Quantum Kaizen: analysis and plan

Date: 2026-12-22. Status: plan, nothing built. Branch at time of writing: `shriyansh-backend`.

Source analysed: `../Quantum_kairoz/Quantum-Kairoz` (commit `64f4992`).
Target: this repo (`backend/` Express + Prisma, `client/` React).

---

## 1. Summary

Kairoz has a deeper pharma lab workflow than this repo. Kaizen has the better platform (real tables, workflow engine, QMS, DMS, LMS, calibration, risk, hash-chained audit trail). The plan is to re-implement Kairoz's lab features as normal Kaizen modules, not to move its code.

Three facts drive the plan:

1. **Kairoz code cannot be copied across.** Its LIMS is a client-side engine that mutates one JSON document (`LimsState`) through about 150 named commands; the server re-runs the same commands and stores the whole document as one JSONB row. Its own docs measure 2.8 s per save at 2,400 samples and say proper tables are needed before production. What is worth taking is the rules, the calculations, the screens and the tests.
2. **About a third of Kairoz's LIMS already exists here in a simpler form.** Samples, test assignment, result entry, OOS, QC charts, stability, CoA and dashboards are built. Those need upgrading to Kairoz's rules, not rebuilding.
3. **The rest is new.** Batches, sample receipt, lab inventory (reagents, standards, solutions, columns), analyst authorisation, calculation formulas, raw data, work records, batch release, retention, process validation, ELN, microbiology, sterile operations, usage decision, the work queue and the report centre do not exist here.

Before any of that, four existing problems in Kaizen's LIMS have to be fixed, because Kairoz's features sit on top of them (section 5).

---

## 2. What is in the Kairoz folder

| Folder | What it is | Use for this port |
|---|---|---|
| `frontend/src/lims/engine/` | The business rules: `actions.ts` (core lab), `pageops.ts` (stability, retention, PV, ELN, micro), `sterile.ts` + `gmp.ts` (sterile operations), `qms.ts` (QMS, plus goods receipt and usage decision), `calc.ts` (result formulas), `masters.ts`, `checks.ts`, `intake.ts` | Primary source of rules |
| `frontend/src/lims/*.test.ts` | About 20 test files stating the intended rules | Port as backend tests |
| `frontend/src/pages/lims`, `pages/sterile`, `pages/compliance` | The screens | UI reference |
| `frontend/src/lims/barcode.ts`, `labels.tsx`, `certificates.tsx` | Code 128 / QR generation, label layouts, printable CoA and certificates | Mostly reusable as-is (pure functions and print layouts) |
| `lms-server/` | Server that re-runs the engine; auth, files, PDFs, notifications, hash chain | Reference only; Kaizen has its own equivalents |
| `backend/`, `mock-api/` | The earlier lab-registry demo, retired in favour of the engine | Ignore |

`calc.ts` and `barcode.ts` are pure TypeScript with no dependency on the engine state. They can be lifted into Kaizen nearly unchanged. Everything else is re-implemented.

---

## 3. Scope

**In scope:** everything under Kairoz's Laboratory, Resources, Masters, Analytics and Sterile Operations menus, plus the lab-facing parts of Release (usage decision, batch certification), Process Validation, PQR and Schedule M.

**Out of scope, because Kaizen already has its own:**

- Deviations, CAPA, change control, complaints, audits (Kaizen workflow tickets and CAPA module).
- Controlled documents and training (Kaizen DMS and LMS).
- Users, roles, login, sessions, password policy.
- The audit trail and its hash chain (Kaizen already has one, with checkpoints).
- The command log, the JSONB state store, the AI chat assistant.

Where a Kairoz lab step raises or depends on one of those (for example "rejected sample raises a deviation", "new spec version needs a change control"), the port wires the step to the Kaizen equivalent.

---

## 4. Gap matrix

Legend: **New** = nothing here today. **Upgrade** = exists, Kairoz's version is stricter or richer. **Keep** = Kaizen's version is equal or better. **Wire** = both sides exist, they need connecting.

### 4.1 Masters

| Feature | Kaizen today | Action |
|---|---|---|
| Products / materials | `Product` with code, grade, dosage form, strength, markets | **Upgrade**: add material type (RM/PM/IPC/FP), pharmacopoeia, CAS with check digit, shelf life and retest months, storage condition, approved vendors, sterile flag; duplicate and type-lock rules |
| Batches | None. `batchNo` is a text field on Sample, StabilityStudy and Coa | **New** `Batch` entity; backfill from existing text values |
| Specifications | `SpecVersion` + `SpecLine`, approve and revise, no signature. Legacy `Specification` also live | **Upgrade**: signed approval, author cannot approve, change control required for a new version, effective date; retire the legacy model |
| Methods | `TestMethod` flat record | **Upgrade**: versions (draft, review, approved, retired), validation status and expiry, 7-section recipe, SST criteria, "requires column / standard / solutions" flags |
| Test definitions, analytes, panels | Built, richer than Kairoz (multi-analyte tests) | **Keep** |
| Result formulas | `TestAnalyte.calculation` free text, never evaluated | **New** formula library and calculation engine (section 7, phase 4) |
| Units, sampling points, customers, suppliers, labs | Built | **Keep**; Kairoz's "Units" config list maps to `UnitOfMeasure` |
| CoA templates | Built, no approval | **Upgrade**: approval by a second person, edit returns to draft |

### 4.2 Sample intake and samples

| Feature | Kaizen today | Action |
|---|---|---|
| Sampling plans (√n+1, all, fixed, ISO 2859-1) | None | **New** |
| eBMR sampling requests | None | **New** |
| Registration | Simple form, `SMP-YYYY-NNNN` | **Upgrade**: AR number, sample type and priority, GRN / vendor / container details, intake date and quantity checks, turnaround due date, signed |
| Receipt in QC with checklist | `receivedAt` field only | **New**: 6-point checklist, temperature check, accept / accept with remarks / reject; rejection raises a deviation |
| Aliquots | Free-form aliquots | **Upgrade**: one aliquot per test plus a mandatory OOS reserve; quantity balance |
| Storage and custody | Locations and custody events | **Upgrade**: capacity per location, position, refuse when full |
| Labels and barcodes | QR shown on screen | **New**: four label stocks, Code 128 + QR, print log, reprint needs a reason, scan to find |
| Sample lifecycle view | Status changed by hand, disconnected from testing | **Upgrade**: status follows the work; derived six-stage stepper |

### 4.3 Testing

| Feature | Kaizen today | Action |
|---|---|---|
| Test order (draft, issue) | Tests are assigned directly | **New** light `TestOrder`, issued by the QC manager, snapshots the spec version |
| Assignment | Analyst field | **Upgrade**: assignee must hold a valid authorisation for the method; due date |
| Start-test gate | None | **New**: method approved and validated, analyst authorised and trained, instrument fit, column, standards and solutions usable |
| System suitability | Free text on worklist | **New** structured SST with pass / fail |
| Raw data files | Client-side CSV paste only | **New**: stored file with SHA-256, withdraw but never delete, required before submission |
| Analytical work record | None | **New**, auto-written, append-only |
| Result entry and evaluation | Numeric PASS / OOS with limit snapshot | **Upgrade**: mandatory formula where linked, server recomputes, plausibility checks, qualitative results, earlier attempts kept |
| Review and approval | One review step, self-review blocked, signature optional | **Upgrade**: two steps (QA verifies raw data, QC manager approves), three different people, signature required, rejection returns the test for rework |
| Worklists | Built | **Keep** |
| Microbiology plates | None | **New** |
| ELN and record templates | None | **New** |

### 4.4 Quality and release

| Feature | Kaizen today | Action |
|---|---|---|
| OOS investigation | Phases 1A / 1B / 2, classification, CAPA bridge | **Upgrade**: 8-item Phase Ia checklist, signed Phase Ib plan that locks once results exist, retest results, Phase II record, closing rules, invalidation sends the test back for retest |
| OOT | Enum value never produced | **New**: manual OOT, plus candidates from control charts |
| CoA | Generate, issue, revoke, public verify. Can be issued on unreviewed or failing tests | **Upgrade**: release gates, frozen content, supersede, "DOES NOT COMPLY" wording, releaser must differ from generator and registrar |
| Inspection lot and usage decision | None | **New** |
| Batch certification and release | Sample disposition only | **New**: readiness check, Head of QC approval, QA release by a different person, release certificate |
| QC materials, Westgard, Levey-Jennings | Built | **Keep** |
| Control charts on product results (I-MR, Cpk) | None | **New** |
| Stability | Study, conditions, pull schedule | **Upgrade**: approved protocol, chambers and excursions, structured signed results per pull, auto-OOS, summary report with shelf-life estimate |
| Retained samples | None | **New**: retention, withdrawals, holds, witnessed two-signature destruction |
| Process validation | None | **New** |
| PQR | None | **New** |

### 4.5 Lab resources

| Feature | Kaizen today | Action |
|---|---|---|
| Instruments | Two parallel registries: LIMS `Equipment` and `CalibrationInstrument` | **Wire**: one registry (section 5) |
| Calibration with readings, as-found, standards, review | Built in the Calibration module, stronger than Kairoz | **Keep** |
| Calibration gating of tests | `GET /calibration/instruments/:id/usable` exists, nothing calls it | **Wire** into the start-test gate |
| Maintenance, logbook, IQ/OQ/PQ qualification | Qualification state only | **New** on the calibration instrument |
| HPLC columns | None | **New** |
| Reference standards (chemical, with potency and stock) | None | **New** |
| Working standards | None | **New** |
| Solution recipes and prepared solutions | None | **New** |
| Reagents | None | **New** |
| Analyst authorisation per method | None (LMS has course-level rules only) | **New**, fed by LMS completion |

### 4.6 Work management, analytics, compliance

| Feature | Kaizen today | Action |
|---|---|---|
| Work queue and task inbox | Per-module "My Tasks" for tickets | **New** derived lab inbox |
| Sample / Batch 360° | None | **New** read-only view |
| LIMS dashboard, TAT, workload | Built | **Upgrade** with Kairoz's supervisor, QC manager, executive and audit-readiness views |
| Report centre | CSV export helper only | **New**: 20 report definitions |
| Audit-trail review (signed, periodic) | `AuditTrailReview` model exists, unused | **Wire** |
| Sterile operations (10 screens) | None | **New**, as an optional industry pack |
| Schedule M checklist | None | **New**, in the same pack |
| SAP goods receipt, usage decision out, instrument results in | None | **New**, simulated adapters as in Kairoz |

---

## 5. Problems in Kaizen's LIMS to fix first

These were found while surveying this repo. Each one blocks or undermines something in the port.

| # | Problem | Evidence | Fix |
|---|---|---|---|
| F1 | Two instrument registries, not synced. Tests point at the legacy one, so no calibration gating is possible | `SampleTest.instrumentId`, `Result.instrumentId`, `QcResult.instrumentId` → `Equipment` (schema 3161, 3197, 3287); `CalibrationInstrument` at 4755 | Make `CalibrationInstrument` the only registry. Migrate `Equipment` rows into it, repoint the three FKs, retire `Equipment` and `CalibrationRecord`. This is decision C2 in `CALIBRATION-module-implementation-plan.md`, never carried out |
| F2 | E-signature is optional on every LIMS step | `sample-testing.schema.ts:38,44` (`credential` optional); same in oos and coa services | Required credential plus a reason on every signed step |
| F3 | Record numbers use `count() + 1` with no lock | sample, worklist, OOS, QC, stability, CoA, equipment services | One shared numbering service (per prefix, per year, transactional) |
| F4 | Sample status does not follow testing; dashboard and TAT numbers depend on manual clicks | `sample.service.ts` transition endpoint only | Status moved by the testing and release services |
| F5 | A CoA can be generated and issued for unreviewed or failing tests | `coa.service.ts:59-78` | Replaced by Kairoz's release gates (phase 6) |
| F6 | Two specification systems both live | `Specification` and `SpecVersion` | Freeze `Specification` as read-only; `SpecVersion` is the only one new code uses |
| F7 | Stability pulls create samples with no product, so no spec binds | `stability.service.ts:108-111` | Fixed in the stability upgrade (phase 7) |
| F8 | No file storage in the backend. DMS keeps base64 in the database | no multer / S3 dependency in `backend/package.json` | A small file store (decision D3) |
| F9 | No backend test suite; `test:unit` points at a missing folder | `backend/package.json:27` | Add one; Kairoz's rule tests are the first content |

---

## 6. Decisions

Recommended answers are given so work can start. D1, D2 and D6 change scope or cost the most and should be confirmed.

| # | Decision | Recommendation |
|---|---|---|
| D1 | Is Sterile Operations in scope? It is pharma-injectables only; Kaizen is meant to be multi-industry | Yes, as a switchable pack (like the calibration industry packs), built last |
| D2 | Is the SAP / instrument integration in scope? In Kairoz it is simulated only: it writes log rows and refuses to start in "live" mode | Build inspection lots and usage decision as internal features. Build the inbound endpoints with the same simulated adapter. Leave real SAP for a separate project |
| D3 | Where do raw-data files and attachments go? | A `LimsFile` table behind a storage interface, with SHA-256 and withdraw-not-delete. Start with database storage as Kairoz and the DMS do; `docker-compose.prod.yml` already provisions MinIO, so move to it when volumes grow |
| D4 | Kairoz has six fixed roles; Kaizen has permission keys | Express every Kairoz role rule as a permission key. Seed six role templates (QC Analyst, QC Manager, QA Reviewer, QA Manager, LIMS Admin, Auditor). Segregation-of-duty rules compare user ids, so they hold whatever the role setup |
| D5 | Kairoz result model is one value per test; Kaizen's is several analytes per test | Keep Kaizen's model. Formulas attach to an analyte |
| D6 | Mandatory e-signature with reason changes existing screens and any existing user habits | Do it in phase 0, in one release, with the role templates |
| D7 | Server PDFs (Kairoz) or client PDFs (Kaizen, `@react-pdf/renderer`)? | Keep client rendering. Add what makes Kairoz's trustworthy: content frozen and hashed at release, a print log with copy numbers, watermark by status |
| D8 | Kairoz's hard-coded limits (SST, EM, water, gowning, pest, cycles, turnaround days) | Make each a configuration table seeded with Kairoz's values |
| D9 | Email notifications | Not in this plan. Kaizen has in-app notifications only; lab events will use those |

---

## 7. Phases

Each phase is shippable on its own. Sizes are relative (S, M, L, XL), not time estimates.

Conventions for every phase, taken from the existing modules:

- Backend module = `<name>.schema.ts` (zod), `.service.ts`, `.controller.ts`, `.routes.ts` under `backend/src/modules/`, mounted in `app.ts`. Template: `modules/qc/`; with signatures and a public route: `modules/coa/`.
- Permission keys in `lib/rbac-catalog.ts`; models registered in `lib/audit-scope.ts`.
- Signatures through `recordSignature` (`modules/audit/compliance.service.ts`); audit through `recordAudit` (`lib/audit.ts`).
- Frontend = `client/src/lib/api/<name>.ts`, pages in `client/src/features/lims/`, routes in `App.tsx`, tabs in `LimsModuleLayout` / `LimsConfigLayout`, nav in `lib/navAccess.ts` and `Sidebar.tsx`.
- Additive migrations. After each `migrate dev`, check the tables exist (Neon has silently dropped migrations before).

### Phase 0. Foundations (L)

Fixes F1 to F6, F8, F9 and adds the shared pieces every later phase uses.

1. **Numbering service.** `nextNumber(prefix, { perYear, pad })` in a transaction. Move all LIMS numbering onto it.
2. **Signed-step helper.** One function that runs the business checks, then verifies credential and reason (at least 10 characters), then writes signature and audit entry. Checks run first so a refused step never consumes a signature.
3. **Coded refusals.** Errors carry a stable code (`ANALYST_NOT_AUTHORISED`, `STORAGE_FULL`, ...). Refusals are written to the audit trail, as Kairoz does. Audit-readiness reporting depends on this.
4. **Segregation-of-duty helper.** `assertDifferentPerson(actor, [...others], code)`.
5. **Deviation helper.** `raiseDeviation({ title, classification, priority, batchId, sampleId, source })`, generalised from `spawnTicket` in `modules/calibration/integrations.ts`. Returns nothing harmful if no Deviation workflow type is configured.
6. **File store** (D3).
7. **Instrument consolidation** (F1).
8. **Spec consolidation** (F6).
9. **Sample status follows the work** (F4).
10. **Backend test harness** (F9).
11. **Role templates** (D4) and mandatory signatures on existing steps (F2).

Done when: existing LIMS flows work unchanged except that signatures are required, a test cannot be started on an instrument the calibration module calls unusable, and concurrent sample registration produces no duplicate numbers.

### Phase 1. Masters (M)

- **Product**: new fields and rules from section 4.1. Rules: duplicate name + grade + type refused; CAS check digit; finished products need dosage form and strength; type locked once batches exist.
- **Batch** (new): batch number unique per product, manufacturing and expiry dates, size and unit, markets, vendor and manufacturer batch for RM / PM, component batches for finished products, status `quarantine → under_test → qc_approved → released | rejected`, stock status. Rules: expiry within product shelf life (plus tolerance), vendor must be approved where the product lists vendors, no edits after release or rejection.
- **Backfill**: create `Batch` rows from distinct `batchNo` values on Sample, StabilityStudy and Coa; add `batchId`; keep the text column until verified.
- **SpecVersion**: signed approval; creator and last editor cannot approve; effective date; a new version needs a change-control ticket in its implementation stage; spec type (release, shelf life, in-process, raw material, packaging); per-line `reportOnCoa` and reporting decimals.
- **Method versions**: `TestMethodVersion` with status, validation status and expiry, recipe sections, SST criteria rows; approval requires "validated" and a different person; approving retires the previous version; new version needs a change control. Method flags: requires column, requires SST, needs standard, required solution recipes.
- **CoA template approval.**

### Phase 2. Sample intake (L)

- **Sampling plans**: rule (√n+1, all, fixed n, ISO 2859-1 level II), quantity per container, material types. The container-count calculation moves from Kairoz's UI to the server.
- **eBMR sampling requests**: pending → verified → registered | rejected. Add the rule Kairoz's comment promises but its code does not enforce: verifier is not the requester.
- **Registration upgrade**: AR number `AR/{RM|PM|IP|FP}/{YY}/{0001}`, sample type and priority, receipt details, sampled container numbers, all intake checks (dates, quantities, expired material refused unless retest / investigation / complaint), one release sample per inspection lot, due date from turnaround table (RM 5, PM 3, IPC 1, FP 7 days; urgent half; stat 1), signed. Batch moves to `under_test`.
- **Receipt** (new step): six checklist answers, temperature (required for cold storage), condition, quantity received. Broken seal or container forces rejection. Rejection is signed and raises a high-priority deviation.
- **Storage capacity**: positions per location; full locations refuse; position uniqueness enforced on the server (Kairoz checks it only in the UI).
- **Labels**: lift `barcode.ts` and the four label layouts. Print log on the sample; second print of a kind is a reprint and needs a reason. Scan box on the receipt page.
- **Inspection lot** (internal): created at goods receipt or automatically at first registration; statuses created, released, results recorded, decision made.

### Phase 3. Lab resources (L)

All new except instruments.

| Entity | Lifecycle | Key rules |
|---|---|---|
| Reagent | quarantine → in use → consumed | GxP reagents start in quarantine; release is signed by someone other than the creator and refused if expired; quantity only goes down |
| Reference standard | quarantine → released → recalled / disposed | Potency 0 to 110; release signed, second person; issuing decrements stock and logs who and why |
| Working standard | pending verification → released / rejected | Prepared from a released, in-date reference standard; expiry never later than the parent's; verified by a second person |
| Solution recipe | draft → approved → retired | Approval signed, not the author |
| Solution | in use → discarded | Recipe must be approved; every reagent in use and in date; expiry from recipe shelf life. Addition to Kairoz: decrement reagent stock |
| Column | available ↔ in use, quarantined, retired | Injection count against a rated maximum; retired is final. Change from Kairoz: count actual injections instead of a fixed 12 per test |
| Analyst authorisation | authorised, expired, revoked | One per analyst and method, granted and revoked by the QC manager with signature, validity in months. Addition: grant requires the LMS course or DMS read-and-understood for the method to be complete |

**Instruments** (on `CalibrationInstrument`): maintenance records (preventive, breakdown; closing a breakdown needs a root cause; "requires recalibration" takes the instrument out of service), an append-only logbook (usage, cleaning, calibration, maintenance), IQ / OQ / PQ stages with document references, and methods the instrument is qualified for.

Expiry: Kairoz never writes an "expired" status; it derives it from dates. Do the same, and add a daily sweep only for notifications.

### Phase 4. Test execution (XL)

The centre of the port.

1. **Test order**: draft from the spec in force, QC manager issues it (signed), order records the spec version. Draft orders can be cancelled; issued ones cannot.
2. **Aliquots**: one per test plus an OOS reserve, required before assignment; total cannot exceed the sample quantity.
3. **Assignment**: assignee must be authorised for the method and the authorisation in date.
4. **Start-test gate**, shown live as a checklist and enforced on the server:

   | Check | Rule |
   |---|---|
   | Order | issued |
   | Assignee | the person starting |
   | Method | approved version, validated, validation in date |
   | Analyst | authorised and in date; training on the linked document complete |
   | Instrument | in service, qualified, calibration in date, qualified for the method, no failed calibration awaiting review (via the calibration module's `usable` check) |
   | Column | if required: available, suitable, under its injection limit |
   | Standards | if required: at least one, each released and in date |
   | Solutions | if required: each in use and in date, made from reagents that were usable, covering every recipe the method needs |

   Starting locks the method version, freezes the acceptance criteria, binds the resources, opens the work record, writes an instrument logbook entry and moves the sample to "in testing".
5. **SST**: structured values, pass / fail against the method's own criteria (Kairoz uses fixed global limits; make them per method).
6. **Raw data**: upload with SHA-256, duplicates refused, withdrawal with a reason, required before submission.
7. **Calculation engine**: lift `calc.ts`. Six formula kinds: assay, related substances, dissolution (stages S1 / S2 / S3), water by Karl Fischer, loss on drying, content uniformity (acceptance value, 10 then 30 units). Formulas are versioned and approved by a second person. Where a method has a formula, a calculated result is mandatory, the server recomputes from the inputs and refuses a mismatch, the potency must match a standard bound to the test, and a "next stage needed" outcome cannot be submitted.
8. **Submission** (signed): plausibility checks, rounding half-up to the reporting decimals, evaluation against the snapshot limits, earlier attempts kept. A failing result opens an OOS automatically, one per failing result (today only the first does).
9. **Review then approval**: QA reviewer verifies raw data (signed); QC manager approves (signed). Reviewer is not the analyst; approver is neither. Approval is refused while a linked OOS is open. Rejection returns the test to the analyst with the attempt number raised.
10. **Work record**: automatic entries at each step, manual notes, append-only.

Port `lab-flow.test.ts`, `spine.test.ts`, `calc.test.ts`, `instruments.test.ts` and `access-control.test.ts` as the acceptance tests.

### Phase 5. OOS and OOT (M)

- Phase Ia: eight-item checklist (analyst interview, calculations, instrument, standards, sample preparation, SST, glassware, chromatography); "No" or "N/A" needs a comment.
- Phase Ib: hypothesis and plan (hypothesis test, retest, re-sample, none), signed by someone who is not the analyst. The plan locks once a result is recorded.
- Investigation results with mean, SD and %RSD.
- Phase II record; entering Phase II raises a major deviation.
- Closing (QA manager, signed, not the analyst): "assignable cause" needs a documented lab error; the other conclusions need Phase II. A confirmed or unexplained OOS raises a deviation that blocks release.
- Assignable cause on an unapproved test sends it back for retest.
- Addition to Kairoz: consume the OOS reserve aliquot on retest and link it; give stability and microbiology OOS records a link that the release gates can see (in Kairoz they block nothing).
- OOT: manual record, and "raise OOT" from a control-chart point.
- Keep Kaizen's existing OOS → CAPA bridge.

### Phase 6. Release (L)

- **CoA**: generate only when every test is approved; release (QA manager, signed) blocked by stale results, open OOS, open deviation, unapproved tests; releaser is not the generator or the registrar. A failing line is allowed only when its OOS is closed as confirmed, and the certificate then states "DOES NOT COMPLY". Full content frozen and hashed at release. Supersede creates a new draft and marks the old one. Keep Kaizen's risk gate and public verify page.
- **Usage decision** on the inspection lot: A, AR (with restriction), R; blockers as Kairoz; stock posting; R rejects the batch and raises a deviation.
- **Batch certification** (finished products): readiness lines for the batch and its component batches, Head of QC approval (signed, only when every line passes), QA release by a different person (signed). Change from Kairoz: re-check readiness at the final release step too.
- **Documents**: CoA, batch release certificate and OOS report as PDFs with signature table, QR to the verify page, status watermark, print log with copy numbers.

### Phase 7. Stability, retention, process validation (L)

- **Stability**: protocol (conditions, time points, tests from the spec) approved by a second person; chambers with excursions; study start rules; pull window from 14 days before due; structured signed results per pull evaluated against the spec; failing result opens an OOS; study completes when all pulls are tested. Fixes F7. Changes from Kairoz: an excursion raises a deviation and flags the studies in that chamber; a chamber in excursion or offline refuses new studies; the summary report reads structured results (Kairoz parses a display string).
- **Summary report**: per-batch regression of assay with a one-sided 95 % lower bound, supported shelf life = min(crossing, 2X, X + 12), significant change at accelerated conditions.
- **Retention**: retained sample from a registered sample (default retain-until = expiry + 1 year), withdrawals, holds (lift is signed), destruction run with performer and a separate named witness, each signing in their own session. Change from Kairoz: a sample on hold cannot be withdrawn.
- **Process validation**: protocol by stage (design, PPQ, CPV), approval, lot enrolment, tasks, completion only when enough lots are enrolled and all are released. Process changes become Kaizen change-control tickets, not a separate light record.

### Phase 8. Lab records and microbiology (M)

- **Record templates** (ELN, AWR, worksheet): versioned, published and retired with signature. Consider building them on Kaizen's dynamic forms.
- **ELN records**: draft, field-level audit, signed by the author, locked. Changes from Kairoz: only the author edits a draft; completeness is checked against the template version the record was created from; template must be published.
- **Microbiology plates**: medium lot must be a usable reagent; limit from the spec; reading gives pass / fail; fail opens an OOS. Additions: minimum incubation time, signature on the reading.

### Phase 9. Work management, analytics, reports (L)

- **Work queue**: my bench tests; review and approval lists by permission.
- **Task inbox**: derived, not stored. Kairoz's 22 lab task rules (calibration due, standard expiring, sample to receive, order to issue, CoA to release, stability pull due, witness needed, ...). Feed Kaizen's `notify()` and nav counts from the same rules.
- **Sample / Batch 360°**: read-only view of one batch: lifecycle, release readiness, results, samples and custody, genealogy, quality events, stability and retention, audit thread.
- **Analytics**: add supervisor, QC manager, executive and audit-readiness tabs to the existing dashboard (13 weighted readiness checks).
- **Control charts**: individuals chart per product and test, four run rules, Cpk / Ppk. Change from Kairoz: allow limits to be baselined and stored.
- **Report centre**: 20 definitions (sample register, test results, TAT, analyst workload, right-first-time, OOS log, batch release log, CoA register, inspection lots, calibration status, expiry, column usage, retained samples, stability pulls, audit extract, audit-review log, signature log, training matrix, and two QMS registers). CSV with header block and formula-injection guard; print layout; each run audited.
- **Audit-trail review**: wire the existing `AuditTrailReview` model: by record or by period, signed, reviewer is not the record owner. Addition: "issues found" offers to raise a deviation.

### Phase 10. Sterile operations pack (XL, optional per D1)

Switchable per organisation. Limits in configuration tables seeded with Kairoz's values (D8).

| Screen | Core rule | On failure |
|---|---|---|
| Environmental monitoring | Grade A to D limits by method (EU GMP Annex 1); alert and action levels; organism required on a viable excursion | Deviation (major for grade A / B) |
| Water system | WFI / PW limits for TOC, conductivity, endotoxin, TAMC, nitrate, pH | Deviation |
| Media fill | At least 5,000 units, operators gowning-qualified, read after 14 days, zero contaminated to pass, requalify every 6 months | Critical deviation |
| Gowning qualification | Six sites, three consecutive passes to qualify, yearly renewal | Disqualified |
| Visual inspection and AQL | ISO 2859-1 sample plan, reject-rate alert | Deviation, batch on hold |
| Container closure integrity | Zero leakers and positive control detected | Critical deviation |
| Sterilisation cycles | Moist heat F0 ≥ 15 and BI no growth; dry heat ≥ 3 log; reviewer is not the operator | Major deviation |
| Filter integrity | Limit from site list, pre- and post-use | Deviation |
| Cleaning verification | Swab limits from site list; β-lactam any detection fails | Deviation |
| Pest control | Activity thresholds by zone | Deviation |

Release gate for sterile finished products adds: visual inspection not failed, release CCI passed, linked cycles released, filter tests passed with a post-use test. Changes from Kairoz: require the pre-use filter test as well; let water, media-fill, cleaning and pest deviations name affected batches so they can block release; do not treat a product with unknown sterility as sterile, ask for the flag.

Also in this pack: **Schedule M** clause register and **PQR** (frozen snapshot of the period's numbers, approved by a second person).

### Phase 11. Integrations (M, per D2)

- `POST /integrations/sap/goods-receipt` (creates batch and inspection lot), outbound usage-decision message, `POST /integrations/instruments/result` (attaches raw data to an in-progress test).
- Simulated adapter behind an interface, append-only integration log, shared-key authentication.

---

## 8. Suggested order

```
Phase 0 ─► Phase 1 ─► Phase 2 ─┐
                               ├─► Phase 4 ─► Phase 5 ─► Phase 6 ─► Phase 9
           Phase 3 ────────────┘                          │
                                                          ├─► Phase 7
                                                          ├─► Phase 8
                                                          ├─► Phase 10
                                                          └─► Phase 11
```

Phases 2 and 3 can run in parallel after phase 1. Phases 7, 8, 10 and 11 are independent of each other once phase 6 is done. Phase 9's work queue can start after phase 4; its reports are best left until the data they report on exists.

Shortest path to a demonstrable end-to-end pharma flow (goods in to batch release): phases 0, 1, 2, 3, 4, 5, 6.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| Mandatory signatures and the two-step review change how existing users work | Ship phase 0 with role templates and a short guide; the demo database has little live LIMS data |
| Instrument consolidation touches calibration, testing, QC and analytics at once | Migrate with a mapping table; verify counts before dropping the old FKs; keep the old tables read-only for one release |
| Batch backfill from free-text batch numbers may merge or split batches wrongly | Report distinct values per product first; review before linking |
| Kairoz's own rule layers disagree in places (policy table vs checks inside commands vs UI matrix) | Where they differ, take the check inside the command as the rule; this plan's tables already do |
| Kairoz behaviour that looks like a bug gets copied | Section 10 lists the known ones |
| Scope: about 60 new models and 100 screens | Each phase ships alone; phases 10 and 11 are optional |
| The backend points at a hosted Neon database used for development | Run migrations against a branch database first |

---

## 10. Kairoz behaviour not to copy

1. Counters that carry the year in the number but never reset.
2. Codes generated in the browser from list length (eBMR requests, columns, reagents, reference standards).
3. Fixed SST limits for every method, and a fixed 12 injections added per test.
4. eBMR verification with no check that the verifier is a second person.
5. The OOS reserve aliquot that is never consumed or linked to the retest.
6. Batch release that does not re-check readiness after Head of QC approval.
7. OOS records from stability and microbiology that block nothing.
8. Chamber excursions that raise nothing and do not stop new studies.
9. Stability report figures parsed from a display string.
10. Withdrawal of a retained sample that is on hold.
11. ELN drafts editable by anyone; template signature optional on the server.
12. Unknown products treated as sterile.
13. Filter gate labelled "pre- and post-use" that only requires post-use.
14. Calibration reminder window of 14 days on dashboards and 30 days in the report.
15. The single-document store, and the generic `createRecord` / `patchRecord` commands that Kairoz's own fix plan wants removed.
