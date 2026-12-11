// Lokale bewerten: Lokal-Liste der Stadt (orte-<stadt>.json), Teilen über Supabase, Zustand für die App.
// Logik und Regeln: src/core/venues.ts. Server: supabase/venues.sql.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { distance } from '../core/geo';
import type { LngLat } from '../core/types';
import { addRating, isEmptyRating, tallyFromRow, toSharedVenue, venueKey, venueStatus, type VenueRating, type VenueStatus, type VenueSummaryRow, type VenueTally } from '../core/venues';
import { LIVE_AVAILABLE, rpc } from './liveShare';
import { load, save, useStored } from './storage';

/** Teilen möglich? (gleiches Supabase-Projekt wie der Live-Standort-Link) */
export const VENUE_SHARING_AVAILABLE = LIVE_AVAILABLE;

export const VENUE_KIND_LABEL: Record<string, string> = {
  nightclub: 'Club',
  bar: 'Bar',
  pub: 'Kneipe',
  biergarten: 'Biergarten',
  restaurant: 'Restaurant',
  cafe: 'Café',
  fast_food: 'Imbiss',
  ice_cream: 'Eis',
  cinema: 'Kino',
  theatre: 'Theater',
  arts_centre: 'Kulturort',
  events_venue: 'Veranstaltungsort',
  casino: 'Casino',
  hotel: 'Hotel',
  hostel: 'Hostel',
};

export interface Venue {
  key: string;
  city: string;
  name: string;
  kind: string;
  address: string;
  coords: LngLat;
}

type Row = [string, number, number, string, string];
const rowCache = new Map<string, Promise<Row[]>>();

/** Rohliste der Lokale einer Stadt (auch von der Suche „Wohin?“ genutzt) */
export function loadVenueRows(city: string): Promise<Row[]> {
  let p = rowCache.get(city);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/orte-${city}.json`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    rowCache.set(city, p);
  }
  return p;
}

const venueCache = new Map<string, Promise<Venue[]>>();
export function loadVenues(city: string): Promise<Venue[]> {
  let p = venueCache.get(city);
  if (!p) {
    p = loadVenueRows(city).then((rows) =>
      rows.map(([name, lon, lat, kind, address]) => ({ key: venueKey(city, name, [lon, lat]), city, name, kind, address, coords: [lon, lat] as LngLat })),
    );
    venueCache.set(city, p);
  }
  return p;
}

const norm = (s: string) => s.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/**
 * Welches Lokal wurde angetippt? Zuerst nach dem Namen, den die Grundkarte an der Stelle zeigt
 * (bis 80 m entfernt, die Lage in den Daten weicht etwas ab), sonst das nächste Lokal im Umkreis.
 */
export function findVenue(list: Venue[], p: LngLat, maxMeters: number, labelName?: string | null): Venue | null {
  if (labelName) {
    const n = norm(labelName);
    let best: Venue | null = null;
    let bestD = 80;
    for (const v of list) {
      if (norm(v.name) !== n) continue;
      const d = distance(p, v.coords);
      if (d < bestD) (best = v), (bestD = d);
    }
    if (best) return best;
  }
  let best: Venue | null = null;
  let bestD = maxMeters;
  for (const v of list) {
    const d = distance(p, v.coords);
    if (d < bestD) (best = v), (bestD = d);
  }
  return best;
}

// ---- Server ----

const DEVICE_KEY = 'venues.device';
let devicePromise: Promise<string> | null = null;

/** zufällige Geräte-Kennung, nur für „eine Stimme pro Gerät und Lokal“ (kein Account, nicht rückverfolgbar) */
function deviceId(): Promise<string> {
  devicePromise ??= load<string | null>(DEVICE_KEY, null).then(async (id) => {
    if (id) return id;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const fresh = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await save(DEVICE_KEY, fresh);
    return fresh;
  });
  return devicePromise;
}

const v2n = (v: 'yes' | 'no' | undefined) => (v === 'yes' ? 1 : v === 'no' ? -1 : 0);

async function putShared(r: VenueRating): Promise<boolean> {
  const s = toSharedVenue(r);
  return rpc<boolean>('venue_put', {
    p_device: await deviceId(),
    p_key: s.key,
    p_city: s.city,
    p_queer: v2n(s.verdicts.queer),
    p_bipoc: v2n(s.verdicts.bipoc),
    p_flinta: v2n(s.verdicts.flinta),
    p_good: s.good,
    p_bad: s.bad,
  });
}

async function deleteShared(key: string): Promise<void> {
  await rpc<boolean>('venue_delete', { p_device: await deviceId(), p_key: key });
}

/** Alle eigenen geteilten Bewertungen vom Server löschen (für „Alle meine Daten löschen“) */
export async function deleteAllShared(ratings: VenueRating[]): Promise<void> {
  if (!VENUE_SHARING_AVAILABLE) return;
  await Promise.all(ratings.filter((r) => r.shared).map((r) => deleteShared(r.key).catch(() => undefined)));
}

async function fetchSummaries(city: string): Promise<Map<string, VenueTally>> {
  const rows = await rpc<VenueSummaryRow[]>('venue_summary', { p_city: city, p_device: await deviceId() });
  return new Map(rows.map((r) => [r.venue_key, tallyFromRow(r)]));
}

// ---- Zustand für die App ----

export interface VenueMarker {
  key: string;
  name: string;
  coords: LngLat;
  status: 'haven' | 'warn' | 'mine';
}

export type ShareState = 'off' | 'loading' | 'ok' | 'error';

export function useVenues(city: string) {
  const [ratings, setRatings] = useStored<VenueRating[]>('venueRatings', []);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [others, setOthers] = useState<Map<string, VenueTally>>(new Map());
  const [shareState, setShareState] = useState<ShareState>(VENUE_SHARING_AVAILABLE ? 'loading' : 'off');

  useEffect(() => {
    let alive = true;
    void loadVenues(city).then((v) => alive && setVenues(v));
    return () => {
      alive = false;
    };
  }, [city]);

  const refresh = useCallback(() => {
    if (!VENUE_SHARING_AVAILABLE) return;
    setShareState('loading');
    fetchSummaries(city).then(
      (m) => (setOthers(m), setShareState('ok')),
      () => setShareState('error'),
    );
  }, [city]);

  useEffect(() => {
    setOthers(new Map());
    refresh();
  }, [refresh]);

  const mine = useMemo(() => new Map(ratings.map((r) => [r.key, r])), [ratings]);

  const tallyOf = useCallback((key: string) => addRating(others.get(key), mine.get(key)), [others, mine]);
  const statusOf = useCallback((key: string): VenueStatus => venueStatus(tallyOf(key)), [tallyOf]);

  /** Punkte für die Karte: nur Lokale aus den eigenen Daten (keine fremden Namen vom Server) */
  const markers = useMemo<VenueMarker[]>(() => {
    const out: VenueMarker[] = [];
    for (const v of venues) {
      const hasOthers = others.has(v.key);
      const own = mine.get(v.key);
      if (!hasOthers && !own) continue;
      const s = venueStatus(addRating(others.get(v.key), own)).overall;
      if (s !== 'none') out.push({ key: v.key, name: v.name, coords: v.coords, status: s });
      else if (own) out.push({ key: v.key, name: v.name, coords: v.coords, status: 'mine' });
    }
    return out;
  }, [venues, others, mine]);

  const saveRating = useCallback(
    async (r: VenueRating): Promise<'saved' | 'shared' | 'share-failed'> => {
      if (isEmptyRating(r)) {
        setRatings((rs) => rs.filter((x) => x.key !== r.key));
        return 'saved';
      }
      const prev = mine.get(r.key);
      setRatings((rs) => [...rs.filter((x) => x.key !== r.key), r]);
      if (!VENUE_SHARING_AVAILABLE) return 'saved';
      try {
        if (r.shared) {
          if (!(await putShared(r))) return 'share-failed';
          return 'shared';
        }
        if (prev?.shared) await deleteShared(r.key);
        return 'saved';
      } catch {
        return 'share-failed';
      }
    },
    [mine, setRatings],
  );

  const deleteRating = useCallback(
    async (key: string) => {
      const prev = mine.get(key);
      setRatings((rs) => rs.filter((x) => x.key !== key));
      if (prev?.shared && VENUE_SHARING_AVAILABLE) await deleteShared(key).catch(() => undefined);
    },
    [mine, setRatings],
  );

  const venueByKey = useCallback((key: string) => venues.find((v) => v.key === key) ?? null, [venues]);

  return { ratings, venues, mine, markers, shareState, refresh, tallyOf, statusOf, saveRating, deleteRating, venueByKey };
}
