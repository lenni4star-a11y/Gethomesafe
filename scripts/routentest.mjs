// Routentest: viele zufällige Heimwege in allen Städten berechnen und mit einem unabhängigen
// Fußgänger-Routenplaner vergleichen (OSRM der FOSSGIS auf routing.openstreetmap.de, frei, ohne Account).
// Läuft im GitHub-Ablauf „Routentest“; Ergebnis: routentest/bericht.md und ergebnisse.json.
//
//   node --experimental-transform-types --no-warnings --import ./scripts/ts-register.mjs scripts/routentest.mjs [anzahl] [städte]
//
// Was geprüft wird:
// - Findet Goodway überhaupt einen Weg (tagsüber und Samstag 2:30 Uhr nachts)?
// - Ist unser schnellster Weg (tagsüber) ähnlich lang wie der von OSRM? Viel länger → uns fehlt vermutlich eine Verbindung;
//   viel kürzer → wir benutzen evtl. einen Weg, den es so nicht gibt (z. B. privat). Nachts weichen wir bewusst ab
//   (zugesperrte Parks), deshalb wird nachts nur gegen unseren eigenen Tagesweg verglichen.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const { Planner } = await import('../src/core/planner.ts');
const { distance, pointInRing } = await import('../src/core/geo.ts');

const N = Number(process.argv[2]) || 25;
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const OSRM = process.env.OSRM_URL ?? 'https://routing.openstreetmap.de/routed-foot/route/v1/driving';
const OUT = 'routentest';
mkdirSync(OUT, { recursive: true });

const load = async (p) => JSON.parse(readFileSync('public/data/' + p, 'utf8'));
const idx = await load('index.json');
// Ortszeit im Dezember: Europa UTC+1, San Francisco UTC−8
const OFFSET = { sanfrancisco: '-08:00' };
const at = (city, clock, day) => new Date(`2026-12-${day}T${clock}:00${OFFSET[city] ?? '+01:00'}`);

let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function osrm(a, b) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${OSRM}/${a[0]},${a[1]};${b[0]},${b[1]}?overview=false&steps=true`, {
        headers: { 'User-Agent': 'Goodway-Routentest/1.0 (+https://goodwayapp.com)' },
      });
      if (res.ok) {
        const j = await res.json();
        const route = j.code === 'Ok' ? j.routes?.[0] : null;
        if (!route) return null;
        // Fähren kennt Goodway nicht (fahren nachts meist auch nicht) → solche Vergleiche gesondert zählen
        const ferry = route.legs.some((l) => l.steps?.some((st) => st.mode === 'ferry'));
        return { distance: route.distance, ferry };
      }
    } catch {
      /* nochmal versuchen */
    }
    await sleep(3000);
  }
  return undefined; // Dienst nicht erreichbar
}

const osmLink = (a, b) => `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${a[1].toFixed(5)}%2C${a[0].toFixed(5)}%3B${b[1].toFixed(5)}%2C${b[0].toFixed(5)}`;
const med = (v) => (v.length ? [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)] : NaN);
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)} %` : '–');

const results = [];
const md = [];
const cities = idx.cities.map((c) => c.id).filter((c) => !ONLY || ONLY.includes(c));
for (const city of cities) {
  const districts = idx.bezirke.filter((b) => (b.city ?? 'wien') === city && !b.transit);
  const pick = () => {
    for (;;) {
      const d = districts[Math.floor(rnd() * districts.length)];
      const [x0, y0, x1, y1] = d.bbox;
      const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
      if (pointInRing(p, d.outline)) return p;
    }
  };
  const planner = await Planner.create(load);
  const rows = [];
  for (let i = 0; i < N; i++) {
    let a, b, air;
    do {
      a = pick();
      b = pick();
      air = distance(a, b);
    } while (air < 500 || air > 4000);
    const t = performance.now();
    const day = await planner.plan(a, b, at(city, '12:00', '19'), { parkAvoidance: 2, transit: false }).catch(() => null);
    const ms = performance.now() - t;
    const night = await planner.plan(a, b, at(city, '02:30', '19'), { parkAvoidance: 2, crimeData: true }).catch(() => null);
    const ref = await osrm(a, b);
    await sleep(1100); // höflich: höchstens etwa 1 Anfrage pro Sekunde
    rows.push({
      a, b, air,
      day: day ? Math.round(day.fastest.length) : null,
      night: night ? Math.round(night.safest.length) : null,
      nightScore: night?.safest.score ?? null,
      transit: night?.transit ? true : false,
      osrm: ref == null ? ref : Math.round(ref.distance),
      ferry: ref?.ferry ?? false,
      ms: Math.round(ms),
    });
  }
  const cmp = rows.filter((r) => r.day && r.osrm && !r.ferry);
  const ratios = cmp.map((r) => r.day / r.osrm);
  const longer = cmp.filter((r) => r.day > r.osrm * 1.25 + 150);
  const shorter = cmp.filter((r) => r.day < r.osrm * 0.8 - 150);
  const sum = {
    city,
    n: rows.length,
    dayFound: rows.filter((r) => r.day).length,
    nightFound: rows.filter((r) => r.night).length,
    osrmReached: rows.filter((r) => r.osrm !== undefined).length,
    ferry: rows.filter((r) => r.ferry).length,
    ratioMedian: med(ratios),
    longer: longer.length,
    shorter: shorter.length,
    nightDetourMedian: med(rows.filter((r) => r.day && r.night).map((r) => r.night / r.day - 1)),
    transit: rows.filter((r) => r.transit).length,
    msMedian: med(rows.map((r) => r.ms)),
  };
  results.push({ ...sum, rows });
  console.log(JSON.stringify(sum));
  md.push({ sum, longer, shorter, noRoute: rows.filter((r) => !r.day || !r.night) });
}

writeFileSync(`${OUT}/ergebnisse.json`, JSON.stringify({ when: new Date().toISOString(), osrm: OSRM, perCity: N, results }, null, 1));

const lines = [
  `# Routentest ${new Date().toISOString().slice(0, 10)}`,
  '',
  `${N} zufällige Wege je Stadt (500 m bis 4 km Luftlinie). Vergleich: schnellster Fußweg tagsüber gegen OSRM (Fußgänger, OpenStreetMap). Nachts (Sa 2:30) zählt der sicherste Weg.`,
  '',
  '| Stadt | Weg tags | Weg nachts | Länge im Vergleich zu OSRM (Median) | viel länger | viel kürzer | nachts länger als tags (Median) | Öffis nachts | OSRM mit Fähre | Rechenzeit |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...md.map(({ sum: s }) => `| ${s.city} | ${s.dayFound}/${s.n} | ${s.nightFound}/${s.n} | ${pct(s.ratioMedian)} | ${s.longer} | ${s.shorter} | ${pct(s.nightDetourMedian)} | ${s.transit}/${s.n} | ${s.ferry} | ${s.msMedian} ms |`),
  '',
  ...(md.some(({ sum: s }) => s.osrmReached < s.n) ? [`Hinweis: OSRM war nicht bei allen Wegen erreichbar (${md.map(({ sum: s }) => `${s.city} ${s.osrmReached}/${s.n}`).join(', ')}).`, ''] : []),
  '„viel länger“: unser Weg mehr als 25 % (und 150 m) länger als bei OSRM – uns fehlt vermutlich eine Verbindung. „viel kürzer“: unser Weg mehr als 20 % kürzer – wir benutzen evtl. einen Weg, den es so nicht gibt. Wege, bei denen OSRM eine Fähre nimmt, zählen nicht mit (Goodway kennt keine Fähren, nachts fahren sie meist nicht). Die Links öffnen den Vergleichsweg auf openstreetmap.org.',
  '',
];
for (const { sum, longer, shorter, noRoute } of md) {
  if (!longer.length && !shorter.length && !noRoute.length) continue;
  lines.push(`## ${sum.city}`, '');
  for (const r of longer) lines.push(`- viel länger: Goodway ${r.day} m, OSRM ${r.osrm} m – [ansehen](${osmLink(r.a, r.b)})`);
  for (const r of shorter) lines.push(`- viel kürzer: Goodway ${r.day} m, OSRM ${r.osrm} m – [ansehen](${osmLink(r.a, r.b)})`);
  for (const r of noRoute) lines.push(`- kein Weg (${r.day ? 'nachts' : 'tagsüber'}) – [ansehen](${osmLink(r.a, r.b)})`);
  lines.push('');
}
writeFileSync(`${OUT}/bericht.md`, lines.join('\n'));
console.log(lines.join('\n'));
