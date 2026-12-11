// Lokale bewerten: Ist ein Lokal freundlich zu LGBTQIA+, BIPoC und FLINTA*?
// Bewertet wird, wie das Lokal mit Gästen umgeht (Personal, Einlass, Eingreifen), nie andere Gäste
// oder Menschen vor Ort. Freitext bleibt immer nur auf dem eigenen Gerät; geteilt werden nur Häkchen.
//
// „Sicherer Hafen“: ab 2 verschiedenen Personen (Geräten) mit „freundlich“ und deutlich mehr positiven
// als negativen Stimmen. Warnung: ab 2 verschiedenen Personen mit „nicht freundlich“ und mehr negativen
// als positiven Stimmen. Entscheidung der Projektinhaber·in, Dezember 2026.

import type { LngLat } from './types';

export const VENUE_GROUPS = {
  queer: 'LGBTQIA+',
  bipoc: 'BIPoC',
  flinta: 'FLINTA*',
} as const;
export type VenueGroup = keyof typeof VENUE_GROUPS;
export const GROUP_ORDER: VenueGroup[] = ['queer', 'bipoc', 'flinta'];

export type Verdict = 'yes' | 'no';

/** Was das Lokal gut macht (nur Verhalten des Lokals) */
export const VENUE_GOOD = {
  helps: 'Personal hilft, wenn jemand belästigt wird',
  awareness: 'Awareness-Team oder feste Ansprechperson',
  wait: 'Man kann drinnen auf Taxi oder Öffi warten',
  allgender: 'All-Gender-WC',
} as const;
export type GoodReason = keyof typeof VENUE_GOOD;

/** Was schlecht lief (nur Verhalten des Lokals bzw. des Personals) */
export const VENUE_BAD = {
  ignored: 'Belästigung wurde ignoriert',
  staff: 'vom Personal abwertend behandelt',
  door: 'am Einlass abgewiesen',
} as const;
export type BadReason = keyof typeof VENUE_BAD;

export const VENUE_RULES = {
  /** so viele verschiedene Personen für „Sicherer Hafen“ bzw. eine Warnung */
  minDevices: 2,
  /** „Sicherer Hafen“ nur, wenn positive Stimmen mindestens so oft vorkommen wie negative × dieser Faktor */
  havenRatio: 2,
  /** Gründe erst ab so vielen Nennungen öffentlich zeigen (niemand soll einzeln erkennbar sein) */
  minReasonCount: 2,
  /** älter als das: zählt nicht mehr */
  maxAgeDays: 730,
};

/** Eigene Bewertung eines Lokals (eine pro Lokal und Gerät; neu bewerten ersetzt die alte) */
export interface VenueRating {
  id: string;
  version: 1;
  /** stabiler Schlüssel aus Stadt, Name und Lage (siehe venueKey) */
  key: string;
  city: string;
  name: string;
  coords: LngLat;
  verdicts: Partial<Record<VenueGroup, Verdict>>;
  good: GoodReason[];
  bad: BadReason[];
  /** bleibt nur auf diesem Gerät, wird nie geteilt */
  note: string;
  /** anonym mit anderen geteilt? */
  shared: boolean;
  createdAt: string;
}

/** Zusammengezählte Stimmen anderer (vom Server) bzw. inklusive der eigenen */
export interface VenueTally {
  groups: Record<VenueGroup, { yes: number; no: number }>;
  good: Partial<Record<GoodReason, number>>;
  bad: Partial<Record<BadReason, number>>;
}

export type GroupStatus = 'haven' | 'warn' | 'none';

export interface VenueStatus {
  groups: Record<VenueGroup, GroupStatus>;
  /** für die Karte: Warnung hat Vorrang, dann Sicherer Hafen */
  overall: GroupStatus;
  /** öffentlich gezeigte Gründe (nur ab minReasonCount Nennungen) */
  good: GoodReason[];
  bad: BadReason[];
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/** Stabiler Schlüssel: Stadt, Name und Lage auf ca. 10 m gerundet (ändert sich nur, wenn das Lokal umzieht oder umbenannt wird) */
export function venueKey(city: string, name: string, coords: LngLat): string {
  return `${city}:${slug(name) || 'ort'}:${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
}

export function emptyTally(): VenueTally {
  return { groups: { queer: { yes: 0, no: 0 }, bipoc: { yes: 0, no: 0 }, flinta: { yes: 0, no: 0 } }, good: {}, bad: {} };
}

/** Eigene Bewertung zu den Stimmen anderer dazuzählen (der Server liefert die eigene nie mit) */
export function addRating(t: VenueTally | null | undefined, r: Pick<VenueRating, 'verdicts' | 'good' | 'bad'> | null | undefined): VenueTally {
  const out = emptyTally();
  if (t) {
    for (const g of GROUP_ORDER) out.groups[g] = { ...t.groups[g] };
    out.good = { ...t.good };
    out.bad = { ...t.bad };
  }
  if (!r) return out;
  for (const g of GROUP_ORDER) {
    const v = r.verdicts[g];
    if (v) out.groups[g][v] += 1;
  }
  for (const k of r.good) out.good[k] = (out.good[k] ?? 0) + 1;
  for (const k of r.bad) out.bad[k] = (out.bad[k] ?? 0) + 1;
  return out;
}

export function groupStatus(c: { yes: number; no: number }): GroupStatus {
  if (c.no >= VENUE_RULES.minDevices && c.no > c.yes) return 'warn';
  if (c.yes >= VENUE_RULES.minDevices && c.yes >= c.no * VENUE_RULES.havenRatio) return 'haven';
  return 'none';
}

export function venueStatus(t: VenueTally): VenueStatus {
  const groups = { queer: groupStatus(t.groups.queer), bipoc: groupStatus(t.groups.bipoc), flinta: groupStatus(t.groups.flinta) };
  const list = Object.values(groups);
  const overall: GroupStatus = list.includes('warn') ? 'warn' : list.includes('haven') ? 'haven' : 'none';
  const pick = <K extends string>(m: Partial<Record<K, number>>, order: readonly K[]) => order.filter((k) => (m[k] ?? 0) >= VENUE_RULES.minReasonCount);
  return {
    groups,
    overall,
    good: pick(t.good, Object.keys(VENUE_GOOD) as GoodReason[]),
    bad: pick(t.bad, Object.keys(VENUE_BAD) as BadReason[]),
  };
}

const joinGroups = (gs: VenueGroup[]) => {
  const names = gs.map((g) => VENUE_GROUPS[g]);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
};

/** Kurztexte für Karte und Detailansicht (neutral, ohne Wertung von Menschen) */
export function statusTexts(s: VenueStatus): { haven: string | null; warn: string | null } {
  const havenGroups = GROUP_ORDER.filter((g) => s.groups[g] === 'haven');
  const warnGroups = GROUP_ORDER.filter((g) => s.groups[g] === 'warn');
  return {
    haven: havenGroups.length ? `Sicherer Hafen für ${joinGroups(havenGroups)}` : null,
    warn: warnGroups.length ? `Mehrere Bewertungen: eher nicht ${warnGroups.map((g) => `${VENUE_GROUPS[g]}-freundlich`).join(', ').replace(/, ([^,]*)$/, ' und $1')}` : null,
  };
}

/** Hat die Bewertung überhaupt einen Inhalt? (sonst nicht speichern) */
export function isEmptyRating(r: Pick<VenueRating, 'verdicts' | 'good' | 'bad'>): boolean {
  return !GROUP_ORDER.some((g) => r.verdicts[g]) && !r.good.length && !r.bad.length;
}

/** Was beim Teilen an den Server geht: nur Häkchen, keine Notiz, kein Name, keine Uhrzeit */
export interface SharedVenueRating {
  key: string;
  city: string;
  verdicts: Partial<Record<VenueGroup, Verdict>>;
  good: GoodReason[];
  bad: BadReason[];
}

export function toSharedVenue(r: VenueRating): SharedVenueRating {
  const verdicts: Partial<Record<VenueGroup, Verdict>> = {};
  for (const g of GROUP_ORDER) if (r.verdicts[g] === 'yes' || r.verdicts[g] === 'no') verdicts[g] = r.verdicts[g];
  return {
    key: r.key,
    city: r.city,
    verdicts,
    good: r.good.filter((k) => k in VENUE_GOOD),
    bad: r.bad.filter((k) => k in VENUE_BAD),
  };
}

/** Zeile vom Server (venue_summary) in eine Zählung umwandeln */
export interface VenueSummaryRow {
  venue_key: string;
  queer_yes: number;
  queer_no: number;
  bipoc_yes: number;
  bipoc_no: number;
  flinta_yes: number;
  flinta_no: number;
  good: Record<string, number> | null;
  bad: Record<string, number> | null;
}

export function tallyFromRow(row: VenueSummaryRow): VenueTally {
  const t = emptyTally();
  for (const g of GROUP_ORDER) {
    t.groups[g] = { yes: Number(row[`${g}_yes`]) || 0, no: Number(row[`${g}_no`]) || 0 };
  }
  for (const [k, n] of Object.entries(row.good ?? {})) if (k in VENUE_GOOD) t.good[k as GoodReason] = Number(n) || 0;
  for (const [k, n] of Object.entries(row.bad ?? {})) if (k in VENUE_BAD) t.bad[k as BadReason] = Number(n) || 0;
  return t;
}
