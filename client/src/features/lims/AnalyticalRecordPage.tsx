// Analytical work record of one sample: receipt, tests, raw data, calculations,
// changes, reviews, investigations and signatures, as a printable A4 document.
import type { CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Spin } from 'antd';
import { ArrowLeft, Printer } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { A4Preview } from './CoaDocument';
import { Code128Svg, DOC_MONO, DOC_RED, DocGrid, DocSection, DocShell, dDate, dTime, docBox, docCell, docNote, docTable, docTh, usePrintDoc } from './PrintDoc';
import { extractErr } from './resources/shared';
import { useAuthStore } from '@/stores/authStore';
import { useAnalyticalRecord, type AnalyticalRecord, type RecordResult, type RecordSignature, type RecordTest } from '@/lib/api/limsReports';

const words = (v?: string | null) => (v ? v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '—');
const sub: CSSProperties = { fontSize: '2.4mm', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', margin: '1.6mm 0 0.6mm' };

const valueText = (numeric: number | null, text: string | null, decimals: number | null, unit?: string | null): string => {
  if (numeric != null) return `${decimals != null ? numeric.toFixed(decimals) : numeric}${unit ? ` ${unit}` : ''}`;
  return text ?? '—';
};
const limitText = (r: RecordResult): string => {
  const u = r.unit ? ` ${r.unit}` : '';
  if (r.min_value != null && r.max_value != null) return `${r.min_value} to ${r.max_value}${u}`;
  if (r.min_value != null) return `NLT ${r.min_value}${u}`;
  if (r.max_value != null) return `NMT ${r.max_value}${u}`;
  return '—';
};
const EVALUATION: Record<string, string> = { PASS: 'Complies', OOS: 'Out of specification', OOT: 'Out of trend', PENDING: 'Pending', NA: 'Not applicable' };

/** The receipt checklist is stored as JSON: print only entries shaped { label, ok }. */
function checklistRows(raw: unknown): { label: string; ok: boolean }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c) => {
    const x = c as { key?: unknown; label?: unknown; ok?: unknown };
    const label = typeof x?.label === 'string' ? x.label : typeof x?.key === 'string' ? x.key.replace(/_/g, ' ') : null;
    return label && typeof x.ok === 'boolean' ? [{ label, ok: x.ok }] : [];
  });
}

/** Signature rows only. "Electronically signed" is printed for these and for nothing else. */
function Signatures({ rows, none }: { rows: RecordSignature[]; none: string }) {
  if (!rows.length) return <div style={{ ...docNote, fontStyle: 'italic', color: '#555' }}>{none}</div>;
  return (
    <table style={docTable}>
      <thead><tr><th style={docTh}>Signature</th><th style={docTh}>Meaning</th><th style={docTh}>Signed by</th><th style={docTh}>Date / time</th><th style={docTh}>e-Sig ID</th></tr></thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td style={docCell}><span style={{ display: 'inline-block', fontSize: '1.9mm', fontWeight: 800, letterSpacing: '0.06em', border: '0.2mm solid #333', padding: '0 1mm' }}>ELECTRONICALLY SIGNED</span></td>
            <td style={{ ...docCell, fontWeight: 700 }}>{s.meaning}</td>
            <td style={docCell}>{s.by ?? '—'}</td>
            <td style={docCell}>{dTime(s.at)}</td>
            <td style={{ ...docCell, fontFamily: DOC_MONO, fontSize: '2.1mm' }}>{s.id}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Calculation({ r }: { r: RecordResult }) {
  const c = r.calc_record;
  if (!c) return null;
  const inputs = Object.entries(c.inputs ?? {});
  const constants = Object.entries(c.constants ?? {});
  const show = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
  return (
    <div className="qk-avoid" style={{ ...docBox, borderTop: 'none', fontSize: '2.4mm' }}>
      <div><b>Calculation of {r.analyte_name}:</b> {c.code} {c.name} (version {c.version})</div>
      {inputs.length > 0 && <div>Inputs: {inputs.map(([k, v]) => `${k} = ${show(v)}`).join('; ')}</div>}
      {constants.length > 0 && <div>Constants: {constants.map(([k, v]) => `${k} = ${v}`).join('; ')}</div>}
      {c.steps?.length > 0 && (
        <ol style={{ margin: '0.6mm 0 0', paddingLeft: '4mm', listStyle: 'decimal', fontFamily: DOC_MONO, fontSize: '2.2mm' }}>
          {c.steps.map((s, i) => <li key={i}>{s.label}: {s.value}</li>)}
        </ol>
      )}
      <div>Unrounded {c.unrounded}; reported <b>{c.rounded}</b> ({c.decimals} decimal{c.decimals === 1 ? '' : 's'}){c.stage ? `; stage ${c.stage}` : ''}{c.complies != null ? `; ${c.complies ? 'complies' : 'does not comply'}` : ''}</div>
    </div>
  );
}

function TestBlock({ t, n }: { t: RecordTest; n: string }) {
  const changes = t.results.flatMap((r) => r.changes.map((c) => ({ ...c, analyte: r.analyte_name, unit: r.unit, decimals: r.decimals })));
  const m = t.method;
  return (
    <>
      <DocSection n={n}>{t.test_name}</DocSection>
      <DocGrid rows={[
        ['Method', m ? `${m.code} ${m.name}${m.version != null ? ` (version ${m.version})` : ''}` : null, true],
        ['SOP reference', m?.sop_ref], ['Pharmacopoeia', m?.pharmacopoeia_ref],
        ['Technique', t.technique], ['Instrument', t.instrument ? `${t.instrument.code} ${t.instrument.name}` : null],
        ['Calibration due', t.instrument ? dDate(t.instrument.calibration_due_at) : null], ['Analyst', t.analyst],
        ['Started', dTime(t.started_at)], ['Completed', dTime(t.completed_at)],
        ['Test status', words(t.status)], ['Overall result', words(t.overall_result)],
      ]} />

      <table style={{ ...docTable, borderTop: 'none', tableLayout: 'fixed' }}>
        <colgroup><col style={{ width: '24%' }} /><col style={{ width: '16%' }} /><col style={{ width: '16%' }} /><col style={{ width: '13%' }} /><col style={{ width: '13%' }} /><col style={{ width: '18%' }} /></colgroup>
        <thead><tr><th style={docTh}>Parameter</th><th style={docTh}>Limit</th><th style={docTh}>Result</th><th style={docTh}>Evaluation</th><th style={docTh}>Calculated with</th><th style={docTh}>Entered</th></tr></thead>
        <tbody>
          {t.results.map((r) => {
            const bad = r.evaluation === 'OOS';
            return (
              <tr key={r.id}>
                <td style={{ ...docCell, fontWeight: 600 }}>{r.analyte_name}</td>
                <td style={docCell}>{limitText(r)}{(r.alert_min != null || r.alert_max != null) && <div style={{ fontSize: '2.1mm', color: '#444' }}>Alert {r.alert_min ?? '—'} to {r.alert_max ?? '—'}</div>}</td>
                <td style={{ ...docCell, fontWeight: 700 }}>{valueText(r.numeric_value, r.text_value, r.decimals, r.unit)}</td>
                <td style={{ ...docCell, fontWeight: 700, color: bad ? DOC_RED : undefined }}>{EVALUATION[r.evaluation] ?? words(r.evaluation)}</td>
                <td style={docCell}>{r.calculation ?? '—'}</td>
                <td style={docCell}>{dTime(r.entered_at)}</td>
              </tr>
            );
          })}
          {t.results.length === 0 && <tr><td colSpan={6} style={{ ...docCell, textAlign: 'center', color: '#666' }}>No result entered.</td></tr>}
        </tbody>
      </table>
      {t.results.map((r) => <Calculation key={r.id} r={r} />)}

      <div style={sub}>Changes to results</div>
      {changes.length === 0 ? <div style={{ ...docNote, marginTop: 0 }}>No result was changed after entry.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>Parameter</th><th style={docTh}>Previous value</th><th style={docTh}>Reason for change</th><th style={docTh}>Changed by</th><th style={docTh}>Date / time</th></tr></thead>
          <tbody>
            {changes.map((c, i) => (
              <tr key={i}>
                <td style={docCell}>{c.analyte}</td>
                <td style={docCell}>{valueText(c.numeric_value, c.text_value, c.decimals, c.unit)}{c.evaluation && ` (${EVALUATION[c.evaluation] ?? words(c.evaluation)})`}</td>
                <td style={docCell}>{c.reason ?? '—'}</td><td style={docCell}>{c.changed_by ?? '—'}</td><td style={docCell}>{dTime(c.changed_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div style={sub}>Raw data</div>
      {t.raw_data.length === 0 ? <div style={{ ...docNote, marginTop: 0 }}>No raw-data file is attached.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>File</th><th style={docTh}>SHA-256</th><th style={docTh}>Uploaded by</th><th style={docTh}>Date / time</th><th style={docTh}>Status</th></tr></thead>
          <tbody>
            {t.raw_data.map((f) => (
              <tr key={f.id}>
                <td style={{ ...docCell, wordBreak: 'break-all' }}>{f.file_name}{f.size != null && <div style={{ fontSize: '2.1mm', color: '#444' }}>{f.size} bytes</div>}</td>
                <td style={{ ...docCell, fontFamily: DOC_MONO, fontSize: '1.9mm', wordBreak: 'break-all' }}>{f.sha256 ?? '—'}</td>
                <td style={docCell}>{f.uploaded_by ?? '—'}</td><td style={docCell}>{dTime(f.uploaded_at)}</td>
                <td style={{ ...docCell, fontWeight: 700 }}>{words(f.status)}{f.withdrawn_reason && <div style={{ fontWeight: 400 }}>{f.withdrawn_reason}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div style={sub}>Review and signatures</div>
      <div style={{ ...docBox, borderBottom: 'none' }}>
        Review: <b>{words(t.review_status)}</b>{t.reviewed_by || t.reviewed_at ? <> · recorded for {t.reviewed_by ?? '—'} on {dTime(t.reviewed_at)}</> : ' · not reviewed yet'}
      </div>
      <Signatures rows={t.signatures} none="No electronic signature is recorded for this test." />
    </>
  );
}

export function AnalyticalRecordDocument({ rec, printedBy }: { rec: AnalyticalRecord; printedBy?: string }) {
  const s = rec.sample;
  const checklist = checklistRows(s.receipt.checklist);
  const containers = s.containers_total == null && s.containers_sampled == null ? null
    : `${s.containers_sampled ?? '—'} sampled of ${s.containers_total ?? '—'} received`;
  // Sections 1 and 2 are fixed; each test takes one number; investigations and certificates follow.
  const afterTests = 3 + Math.max(rec.tests.length, 1);
  return (
    <DocShell
      org={rec.organisation} title="ANALYTICAL WORK RECORD"
      control={[['A.R. no.', s.ar_number ?? '—'], ['Sample no.', s.sample_number], ['Batch', s.batch_no ?? '—'], ['Status', words(s.status)], ['Generated', dDate(rec.generated_at)]]}
    >
      <DocSection n="1.">Sample</DocSection>
      <DocGrid rows={[
        ['Product / material', s.product_name, true],
        ['A.R. number', s.ar_number], ['Sample number', s.sample_number],
        ['Batch', s.batch_no], ['Sample type', s.sample_type],
        ['Quantity', s.quantity != null ? `${s.quantity} ${s.unit ?? ''}` : null], ['Sampling plan', s.sampling_plan ? words(s.sampling_plan) : null],
        ['Containers', containers], ['Collected', dTime(s.collected_at)],
        ['Received', dTime(s.received_at)], ['Due', dDate(s.due_at)],
        ['Status', words(s.status)], ['Disposition', s.disposition ? words(s.disposition) : null],
      ]} />

      <DocSection n="2.">Receipt in QC</DocSection>
      {!s.receipt.status ? <div style={docBox}>The receipt of this sample was not recorded.</div> : (
        <>
          <DocGrid rows={[
            ['Decision', words(s.receipt.status)], ['Recorded', dTime(s.receipt.at)],
            ['Temperature', s.receipt.temperature_c != null ? `${s.receipt.temperature_c} °C` : null], ['Remarks', s.receipt.remarks],
          ]} />
          {checklist.length > 0 && (
            <table style={{ ...docTable, borderTop: 'none' }}>
              <thead><tr><th style={docTh}>Check on receipt</th><th style={{ ...docTh, width: '20mm', textAlign: 'center' }}>Answer</th></tr></thead>
              <tbody>{checklist.map((c, i) => <tr key={i}><td style={docCell}>{c.label}</td><td style={{ ...docCell, textAlign: 'center', fontWeight: 700, color: c.ok ? undefined : DOC_RED }}>{c.ok ? 'Yes' : 'No'}</td></tr>)}</tbody>
            </table>
          )}
        </>
      )}
      {s.signatures.length > 0 && <><div style={sub}>Signatures on the sample</div><Signatures rows={s.signatures} none="" /></>}

      {rec.tests.length === 0 && <><DocSection n="3.">Tests</DocSection><div style={docBox}>No test is assigned to this sample.</div></>}
      {rec.tests.map((t, i) => <TestBlock key={t.id} t={t} n={`${i + 3}.`} />)}

      <DocSection n={`${afterTests}.`}>Investigations</DocSection>
      {rec.investigations.length === 0 ? <div style={docBox}>No OOS or OOT investigation was opened for this sample.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>No.</th><th style={docTh}>Kind</th><th style={docTh}>Title</th><th style={docTh}>Phase / status</th><th style={docTh}>Classification and conclusion</th><th style={docTh}>Opened / closed</th></tr></thead>
          <tbody>
            {rec.investigations.map((i) => (
              <tr key={i.id}>
                <td style={{ ...docCell, fontWeight: 700 }}>{i.code}</td><td style={docCell}>{i.kind}</td><td style={docCell}>{i.title}</td>
                <td style={{ ...docCell, color: i.status !== 'CLOSED' ? DOC_RED : undefined, fontWeight: 700 }}>{[i.phase && words(i.phase), words(i.status)].filter(Boolean).join(' · ')}</td>
                <td style={docCell}>{i.classification ? words(i.classification) : '—'}{i.conclusion && <div>{i.conclusion}</div>}</td>
                <td style={docCell}>{dDate(i.opened_at)}<br />{i.closed_at ? dDate(i.closed_at) : 'Open'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <DocSection n={`${afterTests + 1}.`}>Certificates of analysis</DocSection>
      {rec.certificates.length === 0 ? <div style={docBox}>No certificate was generated from this sample.</div> : rec.certificates.map((c) => (
        <div key={c.id} className="qk-avoid">
          <div style={{ ...docBox, borderBottom: 'none' }}><b>{c.coa_number}</b> · {words(c.status)}</div>
          <Signatures rows={c.signatures} none="No electronic signature is recorded for this certificate." />
        </div>
      ))}

      <div className="qk-avoid" style={{ display: 'flex', alignItems: 'center', gap: '3mm', borderTop: '0.25mm solid #222', marginTop: '3mm', paddingTop: '2mm' }}>
        <div style={{ flex: 1, fontSize: '2.3mm', lineHeight: 1.45 }}>
          <div style={{ fontWeight: 700 }}>Generated from the electronic record on {dTime(rec.generated_at)}{printedBy ? `, printed by ${printedBy}` : ''}.</div>
          <div>This record is a view of the data at that time. A signature is shown as electronically signed only where a signature record exists; every other name is as recorded by the system.</div>
        </div>
        <Code128Svg value={s.sample_number} height={9} fontMm={2.2} maxWidthMm={52} />
      </div>
    </DocShell>
  );
}

export default function AnalyticalRecordPage() {
  const { id } = useParams<{ id: string }>();
  const userName = useAuthStore((s) => s.user?.name);
  const { data: rec, isLoading, error } = useAnalyticalRecord(id);
  const { print, portal, printing } = usePrintDoc();
  const ref = rec ? `${rec.sample.ar_number ?? rec.sample.sample_number} · Analytical work record` : '';

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Link to={`/lims/samples/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft size={14} /> Back to sample</Link>
          {rec && <><span className="text-gray-300">·</span><span className="font-mono text-sm text-gray-700">{rec.sample.sample_number}</span><span className="text-sm text-gray-500">Analytical record</span></>}
        </div>
        {rec && (
          <Button type="primary" icon={<Printer size={14} />} loading={printing} onClick={() => print(<AnalyticalRecordDocument rec={rec} printedBy={userName} />, { docNo: `${rec.sample.ar_number ?? rec.sample.sample_number} analytical record`, footerRef: ref, record: { type: 'Sample', id: id! } })}>
            Print / Save as PDF
          </Button>
        )}
      </div>
      {isLoading && <div className="flex items-center justify-center py-32"><Spin /></div>}
      {!isLoading && !rec && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The analytical record could not be loaded.')}</div>}
      {rec && <A4Preview footerRef={ref}><AnalyticalRecordDocument rec={rec} printedBy={userName} /></A4Preview>}
      {portal}
    </PageContainer>
  );
}
