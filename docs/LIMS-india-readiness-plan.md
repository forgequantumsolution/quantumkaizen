# LIMS: closing the gaps for Indian pharma and production use

Plan and status. Written 23 December 2026 on branch `lims-kairoz-port`. Nothing is committed yet.

This follows the gap analysis of the LIMS against what an Indian pharmaceutical QC laboratory needs (Schedule M as revised in 2023, Schedule L-1, Schedule U, the Indian Pharmacopoeia) and against what a system needs before it goes live. It lists what was planned, what is built, how it was checked, and what is still open.

The mapping of features to Indian regulations is our reading. The site's QA and regulatory team must confirm it before the system is used for GMP records.

## 1. Where things stand

| Area | Backend | Screens | Checked by |
|---|---|---|---|
| Login security (lockout, rate limit, password rules, idle logout, no open sign-up) | Done | Done | HTTP test |
| Password expiry and change | Done | Done | Type check only |
| Mandatory e-signatures and second-person rules | Done | Done | 68 service checks |
| Result changes with reason and history | Done | Done | Service checks |
| OOT (alert limits) and OOS Phase Ia checklist | Done | Done | Service checks |
| A.R. numbers, sampling plan (√n+1), receipt in QC | Done | Done | Service checks |
| Raw-data files with SHA-256 | Done | Done | Service checks |
| QC usage decision and QA batch release | Done | Done | Service checks |
| Retained (control) samples | Done | Done | Service checks |
| Method control (status, version, validation expiry) | Done | Done | Service checks |
| Calculation engine and formula approval | Done | Done | 46 service checks, 24 unit tests |
| Environmental and water monitoring, media fills | Done | Done | 71 service checks (shared with the next three rows) |
| Stability: protocol approval, Zone IVb, pull windows, excursions, shelf-life report | Done | Done | Same |
| Instrument logbook | Done | Done | Same |
| Periodic audit-trail review | Done | Done | Refusals only (see 4) |
| Product quality review and analytical work record | Done | Done | Called on seeded data |
| Labels (sample, retained sample) | Not needed | Done | Browser, not on a label printer |
| ERP goods-receipt interface | Done | Not needed | HTTP test |
| Unit tests in CI | Done | — | 38 tests pass locally |
| Database backup before each deploy | Done | — | Shell syntax only |

"Service checks" are scripts in `backend/scripts/smoke-*.ts`. They call the real services against the development database and remove their rows afterwards.

## 2. What was built

### 2.1 Security

- Five wrong passwords lock an account for 15 minutes (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`). An administrator's password reset clears the lock.
- Login and sign-up are limited to 30 attempts per 5 minutes per address.
- Open sign-up is off unless `ALLOW_SELF_REGISTRATION=true`, and it can no longer choose its own role.
- New passwords need 10 or more characters with upper case, lower case, a digit and a symbol.
- Passwords can expire (`PASSWORD_MAX_AGE_DAYS`, off by default). An expired password is refused at login and changed through a separate form.
- Sessions last 8 hours instead of 7 days, and the browser signs out after 30 idle minutes.
- `backend/.env.example` no longer holds the live database URL and JWT secret.

### 2.2 GMP core

- Review of a test, disposition of a sample, closing an investigation, issuing and revoking a certificate all require a password and a reason. The reviewer cannot be the analyst, and the person who issues a certificate cannot be the one who generated it.
- A certificate cannot be issued while a test is unreviewed or an investigation is open.
- Changing a saved result needs a reason. The earlier value is kept and shown.
- Specification lines carry alert limits. A result inside the specification but outside the alert limits is flagged OOT and opens a trend investigation.
- An OOS investigation starts with an eight-point laboratory checklist that must be completed before Phase Ia closes.
- A test starts only when the method is approved and validated, the analyst is authorised, and the instrument is in service and in calibration.
- A test run on an instrument needs a raw-data file before it can be reviewed.
- Samples get an A.R. number (`AR/RM/2026/0001`), a sampling plan, a due date and a receipt check in QC.
- Batches get a QC usage decision and, for manufactured batches, a QA release to a market, each signed by a different person.
- Retained samples are recorded, withdrawn, held and destroyed with a witness.
- Record numbers come from an atomic counter and no longer repeat under load.

### 2.3 Calculations

- Six calculations: assay by external standard, related substances, dissolution (three stages), water by Karl Fischer, loss on drying, content uniformity.
- The analyst enters raw data. The server calculates, keeps every input and intermediate value, and rounds once at the end, half up, to the decimals of the limit.
- A formula version is written as a draft and approved by a second person with a signature. Approving a new version retires the old one.
- When a method has an approved formula, the result cannot be typed by hand.

### 2.4 Microbiology monitoring

- Sampling points for classified rooms (Grade A to D) and for purified water and water for injection.
- Results are compared with built-in limits and the limit in force is stored with the result.
- An action-level result is an open excursion until a deviation number is linked and the excursion is closed with a signature. An open excursion recorded against a batch blocks its release.
- Media fills: all integral units incubated, 14 days before reading, any contaminated unit fails, and a line is qualified only by its latest read run, for six months.

### 2.5 Stability

- Storage condition presets by climatic zone, with Zone IVb (30 °C / 75 % RH) first.
- The protocol must be approved by a second person before the study starts. Editing a draft removes the approval.
- A pull outside its window needs a reason.
- Chamber excursions are recorded and closed with an impact assessment. A study cannot be completed with one open.
- The report fits a line to each attribute and gives the shelf life the data supports, by the ICH Q1E method, for one batch.

### 2.6 Records and reports

- Instrument logbook: use by a test is logged automatically; cleaning, maintenance and breakdowns are added by hand; nothing is edited or deleted.
- Periodic audit-trail review: the reviewer picks a module and a period, sees the counts, and signs. A period is reviewed once.
- Product quality review: batches, attribute trends with Cpk, investigations, stability and excursions for a product over a period.
- Analytical work record: everything that happened to one sample, printable.

### 2.7 Operations

- ERP interface: `POST /api/integrations/erp/goods-receipt` creates a batch in quarantine and `GET /api/integrations/erp/batch-status` reads the decision back. It is protected by `ERP_API_KEY` and does not exist until that key is set.
- CI now points at `backend/` (it pointed at a folder that does not exist) and runs the unit tests.
- `deploy/deploy.sh` takes a database dump before each migration and refuses to migrate if the dump fails.

## 3. Things the team must do

1. **Rotate the database password and the JWT secret.** The old values are in the git history of `backend/.env.example`. The repository is public.
2. **Grant the new permissions in Access Control.** Only the super admin holds them: lab resources, batches, `batch.qc_decide`, `batch.release`, `retained.*`, `calc_formula.*`, `monitoring.*`, `stability.approve`, `audit_review.sign`.
3. **Approve the calculation formulas.** None exist yet. Each must be written by one person and approved by another.
4. **Confirm the built-in limits.** Room limits follow EU GMP Annex 1 (2022). Water limits follow Ph. Eur. and USP. Alert levels are a fraction of the action level. Check them against the Indian Pharmacopoeia and the site's own trend data.
5. **Tell users about the changes.** Signatures are now mandatory on steps that were optional, and new passwords must meet the longer rule.
6. **Decide on password expiry** and set `PASSWORD_MAX_AGE_DAYS` (90 is usual).
7. **Copy backups off the server.** The deploy dump sits on the same disk as the database.

## 4. Known limits

- **A deviation is not raised automatically** for an excursion or a failed media fill. The user records the number of the deviation they raised in the quality module.
- **The audit-trail review was not created in testing**, because that table cannot be cleaned up afterwards. Every refusal before the write was checked.
- **The shelf-life estimate covers one batch.** Pooling of batches (ICH Q1E poolability tests) is not done.
- **Calculation, monitoring, stability, logbook and review screens were checked in the browser without saving**, because the development database is shared. The services behind them were checked with real writes.
- **Master-data codes** (methods, products, suppliers and similar) still use a count to pick the next code. Two people creating at the same moment can collide; the second gets an error and retries.
- **Two instrument registers still exist** (the LIMS equipment list and the calibration module). Tests check the LIMS one.
- **The rate limiter is in memory.** With several API processes each keeps its own count. It trusts the address the proxy reports, so the API must only be reachable through nginx; the per-account lockout does not depend on it.
- **The backup step in the deploy script has not been run** on a server.

## 5. Not built

| Item | Why it matters | Size |
|---|---|---|
| Computer system validation pack (URS, risk assessment, IQ/OQ/PQ scripts, traceability matrix) | Required before GMP use; mostly documents and executed test evidence | Large |
| Instrument data capture (balances, HPLC data systems) | Removes manual transcription | Large, per instrument |
| Indian Pharmacopoeia monograph library | Specifications are typed in by hand today | Medium |
| Sterility, endotoxin and microbial-limit test workflows with incubation reads | Microbiology tests are entered as ordinary results today | Medium |
| Merging the two instrument registers | One source of calibration status | Medium |
| Email notifications, error monitoring, structured logs | Operations | Medium |
| HTTPS in the nginx configuration | The supplied configs listen on port 80 only | Small |
| Tokens in an http-only cookie instead of local storage | Reduces the effect of a script-injection flaw | Medium |
| Automatic deviation from an excursion | See section 4 | Small to medium |
| Integration tests against a test database in CI | The service checks run by hand today | Medium |
| Role templates (analyst, reviewer, QC head, QA) | Faster, safer set-up of permissions | Small |

## 6. Is it ready for production?

Not yet. The software gaps that blocked a GMP laboratory are closed, but three things remain before live use: the secrets must be rotated, the system must be validated at the site with documented evidence, and it must run behind HTTPS with monitoring and off-site backups.
