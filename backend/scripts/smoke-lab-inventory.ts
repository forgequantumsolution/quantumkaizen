/**
 * Service-level smoke test for the lab-inventory rules, run as two real users
 * so the segregation-of-duty paths are exercised:
 *   npx tsx scripts/smoke-lab-inventory.ts
 * Creates rows prefixed "SMOKE" and removes them again at the end.
 */
import { prisma, prismaBase } from '../src/lib/prisma';
import { SMOKE_PASSWORD, SMOKE_USER_A, SMOKE_USER_B } from './smoke-env';
import * as svc from '../src/modules/lab-inventory/lab-inventory.service';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' -> ' + extra}`); };
const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'NO_ERROR'; } catch (e) { return ((e as { details?: { code?: string } }).details?.code) ?? (e as Error).message; }
};

const main = async () => {
  const pw = SMOKE_PASSWORD;
  const [A, B] = await Promise.all([SMOKE_USER_A, SMOKE_USER_B].map((email) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })));
  const sig = { credential: pw, reason: 'Smoke test of the signed step' };
  const fut = new Date(Date.now() + 200 * 864e5).toISOString();
  const ids: Record<string, string[]> = { reagent: [], rs: [], ws: [], recipe: [], sol: [], col: [], auth: [] };

  // ── reagents ──
  ok('reagent past expiry refused', (await code(() => svc.createReagent({ name: 'SMOKE Methanol', lot_no: 'L1', quantity: 10, unit: 'L', expiry_at: new Date(Date.now() - 864e5).toISOString() }, A.id))) === 'EXPIRY_NOT_IN_FUTURE');
  const rg = await svc.createReagent({ name: 'SMOKE Methanol', lot_no: 'L1', quantity: 10, unit: 'L', expiry_at: fut }, A.id); ids.reagent.push(rg.id);
  ok('GxP reagent starts in quarantine with RG number', rg.status === 'QUARANTINE' && /^RG-\d{4}$/.test(rg.code), JSON.stringify(rg));
  const nonGxp = await svc.createReagent({ name: 'SMOKE Detergent', lot_no: 'L2', quantity: 1, unit: 'L', expiry_at: fut, is_gxp: false }, A.id); ids.reagent.push(nonGxp.id);
  ok('non-GxP reagent starts in use', nonGxp.status === 'IN_USE');
  ok('consume from quarantine refused', (await code(() => svc.consumeReagent(rg.id, { quantity: 1 }))) === 'NOT_IN_USE');
  ok('creator cannot release', (await code(() => svc.releaseReagent(rg.id, sig, A.id))) === 'SOD_FOUR_EYES');
  ok('release without signature refused', (await code(() => svc.releaseReagent(rg.id, {}, B.id))) === 'SIGNATURE_REQUIRED');
  ok('short reason refused', (await code(() => svc.releaseReagent(rg.id, { credential: pw, reason: 'short' }, B.id))) === 'SIGNATURE_REASON_TOO_SHORT');
  ok('wrong credential refused', (await code(() => svc.releaseReagent(rg.id, { credential: 'wrong', reason: 'A long enough reason' }, B.id))) === 'SIGNATURE_INVALID_CREDENTIALS');
  ok('refused steps left no signature', (await prisma.eSignature.count({ where: { entityType: 'Reagent', entityId: rg.id } })) === 0);
  ok('second person releases', (await svc.releaseReagent(rg.id, sig, B.id)).status === 'IN_USE');
  const sigRow = await prisma.eSignature.findFirst({ where: { entityType: 'Reagent', entityId: rg.id } });
  const auditRow = sigRow?.auditEntryId ? await prisma.auditTrailEntry.findUnique({ where: { id: sigRow.auditEntryId } }) : null;
  ok('signature linked to a SIGN audit entry carrying the reason', !!sigRow && sigRow.userId === B.id && auditRow?.action === 'SIGN' && auditRow.reason === sig.reason);
  ok('over-consumption refused', (await code(() => svc.consumeReagent(rg.id, { quantity: 11 }))) === 'INSUFFICIENT_STOCK');
  ok('consumption decrements', (await svc.consumeReagent(rg.id, { quantity: 4 })).quantity === 6);
  ok('consuming the rest marks the lot consumed', (await svc.consumeReagent(nonGxp.id, { quantity: 1 })).status === 'CONSUMED');

  // ── reference + working standards ──
  const rs = await svc.createRefStd({ name: 'SMOKE Paracetamol RS', source: 'USP', lot_no: 'R1', potency: 99.8, quantity: 500, unit: 'mg', expiry_at: fut }, A.id); ids.rs.push(rs.id);
  ok('reference standard starts in quarantine', rs.status === 'QUARANTINE' && /^RS-\d{4}$/.test(rs.code));
  ok('issue from quarantine refused', (await code(() => svc.issueRefStd(rs.id, { quantity: 10, issued_to: 'x', purpose: 'y' }, A.id))) === 'STANDARD_NOT_RELEASED');
  ok('working standard from unreleased parent refused', (await code(() => svc.prepareWorkingStd({ reference_standard_id: rs.id, name: 'SMOKE WS', potency: 99.5, shelf_life_days: 30, amount: 50 }, A.id))) === 'STANDARD_NOT_RELEASED');
  ok('creator cannot release standard', (await code(() => svc.moveRefStd(rs.id, 'RELEASED', sig, A.id))) === 'SOD_FOUR_EYES');
  ok('second person releases standard', (await svc.moveRefStd(rs.id, 'RELEASED', sig, B.id)).status === 'RELEASED');
  ok('issue more than stock refused', (await code(() => svc.issueRefStd(rs.id, { quantity: 501, issued_to: 'x', purpose: 'y' }, A.id))) === 'INSUFFICIENT_STOCK');
  const issued = await svc.issueRefStd(rs.id, { quantity: 10.5, issued_to: 'Analyst', purpose: 'Assay' }, A.id);
  ok('issue decrements stock and logs it', issued.quantity === 489.5 && issued.issuances?.length === 1, JSON.stringify(issued));
  const ws = await svc.prepareWorkingStd({ reference_standard_id: rs.id, name: 'SMOKE WS', potency: 99.5, shelf_life_days: 30, amount: 50 }, A.id); ids.ws.push(ws.id);
  ok('working standard prepared, pending verification', ws.status === 'PENDING_VERIFICATION' && /^WS-\d{4}$/.test(ws.code));
  const long = await svc.prepareWorkingStd({ reference_standard_id: rs.id, name: 'SMOKE WS long', potency: 99.5, shelf_life_days: 1825, amount: 1 }, A.id); ids.ws.push(long.id);
  ok('working standard never outlives its parent', new Date(long.expiry_at).getTime() === new Date(rs.expiry_at).getTime());
  const parent = (await svc.listRefStds({ search: 'SMOKE Paracetamol' })).data.find((x) => x.id === rs.id)!;
  ok('preparation took stock from the parent, with issuance rows', parent.quantity === 438.5 && parent.issuances?.length === 3, JSON.stringify(parent));
  ok('preparer cannot verify', (await code(() => svc.decideWorkingStd(ws.id, 'RELEASED', sig, A.id))) === 'SOD_FOUR_EYES');
  ok('second person verifies', (await svc.decideWorkingStd(ws.id, 'RELEASED', sig, B.id)).status === 'RELEASED');
  ok('a decided working standard cannot be decided again', (await code(() => svc.decideWorkingStd(ws.id, 'REJECTED', sig, B.id))) === 'NOT_PENDING_VERIFICATION');
  ok('second person rejects', (await svc.decideWorkingStd(long.id, 'REJECTED', sig, B.id)).status === 'REJECTED');
  ok('released standard can be recalled', (await svc.moveRefStd(rs.id, 'RECALLED', sig, A.id)).status === 'RECALLED');
  ok('recalled standard cannot be released again', (await code(() => svc.moveRefStd(rs.id, 'RELEASED', sig, B.id))) === 'TRANSITION_NOT_ALLOWED');

  // ── recipes + solutions ──
  const rc = await svc.createRecipe({ name: 'SMOKE Mobile phase', instructions: 'Mix 600 mL methanol with 400 mL water.', shelf_life_days: 7 }, A.id); ids.recipe.push(rc.id);
  const solInput = { recipe_id: rc.id, volume: '1000 mL', preparation_record: 'Prepared per recipe', reagents: [{ reagent_id: rg.id, quantity_used: 0.6 }] };
  ok('solution from a draft recipe refused', (await code(() => svc.prepareSolution(solInput, A.id))) === 'RECIPE_NOT_APPROVED');
  ok('author cannot approve recipe', (await code(() => svc.moveRecipe(rc.id, 'APPROVED', sig, A.id))) === 'AUTHOR_CANNOT_APPROVE');
  await svc.updateRecipe(rc.id, { name: 'SMOKE Mobile phase', instructions: 'Mix 600 mL methanol with 400 mL purified water.', shelf_life_days: 7 }, B.id);
  ok('last editor cannot approve recipe', (await code(() => svc.moveRecipe(rc.id, 'APPROVED', sig, B.id))) === 'AUTHOR_CANNOT_APPROVE');
  await svc.updateRecipe(rc.id, { name: 'SMOKE Mobile phase', instructions: 'Mix 600 mL methanol with 400 mL water.', shelf_life_days: 7 }, A.id);
  ok('second person approves recipe', (await svc.moveRecipe(rc.id, 'APPROVED', sig, B.id)).status === 'APPROVED');
  ok('approved recipe is not editable', (await code(() => svc.updateRecipe(rc.id, { name: 'x', instructions: 'y', shelf_life_days: 1 }, A.id))) === 'RECIPE_NOT_DRAFT');
  ok('solution from a quarantined reagent refused', (await code(async () => { const q = await svc.createReagent({ name: 'SMOKE Quarantined', lot_no: 'L3', quantity: 1, unit: 'L', expiry_at: fut }, A.id); ids.reagent.push(q.id); return svc.prepareSolution({ ...solInput, reagents: [{ reagent_id: q.id }] }, A.id); })) === 'REAGENT_NOT_IN_USE');
  const sol = await svc.prepareSolution(solInput, A.id); ids.sol.push(sol.id);
  ok('solution prepared with SOL number and expiry from the recipe', /^SOL-\d{4}$/.test(sol.code) && Math.round((new Date(sol.expiry_at).getTime() - Date.now()) / 864e5) === 7, JSON.stringify(sol));
  ok('preparation took reagent stock', (await svc.listReagents({ search: 'SMOKE Methanol' })).data.find((x) => x.id === rg.id)!.quantity === 5.4);
  ok('solution discarded', (await svc.discardSolution(sol.id, A.id)).status === 'DISCARDED');
  ok('double discard refused', (await code(() => svc.discardSolution(sol.id, A.id))) === 'ALREADY_DISCARDED');
  ok('approved recipe retired', (await svc.moveRecipe(rc.id, 'RETIRED', sig, A.id)).status === 'RETIRED');

  // ── columns ──
  const serial = `SMOKE-${Date.now()}`;
  const col = await svc.createColumn({ chemistry: 'C18', dimensions: '250 x 4.6 mm, 5 um', serial_no: serial, max_injections: 2000 }, A.id); ids.col.push(col.id);
  ok('column created available with a history entry', col.status === 'AVAILABLE' && col.events.length === 1 && /^COL-\d{4}$/.test(col.code));
  ok('duplicate serial refused', (await code(() => svc.createColumn({ chemistry: 'C18', serial_no: serial, max_injections: 2000 }, A.id))) === 'DUPLICATE_SERIAL');
  ok('column quarantined', (await svc.setColumnStatus(col.id, { status: 'QUARANTINED', ...sig }, A.id)).status === 'QUARANTINED');
  await prisma.labColumn.update({ where: { id: col.id }, data: { status: 'IN_USE' } });
  ok('a column in use cannot be freed by hand', (await code(() => svc.setColumnStatus(col.id, { status: 'AVAILABLE', ...sig }, A.id))) === 'COLUMN_IN_USE');
  ok('column retired', (await svc.setColumnStatus(col.id, { status: 'RETIRED', ...sig }, A.id)).status === 'RETIRED');
  ok('a retired column is final', (await code(() => svc.setColumnStatus(col.id, { status: 'AVAILABLE', ...sig }, A.id))) === 'COLUMN_RETIRED');

  // ── analyst authorisation ──
  // A method this user holds no authorisation for, so the test never touches a real one.
  const method = await prisma.testMethod.findFirstOrThrow({ where: { isDeleted: false, isActive: true, analystAuthorisations: { none: { userId: B.id } } } });
  ok('not authorised by default', (await code(() => svc.assertAnalystAuthorised(B.id, method.id))) === 'ANALYST_NOT_AUTHORISED');
  ok('self-authorisation refused', (await code(() => svc.grantAuthorisation({ user_id: A.id, method_id: method.id, months: 12, ...sig }, A.id))) === 'SOD_SELF_AUTHORISATION');
  const au = await svc.grantAuthorisation({ user_id: B.id, method_id: method.id, months: 12, ...sig }, A.id); ids.auth.push(au.id);
  ok('authorisation granted for 12 months', au.status === 'AUTHORISED' && au.days_left >= 364 && au.days_left <= 366, JSON.stringify(au));
  ok('gate passes once authorised', (await code(() => svc.assertAnalystAuthorised(B.id, method.id))) === 'NO_ERROR');
  const again = await svc.grantAuthorisation({ user_id: B.id, method_id: method.id, months: 6, ...sig }, A.id);
  ok('re-grant renews the same record', again.id === au.id && again.days_left < 190);
  await prisma.analystAuthorisation.update({ where: { id: au.id }, data: { validUntil: new Date(Date.now() - 864e5) } });
  ok('lapsed authorisation reads as expired and fails the gate', (await svc.listAuthorisations({ user_id: B.id })).data.find((x) => x.id === au.id)!.status === 'EXPIRED' && (await code(() => svc.assertAnalystAuthorised(B.id, method.id))) === 'ANALYST_NOT_AUTHORISED');
  ok('authorisation revoked', (await svc.revokeAuthorisation(au.id, sig, A.id)).status === 'REVOKED');
  ok('double revoke refused', (await code(() => svc.revokeAuthorisation(au.id, sig, A.id))) === 'ALREADY_REVOKED');

  // ── numbering under concurrency ──
  const many = await Promise.all(Array.from({ length: 8 }, (_, i) => svc.createRecipe({ name: `SMOKE concurrent ${i}`, instructions: 'n/a', shelf_life_days: 1 }, A.id)));
  many.forEach((m) => ids.recipe.push(m.id));
  ok('8 concurrent creates get 8 distinct numbers', new Set(many.map((m) => m.code)).size === 8, many.map((m) => m.code).join(','));

  const ov = await svc.getOverview();
  ok('overview returns counts', typeof ov.reagents.total === 'number' && typeof ov.columns.near_end_of_life === 'number');

  // ── clean up the SMOKE rows (business rows only; audit entries and signatures stay) ──
  // Also sweep rows left behind by an earlier run that crashed part-way.
  const smoke = { startsWith: 'SMOKE' };
  ids.reagent.push(...(await prisma.reagent.findMany({ where: { name: smoke }, select: { id: true } })).map((r) => r.id));
  ids.rs.push(...(await prisma.referenceStandard.findMany({ where: { name: smoke }, select: { id: true } })).map((r) => r.id));
  ids.ws.push(...(await prisma.workingStandard.findMany({ where: { name: smoke }, select: { id: true } })).map((r) => r.id));
  ids.recipe.push(...(await prisma.solutionRecipe.findMany({ where: { name: smoke }, select: { id: true } })).map((r) => r.id));
  ids.sol.push(...(await prisma.solution.findMany({ where: { recipeId: { in: ids.recipe } }, select: { id: true } })).map((r) => r.id));
  ids.col.push(...(await prisma.labColumn.findMany({ where: { serialNo: smoke }, select: { id: true } })).map((r) => r.id));
  await prismaBase.solution.deleteMany({ where: { id: { in: ids.sol } } });
  await prismaBase.workingStandard.deleteMany({ where: { id: { in: ids.ws } } });
  await prismaBase.referenceStandard.deleteMany({ where: { id: { in: ids.rs } } });
  await prismaBase.solutionRecipe.deleteMany({ where: { id: { in: ids.recipe } } });
  await prismaBase.reagent.deleteMany({ where: { id: { in: ids.reagent } } });
  await prismaBase.labColumn.deleteMany({ where: { id: { in: ids.col } } });
  await prismaBase.analystAuthorisation.deleteMany({ where: { id: { in: ids.auth } } });

  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
};
main().catch((e) => { console.error(e); process.exit(1); });
