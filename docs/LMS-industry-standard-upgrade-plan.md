# Training (LMS) upgrade to pharma industry standard

Built 30 Dec 2026. Builds on `LMS-implementation-plan.md` (phases 1-6) and the on-the-job training module.

## Reference products
What the vendors say their products do (marketing material, not verified by us):

- **AmpleLogic LMS:** GMP and non-GMP training, needs by role and job responsibility, induction, classroom and on-the-job training, question bank with random timed tests, self-registration and a to-do list. [SourceForge](https://www.sourceforge.net/software/product/AmpleLogic-Learning-Management-System), [G2](https://www.g2.com/products/amplelogic-learning-management-system-lms)
- **TrackWise / TrackWise Digital:** training created when an SOP changes, group assignment and curricula, notifications, retraining raised from quality events, dashboards for managers. [Honeywell](https://www.honeywell.com/us/en/process-automation-technology/solutions/trackwise/training-management), [Sparta TMS](https://info.spartasystems.com/rs/093-RAU-212/images/TrackWise_Digital_TMS.pdf)

## Gaps and phases

| Phase | Gap before | What is built |
|---|---|---|
| A. Assignment control | No list of assignments; no waiver, extension or extra attempt; no reminders | Assignment register; signed waiver; extend, extra attempt and retrain with a reason; daily reminders (7 and 1 days), overdue notices, escalation to the manager after 7 days |
| B. Classroom | Tables only, no screens | Trainer register with signed approval, sessions, roster, signed attendance, feedback, external training records |
| C. People | No job descriptions, induction or training file | Versioned job descriptions with signed approval and signed acceptance, induction checklists, one training file per employee (printable), team view |
| D. Question bank | Questions live inside one exam | Bank with second-person approval, copied into any exam |
| E. Needs and plan | None | Training requests (also from a quality record), approval, annual plan with signed approval, retraining when a new SOP version becomes effective |
| F. Effectiveness | None | Checks due N days after completion, signed result, "not effective" sends the person for retraining |
| G. Screens | Scattered | My Training starts with a to-do list; Classroom, People and Planning tabs |

## Faults corrected in the existing module
1. An exam could be started before the lessons were read, or again after passing.
2. The exam time limit was not enforced by the server.
3. A lesson with a minimum viewing time could be marked complete at once.
4. Re-certification erased the earlier completion, and old attempts still counted.
5. A grader could grade their own exam, or finish with answers ungraded.
6. Classroom courses completed without attendance.
7. The author of a course could publish it.

## Rules
- No new permissions: the existing `lms_*` keys are used, so role grants stay as they are.
- The migration only adds tables, and columns on two tables nothing used before. Until it is applied the new pages answer "not set up yet" and the rest of Training keeps working.
- A person may not approve their own job description draft, training request, trainer record, question, plan or effectiveness check.

## Not in this upgrade
SCORM playback, video-conference integration, email delivery of notices, and biometric attendance.
