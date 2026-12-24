/** Service-level smoke test for the batch rules:  npx tsx scripts/smoke-batch.ts
 *  Creates a "SMOKE" product, supplier and batches and removes them at the end. */
import { prisma, prismaBase } from '../src/lib/prisma';
import { SMOKE_PASSWORD, SMOKE_USER_A, SMOKE_USER_B } from './smoke-env';
import * as svc from '../src/modules/batch/batch.service';
import * as products from '../src/modules/lims-master/product.service';
import { registerSample } from '../src/modules/sample/sample.service';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' -> ' + extra}`); };
const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'NO_ERROR'; } catch (e) { return ((e as { details?: { code?: string } }).details?.code) ?? (e as Error).message; }
};
const iso = (days: number) => new Date(Date.now() + days * 864e5).toISOString();

const main = async () => {
  const A = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_A }, select: { id: true } });
  const sig = { credential: SMOKE_PASSWORD, reason: 'Smoke test of the signed step' };
  const tag = `SMOKE-${Date.now()}`;
  const unit = await prismaBase.unitOfMeasure.create({ data: { code: tag, name: `${tag} unit`, symbol: 'smk' } });
  const rm = await products.createProduct({ name: `${tag} API`, markets: 'India, EU', material_type: 'RM', shelf_life_months: 24 }, A.id);
  const fp = await products.createProduct({ name: `${tag} Tablets`, markets: 'India', material_type: 'FP', shelf_life_months: 24 }, A.id);
  const supplier = await prismaBase.supplier.create({ data: { code: tag, name: `${tag} Supplier` } });
  const base = { batch_no: 'B-001', mfg_date: iso(-30), exp_date: iso(600), size: 100, unit: unit.code };

  ok('product carries the new material fields', rm.material_type === 'RM' && rm.shelf_life_months === 24);
  ok('unknown unit refused', (await code(() => svc.createBatch({ ...base, product_id: fp.id, unit: 'not-a-unit' }, A.id))) === 'UNIT_NOT_CONFIGURED');
  ok('expiry before manufacture refused', (await code(() => svc.createBatch({ ...base, product_id: fp.id, exp_date: iso(-40) }, A.id))) === 'EXPIRY_BEFORE_MFG');
  ok('manufacture in the future refused', (await code(() => svc.createBatch({ ...base, product_id: fp.id, mfg_date: iso(5) }, A.id))) === 'MFG_DATE_IN_FUTURE');
  ok('expiry beyond shelf life refused', (await code(() => svc.createBatch({ ...base, product_id: fp.id, exp_date: iso(900) }, A.id))) === 'EXPIRY_EXCEEDS_SHELF_LIFE');
  ok('retest outside mfg..exp refused', (await code(() => svc.createBatch({ ...base, product_id: fp.id, retest_date: iso(700) }, A.id))) === 'RETEST_OUT_OF_RANGE');
  ok("market not on the product refused", (await code(() => svc.createBatch({ ...base, product_id: fp.id, markets: 'USA' }, A.id))) === 'MARKET_NOT_ON_PRODUCT');
  ok('raw material without supplier refused', (await code(() => svc.createBatch({ ...base, product_id: rm.id }, A.id))) === 'VENDOR_REQUIRED');
  ok("raw material without manufacturer's batch refused", (await code(() => svc.createBatch({ ...base, product_id: rm.id, supplier_id: supplier.id }, A.id))) === 'MFR_BATCH_REQUIRED');

  const rmBatch = await svc.createBatch({ ...base, product_id: rm.id, supplier_id: supplier.id, mfr_batch_no: 'V-77', markets: 'EU' }, A.id);
  ok('batch starts in quarantine, stock in quality inspection', rmBatch.status === 'QUARANTINE' && rmBatch.stock_status === 'QUALITY_INSPECTION');
  ok('duplicate batch number for the product refused (case-insensitive)', (await code(() => svc.createBatch({ ...base, batch_no: 'b-001', product_id: rm.id, supplier_id: supplier.id, mfr_batch_no: 'V-78' }, A.id))) === 'DUPLICATE_BATCH');
  const fpBatch = await svc.createBatch({ ...base, product_id: fp.id, component_batch_ids: [rmBatch.id] }, A.id);
  ok('same batch number is allowed on another product; genealogy stored', fpBatch.components.length === 1 && fpBatch.components[0].id === rmBatch.id);
  ok('a finished batch cannot be a component', (await code(() => svc.createBatch({ ...base, batch_no: 'B-002', product_id: fp.id, component_batch_ids: [fpBatch.id] }, A.id))) === 'COMPONENT_IS_FINISHED_PRODUCT');

  ok('edit without signature refused', (await code(() => svc.updateBatch(fpBatch.id, { ...base, size: 120 }, A.id))) === 'SIGNATURE_REQUIRED');
  const edited = await svc.updateBatch(fpBatch.id, { ...base, size: 120, component_batch_ids: [rmBatch.id], ...sig }, A.id);
  ok('signed edit applied', edited.size === 120 && edited.components.length === 1);
  ok('material type locked once batches exist', (await code(() => products.updateProduct(fp.id, { name: `${tag} Tablets`, material_type: 'RM' }, A.id))) === 'MATERIAL_TYPE_LOCKED');
  ok('older product screens that omit the new fields do not wipe them', (await products.updateProduct(fp.id, { name: `${tag} Tablets`, markets: 'India' }, A.id)).material_type === 'FP');

  ok('sample against a batch of another product refused', (await code(() => registerSample({ product_name: 'x', product_id: rm.id, batch_id: fpBatch.id }, A.id))) === 'BATCH_PRODUCT_MISMATCH');
  const sample = await registerSample({ product_name: 'x', product_id: fp.id, batch_id: fpBatch.id, sample_type: 'Finished Product' }, A.id);
  ok('sample linked to the batch and carries its number', sample.batch_id === fpBatch.id && sample.batch_no === 'B-001');
  ok('first sample puts the batch under test', (await svc.getBatch(fpBatch.id)).status === 'UNDER_TEST' && (await svc.getBatch(fpBatch.id)).sample_count === 1);

  await prismaBase.batch.update({ where: { id: fpBatch.id }, data: { status: 'RELEASED' } });
  ok('released batch cannot be edited', (await code(() => svc.updateBatch(fpBatch.id, { ...base, size: 130, ...sig }, A.id))) === 'BATCH_DISPOSITIONED');
  ok('routine sample against a released batch refused', (await code(() => registerSample({ product_name: 'x', product_id: fp.id, batch_id: fpBatch.id, sample_type: 'Finished Product' }, A.id))) === 'BATCH_DISPOSITIONED');
  const followUp = await registerSample({ product_name: 'x', product_id: fp.id, batch_id: fpBatch.id, sample_type: 'Complaint' }, A.id);
  ok('complaint sample against a released batch allowed', followUp.batch_id === fpBatch.id);
  ok('list filters by status and search', (await svc.listBatches({ status: 'RELEASED', search: tag })).data.length === 1);

  // clean up
  await prismaBase.sample.deleteMany({ where: { id: { in: [sample.id, followUp.id] } } });
  await prismaBase.batch.deleteMany({ where: { id: { in: [fpBatch.id] } } });
  await prismaBase.batch.deleteMany({ where: { id: { in: [rmBatch.id] } } });
  await prismaBase.product.deleteMany({ where: { id: { in: [rm.id, fp.id] } } });
  await prismaBase.supplier.delete({ where: { id: supplier.id } });
  await prismaBase.unitOfMeasure.delete({ where: { id: unit.id } });

  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
};
main().catch((e) => { console.error(e); process.exit(1); });
