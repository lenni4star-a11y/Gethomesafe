import { useState } from 'react';
import { noteWarning } from '../../core/ratings';
import {
  GROUP_ORDER,
  isEmptyRating,
  statusTexts,
  VENUE_BAD,
  VENUE_GOOD,
  VENUE_GROUPS,
  VENUE_RULES,
  venueStatus,
  type BadReason,
  type GoodReason,
  type VenueGroup,
  type VenueRating,
  type VenueTally,
  type Verdict,
} from '../../core/venues';
import { VENUE_KIND_LABEL, type ShareState, type Venue } from '../venues';
import { Modal } from './Modal';

interface Props {
  venue: Venue;
  /** eigene Bewertung (falls schon bewertet) */
  own: VenueRating | null;
  /** Stimmen anderer und die eigene zusammen */
  tally: VenueTally;
  shareAvailable: boolean;
  shareState: ShareState;
  onSave: (r: VenueRating) => Promise<'saved' | 'shared' | 'share-failed'>;
  onDelete: () => void;
  onRoute: () => void;
  onClose: () => void;
}

const VERDICT_LABEL: Record<Verdict, string> = { yes: 'freundlich', no: 'nicht freundlich' };

/** Lokal ansehen und bewerten: freundlich zu LGBTQIA+, BIPoC, FLINTA*? */
export function VenueSheet({ venue, own, tally, shareAvailable, shareState, onSave, onDelete, onRoute, onClose }: Props) {
  const [editing, setEditing] = useState(!own);
  const [verdicts, setVerdicts] = useState<Partial<Record<VenueGroup, Verdict>>>(own?.verdicts ?? {});
  const [good, setGood] = useState<GoodReason[]>(own?.good ?? []);
  const [bad, setBad] = useState<BadReason[]>(own?.bad ?? []);
  const [note, setNote] = useState(own?.note ?? '');
  const [shared, setShared] = useState(own?.shared ?? true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const status = venueStatus(tally);
  const texts = statusTexts(status);
  const anyNo = GROUP_ORDER.some((g) => verdicts[g] === 'no');
  const warning = noteWarning(note);
  const draft = { verdicts, good, bad };
  const kind = VENUE_KIND_LABEL[venue.kind] ?? 'Lokal';
  const total = GROUP_ORDER.reduce((n, g) => Math.max(n, tally.groups[g].yes + tally.groups[g].no), 0);

  const toggle = <K extends string>(list: K[], k: K, on: boolean) => (on ? [...list, k] : list.filter((x) => x !== k));

  const save = async () => {
    setSaving(true);
    const r: VenueRating = {
      id: own?.id ?? crypto.randomUUID(),
      version: 1,
      key: venue.key,
      city: venue.city,
      name: venue.name,
      coords: venue.coords,
      verdicts,
      good,
      // Gründe für „nicht freundlich“ nur, wenn auch etwas als nicht freundlich gewählt ist
      bad: anyNo ? bad : [],
      note: note.trim(),
      shared: shareAvailable && shared,
      createdAt: new Date().toISOString(),
    };
    const res = await onSave(r);
    setSaving(false);
    if (res === 'share-failed') {
      setResult('Gespeichert, aber das Teilen hat gerade nicht geklappt. Versuch es später noch einmal.');
      return;
    }
    onClose();
  };

  return (
    <Modal title={venue.name} onClose={onClose}>
      <p className="muted venue-sub">
        {kind}
        {venue.address ? ` · ${venue.address}` : ''}
      </p>

      {(texts.haven || texts.warn) && (
        <div className="venue-status">
          {texts.haven && <p className="venue-badge haven">{texts.haven}</p>}
          {texts.warn && <p className="venue-badge warn">{texts.warn}</p>}
          {status.good.length > 0 && <p className="muted">Mehrfach genannt: {status.good.map((k) => VENUE_GOOD[k]).join(' · ')}</p>}
          {status.bad.length > 0 && <p className="muted">Mehrfach genannt: {status.bad.map((k) => VENUE_BAD[k]).join(' · ')}</p>}
        </div>
      )}
      {!texts.haven && !texts.warn && (
        <p className="muted">
          {total === 0
            ? 'Noch keine Bewertungen.'
            : `Noch zu wenige Bewertungen. Ein Zeichen erscheint ab ${VENUE_RULES.minDevices} Personen mit gleicher Einschätzung.`}
        </p>
      )}

      <button type="button" className="btn" onClick={onRoute}>
        Weg hierher planen
      </button>

      {!editing && own && (
        <div className="venue-own">
          <p>
            <b>Deine Bewertung:</b>{' '}
            {GROUP_ORDER.filter((g) => own.verdicts[g])
              .map((g) => `${VENUE_GROUPS[g]} ${VERDICT_LABEL[own.verdicts[g]!]}`)
              .join(' · ') || 'nur Hinweise'}
          </p>
          <div className="row-buttons">
            <button type="button" className="btn small" onClick={() => setEditing(true)}>
              Ändern
            </button>
            <button type="button" className="btn small danger" onClick={onDelete}>
              Löschen
            </button>
          </div>
        </div>
      )}

      {editing && (
        <>
          <h3 className="venue-h">Wie hast du das Lokal erlebt?</h3>
          <p className="fineprint">Nur antworten, wo du es einschätzen kannst. Es geht um das Lokal und das Personal, nicht um andere Gäste.</p>
          {GROUP_ORDER.map((g) => (
            <fieldset key={g} className="venue-group">
              <legend>{VENUE_GROUPS[g]}</legend>
              <div className="reason-chips" role="radiogroup" aria-label={`${VENUE_GROUPS[g]}-freundlich?`}>
                {(['yes', 'no'] as Verdict[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={verdicts[g] === v}
                    className={`chip ${verdicts[g] === v ? 'active' : ''} ${v === 'no' ? 'chip-no' : ''}`}
                    onClick={() => setVerdicts({ ...verdicts, [g]: verdicts[g] === v ? undefined : v })}
                  >
                    {VERDICT_LABEL[v]}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}

          <fieldset className="field reasons">
            <legend>Was gut war (optional)</legend>
            <div className="reason-chips">
              {(Object.keys(VENUE_GOOD) as GoodReason[]).map((k) => (
                <label key={k} className={`chip ${good.includes(k) ? 'active' : ''}`}>
                  <input type="checkbox" className="sr-only" checked={good.includes(k)} onChange={(e) => setGood(toggle(good, k, e.target.checked))} />
                  {VENUE_GOOD[k]}
                </label>
              ))}
            </div>
          </fieldset>

          {anyNo && (
            <fieldset className="field reasons">
              <legend>Was nicht gut war (optional)</legend>
              <div className="reason-chips">
                {(Object.keys(VENUE_BAD) as BadReason[]).map((k) => (
                  <label key={k} className={`chip ${bad.includes(k) ? 'active' : ''}`}>
                    <input type="checkbox" className="sr-only" checked={bad.includes(k)} onChange={(e) => setBad(toggle(bad, k, e.target.checked))} />
                    {VENUE_BAD[k]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <label className="field">
            <span>Notiz nur für dich (optional)</span>
            <textarea rows={2} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Barpersonal hat sofort geholfen" />
          </label>
          {warning && <p className="message">{warning}</p>}

          {shareAvailable ? (
            <label className="check-row">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              <span>
                <b>Anonym mit anderen teilen</b>
                <br />
                <span className="muted">Geteilt werden nur die Häkchen, nie deine Notiz, kein Name, keine Uhrzeit.</span>
              </span>
            </label>
          ) : (
            <p className="fineprint">Teilen mit anderen ist noch nicht eingerichtet. Deine Bewertung bleibt vorerst auf diesem Gerät.</p>
          )}
          {shareAvailable && shareState === 'error' && <p className="fineprint">Die Bewertungen anderer konnten gerade nicht geladen werden.</p>}
          {result && <p className="message">{result}</p>}

          <button type="button" className="btn primary big" disabled={saving || isEmptyRating(draft)} onClick={() => void save()}>
            {saving ? 'Wird gespeichert …' : 'Bewertung speichern'}
          </button>
        </>
      )}
    </Modal>
  );
}
