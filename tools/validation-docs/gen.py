import re, os, collections
import urs, kg, risks, tests_a, tests_b
U, KG, R, T = urs.U, kg.KG, risks.R, tests_a.T
OUT = '/Users/shriyanshkumar/Desktop/Ashish/quantumkaizen/repo/docs/validation/'
os.makedirs(OUT, exist_ok=True)
BASE = 'Draft prepared 2026-12-27 from the working copy of branch `lims-kairoz-port` (last commit `816bcd0`, plus uncommitted work in progress). Not approved. Not executed.'

def c(s):  # table cell
    return str(s).replace('|', '\\|').replace('\n', ' ')
def table(head, rows):
    o = ['| ' + ' | '.join(head) + ' |', '|' + '|'.join(['---'] * len(head)) + '|']
    o += ['| ' + ' | '.join(c(x) for x in r) + ' |' for r in rows]
    return '\n'.join(o) + '\n'
def write(name, text):
    p = OUT + name
    assert not os.path.exists(p) or os.environ.get('REGEN') == '1', p + ' exists'
    open(p, 'w').write(text.rstrip() + '\n')
    print(name, len(text.splitlines()), 'lines')

HEADER = lambda title, doc: f'# {title}\n\n| | |\n|---|---|\n| System | Quantum Kaizen |\n| Document | {doc} |\n| Status | {BASE} |\n| Prepared by (supplier) | ____________________ Date: __________ |\n| Reviewed by (customer system owner) | ____________________ Date: __________ |\n| Approved by (customer QA) | ____________________ Date: __________ |\n\n'

# ───── priorities
CLS = {('H','L'):2,('H','M'):1,('H','H'):1,('M','L'):3,('M','M'):2,('M','H'):1,('L','L'):3,('L','M'):3,('L','H'):2}
PRI = {(1,'H'):'Medium',(1,'M'):'High',(1,'L'):'High',(2,'H'):'Low',(2,'M'):'Medium',(2,'L'):'High',(3,'H'):'Low',(3,'M'):'Low',(3,'L'):'Medium'}
RIG = {'High':'Positive, negative and boundary tests of every requirement','Medium':'Positive tests and the main negative tests','Low':'Positive test of the main function, or supplier evidence'}
W = {'H':'High','M':'Medium','L':'Low'}
for x in R:
    x['cls'] = CLS[(x['s'], x['p'])]; x['pri'] = PRI[(x['cls'], x['d'])]
RBY = {x['id']: x for x in R}
cov = collections.defaultdict(list)
for x in T:
    for r in x['urs']: cov[r].append(x['id'])
UID = {x['id'] for x in U}; KID = {x['id'] for x in KG}
for x in T:
    for r in x['urs']: assert r in UID, (x['id'], r)
alltext = ' '.join([x['gaps'] for x in U] + [x['note'] + x['pre'] + ' '.join(a + b for a, b in x['steps']) for x in T] + [x['basis'] for x in R])
for g in set(re.findall(r'KG-\d{3}', alltext)): assert g in KID, g

# ───── 01 URS
o = HEADER('User Requirements Specification', '01 of the validation package')
o += '''## 1. Purpose

This document lists the requirements that a regulated user is expected to place on Quantum Kaizen. It is a supplier template. The customer must review it, remove requirements for modules they do not use, add their own, and approve the result as their URS.

Every requirement was written against the source code. The column "Status" says what was found there. It is not a test result: nothing in this package has been executed (see KNOWN-GAPS.md, KG-073).

## 2. Status values

| Status | Meaning |
|---|---|
| Implemented | The function was found in the committed source code. |
| Partly implemented | Part of the requirement is met. The known-gap column names what is missing. |
| In progress | Code exists in the uncommitted working copy and is not released. It may change. |
| Not implemented | Nothing in the code meets the requirement. |
| Customer responsibility | Met by the customer's infrastructure or procedures, not by the software. |
| Supplied, not verified | Delivered with this package (scripts) but never run. |

A requirement that is not "Implemented" stays in this list on purpose. The customer decides for each one whether to accept the gap with a procedural control, wait for the supplier, or not use the function.

## 3. Numbering

`URS-<area>-nnn`. Areas: ''' + ', '.join(f'{m} ({t})' for m, t in urs.MODULE_TITLES) + '''.

## 4. Summary

'''
cnt = collections.Counter(x['status'] for x in U)
rows = []
for m, t in urs.MODULE_TITLES:
    cm = collections.Counter(x['status'] for x in U if x['mod'] == m)
    rows.append([t, sum(cm.values())] + [cm.get(k, 0) for k in 'IPGNCS'])
rows.append(['**Total**', len(U)] + [cnt.get(k, 0) for k in 'IPGNCS'])
o += table(['Area', 'Requirements', 'Implemented', 'Partly', 'In progress', 'Not implemented', 'Customer', 'Supplied, not verified'], rows)
o += '\n## 5. Requirements\n'
for m, t in urs.MODULE_TITLES:
    o += f'\n### 5.{[k for k,_ in urs.MODULE_TITLES].index(m)+1} {t}\n\n'
    o += table(['ID', 'Requirement', 'Status', 'Known gap'], [[x['id'], x['text'], urs.STATUS[x['status']], x['gaps'] or '—'] for x in U if x['mod'] == m])
write('01-user-requirements-specification.md', o)

# ───── 03 Risk assessment
o = HEADER('Functional Risk Assessment', '03 of the validation package')
o += '''## 1. Purpose and method

This assessment ranks each function of the system by the risk its failure poses to patient safety, product quality and data integrity, and sets the depth of testing from that rank. The method follows the two-step approach of GAMP 5 (second edition), Appendix M3.

The ratings are the supplier's proposal. They reflect what was found in the code, including the known gaps. The customer must review them against their own processes and products; a function that is low risk for one site may be high for another.

**Step 1: risk class** from severity and probability.

| Severity \\ Probability | Low | Medium | High |
|---|---|---|---|
| High | Class 2 | Class 1 | Class 1 |
| Medium | Class 3 | Class 2 | Class 1 |
| Low | Class 3 | Class 3 | Class 2 |

**Step 2: risk priority** from risk class and detectability.

| Risk class \\ Detectability | High | Medium | Low |
|---|---|---|---|
| Class 1 | Medium | High | High |
| Class 2 | Low | Medium | High |
| Class 3 | Low | Low | Medium |

**Definitions**

| Term | High | Medium | Low |
|---|---|---|---|
| Severity | Failure can lead to a wrong quality decision (release, approval, disposition) or to loss or falsification of a GxP record | Failure delays or weakens a quality process without a wrong decision | No effect on GxP records or decisions |
| Probability | New or untested code, a known gap in the function, or complex logic | Established code with no automated test | Simple function, or one protected by automated tests or by the database |
| Detectability | A failure would be seen at once by the user or stops the work | A failure would be found by a later review step | A failure is unlikely to be noticed in routine use |

**GxP impact**: Direct = the function creates, changes or decides on a GxP record. Indirect = it supports a GxP process. None = no GxP relevance.

**Testing rigour** by priority:

| Priority | Testing |
|---|---|
''' + ''.join(f'| {k} | {v} |\n' for k, v in RIG.items()) + '''
Probability is rated higher than usual for most functions because the system has very few automated tests (KG-072) and has never been through formal testing (KG-073).

## 2. Assessment

'''
rows = []
for x in R:
    rows.append([x['id'], x['fn'], x['gxp'], x['harm'], W[x['s']], W[x['p']], x['cls'], W[x['d']], f"**{x['pri']}**", x['basis']])
o += table(['ID', 'Function', 'GxP impact', 'What can go wrong', 'Severity', 'Probability', 'Class', 'Detectability', 'Priority', 'Basis for the rating and existing controls'], rows)
pc = collections.Counter(x['pri'] for x in R)
o += f"\nPriority High: {pc['High']} functions. Medium: {pc['Medium']}. Low: {pc['Low']}.\n"
o += '\n## 3. Requirements and tests per function\n\n'
rows = []
for x in R:
    us = [y['id'] for y in U if y['ra'] == x['id']]
    ts = sorted({t for y in us for t in cov.get(y, [])})
    rows.append([x['id'], x['pri'], ', '.join(us), ', '.join(ts) or 'None'])
o += table(['ID', 'Priority', 'Requirements', 'Test cases'], rows)
o += '''
## 4. Residual risk

A function whose tests fail, or whose requirement is "Not implemented" or "Partly implemented", carries residual risk that testing cannot remove. For each such item the customer must record one of: a procedural control (SOP), a decision not to use the function, or a dated commitment from the supplier. KNOWN-GAPS.md is the starting list. The validation report must state the residual risk that is accepted and who accepted it.

| Known gap | Decision (procedural control / not used / wait for fix) | Reference | Accepted by / date |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
'''
write('03-risk-assessment.md', o)

# ───── protocols
ACCOUNTS = '''| Account | Role | Purpose |
|---|---|---|
| TA-ADMIN | SUPER_ADMIN | Administration steps. Never used to prove a restriction, because SUPER_ADMIN bypasses permission checks and some second-person rules. |
| TA-USER-A, TA-USER-B | OQ_FULL: every functional permission, no administration permission, no `site.view_all` | First and second person in every workflow. Site 1. |
| TA-USER-C | OQ_CAPA_ONLY: the five `wf_type` permissions of the CAPA type and `ticket` read; where a test says so, also the permissions named in that test | Per-type access and third-person steps. |
| TA-READ | OQ_READ: only permissions ending in `.read` | Negative tests of change functions. |
| TA-NONE | OQ_NONE: no permissions | Negative tests of read functions. |
| TA-SITE2 | OQ_FULL, assigned to site 2 | Site restriction. |

Each account belongs to one named tester for the duration of the test. Record the mapping of account to person in the execution record. Create the roles under Settings > Master Data > Roles and Access Control before testing; their creation is itself evidence for OQ-ACC.
'''
RULES = '''1. Execute each step as written. Write what you observed in "Actual result"; do not write "as expected".
2. Mark each step Pass or Fail. A step passes only when the actual result equals the expected result.
3. Attach evidence (screenshot or export with date and time visible) for every step marked with a refusal or a signature, and for every failed step. Write the evidence reference in "Actual result".
4. Do not change an expected result. If you believe it is wrong, mark the step Fail and raise a deviation.
5. Each failed step gets a deviation number in the deviation log at the end. The test is closed only when the deviation is resolved or accepted.
6. Initial and date each step. Corrections: single line through, initials, date, reason.
7. Some tests carry a note "Expected to FAIL". These confirm a gap listed in KNOWN-GAPS.md. Execute them anyway: the result shows whether the gap is still present in the version under test.
8. Tests marked "In progress" or "PLACEHOLDER" describe functions that were not released when this protocol was written. Confirm or rewrite them against the released version, under document control, before execution.
9. Steps that use a REST client replay a request the screen sends, with the session token of another test account. The refusal code is in the response body at `error.details.code`.
10. Tests marked TEST ENVIRONMENT or VALIDATION ENVIRONMENT must never be run on production.
'''
def exec_record(extra=''):
    return '''| | |
|---|---|
| Environment name and address | |
| Software release and commit id | |
| Database name and server | |
| Browser and version | |
| Execution start date | |
| Execution end date | |
''' + extra + '''
| Tester (name) | Initials | Signature | Test account(s) used |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
'''
def render_tests(tests):
    o = ''
    for x in tests:
        o += f"\n### {x['id']} {x['title']}\n\n"
        o += f"**Requirements:** {', '.join(x['urs'])}\n\n"
        if x['pre'] and x['pre'] != '—': o += f"**Prerequisites:** {x['pre']}\n\n"
        if x['note']: o += f"**Note:** {x['note']}\n\n"
        o += table(['Step', 'Action', 'Expected result', 'Actual result', 'Pass / Fail', 'Tester / date'], [[i + 1, a, e, '', '', ''] for i, (a, e) in enumerate(x['steps'])])
        o += '\nTest result: Pass / Fail (circle). Deviation no.: ________ Reviewed by: ____________ Date: ________\n'
    return o
def summary(tests):
    return table(['Test', 'Title', 'Steps', 'Result (Pass / Fail)', 'Deviation no.', 'Tester / date'], [[x['id'], x['title'], len(x['steps']), '', '', ''] for x in tests])
DEVLOG = '''| Deviation no. | Test and step | Description | Impact assessment | Resolution | Closed by / date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |
'''
CONCL = lambda name: f'''The {name} is complete when every test has a result, every deviation is closed or accepted with a documented reason, and the statement below is signed.

Number of tests executed: ______ Passed: ______ Failed: ______ Open deviations: ______

Conclusion (acceptable / not acceptable, with reason): ________________________________________________

| Role | Name | Signature | Date |
|---|---|---|---|
| Test lead | | | |
| System owner | | | |
| Quality assurance | | | |
'''

IQ = [x for x in T if x['id'].startswith('IQ-')]
OQ = [x for x in T if x['id'].startswith('OQ-')]
PQ = [x for x in T if x['id'].startswith('PQ-')]

o = HEADER('Installation Qualification Protocol', '05 of the validation package')
o += '''## 1. Purpose

To show that the system is installed in the environment as specified: the right software version, the right database level, the required configuration, and the supporting services and procedures.

Run this protocol once for each environment that is qualified (validation and production). Repeat the tests named in docs/operations/release-and-upgrade.md, section 7, after each upgrade.

## 2. Scope and limits

The supplier provides the application as container images or as a build from source. The servers, network, TLS, database service, monitoring and backup storage are the customer's (or the hosting provider's) and are qualified under the customer's infrastructure procedures. This protocol checks only the points where the application depends on them.

No command in this protocol changes data. Queries are read-only.

## 3. Execution rules

''' + RULES + '''
## 4. Execution record

''' + exec_record() + '''
## 5. Test cases
''' + render_tests(IQ) + '''
## 6. Summary of results

''' + summary(IQ) + '''
## 7. Deviation log

''' + DEVLOG + '''
## 8. Conclusion

''' + CONCL('installation qualification')
write('05-iq-protocol.md', o)

o = HEADER('Operational Qualification Protocol', '06 of the validation package')
groups = [('ACC', 'Access control'), ('ATR', 'Audit trail'), ('ESG', 'Electronic signature'), ('LIC', 'Licensing and module toggles'), ('SEC', 'Security'), ('BKP', 'Backup and recovery'), ('QMS', 'Quality events'), ('AUD', 'Audit management'), ('DMS', 'Document management'), ('LMS', 'Training'), ('LIMS', 'Laboratory'), ('CAL', 'Calibration'), ('RISK', 'Risk management'), ('INT', 'Integrations')]
def grp(g): return sorted([x for x in OQ if x['id'].startswith(f'OQ-{g}-')], key=lambda x: x['id'])
nfail = sum(1 for x in OQ if 'Expected to FAIL' in x['note'] or 'expected to FAIL' in x['note'])
ndraft = sum(1 for x in OQ if 'In progress' in x['note'] or 'PLACEHOLDER' in x['note'])
o += f'''## 1. Purpose

To show that each function works as specified in the functional specification, across its operating range, including refusal of what must be refused.

## 2. Scope

{len(OQ)} test cases with {sum(len(x['steps']) for x in OQ)} steps:

''' + table(['Section', 'Area', 'Tests', 'Steps'], [[f'6.{i+1}', n, len(grp(g)), sum(len(x['steps']) for x in grp(g))] for i, (g, n) in enumerate(groups)]) + f'''
Execute only the sections for modules the customer has licensed and will use, plus sections 6.1 to 6.6, which apply to every installation. Record sections not executed, with the reason, in section 4.

{nfail} test cases contain steps that are expected to fail today because they test a requirement the software does not yet meet. They are marked. {ndraft} test cases cover functions that were in progress and unreleased when this protocol was written; they are marked and must be confirmed against the release.

Tests were written from the source code and have not been dry-run. Screen labels and messages may differ in detail; record such differences as observations, not failures, when the behaviour is as expected.

## 3. Execution rules

''' + RULES + '''
## 4. Execution record

''' + exec_record('''
Sections not executed and reason: ________________________________________________
''') + '''
## 5. Prerequisites

1. Installation qualification of this environment completed and approved.
2. A dedicated validation environment with its own database. Never production.
3. Background worker and Redis running (IQ-09).
4. Two sites exist. Master data needed by each section is described in its tests.
5. Test accounts and roles:

''' + ACCOUNTS + '''
## 6. Test cases
'''
for i, (g, n) in enumerate(groups):
    o += f'\n## 6.{i+1} {n}\n' + render_tests(grp(g))
o += '''
## 7. Summary of results

''' + summary(sorted(OQ, key=lambda x: ([g for g, _ in groups].index(x['id'].split('-')[1]), x['id']))) + '''
## 8. Deviation log

''' + DEVLOG + '''
## 9. Conclusion

''' + CONCL('operational qualification')
write('06-oq-protocol.md', o)

o = HEADER('Performance Qualification Protocol', '07 of the validation package')
o += '''## 1. Purpose

To show that the system, as configured by the customer, supports the customer's own processes when used by trained users following approved procedures.

## 2. How to use this protocol

The supplier cannot write the customer's PQ. The scenarios below are a frame. For each one the customer must add: the SOP it follows, the real workflow, form, specification or course used, the roles of the people who execute it, and the acceptance criteria of that SOP. Scenarios for modules that are not used are removed.

Execute in the production environment before go-live with records marked as PQ records (or in a validation environment that is an exact copy of the production configuration), using real user accounts with production roles, not the OQ test accounts.

## 3. Execution rules

''' + RULES + '''
## 4. Execution record

''' + exec_record() + '''
## 5. Prerequisites

1. Operational qualification completed; all deviations closed or accepted.
2. Production configuration (roles, access matrix, workflows, forms, master data) entered and approved under change control.
3. Users trained on the SOPs; training records available.
4. Supporting procedures approved (IQ-15).

## 6. Scenarios
''' + render_tests(PQ) + '''
## 7. Summary of results

''' + summary(PQ) + '''
## 8. Deviation log

''' + DEVLOG + '''
## 9. Conclusion

''' + CONCL('performance qualification')
write('07-pq-protocol.md', o)

# ───── 08 RTM
o = HEADER('Requirements Traceability Matrix', '08 of the validation package')
o += '''## 1. Purpose

Traces every user requirement to the functional specification section that describes it, the risk assessment item that rates it, and the test cases that verify it.

## 2. Reading the matrix

- **FS**: section of 02-functional-specification.md.
- **Risk**: item of 03-risk-assessment.md, with its priority.
- **Tests**: IQ in 05, OQ in 06, PQ in 07.
- **No test** means no test case exists, for the reason given.
- A requirement whose status is not "Implemented" is still traced. Its tests are expected to fail, in whole or in part, until the gap is closed.
- The columns "Result" and "Deviation" are filled in after execution.

'''
notest = lambda x: {'N': 'No test: not implemented', 'C': 'No test: customer procedure'}.get(x['status'], 'No test: cannot be tested by a user; verify by code review')
for m, t in urs.MODULE_TITLES:
    o += f'\n### {t}\n\n'
    rows = []
    for x in U:
        if x['mod'] != m: continue
        rows.append([x['id'], urs.STATUS[x['status']], x['fs'], f"{x['ra']} ({RBY[x['ra']]['pri']})", ', '.join(cov[x['id']]) if x['id'] in cov else notest(x), x['gaps'] or '—', '', ''])
    o += table(['Requirement', 'Status', 'FS', 'Risk (priority)', 'Tests', 'Known gap', 'Result', 'Deviation'], rows)
unc = [x['id'] for x in U if x['id'] not in cov]
o += f'''
## 3. Coverage

| | |
|---|---|
| Requirements | {len(U)} |
| Requirements with at least one test case | {len(U) - len(unc)} |
| Requirements without a test case | {len(unc)}: {', '.join(unc)} |
| IQ test cases | {len(IQ)} |
| OQ test cases | {len(OQ)} |
| PQ scenarios | {len(PQ)} |

## 4. Test case to requirement (reverse trace)

''' + table(['Test', 'Title', 'Requirements'], [[x['id'], x['title'], ', '.join(x['urs'])] for x in IQ + sorted(OQ, key=lambda x: ([g for g, _ in groups].index(x['id'].split('-')[1]), x['id'])) + PQ])
write('08-traceability-matrix.md', o)

# ───── KNOWN-GAPS
o = '''# Known Gaps

Status: ''' + BASE + f'''

## Purpose

This is a plain list of what Quantum Kaizen does not do, does only in part, or has not been verified, as found by reading the source code. It exists so that a customer's QA, CSV and IT teams can see the gaps before they find them in testing or in an inspection.

{len(KG)} items. Each has an id (`KG-nnn`) that the other documents of this package refer to. Numbers are not continuous.

## How this list was made, and its limits

- It was made by reading the code. No test was executed, and the database was not accessed. An item marked as present in the other documents means "found in the code", not "tested".
- The working copy was being changed by other developers while this list was written (licensing, multi-factor authentication, single sign-on, rate limiting, logging, health checks, instrument import, dashboards). Items marked "in progress" describe what was seen on the date above; they must be re-checked against the release.
- The list is not complete. A code reading finds gaps in what exists; it is weaker at finding what was never thought of. The customer's own testing will add to it.
- "Evidence" names the file where the gap can be seen. Paths are relative to the repository root.

## What the customer should do with it

For each item that touches a function the customer will use, record a decision in the residual-risk table of 03-risk-assessment.md: a procedural control, not using the function, or waiting for a fix.

## Does not exist at all

| Item | State |
|---|---|
| Independent penetration test | Not done (KG-070) |
| Load or performance test | Not done (KG-071) |
| Executed validation (IQ, OQ, PQ results) | Not done (KG-073) |
| Tested restore of a backup | Not done (KG-080) |
| Versioned release, release notes | None yet (KG-074) |
| SAML single sign-on, user provisioning from a directory | Not implemented (KG-011) |
| Direct connection to laboratory instruments or data systems | Not implemented (KG-155) |
| E-mail notifications | Not implemented (KG-107) |
| Archiving of old records, record retention rules | Not implemented (KG-051) |
| Server-side sign-out and session revocation | Not implemented (KG-013) |
| Supplier quality system certificate (for example ISO 9001, ISO 27001), SOC 2 report | None is held in the repository; none is claimed |

## In progress (uncommitted, unreleased)

| Item | Reference |
|---|---|
| Licensing and module toggles | KG-001 to KG-008 |
| Multi-factor authentication (authenticator app) | KG-010 |
| Single sign-on (OpenID Connect) | KG-011 |
| Rate limiting | KG-012 |
| Session idle timeout | KG-013 |
| Structured logs, health checks, metrics | KG-062 |
| Instrument result file import, outgoing webhooks | KG-155 |
'''
for a, t in kg.KG_AREAS:
    o += f'\n## {a}. {t}\n\n'
    o += table(['ID', 'Gap', 'Detail', 'Evidence'], [[x['id'], x['title'], x['detail'], x['evidence']] for x in KG if x['area'] == a])
write('KNOWN-GAPS.md', o)

print('URS', len(U), dict(cnt)); print('IQ', len(IQ), 'OQ', len(OQ), 'steps', sum(len(x['steps']) for x in OQ), 'PQ', len(PQ)); print('OQ expected-fail', nfail, 'draft', ndraft); print('uncovered', unc)
print({g: len(grp(g)) for g, _ in groups})
