#!/usr/bin/env node
// Vendor-side licence tool. It is NOT part of the product a customer runs.
//
//   node tools/license-issuer/issue.mjs keygen --out <folder>
//       Creates the signing key pair. Do this once. Keep private.pem offline and
//       out of every repository; put public.pem into the product.
//
//   node tools/license-issuer/issue.mjs issue --key <private.pem> --customer "Acme Pharma" \
//        --deployment <deployment id from the customer's Modules and licence screen> \
//        --modules "qms,qms.capa,lims,lims.stability" | --all \
//        [--expires 2027-12-31] [--expire-module lims=2027-06-30] \
//        [--users 50] [--sites 2] [--grace 30] [--out licence.txt]
//
//   node tools/license-issuer/issue.mjs show <licence file>
//       Prints what a licence contains (does not verify it).
//
// A module name ending in "+" also licenses its sub-modules: "lims+" = lims and
// every lims.* module.
import { generateKeyPairSync, createPrivateKey, sign, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Keep in step with backend/src/lib/modules/registry.ts.
// The module keys come from the application's registry, so a module added there
// is licensable without editing this tool. The list below is only the fallback
// for running the tool outside the repository.
const FALLBACK_MODULES = ['qms', 'qms.capa', 'qms.change_control', 'qms.deviation', 'qms.custom', 'audit', 'dms', 'lms', 'lims', 'lims.stability', 'lims.monitoring', 'lims.batch_release', 'calibration', 'risk', 'supplier', 'complaint', 'recall', 'integration'];
const MODULES = (() => {
  try {
    const registry = readFileSync(new URL('../../backend/src/lib/modules/registry.ts', import.meta.url), 'utf8');
    const keys = [...registry.matchAll(/\bkey: '([a-z_.]+)'/g)].map((m) => m[1]);
    return keys.length ? keys : FALLBACK_MODULES;
  } catch { return FALLBACK_MODULES; }
})();

const [cmd, ...rest] = process.argv.slice(2);
const flags = {}; const multi = {}; const positional = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (!a.startsWith('--')) { positional.push(a); continue; }
  const name = a.slice(2);
  const value = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true;
  (multi[name] ??= []).push(value); flags[name] = value;
}
const fail = (msg) => { console.error(msg); process.exit(1); };
const endOfDay = (d) => { const x = new Date(`${d}T23:59:59.000Z`); if (Number.isNaN(+x)) fail(`Not a date: ${d} (use YYYY-MM-DD)`); return x.toISOString(); };

if (cmd === 'keygen') {
  const out = flags.out; if (typeof out !== 'string') fail('keygen needs --out <folder>');
  if (existsSync(join(out, 'private.pem'))) fail(`A private key already exists in ${out}. Refusing to overwrite it: licences already issued would stop verifying.`);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  writeFileSync(join(out, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(join(out, 'public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`Wrote ${join(out, 'private.pem')} (keep secret) and ${join(out, 'public.pem')}.`);
} else if (cmd === 'issue') {
  for (const need of ['key', 'customer', 'deployment']) if (typeof flags[need] !== 'string') fail(`issue needs --${need}`);
  let keys;
  if (flags.all) keys = MODULES;
  else {
    if (typeof flags.modules !== 'string') fail('issue needs --modules "a,b,c" or --all');
    keys = [...new Set(flags.modules.split(',').map((s) => s.trim()).filter(Boolean).flatMap((k) => (k.endsWith('+') ? MODULES.filter((m) => m === k.slice(0, -1) || m.startsWith(`${k.slice(0, -1)}.`)) : [k])))];
    const unknown = keys.filter((k) => !MODULES.includes(k));
    if (unknown.length) fail(`Unknown module(s): ${unknown.join(', ')}\nKnown: ${MODULES.join(', ')}`);
    const orphan = keys.filter((k) => k.includes('.') && !keys.includes(k.split('.')[0]));
    if (orphan.length) fail(`Sub-module(s) without their parent module: ${orphan.join(', ')}`);
  }
  const base = typeof flags.expires === 'string' ? endOfDay(flags.expires) : null;
  const modules = Object.fromEntries(keys.map((k) => [k, { expires_at: base }]));
  for (const pair of multi['expire-module'] ?? []) {
    const [k, d] = String(pair).split('=');
    if (!modules[k]) fail(`--expire-module names a module that is not being licensed: ${k}`);
    modules[k] = { expires_at: endOfDay(d) };
  }
  const int = (name) => { if (flags[name] === undefined) return null; const n = Number(flags[name]); if (!Number.isInteger(n) || n <= 0) fail(`--${name} must be a positive whole number`); return n; };
  const payload = {
    v: 1, licence_id: randomUUID(), customer: flags.customer, deployment_id: flags.deployment, issued_at: new Date().toISOString(),
    modules, limits: { named_users: int('users'), sites: int('sites') }, grace_days: flags.grace === undefined ? 30 : Number(flags.grace),
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = sign(null, Buffer.from(body, 'utf8'), createPrivateKey(readFileSync(flags.key))).toString('base64url');
  const text = `QKL1.${body}.${signature}`;
  if (typeof flags.out === 'string') { writeFileSync(flags.out, `${text}\n`); console.log(`Licence ${payload.licence_id} written to ${flags.out}`); }
  else console.log(text);
  console.error(JSON.stringify(payload, null, 2));
} else if (cmd === 'show') {
  const file = positional[0]; if (!file) fail('show needs a licence file');
  const parts = readFileSync(file, 'utf8').trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'QKL1') fail('Not a licence file.');
  console.log(JSON.stringify(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')), null, 2));
} else {
  fail('Usage: issue.mjs keygen | issue | show   (see the comments at the top of this file)');
}
