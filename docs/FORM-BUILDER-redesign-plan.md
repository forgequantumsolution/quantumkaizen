# Form builder: analysis and drag-and-drop redesign plan

**Date:** 2026-12-29
**Status:** Phases 0 and 1 built on 29 December 2026 (uncommitted). Decisions D1 to D6 agreed as recommended. Two pharma blocks from phase 3 (line clearance, done by / checked by) built on 30 December 2026. Phase 2, the rest of phase 3, and phase 4 not started.
**Scope:** creating a form or checklist → editing → previewing → publishing → what the person filling it sees.
**Method:** code review of the client and backend, plus read-only counts on the shared database. No screen was tested with users.

## 1. Summary

The field engine is good: 22 field types, sections, conditional rules, tables and preview all work. Three things hold it back:

1. **There is no drag and drop.** Fields move one step at a time with arrows, and cannot move to another section at all. Most checklists have 46 to 61 fields in 6 to 9 sections.
2. **Saving and publishing have faults that drag and drop would expose.** A new field order can be lost on publish, and a saved draft is shown to people filling the live form.
3. **There are two builders.** Creating uses one page and editing another, with separate copies of the same logic.

**Recommendation:** fix saving and publishing first (phase 0), then replace both pages with one three-panel, drag-and-drop editor (phases 1 and 2).

### Current data

| Measure | Value |
|---|---|
| Forms and checklists (all versions) | 33 |
| Fields, including table columns | 890 (514 are table columns) |
| Most used types | text 314, dropdown 155, table 128, file 112 |
| Fields with a visibility rule | 72 (1 points to a field that no longer exists) |
| Fields with a validation rule | 0 |
| Forms with an unpublished draft | 0 |

Nobody has a draft open today, so fault A2 affects no one yet. Adding autosave without fixing it would affect everyone.

## 2. Findings

Severity: **A** = wrong behaviour or lost work · **B** = blocks or misleads · **C** = friction.

### 2.1 Saving and publishing

| # | Sev | Finding | Where |
|---|---|---|---|
| A1 | A | **Reordering is lost on publish.** The arrows change the order on screen, but each field and section keeps its old `position`, and the server prefers that number. Affects forms loaded from the server. Drag and drop would fail the same way. | `saveFormFields`: `field.position ?? position`; both builder pages |
| A2 | A | **A saved draft goes live at once.** The endpoint used for filling returns the draft if there is one, so users see unpublished changes while the server checks answers against the published form. The ticket page, form history and ticket report use the same endpoint. | `getFormFields`, `FormFillEmbed.tsx` |
| A3 | A | **Publishing can change a form that already has answers.** A new version is made only when the form is on a workflow that has tickets. Audit checklists are not attached that way, so they are overwritten in place. Two checklists in use by 8 audits have submissions (7 and 1). Renaming a field or section would detach those answers. | `shouldBumpVersion` |
| A4 | A | **Section descriptions are lost on publish.** The builder shows a box for them, but the server drops the value. Help text and placeholder are displayed by the fill screen, but have no input in use and no storage. | `dynamic-form.schema.ts`, `FormSection`, `FormField` |
| A5 | A | **Work can be lost.** No autosave, undo or leave warning. Deleting a field asks for no confirmation. | both pages |
| A6 | A | **Two fields can share one key.** Duplicating the same field twice gives both copies the same key, so one answer overwrites the other. Two sections with the same name do the same. Nothing checks this. | `duplicateField` |
| A7 | B | **Publish checks nothing.** Blank labels, a dropdown with no options, a table with no columns and rules on deleted fields are all accepted. A rule on a deleted field can hide its field for good. | `onPublish`, `saveFormFields` |
| A8 | B | **The server checks less than the screen.** File type and size are checked only in the browser. Required table columns cannot be set. Rules on numeric or yes/no values can also be judged differently in the two places. | `submission.validate.ts` |
| A9 | B | **Publishing removes risk scoring from fields.** The database stores it, but the builder neither loads nor sends it. No field uses it today. | `FormField.riskFactorKey` |
| A10 | B | **Password fields store the value as plain text** with the other answers. One form uses this type. | `FieldRenderer.tsx` |

### 2.2 Using the builder

| # | Sev | Finding |
|---|---|---|
| B1 | B | No drag and drop for fields, sections, options or table columns. |
| B2 | B | A field cannot move to another section. It has to be deleted and rebuilt. |
| B3 | B | The editor is a table of rows, so nobody sees the layout until they switch to Preview. Width is a percentage picked from a list. |
| B4 | B | "Add field" always adds the first field type, and the type is changed afterwards. The grouped type picker already exists but is not used. |
| B5 | B | Creating and editing are two pages with different layouts and copied logic (751 and 449 lines). A table added on the create page has no starting column; on the edit page it has one. |
| B6 | B | After creation, the form type cannot be changed, and an empty description cannot be filled in. |
| B7 | C | "Bulk Export" and "Bulk Upload" only say "Coming soon", and the search box on the create page does nothing. **Remove these before the demo.** |
| B8 | C | Only one section is visible at a time, and there is no outline of the whole form. |
| B9 | C | Technical wording: "Logic", "Regex pattern", "Key". |
| B10 | C | No templates, copy form, reusable sections or version comparison. |
| B11 | C | After a new version is published, a message tells the user to re-attach the form to workflows by hand. It does not say which ones. |
| B12 | C | Five builder components are unused, and `client/DynamicFormApp` is an older builder that the application does not load. |

## 3. The new design

One page for creating and editing, for both forms and checklists.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ ← Forms   Line Clearance Checklist  [Draft · v3]     Saved 10:42              │
│                      ↶ ↷   Build | Preview    2 issues    [Publish]           │
├───────────────┬───────────────────────────────────────────┬───────────────────┤
│ Fields|Outline│  1  Area and equipment             ⠿ ⋯   │ Dropdown          │
│ 🔍 Search     │ ┌───────────────────┬───────────────────┐ │ General|Rules|    │
│ BASIC         │ │⠿ Batch number *   │⠿ Product name *   │ │ Visibility        │
│ ⠿ Text        │ └───────────────────┴───────────────────┘ │                   │
│ ⠿ Number      │ ━━━━━━━━━━ drop here ━━━━━━━━━━━━━━━━━━━ │ Label  [Status  ] │
│ ⠿ Date        │ ┌───────────────────────────────────────┐ │ Help   [        ] │
│ CHOICE        │ │⠿ Status  ▾                 ← selected │ │ Required   ( ●)   │
│ ⠿ Dropdown    │ └───────────────────────────────────────┘ │ Width ¼ ⅓ ½ ⅔ ¾ 1 │
│ ⠿ Compliance  │              + Add field                  │ Options           │
│ PHARMA BLOCKS │  2  Documents removed              ⠿ ⋯   │ ⠿ Clean           │
│ ⠿ Batch info  │  ...                                      │ ⠿ Not clean       │
│ ⠿ Done/Checked│              + Add section                │ + Add option      │
└───────────────┴───────────────────────────────────────────┴───────────────────┘
```

- **Left:** field types to drag in, with search. A second tab shows the outline of all sections and fields.
- **Centre:** the form as the user will see it, using the same renderer as the fill screen. All sections scroll on one page and can be collapsed.
- **Right:** settings for whatever is selected: General, Rules, Visibility. With nothing selected, the form's own name, type and description.
- **Small screens:** the side panels become drawers. Below tablet width, the page is preview only.

### 3.1 What can be dragged

| Drag | Drop on | Result |
|---|---|---|
| Field type from the left | Between fields, or into an empty section | New field there, selected, with the cursor in its label |
| Field on the canvas | Another place in its section | Reordered |
| Field on the canvas | Another section, or a section in the outline | Moved. Visibility rules that mention it are updated |
| Field | Left or right edge of a full-width field | Both become half width, side by side |
| Right edge of a field | Sideways | Width snaps to ¼, ⅓, ½, ⅔, ¾ or full |
| Section (by its handle, or in the outline) | Between sections | Reordered with its fields |
| Dropdown option, table column | Within its list | Reordered |

Drag behaviour:

- Dragging starts only from the ⠿ handle or a palette item, so clicking and typing keep working.
- A blue line shows where the item will land, and the page scrolls when the pointer nears an edge. Esc cancels.
- **If a move puts a field above the one its visibility rule depends on,** the move is allowed and shown as an issue, with "Move back" and "Remove rule".
- **Dragging is never the only way.** Click a field type to add it below the selected field. Each field menu has Move up, Move down and Move to section. The keyboard works too: Space to pick up, arrows to move, Space to drop.

### 3.2 Saving and publishing

- **Autosave** to the draft, with undo and redo, as in the workflow builder.
- **People filling a form always get the published version.** The draft is only for the builder.
- **An issues list** updates while editing, and each issue opens the field concerned. Errors block Publish; warnings do not.

| Error (blocks publishing) | Warning |
|---|---|
| Blank label or section name | Section with no fields |
| Two fields with the same key in a section, or two sections with the same name | Two fields with the same label in a section |
| Choice field with no options, or table with no columns | Password field in use |
| Visibility rule on a missing or later field | More than 40 fields in one section |
| Minimum greater than maximum | |

- **The Publish window** shows what changed since the last version, asks for the reason, and lists the workflows and audit masters that use the form.
- **A form that has been used is never changed.** Publishing creates the next version, and records already started stay on the old one.

## 4. Technical approach

| Topic | Choice |
|---|---|
| Drag library | `@dnd-kit/core` and `@dnd-kit/sortable` (MIT, works with our React 18). Supports mouse, touch and keyboard. The browser's own drag support has no keyboard option and poor touch support. jsPlumb, already installed, is for diagrams. |
| State | One reducer holding the form, with undo history. All changes go through plain functions in `lib/formOps.ts` (insert, move, duplicate, remove, resize), so they can be tested without a browser. |
| Order | Array order is the only truth. The client sends `position` from the array index, and the server ignores any other value. |
| Reuse | `useAutosave` as it is. `useBuilderHistory` made generic. `FieldRenderer`, `ValidationEditor`, `DependencyEditor`, `OptionsEditor` and `TableColumnsEditor` are kept and restyled. |
| Large forms | Only the dragged and selected fields re-render. Target: smooth dragging on the 61-field checklists. |

**Backend**

- `GET /forms/form/fields/get/:id/` returns the published form only. The builder reads the draft from its own endpoint.
- The new-version rule becomes: any submission, any workflow with tickets, or any audit using the form.
- The server runs the same publish checks as the screen, and checks file rules and required table columns on submission.
- One additive migration: `helpText`, `placeholder` and `settings` on `FormField`; `description` on `FormSection`; `publishedAt`, `publishedById` and `changeReason` on `Form`.
- Draft saving gets a revision check, so two people editing do not overwrite each other.

**Client files** (`client/src/features/forms/builder/`)

```
FormEditorPage.tsx      page, toolbar, publish window
FieldPalette.tsx        left panel, field types and blocks
FormOutline.tsx         left panel, outline
Canvas.tsx              sections and fields, drop zones
CanvasField.tsx         one field: handle, menu, width handle
PropertiesPanel.tsx     right panel
IssuesPanel.tsx         issues list
dnd.ts                  sensors, drop rules, screen-reader messages
lib/formOps.ts          changes to the form (tested)
lib/formChecks.ts       publish checks (tested)
lib/formDiff.ts         what changed since the last version (tested)
```

`FormCreatePage.tsx`, `FormBuilderPage.tsx`, `FieldTable.tsx` and `FieldTableRow.tsx` are removed once the new page covers them.

## 5. Phases

| Phase | Content | Done when |
|---|---|---|
| **0. Make saving safe** | A1 to A4, A6 to A9. Remove the "Coming soon" buttons and the dead search box (B7). | Tests show that order survives publishing, a draft is never shown to users, and a form with answers gets a new version |
| **1. New editor with drag and drop** | Three-panel page; palette, field and section dragging; move between sections; properties panel; autosave, undo, redo; issues list. Creating a form uses the same page. | A new user can build a 10-field form by dragging, without help. A 61-field checklist drags smoothly. Everything also works by keyboard |
| **2. Layout and publishing** | Side-by-side drop, width by dragging, option and column dragging, Publish window with changes, reason and where the form is used | Publishing a used form shows every affected workflow and audit master, and moves the ones chosen to the new version |
| **3. Pharma blocks and templates** | Ready-made blocks: batch and product, equipment and calibration status, done by / checked by, yes / no / NA with remarks, line clearance. Copy a form, start from a template. Pick batch, product or equipment from LIMS | A line clearance checklist can be built from blocks alone |
| **4. Clean-up** | Remove the unused components and old builder (if D5 is agreed), update the validation documents and user guide | No unused builder code remains |

Phases 0 and 1 go together: drag and drop must not ship before A1 and A2 are fixed.

**For the client demo:** phases 0 and 1 are the minimum. Add the line clearance and done by / checked by blocks from phase 3 if there is time.

### Built so far (phases 0 and 1)

- Editor: `client/src/features/forms/builder/`; form changes and checks: `client/src/features/forms/lib/formOps.ts` and `formChecks.ts`.
- Server: `form.checks.ts` (publish checks) and `form.usage.ts` (when a form counts as used). Migration `20261229120000_form_builder_fields` is applied to the shared database.
- Final answers are now checked by the server on ticket stages and in audits too. Before, only forms filled on their own were checked.
- After a new version is published, the page names the workflows and audit masters still on the old one. Moving them is phase 2, so until then it is done by hand.
- Only `@dnd-kit/core` is installed; `@dnd-kit/sortable` was not needed.
- Checked: all 33 current forms republished in a test copy. 32 came back identical. "testing forms" is refused because one of its fields has no options.
- Not built from section 3: side-by-side drop as one step, and dragging a field's edge to change width (both phase 2). Width is set in the settings panel.
- The reason for a change is asked from the second publish on, not for the first.

- Pharma blocks (`lib/blocks.ts`): line clearance is a section with batch details, seven checks, an explanation asked for when any answer is "No", and sign-off. Done by / checked by is six fields.
- These record typed names, dates and times. They are not electronic signatures, and nothing stops one person from filling in both names. Signed approval stays on the workflow stage.
- The Signature field type only shows a placeholder when a form is filled. It is no longer offered, and publishing refuses a required one. Two forms have an optional one: "CAPA Closure" and "All Field Form".

## 6. Decisions (agreed as recommended)

| # | Question | Recommendation |
|---|---|---|
| D1 | Should publishing always make a new version once a form has been used? | **Yes.** Otherwise past records can change meaning |
| D2 | Replace both current pages with one editor? | **Yes** |
| D3 | Ask for a reason, or also a second person's approval, when publishing? | **Reason always.** Second-person approval as a setting, off by default, as for workflows |
| D4 | Stop offering the Password field type? | **Yes.** Forms that already use it keep working |
| D5 | Delete the old builder in `client/DynamicFormApp`? | **Yes, in phase 4,** once you confirm nobody needs it |
| D6 | On publishing, move workflows and audit masters to the new version automatically? | **Let the publisher choose,** with all of them selected. Open tickets stay on the old version |

## 7. Risks

| Risk | How it is handled |
|---|---|
| Existing forms look or behave differently | Open and republish every current form in a test copy and compare the result before release |
| Moving a field to another section changes where its answer is stored | Only happens in a new version once the form has been used (D1) |
| Changes to controlled forms need validation evidence | Update the specification, risk assessment and test scripts in phase 4 |
| The database is shared | Additive migration only, reviewed before it is applied |
