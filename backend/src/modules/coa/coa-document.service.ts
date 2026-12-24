/**
 * Certificate of Analysis — the printed document's content.
 *
 * One place decides what the certificate says: the page only lays it out.
 * Result values come from the snapshot taken when the certificate was
 * generated; method and limit wording missing from older snapshots is filled
 * in from the sample's tests.
 */
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';

export type CoaRow = [label: string, value: string, wide?: boolean];
export interface CoaLine {
  test: string;
  method: string;
  reference: string;
  limit: string;
  result: string;
  /** null while the result is still awaited. */
  conforms: boolean | null;
}
export interface CoaSigner {
  name: string;
  title: string | null;
  at: string | null;
  sig_id: string | null;
  note: string | null;
}

/** One stored result line of a certificate snapshot. Older snapshots carry only the first six fields. */
export interface SnapshotResult {
  analyte_name: string;
  value: number | string | null;
  unit: string | null;
  evaluation: string;
  min_value: number | null;
  max_value: number | null;
  decimals?: number | null;
  text_criteria?: string | null;
}
export interface SnapshotTest {
  test_name: string;
  status: string;
  review_status: string;
  overall_result: string | null;
  method_code?: string | null;
  method_ref?: string | null;
  results: SnapshotResult[];
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "05 Mar 2026" in the organisation's time zone. */
const makeDay = (timeZone: string) => {
  let fmt: Intl.DateTimeFormat;
  try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: 'numeric', year: 'numeric' }); }
  catch { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'numeric', year: 'numeric' }); }
  return (d?: Date | null): string => {
    if (!d) return '';
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.day} ${MON[Number(p.month) - 1]} ${p.year}`;
  };
};

const TYPE_LABEL: Record<string, string> = { FP: 'Finished product', IPC: 'In-process material', RM: 'Raw material', PM: 'Packaging material' };
/** Material type from the product; older products without one fall back to the sample type. */
const materialTypeOf = (productType?: string | null, sampleType?: string | null): string | null => {
  if (productType && TYPE_LABEL[productType]) return productType;
  const t = (sampleType ?? '').toLowerCase();
  if (t.includes('raw')) return 'RM';
  if (t.includes('pack')) return 'PM';
  if (t.includes('process')) return 'IPC';
  if (t.includes('finish')) return 'FP';
  return null;
};

const num = (n: number) => String(Number(n.toFixed(6)));
/** pH is a scale, not a unit: it is not repeated after the value. */
const withUnit = (v: string, unit?: string | null) => (!unit || unit === 'pH' ? v : unit === '%' ? `${v}%` : `${v} ${unit}`);

/** Limit as printed: the written criterion if there is one, else NLT / NMT / range. */
export const limitText = (min: number | null | undefined, max: number | null | undefined, unit: string | null | undefined, text?: string | null): string => {
  if (text && text.trim()) return text.trim();
  if (min != null && max != null) return `${num(min)} to ${withUnit(num(max), unit)}`;
  if (min != null) return `NLT ${withUnit(num(min), unit)}`;
  if (max != null) return `NMT ${withUnit(num(max), unit)}`;
  return '—';
};

const resultText = (value: number | string | null, unit: string | null, decimals?: number | null): string => {
  if (value == null || value === '') return '';
  if (typeof value === 'number') return withUnit(decimals != null ? value.toFixed(decimals) : num(value), unit);
  return value;
};

const ABBREVIATIONS: [RegExp, string][] = [
  [/\bNMT\b/, 'NMT = not more than'],
  [/\bNLT\b/, 'NLT = not less than'],
  [/\bcfu\b/i, 'cfu = colony-forming units'],
  [/\bEU\b/, 'EU = endotoxin units'],
  [/\bRSD\b/, 'RSD = relative standard deviation'],
  [/\bAV\b/, 'AV = acceptance value'],
  [/\bppm\b/, 'ppm = parts per million'],
  [/\bLOD\b/, 'LOD = loss on drying'],
  [/\bND\b/, 'ND = not detected'],
  [/\bBDL\b/, 'BDL = below detection limit'],
  [/\bBLQ\b/, 'BLQ = below limit of quantitation'],
];

const STATEMENT = 'The results are taken from approved laboratory records and relate only to the sample and batch named above. This certificate may only be copied in full.';
const sigRef = (id?: string | null) => (id ? id.replace(/-/g, '').slice(0, 12).toUpperCase() : null);
const key = (test: string, analyte: string) => `${test}\u0000${analyte}`.toLowerCase();

export const getCoaDocument = async (id: string) => {
  const coa = await prisma.coa.findFirst({
    where: { id, isDeleted: false },
    include: { template: true, customer: true, specVersion: { include: { specification: true } } },
  });
  if (!coa) throw NotFound('Certificate not found');

  const [org, sample] = await Promise.all([
    prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } }),
    coa.sampleId
      ? prisma.sample.findUnique({
          where: { id: coa.sampleId },
          include: {
            product: true, lab: true, supplier: true,
            batch: { include: { supplier: true } },
            specVersion: { include: { specification: true } },
            oosInvestigations: { select: { code: true } },
            sampleTests: {
              orderBy: { createdAt: 'asc' },
              include: { testDefinition: { include: { method: true } }, results: { include: { specLine: true }, orderBy: { createdAt: 'asc' } } },
            },
          },
        })
      : null,
  ]);
  const day = makeDay(org?.timezone ?? 'Asia/Kolkata');

  const product = sample?.product ?? null;
  const batch = sample?.batch ?? null;
  const spec = coa.specVersion ?? sample?.specVersion ?? null;
  const tests = (sample?.sampleTests ?? []).filter((t) => t.status !== 'CANCELLED');
  const mt = materialTypeOf(product?.materialType, sample?.sampleType);
  const incoming = mt === 'RM' || mt === 'PM';
  const fp = mt === 'FP';

  // ── 1. item ──────────────────────────────────────────────────────────────
  const item: CoaRow[] = [];
  const add = (rows: CoaRow[], label: string, value?: string | null, wide = false) => { if (value && value.trim()) rows.push([label, value.trim(), wide]); };
  const supplier = batch?.supplier ?? sample?.supplier ?? null;
  const market = batch?.markets ?? spec?.market ?? null;
  const batchNo = batch?.batchNo ?? coa.batchNo ?? sample?.batchNo ?? '';

  item.push([incoming ? 'Material name' : 'Product name', coa.productName, true]);
  add(item, incoming ? 'Material code' : 'Product code', product?.code);
  add(item, 'Type', mt ? TYPE_LABEL[mt] : sample?.sampleType);
  if (!incoming) { add(item, 'Strength', product?.strength); add(item, 'Dosage form', product?.dosageForm); }
  add(item, 'Grade / standard', product?.grade ?? spec?.grade);
  item.push([incoming ? 'Batch / lot no.' : 'Batch no.', batchNo, false]);
  if (batch) add(item, incoming ? 'Quantity received' : 'Batch size', `${batch.size.toLocaleString('en-IN')} ${batch.unit}`);
  add(item, 'Manufacturing date', day(batch?.mfgDate));
  add(item, 'Expiry date', day(batch?.expDate));
  add(item, 'Retest date', day(batch?.retestDate));
  if (fp && product?.shelfLifeMonths) add(item, 'Shelf life', `${product.shelfLifeMonths} months`);
  add(item, 'Market', market?.split(',').map((x) => x.trim()).filter(Boolean).join(', '));
  if (incoming) {
    add(item, 'Manufacturer', batch?.mfgSite, true);
    add(item, 'Manufacturer batch no.', batch?.mfrBatchNo);
    add(item, 'Supplier', supplier?.name);
    add(item, 'Goods receipt no.', batch?.grnNo);
    add(item, 'Received on', day(batch?.receivedAt));
  } else {
    add(item, 'Manufactured by', [org?.name, org?.address].filter(Boolean).join(', '), true);
  }
  add(item, 'Prepared for', coa.customer?.name, true);
  add(item, 'Storage condition', product?.storageCondition, true);

  // ── 2. sample ────────────────────────────────────────────────────────────
  const started = tests.map((t) => t.startedAt).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime())[0];
  const completed = tests.map((t) => t.completedAt).filter((x): x is Date => !!x).sort((a, b) => b.getTime() - a.getTime())[0];
  const sampleRows: CoaRow[] = [];
  add(sampleRows, 'Sample no.', sample?.sampleNumber);
  add(sampleRows, 'Sample type', sample?.sampleType);
  add(sampleRows, 'Sampled on', day(sample?.collectedAt));
  add(sampleRows, 'Sample received', day(sample?.receivedAt));
  if (sample?.quantity != null) add(sampleRows, 'Sample quantity', `${num(sample.quantity)} ${sample.unit ?? ''}`);
  if (batch?.containers) add(sampleRows, 'Containers received', String(batch.containers));
  add(sampleRows, 'Laboratory', sample?.lab?.name);
  add(sampleRows, 'Analysis started', day(started));
  add(sampleRows, 'Analysis completed', day(completed));
  add(sampleRows, 'Specification', spec ? `${spec.code} version ${spec.version}` : null);
  add(sampleRows, 'Specification effective', day(spec?.effectiveDate));
  add(sampleRows, 'Test standard', spec?.pharmacopoeia ?? spec?.specification?.pharmacopoeia, true);

  // ── 3. results ───────────────────────────────────────────────────────────
  // What the sample's tests say today — used only to fill wording an older snapshot did not store.
  const live = new Map<string, { method: string; reference: string; text: string | null; decimals: number | null }>();
  for (const t of tests) {
    const m = t.testDefinition?.method;
    for (const r of t.results) {
      live.set(key(t.testName, r.analyteName), {
        method: m?.code ?? '', reference: m?.sopRef ?? m?.name ?? '',
        text: r.specLine?.textCriteria ?? null, decimals: r.decimals ?? r.specLine?.decimals ?? null,
      });
    }
    if (!t.results.length) live.set(key(t.testName, ''), { method: m?.code ?? '', reference: m?.sopRef ?? m?.name ?? '', text: null, decimals: null });
  }

  let snapshot: SnapshotTest[] = [];
  try { snapshot = coa.resultsJson ? (JSON.parse(coa.resultsJson) as SnapshotTest[]) : []; } catch { snapshot = []; }

  const results: CoaLine[] = [];
  for (const t of snapshot) {
    if (t.status === 'CANCELLED') continue;
    if (!t.results?.length) {
      const l = live.get(key(t.test_name, ''));
      results.push({ test: t.test_name, method: t.method_code ?? l?.method ?? '', reference: t.method_ref ?? l?.reference ?? '', limit: '—', result: '', conforms: null });
      continue;
    }
    for (const r of t.results) {
      const l = live.get(key(t.test_name, r.analyte_name));
      const same = t.results.length === 1 && t.test_name.toLowerCase().includes(r.analyte_name.toLowerCase());
      const value = resultText(r.value, r.unit, r.decimals ?? l?.decimals);
      const ev = (r.evaluation ?? '').toUpperCase();
      results.push({
        test: same ? t.test_name : t.results.length === 1 ? r.analyte_name : `${t.test_name} — ${r.analyte_name}`,
        method: t.method_code ?? l?.method ?? '',
        reference: t.method_ref ?? l?.reference ?? '',
        limit: limitText(r.min_value, r.max_value, r.unit, r.text_criteria ?? l?.text),
        result: value,
        conforms: !value || ev === 'PENDING' ? null : !(ev === 'OOS' || ev === 'FAIL'),
      });
    }
  }

  // ── 4. conclusion ────────────────────────────────────────────────────────
  const pending = results.some((r) => r.conforms === null);
  const complies = results.length > 0 && results.every((r) => r.conforms === true);
  const specNo = spec ? `${spec.code} version ${spec.version}` : null;
  const subject = `Batch ${batchNo || '—'} of ${coa.productName}`;
  let conclusion: string;
  if (!results.length) conclusion = `${subject}: no results are recorded on this certificate.`;
  else if (pending && !results.some((r) => r.conforms === false)) conclusion = `${subject}: testing is not complete, no conclusion yet.`;
  else {
    conclusion = `${subject} ${complies ? 'COMPLIES' : 'DOES NOT COMPLY'} with ${specNo ? `specification ${specNo}` : 'the specification'}${market && fp ? ` for the market ${market.split(',').map((x) => x.trim()).filter(Boolean).join(', ')}` : ''}.`;
    const oos = (sample?.oosInvestigations ?? []).map((o) => o.code);
    if (oos.length) conclusion += ` Investigation: ${oos.join(', ')}.`;
  }
  const text = results.map((r) => `${r.limit} ${r.result}`).join(' ');
  const abbreviations = ABBREVIATIONS.filter(([re]) => re.test(text)).map(([, label]) => label).join('; ');

  // ── 5. authorisation ─────────────────────────────────────────────────────
  const userIds = new Set<string>();
  for (const t of tests) { if (t.analystId) userIds.add(t.analystId); if (t.reviewedById) userIds.add(t.reviewedById); }
  if (coa.issuedById) userIds.add(coa.issuedById);
  if (coa.createdById) userIds.add(coa.createdById);
  if (coa.revokedById) userIds.add(coa.revokedById);
  const [users, sigs] = await Promise.all([
    userIds.size ? prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true, designation: true, role: { select: { name: true } } } }) : [],
    prisma.eSignature.findMany({
      where: { invalidatedAt: null, OR: [{ entityType: 'Coa', entityId: coa.id }, ...(tests.length ? [{ entityType: 'SampleTest', entityId: { in: tests.map((t) => t.id) } }] : [])] },
      orderBy: { signedAt: 'desc' },
    }),
  ]);
  const userOf = new Map(users.map((u) => [u.id, u]));
  const titleOf = (uid?: string | null) => { const u = uid ? userOf.get(uid) : undefined; return u?.designation ?? u?.role?.name ?? null; };

  const group = (pick: (t: (typeof tests)[number]) => { id: string; name: string; uid: string | null; at: Date | null } | null): CoaSigner[] => {
    const m = new Map<string, { name: string; uid: string | null; at: Date | null; n: number; testIds: string[] }>();
    for (const t of tests) {
      const p = pick(t); if (!p) continue;
      const e = m.get(p.id) ?? { name: p.name, uid: p.uid, at: null, n: 0, testIds: [] };
      e.n++; e.testIds.push(t.id);
      if (p.at && (!e.at || p.at > e.at)) e.at = p.at;
      m.set(p.id, e);
    }
    return [...m.values()].map((e) => ({
      name: e.name, title: titleOf(e.uid), at: e.at?.toISOString() ?? null,
      sig_id: sigRef(e.uid ? sigs.find((g) => g.entityType === 'SampleTest' && g.userId === e.uid && e.testIds.includes(g.entityId))?.id : null),
      note: `${e.n} test${e.n === 1 ? '' : 's'}`,
    }));
  };
  const analysts = group((t) => {
    const name = t.analystName ?? (t.analystId ? userOf.get(t.analystId)?.name : null);
    return name ? { id: t.analystId ?? name, name, uid: t.analystId, at: t.completedAt ?? t.startedAt } : null;
  });
  const reviewers = group((t) => {
    if (!t.reviewedById || t.reviewStatus !== 'APPROVED') return null;
    return { id: t.reviewedById, name: userOf.get(t.reviewedById)?.name ?? '—', uid: t.reviewedById, at: t.reviewedAt };
  });
  const issueSig = coa.issuedById ? sigs.find((g) => g.entityType === 'Coa' && g.userId === coa.issuedById && /issued/i.test(g.meaning)) : undefined;
  const approvers: CoaSigner[] = coa.issuedById
    ? [{ name: userOf.get(coa.issuedById)?.name ?? '—', title: titleOf(coa.issuedById), at: coa.issuedAt?.toISOString() ?? null, sig_id: sigRef(issueSig?.id), note: null }]
    : [];

  const formatNo = coa.template ? `${coa.template.code}/F-01` : 'QC/F-COA-01';
  return {
    id: coa.id,
    coa_number: coa.coaNumber,
    status: coa.status,
    version: 1,
    issue_date: (coa.issuedAt ?? coa.createdAt).toISOString(),
    format_no: formatNo,
    verify_token: coa.verifyToken,
    company: {
      name: org?.name ?? '', address: org?.address ?? '', licence_no: org?.licenceNo ?? null,
      phone: org?.phone ?? null, email: org?.email ?? null, logo: org?.logoUrl ?? null,
    },
    template: coa.template ? { code: coa.template.code, title: coa.template.title, header_html: coa.template.headerHtml, footer_html: coa.template.footerHtml } : null,
    incoming,
    item,
    sample: sampleRows,
    results,
    complies,
    conclusion,
    remarks: coa.conclusion?.trim() || 'None',
    statement: STATEMENT,
    abbreviations,
    analysts,
    reviewers,
    approvers,
    prepared_by: coa.createdById ? userOf.get(coa.createdById)?.name ?? null : null,
    prepared_at: coa.createdAt.toISOString(),
    revoked_at: coa.revokedAt?.toISOString() ?? null,
    revoked_by: coa.revokedById ? userOf.get(coa.revokedById)?.name ?? null : null,
  };
};
