/**
 * Prepares the demo database for a pharma audience.
 *
 *   npx tsx prisma/clean-demo-data.ts                    preview only, changes nothing
 *   npx tsx prisma/clean-demo-data.ts --apply            make the changes
 *   npx tsx prisma/clean-demo-data.ts --undo <file>      put the old values back
 *
 * Nothing is deleted. Leftover test records are hidden with the flag the
 * application itself uses, and every old value is written to an undo file first.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const JUNK =
  /^(new|testing|test\d*|demo\w*|aaa|gdgdg|newtest|new-one|nowtest|now( \d+)?|now|check|checktest.*|collision-test|dep-test|testing forms|try11|capa test \d+|give me form.*|all fied workflow|all field form|(embed-roundtrip|status-only|versioning-(ui|spec)|fb-versioning|form-versioning-(wf|spec)|probe\d*|e2e-inline-type)[- ].*|e2e smoke .*)$/i;
const junk = (s: string | null) => JUNK.test((s ?? '').trim());

type Row = { id: string };
interface Change { model: string; id: string; label: string; before: Record<string, unknown>; after: Record<string, unknown> }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (m: string) => (prisma as any)[m];

async function collect(): Promise<Change[]> {
  const out: Change[] = [];
  const add = (model: string, row: Row, label: string, after: Record<string, unknown>) => {
    const r = row as unknown as Record<string, unknown>;
    const before = Object.fromEntries(Object.keys(after).map((k) => [k, r[k]]));
    if (JSON.stringify(before) !== JSON.stringify(after)) out.push({ model, id: row.id, label, before, after });
  };

  const [orgs, workflows, types, calendars, tickets, documents, masters, registers, riskRegs, suppliers, sites, categories, reporters] =
    await Promise.all([
      prisma.organization.findMany(),
      prisma.workflow.findMany({ where: { isDeleted: false } }),
      prisma.workflowType.findMany({ where: { isDeleted: false } }),
      prisma.businessCalendar.findMany({ where: { isDeleted: false }, include: { _count: { select: { policies: true } } } }),
      prisma.ticket.findMany({ where: { isDeleted: false }, select: { id: true, uniqueId: true, title: true, isDeleted: true, flows: { select: { workflowId: true } } } }),
      prisma.document.findMany({ where: { isDeleted: false }, select: { id: true, docNumber: true, title: true, isDeleted: true } }),
      prisma.auditMaster.findMany({ where: { isActive: true } }),
      prisma.auditRegister.findMany({ select: { id: true, registerNumber: true, title: true } }),
      prisma.riskRegister.findMany({ where: { isActive: true } }),
      prisma.supplier.findMany({ select: { id: true, name: true } }),
      prisma.supplierSite.findMany({ select: { id: true, name: true, city: true } }),
      prisma.equipmentCategory.findMany({
        where: { isDeleted: false, isActive: true, industryPack: { in: ['AUTOMOTIVE', 'FMCG'] } },
        include: { _count: { select: { instruments: true } } },
      }),
      prisma.complaint.findMany({ select: { id: true, complaintNo: true, reporterName: true, source: true } }),
    ]);

  for (const o of orgs) add('organization', o, o.name, { industry: 'Pharmaceuticals', standards: ['Schedule M', 'WHO-GMP', '21 CFR Part 11', 'ICH Q9', 'ICH Q10'] });
  for (const t of types) if (junk(t.name)) add('workflowType', t, t.name, { isDeleted: true });
  for (const w of workflows) if (junk(w.name)) add('workflow', w, `${w.name} v${w.version}`, { isDeleted: true });
  for (const c of calendars) if (junk(c.name) && c._count.policies === 0) add('businessCalendar', c, c.name, { isDeleted: true });
  // Tickets raised on a leftover test workflow are test tickets, whatever their title.
  const testFlows = new Set(workflows.filter((w) => junk(w.name)).map((w) => w.id));
  for (const t of tickets) if (junk(t.title) || (t.flows.length > 0 && t.flows.every((f) => testFlows.has(f.workflowId)))) add('ticket', t, `${t.uniqueId} ${t.title}`, { isDeleted: true });
  for (const d of documents) if (junk(d.title)) add('document', d, `${d.docNumber} ${d.title}`, { isDeleted: true });
  for (const m of masters) if (junk(m.name)) add('auditMaster', m, m.name, { isActive: false });
  for (const r of riskRegs) if (junk(r.name)) add('riskRegister', r, r.name, { isActive: false });
  for (const c of categories) if (c._count.instruments === 0) add('equipmentCategory', c, c.name, { isActive: false });

  // Audits have no hidden flag, so leftover test titles get a pharma title instead.
  const TITLES = ['Self-Inspection — QC Laboratory', 'Self-Inspection — Warehouse and Dispensing', 'Self-Inspection — Oral Solid Dosage Block', 'Data Integrity Audit — LIMS and HPLC', 'Vendor Audit — Primary Packaging Material', 'Self-Inspection — Purified Water System'];
  registers.filter((r) => junk(r.title)).sort((a, b) => a.registerNumber.localeCompare(b.registerNumber))
    .forEach((r, i) => add('auditRegister', r, `${r.registerNumber} ${r.title}`, { title: TITLES[i % TITLES.length] }));

  for (const s of suppliers) add('supplier', s, s.name, { name: s.name.replace(/\s*\(demo\)$/i, '') });
  for (const s of sites) if (s.city === 'Demo City') add('supplierSite', s, s.name, { city: null });
  for (const c of reporters) if (/^Practice reporter/i.test(c.reporterName ?? '')) add('complaint', c, c.complaintNo, { reporterName: (c.reporterName as string).replace(/^Practice reporter/i, 'Reporter') });
  return out;
}

async function write(changes: { model: string; id: string; data: Record<string, unknown> }[]) {
  await prisma.$transaction(changes.map((c) => table(c.model).update({ where: { id: c.id }, data: c.data })));
}

async function main() {
  const undoAt = process.argv.indexOf('--undo');
  if (undoAt > 0) {
    const saved = JSON.parse(readFileSync(process.argv[undoAt + 1], 'utf8')) as Change[];
    await write(saved.map((c) => ({ model: c.model, id: c.id, data: c.before })));
    console.log(`Restored ${saved.length} records.`);
    return;
  }
  const changes = await collect();
  for (const c of changes) console.log(`${c.model.padEnd(18)} ${c.label}  ->  ${JSON.stringify(c.after)}`);
  if (!process.argv.includes('--apply')) {
    console.log(`\nPreview: ${changes.length} records would change. Nothing was written. Add --apply to make the changes.`);
    return;
  }
  const dir = join(homedir(), '.quantumkaizen-demo-undo');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `undo-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(changes, null, 2));
  await write(changes.map((c) => ({ model: c.model, id: c.id, data: c.after })));
  console.log(`\nChanged ${changes.length} records. Undo file: ${file}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
