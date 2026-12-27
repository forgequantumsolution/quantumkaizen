# Requirements Traceability Matrix

| | |
|---|---|
| System | Quantum Kaizen |
| Document | 08 of the validation package |
| Status | Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed. |
| Prepared by (supplier) | ____________________ Date: __________ |
| Reviewed by (customer system owner) | ____________________ Date: __________ |
| Approved by (customer QA) | ____________________ Date: __________ |

## 1. Purpose

Traces every user requirement to the functional specification section that describes it, the risk assessment item that rates it, and the test cases that verify it.

## 2. Reading the matrix

- **FS**: section of 02-functional-specification.md.
- **Risk**: item of 03-risk-assessment.md, with its priority.
- **Tests**: IQ in 05, OQ in 06, PQ in 07.
- **No test** means no test case exists, for the reason given.
- A requirement whose status is not "Implemented" is still traced. Its tests are expected to fail, in whole or in part, until the gap is closed.
- The columns "Result" and "Deviation" are filled in after execution.


### Platform: access control

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-ACC-001 | Implemented | FS-ACC-1 | RA-01 (High) | IQ-11, OQ-ACC-05 | — |  |  |
| URS-ACC-002 | Implemented | FS-ACC-1 | RA-01 (High) | IQ-11, OQ-ACC-01 | — |  |  |
| URS-ACC-003 | Implemented | FS-ACC-1 | RA-01 (High) | OQ-ACC-03 | — |  |  |
| URS-ACC-004 | Implemented | FS-ACC-1 | RA-01 (High) | IQ-06, OQ-ACC-02 | — |  |  |
| URS-ACC-005 | Partly implemented | FS-ACC-1 | RA-01 (High) | IQ-06, OQ-ACC-04 | KG-014 |  |  |
| URS-ACC-006 | Not implemented | FS-ACC-1 | RA-01 (High) | No test: not implemented | KG-014 |  |  |
| URS-ACC-007 | Implemented | FS-ACC-2 | RA-02 (High) | OQ-ACC-09 | — |  |  |
| URS-ACC-008 | Partly implemented | FS-ACC-2 | RA-02 (High) | OQ-ACC-07, OQ-ACC-08, OQ-DMS-09, OQ-LIMS-01, OQ-CAL-10 | KG-018 |  |  |
| URS-ACC-009 | Implemented | FS-ACC-2 | RA-02 (High) | OQ-ACC-07 | — |  |  |
| URS-ACC-010 | Partly implemented | FS-ACC-1 | RA-01 (High) | OQ-ACC-05, OQ-ACC-06 | KG-013 |  |  |
| URS-ACC-011 | Partly implemented | FS-ACC-3 | RA-02 (High) | OQ-ACC-11 | KG-021 |  |  |
| URS-ACC-012 | Partly implemented | FS-ACC-4 | RA-02 (High) | OQ-ACC-12, PQ-10 | KG-019 |  |  |
| URS-ACC-013 | In progress | FS-ACC-5 | RA-03 (High) | IQ-06, OQ-ACC-14 | KG-013 |  |  |
| URS-ACC-014 | In progress | FS-ACC-5 | RA-03 (High) | IQ-06, OQ-ACC-15 | KG-010 |  |  |
| URS-ACC-015 | In progress | FS-ACC-5 | RA-03 (High) | OQ-ACC-17 | KG-011 |  |  |
| URS-ACC-016 | Implemented | FS-ACC-1 | RA-01 (High) | OQ-ACC-13 | — |  |  |
| URS-ACC-017 | Implemented | FS-ACC-2 | RA-02 (High) | OQ-ACC-10, OQ-LIC-11 | — |  |  |
| URS-ACC-018 | Not implemented | FS-ACC-1 | RA-01 (High) | OQ-ACC-16 | KG-013 |  |  |

### Platform: audit trail

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-ATR-001 | Partly implemented | FS-ATR-1 | RA-04 (High) | OQ-ATR-01 | KG-040 |  |  |
| URS-ATR-002 | Implemented | FS-ATR-1 | RA-04 (High) | IQ-14, OQ-ATR-01 | — |  |  |
| URS-ATR-003 | Implemented | FS-ATR-2 | RA-05 (Medium) | IQ-04, OQ-ATR-02 | — |  |  |
| URS-ATR-004 | Partly implemented | FS-ATR-2 | RA-05 (Medium) | OQ-ATR-03 | KG-041 |  |  |
| URS-ATR-005 | Partly implemented | FS-ATR-3 | RA-06 (Medium) | OQ-ACC-01, OQ-ACC-02, OQ-ACC-15, OQ-ATR-07, OQ-ACC-17 | KG-020 |  |  |
| URS-ATR-006 | Implemented | FS-ATR-4 | RA-06 (Medium) | OQ-ATR-04, PQ-10 | — |  |  |
| URS-ATR-007 | Implemented | FS-ATR-4 | RA-06 (Medium) | OQ-ATR-04 | — |  |  |
| URS-ATR-008 | Partly implemented | FS-ATR-5 | RA-06 (Medium) | OQ-ATR-08, PQ-10 | KG-004, KG-038 |  |  |
| URS-ATR-009 | Implemented | FS-ATR-1 | RA-04 (High) | OQ-ATR-05 | — |  |  |
| URS-ATR-010 | Partly implemented | FS-ATR-1 | RA-04 (High) | OQ-ATR-06 | KG-044 |  |  |
| URS-ATR-011 | Partly implemented | FS-ATR-1 | RA-04 (High) | No test: cannot be tested by a user; verify by code review | KG-045 |  |  |
| URS-ATR-012 | Partly implemented | FS-ATR-4 | RA-06 (Medium) | OQ-ATR-09 | KG-042 |  |  |
| URS-ATR-013 | Partly implemented | FS-ATR-1 | RA-04 (High) | OQ-ATR-10 | KG-049 |  |  |

### Platform: electronic signature

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-ESG-001 | Partly implemented | FS-ESG-1 | RA-07 (High) | OQ-ATR-08, OQ-ESG-01, OQ-ESG-04, OQ-LIC-04, OQ-LIC-06, OQ-QMS-05, OQ-AUD-04, OQ-DMS-01, OQ-LMS-01, OQ-LMS-03, OQ-LIMS-10, OQ-LIMS-11, OQ-LIMS-13, OQ-LIMS-14, OQ-LIMS-16, OQ-LIMS-20, OQ-LIMS-23, OQ-CAL-03, OQ-RISK-02, OQ-RISK-04 | KG-030, KG-031, KG-035 |  |  |
| URS-ESG-002 | Implemented | FS-ESG-1 | RA-07 (High) | OQ-ESG-03 | — |  |  |
| URS-ESG-003 | Implemented | FS-ESG-2 | RA-08 (High) | IQ-04, OQ-ATR-02 | — |  |  |
| URS-ESG-004 | Partly implemented | FS-ESG-2 | RA-08 (High) | OQ-ESG-03 | KG-033 |  |  |
| URS-ESG-005 | Partly implemented | FS-ESG-1 | RA-07 (High) | OQ-ESG-02 | KG-037 |  |  |
| URS-ESG-006 | Partly implemented | FS-ESG-1 | RA-07 (High) | OQ-ESG-01 | KG-036 |  |  |
| URS-ESG-007 | Partly implemented | FS-ESG-3 | RA-09 (High) | OQ-ESG-06, OQ-QMS-04, OQ-QMS-12, OQ-DMS-02, OQ-LMS-06, OQ-LIMS-10, OQ-LIMS-14, OQ-LIMS-16, OQ-LIMS-17, OQ-LIMS-18, OQ-LIMS-19, OQ-LIMS-21, OQ-CAL-03, OQ-RISK-02, OQ-RISK-04 | KG-039 |  |  |
| URS-ESG-008 | Partly implemented | FS-ESG-4 | RA-08 (High) | OQ-ESG-07 | KG-050 |  |  |
| URS-ESG-009 | Not implemented | FS-ESG-1 | RA-07 (High) | OQ-ESG-08 | KG-032 |  |  |
| URS-ESG-010 | Partly implemented | FS-ESG-2 | RA-08 (High) | OQ-ESG-05 | KG-034 |  |  |

### Platform: licensing and module toggles

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-LIC-001 | In progress | FS-LIC-1 | RA-10 (Medium) | IQ-07, OQ-LIC-01, OQ-LIC-08 | KG-001 |  |  |
| URS-LIC-002 | In progress | FS-LIC-2 | RA-10 (Medium) | IQ-07, OQ-LIC-02 | KG-001 |  |  |
| URS-LIC-003 | In progress | FS-LIC-2 | RA-10 (Medium) | IQ-07, OQ-LIC-03 | KG-001 |  |  |
| URS-LIC-004 | In progress | FS-LIC-3 | RA-10 (Medium) | OQ-LIC-05, OQ-LIC-06, OQ-LIC-11, OQ-INT-04 | KG-001, KG-005 |  |  |
| URS-LIC-005 | In progress | FS-LIC-4 | RA-10 (Medium) | OQ-LIC-04, OQ-LIC-06, PQ-13 | KG-001, KG-002 |  |  |
| URS-LIC-006 | In progress | FS-LIC-4 | RA-10 (Medium) | OQ-LIC-06 | KG-001 |  |  |
| URS-LIC-007 | In progress | FS-LIC-3 | RA-10 (Medium) | OQ-LIC-08 | KG-001 |  |  |
| URS-LIC-008 | In progress | FS-LIC-1 | RA-10 (Medium) | OQ-LIC-07 | KG-001, KG-003 |  |  |
| URS-LIC-009 | In progress | FS-LIC-2 | RA-10 (Medium) | OQ-LIC-10 | KG-001 |  |  |
| URS-LIC-010 | In progress | FS-LIC-2 | RA-10 (Medium) | OQ-LIC-04, PQ-13 | KG-001, KG-002 |  |  |
| URS-LIC-011 | In progress | FS-LIC-1 | RA-10 (Medium) | OQ-LIC-09 | KG-001, KG-004 |  |  |
| URS-LIC-012 | In progress | FS-LIC-3 | RA-10 (Medium) | OQ-LIC-12 | KG-001 |  |  |
| URS-LIC-013 | In progress | FS-LIC-2 | RA-10 (Medium) | OQ-LIC-14 | KG-001, KG-007 |  |  |
| URS-LIC-014 | In progress | FS-LIC-3 | RA-10 (Medium) | OQ-LIC-13 | KG-001, KG-003 |  |  |

### Platform: security

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-SEC-001 | Customer responsibility | FS-SEC-1 | RA-11 (High) | IQ-10 | KG-060 |  |  |
| URS-SEC-002 | Partly implemented | FS-SEC-1 | RA-11 (High) | IQ-05, OQ-SEC-03, OQ-SEC-06 | KG-061 |  |  |
| URS-SEC-003 | In progress | FS-SEC-2 | RA-11 (High) | IQ-06, OQ-SEC-01 | KG-012 |  |  |
| URS-SEC-004 | Partly implemented | FS-SEC-1 | RA-11 (High) | IQ-01, IQ-02, IQ-05, IQ-12 | KG-016 |  |  |
| URS-SEC-005 | In progress | FS-SEC-2 | RA-11 (High) | IQ-08, OQ-SEC-05 | KG-062 |  |  |
| URS-SEC-006 | Implemented | FS-SEC-1 | RA-11 (High) | OQ-SEC-02 | — |  |  |
| URS-SEC-007 | Partly implemented | FS-SEC-3 | RA-11 (High) | OQ-SEC-04 | KG-063 |  |  |
| URS-SEC-008 | Not implemented | FS-SEC-4 | RA-11 (High) | No test: not implemented | KG-070 |  |  |
| URS-SEC-009 | Not implemented | FS-SEC-4 | RA-11 (High) | PQ-12 | KG-071 |  |  |
| URS-SEC-010 | Customer responsibility | FS-SEC-1 | RA-11 (High) | IQ-14 | — |  |  |

### Platform: backup and recovery

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-BKP-001 | Supplied, not verified | FS-BKP-1 | RA-12 (High) | IQ-03, IQ-13, OQ-BKP-01 | KG-080 |  |  |
| URS-BKP-002 | Supplied, not verified | FS-BKP-1 | RA-12 (High) | IQ-13, OQ-BKP-01, OQ-BKP-02 | KG-080 |  |  |
| URS-BKP-003 | Supplied, not verified | FS-BKP-1 | RA-12 (High) | IQ-13, OQ-BKP-01 | KG-080 |  |  |
| URS-BKP-004 | Customer responsibility | FS-BKP-1 | RA-12 (High) | IQ-15, OQ-BKP-02, PQ-11 | KG-080 |  |  |
| URS-BKP-005 | Customer responsibility | FS-BKP-1 | RA-12 (High) | PQ-11 | KG-080 |  |  |
| URS-BKP-006 | Supplied, not verified | FS-BKP-1 | RA-12 (High) | OQ-BKP-02, PQ-11 | KG-080 |  |  |
| URS-BKP-007 | Partly implemented | FS-BKP-1 | RA-12 (High) | IQ-13, OQ-BKP-03 | KG-081 |  |  |

### Quality events (CAPA, Change Control, Deviation and other workflow types)

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-QMS-001 | Partly implemented | FS-QMS-1 | RA-13 (High) | OQ-QMS-08 | KG-100 |  |  |
| URS-QMS-002 | Implemented | FS-QMS-1 | RA-13 (High) | OQ-QMS-08 | — |  |  |
| URS-QMS-003 | Not implemented | FS-QMS-1 | RA-13 (High) | No test: not implemented | KG-101 |  |  |
| URS-QMS-004 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-01, PQ-02, OQ-QMS-01 | — |  |  |
| URS-QMS-005 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-01, OQ-QMS-03 | — |  |  |
| URS-QMS-006 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-01, PQ-02, OQ-QMS-02 | — |  |  |
| URS-QMS-007 | Partly implemented | FS-QMS-3 | RA-15 (High) | PQ-01, PQ-02, OQ-QMS-04, OQ-QMS-13 | KG-102 |  |  |
| URS-QMS-008 | Not implemented | FS-QMS-3 | RA-15 (High) | OQ-QMS-05 | KG-030 |  |  |
| URS-QMS-009 | Not implemented | FS-QMS-3 | RA-15 (High) | OQ-QMS-06 | KG-103 |  |  |
| URS-QMS-010 | Implemented | FS-QMS-2 | RA-14 (High) | OQ-QMS-07 | — |  |  |
| URS-QMS-011 | Partly implemented | FS-QMS-4 | RA-16 (High) | IQ-09, OQ-QMS-11 | KG-104, KG-105 |  |  |
| URS-QMS-012 | Partly implemented | FS-QMS-4 | RA-16 (High) | OQ-QMS-12 | KG-106 |  |  |
| URS-QMS-013 | Partly implemented | FS-QMS-4 | RA-16 (High) | IQ-09, OQ-QMS-11 | KG-105 |  |  |
| URS-QMS-014 | Not implemented | FS-QMS-4 | RA-16 (High) | OQ-QMS-15 | KG-107 |  |  |
| URS-QMS-015 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-01, OQ-QMS-01 | — |  |  |
| URS-QMS-016 | Implemented | FS-QMS-2 | RA-14 (High) | OQ-QMS-09 | — |  |  |
| URS-QMS-017 | Not implemented | FS-QMS-2 | RA-14 (High) | OQ-QMS-06 | KG-108 |  |  |
| URS-QMS-018 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-01, OQ-QMS-10 | — |  |  |
| URS-QMS-019 | Partly implemented | FS-QMS-5 | RA-17 (Medium) | OQ-QMS-02, OQ-QMS-16 | KG-109 |  |  |
| URS-QMS-020 | Implemented | FS-QMS-2 | RA-14 (High) | PQ-02, OQ-QMS-14 | — |  |  |

### Audit management

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-AUD-001 | Implemented | FS-AUD-1 | RA-18 (Medium) | PQ-08, OQ-AUD-01 | — |  |  |
| URS-AUD-002 | Partly implemented | FS-AUD-1 | RA-18 (Medium) | OQ-AUD-01 | KG-039 |  |  |
| URS-AUD-003 | Implemented | FS-AUD-2 | RA-18 (Medium) | PQ-08, OQ-AUD-01, OQ-AUD-02 | — |  |  |
| URS-AUD-004 | Partly implemented | FS-AUD-2 | RA-19 (High) | PQ-08, OQ-AUD-02 | KG-110 |  |  |
| URS-AUD-005 | Partly implemented | FS-AUD-2 | RA-19 (High) | PQ-08, OQ-AUD-03 | KG-111 |  |  |
| URS-AUD-006 | Not implemented | FS-AUD-2 | RA-19 (High) | OQ-AUD-04 | KG-112 |  |  |
| URS-AUD-007 | Partly implemented | FS-AUD-3 | RA-18 (Medium) | IQ-09, OQ-AUD-06 | KG-105 |  |  |
| URS-AUD-008 | Implemented | FS-AUD-3 | RA-18 (Medium) | PQ-08, OQ-AUD-05 | — |  |  |
| URS-AUD-009 | Implemented | FS-AUD-3 | RA-18 (Medium) | OQ-AUD-07 | — |  |  |
| URS-AUD-010 | Partly implemented | FS-AUD-1 | RA-18 (Medium) | OQ-AUD-01 | KG-040 |  |  |

### Document management

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-DMS-001 | Implemented | FS-DMS-1 | RA-20 (High) | PQ-03, OQ-DMS-01 | — |  |  |
| URS-DMS-002 | Implemented | FS-DMS-1 | RA-20 (High) | PQ-03, OQ-DMS-01 | — |  |  |
| URS-DMS-003 | Partly implemented | FS-DMS-1 | RA-20 (High) | PQ-03, OQ-DMS-01, OQ-DMS-03, OQ-DMS-09 | KG-120 |  |  |
| URS-DMS-004 | Partly implemented | FS-DMS-1 | RA-20 (High) | PQ-03, OQ-DMS-05 | KG-121 |  |  |
| URS-DMS-005 | Not implemented | FS-DMS-1 | RA-20 (High) | OQ-DMS-04 | KG-122 |  |  |
| URS-DMS-006 | Not implemented | FS-DMS-1 | RA-20 (High) | OQ-DMS-02 | KG-039 |  |  |
| URS-DMS-007 | Partly implemented | FS-DMS-2 | RA-21 (Medium) | IQ-09, OQ-DMS-06 | KG-105, KG-123 |  |  |
| URS-DMS-008 | Partly implemented | FS-DMS-3 | RA-21 (Medium) | PQ-03, OQ-DMS-07 | KG-124 |  |  |
| URS-DMS-009 | Partly implemented | FS-DMS-4 | RA-21 (Medium) | OQ-ATR-09 | KG-042 |  |  |
| URS-DMS-010 | Not implemented | FS-DMS-4 | RA-21 (Medium) | OQ-DMS-10 | KG-125 |  |  |
| URS-DMS-011 | Implemented | FS-DMS-1 | RA-20 (High) | OQ-DMS-08 | — |  |  |
| URS-DMS-012 | Not implemented | FS-DMS-1 | RA-20 (High) | OQ-DMS-08 | KG-126 |  |  |

### Training (LMS)

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-LMS-001 | Partly implemented | FS-LMS-1 | RA-22 (Medium) | OQ-LMS-01 | KG-130 |  |  |
| URS-LMS-002 | Partly implemented | FS-LMS-1 | RA-22 (Medium) | OQ-LMS-01 | KG-131 |  |  |
| URS-LMS-003 | Partly implemented | FS-LMS-1 | RA-22 (Medium) | OQ-LMS-01 | KG-132 |  |  |
| URS-LMS-004 | Implemented | FS-LMS-2 | RA-22 (Medium) | PQ-04, OQ-LMS-02 | — |  |  |
| URS-LMS-005 | Partly implemented | FS-LMS-3 | RA-23 (Medium) | PQ-04, OQ-LMS-03, OQ-LMS-04 | KG-133 |  |  |
| URS-LMS-006 | Partly implemented | FS-LMS-3 | RA-23 (Medium) | OQ-LMS-03 | KG-032 |  |  |
| URS-LMS-007 | Implemented | FS-LMS-3 | RA-23 (Medium) | OQ-SEC-04, PQ-04, OQ-LMS-05 | — |  |  |
| URS-LMS-008 | Partly implemented | FS-LMS-2 | RA-22 (Medium) | OQ-LMS-08 | KG-134 |  |  |
| URS-LMS-009 | Partly implemented | FS-LMS-2 | RA-22 (Medium) | OQ-LMS-07 | KG-134 |  |  |
| URS-LMS-010 | Implemented | FS-LMS-4 | RA-23 (Medium) | PQ-04, OQ-LMS-07 | — |  |  |
| URS-LMS-011 | Partly implemented | FS-LMS-2 | RA-22 (Medium) | PQ-03, OQ-DMS-07 | KG-135 |  |  |
| URS-LMS-012 | Not implemented | FS-LMS-1 | RA-22 (Medium) | OQ-LMS-09 | KG-136 |  |  |
| URS-LMS-013 | Partly implemented | FS-LMS-3 | RA-23 (Medium) | OQ-LMS-06 | KG-039 |  |  |

### Laboratory (LIMS)

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-LIMS-001 | Implemented | FS-LIMS-1 | RA-24 (High) | OQ-LIMS-01 | — |  |  |
| URS-LIMS-002 | Partly implemented | FS-LIMS-1 | RA-24 (High) | OQ-LIMS-27 | KG-140 |  |  |
| URS-LIMS-003 | Partly implemented | FS-LIMS-1 | RA-24 (High) | OQ-LIMS-06, OQ-LIMS-27 | KG-141 |  |  |
| URS-LIMS-004 | Partly implemented | FS-LIMS-1 | RA-24 (High) | OQ-LIMS-02 | KG-142 |  |  |
| URS-LIMS-005 | Implemented | FS-LIMS-2 | RA-25 (Medium) | PQ-05, OQ-LIMS-03 | — |  |  |
| URS-LIMS-006 | Implemented | FS-LIMS-2 | RA-25 (Medium) | PQ-05, OQ-LIMS-04 | — |  |  |
| URS-LIMS-007 | Implemented | FS-LIMS-2 | RA-25 (Medium) | OQ-LIMS-05 | — |  |  |
| URS-LIMS-008 | Partly implemented | FS-LIMS-3 | RA-26 (High) | PQ-05, OQ-LIMS-06 | KG-143 |  |  |
| URS-LIMS-009 | Partly implemented | FS-LIMS-3 | RA-26 (High) | PQ-05, OQ-LIMS-07 | KG-144 |  |  |
| URS-LIMS-010 | Partly implemented | FS-LIMS-3 | RA-26 (High) | PQ-05, OQ-LIMS-08 | KG-145 |  |  |
| URS-LIMS-011 | Implemented | FS-LIMS-3 | RA-26 (High) | OQ-ATR-06 | — |  |  |
| URS-LIMS-012 | Implemented | FS-LIMS-3 | RA-26 (High) | OQ-LIMS-09 | — |  |  |
| URS-LIMS-013 | Partly implemented | FS-LIMS-3 | RA-26 (High) | OQ-LIMS-09, OQ-LIMS-18 | KG-146 |  |  |
| URS-LIMS-014 | Partly implemented | FS-LIMS-3 | RA-27 (High) | OQ-ESG-06, PQ-05, OQ-LIMS-10 | KG-147 |  |  |
| URS-LIMS-015 | Partly implemented | FS-LIMS-4 | RA-27 (High) | PQ-05, PQ-06, OQ-LIMS-11, OQ-LIMS-12 | KG-148 |  |  |
| URS-LIMS-016 | Partly implemented | FS-LIMS-4 | RA-28 (High) | PQ-06, OQ-LIMS-13 | KG-149 |  |  |
| URS-LIMS-017 | Implemented | FS-LIMS-4 | RA-28 (High) | PQ-06, OQ-LIMS-13 | — |  |  |
| URS-LIMS-018 | Partly implemented | FS-LIMS-5 | RA-29 (Medium) | OQ-LIMS-22 | KG-150 |  |  |
| URS-LIMS-019 | Implemented | FS-LIMS-5 | RA-29 (Medium) | OQ-LIMS-21 | — |  |  |
| URS-LIMS-020 | Partly implemented | FS-LIMS-6 | RA-30 (High) | OQ-SEC-04, PQ-05, OQ-LIMS-14 | KG-151 |  |  |
| URS-LIMS-021 | Implemented | FS-LIMS-6 | RA-31 (High) | OQ-LIMS-15 | — |  |  |
| URS-LIMS-022 | Implemented | FS-LIMS-6 | RA-31 (High) | PQ-05, OQ-LIMS-16 | — |  |  |
| URS-LIMS-023 | Implemented | FS-LIMS-6 | RA-31 (High) | OQ-LIMS-17 | — |  |  |
| URS-LIMS-024 | Partly implemented | FS-LIMS-7 | RA-32 (High) | OQ-LIMS-19 | KG-152 |  |  |
| URS-LIMS-025 | Implemented | FS-LIMS-7 | RA-32 (High) | OQ-LIMS-07, OQ-LIMS-20 | — |  |  |
| URS-LIMS-026 | Partly implemented | FS-LIMS-8 | RA-33 (High) | OQ-LIMS-23 | KG-153 |  |  |
| URS-LIMS-027 | Implemented | FS-LIMS-8 | RA-33 (High) | OQ-LIMS-25 | — |  |  |
| URS-LIMS-028 | Partly implemented | FS-LIMS-8 | RA-33 (High) | OQ-LIMS-24 | KG-154 |  |  |
| URS-LIMS-029 | Implemented | FS-LIMS-8 | RA-33 (High) | OQ-LIMS-26 | — |  |  |
| URS-LIMS-030 | In progress | FS-LIMS-8 | RA-34 (High) | OQ-LIMS-28 | KG-155 |  |  |
| URS-LIMS-031 | Partly implemented | FS-LIMS-8 | RA-33 (High) | OQ-LIMS-07, OQ-LIMS-25 | KG-156 |  |  |

### Calibration

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-CAL-001 | Implemented | FS-CAL-1 | RA-35 (High) | OQ-CAL-01 | — |  |  |
| URS-CAL-002 | Implemented | FS-CAL-1 | RA-35 (High) | OQ-CAL-01 | — |  |  |
| URS-CAL-003 | Partly implemented | FS-CAL-2 | RA-35 (High) | PQ-07, OQ-CAL-02, OQ-CAL-03 | KG-160 |  |  |
| URS-CAL-004 | Implemented | FS-CAL-2 | RA-35 (High) | PQ-07, OQ-CAL-02 | — |  |  |
| URS-CAL-005 | Partly implemented | FS-CAL-2 | RA-35 (High) | IQ-09, PQ-07, OQ-CAL-04 | KG-105 |  |  |
| URS-CAL-006 | Partly implemented | FS-CAL-3 | RA-36 (High) | PQ-07, OQ-CAL-05 | KG-161 |  |  |
| URS-CAL-007 | Implemented | FS-CAL-3 | RA-36 (High) | PQ-07, OQ-CAL-05 | — |  |  |
| URS-CAL-008 | Not implemented | FS-CAL-3 | RA-36 (High) | OQ-CAL-06 | KG-162 |  |  |
| URS-CAL-009 | Implemented | FS-CAL-4 | RA-35 (High) | OQ-CAL-07 | — |  |  |
| URS-CAL-010 | Implemented | FS-CAL-2 | RA-35 (High) | OQ-CAL-02 | — |  |  |
| URS-CAL-011 | Not implemented | FS-CAL-2 | RA-37 (High) | OQ-CAL-03 | KG-031, KG-039 |  |  |
| URS-CAL-012 | Partly implemented | FS-CAL-4 | RA-37 (High) | OQ-SEC-04, OQ-CAL-08 | KG-163 |  |  |
| URS-CAL-013 | Partly implemented | FS-CAL-4 | RA-35 (High) | OQ-CAL-09 | KG-164 |  |  |
| URS-CAL-014 | Implemented | FS-CAL-1 | RA-35 (High) | OQ-CAL-10 | — |  |  |
| URS-CAL-015 | Partly implemented | FS-CAL-2 | RA-35 (High) | IQ-09, OQ-CAL-04 | KG-105 |  |  |
| URS-CAL-016 | Partly implemented | FS-CAL-3 | RA-36 (High) | OQ-CAL-05 | KG-165 |  |  |

### Risk management

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-RISK-001 | Implemented | FS-RISK-1 | RA-38 (Medium) | OQ-RISK-01 | — |  |  |
| URS-RISK-002 | Implemented | FS-RISK-1 | RA-38 (Medium) | OQ-RISK-01 | — |  |  |
| URS-RISK-003 | Implemented | FS-RISK-1 | RA-38 (Medium) | PQ-09, OQ-RISK-01 | — |  |  |
| URS-RISK-004 | Partly implemented | FS-RISK-2 | RA-39 (High) | PQ-09, OQ-RISK-02 | KG-039 |  |  |
| URS-RISK-005 | Partly implemented | FS-RISK-2 | RA-39 (High) | OQ-RISK-03 | KG-170 |  |  |
| URS-RISK-006 | Partly implemented | FS-RISK-2 | RA-39 (High) | PQ-09, OQ-RISK-04 | KG-171 |  |  |
| URS-RISK-007 | Implemented | FS-RISK-2 | RA-39 (High) | OQ-RISK-06 | — |  |  |
| URS-RISK-008 | Partly implemented | FS-RISK-3 | RA-40 (High) | OQ-QMS-14, OQ-RISK-05 | KG-172 |  |  |
| URS-RISK-009 | Partly implemented | FS-RISK-3 | RA-40 (High) | OQ-RISK-07 | KG-173 |  |  |
| URS-RISK-010 | Implemented | FS-RISK-3 | RA-38 (Medium) | OQ-RISK-06 | — |  |  |
| URS-RISK-011 | Not implemented | FS-RISK-1 | RA-38 (Medium) | OQ-RISK-08 | KG-043 |  |  |

### Integrations

| Requirement | Status | FS | Risk (priority) | Tests | Known gap | Result | Deviation |
|---|---|---|---|---|---|---|---|
| URS-INT-001 | Implemented | FS-INT-1 | RA-41 (Low) | OQ-INT-02 | — |  |  |
| URS-INT-002 | Implemented | FS-INT-1 | RA-41 (Low) | OQ-INT-03 | — |  |  |
| URS-INT-003 | Implemented | FS-INT-1 | RA-41 (Low) | OQ-INT-01, OQ-INT-04 | — |  |  |
| URS-INT-004 | Partly implemented | FS-INT-1 | RA-41 (Low) | OQ-INT-02 | KG-049 |  |  |
| URS-INT-005 | In progress | FS-INT-1 | RA-34 (High) | OQ-LIMS-28 | KG-155 |  |  |

## 3. Coverage

| | |
|---|---|
| Requirements | 190 |
| Requirements with at least one test case | 186 |
| Requirements without a test case | 4: URS-ACC-006, URS-ATR-011, URS-SEC-008, URS-QMS-003 |
| IQ test cases | 15 |
| OQ test cases | 150 |
| PQ scenarios | 13 |

## 4. Test case to requirement (reverse trace)

| Test | Title | Requirements |
|---|---|---|
| IQ-01 | Record the environment | URS-SEC-004 |
| IQ-02 | Identify the installed software version | URS-SEC-004 |
| IQ-03 | Database schema is at the released level | URS-BKP-001 |
| IQ-04 | Audit trail protection is installed in the database | URS-ATR-003, URS-ESG-003 |
| IQ-05 | Mandatory configuration | URS-SEC-004, URS-SEC-002 |
| IQ-06 | Sign-in security configuration | URS-ACC-004, URS-ACC-005, URS-ACC-013, URS-ACC-014, URS-SEC-003 |
| IQ-07 | Licence configuration and installed licence | URS-LIC-001, URS-LIC-002, URS-LIC-003 |
| IQ-08 | Health checks | URS-SEC-005 |
| IQ-09 | Background worker and Redis | URS-QMS-011, URS-QMS-013, URS-AUD-007, URS-DMS-007, URS-CAL-005, URS-CAL-015 |
| IQ-10 | Encryption in transit | URS-SEC-001 |
| IQ-11 | Default administrator password changed; no shared accounts | URS-ACC-001, URS-ACC-002 |
| IQ-12 | No demonstration data | URS-SEC-004 |
| IQ-13 | Backup installed and scheduled | URS-BKP-001, URS-BKP-002, URS-BKP-003, URS-BKP-007 |
| IQ-14 | Time synchronisation | URS-SEC-010, URS-ATR-002 |
| IQ-15 | Supporting documents available | URS-BKP-004 |
| OQ-ACC-01 | Sign-in with valid and invalid credentials | URS-ACC-002, URS-ATR-005 |
| OQ-ACC-02 | Account lock after repeated wrong passwords | URS-ACC-004, URS-ATR-005 |
| OQ-ACC-03 | Password rule | URS-ACC-003 |
| OQ-ACC-04 | Password expiry | URS-ACC-005 |
| OQ-ACC-05 | Unique user identity | URS-ACC-001, URS-ACC-010 |
| OQ-ACC-06 | Deactivated user | URS-ACC-010 |
| OQ-ACC-07 | Permission enforced on the server (negative) | URS-ACC-008, URS-ACC-009 |
| OQ-ACC-08 | Functions that need sign-in only (negative) | URS-ACC-008 |
| OQ-ACC-09 | Deny overrides grant | URS-ACC-007 |
| OQ-ACC-10 | Per-workflow-type access to quality events | URS-ACC-017 |
| OQ-ACC-11 | Site restriction | URS-ACC-011 |
| OQ-ACC-12 | Who holds a permission; access matrix export | URS-ACC-012 |
| OQ-ACC-13 | Self-registration is closed | URS-ACC-016 |
| OQ-ACC-14 | Session idle timeout and maximum length | URS-ACC-013 |
| OQ-ACC-15 | Multi-factor authentication | URS-ACC-014, URS-ATR-005 |
| OQ-ACC-16 | Sign-out | URS-ACC-018 |
| OQ-ACC-17 | Single sign-on (OpenID Connect) | URS-ACC-015, URS-ATR-005 |
| OQ-ATR-01 | Create, change and soft delete are recorded | URS-ATR-001, URS-ATR-002 |
| OQ-ATR-02 | Audit trail cannot be changed or deleted (database level) | URS-ATR-003, URS-ESG-003 |
| OQ-ATR-03 | Integrity check of the audit trail | URS-ATR-004 |
| OQ-ATR-04 | View, filter and export; export is recorded | URS-ATR-006, URS-ATR-007 |
| OQ-ATR-05 | Credentials are not written to the audit trail | URS-ATR-009 |
| OQ-ATR-06 | Reason for change on a GxP value | URS-ATR-010, URS-LIMS-011 |
| OQ-ATR-07 | Role and permission changes are recorded | URS-ATR-005 |
| OQ-ATR-08 | Periodic audit-trail review | URS-ATR-008, URS-ESG-001 |
| OQ-ATR-09 | Document and certificate viewing is recorded | URS-ATR-012, URS-DMS-009 |
| OQ-ATR-10 | Background job actions are attributed to a system actor | URS-ATR-013 |
| OQ-ESG-01 | Signature needs the signer's credential (negative) | URS-ESG-001, URS-ESG-006 |
| OQ-ESG-02 | Signature needs a reason | URS-ESG-005 |
| OQ-ESG-03 | Signature content | URS-ESG-002, URS-ESG-004 |
| OQ-ESG-04 | Signer is always the signed-in user | URS-ESG-001 |
| OQ-ESG-05 | General signing endpoint is restricted (negative) | URS-ESG-010 |
| OQ-ESG-06 | Second person required | URS-ESG-007, URS-LIMS-014 |
| OQ-ESG-07 | Signature shown on printed copy | URS-ESG-008 |
| OQ-ESG-08 | Signature and change are stored together | URS-ESG-009 |
| OQ-LIC-01 | Module state is reported | URS-LIC-001 |
| OQ-LIC-02 | Altered licence is refused (negative) | URS-LIC-002 |
| OQ-LIC-03 | Licence for another installation is refused (negative) | URS-LIC-003 |
| OQ-LIC-04 | Licence install: preview, signature, history | URS-LIC-010, URS-LIC-005, URS-ESG-001 |
| OQ-LIC-05 | Unlicensed module is refused and hidden (negative) | URS-LIC-004 |
| OQ-LIC-06 | Switch a module off and on | URS-LIC-005, URS-LIC-006, URS-LIC-004, URS-ESG-001 |
| OQ-LIC-07 | Sub-module follows its parent | URS-LIC-008 |
| OQ-LIC-08 | Expired licence: grace period, then read-only | URS-LIC-007, URS-LIC-001 |
| OQ-LIC-09 | No licence: platform stays available | URS-LIC-011 |
| OQ-LIC-10 | User and site limits | URS-LIC-009 |
| OQ-LIC-11 | Quality-event sub-modules | URS-LIC-004, URS-ACC-017 |
| OQ-LIC-12 | Background jobs skip an unavailable module | URS-LIC-012 |
| OQ-LIC-13 | Links to an unavailable module | URS-LIC-014 |
| OQ-LIC-14 | Expiry warning | URS-LIC-013 |
| OQ-SEC-01 | Sign-in rate limit | URS-SEC-003 |
| OQ-SEC-02 | Invalid input is refused | URS-SEC-006 |
| OQ-SEC-03 | Security headers and origin | URS-SEC-002 |
| OQ-SEC-04 | Public verification pages | URS-SEC-007, URS-LIMS-020, URS-LMS-007, URS-CAL-012 |
| OQ-SEC-05 | Logs contain no secrets | URS-SEC-005 |
| OQ-SEC-06 | API documentation is not public | URS-SEC-002 |
| OQ-BKP-01 | Backup run | URS-BKP-001, URS-BKP-002, URS-BKP-003 |
| OQ-BKP-02 | Restore into an empty database | URS-BKP-004, URS-BKP-006, URS-BKP-002 |
| OQ-BKP-03 | Backup before upgrade | URS-BKP-007 |
| OQ-QMS-01 | Raise a record | URS-QMS-004, URS-QMS-015 |
| OQ-QMS-02 | Required form blocks the transition (negative) | URS-QMS-006, URS-QMS-019 |
| OQ-QMS-03 | Action restricted to allowed role (negative) | URS-QMS-005 |
| OQ-QMS-04 | Approval: creator cannot approve own record | URS-QMS-007, URS-ESG-007 |
| OQ-QMS-05 | Approval requires electronic signature | URS-QMS-008, URS-ESG-001 |
| OQ-QMS-06 | Rejection requires a reason and ends the record | URS-QMS-009, URS-QMS-017 |
| OQ-QMS-07 | Hold and resume | URS-QMS-010 |
| OQ-QMS-08 | Workflow configuration and versioning | URS-QMS-001, URS-QMS-002 |
| OQ-QMS-09 | Soft delete | URS-QMS-016 |
| OQ-QMS-10 | Child record | URS-QMS-018 |
| OQ-QMS-11 | Due time, breach and escalation | URS-QMS-011, URS-QMS-013 |
| OQ-QMS-12 | Due-time extension | URS-QMS-012, URS-ESG-007 |
| OQ-QMS-13 | Sequential approval | URS-QMS-007 |
| OQ-QMS-14 | Risk criteria block a transition | URS-QMS-020, URS-RISK-008 |
| OQ-QMS-15 | E-mail notification | URS-QMS-014 |
| OQ-QMS-16 | Form deletion keeps submissions | URS-QMS-019 |
| OQ-AUD-01 | Audit register approval | URS-AUD-001, URS-AUD-002, URS-AUD-003, URS-AUD-010 |
| OQ-AUD-02 | Programme execution and findings | URS-AUD-003, URS-AUD-004 |
| OQ-AUD-03 | Non-conformance and CAPA | URS-AUD-005 |
| OQ-AUD-04 | CAPA closure | URS-AUD-006, URS-ESG-001 |
| OQ-AUD-05 | Audit report | URS-AUD-008 |
| OQ-AUD-06 | Recurring schedule | URS-AUD-007 |
| OQ-AUD-07 | Master data | URS-AUD-009 |
| OQ-DMS-01 | Create, submit, reject, approve | URS-DMS-001, URS-DMS-002, URS-DMS-003, URS-ESG-001 |
| OQ-DMS-02 | Author cannot approve own document | URS-DMS-006, URS-ESG-007 |
| OQ-DMS-03 | Direct issue without signature (negative) | URS-DMS-003 |
| OQ-DMS-04 | Content locked during review | URS-DMS-005 |
| OQ-DMS-05 | Revision and version history | URS-DMS-004 |
| OQ-DMS-06 | Periodic review | URS-DMS-007 |
| OQ-DMS-07 | Read and understood | URS-DMS-008, URS-LMS-011 |
| OQ-DMS-08 | Delete and retire | URS-DMS-011, URS-DMS-012 |
| OQ-DMS-09 | Permissions (negative) | URS-ACC-008, URS-DMS-003 |
| OQ-DMS-10 | Controlled print | URS-DMS-010 |
| OQ-LMS-01 | Course life cycle and signed publication | URS-LMS-001, URS-LMS-002, URS-LMS-003, URS-ESG-001 |
| OQ-LMS-02 | Assignment and training matrix | URS-LMS-004 |
| OQ-LMS-03 | Exam: grading, attempts, signature | URS-LMS-005, URS-LMS-006, URS-ESG-001 |
| OQ-LMS-04 | Exam time limit | URS-LMS-005 |
| OQ-LMS-05 | Certificate and public verification | URS-LMS-007 |
| OQ-LMS-06 | Written answers and manual grading | URS-LMS-013, URS-ESG-007 |
| OQ-LMS-07 | Reports | URS-LMS-010, URS-LMS-009 |
| OQ-LMS-08 | Re-assignment on expiry | URS-LMS-008 |
| OQ-LMS-09 | Classroom session | URS-LMS-012 |
| OQ-LIMS-01 | Master data and permissions | URS-LIMS-001, URS-ACC-008 |
| OQ-LIMS-02 | Specification version control | URS-LIMS-004 |
| OQ-LIMS-03 | Sample registration | URS-LIMS-005 |
| OQ-LIMS-04 | Sample receipt checklist | URS-LIMS-006 |
| OQ-LIMS-05 | Chain of custody and aliquots | URS-LIMS-007 |
| OQ-LIMS-06 | Test assignment copies specification limits | URS-LIMS-008, URS-LIMS-003 |
| OQ-LIMS-07 | Start checks: method, analyst, instrument (negative) | URS-LIMS-009, URS-LIMS-025, URS-LIMS-031 |
| OQ-LIMS-08 | Result evaluation and rounding | URS-LIMS-010 |
| OQ-LIMS-09 | Calculation must be used; record retained | URS-LIMS-012, URS-LIMS-013 |
| OQ-LIMS-10 | Review: second person, raw data, signature | URS-LIMS-014, URS-ESG-001, URS-ESG-007 |
| OQ-LIMS-11 | Sample release checks | URS-LIMS-015, URS-ESG-001 |
| OQ-LIMS-12 | Release without signature through the status function (negative) | URS-LIMS-015 |
| OQ-LIMS-13 | OOS investigation | URS-LIMS-016, URS-LIMS-017, URS-ESG-001 |
| OQ-LIMS-14 | Certificate of analysis | URS-LIMS-020, URS-ESG-001, URS-ESG-007 |
| OQ-LIMS-15 | Batch registration rules | URS-LIMS-021 |
| OQ-LIMS-16 | Batch usage decision and release by two persons | URS-LIMS-022, URS-ESG-001, URS-ESG-007 |
| OQ-LIMS-17 | Retained sample and witnessed destruction | URS-LIMS-023, URS-ESG-007 |
| OQ-LIMS-18 | Calculation formula approval | URS-LIMS-013, URS-ESG-007 |
| OQ-LIMS-19 | Reagents and standards | URS-LIMS-024, URS-ESG-007 |
| OQ-LIMS-20 | Analyst authorisation | URS-LIMS-025, URS-ESG-001 |
| OQ-LIMS-21 | Stability study | URS-LIMS-019, URS-ESG-007 |
| OQ-LIMS-22 | Quality-control chart | URS-LIMS-018 |
| OQ-LIMS-23 | Environmental monitoring and media fill | URS-LIMS-026, URS-ESG-001 |
| OQ-LIMS-24 | Raw data files | URS-LIMS-028 |
| OQ-LIMS-25 | Equipment logbook and calibration record | URS-LIMS-027, URS-LIMS-031 |
| OQ-LIMS-26 | Laboratory reports | URS-LIMS-029 |
| OQ-LIMS-27 | Method and test definition approval | URS-LIMS-002, URS-LIMS-003 |
| OQ-LIMS-28 | Instrument result import | URS-LIMS-030, URS-INT-005 |
| OQ-CAL-01 | Instrument and plan | URS-CAL-001, URS-CAL-002 |
| OQ-CAL-02 | Calibration: readings and calculated result | URS-CAL-003, URS-CAL-004, URS-CAL-010 |
| OQ-CAL-03 | Review and approval by different persons with signature | URS-CAL-003, URS-CAL-011, URS-ESG-001, URS-ESG-007 |
| OQ-CAL-04 | Next due date and status | URS-CAL-005, URS-CAL-015 |
| OQ-CAL-05 | Out-of-tolerance assessment | URS-CAL-006, URS-CAL-007, URS-CAL-016 |
| OQ-CAL-06 | Overdue instrument blocked in the laboratory | URS-CAL-008 |
| OQ-CAL-07 | In-use check | URS-CAL-009 |
| OQ-CAL-08 | Label and certificate | URS-CAL-012 |
| OQ-CAL-09 | Gauge R&R | URS-CAL-013 |
| OQ-CAL-10 | Providers and permissions | URS-CAL-014, URS-ACC-008 |
| OQ-RISK-01 | Framework and scoring | URS-RISK-001, URS-RISK-002, URS-RISK-003 |
| OQ-RISK-02 | Assessment approval | URS-RISK-004, URS-ESG-001, URS-ESG-007 |
| OQ-RISK-03 | Controls | URS-RISK-005 |
| OQ-RISK-04 | Residual risk acceptance | URS-RISK-006, URS-ESG-001, URS-ESG-007 |
| OQ-RISK-05 | Release gate on certificate issue | URS-RISK-008 |
| OQ-RISK-06 | Reviews and analytics | URS-RISK-007, URS-RISK-010 |
| OQ-RISK-07 | Trigger from the laboratory | URS-RISK-009 |
| OQ-RISK-08 | Risks are not physically deleted | URS-RISK-011 |
| OQ-INT-01 | ERP interface key | URS-INT-003 |
| OQ-INT-02 | Goods receipt | URS-INT-001, URS-INT-004 |
| OQ-INT-03 | Batch status query | URS-INT-002 |
| OQ-INT-04 | Interface switched off with its module | URS-LIC-004, URS-INT-003 |
| PQ-01 | Deviation to CAPA to closure | URS-QMS-004, URS-QMS-005, URS-QMS-006, URS-QMS-007, URS-QMS-015, URS-QMS-018 |
| PQ-02 | Change control | URS-QMS-004, URS-QMS-006, URS-QMS-007, URS-QMS-020 |
| PQ-03 | Document life cycle with training | URS-DMS-001, URS-DMS-002, URS-DMS-003, URS-DMS-004, URS-DMS-008, URS-LMS-011 |
| PQ-04 | Training course to certificate | URS-LMS-004, URS-LMS-005, URS-LMS-007, URS-LMS-010 |
| PQ-05 | Sample from registration to batch release | URS-LIMS-005, URS-LIMS-006, URS-LIMS-008, URS-LIMS-009, URS-LIMS-010, URS-LIMS-014, URS-LIMS-015, URS-LIMS-020, URS-LIMS-022 |
| PQ-06 | Out-of-specification result | URS-LIMS-016, URS-LIMS-017, URS-LIMS-015 |
| PQ-07 | Calibration cycle | URS-CAL-003, URS-CAL-004, URS-CAL-005, URS-CAL-006, URS-CAL-007 |
| PQ-08 | Internal audit cycle | URS-AUD-001, URS-AUD-003, URS-AUD-004, URS-AUD-005, URS-AUD-008 |
| PQ-09 | Risk assessment | URS-RISK-003, URS-RISK-004, URS-RISK-006 |
| PQ-10 | Periodic audit-trail review and access review | URS-ATR-008, URS-ATR-006, URS-ACC-012 |
| PQ-11 | Backup and restore test | URS-BKP-004, URS-BKP-005, URS-BKP-006 |
| PQ-12 | Normal load | URS-SEC-009 |
| PQ-13 | Module configuration under change control | URS-LIC-005, URS-LIC-010 |
