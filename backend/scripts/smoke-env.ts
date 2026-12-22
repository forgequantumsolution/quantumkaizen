/** Accounts the service checks sign with. Set them in the shell, never in a file that is committed:
 *    SMOKE_USER_A=<email of one user>  SMOKE_USER_B=<email of a second user>  SMOKE_PASSWORD=<their password>
 *  Two different people are needed because the checks cover second-person rules. */
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) { console.error(`Set ${name} before running this check (see scripts/smoke-env.ts).`); process.exit(2); }
  return v;
};
export const SMOKE_USER_A = need('SMOKE_USER_A');
export const SMOKE_USER_B = need('SMOKE_USER_B');
export const SMOKE_PASSWORD = need('SMOKE_PASSWORD');
