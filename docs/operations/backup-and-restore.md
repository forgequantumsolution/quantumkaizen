# Backup and Restore

Status: draft prepared 2026-12-27. The scripts described here were checked for shell syntax only. They have never been run, and no restore has ever been tested (KNOWN-GAPS.md, KG-080). Treat this document and the scripts as unqualified until the customer has executed OQ-BKP-01 and OQ-BKP-02 (docs/validation/06-oq-protocol.md).

Audience: the customer's IT operations and QA.

## 1. What must be backed up

### 1.1 The database: all application data

Quantum Kaizen keeps everything in one PostgreSQL database:

| Data | Where in the database |
|---|---|
| All records of all modules | Their tables |
| Audit trail, electronic signatures, audit-trail reviews | `AuditTrailEntry`, `ESignature`, `AuditTrailReview` |
| Controlled document files (up to 8 MB each) | `DocumentVersion.fileData` |
| Training content files | `LmsContentAsset.fileKey` |
| Laboratory raw data files (up to 10 MB each, with SHA-256) | `LimsFile.content` |
| Organisation logo | `Organization.logoUrl` |
| Users, roles, permissions, workflows, forms, master data, installed licences, module switches | Their tables |

The application writes no files to disk and uses no object storage. **One consistent database dump is therefore a complete backup of application data.** There is no second location to keep in step.

Consequence: the database, and each backup, grows with every uploaded file. Plan storage accordingly (section 2).

### 1.2 Not in the database: back up separately

| Item | Why it matters | How |
|---|---|---|
| Server configuration (`.env` or the platform's settings): `DATABASE_URL`, `JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `ERP_API_KEY`, `LICENSE_PUBLIC_KEY` if set, identity-provider settings, all other settings | With a different `JWT_SECRET` every open session ends (users sign in again). Authenticator secrets (MFA, In progress, KG-010) are encrypted with `MFA_ENCRYPTION_KEY`, or with a key derived from `JWT_SECRET` when that is not set; if the key is lost, the stored secrets cannot be read and every user must enrol again. Without the other settings the system does not behave as qualified. | Customer secret store, with its own backup. Never store secrets next to the database backups. |
| Licence file(s) received from the supplier | Installed licences are in the database, but keep the originals | Document control |
| Reverse proxy and TLS configuration, certificates | Needed to rebuild the service | Infrastructure backup |
| The software release itself (image tags and digests, or build archive) and its release notes | A database can only be restored to the software version that matches its migration level, or a later one | Image registry / artefact store |
| Redis | Holds only job queues. Not backed up. After a restore the worker recreates its schedules at start. | None |

## 2. Backup configuration: to be completed by the customer

This table is the approved configuration. IQ-13 checks the installation against it.

| Item | Value (customer to complete) | Notes |
|---|---|---|
| Recovery point objective (RPO): maximum acceptable loss of data, as time | ____________ | With one dump per day the RPO cannot be shorter than 24 hours plus the dump duration. A shorter RPO needs continuous archiving (section 9). |
| Recovery time objective (RTO): maximum acceptable time from the decision to restore until users can work | ____________ | Must be shown by a restore test (section 6). Includes provisioning the database, restore time, application start and checks. |
| Backup schedule (time, time zone, frequency) | ____________ | Outside peak use. |
| Backup host and operating-system account | ____________ | Not readable by other users (the connection string is visible in the process list while the scripts run). |
| Scheduler entry (cron line or job name) | ____________ | |
| `BACKUP_DIR` | ____________ | Not inside the application or web directory. Not on the database server's data disk. |
| `BACKUP_RETENTION_DAYS` (local) | ____________ | Default 30. |
| Off-site copy: mechanism, destination, frequency | ____________ | A backup on the same host or disk as the database does not survive the loss of that host. |
| Off-site retention | ____________ | Set from the customer's record-retention policy. Backups are for recovery; they are not an archive (KG-051). |
| Encryption of backups at rest and in transfer | ____________ | The scripts do not encrypt. Dumps contain all GxP records and password hashes. |
| Who is alerted when a backup fails, and how | ____________ | The script reports failure by exit code only (section 4.3). |
| Restore test frequency | ____________ | At least yearly, and after any change to the backup method, database version or hosting. |
| Expected dump size and growth | ____________ | Record at each restore test. |
| Database connection used for backup | `BACKUP_DATABASE_URL` / `DIRECT_URL` / `DATABASE_URL` (circle) | Direct connection, not a connection pooler. A read-only database account with rights to read all tables is sufficient for backup. |

Approved by (IT): ____________ Date: ________  Approved by (QA): ____________ Date: ________

## 3. Tools and prerequisites

| Requirement | Detail |
|---|---|
| `pg_dump`, `pg_restore`, `psql` | PostgreSQL client tools, major version equal to or higher than the database server (the supplier builds against PostgreSQL 16) |
| `bash`, `awk`, and `sha256sum` or `shasum` | Standard on Linux and macOS |
| Network access from the backup host to the database | |
| Scripts | `scripts/backup.sh`, `scripts/restore.sh` from the release. They are delivered without the executable bit: run them as `bash scripts/backup.sh`, or set the bit for the backup account only. |

Hosted database services (for example Neon, named in the supplied `render.yaml`) offer their own backup and point-in-time recovery. Those can replace or add to the scripts here. If they are used as the primary backup, the customer must qualify them in the same way: a tested restore with recorded evidence.

## 4. Taking a backup

### 4.1 Command

```
BACKUP_DIR=/path/to/backups \
BACKUP_RETENTION_DAYS=30 \
DATABASE_URL='postgresql://...' \
bash scripts/backup.sh
```

The script reads the connection string from `BACKUP_DATABASE_URL`, else `DIRECT_URL`, else `DATABASE_URL`. It never reads a file and never prints the connection string. Query parameters that only Prisma understands (`schema`, `pgbouncer`, `connection_limit`) are removed; `sslmode` is kept.

### 4.2 What it does

1. Refuses to start if a required setting or tool is missing, or if another backup is running (lock directory in `BACKUP_DIR`).
2. Records the database name, server version, the last applied migration and the row counts of `AuditTrailEntry`, `ESignature`, `AuditTrailReview`, `DocumentVersion`, `LimsFile`, `LmsContentAsset`, `User` and `Ticket`.
3. Runs `pg_dump` in custom format (compressed) into a temporary `.part` file. `pg_dump` takes a consistent snapshot; users can keep working.
4. Reads the dump back with `pg_restore --list` to confirm it is a readable archive.
5. Calculates the SHA-256, then renames the file to `.dump` and writes the `.sha256` and `.manifest` files.
6. Only after success: removes backup sets of the same database older than `BACKUP_RETENTION_DAYS`. The set just written is never removed.

If any step up to 5 fails, the `.part` file is deleted and no `.dump` file exists.

### 4.3 Result

| File | Content |
|---|---|
| `qk-<database>-<UTC time>.dump` | The backup |
| `qk-<database>-<UTC time>.sha256` | Checksum, in the format `sha256sum -c` reads |
| `qk-<database>-<UTC time>.manifest` | Start and end time (UTC), database, server and tool versions, host, size, checksum, last migration, row counts |

| Exit code | Meaning | Action |
|---|---|---|
| 0 | Backup written | Copy the three files off-site |
| 1 | Configuration or tool problem, or another backup running | Correct and rerun |
| 2 | Backup failed; nothing written | Investigate at once; rerun |
| 3 | Backup written, but old sets could not be removed | Check disk space and permissions |

The script does not send alerts and is not connected to the application's alerting (docs/operations/monitoring-and-alerting.md). The scheduler or monitoring system must raise an alert on any exit code other than 0, and on the absence of a new backup set after the scheduled time.

### 4.4 Routine checks

| Check | Frequency |
|---|---|
| A new backup set exists and `sha256sum -c <file>.sha256` passes | Daily (automated) |
| Off-site copy exists and its checksum passes | Daily (automated) |
| Free space in `BACKUP_DIR` and off-site | Weekly |
| Row counts in the manifest do not fall from one backup to the next for `AuditTrailEntry` and `ESignature` (they can only grow) | Weekly |
| Restore test (section 6) | As set in section 2 |

Row counts in the manifest are taken immediately before the dump. If users are working during the backup, the dump may contain slightly more rows than the manifest states.

## 5. Restoring

### 5.1 Decide first

A restore returns the system to the time of the backup. Everything entered afterwards is lost, including audit trail entries and signatures. Before restoring production:

1. Open an incident record. Get the approval required by the customer's procedure (system owner and QA).
2. Stop the application (API and worker) so that no user is working.
3. If the damaged database can still be read, take a backup of it as it is and keep it. It is evidence, and it may allow records entered after the last good backup to be recovered or re-entered.
4. Identify the backup set to use and record why.
5. Record the period of data loss (from the backup time to the stop). Process owners must reconstruct records of that period from paper or other sources under a deviation.

### 5.2 Prepare the target

Restore into a **new, empty database**, not over the damaged one. Then point the application at the new database. This keeps the damaged database available and makes the restore repeatable.

The software version started against the restored database must be the version that took the backup, or a later one. Compare `last_migration` in the manifest with the release notes. Never start an older version against a newer database.

### 5.3 Command

```
RESTORE_DATABASE_URL='postgresql://.../new_database' \
bash scripts/restore.sh /path/to/qk-<database>-<time>.dump --confirm <new database name>
```

The script:

1. Takes the target from `RESTORE_DATABASE_URL` only. It never uses `DATABASE_URL` as the target, and it stops if the target is the same as `DATABASE_URL` or `DIRECT_URL` unless `--allow-live-target` is given.
2. Verifies the dump against its `.sha256` file. No checksum file, or a mismatch: nothing is restored.
3. Connects, reads the real name of the target database, and requires `--confirm` to equal it. Without `--confirm` it prints the name and stops.
4. Requires the target to be empty. `--clean` overrides this and replaces existing objects.
5. Runs `pg_restore` in a single transaction without owner and privilege statements. If it fails, the target is unchanged.
6. Prints the row counts of the restored database beside the manifest values, the last migration, and whether the three audit trail protection triggers are present.

| Exit code | Meaning |
|---|---|
| 0 | Restored; counts equal the manifest; triggers present |
| 1 | Refused; nothing changed |
| 2 | `pg_restore` failed |
| 3 | Restored, but a count differs, the manifest is missing, or a trigger is missing. Assess before use. |

### 5.4 Checks after a restore

Complete these before users are let back in. They are the same checks as in the evidence form (section 7).

| No. | Check | Expected |
|---|---|---|
| 1 | Row counts printed by the script | Equal to the manifest (or higher, with explanation, if users were active during the backup) |
| 2 | `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname LIKE '%append_only';` | Three rows, each enabled |
| 3 | `npx prisma migrate status --schema prisma/schema.prisma` in the API container, against the restored database | Up to date; no pending or failed migration |
| 4 | Start API and worker; `/health/ready` (In progress, KG-062) or sign in | Ready; sign-in works |
| 5 | Audit trail integrity check: Audit Trail screen, or `GET /api/audit-trail/chain` | Intact |
| 6 | Newest audit trail entry | Its time is at or just before the backup time |
| 7 | Open one controlled document that has a file, and one laboratory raw data file; compare the raw data file's SHA-256 with the value shown in the application | File opens; checksum equal |
| 8 | Open one signed record (for example an approved document or a released batch) | Signatures shown with name, time, meaning |
| 9 | Settings > Modules and licence | Licence and module switches as before (In progress, KG-001) |
| 10 | Worker log | Scheduled jobs registered; no error |

### 5.5 If the restore fails

These are possibilities that have not been tested (KG-080); the first restore test will show which apply.

| Symptom | Likely cause | Action |
|---|---|---|
| Error on a `CREATE EXTENSION` statement | The target account may not create the extension | Have the database administrator create the extension in the empty target first, then rerun with `--clean` |
| Error that schema `public` already exists, or on a comment on it | Difference in how the source and target servers treat the default schema | Restore with `pg_restore` by hand, omitting that entry (`pg_restore --list`, edit, `--use-list`); record the deviation; report to the supplier |
| `pg_restore: unsupported version in file header` | Client tools older than the tools that wrote the dump | Use client tools of the version in the manifest or later |
| Very long restore | Large file content in the database | Record the time; compare with the RTO; consider section 9 |

## 6. Restore test procedure

Purpose: to prove, with recorded evidence, that a backup can be restored and that the recovery objectives of section 2 can be met. A backup that has not been restored is not known to be usable.

**When:** during validation (OQ-BKP-02), then at the frequency in section 2, and after any change to the backup method, database major version or hosting.

**Where:** a restore-test environment separate from production: an empty database and an application instance of the production release. Never restore over production for a test.

**Steps:**

1. On production, shortly before the backup that will be tested, record the reference values of part B of the evidence form: counts of audit trail entries and signatures, one named document with a file, one named raw data file with its SHA-256, the result of the audit trail integrity check, the newest audit trail entry.
2. Let the scheduled backup run (or run it). Record the backup set name and the manifest values.
3. Retrieve the backup set **from the off-site copy**, not from the local directory. This tests the whole chain.
4. Negative test (at validation, and whenever the scripts change): alter one byte of a copy of the dump and run the restore on the copy. It must be refused for checksum mismatch.
5. Note the start time. Run `scripts/restore.sh` into the empty test database (section 5.3).
6. Start the application against the restored database.
7. Perform the checks of section 5.4 and compare with the reference values.
8. Note the end time: the moment a user could work again.
9. Calculate achieved recovery time (step 5 to step 8, plus the customer's estimate of time to decide and to provision a database in a real event) and achieved recovery point (time between the backup and the simulated loss).
10. Complete and sign the evidence form. A failed check is a deviation.
11. Destroy the restore-test database, or keep it under the same access control as production. It contains production data.

## 7. Restore test evidence form

**Restore test no.:** __________  **Reason:** validation / periodic / after change (circle)  **Change or protocol reference:** __________

### Part A: backup set

| Item | Value |
|---|---|
| Source environment and database | |
| Backup set name | |
| `started_utc` / `finished_utc` from the manifest | |
| `dump_bytes` | |
| `dump_sha256` | |
| `last_migration` | |
| `server_version` / `pg_dump_version` | |
| Retrieved from (off-site location) | |
| Software release installed in the test environment | |
| Target database and server version | |

### Part B: reference values and results

| No. | Check | Reference (source, before backup) | Result (restored) | Pass / Fail |
|---|---|---|---|---|
| 1 | Checksum verified by `restore.sh` | n/a | | |
| 2 | Altered copy refused (when performed) | n/a | | |
| 3 | Rows in `AuditTrailEntry` | | | |
| 4 | Rows in `ESignature` | | | |
| 5 | Rows in `DocumentVersion` | | | |
| 6 | Rows in `LimsFile` | | | |
| 7 | Rows in `User` / `Ticket` | | | |
| 8 | Last migration; `prisma migrate status` up to date | | | |
| 9 | Three append-only triggers enabled | 3 | | |
| 10 | Application starts; sign-in works | n/a | | |
| 11 | Audit trail integrity check | | | |
| 12 | Newest audit trail entry (id and time) | | | |
| 13 | Document (number: ________) file opens | | | |
| 14 | Raw data file (name: ________) SHA-256 | | | |
| 15 | Signed record (number: ________) shows its signatures | | | |
| 16 | Licence and module switches | | | |

### Part C: recovery objectives

| Item | Value |
|---|---|
| Restore started (date, time, time zone) | |
| Users could work (date, time) | |
| Restore duration | |
| Estimated additional time in a real event (decision, provisioning) | |
| **Achieved recovery time** | |
| **RTO from section 2** | |
| RTO met (yes / no) | |
| Backup time | |
| Simulated time of loss | |
| **Achieved recovery point** | |
| **RPO from section 2** | |
| RPO met (yes / no) | |

### Part D: conclusion

Deviations (number and description): ______________________________________________

Test database destroyed or secured (date, by): ____________________

Conclusion: restore test passed / failed (circle)

| Role | Name | Signature | Date |
|---|---|---|---|
| Performed by (IT) | | | |
| Reviewed by (system owner) | | | |
| Approved by (QA) | | | |

## 8. Backup before an upgrade

Every upgrade applies database migrations. Take a backup immediately before and keep it until the upgrade is accepted (docs/operations/release-and-upgrade.md, section 4).

- The VPS deployment script (`deploy/deploy.sh`) takes a plain SQL dump (`backups/pre-<tag>-<time>.sql.gz`, newest 14 kept) before migrating and stops if the dump fails, unless `SKIP_DB_BACKUP=1` is set. That dump has no checksum file and stays on the same host. It is a safety net, not the backup of record.
- The Render deployment path (`render.yaml`) applies migrations at start with no backup step (KG-081). Run `scripts/backup.sh` by hand before deploying.

## 9. Limits of this method

| Limit | Consequence | Option |
|---|---|---|
| One dump per run | Data entered since the last dump is lost in a failure | Continuous archiving of the write-ahead log with point-in-time recovery, provided by the database service or set up by the database administrator. Not delivered with the software. |
| Dump and restore time grow with the database, which contains all files | RTO may be exceeded as data grows | Measure at each restore test; physical backup or a standby server |
| No encryption in the scripts | Dumps are readable by anyone who obtains them | Encrypt at rest and in transfer with the customer's tools |
| No alerting in the scripts | A failed backup is silent unless monitored | Scheduler or monitoring alert on exit code and on missing set |
| No high availability | A server failure means downtime for the length of a restore | Standby database and second application instance; customer infrastructure |
| Not an archive | Old backups do not satisfy record retention | KG-051 |
