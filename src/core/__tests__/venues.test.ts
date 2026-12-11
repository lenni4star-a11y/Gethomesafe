import { describe, expect, it } from 'vitest';
import { addRating, emptyTally, isEmptyRating, statusTexts, tallyFromRow, toSharedVenue, venueKey, venueStatus, type VenueRating } from '../venues';

const rating = (v: VenueRating['verdicts'], good: VenueRating['good'] = [], bad: VenueRating['bad'] = []): VenueRating => ({
  id: 'x',
  version: 1,
  key: 'wien:cafe:16.3000,48.2000',
  city: 'wien',
  name: 'Café',
  coords: [16.3, 48.2],
  verdicts: v,
  good,
  bad,
  note: 'geheim',
  shared: true,
  createdAt: '2026-12-11T20:00:00Z',
});

describe('Lokale bewerten', () => {
  it('Schlüssel ist stabil und unabhängig von Schreibweise', () => {
    expect(venueKey('wien', 'Café Größe', [16.300001, 48.2])).toBe('wien:cafe-grosse:16.3000,48.2000');
    expect(venueKey('wien', 'café größe', [16.30004, 48.20001])).toBe(venueKey('wien', 'Café Größe', [16.3, 48.2]));
  });

  it('eine Person allein macht noch keinen Sicheren Hafen', () => {
    const t = addRating(emptyTally(), rating({ queer: 'yes' }));
    expect(venueStatus(t).overall).toBe('none');
  });

  it('ab zwei Personen: Sicherer Hafen', () => {
    const t = addRating(addRating(emptyTally(), rating({ queer: 'yes', flinta: 'yes' })), rating({ queer: 'yes', flinta: 'yes' }));
    const s = venueStatus(t);
    expect(s.overall).toBe('haven');
    expect(statusTexts(s).haven).toBe('Sicherer Hafen für LGBTQIA+ und FLINTA*');
  });

  it('kein Sicherer Hafen, wenn es fast so viele negative Stimmen gibt', () => {
    const t = emptyTally();
    t.groups.queer = { yes: 3, no: 2 };
    expect(venueStatus(t).groups.queer).toBe('none');
    t.groups.queer = { yes: 4, no: 2 };
    expect(venueStatus(t).groups.queer).toBe('haven');
  });

  it('Warnung erst ab zwei negativen Stimmen und mehr negativ als positiv; hat Vorrang auf der Karte', () => {
    const t = emptyTally();
    t.groups.bipoc = { yes: 0, no: 1 };
    expect(venueStatus(t).overall).toBe('none');
    t.groups.bipoc = { yes: 1, no: 2 };
    t.groups.queer = { yes: 3, no: 0 };
    const s = venueStatus(t);
    expect(s.overall).toBe('warn');
    expect(statusTexts(s).warn).toBe('Mehrere Bewertungen: eher nicht BIPoC-freundlich');
    expect(statusTexts(s).haven).toBe('Sicherer Hafen für LGBTQIA+');
  });

  it('Gründe erst ab zwei Nennungen öffentlich', () => {
    const one = addRating(emptyTally(), rating({}, ['helps'], ['door']));
    expect(venueStatus(one).good).toEqual([]);
    const two = addRating(one, rating({}, ['helps', 'wait']));
    expect(venueStatus(two).good).toEqual(['helps']);
  });

  it('Teilen schickt nie die Notiz, den Namen oder die Uhrzeit', () => {
    const s = toSharedVenue(rating({ queer: 'yes' }, ['helps']));
    expect(JSON.stringify(s)).not.toContain('geheim');
    expect(s).toEqual({ key: 'wien:cafe:16.3000,48.2000', city: 'wien', verdicts: { queer: 'yes' }, good: ['helps'], bad: [] });
  });

  it('leere Bewertung wird erkannt', () => {
    expect(isEmptyRating(rating({}))).toBe(true);
    expect(isEmptyRating(rating({ flinta: 'no' }))).toBe(false);
  });

  it('Server-Zeile wird gelesen, unbekannte Gründe ignoriert', () => {
    const t = tallyFromRow({ venue_key: 'k', queer_yes: 2, queer_no: 0, bipoc_yes: 0, bipoc_no: 0, flinta_yes: 1, flinta_no: 0, good: { helps: 2, boese: 5 }, bad: null });
    expect(t.groups.queer.yes).toBe(2);
    expect(t.good).toEqual({ helps: 2 });
    expect(venueStatus(t).groups.queer).toBe('haven');
  });
});
