import { useEffect, useRef, useState } from 'react';
import './google.css';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { inkColor, parsePlace } from '../satellite/satellite.js';
import GoogleInk from './GoogleInk.jsx';
import { googleMap, keepPlace, lastPlace, loadGoogle, sharedPlace, tapReach } from './google.js';

// Google counts every new map, so the first one is kept until the app closes.
let kept = null; // { box, map, streets, service, geocoder, coverage }
let opening = null, denied = false;
let followed = null; // the time of the shared place this phone went to last

async function open(sessionId) {
  const { ready, key, full } = await googleMap(supabase, sessionId, 'open');
  if (full) throw new Error('This month\'s free Google Maps openings are used up. They start again next month.');
  if (!ready) throw new Error('Google Maps has been switched off.');
  const maps = await loadGoogle(key);
  const [{ Map, Polyline }, { StreetViewService, StreetViewCoverageLayer }, { Geocoder }, { Marker }] =
    await Promise.all(['maps', 'streetView', 'geocoding', 'marker'].map((name) => maps.importLibrary(name)));
  const box = document.createElement('div');
  const { lat, lng, zoom } = lastPlace();
  const map = new Map(box, {
    center: { lat, lng }, zoom, minZoom: 2, gestureHandling: 'greedy', clickableIcons: false,
    fullscreenControl: false, mapTypeControl: true, streetViewControl: true, zoomControl: true,
    tilt: 0, rotateControl: false, // drawing needs a flat map
  });
  map.addListener('idle', () => keepPlace({ ...map.getCenter().toJSON(), zoom: map.getZoom() }));
  const streets = map.getStreetView();
  streets.setOptions({ enableCloseButton: false, fullscreenControl: false, motionTracking: false, addressControl: true });
  return kept = { Polyline, Marker, box, map, streets, service: new StreetViewService(), geocoder: new Geocoder(), coverage: new StreetViewCoverageLayer() };
}

async function goTo({ map, streets, service }, { lat, lng, zoom, pano, heading = 0, pitch = 0 }) {
  map.setCenter({ lat, lng });
  map.setZoom(zoom);
  if (!pano) { streets.setVisible(false); return; }
  // Google may have replaced the picture since.
  const { data } = await service.getPanorama({ pano }).catch(() => service.getPanorama({ location: { lat, lng }, preference: 'nearest', radius: 100 }));
  streets.setPano(data.location.pano);
  streets.setPov({ heading, pitch });
  streets.setVisible(true);
}

// Google's own map and Street View, with drawings of its own. Google does not allow its map
// beside or linked to another one, so nothing here comes from the satellite map.
// home: where everyone was last brought. onHome is missing for those who may not do that.
export default function GoogleMap({ sessionId, me, isDM, people, onPeople, home, onHome, onMsg, onClose }) {
  const G = useTheme();
  const [google, setGoogle] = useState(kept);
  const [note, setNote] = useState('');
  const [refused, setRefused] = useState(denied);
  const [picking, setPicking] = useState(false); // waiting for a tap on a street
  const [walking, setWalking] = useState(false); // Street View is open
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [frame, setFrame] = useState(null);

  useEffect(() => {
    let gone = false;
    // Google calls this when it does not accept the key.
    window.gm_authFailure = () => { denied = true; if (!gone) setRefused(true); };
    if (!kept) (opening ||= open(sessionId).finally(() => { opening = null; })).then((g) => { if (!gone) setGoogle(g); }, (e) => { if (!gone) setNote(e.message); });
    return () => { gone = true; };
  }, []);

  useEffect(() => {
    if (!google || !frame) return;
    frame.append(google.box);
    const look = () => setWalking(google.streets.getVisible());
    look();
    const watch = google.streets.addListener('visible_changed', look);
    return () => { watch.remove(); google.box.remove(); };
  }, [google, frame]);

  // Someone brought everyone here, now or while this was closed.
  useEffect(() => {
    const place = sharedPlace(home);
    if (!google || !place || followed === place.at) return;
    followed = place.at;
    setPicking(false);
    goTo(google, place).catch(() => setNote('Street View did not open here. You see the place on the map.'));
  }, [google, home?.at]);

  const bring = () => {
    const { map, streets } = google, at = Date.now(), zoom = map.getZoom();
    const inStreet = streets.getVisible(), spot = (inStreet && streets.getPosition()) || map.getCenter();
    followed = at; // this phone is there already
    onHome({ ...spot.toJSON(), zoom, at, ...(inStreet && { pano: streets.getPano(), heading: streets.getPov().heading, pitch: streets.getPov().pitch }) });
  };

  useEffect(() => {
    if (!google || !picking) return;
    google.coverage.setMap(google.map);
    google.map.setOptions({ draggableCursor: 'crosshair' });
    const tap = google.map.addListener('click', async ({ latLng }) => {
      try {
        const { data } = await google.service.getPanorama({ location: latLng, preference: 'nearest', radius: tapReach(latLng.lat(), google.map.getZoom()) });
        google.streets.setPano(data.location.pano);
        google.streets.setVisible(true);
      } catch (e) {
        setNote(e.code === 'ZERO_RESULTS' ? 'No Street View there. Tap on or close to a blue line.' : 'Street View did not answer. Try again.');
      }
    });
    return () => { tap.remove(); google.coverage.setMap(null); google.map.setOptions({ draggableCursor: null }); };
  }, [google, picking]);

  useEffect(() => { if (walking) { setPicking(false); setNote(''); } }, [walking]);

  const find = async (e) => {
    e.preventDefault();
    const wanted = text.trim();
    if (!wanted || busy) return;
    e.currentTarget.querySelector('input').blur(); // puts the keyboard away
    setNote('');
    const show = () => google.streets.setVisible(false);
    const point = parsePlace(wanted);
    if (point) { show(); google.map.setCenter({ lat: point.lat, lng: point.lng }); google.map.setZoom(point.zoom); return; }
    setBusy(true);
    try {
      const { key, full } = await googleMap(supabase, sessionId, 'search');
      if (!key) { setNote(full ? 'This month\'s free Google searches are used up. Coordinates still work.' : 'Google Maps has been switched off.'); return; }
      const { results } = await google.geocoder.geocode({ address: wanted.slice(0, 200), bounds: google.map.getBounds() });
      show();
      google.map.fitBounds(results[0].geometry.viewport);
      setNote(results[0].formatted_address);
    } catch (error) {
      setNote(error.code === 'ZERO_RESULTS' ? 'Nothing found. Try only the name of the town, or add the country.'
        : error.code === 'REQUEST_DENIED' ? 'Searching by name is not switched on for the Google key. Coordinates still work.'
          : 'The search did not work. Check your connection.');
    } finally { setBusy(false); }
  };

  const button = (on, off) => ({
    fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.12em', borderRadius: 3, padding: '5px 10px',
    cursor: off ? 'default' : 'pointer', opacity: off ? .4 : 1,
    border: `1px solid ${on ? G.gold : `${G.gold}66`}`, background: on ? G.goldFaint : 'transparent', color: on ? G.gold : G.goldDim,
  });
  const trouble = refused && `Google did not accept the key.${isDM ? ' The owner of Mage can check its settings at Google. Afterwards, close and open the app.' : ' Tell your DM.'}`;
  const message = trouble || note || (!google && 'Opening Google Maps…')
    || (picking && 'Tap a blue line to stand there.');

  return (
    <div style={{ minWidth: 0 }}>
      <form className="google-bar" role="search" onSubmit={find}>
        <button type="button" data-back onClick={onClose} style={button(true)}>✕ GOOGLE MAPS</button>
        {walking
          ? <button type="button" data-back onClick={() => google.streets.setVisible(false)} style={button(true)}>← BACK TO THE MAP</button>
          : <button type="button" disabled={!google || refused} aria-pressed={picking} onClick={() => { setNote(''); setPicking(!picking); }}
            style={button(picking, !google || refused)}>🚶 STREET VIEW</button>}
        {onHome && <button type="button" disabled={!google || refused} onClick={bring}
          title="Everyone sees what you see now, and can look around from there" style={button(false, !google || refused)}>BRING ALL HERE</button>}
        <input value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="search" aria-label="Place to find on Google Maps"
          placeholder="Town, street or landmark" autoComplete="off" maxLength={500}
          style={{ background: G.surface, border: `1px solid ${G.border}`, color: G.text }} />
        <button disabled={!google || refused || busy || !text.trim()} style={button(false, !google || refused || busy || !text.trim())}>{busy ? 'SEARCHING…' : 'GO'}</button>
      </form>
      {google && !refused && <GoogleInk google={google} frame={frame} sessionId={sessionId} me={me} isDM={isDM} people={people} onPeople={onPeople}
        idle={walking || picking} onDraw={() => setNote('')} onMsg={onMsg} button={button} />}
      {message && <p className="google-note" role="status" style={{ color: G.textDim }}>{message}</p>}
      <div ref={setFrame} className="google-map" style={{ border: `1px solid ${G.border}` }} />
      <div className="google-people" style={{ color: G.textDim }}>
        {people.map((p) => (
          <span key={p.id}><i style={{ background: inkColor(p.slot) }} />{p.name}{p.dm ? ' (DM)' : ''}{p.id === me?.id ? ' (you)' : ''}</span>
        ))}
      </div>
      <p className="google-terms" style={{ color: G.muted }}>
        Drawings here are shared, and separate from the other maps. Please do not trace Google's roads or buildings. Using this view means you accept Google's{' '}
        <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noreferrer">terms</a> and{' '}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">privacy policy</a>.
      </p>
    </div>
  );
}
