# Change Log

All changes to Quantum Kaizen that a customer needs to assess are recorded here, newest version first.

The format, the meaning of version numbers and the rules for entries are defined in [docs/operations/release-and-upgrade.md](docs/operations/release-and-upgrade.md), sections 2 and 3. Requirement, risk, test and known-gap ids (`URS-`, `RA-`, `IQ-`/`OQ-`/`PQ-`, `KG-`) refer to [docs/validation/](docs/validation/README.md).

**No version has been released yet.** This file was started on 2026-12-27. Work before that date is recorded only in the git history and has not been written up here. The first released version will carry a full description of its content, not a list of changes.

<!--
Entry form:
- [Module] What changed, in user terms. Requirements: URS-xxx-nnn. Risk item: RA-nn. Tests: OQ-xxx-nn. (Reference: change id)

Section form for a release (copy, fill in, delete empty headings):

## [MAJOR.MINOR.PATCH] - YYYY-MM-DD

### GxP impact summary
### Added
### Changed
### Fixed
### Removed / Deprecated
### Security
### Database
### Configuration
### Known issues
### Validation documents
-->

## [Unreleased]

Items below are in development. They are listed so that nothing is forgotten at the first release; an item here is not released, not tested, and may change. Each must be completed with its requirement, risk and test ids before release.

### GxP impact summary

To be written at release.

### Added

- [Platform] Licensing and module toggles: per-module licence, module on/off switch with signature, read-only state after expiry. In progress. Requirements: URS-LIC-001 to URS-LIC-014. Risk item: RA-10. Tests: OQ-LIC-01 to OQ-LIC-14. Known gaps: KG-001 to KG-008.
- [Platform] Multi-factor authentication (authenticator app). In progress. Requirements: URS-ACC-014. Tests: OQ-ACC-15. Known gap: KG-010.
- [Platform] Single sign-on (OpenID Connect). In progress. Requirements: URS-ACC-015. Tests: OQ-ACC-17. Known gap: KG-011.
- [Platform] Session idle timeout and token renewal. In progress. Requirements: URS-ACC-013. Tests: OQ-ACC-14. Known gap: KG-013.
- [Platform] Rate limiting of sign-in and of the API. In progress. Requirements: URS-SEC-003. Known gap: KG-012.
- [Platform] Structured logs, liveness and readiness checks, metrics endpoint. In progress. Requirements: URS-SEC-005. Tests: IQ-08. Known gap: KG-062.
- [Laboratory / Integrations] Instrument result file import; outgoing webhooks. In progress and incomplete. Requirements: URS-LIMS-030, URS-INT-005. Tests: OQ-LIMS-28. Known gap: KG-155.
- [Operations] Backup and restore scripts (`scripts/backup.sh`, `scripts/restore.sh`) and procedure. Delivered untested. Requirements: URS-BKP-001 to URS-BKP-007. Tests: IQ-13, OQ-BKP-01, OQ-BKP-02. Known gap: KG-080.

### Changed

- [Dashboard] Main dashboard and module dashboards are being reworked. In progress. To be described at release, including whether any displayed figure is calculated differently (see KG-075).

### Fixed

None recorded yet.

### Security

None recorded yet.

### Database

Migrations present in the working copy and not yet part of any release:

- `20261227090000_mfa`
- `20261227120000_module_licensing`
- `20261227150000_instrument_import`

Whether each is additive only, and whether it has been applied to any environment, is to be confirmed at release.

### Configuration

To be listed at release: new server settings for licensing, multi-factor authentication, single sign-on, session policy, rate limiting, logging and metrics; new permission keys (`module.manage`, `license.manage`).

### Known issues

See [docs/validation/KNOWN-GAPS.md](docs/validation/KNOWN-GAPS.md).

### Validation documents

- First draft of the validation package (`docs/validation/`), the backup and restore procedure and the release procedure (`docs/operations/`). Unexecuted. Known gap: KG-073.
