import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Planner } from '../planner';
import { edgeKey, matchesTime, nearestSafePlaces, newRating, safePlaces, safePlaceText, timeFilterFor, type Rating } from '../ratings';
import { toShared } from '../sharedRatings';

const load = async <T,>(file: string): Promise<T> => JSON.parse(readFileSync(`public/data/${file}`, 'utf8')) as T;

describe('Zeitfenster', () => {
  it('Samstag 2 Uhr passt zu Freitag 23 Uhr (gleiche Wochenend-Nacht)', () => {
    const f = timeFilterFor(new Date('2026-11-07T02:00:00'), 3);
    expect(matchesTime({ weekday: 5, hour: 23 }, f)).toBe(true);
  });
  it('Dienstagnacht passt nicht zu Samstagnacht', () => {
    const f = timeFilterFor(new Date('2026-11-07T02:00:00'), 3);
    expect(matchesTime({ weekday: 2, hour: 2 }, f)).toBe(false);
  });
  it('Uhrzeit außerhalb des Fensters passt nicht', () => {
    const f = timeFilterFor(new Date('2026-11-06T23:00:00'), 2);
    expect(matchesTime({ weekday: 5, hour: 15 }, f)).toBe(false);
  });
});

describe('Bewertungen im Routing', () => {
  it('schlechte Bewertungen auf der schnellsten Route verschieben die sicherste Route', async () => {
    const planner = await Planner.create(load);
    const night = new Date('2026-11-06T23:30:00+01:00');
    const from: [number, number] = [16.3375, 48.1967];
    const to: [number, number] = [16.3478, 48.2105];
    const before = (await planner.plan(from, to, night))!;
    // die mittleren Wegstücke der bisher sichersten Route schlecht bewerten
    const route = before.safest;
    const g = planner.graph;
    const mids = route.coords.slice(Math.floor(route.coords.length * 0.3), Math.floor(route.coords.length * 0.7));
    const ratings = [];
    for (const c of mids.filter((_, i) => i % 3 === 0)) {
      const hit = g.nearestEdge(c, 5);
      if (hit)
        ratings.push(
          newRating({ target: { type: 'edge', key: edgeKey(g, hit.edge), name: hit.edge.name }, coords: c, score: 1, weekday: 5, hour: 23, reasons: ['uneasy'], note: '' }),
        );
    }
    expect(ratings.length).toBeGreaterThan(3);
    const after = (await planner.plan(from, to, night, { ratings }))!;
    const shared = after.safest.coords.filter((c) => mids.some((m) => m[0] === c[0] && m[1] === c[1])).length;
    expect(shared).toBeLessThan(mids.length * 0.5);
    expect(after.safest.classes.bad).toBeLessThan(0.2);
  });
});

describe('Sichere Orte', () => {
  const base: Pick<Rating, 'weekday' | 'hour' | 'reasons' | 'note'> = { weekday: 5, hour: 23, reasons: [], note: '' };
  const mk = (over: Partial<Rating> & Pick<Rating, 'score' | 'coords'>, createdAt: string): Rating => ({
    id: createdAt,
    version: 1,
    target: { type: 'place', name: 'Bar Beispiel' },
    ...base,
    createdAt,
    ...over,
  });
  const bar: [number, number] = [8.53, 47.37];
  const nearBar: [number, number] = [8.5301, 47.3701]; // ca. 13 m daneben

  it('fasst Bewertungen derselben Stelle zusammen und sammelt die Merkmale', () => {
    const list = safePlaces([
      mk({ score: 5, coords: bar, safeFor: ['queer'], helps: ['staff'] }, '2026-11-01'),
      mk({ score: 4, coords: nearBar, safeFor: ['flinta', 'queer'], helps: ['people'] }, '2026-11-02'),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].safeFor).toEqual(['queer', 'flinta']);
    expect(list[0].helps).toEqual(['staff', 'people']);
    expect(list[0].count).toBe(2);
    expect(safePlaceText(list[0])).toContain('Sicher für: queere Menschen, FLINTA*');
  });

  it('braucht mindestens „eher sicher“ und ein Merkmal; Wegstücke zählen nie', () => {
    expect(safePlaces([mk({ score: 3, coords: bar, safeFor: ['bipoc'] }, '2026-11-01')])).toHaveLength(0);
    expect(safePlaces([mk({ score: 5, coords: bar }, '2026-11-01')])).toHaveLength(0);
    expect(safePlaces([mk({ score: 5, coords: bar, safeFor: ['bipoc'], target: { type: 'edge', key: '1-2', name: 'Gasse' } }, '2026-11-01')])).toHaveLength(0);
  });

  it('eine spätere „unsicher“-Bewertung hebt den sicheren Ort auf', () => {
    const list = safePlaces([
      mk({ score: 5, coords: bar, safeFor: ['queer'] }, '2026-11-01'),
      mk({ score: 1, coords: nearBar, reasons: ['harassed'] }, '2026-11-20'),
    ]);
    expect(list).toHaveLength(0);
  });

  it('findet die nächsten sicheren Orte im Umkreis', () => {
    const list = safePlaces([
      mk({ score: 5, coords: bar, safeFor: ['queer'] }, '2026-11-01'),
      mk({ score: 5, coords: [8.56, 47.37], helps: ['awareness'], target: { type: 'place', name: 'Club weit weg' } }, '2026-11-02'),
    ]);
    const near = nearestSafePlaces(list, [8.531, 47.37], 1000);
    expect(near.map((p) => p.name)).toEqual(['Bar Beispiel']);
    expect(near[0].meters).toBeLessThan(100);
  });

  it('sichere Orte werden nicht geteilt', () => {
    const stop = mk({ score: 5, coords: bar, safeFor: ['flinta'], target: { type: 'stop', key: 'Haltestelle X', name: 'Haltestelle X' } }, '2026-11-01');
    const shared = toShared(stop, 'gerät-1');
    expect(shared && 'safeFor' in shared).toBe(false);
  });
});
