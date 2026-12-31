import { useState } from 'react';
import { noteWarning, REASONS, SAFE_FOR, SAFE_HELPS, SCORE_LABELS, type Rating, type RatingTarget, type Reason, type SafeFor, type SafeHelp } from '../../core/ratings';
import type { LngLat } from '../../core/types';
import { Modal } from './Modal';

interface Props {
  target: RatingTarget;
  coords: LngLat;
  /** Vorschlag für Wochentag/Uhrzeit (z. B. gewählte Losgeh-Zeit), sonst jetzt */
  when?: Date;
  /** passendes Straßenfoto (aus der Straßenansicht) */
  photo?: { id: string; url: string } | null;
  onSave: (r: Omit<Rating, 'id' | 'version' | 'createdAt'>) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const FACES = ['', '😟', '🙁', '😐', '🙂', '😌'];

const TARGET_LABEL: Record<RatingTarget['type'], string> = { edge: 'Wegstück', stop: 'Haltestelle', place: 'Ort' };

/** Abschnitt, Ort oder Station bewerten */
export function RatingForm({ target, coords, when, photo, onSave, onClose }: Props) {
  const start = when ?? new Date();
  const [score, setScore] = useState<Rating['score'] | null>(null);
  const [weekday, setWeekday] = useState(start.getDay());
  const [hour, setHour] = useState(start.getHours());
  const [reasons, setReasons] = useState<Reason[]>([]);
  const [note, setNote] = useState('');
  const [safeFor, setSafeFor] = useState<SafeFor[]>([]);
  const [helps, setHelps] = useState<SafeHelp[]>([]);
  const warning = noteWarning(note);
  // „Sicherer Ort“ nur für Orte und Haltestellen und nur, wenn sich der Ort eher oder sehr sicher angefühlt hat
  const canBeSafe = target.type !== 'edge' && score !== null && score >= 4;
  const toggle = <T,>(list: T[], x: T, on: boolean) => (on ? [...list, x] : list.filter((y) => y !== x));

  return (
    <Modal title="Wie sicher hast du dich gefühlt?" onClose={onClose}>
      {photo && <img className="rating-photo" src={photo.url} alt="Straßenfoto der Stelle" />}
      <p className="muted">
        {TARGET_LABEL[target.type]}: <b>{target.name || 'ohne Namen'}</b>
      </p>

      <div className="score-row" role="radiogroup" aria-label="Sicherheitsgefühl von 1 bis 5">
        {([1, 2, 3, 4, 5] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={score === s} className={`score-btn ${score === s ? 'active' : ''}`} onClick={() => setScore(s)}>
            <span aria-hidden>{FACES[s]}</span>
            <b>{s}</b>
            <small>{SCORE_LABELS[s]}</small>
          </button>
        ))}
      </div>

      <div className="pin-row">
        <label className="field">
          <span>Wochentag</span>
          <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Uhrzeit</span>
          <select value={hour} onChange={(e) => setHour(Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {h}:00–{h}:59
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="field reasons">
        <legend>Was war los? (optional)</legend>
        <div className="reason-chips">
          {(Object.keys(REASONS) as Reason[]).map((r) => (
            <label key={r} className={`chip ${reasons.includes(r) ? 'active' : ''}`}>
              <input
                type="checkbox"
                className="sr-only"
                checked={reasons.includes(r)}
                onChange={(e) => setReasons(e.target.checked ? [...reasons, r] : reasons.filter((x) => x !== r))}
              />
              {REASONS[r]}
            </label>
          ))}
        </div>
      </fieldset>

      {canBeSafe && (
        <fieldset className="field reasons safe-place">
          <legend>Sicherer Ort? (optional)</legend>
          <p className="fineprint">Für wen fühlt sich dieser Ort sicher an?</p>
          <div className="reason-chips">
            {(Object.keys(SAFE_FOR) as SafeFor[]).map((f) => (
              <label key={f} className={`chip ${safeFor.includes(f) ? 'active' : ''}`}>
                <input type="checkbox" className="sr-only" checked={safeFor.includes(f)} onChange={(e) => setSafeFor(toggle(safeFor, f, e.target.checked))} />
                {SAFE_FOR[f]}
              </label>
            ))}
          </div>
          <p className="fineprint">Was macht ihn sicher?</p>
          <div className="reason-chips">
            {(Object.keys(SAFE_HELPS) as SafeHelp[]).map((h) => (
              <label key={h} className={`chip ${helps.includes(h) ? 'active' : ''}`}>
                <input type="checkbox" className="sr-only" checked={helps.includes(h)} onChange={(e) => setHelps(toggle(helps, h, e.target.checked))} />
                {SAFE_HELPS[h]}
              </label>
            ))}
          </div>
          <p className="fineprint">Sichere Orte erscheinen auf deiner Karte und im SOS-Menü. Goodway fragt nie, wer du bist. Diese Angaben bleiben auf deinem Gerät und werden nie geteilt.</p>
        </fieldset>
      )}

      <label className="field">
        <span>Notiz (optional)</span>
        <textarea rows={2} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Unterführung sehr dunkel, niemand unterwegs" />
      </label>
      {warning && <p className="message">{warning}</p>}
      <p className="fineprint">Beschreibe den Ort und die Situation, nicht Menschen. Deine Bewertung bleibt auf diesem Gerät.</p>

      <button
        type="button"
        className="btn primary big"
        disabled={score === null}
        onClick={() =>
          score &&
          onSave({
            target,
            coords,
            score,
            weekday,
            hour,
            reasons,
            note: note.trim(),
            ...(photo ? { photoId: photo.id } : {}),
            ...(canBeSafe && safeFor.length ? { safeFor } : {}),
            ...(canBeSafe && helps.length ? { helps } : {}),
          })
        }
      >
        Bewertung speichern
      </button>
    </Modal>
  );
}
