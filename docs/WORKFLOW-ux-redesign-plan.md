# Workflow: end-to-end analysis and UX redesign plan

**Date:** 2026-12-29 · **Status:** approved and built 2026-12-29 (all phases, not yet committed or released); section 0 lists what is still open
**Scope:** designing a workflow → publishing → raising a ticket → doing the work → approving → tracking.
**Method:** code review of the client and engine, plus read-only counts on the configured (Neon) database. The screens were not tested with real users or in a browser.

## 0. Status

Phases 0 to 4 are built, with decisions D1 to D5 as recommended. The rest of this document describes the system **before** the change.

Still open:

- **QA agreement on controlled behaviour** (D2 to D4) and the matching functional specification, risk assessment and OQ updates.
- **E-mail** needs SMTP settings (`SMTP_HOST`, `MAIL_FROM`, `APP_URL`). Until then only in-app notifications are sent. No e-mail has been sent through a real server yet.
- **Second-person publishing** is built but off (`WORKFLOW_PUBLISH_REVIEW`).
- **Existing workflows** pass the new publish rules (18 of 18), but each must be republished once to benefit from per-action settings.
- **Due-time extensions** still have no decision screen (KG-106).
- **No test with real users** has been done, so the "done when" criteria for phases 1 and 3 are not yet confirmed.

## 1. Summary

The engine covers a lot: versions, forms, approvals, SLA, child tickets. Three things make it hard to use:

1. **Some configured rules do not work.** Parallel branches, decisions, "all must approve", approval from the approval card, and blocking child tickets do not behave as the screens say.
2. **Users are not told what to do next.** There is no list of "waiting for me", approvers are not notified, and approvals sit under the History tab.
3. **The builder exposes engine terms and can lose work.** Everything is in one 320px panel, there is no undo or unsaved-changes warning, and Publish rejects most existing workflows.

**Recommendation:** fix the broken rules first (Phase 0), then the ticket page and inbox, which every user sees, then the builder, which a few administrators see.

### Current data

| Measure | Value |
|---|---|
| Latest-version workflows | 22 (18 active, 4 draft) |
| Workflows with stages that **Publish would refuse** today | **17 of 18** |
| Actions with an approval policy | 5 of 95 |
| Actions limited to a role or user | 0 of 95 |
| Open tickets / open with no assignee | 78 / 42 |
| Approvals pending / expired | 6 / 3 |
| Fork, join or decision steps in use | 0 |
| Policies using a mode other than SINGLE | 0 |

The fork and multi-approver defects therefore affect nobody yet, but will affect the first workflow that uses them.

## 2. Findings

Severity: **A** = wrong behaviour or lost work · **B** = blocks or misleads users · **C** = friction.

### 2.1 Rules that do not work

| # | Sev | Finding | Where |
|---|---|---|---|
| R1 | A | **Tickets get stuck at a Fork or Decision.** The engine parks the ticket on that node and waits for an action, but these nodes have no actions. | `engine/orchestrator.ts` `forwardAction` |
| R2 | A | **A Decision does not decide.** It is saved without a split type, so the engine treats it as "all branches". The builder has no field for conditions. | `builder.serializer.ts`, `graph.layer.ts` |
| R3 | A | **"All required" passes after one approval.** It checks `requiredCount`, which defaults to 1 and is hidden in this mode. Confirmed by running the rule. | `approval.layer.ts`, `ApprovalPolicyEditor.tsx` |
| R4 | A | **"Sequential" can be selected but not configured**, and with no sequence it passes after one approval. Known issue KG-102 covers the multi-step case. | same |
| R5 | A | **Approving from the approval card does not move the ticket.** The user is told to "re-invoke the action", but doing so opens a new approval, because only PENDING ones are looked up. | `approval.service.ts`, `ensureInstance` |
| R6 | A | **"Blocking" child tickets do not block.** The setting is stored and displayed but never checked. | `ticket.service.ts`, orchestrator |
| R7 | B | **The stage "Email notification" switch does nothing.** It is stored but no email is sent. On for 2 stages. | `workflow.builder.ts` |
| R8 | B | **A Hold action does not pause the SLA.** Only the separate hold endpoint does. Even then the deadline is not moved (KG-104). | `holdViaAction` |
| R9 | B | A normal stage with two outgoing arrows silently uses only the first. Validation does not warn. | `graph.layer.ts`, `workflow.validator.ts` |
| R10 | B | **Expired approvals** are closed without telling anyone. | `checkApprovalDeadlines.ts` |

### 2.2 Builder

| # | Sev | Finding |
|---|---|---|
| B1 | A | **Unsaved work can be lost.** There is no autosave, leave warning or undo. Pressing Activate/Deactivate also reloads the canvas from the last saved copy. |
| B2 | A | **Removing an action that has a policy removes only the policy.** Two updates start from the same old data and the second restores the action. A second click is needed. |
| B3 | B | **Publish requires an approval policy on every action,** including Submit and Hold. This is why 17 of 18 workflows cannot be republished. Each policy also adds an e-signature when signing is enabled. |
| B4 | B | **No control for who may perform an action.** The engine supports it; the builder never shows it, so all 95 actions are open to anyone with transition rights. |
| B5 | B | Save draft, Publish and Activate sit side by side with unclear differences. Activate uses the published version, not what is on the canvas. |
| B6 | B | Validation runs only on Publish and gives a text list that does not link to the stage. Publish warnings from the server (e.g. skipped roles) are never shown. |
| B7 | C | Setup terms are technical: SINGLE, QUORUM, XOR, "strict role match" (which has no effect, KG-102), "Position", "Primary/Secondary". |
| B8 | C | Eight setting groups are stacked in one narrow panel. Setting approvers on one action silently changes all actions on the stage. |
| B9 | C | Dragged positions are discarded at the next change or reload. |
| B10 | C | No templates, duplicate, rename, version history, compare, or test run. |
| B11 | C | The three-column layout is fixed and does not adapt to small screens. |

### 2.3 Raising and working a ticket

| # | Sev | Finding |
|---|---|---|
| T1 | B | **No "My work" list.** "Mine" means *created by me*. Nothing lists tickets assigned to me, forms I must fill, or approvals waiting for me. |
| T2 | B | **No notification for a new approval or a stage reaching you.** Workflow notices cover assignment and escalation only, although the notification panel already has an Approvals tab. |
| T3 | B | **Approvals are hidden.** The card is in the History tab and again inside an Activity pop-up. |
| T4 | B | **Buttons mislead approvers.** An action needing approval looks clickable to everyone; non-approvers are refused only after typing a reason and password. |
| T5 | B | **Wrong success message.** When more approvers are needed, the user sees "Moved to next stage" although the ticket has not moved. |
| T6 | B | **Missing forms also block Reject, Return and Hold,** so an incomplete ticket cannot be sent back. |
| T7 | B | **False priority warning.** The ticket page does not pass the priority to the form section, so high-risk or reportable records always show "Priority is not set". |
| T8 | B | The stage bar marks stages as done by position, so skipped branches look completed. |
| T9 | C | The page opens on Details, not on the form that must be filled. Disabled buttons explain why only on hover. |
| T10 | C | Comments and documents are behind an unlabelled icon; the raise screen refers to a "Documents tab" that is not on the page. |
| T11 | C | Files cannot be attached while raising a ticket. The workflow is a plain list with no description or preview of the steps. |
| T12 | C | On the Tickets page, Open/Completed/Rejected counts and the priority filter cover only the loaded rows (50 at first). |
| T13 | C | The confirmation dialog shows "Behavior: FORWARD", and does not say where the ticket goes next. |

## 3. Target experience

**Principles:** say what happens next · one obvious main action · plain words · never lose work · show problems where they occur.

### 3.1 My work (new landing list)

```
My work      Approvals 3 | Forms to fill 5 | Assigned to me 8 | Raised by me
----------------------------------------------------------------------------
CAPA-014  Label mix-up, line 2      QA Review     Approve     Overdue 1 day
DEV-092   Temperature excursion     Investigation Fill form   Due in 4 h
```

Each row states the task, not only the status. The sidebar shows the count.

### 3.2 Ticket page

```
CAPA-014  Label mix-up, line 2          High   Due 2 Jan   Asha R.   [...]
(done) Initiation -- (now) QA Review -- Implementation -- Closure
+--------------------------------------------------------------------------+
| WAITING FOR YOU: approve QA Review                                       |
| Forms 2/2 complete · 1 of 2 approvals (Ravi approved 2 h ago)            |
| Next: Implementation               [Send back] [Reject] [Approve & sign] |
+--------------------------------------------------------------------------+
Work | Details | Comments 4 | Files 2 | History
```

- The **next-step card** replaces the action bar and approval card. It covers five cases: you must act, someone else must act (named), forms are missing (linked), on hold, closed.
- The page opens on **Work** when a form or approval is waiting.
- Secondary actions (hold, reassign, raise child, delete) go under the menu.

### 3.3 Builder

```
< CAPA process   v3 live · editing v4 draft   Saved 10:42   [Test] [Review & publish]
+---------------------------------------------+-----------------------------+
|  (+ between stages)                         | QA Review            2 issues|
|  [Initiation] -> [QA Review !] -> [Closure] | Steps | People | Forms | Time|
+---------------------------------------------+-----------------------------+
```

- Add a stage from a **+** on the connector, with the connection made automatically.
- Four tabs per stage: **Steps** (buttons and where each leads), **People** (who can act, who approves), **Forms**, **Time** (deadline and reminders).
- A readable line per stage: "QA Head approves within 2 days, then goes to Implementation."
- One lifecycle: *Draft → Review & publish → Live*. "Turn off" moves to the menu.

| Today | Proposed |
|---|---|
| SINGLE and ANY | Any one person |
| ALL_REQUIRED | Everyone listed |
| QUORUM | At least N people |
| SEQUENTIAL | One after another |
| Fork / Join | Parallel work / Wait for all |
| Decision (XOR) | Choose a path |
| Position | drag to reorder |

SINGLE and ANY currently behave the same, so they become one choice.

## 4. Delivery phases

Size is relative: S, M, L.

### Phase 0 — Make the rules true (do first)

| Item | Fixes | Size |
|---|---|---|
| Pass through Fork and Decision automatically; save Decision as "one path" | R1, R2 | M |
| "Everyone listed" checks each named user and, for each role, at least one holder | R3 | M |
| Hide Sequential and Decision until they can be configured (Phase 3); refuse them on publish | R2, R4 | S |
| A final approval moves the ticket in the same transaction, from either screen | R5 | M |
| Enforce blocking child tickets; pause the SLA on a Hold action and move the deadline on resume | R6, R8 | M |
| Require a policy only on actions marked "needs approval" | B3 | S |
| Fix action removal, canvas reload, success message and priority warning | B1 (part), B2, T5, T7 | S |
| Apply form checks only to forward actions | T6 | S |
| Warn about several arrows from a normal stage | R9 | S |

**Done when:** engine tests cover every approval mode, fork/join, decision, return, reject and hold against a test database; existing workflows can be republished. Before this work, only one straight-line approval path was tested (`ticket-workflow.test.ts`).

### Phase 1 — Ticket page and My work

| Item | Fixes | Size |
|---|---|---|
| `GET /api/my-work`: approvals, forms, assigned; filtered by site and type | T1 | M |
| My work page, sidebar count, dashboard tile | T1 | M |
| Notify on: approval needed, stage reached, sent back, decided, expiring, expired | T2, R10 | M |
| `allowed-actions` also returns `isApprover`, approvals so far, waiting-on names, next stage, block reason | T4, T13 | M |
| Next-step card; Work / Details / Comments / Files / History tabs | T3, T9, T10 | L |
| Stage bar uses real history; shows person and time per stage | T8 | S |
| Server-side counts, priority filter and "assigned to me" | T12 | S |

**Done when:** an approver can go from notification to signed decision without opening another tab, and every disabled button shows its reason on screen.

### Phase 2 — Raising a ticket

- Workflow cards with description and step preview; one-step form when the module has only one workflow. (S)
- Attach files while raising; keep an unsent draft. (M)
- Choose an assignee, or a default owner per stage, to reduce the 42 unassigned tickets. (M)

### Phase 3 — Builder

| Item | Fixes | Size |
|---|---|---|
| Autosave, saved indicator, leave warning, undo/redo | B1 | M |
| Tabbed stage panel, plain wording, drag to reorder | B7, B8 | L |
| "Who can do this" on each action; approvers set per stage, with an explicit per-action override | B4, B8 | M |
| Live checks: marker on the stage, click to go to the problem; show server warnings | B6 | M |
| Add stage on connector; keep saved positions; small-screen layout | B9, B11 | M |
| Condition editor for "Choose a path"; ordered approver list for "One after another", with engine support | R2, R4 | L |
| Review & publish: list of changes and a required reason | B5, B10 | M |

**Done when:** a new administrator builds and publishes a three-stage approval workflow without help.

### Phase 4 — Scale and control

- Templates (CAPA, Deviation, Change Control, Document Review), duplicate, rename. (M)
- Version history and compare. (M)
- Test run: walk a sample ticket through the draft without creating records. (L)
- Second-person approval of workflow changes (KG-101). (M)
- Email channel, including the stage switch (R7). Hide the switch until then. (M)
- Bottleneck report: average time per stage, overdue by stage. (M)

## 5. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| D1 | Must every action have an approval policy? | No. Only those marked "needs approval"; Submit and Hold should not need one. |
| D2 | What does a rejected approval do? | Today it closes the ticket permanently. Keep Reject, and offer **Send back** as the main alternative. |
| D3 | "Everyone listed" with a role: every holder, or one? | One per role; every holder is unworkable for large roles. |
| D4 | Should reject and send back need a reason? | Yes, always (closes KG-103). |
| D5 | Should actions with no limit stay open to anyone with transition rights? | Keep for existing workflows; warn on publish for new ones. |

QA should agree D2 to D4, because they change controlled behaviour.

## 6. Risks

- **Validated behaviour changes.** Phase 0 alters approval results. Update the functional specification, OQ scripts and KNOWN-GAPS with each phase.
- **Tickets in progress.** They stay on their workflow version, but engine fixes apply to all versions. Review the 6 pending approvals before release.
- **Shared screens.** The CAPA page reuses the action bar and form section; test both.
- **Shared database.** Development uses a hosted database. Run engine tests on a separate one.

## 7. Measures

| Measure | Now | Target |
|---|---|---|
| Workflows that can be republished | 1 of 18 | 18 of 18 |
| Open tickets without an assignee | 42 of 78 | under 10% |
| Approvals that expire | 3 of 58 | 0 without a prior reminder |
| Time from approval request to decision | not reported | report, then set |
| Engine paths with automated tests | one straight-line path | all listed in Phase 0 |
