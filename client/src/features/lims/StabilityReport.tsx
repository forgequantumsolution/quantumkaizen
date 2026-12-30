// Stability report (ICH Q1E): results at every time point, the fitted line with
// its 95 % confidence limits and the shelf life the data supports. One body is
// rendered on screen and inside the A4 print document.
import type { CSSProperties, ReactNode } from 'react';
import { Button, Spin } from 'antd';
import { Printer } from 'lucide-react';
import { A4Preview } from './CoaDocument';
import MiniChart, { type ChartLimit, type ChartLine } from './MiniChart';
import { DOC_RED, DocGrid, DocSection, DocShell, dDate, dTime, docBox, docCell, docNote, docTable, docTh, useLetterhead, usePrintDoc, type Letterhead } from './PrintDoc';
import { extractErr } from './resources/shared';
import {
  CONDITION_KIND_LABELS, STUDY_TYPE_LABELS, conditionSetPoint, useStabilityReport,
  type ReportAttribute, type ReportCondition, type ReportPoint, type StabilityReport,
} from '@/lib/api/stability';

const limitsText = (a: ReportAttribute): string => {
  const u = a.unit ? ` ${a.unit}` : '';
  if (a.lower != null && a.upper != null) return `${a.lower} to ${a.upper}${u}`;
  if (a.lower != null) return `NLT ${a.lower}${u}`;
  if (a.upper != null) return `NMT ${a.upper}${u}`;
  return '—';
};
const pointText = (p: ReportPoint, a: ReportAttribute): string =>
  p.value != null ? (a.decimals != null ? p.value.toFixed(a.decimals) : String(p.value)) : p.text ?? '—';
const months = (n: number | null | undefined) => (n == null ? 'Not established' : `${n} month${n === 1 ? '' : 's'}`);

function ResultCell({ points, a }: { points: ReportPoint[]; a: ReportAttribute }) {
  if (!points.length) return <span style={{ color: '#888' }}>—</span>;
  return (
    <>
      {points.map((p, i) => {
        const oos = p.evaluation === 'OOS';
        return (
          <div key={i} style={{ color: oos ? DOC_RED : undefined, fontWeight: oos ? 800 : 600, fontStyle: p.reviewed ? undefined : 'italic' }}>
            {pointText(p, a)}{oos && ' (OOS)'}{p.evaluation === 'OOT' && ' (OOT)'}{!p.reviewed && ' *'}
          </div>
        );
      })}
    </>
  );
}

function AttributeChart({ a }: { a: ReportAttribute }) {
  const numeric = a.points.filter((p) => p.value != null);
  if (!numeric.length) return null;
  const fit = a.regression?.line ?? [];
  const lines: ChartLine[] = fit.length > 1 ? [
    { label: 'Fitted line', color: '#111', points: fit.map((l) => ({ x: l.months, y: l.fit })), width: 1.4 },
    { label: 'Upper 95 %', color: '#666', dash: '3 3', points: fit.map((l) => ({ x: l.months, y: l.upper95 })) },
    { label: 'Lower 95 %', color: '#666', dash: '3 3', points: fit.map((l) => ({ x: l.months, y: l.lower95 })) },
  ] : [];
  const limits: ChartLimit[] = [
    ...(a.upper != null ? [{ y: a.upper, color: DOC_RED, label: 'Upper limit' }] : []),
    ...(a.lower != null ? [{ y: a.lower, color: DOC_RED, label: 'Lower limit' }] : []),
  ];
  return (
    <div className="qk-avoid" style={{ marginTop: '2mm' }}>
      <div style={{ fontSize: '2.5mm', fontWeight: 700 }}>{a.test}: {a.analyte}{a.unit ? ` (${a.unit})` : ''}</div>
      <MiniChart
        ariaLabel={`${a.analyte} against time with fitted line, confidence limits and specification limits`}
        points={numeric.map((p) => ({ x: p.months, y: p.value as number, bad: p.evaluation === 'OOS', hollow: !p.reviewed, title: `${p.months} M: ${p.value}${p.reviewed ? '' : ' (not reviewed)'}` }))}
        lines={lines} limits={limits} xTitle="Months" yTitle={a.unit ?? undefined}
      />
      <div style={docNote}>
        {a.regression
          ? <>n = {a.regression.n}, slope {a.regression.slope} per month, intercept {a.regression.intercept}{a.regression.r2 != null && <>, R² {a.regression.r2}</>}, residual SD {a.regression.residual_sd}. </>
          : 'Not enough reviewed numeric results for a regression. '}
        {a.shelf_life && <><b>Supported: {months(a.shelf_life.supported_months)}.</b> {a.shelf_life.note}</>}
      </div>
    </div>
  );
}

function ConditionBlock({ c, n }: { c: ReportCondition; n: number }) {
  const th: CSSProperties = { ...docTh, textAlign: 'center' };
  const anyUnreviewed = c.attributes.some((a) => a.points.some((p) => !p.reviewed));
  return (
    <>
      <DocSection n={`${n}.`}>{c.name}{c.kind ? ` · ${CONDITION_KIND_LABELS[c.kind]}` : ''}{c.temp_c != null ? ` · ${conditionSetPoint(c)}` : ''}</DocSection>
      {c.attributes.length === 0 ? (
        <div style={{ ...docBox, color: '#555' }}>No results yet for this condition. {c.timepoints.length ? `${c.timepoints.length} time point${c.timepoints.length === 1 ? '' : 's'} pulled.` : 'No time point has been pulled.'}</div>
      ) : (
        <>
          <table style={docTable}>
            <thead>
              <tr>
                <th style={docTh}>Test / attribute</th><th style={docTh}>Limit</th>
                {c.timepoints.map((t) => <th key={t.months} style={th}>{t.label}</th>)}
                <th style={th}>Supported</th>
              </tr>
            </thead>
            <tbody>
              {c.attributes.map((a) => (
                <tr key={`${a.test}|${a.analyte}`}>
                  <td style={{ ...docCell, fontWeight: 600 }}>{a.analyte}<div style={{ fontWeight: 400, color: '#444', fontSize: '2.2mm' }}>{a.test}</div></td>
                  <td style={docCell}>{limitsText(a)}</td>
                  {c.timepoints.map((t) => {
                    const pts = a.points.filter((p) => p.months === t.months);
                    const oos = pts.some((p) => p.evaluation === 'OOS');
                    return <td key={t.months} style={{ ...docCell, textAlign: 'center', background: oos ? '#fde8e8' : undefined, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}><ResultCell points={pts} a={a} /></td>;
                  })}
                  <td style={{ ...docCell, textAlign: 'center', fontWeight: 700 }}>{a.shelf_life?.supported_months != null ? `${a.shelf_life.supported_months} M` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {anyUnreviewed && <div style={docNote}>* Not yet reviewed. Shown for information; not used in the regression or the shelf life.</div>}
          <div style={{ ...docBox, borderTop: 'none' }}>
            Shelf life supported at this condition: <b>{months(c.supported_shelf_life_months)}</b> (the shortest of its attributes).
          </div>
          {c.attributes.map((a) => <AttributeChart key={`${a.test}|${a.analyte}`} a={a} />)}
        </>
      )}
    </>
  );
}

/** The body of the report: used on screen and in the print document. */
function ReportBody({ report }: { report: StabilityReport }) {
  const s = report.study;
  return (
    <>
      <DocSection n="1.">Study</DocSection>
      <DocGrid rows={[
        ['Product', s.product_name], ['Batch', s.batch_no],
        ['Title', s.title, true],
        ['Protocol no.', s.protocol_no], ['Study type', s.study_type ? STUDY_TYPE_LABELS[s.study_type] : null],
        ['Climatic zone', s.climatic_zone ? `Zone ${s.climatic_zone}` : null], ['Packaging', s.packaging],
        ['Start date', dDate(s.start_date)], ['Status', s.status],
        ['Protocol approved', s.protocol_approved_at ? `${s.protocol_approved_by ?? '—'} on ${dTime(s.protocol_approved_at)}` : 'Not approved', true],
        ['Proposed shelf life', s.proposed_shelf_life_months != null ? months(s.proposed_shelf_life_months) : null],
        ['Supported shelf life', <b key="s">{months(report.supported_shelf_life_months)}</b>],
      ]} />
      {s.proposed_shelf_life_months != null && report.supported_shelf_life_months != null && report.supported_shelf_life_months < s.proposed_shelf_life_months && (
        <div style={{ ...docBox, borderTop: 'none', color: DOC_RED, fontWeight: 700 }}>
          The data supports {months(report.supported_shelf_life_months)}, less than the {months(s.proposed_shelf_life_months)} proposed.
        </div>
      )}

      {report.conditions.map((c, i) => <ConditionBlock key={c.id} c={c} n={i + 2} />)}

      <DocSection n={`${report.conditions.length + 2}.`}>Storage excursions</DocSection>
      {report.excursions.length === 0 ? <div style={docBox}>No excursion was reported for this study.</div> : (
        <table style={docTable}>
          <thead><tr><th style={docTh}>No.</th><th style={docTh}>Condition</th><th style={docTh}>From / to</th><th style={docTh}>Readings</th><th style={docTh}>Description and impact</th><th style={docTh}>Status</th></tr></thead>
          <tbody>
            {report.excursions.map((e) => (
              <tr key={e.id}>
                <td style={{ ...docCell, fontWeight: 600 }}>{e.code}</td>
                <td style={docCell}>{e.condition_name ?? 'All'}</td>
                <td style={docCell}>{dTime(e.started_at)}<br />{e.ended_at ? dTime(e.ended_at) : 'Not ended'}</td>
                <td style={docCell}>{[e.min_temp_c != null && `Min ${e.min_temp_c} °C`, e.max_temp_c != null && `Max ${e.max_temp_c} °C`, e.max_rh_pct != null && `Max ${e.max_rh_pct} % RH`].filter(Boolean).join(', ') || '—'}</td>
                <td style={docCell}>{e.description}{e.impact && <div style={{ marginTop: '0.6mm' }}><b>Impact: </b>{e.impact}</div>}{e.deviation_ref && <div>Deviation {e.deviation_ref}</div>}</td>
                <td style={{ ...docCell, fontWeight: 700, color: e.status === 'OPEN' ? DOC_RED : undefined }}>{e.status === 'OPEN' ? 'Open' : `Closed by ${e.closed_by ?? '—'} on ${dDate(e.closed_at)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {report.open_excursions > 0 && <div style={{ ...docNote, color: DOC_RED, fontWeight: 700 }}>{report.open_excursions} excursion{report.open_excursions === 1 ? ' is' : 's are'} still open: the impact on the study has not been assessed.</div>}

      <DocSection n={`${report.conditions.length + 3}.`}>Method of evaluation</DocSection>
      <div style={docBox}>{report.method}</div>
    </>
  );
}

export function StabilityReportDocument({ report, org, printedBy }: { report: StabilityReport; org: Letterhead | null; printedBy?: string }) {
  const s = report.study;
  return (
    <DocShell org={org} title="STABILITY REPORT" control={[['Study no.', s.code], ['Protocol no.', s.protocol_no ?? '—'], ['Batch', s.batch_no ?? '—'], ['Status', s.status], ['Report date', dDate(new Date())]]}>
      <ReportBody report={report} />
      <div style={{ ...docNote, marginTop: '3mm', borderTop: '0.25mm solid #222', paddingTop: '1.5mm' }}>
        Generated from the electronic record on {dTime(new Date())}{printedBy ? ` by ${printedBy}` : ''}. This report is a view of the data; it carries no signature of its own.
      </div>
    </DocShell>
  );
}

/** The "Report" section of the study page. */
export default function StabilityReportSection({ studyId, printedBy, header }: { studyId: string; printedBy?: string; header?: ReactNode }) {
  const { data: report, isLoading, error } = useStabilityReport(studyId);
  const org = useLetterhead();
  const { print, portal, printing } = usePrintDoc();

  if (isLoading) return <div className="flex items-center justify-center py-16"><Spin /></div>;
  if (!report) return <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The report could not be loaded.')}</div>;

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div>
          {header}
          <div className="text-sm text-gray-700">
            Supported shelf life: <span className="font-semibold text-gray-900">{months(report.supported_shelf_life_months)}</span>
            {report.study.proposed_shelf_life_months != null && <span className="text-gray-500"> · proposed {months(report.study.proposed_shelf_life_months)}</span>}
          </div>
        </div>
        <Button icon={<Printer size={14} />} loading={printing} onClick={() => print(<StabilityReportDocument report={report} org={org} printedBy={printedBy} />, { docNo: `${report.study.code} stability report`, footerRef: `${report.study.code} · Stability report`, record: { type: 'StabilityStudy', id: studyId } })}>
          Print / Save as PDF
        </Button>
      </div>
      <A4Preview footerRef={`${report.study.code} · Stability report`}>
        <StabilityReportDocument report={report} org={org} printedBy={printedBy} />
      </A4Preview>
      {portal}
    </div>
  );
}
