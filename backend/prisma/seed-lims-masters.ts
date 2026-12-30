/**
 * LIMS master lists for an Indian pharma site: units of measure, sampling points
 * and customers, so the dropdowns on Register Sample and the other lab forms
 * have something to choose from.
 *
 *   npm run db:seed:lims-masters             add what is missing
 *   npm run db:seed:lims-masters -- --remove take out the rows nothing uses
 *
 * It only adds: a code that already exists is left exactly as it is, so running
 * it twice adds nothing. The customers are made-up companies.
 */
import { prismaBase as prisma } from '../src/lib/prisma';

const UNITS: [code: string, name: string, symbol: string, kind: string][] = [
  ['PCT', 'Percent', '%', 'ratio'], ['PPM', 'Parts per million', 'ppm', 'concentration'],
  ['KG', 'Kilogram', 'kg', 'mass'], ['G', 'Gram', 'g', 'mass'], ['MG', 'Milligram', 'mg', 'mass'], ['MCG', 'Microgram', 'mcg', 'mass'],
  ['L', 'Litre', 'L', 'volume'], ['ML', 'Millilitre', 'mL', 'volume'],
  ['MGML', 'Milligram per millilitre', 'mg/mL', 'concentration'], ['MG5ML', 'Milligram per 5 mL', 'mg/5mL', 'concentration'], ['IU', 'International unit', 'IU', 'count'],
  ['CFU', 'Colony-forming units', 'CFU', 'count'], ['CFUML', 'Colony-forming units per mL', 'CFU/mL', 'concentration'], ['EUML', 'Endotoxin units per mL', 'EU/mL', 'concentration'],
  ['TAB', 'Tablets', 'tablets', 'count'], ['CAP', 'Capsules', 'capsules', 'count'], ['VIAL', 'Vials', 'vials', 'count'], ['AMP', 'Ampoules', 'ampoules', 'count'],
  ['BTL', 'Bottles', 'bottles', 'count'], ['STRIP', 'Strips', 'strips', 'count'], ['NOS', 'Numbers', 'nos', 'count'],
];
const POINTS: [code: string, name: string, area: string][] = [
  ['SPT-001', 'Production Line 1 — Compression', 'Production'], ['SPT-002', 'Purified Water Loop — User Point 3', 'Utilities'],
  ['SPT-003', 'Warehouse — Raw Material Quarantine', 'Warehouse'], ['SPT-004', 'Blending Suite — IPC Port', 'Production'],
  ['SPT-005', 'Granulation — Fluid Bed Dryer Discharge', 'Production'], ['SPT-006', 'Capsule Filling Line 1', 'Production'],
  ['SPT-007', 'Coating Suite — Pan 2', 'Production'], ['SPT-008', 'Blister Packing Line 1', 'Packing'],
  ['SPT-009', 'Vial Filling Room — Grade A Zone', 'Sterile manufacturing'], ['SPT-010', 'Water for Injection — Return Loop', 'Utilities'],
  ['SPT-011', 'Warehouse — Packaging Material Quarantine', 'Warehouse'], ['SPT-012', 'Finished Goods Store', 'Warehouse'],
];
const CUSTOMERS: [code: string, name: string, contactName: string, email: string, country: string][] = [
  ['CUST-001', 'MediPharm Distributors Ltd', 'Priya Nair', 'qa@medipharm.example', 'India'],
  ['CUST-002', 'GlobalRx Wholesale Inc', 'John Carter', 'quality@globalrx.example', 'USA'],
  ['CUST-003', 'Emirates Health Supplies', 'Aisha Rahman', 'intake@ehs.example', 'UAE'],
  ['CUST-004', 'Sahyadri Medical Stores Corporation', 'Rohan Kulkarni', 'quality@sahyadri-medical.example', 'India'],
  ['CUST-005', 'Deccan Hospital Supplies Pvt Ltd', 'Lakshmi Reddy', 'qa@deccan-hospital.example', 'India'],
  ['CUST-006', 'Narmada Healthcare Distributors', 'Harsh Patel', 'qc@narmada-healthcare.example', 'India'],
  ['CUST-007', 'Yamuna Lifecare Pvt Ltd', 'Neha Sharma', 'quality@yamuna-lifecare.example', 'India'],
  ['CUST-008', 'Savanna Medical Importers', 'Grace Wanjiru', 'quality@savanna-medical.example', 'Kenya'],
];

async function main() {
  if (process.argv.includes('--remove')) {
    const [customers, points, units] = await prisma.$transaction([
      prisma.customer.deleteMany({ where: { code: { in: CUSTOMERS.map((c) => c[0]) }, createdById: null, samples: { none: {} }, coas: { none: {} }, coaTemplates: { none: {} } } }),
      prisma.samplingPoint.deleteMany({ where: { code: { in: POINTS.map((p) => p[0]) }, createdById: null, samples: { none: {} } } }),
      prisma.unitOfMeasure.deleteMany({ where: { code: { in: UNITS.map((u) => u[0]) } } }),
    ]);
    console.log(`Removed ${units.count} units, ${points.count} sampling points, ${customers.count} customers.`);
    return;
  }
  const [units, points, customers] = await prisma.$transaction([
    prisma.unitOfMeasure.createMany({ skipDuplicates: true, data: UNITS.map(([code, name, symbol, kind]) => ({ code, name, symbol, kind })) }),
    prisma.samplingPoint.createMany({ skipDuplicates: true, data: POINTS.map(([code, name, area]) => ({ code, name, area })) }),
    prisma.customer.createMany({ skipDuplicates: true, data: CUSTOMERS.map(([code, name, contactName, email, country]) => ({ code, name, contactName, email, country })) }),
  ]);
  console.log(`Added ${units.count} units, ${points.count} sampling points, ${customers.count} customers.`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
