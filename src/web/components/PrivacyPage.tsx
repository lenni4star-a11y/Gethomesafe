import { Modal } from './Modal';

interface Props {
  onClose: () => void;
  onDeleteAll?: () => void;
}

/** Datenschutz in einfacher Sprache */
export function PrivacyPage({ onClose, onDeleteAll }: Props) {
  return (
    <Modal title="Datenschutz" onClose={onClose}>
      <div className="privacy">
        <p>
          <b>Kurz gesagt:</b> Goodway hat keinen eigenen Server und keine Accounts. Alles, was du eingibst, bleibt auf deinem Handy.
        </p>

        <h3>Was auf deinem Handy gespeichert wird</h3>
        <ul>
          <li>Einstellungen (z. B. Kartenstil, Begleitmodus)</li>
          <li>Zuhause und Lieblingsorte</li>
          <li>Notfallkontakte (Name und Telefonnummer)</li>
          <li>Deine Bewertungen (von Wegen und Lokalen; Lokal-Bewertungen kannst du anonym teilen, siehe unten)</li>
          <li>
            Während einer Begleitung: Ziel, geplante Route, PIN (nur als unlesbarer Prüfwert) und <b>nur deine letzte Position</b>. Beim Beenden wird das alles
            gelöscht. Es gibt keinen Verlauf deiner Wege.
          </li>
        </ul>
        <p className="muted">Gespeichert wird im Browser-Speicher (IndexedDB) dieser Webseite. Andere Webseiten können darauf nicht zugreifen.</p>

        <h3>Wann dein Standort verwendet wird</h3>
        <ul>
          <li>Wenn du auf ◎ tippst (Start = mein Standort) – einmalig, nicht gespeichert.</li>
          <li>Während einer Begleitung – nur die letzte Position wird gespeichert und beim Ende gelöscht.</li>
          <li>Wenn du im SOS-Menü eine Nachricht vorbereitest – einmalig für diese Nachricht.</li>
          <li>Wenn du in der Begleitung einen <b>Live-Standort-Link</b> erstellst – nur bis zum Ende der Begleitung (siehe unten).</li>
        </ul>

        <h3>Welche Dienste die App aufruft</h3>
        <ul>
          <li>
            <b>GitHub Pages</b> (USA): liefert die App unter goodwayapp.com aus. Dabei wird wie bei jeder Webseite deine IP-Adresse verarbeitet.
          </li>
          <li>
            <b>OpenFreeMap</b>: Kartenbilder. Übertragen wird, welchen Kartenausschnitt du ansiehst.
          </li>
          <li>
            <b>Photon von komoot</b> (Deutschland): Adresssuche. Übertragen wird, was du ins Suchfeld tippst. Haltestellen sucht die App ohne diesen Dienst.
          </li>
          <li>
            <b>Mapillary</b> (gehört zu Meta): Straßenfotos. Übertragen wird der Bereich rund um die Route bzw. die Stelle, die du ansiehst.
          </li>
          <li>
            <b>Supabase</b> (Server in Frankfurt, EU) – nur wenn du einen Live-Standort-Link erstellst: Dein Standort wird schon auf deinem Handy verschlüsselt.
            Der Schlüssel steht nur im Link und kommt nie beim Server an – Supabase sieht nur unlesbaren Text. Beim Beenden der Begleitung wird der Eintrag
            gelöscht, spätestens 60 Minuten nach der letzten Aktualisierung verfällt er von selbst. Kein Ziel, kein Zuhause, keine Route, kein Name.
          </li>
          <li>
            <b>Supabase</b> – <b>Lokal-Bewertungen</b>: Die App lädt, wie andere Lokale der Stadt eingeschätzt haben (nur Zahlen je Lokal). Wenn du ein Lokal
            bewertest und „Anonym mit anderen teilen“ angehakt lässt, gehen nur deine Häkchen an den Server: welches Lokal, freundlich oder nicht freundlich je
            Gruppe, ausgewählte Gründe und das Datum (ohne Uhrzeit). Nie deine Notiz, dein Name, dein Standort oder eine Uhrzeit. Damit jedes Gerät nur eine
            Stimme hat, wird eine zufällige Geräte-Kennung mitgeschickt; der Server speichert davon nur einen unlesbaren Prüfwert. „Löschen“ bei einer
            Bewertung und „Alle meine Daten löschen“ entfernen sie auch vom Server. Nach zwei Jahren wird sie automatisch gelöscht.
          </li>
          <li>
            <b>Uber, Bolt, FreeNow, Lime, Voi</b> – nur wenn du unter „Taxi“ oder „Roller“ auf den Knopf tippst: Die App des Anbieters öffnet sich. An Uber
            wird dabei dein Ziel übergeben, außer es ist dein Zuhause. An die anderen geht nichts. Ohne Tippen wird nichts übertragen.
          </li>
          <li>
            <b>Spracherkennung</b> (nur wenn du im Anruf mit „gut“ / „nicht gut“ antwortest): In Chrome wird die Aufnahme dafür an Google geschickt. Die Knöpfe
            funktionieren ohne.
          </li>
        </ul>
        <p className="muted">Deine Heimadresse, Kontakte und Bewertungen werden an keinen dieser Dienste geschickt.</p>

        <h3>Was an deine Notfallkontakte geht</h3>
        <p>
          Nur wenn du es auslöst: eine vorbereitete SMS oder WhatsApp mit deinem <b>aktuellen Standort</b> (Link zur Karte). Nie deine Heimadresse. Absenden musst
          du selbst – die App verschickt nichts heimlich. Bei WhatsApp gelten die Regeln von WhatsApp.
        </p>
        <p>
          <b>Live-Standort-Link:</b> Wer den Link hat, sieht deinen aktuellen Standort, solange die Begleitung läuft – sonst nichts. Schick ihn nur an Menschen,
          denen du vertraust. Mit „Teilen beenden“ oder dem Ende der Begleitung ist er sofort ungültig.
        </p>

        <h3>Wie du alles löschst</h3>
        <ul>
          <li>Einzeln: Zuhause, Kontakte und Bewertungen lassen sich in der App löschen.</li>
          <li>Alles auf einmal: ⚙ Einstellungen → „Alle meine Daten löschen“.</li>
          <li>Oder: In den Browser-Einstellungen die Website-Daten von goodwayapp.com löschen.</li>
        </ul>
        {onDeleteAll && (
          <button type="button" className="btn danger" onClick={onDeleteAll}>
            Alle meine Daten löschen
          </button>
        )}

        <h3>Datenquellen</h3>
        <p className="muted">
          Kartendaten © OpenStreetMap-Mitwirkende (ODbL). Stadt Wien – data.wien.gv.at (CC BY 4.0). Stadt Linz – data.linz.gv.at (CC BY 4.0, Bezirksgrenzen). Geoportal Berlin (Datenlizenz Deutschland – Zero 2.0, Ortsteile und Leuchten). VBB-Fahrplan (CC BY 4.0). Öffi-Fahrplan: Wiener Linien Open Data (CC BY 4.0), in der App gespeichert – für Öffi-Vorschläge wird kein Dienst aufgerufen. Straßenfotos © Mapillary-Mitwirkende (CC BY-SA 4.0).
        </p>
        <p className="fineprint">Prototyp, Stand November 2026. Fragen und Hinweise bitte an die Projektverantwortlichen.</p>
      </div>
    </Modal>
  );
}
