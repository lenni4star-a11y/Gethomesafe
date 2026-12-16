// Baut den Öffi-Fahrplan für die App aus offenen GTFS-Daten:
//  - Wien: Wiener Linien Open Data (CC BY 4.0) → public/data/transit.json
//  - Berlin: VBB Verkehrsverbund Berlin-Brandenburg (CC BY 4.0) → public/data/transit-berlin.json
//
// Ergebnis je Stadt:
//  - Haltestellen im Gebiet (Name, Lage, ob gut beleuchtet)
//  - Linienverläufen („Mustern“): Haltestellenfolge, Fahrzeit ab erster Haltestelle
//  - Abfahrtszeiten je Tagestyp (Mo–Do, Fr, Sa, So/Feiertag), inkl. Nachtbetrieb (Zeiten über 24:00)
//
// Aufruf: npm run transit   (wird auch von „npm run data“ aufgerufen)
// Datenquelle: Wiener Linien Open Data (CC BY 4.0), https://www.wienerlinien.at/open-data

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data-raw');
const OUT = path.join(ROOT, 'public', 'data');
const REFRESH = process.argv.includes('--refresh');
const log = (...a) => console.log('[öffis]', ...a);

/**
 * Schweizer Fahrplanjahr: Es wechselt am Sonntag nach dem zweiten Samstag im Dezember
 * (z. B. 13.12.2026 → ab dann gilt „Fahrplan 2027“). So muss das Jahr nicht jedes Jahr von Hand geändert werden.
 */
export function swissTimetableYear(now = new Date()) {
  const y = now.getUTCFullYear();
  if (now.getUTCMonth() !== 11) return y;
  const dow = new Date(Date.UTC(y, 11, 1)).getUTCDay();
  const change = 1 + ((6 - dow + 7) % 7) + 7 + 1; // erster Samstag + 7 Tage + 1 Tag
  return now.getUTCDate() >= change ? y + 1 : y;
}

// Je Stadt: GTFS-Quelle, Datei, Leuchten (für „Haltestelle beleuchtet“), feste Feiertage (MMTT) zum Meiden der Beispieltage
const FEEDS = {
  wien: {
    url: 'https://www.wienerlinien.at/ogd_realtime/doku/ogd/gtfs/gtfs.zip',
    dir: 'gtfs',
    out: 'transit.json',
    source: 'Wiener Linien Open Data (CC BY 4.0)',
    lat: 48.2,
    lamps: () => JSON.parse(fs.readFileSync(path.join(RAW, 'leuchten.json'), 'utf8')).features.map((f) => f.geometry.coordinates),
    holidays: ['0101', '0106', '0501', '0815', '1026', '1101', '1208', '1224', '1225', '1226', '1231'],
  },
  berlin: {
    url: 'https://www.vbb.de/vbbgtfs',
    dir: 'gtfs-berlin',
    out: 'transit-berlin.json',
    source: 'VBB Verkehrsverbund Berlin-Brandenburg GmbH (CC BY 4.0)',
    lat: 52.5,
    lamps: () => JSON.parse(fs.readFileSync(path.join(RAW, 'berlin-leuchten.json'), 'utf8')),
    holidays: ['0101', '0308', '0501', '1003', '1031', '1224', '1225', '1226', '1231'],
  },
  zuerich: {
    // Fahrplan der ganzen Schweiz (opentransportdata.swiss / SKI+); wird auf Zürich zugeschnitten. Ersatz: Kopie bei der Mobility Database
    // Das Jahr in der Adresse wechselt von selbst mit dem Fahrplanwechsel (swissTimetableYear)
    url: `https://data.opentransportdata.swiss/dataset/timetable-${swissTimetableYear()}-gtfs2020/permalink`,
    fallback: 'https://files.mobilitydatabase.org/mdb-2898/latest.zip',
    dir: 'gtfs-zuerich',
    out: 'transit-zuerich.json',
    source: 'opentransportdata.swiss (SKI+), Fahrplan Schweiz',
    lat: 47.37,
    lamps: () => {
      const d = JSON.parse(fs.readFileSync(path.join(RAW, 'zuerich-leuchten.json'), 'utf8'));
      return d.features
        .map((f) => (f.geometry?.type === 'MultiPoint' ? f.geometry.coordinates[0] : f.geometry?.coordinates))
        .filter(Boolean)
        .map((c) => (c[0] > 40 && c[1] < 20 ? [c[1], c[0]] : [c[0], c[1]]));
    },
    holidays: ['0101', '0102', '0501', '0801', '1224', '1225', '1226', '1231'],
  },
  muenchen: {
    // MVV Gesamt-Soll-Fahrplandaten (CC BY 4.0); Ersatz: Kopie bei der Mobility Database
    url: 'https://www.mvv-muenchen.de/fileadmin/mediapool/developer/opendata/gesamt_gtfs.zip',
    fallback: 'https://www.mvv-muenchen.de/fileadmin/mediapool/02-Fahrplanauskunft/03-Downloads/openData/mvv_gtfs.zip',
    dir: 'gtfs-muenchen',
    out: 'transit-muenchen.json',
    source: 'Münchner Verkehrs- und Tarifverbund (MVV), CC BY 4.0',
    lat: 48.14,
    lamps: () => [],
    holidays: ['0101', '0106', '0501', '0815', '1003', '1101', '1224', '1225', '1226', '1231'],
  },
  koeln: {
    // Verkehrsverbund Rhein-Sieg (VRS) inkl. S-Bahn und Regionalzüge (CC BY 4.0)
    url: 'http://download.vrsinfo.de/gtfs/GTFS_VRS_mit_SPNV.zip',
    fallback: 'http://download.vrsinfo.de/gtfs/google_transit.zip',
    dir: 'gtfs-koeln',
    out: 'transit-koeln.json',
    source: 'Verkehrsverbund Rhein-Sieg (VRS), CC BY 4.0',
    lat: 50.94,
    lamps: () => [],
    holidays: ['0101', '0501', '1003', '1101', '1224', '1225', '1226', '1231'],
  },
  sanfrancisco: {
    // Muni (SFMTA), inkl. Owl-Nachtlinien; BART fährt nachts nicht
    url: 'https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip',
    fallback: 'https://gtfs.sfmta.com/transitdata/google_transit.zip',
    dir: 'gtfs-sanfrancisco',
    out: 'transit-sanfrancisco.json',
    source: 'San Francisco Municipal Transportation Agency (SFMTA), GTFS',
    lat: 37.76,
    lamps: () => [],
    holidays: ['0101', '0704', '1111', '1225'],
  },
  frankfurt: {
    // Fahrplan des Nahverkehrs in ganz Deutschland (DELFI e. V. über gtfs.de, CC BY 4.0), auf Frankfurt zugeschnitten
    url: 'https://download.gtfs.de/germany/nv_free/latest.zip',
    fallback: 'https://files.mobilitydatabase.org/mdb-1090/latest.zip',
    dir: 'gtfs-frankfurt',
    out: 'transit-frankfurt.json',
    source: 'DELFI e. V. / gtfs.de, Nahverkehr Deutschland, CC BY 4.0',
    lat: 50.11,
    lamps: () => [],
    holidays: ['0101', '0501', '1003', '1224', '1225', '1226', '1231'],
  },
};

// Linienfarben für Berlin (BVG/S-Bahn, von Hand gewählt, falls das GTFS keine Farbe liefert)
const BERLIN_COLORS = { U1: '7dad4c', U2: 'da421e', U3: '16683d', U4: 'f0d722', U5: '7e5330', U6: '8c6dab', U7: '528dba', U8: '224f86', U9: 'f3791d' };
function routeColor(city, name, type, gtfsColor) {
  if (city === 'zuerich') {
    if (gtfsColor && /^[0-9a-f]{6}$/i.test(gtfsColor) && !['ffffff', '000000'].includes(gtfsColor.toLowerCase())) return gtfsColor.toLowerCase();
    if (/^S\d/.test(name) || /^SN/.test(name)) return '1d1d1b';
    if (/^N/.test(name)) return '1c1f3a';
    if (type === 0 || type === 3) return '0f5aa6'; // Tram und Bus in Zürich-Blau
    return null;
  }
  if (city !== 'berlin') return city !== 'wien' && gtfsColor && /^[0-9a-f]{6}$/i.test(gtfsColor) && !['ffffff', '000000'].includes(gtfsColor.toLowerCase()) ? gtfsColor.toLowerCase() : null;
  if (BERLIN_COLORS[name]) return BERLIN_COLORS[name];
  if (gtfsColor && /^[0-9a-f]{6}$/i.test(gtfsColor) && gtfsColor.toLowerCase() !== 'ffffff') return gtfsColor.toLowerCase();
  if (/^S\d/.test(name)) return '008d4f';
  if (/^N/.test(name)) return '1c1f3a';
  if (type === 0) return 'be1414';
  if (type === 3) return 'a5027d';
  return null;
}

/** Erweiterte GTFS-Verkehrsmittel (z. B. VBB: 100 Zug, 400 U-Bahn, 700 Bus, 900 Tram) auf die einfachen Typen 0–7 abbilden */
function baseType(t) {
  if (t < 100) return t;
  if (t >= 100 && t < 200) return 2;
  if (t >= 400 && t < 500) return 1;
  if (t >= 700 && t < 900) return 3;
  if (t >= 900 && t < 1000) return 0;
  if (t >= 1000 && t < 1100) return 4;
  if (t >= 1300 && t < 1400) return 6;
  if (t >= 1400 && t < 1500) return 7;
  return 3;
}

let MX = 111320 * Math.cos((48.2 * Math.PI) / 180);
const MY = 110540;
const dist = (a, b) => Math.hypot((a[0] - b[0]) * MX, (a[1] - b[1]) * MY);

/** sehr einfacher CSV-Zerleger für die GTFS-Dateien (Werte in Anführungszeichen, keine Zeilenumbrüche in Feldern) */
function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ',' && !q) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

async function* readCsv(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let header = null;
  for await (const raw of rl) {
    const line = raw.replace(/^﻿/, '');
    if (!line) continue;
    const cols = splitCsv(line);
    if (!header) {
      header = cols;
      continue;
    }
    const row = {};
    header.forEach((h, i) => (row[h] = cols[i]));
    yield row;
  }
}

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

async function ensureGtfs(feed) {
  const dir = path.join(RAW, feed.dir);
  if (fs.existsSync(path.join(dir, 'stop_times.txt')) && !REFRESH) return dir;
  fs.mkdirSync(dir, { recursive: true });
  log('lade', feed.url);
  let res = await fetch(feed.url);
  if ((!res.ok || !/zip|octet/.test(res.headers.get('content-type') ?? '')) && feed.fallback) {
    log('  Ersatzquelle', feed.fallback);
    res = await fetch(feed.fallback);
  }
  if (!res.ok) throw new Error('GTFS-Download fehlgeschlagen: ' + res.status);
  const zip = path.join(RAW, feed.dir + '.zip');
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  const { execFileSync } = await import('node:child_process');
  execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  return dir;
}

function ymd(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

async function buildFeed(city, index) {
  const feed = FEEDS[city];
  MX = 111320 * Math.cos((feed.lat * Math.PI) / 180);
  log(`===== ${city} =====`);
  // Gebiet: alle Bezirke der Stadt aus dem Datenbau plus 500 m Rand
  const all = index.bezirke.filter((b) => (b.city ?? 'wien') === city).reduce((a, b) => [Math.min(a[0], b.bbox[0]), Math.min(a[1], b.bbox[1]), Math.max(a[2], b.bbox[2]), Math.max(a[3], b.bbox[3])], [180, 90, -180, -90]);
  const AREA = [all[0] - 500 / MX, all[1] - 500 / MY, all[2] + 500 / MX, all[3] + 500 / MY];
  const inArea = (lon, lat) => lon >= AREA[0] && lon <= AREA[2] && lat >= AREA[1] && lat <= AREA[3];

  const dir = await ensureGtfs(feed);

  // 1. Tagestypen: je ein typischer Tag in der Zukunft (Di für Mo–Do, Fr, Sa, So)
  const calendar = [];
  for await (const r of readCsv(path.join(dir, 'calendar.txt'))) calendar.push(r);
  const exceptions = new Map();
  for await (const r of readCsv(path.join(dir, 'calendar_dates.txt'))) {
    if (!exceptions.has(r.date)) exceptions.set(r.date, []);
    exceptions.get(r.date).push(r);
  }
  // Gültigkeit des Fahrplans: aus calendar.txt und, falls ein Verkehrsbetrieb nur calendar_dates.txt nutzt (z. B. Muni), aus den Einzeltagen
  const addDates = [...exceptions.entries()].filter(([, l]) => l.some((e) => e.exception_type === '1')).map(([d]) => d).sort();
  const feedEnd = [...calendar.map((r) => r.end_date), addDates[addDates.length - 1] ?? '0'].reduce((m, x) => (x > m ? x : m), '0');
  const feedStart = [...calendar.map((r) => r.start_date), addDates[0] ?? '99999999'].reduce((m, x) => (x < m ? x : m), '99999999');
  const DAYS = { mo: 2, fr: 5, sa: 6, so: 0 }; // Wochentag des Beispieltags (Di, Fr, Sa, So)
  const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const picked = {};
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  // beginnt der Fahrplan erst in der Zukunft, ab dem ersten gültigen Tag suchen
  if (feedStart !== '99999999' && feedStart > ymd(start)) start.setFullYear(+feedStart.slice(0, 4), +feedStart.slice(4, 6) - 1, +feedStart.slice(6, 8));
  // ist der Fahrplan schon abgelaufen, die letzte gültige Woche nehmen (besser als gar nichts)
  if (feedEnd !== '0' && feedEnd < ymd(start)) {
    start.setFullYear(+feedEnd.slice(0, 4), +feedEnd.slice(4, 6) - 1, +feedEnd.slice(6, 8) - 8);
    log('Achtung: Fahrplan abgelaufen, nehme die letzte gültige Woche');
  }
  log('Fahrplan gültig:', feedStart, 'bis', feedEnd);
  for (const [type, wd] of Object.entries(DAYS)) {
    const d = new Date(start);
    // nächster passender Tag, der kein (fester) Feiertag ist; die Tage um Weihnachten meiden
    const HOLIDAYS = feed.holidays;
    for (let i = 0; i < 60; i++) {
      if (d.getDay() === wd && !HOLIDAYS.includes(ymd(d).slice(4)) && ymd(d) <= feedEnd) break;
      d.setDate(d.getDate() + 1);
    }
    picked[type] = ymd(d);
  }
  const activeServices = {};
  for (const [type, date] of Object.entries(picked)) {
    const wd = WD[new Date(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8)).getDay()];
    const set = new Set(calendar.filter((c) => c.start_date <= date && date <= c.end_date && c[wd] === '1').map((c) => c.service_id));
    for (const e of exceptions.get(date) ?? []) {
      if (e.exception_type === '1') set.add(e.service_id);
      else set.delete(e.service_id);
    }
    activeServices[type] = set;
  }
  log('Beispieltage:', picked);

  // 2. Haltestellen im Gebiet, mit Beleuchtung (Leuchten der Stadt im Umkreis von 30 m)
  let lamps = [];
  try {
    lamps = feed.lamps();
  } catch {
    log('Keine Leuchtendaten gefunden: Haltestellen gelten als „Beleuchtung unbekannt“.');
  }
  const lampCell = new Map();
  for (const c of lamps) {
    if (!inArea(c[0], c[1])) continue;
    const k = `${Math.floor(c[0] / 0.0005)}:${Math.floor(c[1] / 0.0005)}`;
    if (!lampCell.has(k)) lampCell.set(k, []);
    lampCell.get(k).push(c);
  }
  const litNear = (c) => {
    const cx = Math.floor(c[0] / 0.0005);
    const cy = Math.floor(c[1] / 0.0005);
    let n = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const l of lampCell.get(`${cx + dx}:${cy + dy}`) ?? []) if (dist(l, c) <= 30) n++;
    return n;
  };
  const stopIdx = new Map();
  const stops = [];
  for await (const r of readCsv(path.join(dir, 'stops.txt'))) {
    const lon = +r.stop_lon;
    const lat = +r.stop_lat;
    if (!inArea(lon, lat)) continue;
    stopIdx.set(r.stop_id, stops.length);
    stops.push([r.stop_name, +lon.toFixed(5), +lat.toFixed(5), litNear([lon, lat]) >= 1 ? 1 : 0]);
  }
  log('Haltestellen (Steige) im Gebiet:', stops.length);

  // 3. Linien und Fahrten
  const routes = new Map();
  for await (const r of readCsv(path.join(dir, 'routes.txt'))) {
    const type = baseType(+r.route_type);
    routes.set(r.route_id, { name: r.route_short_name || r.route_long_name, type, color: routeColor(city, r.route_short_name, type, r.route_color) });
  }
  const tripInfo = new Map();
  const anyActive = new Set(Object.values(activeServices).flatMap((s) => [...s]));
  for await (const r of readCsv(path.join(dir, 'trips.txt'))) {
    if (!anyActive.has(r.service_id)) continue;
    tripInfo.set(r.trip_id, { route: r.route_id, service: r.service_id, headsign: r.trip_headsign });
  }
  log('Fahrten an den Beispieltagen:', tripInfo.size);

  // 4. Haltezeiten (sortiert nach Fahrt): Muster bilden
  const patterns = new Map(); // key -> { route, headsign, stops, offsets: number[][], deps: {type: number[]} }
  let cur = null;
  let curRows = [];
  const flush = () => {
    if (!cur || curRows.length < 2) return;
    const info = tripInfo.get(cur);
    curRows.sort((a, b) => a.seq - b.seq);
    const stopList = curRows.map((r) => r.stop);
    const key = `${info.route}|${info.headsign}|${stopList.join(',')}`;
    let p = patterns.get(key);
    if (!p) patterns.set(key, (p = { route: info.route, headsign: info.headsign, stops: stopList, offsetSum: new Array(stopList.length).fill(0), n: 0, deps: { mo: [], fr: [], sa: [], so: [] } }));
    const t0 = curRows[0].dep;
    curRows.forEach((r, i) => (p.offsetSum[i] += r.arr - t0));
    p.n++;
    for (const [type, set] of Object.entries(activeServices)) if (set.has(info.service)) p.deps[type].push(t0);
  };
  let rows = 0;
  for await (const r of readCsv(path.join(dir, 'stop_times.txt'))) {
    if (r.trip_id !== cur) {
      flush();
      cur = r.trip_id;
      curRows = [];
    }
    rows++;
    if (!tripInfo.has(r.trip_id)) continue;
    const s = stopIdx.get(r.stop_id);
    if (s === undefined) continue;
    curRows.push({ stop: s, seq: +r.stop_sequence, arr: toMin(r.arrival_time), dep: toMin(r.departure_time) });
    if (rows % 2_000_000 === 0) log(`  ${(rows / 1e6).toFixed(0)} Mio. Haltezeiten gelesen`);
  }
  flush();

  // 5. Ausgabe
  const routeList = [];
  const routeIdx = new Map();
  const out = [];
  for (const p of patterns.values()) {
    const total = Object.values(p.deps).reduce((s, d) => s + d.length, 0);
    if (!total) continue;
    const r = routes.get(p.route) ?? { name: '?', type: 3, color: null };
    const rk = `${r.name}|${r.type}`;
    if (!routeIdx.has(rk)) {
      routeIdx.set(rk, routeList.length);
      routeList.push(r.color ? [r.name, r.type, '#' + r.color] : [r.name, r.type]);
    }
    const deps = {};
    for (const [type, d] of Object.entries(p.deps)) deps[type] = [...new Set(d)].sort((a, b) => a - b);
    out.push({ r: routeIdx.get(rk), h: p.headsign, s: p.stops, o: p.offsetSum.map((v) => Math.round(v / p.n)), d: deps });
  }
  const transit = {
    generated: new Date().toISOString(),
    source: feed.source,
    days: picked,
    validUntil: feedEnd,
    stops,
    routes: routeList,
    patterns: out,
  };
  const json = JSON.stringify(transit);
  fs.writeFileSync(path.join(OUT, feed.out), json);
  log(`fertig: ${out.length} Linienverläufe, ${routeList.length} Linien, ${(json.length / 1e6).toFixed(1)} MB → public/data/${feed.out}`);
}

async function main() {
  const index = JSON.parse(fs.readFileSync(path.join(OUT, 'index.json'), 'utf8'));
  const cities = new Set(index.bezirke.map((b) => b.city ?? 'wien'));
  for (const city of Object.keys(FEEDS)) {
    if (!cities.has(city)) continue;
    try {
      await buildFeed(city, index);
      const c = index.cities?.find((x) => x.id === city);
      if (c) c.transit = true;
    } catch (e) {
      // Wien muss klappen; bei anderen Städten geht es notfalls ohne Fahrplan weiter
      if (city === 'wien') throw e;
      log(`Fahrplan für ${city} fehlgeschlagen, die App zeigt dort keine Öffi-Routen:`, e.message);
    }
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
