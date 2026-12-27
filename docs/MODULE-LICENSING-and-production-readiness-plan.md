# Module licensing, module toggles and production readiness: plan

Status: plan only, nothing built. Written 2026-12-27.

## 1. Goal

Ship one codebase and one deployment that contains every module. What a customer can use is decided by two things:

1. **Licence**: which modules the customer has bought, until when, and for how many users and sites. Issued by us, cannot be changed by the customer.
2. **Toggle**: within the licensed modules, the customer's administrator can switch a module on or off.

A module is usable only when it is licensed, not expired, and switched on. This must be enforced in the backend (the real control) and reflected in the frontend (so nothing unavailable is shown).

The second half of this plan covers the production-readiness gaps found in the code review, so the product can be deployed at a pharma company.

## 2. What exists today

- **No licensing and no module toggle.** The only "licence" in the code is the drug licence number printed on certificates.
- **Single organisation.** One `Organization` row per deployment; no multi-tenancy. This plan assumes one deployment per customer.
- **All routes are always mounted.** `backend/src/app.ts` mounts about 60 route groups unconditionally.
- **The UI is already permission-driven.** The sidebar, tabs, dashboards and pages hide themselves when the user lacks the permission key. This is the main thing the design reuses.
- **Background jobs run for every module** (`backend/src/jobs/sweeps`).
- **Modules call each other.** Examples: OOS can raise a CAPA, risk triggers fire from other modules, LMS has document-acknowledgement courses, LIMS equipment relies on calibration status, the main dashboard reads every module.

## 3. Modules

| Key | Module | Contains | Needs |
|---|---|---|---|
| `core` | Platform (always on) | Login, users, roles, sites, departments, organisation, audit trail, e-signature, notifications, search, main dashboard | — |
| `qms` | Quality events | Workflow engine, forms, tickets, approvals, SLA, escalation. Each workflow type (CAPA, Change Control, Deviation, …) is a sub-module | `core` |
| `audit` | Audit management | Audit schedules, programmes, findings | `qms` |
| `dms` | Documents | Controlled documents, approval, periodic review, read and understood | `core` |
| `lms` | Training | Courses, assignments, exams, certificates, training matrix | `core`; document-acknowledgement courses need `dms` |
| `lims` | Laboratory | Samples, testing, specifications, OOS/OOT, QC, CoA, batches, lab inventory. Sub-modules: `lims.stability`, `lims.monitoring`, `lims.batch_release` | `core` |
| `calibration` | Calibration | Instruments, calibrations, out-of-tolerance, in-use checks, MSA | `core` |
| `risk` | Risk management | Registers, assessments, controls, reviews | `core` |
| `integration` | Integrations | ERP interface, future instrument connectors | the module it feeds |

Rules for dependencies:

- A **hard** dependency (for example `audit` needs `qms`) blocks switching the parent off while the child is on.
- A **soft** link (for example OOS raising a CAPA) simply does nothing when the other module is off, and the button is hidden.

## 4. Design

### 4.1 One module registry

A single file in the backend, `backend/src/lib/modules/registry.ts`, is the only place that says what belongs to a module:

- its key, name and description;
- the API path prefixes it owns;
- the permission-key prefixes it owns (for example `calibration_*`, `risk*`, `lms_*`);
- the background jobs it owns;
- its hard dependencies.

Everything else (route guard, permission filter, job scheduler, the frontend) reads this registry. Adding a module later means adding one entry.

### 4.2 Licence

A licence is a signed file the customer uploads in the admin screen.

- **Contents:** customer name, deployment id, issue date, and per module: licensed yes/no, expiry date, plus global limits (named users, sites) and a grace period.
- **Signature:** signed with our private key (Ed25519). The backend ships only the public key and verifies the file offline. No call to our servers, so it works on a customer's closed network.
- **Bound to the deployment:** the licence carries the deployment id (generated at install, shown in the admin screen), so one file cannot be reused at another site.
- **Issuing tool:** a small command-line tool on our side that creates and signs a licence. The private key never enters this repository.
- **Storage:** the uploaded licence is stored in a new `License` table (current plus history), with who uploaded it and when.

Behaviour at the edges, which matters for GxP:

- **Expired module:** goes **read-only**, not dark. Users can still open, print and export records; they cannot create or change them. A regulated company must never lose access to its records.
- **Grace period:** warnings from 30 days before expiry; full use continues during the grace period after expiry; then read-only.
- **User or site limit exceeded:** block creating new users or sites, never block existing ones.
- **No licence or invalid licence:** `core` works so an administrator can log in and upload one; everything else is off.

### 4.3 Toggle

- New table `ModuleSetting` (module key, enabled, changed by, changed at, reason).
- An administrator with a new permission `module.manage` can switch a licensed module on or off.
- Switching **off** hides the module and blocks its API. **No data is deleted.** Switching back on restores everything.
- Every change is written to the audit trail and requires an e-signature with a reason, because it changes what a validated system does.
- The server refuses to switch off a module that another enabled module needs.

### 4.4 Effective state

One function, `moduleState(key)`, returns one of: `on`, `read_only`, `off`, with the reason (`not_licensed`, `expired`, `disabled`, `dependency_off`). It is cached for a short time and cleared when a licence or toggle changes.

### 4.5 Backend enforcement

1. **Route guard.** A middleware `requireModule(key)` is attached where each route group is mounted in `app.ts`. `off` returns 403 with a clear code (`MODULE_DISABLED` or `MODULE_NOT_LICENSED`); `read_only` allows only GET requests.
2. **Permission filter.** `getEffectivePermissionKeys` drops every key that belongs to a module that is off. Because the whole UI already works from permission keys, this single change hides sidebar entries, tabs, buttons and dashboard blocks automatically. For `read_only`, only `.read` keys are kept.
3. **Background jobs.** The worker skips sweeps of modules that are off.
4. **Cross-module calls.** Soft links check `moduleState` first and do nothing if the target is off.
5. **Public endpoints** (CoA verification, calibration label verification) follow the state of their module, but stay readable in `read_only`.
6. **Workflow types.** Each workflow type is a sub-module, so CAPA can be licensed without Change Control. The existing `wf_type.<id>.*` keys are filtered the same way.
7. **Access Control screen.** Permissions of unlicensed modules are shown greyed out with a "not licensed" label, so an administrator understands why a grant has no effect.

### 4.6 Frontend

1. **One call at login:** `GET /api/modules` returns every module with its state, expiry date and limits. Stored in a small store next to the auth store.
2. **Sidebar and tabs:** nothing to build beyond the permission filter, plus hiding whole groups that end up empty.
3. **Route guard:** opening the URL of a module that is off shows a "This module is not available" page with the reason, instead of a broken page.
4. **Read-only banner** on every page of a module in `read_only`, and create/edit buttons hidden.
5. **Admin page "Modules and licence"** under Administration:
   - a card per module with state, expiry, and the on/off switch;
   - licence details (customer, limits, days left) and the deployment id;
   - upload a new licence, with a preview of what will change before it is applied;
   - licence history.
6. **Expiry warnings** to administrators in the notification bell from 30 days before.
7. **Main dashboard** already leaves out modules the user cannot read; it needs no extra work.

### 4.7 What does not change

- No data model of any module changes.
- No module is deleted from the build. Unlicensed code stays in the bundle; it is blocked, not removed. If a customer must not even receive the code, that is a separate, larger piece of work (separate builds) and is not recommended.

## 5. Production readiness (the gaps from the review)

| # | Requirement | What to build |
|---|---|---|
| R1 | Secrets | Rotate the database password and JWT secret; remove them from git history or make the repository private; add secret scanning to CI |
| R2 | Clean data | Remove `DEMO-` records; delete the old `/api/dashboard/overview` endpoint with its hard-coded figure; one clean seed for a new install |
| R3 | Automated tests | Unit and API tests for e-signature, audit trail chain, workflow transitions, access control, licensing, and every calculation; browser tests for one end-to-end flow per module; CI must fail when tests fail |
| R4 | Validation package | URS, functional specification, risk assessment, validation plan, IQ/OQ/PQ scripts, traceability matrix, and a 21 CFR Part 11 / EU Annex 11 assessment. Module toggles and licence changes must be covered |
| R5 | Sign-in security | MFA (authenticator app), SSO (SAML and OIDC), rate limiting on login and on the whole API, session idle timeout |
| R6 | Monitoring | Structured logs, error tracking, health and readiness checks, metrics, alerts |
| R7 | Backup and recovery | Automated database and file backups, a written restore procedure, a restore test with recorded evidence, stated recovery time and recovery point |
| R8 | Integrations | Instrument result import (file-based first, then connectors), a documented ERP interface, an outgoing webhook |
| R9 | Code quality | Lint configuration for the client, split the 4 MB bundle by route, dependency audit that fails the build |
| R10 | Proof | Load test with realistic volumes, external penetration test, fix findings |
| R11 | Release process | Versioned releases, change log, a controlled upgrade and rollback procedure, release notes a customer can use for change control |

## 6. Phases

Estimates are rough and assume two developers; treat them as a starting point, not a commitment.

| Phase | Scope | Estimate |
|---|---|---|
| 0. Stop the bleeding | R1, R2, commit and release the current work | 1 week |
| 1. Module registry and toggles | Registry, `ModuleSetting`, `moduleState`, route guard, permission filter, job skip, soft-link checks, `GET /api/modules`, frontend store and route guard, admin page with switches | 2–3 weeks |
| 2. Licensing | Licence format, signing tool, verification, `License` table, upload with preview, expiry and read-only behaviour, user and site limits, warnings | 2–3 weeks |
| 3. Tests | R3, starting with licensing, e-signature, audit trail and access control | 4–6 weeks, then continuous |
| 4. Security and operations | R5, R6, R7, R9 | 4–5 weeks |
| 5. Validation package | R4, written against the tested system | 6–8 weeks, needs a QA/CSV person |
| 6. Integrations and proof | R8, R10, R11 | 6–8 weeks |

Phases 1 and 2 deliver what was asked for. Phases 3 to 6 are what makes it deployable at a pharma company. A realistic total is five to seven months.

## 7. Risks

- **Hidden coupling.** A module that is off may still be read by another module's code. Mitigation: the tests in phase 1 run the whole test suite with each module switched off in turn.
- **Licence key safety.** If our private key leaks, anyone can make licences. Keep it offline, outside the repository.
- **Lock-out.** A bug in licence checking could lock a customer out of GxP records. Mitigation: `core` always works, expiry is read-only, and there is a documented emergency procedure.
- **Validation scope.** Each combination of modules is a different validated configuration. The validation package should be modular, one section per module, so a customer validates only what is licensed.

## 8. Decisions needed

1. **Granularity:** is licensing per module as in section 3, or also per sub-module (stability, environmental monitoring, batch release, each workflow type)? Recommended: per module plus workflow types and the three LIMS sub-modules.
2. **Licence terms:** named users, concurrent users, or unlimited? Per site? Recommended: named users and sites.
3. **On expiry:** read-only (recommended) or fully blocked?
4. **Deployment model:** one deployment per customer (assumed here), or one shared multi-tenant service? Multi-tenant is a much larger change and is not in this plan.
5. **Who may toggle:** customer administrator within the licence (assumed), or only us?
