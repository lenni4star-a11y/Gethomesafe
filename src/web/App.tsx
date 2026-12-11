import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type PlanResult, type Planner } from '../core/planner';
import type { RouteMode } from '../core/routing';

/** gewählte Route: zu Fuß sicherste / schnellste oder mit Öffis */
export type Selection = RouteMode | 'transit';
import { DEFAULT_SETTINGS, withDefaults, type Settings } from '../core/settings';
import { isDark } from '../core/sun';
import { cityOf, type LngLat } from '../core/types';
import type { Contact } from '../core/contacts';
import { distance, remainingAlong } from '../core/geo';
import { WALK_SPEED } from '../core/routing';
import { edgeKey, matchesTime, newRating, SCORE_LABELS, timeFilterFor, WEEKDAY_SHORT, type Rating, type RatingTarget } from '../core/ratings';
import { RatingForm } from './components/RatingForm';
import { RatingsPanel, type RatingsView } from './components/RatingsPanel';
import { AlarmScreen } from './components/AlarmScreen';
import { CallScreen } from './components/CallScreen';
import { ContactActions, EmergencyMenu } from './components/EmergencyMenu';
import { EscortSettingsFields, EscortSetup } from './components/EscortSetup';
import { EscortView } from './components/EscortView';
import { HomeSettings } from './components/HomeSettings';
import { PinSettings } from './components/PinSettings';
import { ContactsEditor } from './components/ContactsEditor';
import { SoundCheck } from './components/SoundCheck';
import { triggerSilentAlarm } from './silentAlarm';
import { Onboarding } from './components/Onboarding';
import { PrivacyPage } from './components/PrivacyPage';
import { Modal } from './components/Modal';
import { MapView, type MapHandle, type MapHit } from './components/MapView';
import { VenueSheet } from './components/VenueSheet';
import { deleteAllShared, findVenue, useVenues, VENUE_SHARING_AVAILABLE, type Venue } from './venues';
import { PlaceInput } from './components/PlaceInput';
import { RouteDetails } from './components/RouteDetails';
import { SettingsPanel } from './components/SettingsPanel';
import { StreetPreview } from './components/StreetPreview';
import { StreetView } from './components/StreetView';
import { coverageTiles, mapillaryToken, type Photo } from './mapillary';
import { TimePicker } from './components/TimePicker';
import { getPlanner, getStops } from './data';
import { formatDistance, formatDuration, formatTime } from './format';
import type { Place } from './geocode';
import { clearAll, useStored } from './storage';
import { useEscort } from './useEscort';
import { useLiveShare } from './liveShare';
import { unlockAudio } from './signals';
import { Icon, LineBadge, Wordmark } from './components/Icon';
import { RouteOverview } from './components/RouteOverview';
import { FeelMeter, RidePanel, rideMinutes, ScooterPanel, scooterMinutes, type TravelMode } from './components/TravelModes';
import { emergencyText, mainEmergency } from '../core/helplines';
import { setCurrentCity } from './region';
import { getMapStyle, rememberCityCenter } from './mapStyle';

type Pick = 'start' | 'end' | 'rate' | 'home' | null;
type SheetState = 'collapsed' | 'half' | 'full';

export function App() {
  const [planner, setPlanner] = useState<Planner | null>(null);
  const [settings, setSettings] = useStored<Settings>('settings', DEFAULT_SETTINGS, withDefaults);
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [customTime, setCustomTime] = useState<Date | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [planTime, setPlanTime] = useState<Date>(new Date());
  const [selected, setSelected] = useState<Selection>('safest');
  /** Verkehrsmittel-Reiter wie in Karten-Apps; Standard: Öffis + zu Fuß */
  const [mode, setMode] = useState<TravelMode>('transit');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Pick>(null);
  const [flying, setFlying] = useState(false);
  const [photos, setPhotos] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  /** kleiner Dialog „Wo wohnst du?“ (statt der ganzen Einstellungen), danach direkt nach Hause */
  const [askHome, setAskHome] = useState(false);
  const pickHomeFromAsk = useRef(false);
  /** Routen-Menü: eingeklappt, halb oder ganz offen */
  const [sheet, setSheet] = useState<SheetState>('collapsed');
  const [escortCompact, setEscortCompact] = useState(true);
  const [showTime, setShowTime] = useState(false);
  const [contacts, setContacts] = useStored<Contact[]>('contacts', []);
  const [showSos, setShowSos] = useState(false);
  const [fakeCall, setFakeCall] = useState(false);
  const [fakeAt, setFakeAt] = useState<number | null>(null);
  const [alarm, setAlarm] = useState(false);
  const [showEscortSetup, setShowEscortSetup] = useState(false);
  const [arrived, setArrived] = useState<string[] | null>(null);
  const escort = useEscort();
  const live = useLiveShare(escort.lastPos, escort.session !== null);
  const [ratings, setRatings] = useStored<Rating[]>('ratings', []);
  const [ratingsView, setRatingsView] = useStored<RatingsView>('ratingsView', 'time');
  const [showRatings, setShowRatings] = useState(false);
  const [draft, setDraft] = useState<{ target: RatingTarget; coords: LngLat; photo?: Photo | null } | null>(null);
  /** Karte oder Straßenansicht */
  const [streetMode, setStreetMode] = useState(false);
  const [streetAt, setStreetAt] = useState<LngLat | null>(null);
  const [home, setHome] = useStored<Place | null>('home', null);
  const [favorites, setFavorites] = useStored<Place[]>('favorites', []);
  /** gewählte Stadt (Wien, Linz …): bestimmt Kartenausschnitt, Suche und regionale Hilfsstellen */
  // neuer Speicherschlüssel: alle starten einmal in Berlin (Schwerpunkt), danach gilt die eigene Wahl
  const [city, setCity] = useStored<string>('stadt', 'berlin');
  const [homePromptDone, setHomePromptDone] = useStored<boolean>('homePromptDone', false);
  const [onboardingDone, setOnboardingDone, onboardingLoaded] = useStored<boolean>('onboardingDone', false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const map = useRef<MapHandle>(null);

  useEffect(() => {
    getPlanner()
      .then(setPlanner)
      .catch(() => setMessage('Die Kartendaten konnten nicht geladen werden. Bitte Seite neu laden.'));
  }, []);

  const cities = useMemo(() => planner?.index.cities ?? [{ id: 'berlin', name: 'Berlin', transit: true, lamps: true, bbox: [13.09, 52.34, 13.76, 52.68] as [number, number, number, number] }], [planner]);
  const cityInfo = cities.find((c) => c.id === city) ?? cities[0];
  setCurrentCity(cityInfo.id);
  rememberCityCenter((cityInfo.bbox[1] + cityInfo.bbox[3]) / 2, (cityInfo.bbox[0] + cityInfo.bbox[2]) / 2);

  const bbox = useMemo<[number, number, number, number]>(() => {
    if (!planner) return [13.09, 52.34, 13.76, 52.68];
    const b = planner.index.bezirke.filter((x) => !x.transit && cityOf(x) === cityInfo.id);
    if (!b.length) return cityInfo.bbox;
    return [Math.min(...b.map((x) => x.bbox[0])), Math.min(...b.map((x) => x.bbox[1])), Math.max(...b.map((x) => x.bbox[2])), Math.max(...b.map((x) => x.bbox[3]))];
  }, [planner, cityInfo]);

  /** Stadt wechseln: Start und Ziel aus der anderen Stadt verwerfen */
  const changeCity = (id: string) => {
    if (id === city) return;
    setCity(id);
    setStart(null);
    setEnd(null);
    setPlan(null);
    setMessage(null);
  };

  // jede Minute neu rechnen, damit Lichter und Kartenstil bei Sonnenuntergang/-aufgang von selbst wechseln
  const [, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinuteTick((t) => t + 1), 60000);
    return () => clearInterval(id);
  }, []);
  const time = customTime ?? new Date();
  const cityLat = (cityInfo.bbox[1] + cityInfo.bbox[3]) / 2;
  const cityLon = (cityInfo.bbox[0] + cityInfo.bbox[2]) / 2;
  // Kartenstil „automatisch“: richtet sich nach der echten Uhrzeit in der gewählten Stadt (Wien ↔ San Francisco ohne Neuladen)
  const mapDark = getMapStyle() === 'auto' ? isDark(new Date(), cityLat, cityLon) : undefined;
  // hell/dunkel für die Mitte der gewählten Stadt (Berlin und Wien unterscheiden sich um bis zu eine halbe Stunde)
  const dark = isDark(time, (cityInfo.bbox[1] + cityInfo.bbox[3]) / 2, (cityInfo.bbox[0] + cityInfo.bbox[2]) / 2);

  // Licht-Ansicht: nachts zeigt die Karte, welche Wege laut Daten beleuchtet sind
  const showLights = dark && settings.nightLights !== false && !!planner;
  // Laternen der gewählten Stadt (eine Datei pro Stadt, wird erst nachts geladen)
  const lightSource = useMemo(() => (showLights && planner ? () => planner.lights(city) : null), [showLights, planner, city]);

  useEffect(() => {
    map.current?.setPoints(start?.coords ?? null, end?.coords ?? null);
  }, [start, end]);

  useEffect(() => {
    map.current?.setHome(settings.showHomeOnMap && home ? home.coords : null);
  }, [home, settings.showHomeOnMap]);

  // Route berechnen, sobald Start und Ziel feststehen
  useEffect(() => {
    if (!planner || !start || !end) {
      setPlan(null);
      return;
    }
    const dStart = planner.districtAt(start.coords);
    const dEnd = planner.districtAt(end.coords);
    const outside = [start, end].filter((p) => !planner.districtAt(p.coords));
    if (outside.length) {
      setPlan(null);
      const here = dStart ?? dEnd;
      const listCity = here ? cityOf(here) : cityInfo.id;
      setMessage(
        `${outside.map((p) => (p === start ? 'Der Start' : 'Das Ziel')).join(' und ')} liegt außerhalb des Pilotgebiets. ` +
          `Im Moment gibt es Daten für ${cities.find((c) => c.id === listCity)?.name ?? 'Wien'}: ${planner.index.bezirke.filter((b) => !b.transit && cityOf(b) === listCity).map((b) => b.name).join(', ')}.`,
      );
      return;
    }
    if (dStart && dEnd && cityOf(dStart) !== cityOf(dEnd)) {
      setPlan(null);
      setMessage('Start und Ziel liegen in verschiedenen Städten. Die App plant nur Wege innerhalb einer Stadt.');
      return;
    }
    // Start und Ziel in einer anderen Stadt (z. B. über den eigenen Standort): Stadt mitwechseln
    if (dStart && cityOf(dStart) !== city) setCity(cityOf(dStart));
    let cancelled = false;
    const when = customTime ?? new Date();
    setBusy(true);
    setMessage(null);
    planner
      .plan(start.coords, end.coords, when, { parkAvoidance: 2, crimeData: true, ratings })
      .then((res) => {
        if (cancelled) return;
        if (!res) setMessage('Für diese Strecke haben wir leider keinen Fußweg gefunden.');
        else setSheet('collapsed');
        setPlan(res);
        // lange Strecke und Öffis deutlich schneller → Öffis gleich vorauswählen, sonst sicherste Fußroute
        // Standard ist „Öffis + zu Fuß“, wenn es eine Verbindung gibt (wie in Karten-Apps)
        if (res?.transit) {
          setSelected('transit');
          setMode((m) => (m === 'walk' ? 'transit' : m));
        } else {
          setSelected((cur) => (cur === 'transit' ? 'safest' : cur));
          setMode((m) => (m === 'transit' ? 'walk' : m));
        }
        setPlanTime(when);
      })
      .catch(() => !cancelled && setMessage('Beim Berechnen ist etwas schiefgegangen. Bitte versuch es noch einmal.'))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [planner, start, end, customTime, ratings, city]);

  // Bewertungen auf der Karte, gefiltert nach Wochentag und Uhrzeit
  const ratingTime = customTime ?? new Date();
  const visibleRatings = useMemo(() => {
    if (ratingsView === 'off') return [];
    if (ratingsView === 'all') return ratings;
    const f = timeFilterFor(ratingTime);
    return ratings.filter((r) => matchesTime(r, f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratings, ratingsView, customTime, Math.floor(Date.now() / 600000)]);
  useEffect(() => {
    map.current?.setRatings(
      visibleRatings.map((r) => ({
        id: r.id,
        coords: r.coords,
        score: r.score,
        label: `${r.target.name || 'Ort'}: ${r.score} – ${SCORE_LABELS[r.score]} (${WEEKDAY_SHORT[r.weekday]} ${r.hour}:00)`,
      })),
    );
  }, [visibleRatings]);

  /** Was wurde angetippt? Haltestelle (bis 40 m), sonst Wegstück (bis 25 m), sonst freier Ort */
  const resolveTarget = useCallback(
    async (p: LngLat): Promise<RatingTarget> => {
      const stops = await getStops();
      let best: { name: string; id: string; d: number } | null = null;
      for (const s of stops) {
        const d = distance(p, [s.lon, s.lat]);
        if (d < 40 && (!best || d < best.d)) best = { name: s.name, id: s.id, d };
      }
      if (best) return { type: 'stop', key: `${best.name}`, name: best.name };
      if (planner) {
        await planner.ensureDistricts([p], 100);
        const hit = planner.graph.nearestEdge(p, 25);
        if (hit) return { type: 'edge', key: edgeKey(planner.graph, hit.edge), name: hit.edge.name || 'Fußweg' };
      }
      return { type: 'place', name: 'Ort auf der Karte' };
    },
    [planner],
  );

  const mlyToken = mapillaryToken(settings.mapillaryToken);

  /** Bewerten-Dialog für eine Stelle öffnen (optional mit Foto aus der Straßenansicht) */
  const rateAt = useCallback(
    (coords: LngLat, photo: Photo | null = null) => {
      setSheet('collapsed');
      resolveTarget(coords).then((target) => setDraft({ target, coords, photo }));
    },
    [resolveTarget],
  );

  useEffect(() => {
    map.current?.setPhotoCoverage(streetMode && mlyToken ? coverageTiles(mlyToken) : null);
  }, [streetMode, mlyToken]);

  // Lokale bewerten: Sicherer Hafen, Warnungen und eigene Bewertungen auf der Karte
  const venueState = useVenues(cityInfo.id);
  const [venueOpen, setVenueOpen] = useState<Venue | null>(null);
  useEffect(() => {
    map.current?.setVenues(venueState.markers);
  }, [venueState.markers]);

  /** Wurde ein Lokal angetippt? Bewertetes Lokal, Name der Grundkarte, oder ganz nah herangezoomt das nächste Lokal */
  const venueAt = useCallback(
    (p: LngLat, hit?: MapHit): Venue | null => {
      if (!hit) return null;
      if (hit.venueKey) {
        const v = venueState.venueByKey(hit.venueKey);
        if (v) return v;
      }
      if (hit.label) return findVenue(venueState.venues, p, 0, hit.label);
      if (hit.zoom >= 17) return findVenue(venueState.venues, p, Math.min(hit.radiusMeters, 15));
      return null;
    },
    [venueState],
  );

  useEffect(() => {
    // Fahrdienst und Roller haben keine eigene Route: Karte zeigt dann nur Start und Ziel
    map.current?.showPlan(mode === 'ride' || mode === 'scooter' ? null : plan, selected, planTime);
  }, [plan, selected, planTime, mode]);

  const locate = useCallback((use: (p: Place) => void = setStart) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage('Der Standort ist nur über eine sichere Verbindung (https) verfügbar. Wähle den Start bitte über die Suche oder die Karte.');
      return;
    }
    setMessage('Standort wird gesucht …');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMessage(null);
        use({ label: 'Mein Standort', coords: [pos.coords.longitude, pos.coords.latitude], kind: 'location' });
      },
      (err) =>
        setMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Du hast den Standortzugriff nicht erlaubt. Das ist in Ordnung, du kannst den Start auch suchen oder auf der Karte wählen.'
            : 'Dein Standort konnte gerade nicht bestimmt werden.',
        ),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }, []);

  const onMapClick = useCallback(
    (p: LngLat, hit?: MapHit) => {
      // Lokal angetippt (ohne Auswahl von Start/Ziel/Zuhause): Lokal ansehen und bewerten
      if ((!pick || pick === 'rate') && !streetMode) {
        const v = venueAt(p, hit);
        if (v) {
          setPick(null);
          setSheet('collapsed');
          setVenueOpen(v);
          return;
        }
      }
      if (!pick) {
        setSheet('collapsed');
        setEscortCompact(true);
        if (streetMode) setStreetAt(p);
        return;
      }
      setSheet('collapsed');
      if (pick === 'home') {
        setPick(null);
        const place: Place = { label: 'Punkt auf der Karte', coords: p, kind: 'home' };
        setHome(place);
        if (pickHomeFromAsk.current) {
          pickHomeFromAsk.current = false;
          setEnd({ ...place, label: 'Zuhause' });
          if (!start) locate();
        } else setShowSettings(true);
        return;
      }
      if (pick === 'rate') {
        setPick(null);
        rateAt(p);
        return;
      }
      const place: Place = { label: pick === 'start' ? 'Punkt auf der Karte (Start)' : 'Punkt auf der Karte (Ziel)', coords: p, kind: 'map' };
      if (pick === 'start') setStart(place);
      else setEnd(place);
      setPick(null);
    },
    [pick, rateAt, streetMode, start, locate, venueAt],
  );

  /** Sofort die sicherste Route nach Hause planen */
  const goHome = useCallback(() => {
    if (!home) {
      setAskHome(true);
      return;
    }
    setEnd({ ...home, label: 'Zuhause', kind: 'home' });
    if (!start) locate();
  }, [home, start, locate]);

  // Einführung beim ersten Start
  useEffect(() => {
    if (onboardingLoaded && !onboardingDone) setShowOnboarding(true);
  }, [onboardingLoaded, onboardingDone]);

  const deleteAll = useCallback(async () => {
    if (escort.session) {
      window.alert('Bitte beende zuerst die Begleitung (mit deiner PIN). Danach kannst du alle Daten löschen.');
      return;
    }
    if (!window.confirm('Wirklich alle deine Daten auf diesem Gerät löschen? Zuhause, Lieblingsorte, Kontakte, Bewertungen und Einstellungen werden entfernt.')) return;
    // geteilte Lokal-Bewertungen auch vom Server löschen (solange die Geräte-Kennung noch da ist)
    await deleteAllShared(venueState.ratings);
    await clearAll();
    window.location.reload();
  }, [escort.session, venueState.ratings]);

  const isFavorite = !!end && favorites.some((f) => f.coords[0] === end.coords[0] && f.coords[1] === end.coords[1]);

  const chosenRoute = selected === 'transit' ? (plan?.transit ?? plan?.safest) : plan?.[selected];
  const chosen = mode === 'ride' || mode === 'scooter' ? undefined : chosenRoute;
  const MODE_NAME: Record<TravelMode, string> = { transit: 'Öffis', walk: 'Zu Fuß', ride: 'Taxi & Fahrdienst', scooter: 'E-Roller' };

  // Restweg während der Begleitung (aus geplanter Route und letzter Position)
  const escortRemaining = useMemo(() => {
    const route = escort.session?.route;
    if (!route || !escort.lastPos) return null;
    const r = remainingAlong(route, escort.lastPos.coords);
    return { meters: r.remaining, seconds: r.remaining / WALK_SPEED, offRoute: r.offRoute > 60 };
  }, [escort.session?.route, escort.lastPos]);
  const extra = plan && !plan.same ? plan.safest.seconds - plan.fastest.seconds : 0;

  const fly = () => {
    if (!chosen) return;
    setPhotos(false);
    setFlying(true);
    setSheet('collapsed');
    map.current?.flyAlong(chosen, () => setFlying(false));
  };

  return (
    <div className="app">
      <MapView ref={map} index={planner?.index ?? null} city={cityInfo.id} onMapClick={onMapClick} lightSource={lightSource} darkMap={mapDark} />

      <header className="topbar">
        <Wordmark />
        {cities.length > 1 ? (
          <span className="badge city-pick">
            <span className="city-pick-label">{cityInfo.name}</span>
            <select className="city-pick-select" aria-label="Stadt wählen" value={cityInfo.id} onChange={(e) => changeCity(e.target.value)}>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </span>
        ) : null}
        <span className="badge proto">Prototyp</span>
      </header>
      <button type="button" className="settings-btn" onClick={() => setShowSettings(true)} aria-label="Einstellungen">
        <Icon name="settings" size={22} />
      </button>
      <button type="button" className="ratings-btn" onClick={() => setShowRatings(true)} aria-label="Bewertungen">
        <Icon name="star" size={22} />
      </button>


      {streetMode && !streetAt && (
        <div className="pick-banner" role="status">
          {mlyToken ? 'Straßenansicht: Tippe auf eine Stelle der Karte (grüne Linien = Fotos vorhanden).' : 'Die Straßenfotos sind in dieser Version noch nicht eingerichtet.'}
          <button type="button" className="link-btn" onClick={() => setStreetMode(false)}>
            Zur Karte
          </button>
        </div>
      )}

      {pick && (
        <div className="pick-banner" role="status">
          {pick === 'rate'
            ? 'Tippe auf den Weg, den Ort oder die Haltestelle, die du bewerten möchtest.'
            : pick === 'home'
              ? 'Tippe auf die Karte, um dein Zuhause festzulegen.'
              : `Tippe auf die Karte, um ${pick === 'start' ? 'den Start' : 'das Ziel'} festzulegen.`}
          <button type="button" className="link-btn" onClick={() => setPick(null)}>
            Abbrechen
          </button>
        </div>
      )}

      {flying && (
        <>
          <div className="fly-label" role="status">
            Kartenfahrt (keine Fotos)
          </div>
          <button type="button" className="stop-fly" onClick={() => (map.current?.stopFly(), setFlying(false))}>
            Vorschau beenden
          </button>
        </>
      )}

      {escort.session && !flying && (
        <EscortView
          session={escort.session}
          now={escort.now}
          lastPos={escort.lastPos}
          geoError={escort.geoError}
          contacts={contacts}
          dispatch={escort.dispatch}
          checkPin={escort.checkPin}
          onTalkCall={() => (unlockAudio(), setFakeCall(true))}
          voiceMode={settings.voice}
          awayFor={escort.awayFor}
          onClearAway={escort.clearAway}
          compact={escortCompact}
          onToggleCompact={() => setEscortCompact((c) => !c)}
          remaining={escortRemaining}
          live={live}
          onEnd={async (didArrive, decoy) => {
            const ids = escort.session?.contactIds ?? [];
            const position = escort.lastPos;
            await live.stop();
            await escort.end();
            // Täuschungs-PIN: sieht genauso aus wie ein normales Ende
            if (decoy) void triggerSilentAlarm({ contacts: contacts.filter((c) => ids.includes(c.id)), position });
            if (didArrive || decoy) setArrived(ids);
          }}
          onDecoy={() => {
            const ids = escort.session?.contactIds ?? [];
            void triggerSilentAlarm({ contacts: contacts.filter((c) => ids.includes(c.id)), position: escort.lastPos });
          }}
          onReroute={async () => {
            const s = escort.session;
            if (!planner || !s?.destCoords || !escort.lastPos) return;
            const res = await planner.plan(escort.lastPos.coords, s.destCoords, new Date(), { parkAvoidance: 2, crimeData: true, ratings });
            if (!res) return;
            setPlan(res);
            setSelected('safest');
            escort.setRoute(res.safest.coords);
          }}
        />
      )}

      {!flying && !escort.session && (
        <section className={`sheet sheet-${sheet}`} aria-label="Heimweg planen">
          <SheetGrabber state={sheet} onChange={setSheet} />
          {sheet === 'collapsed' ? (
            <div className="collapsed-row">
              {chosen ? (
                <button type="button" className="collapsed-main" onClick={() => setSheet('half')} aria-label="Routen-Menü öffnen">
                  <small>
                    {selected === 'safest' ? 'Zu Fuß, sicherste Route' : selected === 'transit' && chosen.mode === 'transit' ? `Öffis (${transitLines(chosen)})` : 'Zu Fuß, schnellste Route'} ·{' '}
                    <FeelMeter score={chosen.score} compact />
                  </small>
                  <b>
                    {formatDuration(chosen.seconds)} · {formatDistance(chosen.length)}
                    {chosen.mode === 'transit' ? ' zu Fuß' : ''}
                  </b>
                </button>
              ) : plan && start && end ? (
                <button type="button" className="collapsed-main" onClick={() => setSheet('half')} aria-label="Routen-Menü öffnen">
                  <small>{MODE_NAME[mode]}</small>
                  <b>ca. {formatDuration((mode === 'ride' ? rideMinutes(start.coords, end.coords) : scooterMinutes(start.coords, end.coords)) * 60)}</b>
                </button>
              ) : (
                <>
                  <button type="button" className="collapsed-main where" onClick={() => setSheet('half')}>
                    <Icon name="search" size={18} /> Wohin?
                  </button>
                </>
              )}
              <button type="button" className="icon-btn home-btn" onClick={goHome} aria-label="Nach Hause: sicherste Route planen" title="Nach Hause">
                <Icon name="home" size={22} />
              </button>
            </div>
          ) : (
            <>
          <div className="inputs">
            <PlaceInput label="Von" value={start} onChange={setStart} bbox={bbox} onLocate={() => locate()} onPickOnMap={() => (setPick(pick === 'start' ? null : 'start'), setSheet('collapsed'))} picking={pick === 'start'} />
            <PlaceInput label="Nach" value={end} onChange={setEnd} bbox={bbox} onPickOnMap={() => (setPick(pick === 'end' ? null : 'end'), setSheet('collapsed'))} picking={pick === 'end'} />
          </div>

          <div className="quick-row" aria-label="Schnellwahl">
            <button type="button" className="chip home-chip" onClick={goHome}>
              <Icon name="home" size={16} /> Nach Hause
            </button>
            {favorites.map((f, i) => (
              <button key={i} type="button" className="chip" onClick={() => setEnd({ ...f, kind: 'favorite' })}>
                <Icon name="star" size={16} /> {f.label}
              </button>
            ))}
            {end && end.kind !== 'home' && !isFavorite && favorites.length < 6 && (
              <button type="button" className="chip" onClick={() => setFavorites([...favorites, { label: end.label, coords: end.coords, kind: 'favorite' }])}>
                + Merken
              </button>
            )}
          </div>
          {!home && !homePromptDone && onboardingDone && (
            <div className="notice home-prompt">
              <b>Zuhause festlegen?</b> Dann geht der Heimweg mit einem Tipp.
              <div className="tp-row">
                <button type="button" className="chip active" onClick={() => (setHomePromptDone(true), setAskHome(true))}>
                  Festlegen
                </button>
                <button type="button" className="chip" onClick={() => setHomePromptDone(true)}>
                  Später
                </button>
              </div>
            </div>
          )}

          <div className="time-row">
            <button type="button" className="link-btn time-toggle" onClick={() => setShowTime((v) => !v)} aria-expanded={showTime}>
              {customTime ? `Losgehen: ${formatTime(customTime)}` : 'Losgehen: jetzt'} ▾
            </button>
          </div>
          {showTime && <TimePicker value={customTime} onChange={setCustomTime} />}

          {message && (
            <p className="message" role="status">
              {message}
            </p>
          )}
          {busy && <p className="message" role="status">Route wird berechnet …</p>}

          {plan && (
            <>
              {/* Verkehrsmittel wie in Karten-Apps: erst Ziel, dann vergleichen */}
              <div className="mode-tabs" role="tablist" aria-label="Verkehrsmittel">
                {(['transit', 'walk', 'ride', 'scooter'] as const).map((m) => {
                  const t =
                    m === 'transit'
                      ? plan.transit
                        ? formatDuration(plan.transit.seconds)
                        : '–'
                      : m === 'walk'
                        ? formatDuration(plan.safest.seconds)
                        : start && end
                          ? `≈ ${formatDuration((m === 'ride' ? rideMinutes(start.coords, end.coords) : scooterMinutes(start.coords, end.coords)) * 60)}`
                          : '';
                  return (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={mode === m}
                      className={`mode-tab ${mode === m ? 'active' : ''}`}
                      onClick={() => {
                        setMode(m);
                        if (m === 'transit' && plan.transit) setSelected('transit');
                        if (m === 'walk' && selected === 'transit') setSelected('safest');
                      }}
                    >
                      <span className="mt-name">{m === 'transit' ? 'Öffis' : m === 'walk' ? 'Zu Fuß' : m === 'ride' ? 'Taxi' : 'Roller'}</span>
                      <span className="mt-time">{t}</span>
                    </button>
                  );
                })}
              </div>

              {mode === 'transit' && !plan.transit && (
                <p className="message">
                  {plan.fastest.seconds < 5 * 60 ? 'Der Weg ist so kurz, dass Öffis sich nicht lohnen.' : !cityInfo.transit ? `Den Öffi-Fahrplan für ${cityInfo.name} haben wir noch nicht.` : 'Zu dieser Zeit haben wir keine passende Verbindung gefunden.'}{' '}
                  <button type="button" className="link-btn" onClick={() => (setMode('walk'), setSelected('safest'))}>
                    Zu Fuß ansehen
                  </button>
                </p>
              )}

              {mode === 'transit' && plan.transit && (
                <div className="route-cards" role="radiogroup" aria-label="Route wählen">
                  <button type="button" role="radio" aria-checked className="route-card selected wide">
                    <span className="rc-title">Öffis + zu Fuß</span>
                    <FeelMeter score={plan.transit.score} />
                    <span className="rc-meta">
                      {formatDuration(plan.transit.seconds)}
                      <span className="rc-lines">
                        {(plan.transit.rideInfo ?? []).map((ri, i) => (
                          <LineBadge key={i} {...ri} />
                        ))}
                      </span>
                    </span>
                  </button>
                </div>
              )}

              {mode === 'walk' && (
                <>
                  <div className="route-cards" role="radiogroup" aria-label="Fußweg wählen">
                    {(['safest', 'fastest'] as const).map((m) => {
                      const r = plan[m];
                      return (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={selected === m}
                          className={`route-card ${selected === m ? 'selected' : ''}`}
                          onClick={() => setSelected(m)}
                        >
                          <span className="rc-title">{m === 'safest' ? 'Angenehmster Weg' : 'Schnellster Weg'}</span>
                          <FeelMeter score={r.score} />
                          <span className="rc-meta">
                            {formatDuration(r.seconds)} · {formatDistance(r.length)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {plan.same ? (
                    <p className="fineprint">Hier ist der schnellste Weg auch der angenehmste.</p>
                  ) : (
                    extra > 30 && <p className="fineprint">Der angenehmste Weg dauert etwa {formatDuration(extra)} länger.</p>
                  )}
                </>
              )}

              {mode === 'ride' && start && end && <RidePanel city={cityInfo.id} from={start.coords} to={end.coords} toLabel={end.label} toHome={end.kind === 'home' || (!!home && distance(end.coords, home.coords) < 60)} dark={plan.safest.dark} />}
              {mode === 'scooter' && start && end && <ScooterPanel city={cityInfo.id} from={start.coords} to={end.coords} toLabel={end.label} dark={plan.safest.dark} />}

              {chosen && (
                <>
                  <RouteOverview
                    route={chosen}
                    onFocus={(p) => {
                      setSheet('collapsed');
                      map.current?.focus(p);
                    }}
                  />
                  <p className="reasons">{chosen.reasons.join(' · ')}</p>
                  <div className="actions">
                    <button type="button" className="btn primary" onClick={() => (setPhotos(true), setSheet('collapsed'))}>
                      Weg ansehen
                    </button>
                    <button type="button" className="btn" onClick={() => setSheet(sheet === 'full' ? 'half' : 'full')} aria-expanded={sheet === 'full'}>
                      {sheet === 'full' ? 'Weniger' : 'Details'}
                    </button>
                  </div>
                  {sheet === 'full' && (
                    <RouteDetails
                      route={chosen}
                      date={planTime}
                      onFocus={(p) => {
                        setSheet('collapsed');
                        map.current?.focus(p);
                      }}
                    />
                  )}
                </>
              )}
            </>
          )}

          <button type="button" className="btn escort-start" onClick={() => setShowEscortSetup(true)}>
            <Icon name="company" size={20} /> Begleitung starten
          </button>


              <p className="disclaimer">Prototyp · Notfall: {emergencyText(cityInfo.id)}</p>
            </>
          )}
        </section>
      )}

      {photos && chosen && (
        <StreetPreview
          route={chosen}
          token={mlyToken}
          onClose={() => setPhotos(false)}
          onMapFlight={fly}
          onRate={(coords, photo) => {
            setPhotos(false);
            rateAt(coords, photo);
          }}
        />
      )}

      {askHome && (
        <Modal title="Wo wohnst du?" onClose={() => setAskHome(false)}>
          <section className="settings-section">
            <PlaceInput
              label="Adresse suchen"
              value={null}
              onChange={(p) => {
                if (!p) return;
                const place: Place = { ...p, kind: 'home' };
                setHome(place);
                setAskHome(false);
                setEnd({ ...place, label: 'Zuhause' });
                if (!start) locate();
              }}
              bbox={bbox}
              onLocate={() => locate((p) => (setHome({ ...p, label: 'Mein Standort (beim Speichern)', kind: 'home' }), setAskHome(false)))}
              onPickOnMap={() => {
                pickHomeFromAsk.current = true;
                setAskHome(false);
                setPick('home');
                setSheet('collapsed');
              }}
              picking={false}
            />
            <p className="fineprint">Bleibt nur auf diesem Gerät. Ändern oder löschen in den Einstellungen.</p>
          </section>
        </Modal>
      )}

      {showSettings && (
        <SettingsPanel settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)}>
          <h2 className="settings-group">Meine Orte</h2>
          <HomeSettings
            home={home}
            onHomeChange={setHome}
            favorites={favorites}
            onFavoritesChange={setFavorites}
            showOnMap={settings.showHomeOnMap}
            onShowOnMapChange={(v) => setSettings({ ...settings, showHomeOnMap: v })}
            bbox={bbox}
            onPickOnMap={() => (setShowSettings(false), setPick('home'))}
            onLocate={() => locate((p) => setHome({ ...p, label: 'Mein Standort (beim Speichern)', kind: 'home' }))}
          />
          <h2 className="settings-group">Notfallkontakte</h2>
          <section className="settings-section">
            <ContactsEditor contacts={contacts} onChange={setContacts} />
          </section>
          <h2 className="settings-group">Begleitung</h2>
          <section className="settings-section">
            <h3>Nachfragen</h3>
            <EscortSettingsFields settings={settings.escort} onChange={(e) => setSettings({ ...settings, escort: e })} />
          </section>
          <PinSettings
            appPinHash={settings.appPinHash ?? null}
            decoyPinHash={settings.decoyPinHash}
            locked={escort.session !== null}
            onAppPin={(h) => setSettings({ ...settings, appPinHash: h })}
            onDecoyPin={(h) => setSettings({ ...settings, decoyPinHash: h })}
          />
          <section className="settings-section">
            <h3>Ton testen</h3>
            <SoundCheck voiceMode={settings.voice} />
          </section>
          <h2 className="settings-group">Hilfe und Datenschutz</h2>
          <section className="settings-section">
            <div className="tp-row">
              <button type="button" className="chip" onClick={() => (setShowSettings(false), setShowOnboarding(true))}>
                Einführung ansehen
              </button>
              <button type="button" className="chip" onClick={() => setShowPrivacy(true)}>
                Datenschutz
              </button>
            </div>
            <button type="button" className="btn danger delete-all" onClick={deleteAll}>
              Alle meine Daten löschen
            </button>
            <p className="fineprint">Löscht Zuhause, Lieblingsorte, Kontakte, Bewertungen und Einstellungen auf diesem Gerät. Das kann nicht rückgängig gemacht werden.</p>
          </section>
        </SettingsPanel>
      )}

      {!fakeCall && (
        <button type="button" className="sos-btn" onClick={() => setShowSos(true)} aria-label="Hilfe und Notruf">
          SOS
        </button>
      )}

      {showSos && (
        <EmergencyMenu
          contacts={contacts}
          onContactsChange={setContacts}
          onClose={() => setShowSos(false)}
          onFakeCall={(delay) => {
            unlockAudio();
            setShowSos(false);
            if (delay === 0) setFakeCall(true);
            else setFakeAt(Date.now() + delay * 1000);
          }}
          lastPosition={escort.lastPos}
          city={cityInfo.id}
          onAlarm={() => {
            unlockAudio();
            setShowSos(false);
            setAlarm(true);
          }}
        />
      )}

      {alarm && <AlarmScreen number={mainEmergency(cityInfo.id)} onStop={() => setAlarm(false)} />}

      {showEscortSetup && (
        <EscortSetup
          destination={end?.kind === 'home' || (!end && home) ? 'Zuhause' : (end?.label ?? '')}
          contacts={contacts}
          onContactsChange={setContacts}
          settings={settings.escort}
          onSettingsChange={(e) => setSettings({ ...settings, escort: e })}
          onClose={() => setShowEscortSetup(false)}
          appPinHash={settings.appPinHash ?? null}
          onAppPin={(h) => setSettings({ ...settings, appPinHash: h })}
          decoyPinHash={settings.decoyPinHash}
          onStart={(pinHash, dest, ids) => {
            setShowEscortSetup(false);
            const destCoords = end?.coords ?? (dest === 'Zuhause' ? home?.coords : undefined);
            escort.start(settings.escort, pinHash, dest, ids, chosen?.coords, destCoords, settings.decoyPinHash);
            setEscortCompact(true);
          }}
        />
      )}

      {arrived && (
        <Modal title="Schön, dass du da bist" onClose={() => setArrived(null)}>
          <p>Die Begleitung ist beendet, dein Standort wurde gelöscht.</p>
          {contacts.filter((c) => arrived.includes(c.id)).length > 0 && (
            <>
              <p>Möchtest du Bescheid geben, dass du angekommen bist?</p>
              {contacts
                .filter((c) => arrived.includes(c.id))
                .map((c) => (
                  <ContactActions key={c.id} contact={c} kind="arrived" />
                ))}
            </>
          )}
          <button type="button" className="btn primary" onClick={() => (setArrived(null), setPick('rate'))}>
            <Icon name="star" size={18} /> Eine Stelle deines Wegs bewerten
          </button>
          <button type="button" className="btn" onClick={() => setArrived(null)}>
            Schließen
          </button>
        </Modal>
      )}

      {showRatings && (
        <RatingsPanel
          ratings={ratings}
          view={ratingsView}
          onViewChange={setRatingsView}
          timeLabel={formatTime(ratingTime)}
          visibleCount={visibleRatings.length}
          onStartRating={() => (setShowRatings(false), setSheet('collapsed'), setPick('rate'))}
          onDelete={(id) => setRatings((rs) => rs.filter((r) => r.id !== id))}
          onFocus={(p) => (setShowRatings(false), map.current?.focus(p))}
          onClose={() => setShowRatings(false)}
          venueRatings={venueState.ratings.filter((r) => r.city === cityInfo.id)}
          onOpenVenue={(key) => {
            const v = venueState.venueByKey(key);
            if (!v) return;
            setShowRatings(false);
            map.current?.focus(v.coords, 17);
            setVenueOpen(v);
          }}
        />
      )}

      {streetAt && mlyToken && (
        <StreetView token={mlyToken} start={streetAt} segments={chosen?.segments} onClose={() => setStreetAt(null)} onRate={(coords, photo) => rateAt(coords, photo)} />
      )}

      {draft && (
        <RatingForm
          target={draft.target}
          coords={draft.coords}
          photo={draft.photo}
          when={customTime ?? undefined}
          onClose={() => setDraft(null)}
          onSave={(r) => {
            setRatings((rs) => [...rs, newRating(r)]);
            setDraft(null);
          }}
        />
      )}

      {venueOpen && (
        <VenueSheet
          key={venueOpen.key}
          venue={venueOpen}
          own={venueState.mine.get(venueOpen.key) ?? null}
          tally={venueState.tallyOf(venueOpen.key)}
          shareAvailable={VENUE_SHARING_AVAILABLE}
          shareState={venueState.shareState}
          onSave={venueState.saveRating}
          onDelete={() => {
            void venueState.deleteRating(venueOpen.key);
            setVenueOpen(null);
          }}
          onRoute={() => {
            setEnd({ label: venueOpen.name, detail: venueOpen.address, coords: venueOpen.coords, kind: 'venue' });
            if (!start) locate();
            setVenueOpen(null);
          }}
          onClose={() => setVenueOpen(null)}
        />
      )}

      {showOnboarding && (
        <Onboarding
          home={home}
          onHomeChange={setHome}
          contacts={contacts}
          onContactsChange={setContacts}
          bbox={bbox}
          onLocateHome={() => locate((p) => setHome({ ...p, label: 'Mein Standort (beim Speichern)', kind: 'home' }))}
          onShowPrivacy={() => setShowPrivacy(true)}
          onDone={() => {
            setShowOnboarding(false);
            setOnboardingDone(true);
            setHomePromptDone(true);
          }}
        />
      )}

      {showPrivacy && <PrivacyPage onClose={() => setShowPrivacy(false)} onDeleteAll={deleteAll} />}

      {fakeAt && <FakeCallCountdown at={fakeAt} onFire={() => (setFakeAt(null), setFakeCall(true))} onCancel={() => setFakeAt(null)} />}

      {fakeCall && <CallScreen kind="fake" caller="Sam" voiceMode={settings.voice} onHangup={() => setFakeCall(false)} />}
    </div>
  );
}

/** Fake-Anruf zeitversetzt: kleiner Hinweis mit Abbrechen */
function FakeCallCountdown({ at, onFire, onCancel }: { at: number; onFire: () => void; onCancel: () => void }) {
  const [left, setLeft] = useState(Math.ceil((at - Date.now()) / 1000));
  useEffect(() => {
    const id = setInterval(() => {
      const l = Math.ceil((at - Date.now()) / 1000);
      setLeft(l);
      if (l <= 0) onFire();
    }, 250);
    return () => clearInterval(id);
  }, [at, onFire]);
  return (
    <div className="fake-countdown" role="status">
      Anruf kommt in {Math.max(0, left)} s
      <button type="button" className="link-btn" onClick={onCancel}>
        Abbrechen
      </button>
    </div>
  );
}

/** Griff des Routen-Menüs: tippen oder nach oben/unten wischen */
function SheetGrabber({ state, onChange }: { state: SheetState; onChange: (s: SheetState) => void }) {
  const order: SheetState[] = ['collapsed', 'half', 'full'];
  const startY = useRef<number | null>(null);
  const step = (dir: 1 | -1) => onChange(order[Math.max(0, Math.min(2, order.indexOf(state) + dir))]);
  return (
    <button
      type="button"
      className="sheet-grabber"
      aria-label={state === 'full' ? 'Routen-Menü verkleinern' : 'Routen-Menü vergrößern'}
      onPointerDown={(e) => (startY.current = e.clientY)}
      onPointerUp={(e) => {
        if (startY.current === null) return;
        const dy = e.clientY - startY.current;
        startY.current = null;
        if (dy < -30) step(1);
        else if (dy > 30) step(-1);
        else onChange(state === 'full' ? 'collapsed' : order[order.indexOf(state) + 1]);
      }}
    >
      <span />
    </button>
  );
}

/** Linien einer Öffi-Route, z. B. „U3 → U1“ */
function transitLines(r: { transit?: { legs: { type: string; line?: string }[] } }): string {
  return (r.transit?.legs ?? [])
    .filter((l) => l.type === 'ride')
    .map((l) => l.line)
    .join(' → ');
}
