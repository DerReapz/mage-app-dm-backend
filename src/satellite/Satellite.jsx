import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './satellite.css';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { NO_INK, STROKE, findPlaces, inkColor, inkWidth, nearestPicture, parsePlace, readable, readStrokes, tidyPoints } from './satellite.js';

// blankTile=false: an error instead of a gray "not yet available" picture.
const TILES = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token={token}&blankTile=false';
const SOURCES = 'Powered by Esri | Esri, Vantor, Earthstar Geographics, and the GIS User Community';
const THICKNESSES = [2, 4, 8, 14];
const NEAREST = 21;
const same = (a, b) => a?.lat === b?.lat && a?.lng === b?.lng && a?.zoom === b?.zoom;

// A real map to move, zoom and draw on. Ink and tokens belong to places on it.
// info: the key and people from readSatellite. home: where it opens, for everyone.
// onHome is missing for those who may not change the background.
// view.current() tells the panel where this phone is looking.
export default function Satellite({ sessionId, me, isDM, info, onPeople, home, onHome, view, tokens, setTokens, onRemoveToken, onMsg }) {
  const G = useTheme();
  const [mode, setMode] = useState('move'); // move | draw | erase
  const [thick, setThick] = useState(THICKNESSES[1]);
  const [strokes, setStrokes] = useState([]);
  const [history, setHistory] = useState({ undo: [], redo: [] });
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState(false);
  const [search, setSearch] = useState(null); // { text, places, note, busy } while it is open
  const frame = useRef(null), map = useRef(null), ink = useRef(null);
  const lines = useRef(new Map()), markers = useRef(new Map()), held = useRef(null);
  const now = useRef({});

  const color = (id) => { const p = info.people.find((x) => x.id === id); return p ? inkColor(p.slot) : NO_INK; };
  const mine = color(me?.id);
  now.current = { mode, thick, strokes, me, isDM, mine, tokens, onRemoveToken };

  // ── The map itself ──
  useEffect(() => {
    const m = map.current = L.map(frame.current, {
      minZoom: 2, maxZoom: NEAREST, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1,
      boxZoom: false, zoomControl: false,
    }).setView([home.lat, home.lng], home.zoom);
    L.control.zoom({ position: 'topright' }).addTo(m);
    m.attributionControl.setPrefix(false);
    ink.current = L.canvas({ padding: .5 });
    view.current = () => ({ lat: m.getCenter().lat, lng: m.getCenter().lng, zoom: m.getZoom() });
    m.on('zoomend', () => {
      for (const { line, stroke } of lines.current.values()) line.setStyle({ weight: inkWidth(stroke.thickness, stroke.zoom, m.getZoom()) });
    });
    // The tab can be hidden while this opens, and phones turn.
    const watch = new ResizeObserver(() => m.invalidateSize({ animate: false }));
    watch.observe(frame.current);
    return () => {
      watch.disconnect();
      view.current = null;
      lines.current.clear();
      markers.current.clear();
      m.remove();
    };
  }, []);

  useEffect(() => {
    // Sharp screens get pictures of twice the size.
    const sharp = L.Browser.retina ? { tileSize: 128, maxNativeZoom: 18 } : { maxNativeZoom: 19 };
    const tiles = new Pictures({ token: info.key, noWrap: true, maxZoom: NEAREST, attribution: SOURCES, ...sharp });
    tiles.on('tileerror', () => setTrouble(true)).on('tileload', () => setTrouble(false)).addTo(map.current);
    const again = () => tiles.retry();
    window.addEventListener('online', again);
    return () => { window.removeEventListener('online', again); tiles.remove(); };
  }, [info.key]);

  // The owner may have replaced the key since this was opened.
  useEffect(() => { if (trouble) onPeople(); }, [trouble]);

  // Someone brought everyone to another place.
  const opened = useRef(home);
  useEffect(() => {
    if (same(opened.current, home)) return;
    opened.current = home;
    map.current.setView([home.lat, home.lng], home.zoom);
  }, [home]);

  useEffect(() => {
    const m = map.current;
    for (const move of [m.dragging, m.doubleClickZoom]) if (mode === 'move') move.enable(); else move.disable();
  }, [mode]);

  // ── Ink ──
  useEffect(() => {
    let gone = false;
    const load = () => readStrokes(supabase, sessionId)
      .then((rows) => { if (!gone) setStrokes(rows); }, (e) => { if (!gone) onMsg(`Drawings did not load: ${e.message}`); });
    load();
    const channel = supabase.channel(`satellite-${sessionId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'satellite_strokes', filter: `session_id=eq.${sessionId}` },
        ({ new: row }) => add([row]))
      // A deletion carries only the ID, so it cannot be filtered by chronicle.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'satellite_strokes' },
        ({ old }) => remove([old.id]))
      // Also after a lost connection, for what was missed.
      .subscribe((status) => { if (status === 'SUBSCRIBED') load(); });
    return () => { gone = true; supabase.removeChannel(channel); };
  }, [sessionId]);

  const add = (rows) => setStrokes((all) => {
    const have = new Set(all.map((s) => s.id));
    return [...all, ...rows.filter((s) => !have.has(s.id))];
  });
  const remove = (ids) => setStrokes((all) => all.filter((s) => !ids.includes(s.id)));

  // Someone who joined while this was open has no color here yet.
  const asked = useRef(new Set());
  useEffect(() => {
    const unknown = strokes.map((s) => s.created_by).filter((id) => id && !info.people.some((p) => p.id === id) && !asked.current.has(id));
    if (!unknown.length) return;
    unknown.forEach((id) => asked.current.add(id));
    onPeople();
  }, [strokes, info.people]);

  useEffect(() => {
    const m = map.current, drawn = lines.current;
    const wanted = new Map(strokes.filter(readable).map((s) => [s.id, s]));
    for (const [id, { line }] of drawn) if (!wanted.has(id)) { line.remove(); drawn.delete(id); }
    for (const [id, stroke] of wanted) {
      const old = drawn.get(id);
      if (old) old.line.setStyle({ color: color(stroke.created_by) });
      else drawn.set(id, { stroke, line: newLine(stroke.points, color(stroke.created_by), inkWidth(stroke.thickness, stroke.zoom, m.getZoom())).addTo(m) });
    }
  }, [strokes, info.people]);

  const newLine = (points, inColor, weight) => L.polyline(points, { renderer: ink.current, interactive: false, color: inColor, weight, opacity: 1 });

  const put = async (rows) => {
    const { data, error } = await supabase.from('satellite_strokes')
      .insert(rows.map((r) => ({ session_id: sessionId, created_by: r.created_by, thickness: r.thickness, zoom: r.zoom, points: r.points })))
      .select(STROKE);
    if (error) throw error;
    add(data);
    return data;
  };
  const erase = async (rows) => {
    const ids = rows.map((r) => r.id);
    // The IDs travel in the address, which has a limited length.
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('satellite_strokes').delete().in('id', ids.slice(i, i + 100));
      if (error) throw error;
    }
    remove(ids);
  };
  const work = async (what, job) => {
    setBusy(true);
    try { await job(); } catch (e) { onMsg(`${what} failed: ${e.message}`); } finally { setBusy(false); }
  };
  // Each step holds the lines it added or removed. Undoing one makes the opposite step.
  const did = (step) => setHistory((h) => ({ undo: [...h.undo, step], redo: [] }));
  const step = (from, to) => work(from === 'undo' ? 'Undo' : 'Redo', async () => {
    const last = history[from].at(-1);
    let rows = last.rows;
    if (last.added) await erase(rows); else rows = await put(rows);
    const opposite = { added: !last.added, rows };
    // Lines that come back have new IDs, so older steps must follow them.
    const follow = (s) => ({ ...s, rows: s.rows.map((r) => { const i = last.rows.findIndex((x) => x.id === r.id); return i < 0 ? r : rows[i]; }) });
    setHistory((h) => ({ ...h, [from]: h[from].slice(0, -1).map(follow), [to]: [...h[to].map(follow), opposite] }));
  });

  const clear = (all) => {
    const rows = strokes.filter((s) => all || s.created_by === me.id);
    if (!rows.length || !window.confirm(all ? 'Erase everyone\'s drawings on the satellite map?' : 'Erase everything you have drawn on the satellite map?')) return;
    work('Erase', async () => { await erase(rows); did({ added: false, rows }); });
  };

  // ── Drawing and erasing: one finger. Two fingers always move and zoom the map. ──
  useEffect(() => {
    const el = frame.current, m = map.current;
    let live = null; // { id, points, line } or { id, erased }
    const at = (e) => m.mouseEventToContainerPoint(e);
    const fingers = new Set();
    const stop = () => {
      live?.line?.remove();
      if (live?.erased) add([...live.erased.values()]);
      live = null;
    };
    const wipe = (e) => {
      const { strokes: all, me: my, isDM: dm, thick: size } = now.current;
      const p = at(e), reach = Math.max(10, size * 1.5);
      const hit = all.filter((s) => (dm || s.created_by === my?.id) && !live.erased.has(s.id) && readable(s) && touches(m, s, p, reach));
      if (!hit.length) return;
      for (const s of hit) live.erased.set(s.id, s);
      remove(hit.map((s) => s.id));
    };
    const down = (e) => {
      fingers.add(e.pointerId);
      if (fingers.size > 1) { stop(); return; }
      const { mode: doing, thick: size, mine: inColor } = now.current;
      if (doing === 'move' || e.button || !now.current.me || e.target.closest('.leaflet-control,.leaflet-interactive')) return;
      e.preventDefault();
      if (doing === 'erase') { live = { id: e.pointerId, erased: new Map() }; wipe(e); return; }
      const p = at(e), start = m.containerPointToLatLng(p);
      live = { id: e.pointerId, last: p, points: [[start.lat, start.lng]], size, zoom: m.getZoom(), line: newLine([start], inColor, size).addTo(m) };
    };
    const move = (e) => {
      if (live?.id !== e.pointerId) return;
      if (live.erased) { wipe(e); return; }
      const p = at(e);
      if (p.distanceTo(live.last) < 2) return;
      live.last = p;
      const spot = m.containerPointToLatLng(p);
      live.points.push([spot.lat, spot.lng]);
      live.line.addLatLng(spot);
    };
    const up = (e) => {
      fingers.delete(e.pointerId);
      if (live?.id !== e.pointerId) return;
      if (e.type === 'pointercancel') { stop(); return; }
      const done = live;
      live = null;
      if (done.erased) {
        const rows = [...done.erased.values()];
        if (!rows.length) return;
        work('Erase', async () => {
          try { await erase(rows); } catch (error) { add(rows); throw error; }
          did({ added: false, rows });
        });
        return;
      }
      if (done.points.length < 2) { done.line.remove(); return; }
      work('Draw', async () => {
        try {
          const rows = await put([{ created_by: now.current.me.id, thickness: done.size, zoom: done.zoom, points: tidyPoints(done.points) }]);
          did({ added: true, rows });
        } finally { done.line.remove(); }
      });
    };
    el.addEventListener('pointerdown', down);
    // On the window, so a line may leave the map and a lifted finger is never missed.
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // ── Tokens. Those that were never moved here wait beside the opening place. ──
  useEffect(() => {
    const m = map.current, shown = markers.current;
    const ids = new Set(tokens.map((t) => t.id));
    for (const [id, { marker }] of shown) if (!ids.has(id)) { marker.remove(); shown.delete(id); }
    let waiting = 0;
    for (const t of tokens) {
      const placed = t.lat != null && t.lng != null;
      const spot = placed ? L.latLng(t.lat, t.lng)
        : m.unproject(m.project([home.lat, home.lng], home.zoom).add([(waiting % 6 - 2.5) * 46, 60 + 46 * Math.floor(waiting++ / 6)]), home.zoom);
      const movable = isDM || t.player_id === me?.id;
      const look = [t.label, t.color, movable].join();
      let known = shown.get(t.id);
      if (known && known.movable !== movable) { known.marker.remove(); known = null; }
      if (!known) {
        const marker = L.marker(spot, { icon: icon(t, movable), draggable: movable, interactive: movable, keyboard: false }).addTo(m);
        if (movable) {
          marker.on('dragstart', () => { held.current = t.id; });
          marker.on('dragend', () => { held.current = null; place(t.id, marker.getLatLng()); });
          marker.on('dblclick', (e) => {
            L.DomEvent.stop(e);
            now.current.onRemoveToken(now.current.tokens.find((x) => x.id === t.id));
          });
        }
        shown.set(t.id, { marker, look, movable });
        continue;
      }
      if (known.look !== look) { known.marker.setIcon(icon(t, movable)); known.look = look; }
      if (held.current !== t.id) known.marker.setLatLng(spot);
    }
  }, [tokens, isDM, me?.id, home]);

  const place = async (id, { lat, lng }) => {
    const before = now.current.tokens.find((t) => t.id === id);
    const to = (where) => setTokens((all) => all.map((t) => (t.id === id ? { ...t, ...where } : t)));
    to({ lat, lng });
    const { error } = await supabase.from('battlemap_tokens').update({ lat, lng }).eq('id', id);
    if (error) { to({ lat: before?.lat ?? null, lng: before?.lng ?? null }); onMsg(`Move failed: ${error.message}`); }
  };

  const show = ({ lat, lng, zoom, extent: e }) => {
    const m = map.current;
    // Drawings are at the scale of streets, so even a single house is shown with its surroundings.
    if (zoom) m.setView([lat, lng], zoom);
    else if (e && e.ymin < e.ymax && e.xmin < e.xmax) m.fitBounds([[e.ymin, e.xmin], [e.ymax, e.xmax]], { maxZoom: 17 });
    else m.setView([lat, lng], 15);
  };
  const find = async (e) => {
    e.preventDefault();
    const text = search.text.trim();
    if (!text || search.busy) return;
    e.currentTarget.querySelector('input').blur(); // puts the keyboard away
    const point = parsePlace(text);
    if (point) { show(point); setSearch(null); return; }
    setSearch((s) => ({ ...s, busy: true, places: [], note: '' }));
    let places = [], note = '';
    try {
      places = await findPlaces(text, view.current(), info.key);
      if (!places.length) note = 'Nothing found. Try only the name of the town, or add the country.';
    } catch (error) { note = error.message; }
    if (!map.current?.getContainer().isConnected) return;
    setSearch((s) => s && { ...s, busy: false, places, note });
    if (places.length) show(places[0]);
  };

  const button = (on, tint = G.goldDim) => ({
    fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.12em', borderRadius: 3, padding: '5px 10px', cursor: 'pointer',
    border: `1px solid ${on ? G.gold : `${G.gold}66`}`, background: on ? G.goldFaint : 'transparent', color: on ? G.gold : tint,
  });
  const danger = { ...button(false, G.red), border: `1px solid ${G.red}66` };
  const off = (disabled, style) => ({ ...style, opacity: disabled ? .4 : 1, cursor: disabled ? 'default' : 'pointer' });

  return (
    <div style={{ '--line': G.border, '--accent': G.gold, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        {['move', 'draw', 'erase'].map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)} style={button(mode === m)}>{m.toUpperCase()}</button>
        ))}
        <span title="Your color" aria-label="Your color" role="img" style={{ width: 18, height: 18, borderRadius: '50%', background: mine, border: `2px solid ${G.border}` }} />
        <div style={{ display: 'flex', gap: 4 }}>
          {THICKNESSES.map((t) => (
            <button key={t} onClick={() => { setThick(t); if (mode === 'move') setMode('draw'); }} aria-label={`Thickness ${t}`} aria-pressed={t === thick}
              style={{ width: 24, height: 24, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                border: `1px solid ${t === thick ? G.gold : G.border}`, background: 'transparent', cursor: 'pointer' }}>
              <span style={{ width: 14, height: t, background: mine, borderRadius: t / 2 }} />
            </button>
          ))}
        </div>
        <button onClick={() => step('undo', 'redo')} disabled={busy || !history.undo.length} style={off(!history.undo.length, button())}>↶ UNDO</button>
        <button onClick={() => step('redo', 'undo')} disabled={busy || !history.redo.length} style={off(!history.redo.length, button())}>↷ REDO</button>
        <button onClick={() => setSearch(search ? null : { text: '', places: [], note: '' })} aria-expanded={!!search} style={button(!!search)}>🔍 FIND PLACE</button>
        <button onClick={() => map.current.setView([home.lat, home.lng], home.zoom)} title="Back to where the map opens" style={button()}>⌖ START</button>
        {onHome && <button onClick={() => onHome(view.current())} disabled={busy}
          title="Everyone's map moves to what you see now, and opens there from now on" style={button()}>BRING ALL HERE</button>}
        <button onClick={() => clear(false)} disabled={busy} style={danger}>✕ MY INK</button>
        {isDM && <button onClick={() => clear(true)} disabled={busy} style={danger}>✕ ALL INK</button>}
      </div>
      {search && (
        <form className="satellite-search" role="search" onSubmit={find}>
          <input autoFocus value={search.text} onChange={(e) => setSearch({ ...search, text: e.target.value })} enterKeyHint="search"
            aria-label="Place to find" placeholder="Town, street or landmark" autoComplete="off" maxLength={500}
            style={{ background: G.surface, border: `1px solid ${G.border}`, color: G.text }} />
          <button disabled={search.busy || !search.text.trim()} style={off(search.busy || !search.text.trim(), button())}>{search.busy ? 'SEARCHING…' : 'GO'}</button>
          <button type="button" data-back aria-label="Close the search" onClick={() => setSearch(null)} style={button()}>✕</button>
          {search.note && <p role="status" style={{ color: G.textDim }}>{search.note}</p>}
          {search.places.length > 1 && <p style={{ color: G.muted }}>Not the right one?</p>}
          {search.places.length > 1 && search.places.map((p) => (
            <button type="button" key={p.name} className="satellite-place" onClick={() => show(p)}
              style={{ border: `1px solid ${G.border}`, color: G.text }}>{p.name}</button>
          ))}
        </form>
      )}
      <div style={{ position: 'relative', border: `1px solid ${G.border}`, borderRadius: 3 }}>
        <div ref={frame} className={`satellite${mode === 'move' ? '' : ' drawing'}`} onContextMenu={(e) => e.preventDefault()} />
        {trouble && <div className="satellite-note" role="status">
          Some satellite pictures did not load. Check your connection.{isDM ? ' If it stays like this, the Esri key may have run out or reached its monthly limit.' : ''}
        </div>}
      </div>
      <div style={{ fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.12em', color: G.muted, marginTop: 6 }}>
        {busy ? 'Saving…' : mode === 'move' ? 'Drag to move, pinch to zoom. Drag tokens; double-tap yours to remove.'
          : mode === 'draw' ? 'Draw with one finger. Move and zoom with two.'
            : isDM ? 'Drag to erase any line. Move and zoom with two fingers.' : 'Drag to erase lines you drew. Move and zoom with two fingers.'}
      </div>
      <div className="satellite-people" style={{ color: G.textDim }}>
        {info.people.map((p) => (
          <span key={p.id}><i style={{ background: inkColor(p.slot) }} />{p.name}{p.dm ? ' (DM)' : ''}{p.id === me?.id ? ' (you)' : ''}</span>
        ))}
      </div>
    </div>
  );
}

// Esri's pictures, with the nearest wider one enlarged where there is no close-up.
const Pictures = L.GridLayer.extend({
  initialize(options) {
    L.setOptions(this, options);
    this.missing = new Set();
    this.on('tileunload', ({ tile }) => tile.cancel());
  },
  createTile({ x, y, z }, done) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    let image;
    tile.cancel = () => { if (image) { image.onload = image.onerror = null; image.src = ''; } };
    const load = (at) => new Promise((loaded, failed) => {
      image = new Image();
      image.onload = () => loaded(image);
      image.onerror = failed;
      image.src = L.Util.template(TILES, { ...at, token: this.options.token });
    });
    const zoom = this.options.tileSize === 128 ? z + 1 : z;
    nearestPicture({ x, y, z: zoom }, load, this.missing).then((found) => {
      if (!found) { done(new Error('No picture'), tile); return; }
      const { picture, left, top, size } = found, { naturalWidth: w, naturalHeight: h } = picture;
      tile.getContext('2d').drawImage(picture, left * w, top * h, size * w, size * h, 0, 0, 256, 256);
      done(null, tile);
    });
    return tile;
  },
  retry() {
    this.missing.clear();
    this.redraw();
  },
});

// Whether a line passes within `reach` of a point on the screen, also between its points.
function touches(m, { points }, p, reach) {
  let from = m.latLngToContainerPoint(points[0]);
  if (points.length === 1) return from.distanceTo(p) <= reach;
  for (let i = 1; i < points.length; i++) {
    const to = m.latLngToContainerPoint(points[i]);
    if (L.LineUtil.pointToSegmentDistance(p, from, to) <= reach) return true;
    from = to;
  }
  return false;
}

function icon({ label, color }, movable) {
  const html = document.createElement('div');
  html.className = 'satellite-token';
  html.textContent = (label || '?').slice(0, 2).toUpperCase();
  Object.assign(html.style, { width: '40px', height: '40px', background: color, border: `2px solid ${movable ? '#fff8' : '#0006'}` });
  return L.divIcon({ html, className: '', iconSize: [40, 40] });
}
