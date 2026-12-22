// Erlaubt Node, die TypeScript-Dateien aus src/core direkt zu laden (Importe ohne Endung → .ts).
// Benutzt von scripts/routentest.mjs:  node --experimental-transform-types --import ./scripts/ts-register.mjs …
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function resolve(spec, ctx, next) {
  if ((spec.startsWith('./') || spec.startsWith('../')) && !/\.\w+$/.test(spec) && ctx.parentURL) {
    const u = new URL(spec + '.ts', ctx.parentURL);
    if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true };
  }
  return next(spec, ctx);
}
