# Connecting every module: analysis, plan and status

Goal: from any record, see and open everything it is connected to (sample, OOS, CAPA, change control, documents, risk…), raise the next record from it, and find every file and report in DMS.

## 1. What was missing

| Area | Before |
|---|---|
| Links | Only the Risk module could link to other modules, and only from the risk. Complaints and recalls linked to tickets only. A sample did not show its OOS, a CAPA did not show the OOS behind it, a document did not show who uses it. |
| Raising work | Only OOS → CAPA. No way to raise a change control or deviation from a lab record, document, complaint or calibration. |
| Files | Kept in two stores (`LimsFile`, `TicketDoc`), each visible only on its own record. DMS showed controlled documents only. |
| Reports | Built in the browser, downloaded or printed, and not kept anywhere. |

## 2. Design

1. **One registry of record types** (`backend/src/lib/record-registry.ts`): how each type is found, named, opened, and which permission and site rule applies. Adding a type is one entry.
2. **Links the data already holds are read, not copied** (`record-link.edges.ts`): sample → OOS → CAPA → ticket and so on, readable from both ends.
3. **Links people make** go in one new table, `RecordLink`. Linking and unlinking are written to the audit trail of both records; unlinking needs a reason.
4. **One panel, "Connected records"**, on every record page, with **Link** and **Raise**.
5. **DMS → Records** reads both file stores in place. Nothing is moved or duplicated, so each file keeps one original and one checksum.
6. **Reports are kept when produced**, on the record they are about.

Access: a person sees a connected record or file only if they could open it in its own module (permission, workflow type and site). Linking needs edit rights on the record you link from and read rights on the other.

## 3. Status

| Step | State |
|---|---|
| Registry, derived links, linking, raising | Built |
| Panel on: sample, batch, OOS, CoA, stability, equipment, ticket (CAPA, change control, deviation, any workflow), audit CAPA, audit, document, risk, risk assessment, supplier, supplier corrective action, complaint, recall, inspection, calibration, instrument | Built |
| DMS records library: search, filter by kind and module, view, download | Built |
| Reports kept in DMS: ticket, risk, risk assessment, risk register, CoA, stability, analytical record, product quality review, equipment logbook, audit, recall, inspection | Built |
| Migration `20261229180000_record_links` (one new table, nothing changed) | Applied to the shared hosted database on 2026-12-30. **Any other database** needs `npm run db:deploy`. Until then derived links and the DMS library work; Link and Raise stay hidden. |

## 4. Known limits and open items

- **Printed reports are kept as a web page file (HTML), not PDF.** A browser does not hand the printed PDF back to the application. The copy opens and prints the same. Making these PDFs needs a PDF renderer on the server.
- A saved report is a copy of what the person's browser produced, stamped with their name, time and checksum. It is not signed.
- Only reports produced from now on are kept. Dashboards, list exports (CSV), labels and training certificates are not.
- Saved reports have no retention period or automatic deletion. They add to database size (files are stored in the database).
- Raising from an OOS leaves CAPA to the page's own **Raise CAPA** button, which also fills the CAPA form.
- Global search (`/api/search`) still does not check module permission on its results. This was so before this work and should be fixed.
- QA: the functional specification, risk assessment and test scripts need these functions added before release.
