# Automated tests

Three suites. All three run in CI (`.github/workflows/ci.yml`) and fail the build when a test fails.

| Suite | Where | Run it | Needs |
|---|---|---|---|
| Backend unit | `backend/tests/unit/` | `cd backend && npm run test:unit` | nothing |
| Backend integration | `backend/tests/integration/` | `cd backend && npm run test:integration` | a throwaway Postgres database (below) |
| Client | `client/src/**/*.test.ts(x)` | `cd client && npm test` | nothing |

Watch mode: `npm run test:unit:watch` (backend), `npm run test:watch` (client).

## The database rule

`DATABASE_URL` in `backend/.env` points at a shared, hosted database. **No test may connect to it.**

- Unit tests and client tests use no database at all.
- Integration tests use only `TEST_DATABASE_URL`, and they **empty every table** of that database at the start of each run. They never read `backend/.env` (it is not loaded during the run).
- `backend/tests/integration/support/db-guard.ts` decides whether a run may start:
  - `TEST_DATABASE_URL` not set: every integration test is skipped and the run says so. In CI this is an error instead, so the pipeline cannot pass by skipping.
  - the host is not `localhost`, `127.0.0.1`, `::1` or `postgres` (the CI service): the run is refused;
  - the database name does not contain `test`: refused;
  - it is the same database as `DATABASE_URL` or `DIRECT_URL` in `backend/.env`: refused.
- The guard itself is covered by `backend/tests/unit/integration-db-guard.test.ts`.
- Integration tests create their own users with a password that exists only in the test code. Never put an account or password from a real environment into a test.

### Running the integration tests locally

You need a local Postgres (16 is what CI uses).

```sh
createdb qk_kaizen_integration_test
export TEST_DATABASE_URL="postgresql://<your local user>@localhost:5432/qk_kaizen_integration_test"

cd backend
# Apply the migrations to the test database. The override is for this one command only.
DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL" npx prisma migrate deploy

npm run test:integration
```

Repeat the `migrate deploy` line after a new migration is added. `TEST_DATABASE_URL` belongs in your shell, not in `backend/.env`.

## What each suite covers

### Backend unit (`backend/tests/unit/`)

Pure logic with no database: LIMS calculations and statistics, password policy, session and token lifetime rules, MFA secrets and the MFA sign-in steps (database mocked), SSO, rate-limit keys, log redaction, request metadata, module licence verification and module states, instrument import parsing, webhooks, client error reports, and the integration-test database guard.

### Backend integration (`backend/tests/integration/`)

The real Express app (`buildApp()`), called over HTTP with supertest, on a real Postgres database.

| File | What it proves |
|---|---|
| `auth.test.ts` | Sign-in works and returns a usable token. A wrong password counts against the account; the account locks at the limit and then refuses the right password; it opens again when the lock has run out. A deactivated account is refused. A protected route needs a valid token. Unknown address and wrong password get the same answer. Self-registration is closed. Each refusal is in the audit trail with its reason. |
| `permissions.test.ts` | A guarded route answers 403 without the permission and works with it, for reads and writes; a refused write changes nothing. A per-user DENY wins over the role; a per-user GRANT adds to it. SUPER_ADMIN passes. |
| `module-licensing.test.ts` | With `LICENSE_REQUIRED=true` and no licence, every module route in the registry answers 403 `MODULE_NOT_LICENSED` while sign-in, `/api/modules` and platform routes keep working, and module permissions are removed even from SUPER_ADMIN. A licence that is forged, edited, for another installation, or signed off with the wrong password is rejected and nothing is installed. A valid licence puts each module in the right state (on, in grace, read-only, not licensed). A read-only module allows GET and refuses POST/PUT/PATCH/DELETE with `MODULE_READ_ONLY`. Switching a module off needs `module.manage`, a reason and the password, yields `MODULE_DISABLED` for everyone, and leaves a signed audit entry; switching it back on works. Licences are signed with a key pair made during the run; the vendor's signing key is never used. |
| `esignature.test.ts` | A signed action with a wrong password, no password, a short reason, or the account password when a signature PIN is enrolled is refused and leaves no setting, no signature and no audit entry. With the right password the change is made and the signature is stored with user, meaning and reason, linked to its audit entry. A stored signature cannot be deleted. |
| `audit-trail.test.ts` | Creating a record writes an entry with user, role, time and session. Updating it writes one entry per changed field with the old and the new value, and none for an unchanged field. A refused change writes nothing. No password hash reaches the trail. The database itself refuses UPDATE and DELETE on audit entries. |
| `form-builder.test.ts` | Order and every setting survive publishing. A draft is never shown to people filling the form, and an out-of-date draft is refused. A form with answers or in an audit gets a new version and the old one stays as it was. A form with problems, or without a reason from the second publish on, is refused. Final answers are checked, saved drafts are not. |
| `ticket-workflow.test.ts` | One record type from nothing to a closed ticket, all through the API: create the type (its permission keys appear), create actions, build and activate a three-stage workflow, raise a ticket, move it through each stage, close it. Also: an invalid workflow is refused; only holders of the type's keys can raise, read or move tickets; an action reserved for a role is refused to others; a closed ticket cannot be moved; the stage history and the audit trail name who did each step and why. |

### Client (`client/src/`)

vitest + Testing Library on jsdom. The API module is mocked; no request leaves the test.

| File | What it proves |
|---|---|
| `stores/authStore.test.ts` | `hasPermission` matches whole keys only. Sign-in opens a session and maps the server user; a refusal leaves the user signed out. With MFA, the password step returns a challenge and opens no session; the code step opens it. Logout clears everything. `refreshUser` takes new permissions and keeps the user when the request fails. |
| `components/layout/ModuleGuard.test.tsx` | A module that is off blocks its pages with the reason; the most specific module decides (`/lims/stability` before `/lims`); whole path segments only. A read-only module shows the page under a banner. A module that is on shows the page only. The expiry notice is shown only to licence managers. |
| `lib/useIdleLogout.test.tsx` | With a faked clock: warning before the limit, sign-out at the limit, activity restarts the count, activity during the warning does not, both dialog buttons, activity in another tab, the warning is at most half of the idle period, the built-in limit when the server gives none, token refresh in the second half of its life, clean-up on unmount. |
| `lib/lazyPage.test.tsx` | Loader, then page. A chunk that fails to load reloads the page once, not again within 30 seconds, again after that; the error is always shown. |
| `components/dashboard/kit.test.tsx` | `plural`, `pretty`, `shortDate`, `monthLabel`, `weeks`; empty states and scaling of `Bars` and `Donut`; alert ordering and counts; worklist ordering (late first); snapshot rows. |
| `features/admin/modules/ModulesTab.test.tsx` | The switch of an unlicensed module is disabled; all switches are disabled without `module.manage`. Switching opens the sign dialog; the confirm button stays disabled until the reason has 10 characters (spaces not counted) and a password is entered; the request carries module, new state, trimmed reason and password; cancel sends nothing. |

## What is still not tested

This is the honest list. None of the following has an automated test today.

**Backend**

- LIMS business flows over HTTP: sample registration, result entry, review and approval, OOS/OOT investigations, specifications, CoA, stability, batches and batch release, lab inventory, monitoring. Only the calculation and statistics functions are unit-tested.
- DMS (document lifecycle, approval, periodic review), LMS (courses, exams, training matrix), calibration, risk and the audit-management module.
- E-signatures inside those modules (`signStep` / `commitSignature` call sites). The signature check itself is tested through the module switch and the licence install only.
- MFA enrolment and sign-in with a code, SSO sign-in, password expiry, change of password and session refresh over HTTP (unit level only).
- Rate limiting in a running app (it is switched off when `NODE_ENV=test`; only its key logic is unit-tested).
- Workflow engine beyond the straight path: parallel branches (fork/join), decisions, reject, return, hold/resume, reassign, approval policies, SLA timers and escalation, stage forms, child tickets.
- The audit hash chain: sealing and verification. The integration run also removes the one audit entry that a migration inserts.
- Licence limits (named users, sites), the licence expiry notices, licence history and preview endpoints.
- Per-site data scoping, department-level permissions, the access-analysis endpoints.
- ERP, instrument and webhook integrations against a real counterpart; background jobs (BullMQ worker, sweeps); file upload and download.
- Migrations against a database that already holds data, backup and restore, performance and load.

**Client**

- Pages and forms in general: only the six files above are tested. No test renders a LIMS, DMS, LMS, calibration, risk or ticket screen.
- Routing and the permission-based menus (`App.tsx`, sidebar), the API hooks, the axios interceptors (401 handling).
- The licence install dialog and licence history in `ModulesTab`.
- No browser end-to-end test exists (Playwright is installed at the repository root but has no tests), so nothing checks the client and the server together.

**Tooling**

- Backend test files are not type-checked by `npx tsc --noEmit` (`tsconfig.json` covers `src/` only); vitest runs them without type checking.
- No coverage measurement is configured, so there is no coverage figure to quote.
- These tests are not the validation package: there is no URS, no traceability from requirement to test, and no IQ/OQ/PQ protocol. They can serve as evidence inside one, once the requirements are written.
