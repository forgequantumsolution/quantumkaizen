# Release and Upgrade

Status: draft prepared 2026-12-27. This document defines the release process the supplier intends to follow. **It has not yet been used: no release has been made under it** (KNOWN-GAPS.md, KG-074). Section 10 states how releases are actually produced today.

Audience: the customer's IT operations, QA and change control; the supplier's developers.

## 1. Principles

1. A customer runs only a **released version**: a build identified by a version number, a git tag, and image digests, described by release notes.
2. Every change between two released versions is listed in `CHANGELOG.md`, in language a QA reviewer can assess.
3. Every change that affects a GxP function names the requirements (URS ids) it touches, so that the customer can decide what to retest.
4. The database is backed up before every upgrade, and the upgrade is done on a validation environment before production.
5. The customer, not the supplier, decides when to upgrade, under the customer's change control. Nothing updates itself.

## 2. Versioning

Version numbers have the form `MAJOR.MINOR.PATCH` (for example `1.4.2`). The meaning is defined by impact on the customer's validated state, not by technical size.

| Part | Increased when | Typical customer impact |
|---|---|---|
| MAJOR | A change that alters or removes existing GxP behaviour, changes stored records in a way that is not purely additive, removes a function, or needs customer action beyond a standard upgrade (re-configuration, data conversion) | Full impact assessment; revalidation of affected modules; possibly updated SOPs and training |
| MINOR | New functions or new modules; changes to existing functions that are compatible; additive database changes | Impact assessment; OQ of the new or changed functions; regression tests of section 7 |
| PATCH | Corrections of defects and security fixes, with no new function and no change of intended behaviour | Impact assessment; retest of the corrected function; regression tests of section 7 |

Rules:

- The version is recorded in `package.json` (root, `backend`, `client`) and as git tag `vMAJOR.MINOR.PATCH` on the commit that is built.
- Container images carry the version tag and are also identified by their immutable digest (`sha256:...`). The digest, not the tag, is the identity recorded in IQ-02.
- A version, once released, is never rebuilt or changed. A correction is a new PATCH version.
- Pre-release builds carry a suffix (`1.5.0-rc.1`) and are not for production or validation.
- The licence file format has its own version (`QKL1`) and is independent of the software version.
- Database migrations are identified by their directory name under `backend/prisma/migrations/` (a time stamp and a name). The release notes list the migrations added and name the last one.

## 3. Change log and release notes

### 3.1 Change log format

`CHANGELOG.md` in the repository root, newest version first. One section per version, with the release date (ISO format). Changes not yet released are under "Unreleased". Within a version, entries are grouped under these headings, in this order; empty headings are omitted.

| Heading | Content |
|---|---|
| GxP impact summary | Two or three sentences: which modules are affected, whether behaviour of existing functions changes, whether customer action is needed |
| Added | New functions |
| Changed | Changes to existing functions |
| Fixed | Corrected defects, each with the effect the defect had on records or decisions |
| Removed / Deprecated | Functions removed, or to be removed in a later version |
| Security | Security corrections. A vulnerability is described so that the customer can assess exposure, without exploit detail |
| Database | Migrations added (names); whether each is additive only; any conversion of existing data; expected duration on a large database if known |
| Configuration | New, changed or removed server settings (environment variables) with defaults; new or changed permission keys and which roles need them |
| Known issues | Defects known at release, with workaround |
| Validation documents | Which documents of `docs/validation/` changed and why; new, changed or closed known-gap items (KG ids) |

Each entry has this form:

```
- [Module] What changed, in user terms. Requirements: URS-xxx-nnn. Risk item: RA-nn. Tests: OQ-xxx-nn. (Reference: internal change id)
```

The requirement, risk and test ids are those of `docs/validation/`. An entry for a GxP function without these ids is incomplete and blocks the release (section 9).

### 3.2 Release notes

The release notes are the change log section of the version plus:

| Item | Content |
|---|---|
| Identification | Version; git tag and full commit id; image names with digests (API and worker image, web image); build date |
| Compatibility | Supported direct upgrade paths ("from 1.3.x or 1.4.x"); Node.js, PostgreSQL and Redis versions built and tested with |
| Last migration | Name of the last migration, for IQ-03 |
| Supplier test summary | What the supplier ran against this build: automated test results (number run, passed, failed), manual tests, open defects. If something was not tested, it says so. |
| Upgrade instructions | Any step beyond section 4 |
| Rollback | Whether rollback is possible by restoring the pre-upgrade backup only, or also by redeploying the old version on the upgraded database (section 5) |
| Documents | List of the documents of the validation package with their state at this version |

## 4. Upgrade procedure (customer)

Perform first on the validation environment, then, after the tests of section 7 and the customer's approval, on production with the same steps and the same build.

| Step | Action | Record |
|---|---|---|
| 1 | Raise a change record. Attach the release notes. Assess impact from the change log (section 8). | Change no. |
| 2 | Confirm the version being left is a supported upgrade source for the new version. | |
| 3 | Confirm the images or build to be installed have the digests stated in the release notes. | Digests |
| 4 | Announce the downtime. At the start, stop user access. | |
| 5 | Stop the API and the worker so that nothing writes to the database. | Time |
| 6 | Take a backup with `scripts/backup.sh`. Verify its checksum. Copy it off the database host. Record the backup set name. **Do not continue without a verified backup.** | Backup set |
| 7 | Record the current version (image digests) and the current last migration (`npx prisma migrate status`). | |
| 8 | Apply new or changed server settings named in the release notes. | |
| 9 | Deploy the new version. Database migrations are applied by `npx prisma migrate deploy` (run by `deploy/deploy.sh` before the new containers start, or at start on the Render path). | Output |
| 10 | Confirm `npx prisma migrate status` reports the database up to date and the last migration equals the release notes. | |
| 11 | Start API and worker. Check `/health/ready` (or `/health`), and the worker log for registered schedules. | |
| 12 | Install a new licence if the release notes or a new module require one (Settings > Modules and licence). Assign new permission keys to roles as approved in the change. | |
| 13 | Execute the regression checks of section 7 and the tests the impact assessment requires. | Test records |
| 14 | Release to users. Close the change with the evidence. Keep the pre-upgrade backup until the change is closed, and at least for the retention period of section 2 of backup-and-restore.md. | |

Notes on the supplied deployment paths:

- **VPS path** (`deploy/deploy.sh`): takes its own plain SQL dump before migrating and stops if that fails. Step 6 is still required: that dump has no checksum, stays on the same host, and is taken while the old version may still be serving users. The script also runs two reference-data seed scripts for the Risk module on every deployment (`prisma/seed-risk-workflow.ts`, `prisma/seed-risk-master.ts`); they are written to do nothing when the data exists, and a failure of either is reported as a warning and does not stop the deployment. Include their effect in the impact assessment.
- **Render path** (`render.yaml`): migrations run when the new version starts; there is no backup step (KG-081). Steps 5 and 6 must be done by hand before the deployment is triggered.

## 5. Rollback

### 5.1 What can and cannot be undone

Database migrations only go forward. The software has no "down" migrations. After step 9 the database has the structure of the new version.

| Situation | Rollback method | Data entered since the upgrade |
|---|---|---|
| Upgrade failed before or during migration (step 9), users not yet readmitted | Restore the pre-upgrade backup into a new empty database (`scripts/restore.sh`), start the **old** version against it | None was entered |
| Upgrade completed, defect found before users were readmitted | Same as above | None was entered |
| Defect found after users have worked on the new version | Preferred: stay on the new version and correct forward with a PATCH release. Restoring the pre-upgrade backup **loses every record, audit trail entry and signature created since the upgrade**; it needs QA approval and a deviation, and the lost records must be reconstructed. | Lost on restore |
| Release notes state that the old version runs on the upgraded database (additive migrations only) | Redeploy the old version's images without restoring | Kept, but records of new functions are not visible in the old version |

Never start an older version against a database that a newer version has migrated, unless the release notes of the newer version say this is supported.

### 5.2 Rollback procedure (restore method)

1. Decide and approve under the change record (system owner and QA). Record the reason.
2. Stop API and worker.
3. If users have worked on the new version, take a backup of the database as it is and keep it.
4. Restore the pre-upgrade backup into a new empty database (backup-and-restore.md, section 5).
5. Restore the previous server settings.
6. Deploy the previous version by its image digests, with the application pointed at the restored database.
7. Perform the checks after a restore (backup-and-restore.md, section 5.4) and the regression checks of section 7.
8. Release to users. Record the period of lost data, if any, and raise the deviation.

A rollback must be rehearsed on the validation environment as part of the first upgrade the customer performs. It has not been tested by the supplier.

## 6. Keeping the validation package in step

For each release the supplier updates, in the same commit as the change or before the tag:

| Document | Updated when |
|---|---|
| `KNOWN-GAPS.md` | A gap is closed (the entry is kept and marked closed with the version), changed or found |
| `01-user-requirements-specification.md` | The status of a requirement changes; a requirement is added |
| `02-functional-specification.md` | Behaviour described there changes |
| `03-risk-assessment.md` | A function is added, or a basis for a rating changes |
| `06-oq-protocol.md` (and 05, 07) | A test's steps or expected results change; a test is added; an "Expected to FAIL" or "In progress" note no longer applies |
| `08-traceability-matrix.md` | Any of the above |
| `09-part11-annex11-assessment.md` | A clause's assessment or evidence changes |

A released version of the package carries the software version it describes in the status line of each document. The customer treats a changed supplier document as input to their own controlled copy; it does not replace an approved customer document by itself.

## 7. Regression checks after every upgrade

Minimum set, whatever the change. The impact assessment adds the tests of the changed functions.

| Check | Protocol reference |
|---|---|
| Installed version and digests equal the release notes | IQ-02 |
| Database at the released level | IQ-03 |
| Audit trail protection triggers present | IQ-04 |
| Mandatory and security configuration unchanged or changed as approved | IQ-05, IQ-06 |
| Licence and module states as before | IQ-07 |
| Health checks; worker running | IQ-08, IQ-09 |
| Backup still runs after the upgrade | IQ-13, OQ-BKP-01 step 1 to 3 |
| Sign-in, lockout, a permission refusal | OQ-ACC (one positive, one negative test chosen by QA) |
| An audit trail entry is written for a change; the integrity check is intact | OQ-ATR (capture test and integrity test) |
| A signed step asks for the password and refuses a wrong one | OQ-ESG (one test) |
| One end-to-end scenario per module in use | PQ scenario of that module |

For a MAJOR version, or when the change log shows a change to the audit trail, electronic signature, access control or licensing functions, the corresponding OQ sections are executed in full.

## 8. What the customer needs for change control

The supplier provides, for each release:

| Item | Use in the customer's change control |
|---|---|
| Release notes (section 3.2) | Identification of what is installed |
| Change log with URS, risk and test ids per entry | Impact assessment: which requirements and risks are touched, which tests to repeat |
| List of migrations and whether each is additive | Assessment of effect on existing records; rollback planning |
| List of configuration and permission changes | Update of the configuration specification and the access matrix |
| Supplier test summary | Input to the decision on depth of customer testing |
| Updated validation documents | Update of the customer's controlled copies |
| Known issues | Procedural controls |
| Security notices between releases | Unplanned (emergency) changes |

The customer's change record should contain:

1. Reason for the upgrade and the version from / to.
2. Impact assessment per module in use: GxP functions affected, records affected, SOPs and training affected, interfaces affected.
3. Risk assessment of the change, with reference to the items of 03-risk-assessment.md.
4. Test plan: regression checks of section 7 plus tests of affected functions; acceptance criteria.
5. Evidence of the upgrade on the validation environment: executed tests, deviations.
6. Backup set name and its verification; rollback plan and decision point.
7. Approval before production (system owner, QA).
8. Evidence of the production upgrade: steps of section 4 with times, IQ checks.
9. Updated documents: configuration specification, traceability matrix, SOPs, training records.
10. Closure, with a statement that the system remains in a validated state.

Changes that are **not** software upgrades also go through change control, because they change the validated configuration and take effect at once in the system: a new workflow version (KG-101), role and permission changes, switching a module on or off, installing a licence, changes to specifications, calibration plans and risk frameworks, and changes to server settings.

Emergency changes (a security fix that cannot wait): the same steps, with approval and testing compressed as the customer's procedure allows, and the full record completed afterwards.

## 9. Supplier release checklist

A version is released only when every line is done. The completed checklist is kept with the release.

| No. | Item | Done (initials, date) |
|---|---|---|
| 1 | All changes of the release are merged; the working copy contains nothing uncommitted | |
| 2 | Version number chosen by the rules of section 2 and set in the three `package.json` files | |
| 3 | `CHANGELOG.md`: "Unreleased" entries moved under the version with the date; every GxP entry has URS, risk and test ids | |
| 4 | Server build completes with no TypeScript errors (the pipeline currently tolerates them; a release must not) | |
| 5 | Unit tests pass; result recorded (number run, passed, failed) | |
| 6 | Dependency vulnerability scan reviewed; open findings listed in the release notes | |
| 7 | Secret scan clean | |
| 8 | Migrations: each new migration reviewed; applied to a copy of a database at the previous version; `prisma migrate status` clean | |
| 9 | Upgrade from each supported source version rehearsed, including backup and restore of the pre-upgrade backup | |
| 10 | Supplier functional tests of changed functions executed; results recorded | |
| 11 | Validation documents updated (section 6) | |
| 12 | Git tag created on the built commit; images built from the tag; digests recorded | |
| 13 | Release notes written (section 3.2) and reviewed by a second person | |
| 14 | No demonstration seed script is part of the installation instructions | |

## 10. Current state compared with this procedure

Stated so that a customer or auditor is not misled:

| Topic | Today |
|---|---|
| Released versions | None. `package.json` shows 1.0.0 and has never been changed. The repository has no version tag. |
| How builds are produced | The VPS workflow (`.github/workflows/deploy-vps.yml`) builds and deploys on every push to one development branch and tags images with the short commit id (`sha-xxxxxxxx`). A tag-based workflow (`.github/workflows/deploy.yml`, triggered by `v*` tags) exists but no such tag has been pushed. |
| Change log | `CHANGELOG.md` was created with this document. Earlier history is in git commit messages only and has not been written up. |
| Build pipeline | `.github/workflows/ci.yml` runs for the `main` branch only, tolerates TypeScript errors in the server build, and does not fail on dependency vulnerabilities (KG-072). |
| Supplier test summary | None exists (KG-072, KG-073). |
| Upgrade and rollback rehearsal | Never performed (KG-080). |
| Second-person review of code or releases | No record in the repository. |

Until the first release is made under this procedure, a deployment can be identified only by its commit id, and IQ-02 will record a deviation.
