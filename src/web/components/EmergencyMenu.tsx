import { useState } from 'react';
import { buildMessage, smsLink, telLink, whatsappLink, type Contact, type MessageKind } from '../../core/contacts';
import { emergencyFor, helplinesFor, silentCallFor, COUNTRY_OF } from '../../core/helplines';
import { nearestSafePlaces, safePlaceText, type SafePlace } from '../../core/ratings';
import { formatDistance } from '../format';
import { currentCity } from '../region';
import { SvgIcon } from './Icon';
import type { LngLat } from '../../core/types';
import { ContactsEditor } from './ContactsEditor';
import { Modal } from './Modal';

interface Props {
  contacts: Contact[];
  onContactsChange: (c: Contact[]) => void;
  onClose: () => void;
  /** Verzögerung in Sekunden: 0, 10 oder 30 */
  onFakeCall: (delaySec: number) => void;
  /** Sirene und blinkender Bildschirm */
  onAlarm: () => void;
  /** Während einer Begleitung: zuletzt bekannte Position */
  lastPosition?: { coords: LngLat; time: number } | null;
  /** gewählte Stadt ('wien', 'linz') für regionale Hilfsstellen */
  city?: string;
  /** eigene sichere Orte (aus Bewertungen) */
  safePlaces?: SafePlace[];
  /** Weg zu einem sicheren Ort planen (ab dem aktuellen Standort) */
  onGoTo?: (place: SafePlace, from: LngLat) => void;
}

/** Nächste eigene sichere Orte: Standort nur auf Knopfdruck, wird nicht gespeichert */
function SafePlaceFinder({ places, lastPosition, onGoTo }: { places: SafePlace[]; lastPosition?: { coords: LngLat; time: number } | null; onGoTo?: (place: SafePlace, from: LngLat) => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ from: LngLat; list: (SafePlace & { meters: number })[] } | 'nopos' | null>(null);
  if (!places.length)
    return <p className="muted">Noch keine sicheren Orte. Wenn du einen Ort bewertest und er sich sicher anfühlt, kannst du ihn als sicheren Ort markieren.</p>;
  const find = async () => {
    setBusy(true);
    const pos = lastPosition ?? (await currentPosition());
    setBusy(false);
    setResult(pos ? { from: pos.coords, list: nearestSafePlaces(places, pos.coords, 2000) } : 'nopos');
  };
  return (
    <>
      {result === null && (
        <button type="button" className="btn" onClick={find} disabled={busy}>
          {busy ? 'Standort wird gesucht …' : 'Sichere Orte in meiner Nähe zeigen'}
        </button>
      )}
      {result === 'nopos' && <p className="muted">Dein Standort ist gerade nicht verfügbar. Deine sicheren Orte siehst du auf der Karte.</p>}
      {result && result !== 'nopos' && result.list.length === 0 && <p className="muted">Im Umkreis von 2 km ist keiner deiner sicheren Orte.</p>}
      {result && result !== 'nopos' && result.list.length > 0 && (
        <ul className="helplines">
          {result.list.map((p) => (
            <li key={p.ids[0]}>
              <span>
                <b>{p.name || 'Sicherer Ort'}</b> · ca. {formatDistance(p.meters)} Luftlinie
              </span>
              <span className="muted">{safePlaceText(p)}</span>
              {onGoTo && (
                <button type="button" className="btn small" onClick={() => onGoTo(p, result.from)}>
                  Weg dorthin
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Standort einmalig abfragen (nur auf Knopfdruck, wird nicht gespeichert) */
export function currentPosition(): Promise<{ coords: LngLat; time: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation || !window.isSecureContext) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ coords: [p.coords.longitude, p.coords.latitude], time: Date.now() }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  });
}

export function ContactActions({ contact, kind, lastPosition, liveLink }: { contact: Contact; kind: MessageKind; lastPosition?: { coords: LngLat; time: number } | null; liveLink?: string | null }) {
  const [busy, setBusy] = useState(false);
  const send = async (via: 'sms' | 'whatsapp') => {
    setBusy(true);
    const pos = kind === 'arrived' ? null : (lastPosition ?? (await currentPosition()));
    setBusy(false);
    const body = buildMessage(kind, pos) + (liveLink && kind !== 'arrived' ? ` Live-Standort: ${liveLink}` : '');
    window.location.href = via === 'sms' ? smsLink(contact.phone, body) : whatsappLink(contact.phone, body);
  };
  return (
    <div className="contact-actions">
      <span className="contact-name">{contact.name}</span>
      <a className="btn small" href={telLink(contact.phone)}>
        Anrufen
      </a>
      <button type="button" className="btn small" onClick={() => send('sms')} disabled={busy}>
        SMS
      </button>
      <button type="button" className="btn small" onClick={() => send('whatsapp')} disabled={busy}>
        WhatsApp
      </button>
    </div>
  );
}

export function EmergencyButtons() {
  return (
    <div className="emergency-buttons">
      {emergencyFor(currentCity()).map((e) => (
        <a key={e.number} className="emergency-btn" href={`tel:${e.number}`}>
          <b>{e.number}</b>
          <span>{e.label}</span>
        </a>
      ))}
    </div>
  );
}

export function SilentCallHint() {
  const sc = silentCallFor(currentCity());
  if (!sc) return null;
  return (
    <div className="silent-call">
      <p>
        <b>Stiller Notruf:</b> {sc.text}
      </p>
      <p>
        <a href={sc.ios} target="_blank" rel="noreferrer">
          {sc.app} für iPhone
        </a>{' '}
        ·{' '}
        <a href={sc.android} target="_blank" rel="noreferrer">
          {sc.app} für Android
        </a>{' '}
        ·{' '}
        <a href={sc.info} target="_blank" rel="noreferrer">
          {sc.infoLabel}
        </a>
      </p>
    </div>
  );
}

/** Notfall-Menü: Notrufe, eigene Kontakte, Hilfsstellen, stiller Notruf, Fake-Anruf */
export function EmergencyMenu({ contacts, onContactsChange, onClose, onFakeCall, onAlarm, lastPosition, city = 'wien', safePlaces = [], onGoTo }: Props) {
  const [editContacts, setEditContacts] = useState(false);
  return (
    <Modal title="Hilfe & Notruf" onClose={onClose} variant="sos-modal">
      <section className="sos-section sos-emergency" aria-labelledby="sos-notruf">
        <h3 id="sos-notruf">Notruf</h3>
        <EmergencyButtons />
        <p className="fineprint">Der Anruf startet direkt über dein Telefon.{COUNTRY_OF[city] !== 'us' && ' 112 funktioniert auch ohne SIM-PIN.'}</p>
        <SilentCallHint />
      </section>

      <section className="sos-section" aria-labelledby="sos-sicher">
        <h3 id="sos-sicher">Sicherer Ort in der Nähe</h3>
        <SafePlaceFinder places={safePlaces} lastPosition={lastPosition} onGoTo={onGoTo} />
        <p className="fineprint">Deine eigenen sicheren Orte, nur auf diesem Gerät. Ob ein Ort gerade geöffnet hat, weiß Goodway nicht immer.</p>
      </section>

      <section className="sos-section" aria-labelledby="sos-reden">
        <h3 id="sos-reden">Hilfe und Reden</h3>
        <ul className="helplines">
          {helplinesFor(city).map((h) => (
            <li key={h.number}>
              <a className="helpline-call" href={`tel:${h.dial}`}>
                <b>{h.name}</b>
                <span className="helpline-number">{h.number}</span>
              </a>
              <span className="muted">
                <span className={`allday ${h.allDay ? 'yes' : 'no'}`}>{h.allDay ? '24 h' : 'nicht 24 h'}</span> {h.description} {h.allDay ? '' : `(${h.hours}) `}
                <a href={h.source} target="_blank" rel="noreferrer">
                  Quelle
                </a>
              </span>
            </li>
          ))}
        </ul>
        <p className="fineprint">{city === 'linz'
            ? 'Nummern für Oberösterreich geprüft im November 2026, die übrigen im Oktober 2026, jeweils auf offiziellen Seiten.'
            : COUNTRY_OF[city] === 'de'
              ? 'Nummern für Deutschland geprüft im November 2026 auf offiziellen Seiten.'
              : COUNTRY_OF[city] === 'ch'
                ? 'Nummern für die Schweiz geprüft im November 2026 auf offiziellen Seiten.'
                : COUNTRY_OF[city] === 'us'
                  ? 'Nummern für San Francisco geprüft im November 2026 auf sf.gov.'
              : 'Nummern geprüft im Oktober 2026 auf offiziellen Seiten. Ein eigenes Heimwegtelefon für Wien haben wir nicht gefunden.'}</p>
      </section>

      <section className="sos-section" aria-labelledby="sos-kontakte">
        <h3 id="sos-kontakte">Meine Kontakte</h3>
        {editContacts ? (
          <>
            <ContactsEditor contacts={contacts} onChange={onContactsChange} />
            <button type="button" className="link-btn" onClick={() => setEditContacts(false)}>
              Fertig
            </button>
          </>
        ) : (
          <>
            {contacts.length === 0 && <p className="muted">Noch keine Kontakte gespeichert.</p>}
            {contacts.map((c) => (
              <ContactActions key={c.id} contact={c} kind="location" lastPosition={lastPosition} />
            ))}
            <button type="button" className="link-btn" onClick={() => setEditContacts(true)}>
              {contacts.length ? 'Kontakte bearbeiten' : '+ Kontakt anlegen'}
            </button>
            <p className="fineprint">SMS und WhatsApp öffnen eine fertige Nachricht mit deinem aktuellen Standort (nie deiner Heimadresse). Du schickst sie selbst ab.</p>
          </>
        )}
      </section>

      <section className="sos-section" aria-labelledby="sos-fake">
        <h3 id="sos-fake">Fake-Anruf</h3>
        <div className="tp-row">
          {[0, 10, 30].map((d) => (
            <button key={d} type="button" className="chip" onClick={() => onFakeCall(d)}>
              📞 {d === 0 ? 'Sofort' : `in ${d} s`}
            </button>
          ))}
        </div>
        <p className="fineprint">Dein Telefon klingelt laut, eine Stimme redet mit dir. Gut, um beschäftigt zu wirken oder einfach Gesellschaft zu haben.</p>
      </section>

      <div className="sos-footer">
        <button type="button" className="alarm-btn" onClick={onAlarm}>
          <SvgIcon name="alarm" size={22} /> ALARM
          <small>sehr laute Sirene + blinkender Bildschirm</small>
        </button>
      </div>
    </Modal>
  );
}
