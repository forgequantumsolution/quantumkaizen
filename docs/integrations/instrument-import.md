# Instrument result import

Load results exported from an instrument (balance, HPLC / CDS summary, KF titrator, pH meter) against sample tests that already exist, instead of typing them.

Screen: **LIMS → Samples & Testing → Import Results** (`/lims/import-results`).

## Permissions

| To | A user needs |
|---|---|
| Open the screen, read a file, see past imports | `instrument_import.read` |
| Check rows against samples (the preview) | `instrument_import.read` and `result.read` |
| Import | `instrument_import.commit` and `result.enter`, plus an e-signature |

The import keys belong to the **Integrations** module. The import never gives a user more than manual result entry would: the method, analyst-authorisation, instrument and calibration checks of result entry apply to every row.

## Steps

1. **File**: upload a file or paste the rows; choose the instrument type.
2. **Columns**: say which column holds what. The mapping last used for the instrument type is offered again when the file has the same columns.
3. **Check**: every row gets a status. Nothing is written.
4. **Sign**: password or signature PIN and a reason of at least 10 characters. Only rows with status *Matched* are written.
5. **Result**: what was imported, skipped and failed, row by row.

## Accepted file layout

A delimited text file with one result per row.

- **Separator**: comma, semicolon, tab or pipe. Detected from the first lines; can be set by hand.
- **Header row**: expected by default. Without one, untick the option and the columns are named *Column 1*, *Column 2*, …
- **Quoting**: fields may be in double quotes; a quote inside a quoted field is doubled (`""`). Quoted fields may contain the separator and line breaks.
- **Encoding**: UTF-8 (with or without a byte-order mark), UTF-16 with a byte-order mark, or Windows-1252.
- **Blank lines** are ignored.
- **Size**: up to 2 MB and 500 rows per import. Split larger exports.

Columns (any order, any names; extra columns are kept with the import but not used):

| Field | Required | Used for |
|---|---|---|
| Sample number | yes | Finds the sample by sample number, AR number or barcode. Case and surrounding spaces do not matter. |
| Test | one of these two | The test name as it appears on the sample. |
| Parameter | one of these two | The analyte / peak name within the test. |
| Result value | yes | A plain number. |
| Unit | no | Compared with the unit of the result. |
| Instrument ID | no | The equipment code. Recorded on the result and in the instrument logbook, and checked (in service, calibration not overdue). |
| Analysed at | no | Kept with the import row. |
| Analyst | no | Kept with the import row. |

Example:

```csv
Sample ID,Test,Parameter,Result,Unit,Instrument,Analysed At,Analyst
S-2026-0001,Assay,Assay,99.6,%,HPLC-01,2026-12-27T09:30:00+05:30,R. Mehta
S-2026-0001,Related Substances,Impurity A,0.08,%,HPLC-01,2026-12-27T09:45:00+05:30,R. Mehta
S-2026-0002,Water (KF),Water,0.42,% w/w,KF-02,2026-12-27T10:05:00+05:30,S. Rao
```

How a row finds its result:

- With both **Test** and **Parameter** mapped, the test name and then the parameter name must match.
- With one of them mapped, the value is read as a test name first and, failing that, as a parameter name on any test of the sample.
- Names are compared without regard to case or repeated spaces. There is no partial matching.
- If more than one result fits (for example a test with several parameters and no parameter column, or the same test assigned twice), the row is reported as *More than one match* and not imported.

Numbers:

- The decimal separator is chosen on the Columns step: point (`99.5`) or comma (`99,5`).
- Thousands separators, units inside the value, and prefixes such as `<` are not accepted. `1,234` with a decimal point selected is reported as not numeric rather than read as 1234.
- Scientific notation (`1.2e-3`) is accepted.
- Text results cannot be imported.

Times: the *Analysed at* text is always kept as written. It is also stored as a point in time only when it states its time zone (ISO 8601 with `Z` or an offset, as in the example). A time without a zone is not converted.

## Row statuses

| Status | Meaning | What to do |
|---|---|---|
| Matched | The row will be imported. | |
| Incomplete row | Sample number, test/parameter or value is empty. | Fix the file or the mapping. |
| Sample not found | No sample with that number, AR number or barcode. | Check the number; register the sample. |
| Test not found | The sample has no such test or parameter, has no tests, or the test was cancelled. | Assign the test; check the name. |
| More than one match | Several results fit. | Map both Test and Parameter, or enter by hand. |
| Test locked | The test is reviewed and approved. | Nothing can be written to it. |
| Already has a result | A value is already recorded. | An import never replaces it. Change it by hand with a reason if it is wrong. |
| Value not numeric | The value is not a plain number in the chosen notation. | Check the decimal separator; fix the value. |
| Unit mismatch | The file's unit is not the unit of the result. | Convert the value, or correct the unit. Not checked when either side has no unit. |
| Instrument not found | No equipment with that code. | Check the code; register the instrument. |
| Duplicate in file | Two or more rows name the same result. | None of them is imported: decide which counts and import that one. |
| Not allowed | Result entry would refuse the test: sample rejected at receipt or already released/rejected, method not approved or its validation lapsed, analyst not authorised, instrument out of service or calibration overdue, or the method has an approved calculation formula (the value must come from the calculation). | The message says which. |

## What the import does

Matched rows are written by `enterResults`, the function behind manual result entry, one test at a time. So for an imported value, exactly as for a typed one:

- it is evaluated against the specification and alert limits bound to the result;
- an out-of-specification or out-of-trend value opens an investigation;
- the test and sample statuses move on, and a test the reviewer sent back returns to review;
- the instrument's logbook gets a use entry;
- the audit trail gets the result entries (marked with source `IMPORT`).

The person who signs the import is recorded as the person who entered the results, and counts as the analyst of those tests for second-person review: they cannot review them. The analyst named in the file is kept with the import row.

A value is never overwritten. A result that has a value is skipped at the check; if someone enters a value between the check and the import, result entry refuses the row and it is reported as failed.

All parameters of one test in one file are written together: if result entry refuses the test, none of its rows is written and they are reported as failed. Other tests are not affected.

## What is recorded

For every import (`InstrumentImport`, numbered `IMP-<year>-<nnnn>`):

- the file exactly as received, its SHA-256, name, size and encoding (pasted text is hashed as UTF-8);
- upload or paste, the instrument type, the column mapping, separator and decimal separator;
- who imported it and when, the signed reason, and the e-signature;
- the counts: rows in the file, matched, imported, skipped, failed.

For every row of the file (`InstrumentImportRow`): the line number, every cell as written, the status from the check, the outcome (imported, skipped, failed) with its message, the value as read, the analysis time and analyst from the file, the sample, test and result it was matched to, and the evaluation of the result right after the import.

A result that came from a file is found through `InstrumentImportRow.resultId`. In the audit trail: an `IMPORT` entry on the import (file name, full SHA-256, counts), an `IMPORT` entry on each sample test naming the import and file, the `SIGN` entry of the signature, and the usual result entries.

Past imports, their rows and the original file are available from the screen (**Past imports**). Downloading the original file is audited.

## Limits and behaviour to know

- The content that is imported must be the content that was checked: the import is refused if its SHA-256 differs from the preview's.
- Importing the same file twice is safe: the second time every row reads *Already has a result*. The screen warns when identical content was imported before.
- An import whose status stays *Interrupted* (`COMMITTING`) was cut off part-way (for example a server restart). Its rows show which results were written.
- An import with many tests takes time, because each test goes through the full result-entry checks. If the browser gives up waiting, the import still finishes on the server; look under **Past imports**.
- Mapping templates are not stored separately: the mapping offered for an instrument type is the one from its most recent import.

## API

Base path `/api/integrations/instrument-import`, bearer token as for the rest of the API.

| Method and path | Purpose |
|---|---|
| `GET /templates` | Instrument types and the mapping last used for each. |
| `POST /inspect` | Read a file: columns, first rows, SHA-256, suggested mapping. |
| `POST /preview` | Dry run: one status per row and the counts. Writes nothing. |
| `POST /commit` | Import the matched rows. Needs `expected_sha256` (from the preview), `credential` and `reason`. |
| `GET /imports`, `GET /imports/:id` | Past imports; one import with its rows. |
| `GET /imports/:id/file` | The original file. |

File fields, common to inspect, preview and commit: `content_base64` (an uploaded file's bytes) **or** `content_text` (pasted text), `file_name`, `delimiter` (`,` `;` tab `|`, optional), `has_header` (default true), `instrument_type`. Preview and commit add `mapping` (field → column name: `sample_number`, `test`, `parameter`, `value`, `unit`, `instrument`, `analysed_at`, `analyst`) and `decimal` (`.` or `,`).

The tables come from migration `20261227150000_instrument_import`. Until it is applied, inspect and preview work and say `set_up: false`, and commit and the history answer `503` with code `INTEGRATION_NOT_SET_UP`.

Code: `backend/src/lib/csv.ts`, `backend/src/modules/integration/instrument-import.logic.ts` (mapping, number and unit rules, row matching), `instrument-import.service.ts`.
