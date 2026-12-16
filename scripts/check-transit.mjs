// Prüft nach dem Datenbau, ob ein Öffi-Fahrplan abgelaufen ist oder bald abläuft.
// Abgelaufen → Fehler (GitHub schickt dann eine Mail), bald ablaufend → nur Hinweis im Protokoll.
// Aufruf: node scripts/check-transit.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'public', 'data');
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const today = ymd(new Date());
const soon = ymd(new Date(Date.now() + 14 * 864e5));
const show = (s) => `${s.slice(6, 8)}.${s.slice(4, 6)}.${s.slice(0, 4)}`;

let expired = 0;
for (const f of fs.readdirSync(OUT).filter((n) => /^transit.*\.json$/.test(n)).sort()) {
  const { validUntil } = JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));
  if (!validUntil || validUntil === '0') continue;
  if (validUntil < today) {
    expired++;
    console.log(`::error::${f}: Fahrplan seit ${show(validUntil)} abgelaufen – die Quelle liefert noch keinen neuen.`);
  } else if (validUntil < soon) {
    console.log(`::warning::${f}: Fahrplan gilt nur noch bis ${show(validUntil)}.`);
  } else {
    console.log(`${f}: gültig bis ${show(validUntil)}`);
  }
}
if (expired) process.exit(1);
