import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { lootMissing } from '../lib/loot.js';
import { NO_INK, STROKE, inkColor, inkWidth, readStrokes, readable, tidyPoints } from '../satellite/satellite.js';
import { pinPicture, toEarth, touches } from './google.js';

const TABLE = 'google_strokes';
const THICKNESSES = [2, 4, 8, 14];

// Drawings and markers on Google's map, live for everyone in the chronicle. They are not
// those of the satellite map. frame: the element the map fills. idle: Street View is open
// or a tap is awaited for it, so nothing can be drawn.
export default function GoogleInk({ google, frame, sessionId, me, isDM, people, onPeople, idle, onDraw, onMsg, button }) {
  const G = useTheme();
  const { map } = google;
  const [strokes, setStrokes] = useState(null); // null before database update 029
  const [mode, setMode] = useState('move'); // move | draw | pin | erase
  const [thick, setThick] = useState(THICKNESSES[1]);
  const [mineToUndo, setMineToUndo] = useState([]);
  const [busy, setBusy] = useState(false);
  const shown = useRef(new Map()), sheet = useRef(null), now = useRef({});

  const color = (id) => { const p = people.find((x) => x.id === id); return p ? inkColor(p.slot) : NO_INK; };
  const mine = color(me?.id);
  now.current = { mode, thick, strokes, mine, me, isDM };

  useEffect(() => { if (idle) setMode('move'); }, [idle]);

  const add = (rows) => setStrokes((all) => {
    const have = new Set(all?.map((s) => s.id));
    return [...(all || []), ...rows.filter((s) => !have.has(s.id))];
  });
  const remove = (ids) => setStrokes((all) => all && all.filter((s) => !ids.includes(s.id)));

  useEffect(() => {
    let gone = false;
    const load = () => readStrokes(supabase, sessionId, TABLE).then((rows) => { if (!gone) setStrokes(rows); },
      (e) => { if (!gone && !lootMissing(e)) onMsg(`Drawings did not load: ${e.message}`); });
    load();
    const channel = supabase.channel(`google-${sessionId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: TABLE, filter: `session_id=eq.${sessionId}` }, ({ new: row }) => add([row]))
      // A deletion carries only the ID, so it cannot be filtered by chronicle.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: TABLE }, ({ old }) => remove([old.id]))
      // Also after a lost connection, for what was missed.
      .subscribe((status) => { if (status === 'SUBSCRIBED') load(); });
    return () => { gone = true; supabase.removeChannel(channel); };
  }, [sessionId]);

  // Someone who joined while this was open has no color here yet.
  const asked = useRef(new Set());
  useEffect(() => {
    const unknown = (strokes || []).map((s) => s.created_by).filter((id) => id && !people.some((p) => p.id === id) && !asked.current.has(id));
    if (!unknown.length) return;
    unknown.forEach((id) => asked.current.add(id));
    onPeople();
  }, [strokes, people]);

  const newLine = (path, inColor, weight) => new google.Polyline({
    map, path: path.map(([lat, lng]) => ({ lat, lng })), strokeColor: inColor, strokeWeight: weight, clickable: false, geodesic: false,
  });

  useEffect(() => {
    const drawn = shown.current, wanted = new Map((strokes || []).filter(readable).map((s) => [s.id, s]));
    for (const [id, { on }] of drawn) if (!wanted.has(id)) { on.setMap(null); drawn.delete(id); }
    for (const [id, s] of wanted) {
      const inColor = color(s.created_by), old = drawn.get(id);
      if (old?.inColor === inColor) continue;
      old?.on.setMap(null);
      // Street View shows the markers of the map too, but not the lines.
      const on = s.points.length > 1 ? newLine(s.points, inColor, inkWidth(s.thickness, s.zoom, map.getZoom()))
        : new google.Marker({ map, position: { lat: s.points[0][0], lng: s.points[0][1] }, icon: pinPicture(inColor), clickable: false,
          title: people.find((p) => p.id === s.created_by)?.name || '' });
      drawn.set(id, { on, s, inColor });
    }
  }, [strokes, people]);

  useEffect(() => {
    const zoomed = map.addListener('zoom_changed', () => {
      for (const { on, s } of shown.current.values()) if (s.points.length > 1) on.setOptions({ strokeWeight: inkWidth(s.thickness, s.zoom, map.getZoom()) });
    });
    return () => {
      zoomed.remove();
      for (const { on } of shown.current.values()) on.setMap(null);
      shown.current.clear();
    };
  }, []);

  const work = async (what, job) => {
    setBusy(true);
    try { await job(); } catch (e) { onMsg(`${what} failed: ${e.message}`); } finally { setBusy(false); }
  };
  const put = (points, zoom) => work('Draw', async () => {
    const { data, error } = await supabase.from(TABLE)
      .insert({ session_id: sessionId, created_by: now.current.me.id, thickness: now.current.thick, zoom, points: tidyPoints(points) }).select(STROKE);
    if (error) throw error;
    add(data);
    setMineToUndo((all) => [...all, data[0].id]);
  });
  const erase = (rows) => work('Erase', async () => {
    const ids = rows.map((r) => r.id);
    remove(ids);
    // The IDs travel in the address, which has a limited length.
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from(TABLE).delete().in('id', ids.slice(i, i + 100));
      if (error) { add(rows); throw error; }
    }
    setMineToUndo((all) => all.filter((id) => !ids.includes(id)));
  });
  const undo = () => {
    const id = mineToUndo.at(-1), row = strokes.find((s) => s.id === id);
    if (row) erase([row]); else setMineToUndo((all) => all.slice(0, -1));
  };
  const clear = (all) => {
    const rows = strokes.filter((s) => all || s.created_by === me.id);
    if (rows.length && window.confirm(all ? 'Erase everyone\'s drawings and markers on Google Maps?' : 'Erase everything you have drawn on Google Maps?')) erase(rows);
  };

  // ── Drawing. While a tool is chosen, a sheet over the map catches the finger. ──
  const live = useRef(null); // { id, points, last, line, view } or { id, erased, view }
  const at = (e) => { const box = sheet.current.getBoundingClientRect(); return [e.clientX - box.left, e.clientY - box.top]; };
  const wipe = (p) => {
    const reach = Math.max(10, thick * 1.5);
    for (const s of now.current.strokes) {
      if ((!isDM && s.created_by !== me.id) || live.current.erased.has(s.id) || !readable(s) || !touches(s.points, p, reach, live.current.view)) continue;
      live.current.erased.set(s.id, s);
      shown.current.get(s.id)?.on.setMap(null);
    }
  };
  const stop = () => {
    live.current?.line?.setMap(null);
    live.current?.erased?.forEach((s) => shown.current.get(s.id)?.on.setMap(map));
    live.current = null;
  };
  useEffect(() => stop, [mode]);
  const down = (e) => {
    if (live.current) { stop(); return; } // a second finger
    if (e.button) return;
    e.preventDefault();
    const { lat, lng } = map.getCenter().toJSON(), p = at(e);
    const view = { lat, lng, zoom: map.getZoom(), width: sheet.current.clientWidth, height: sheet.current.clientHeight };
    if (mode === 'pin') { put([toEarth(p, view)], view.zoom); return; }
    sheet.current.setPointerCapture(e.pointerId);
    live.current = { id: e.pointerId, view };
    if (mode === 'erase') { live.current.erased = new Map(); wipe(p); return; }
    const start = toEarth(p, view);
    Object.assign(live.current, { last: p, points: [start], line: newLine([start], mine, thick) });
  };
  const move = (e) => {
    const l = live.current;
    if (l?.id !== e.pointerId) return;
    const p = at(e);
    if (l.erased) { wipe(p); return; }
    if (Math.hypot(p[0] - l.last[0], p[1] - l.last[1]) < 2) return;
    l.last = p;
    l.points.push(toEarth(p, l.view));
    l.line.setPath(l.points.map(([lat, lng]) => ({ lat, lng })));
  };
  const up = async (e) => {
    const l = live.current;
    if (l?.id !== e.pointerId) return;
    if (e.type === 'pointercancel') { stop(); return; }
    live.current = null;
    if (l.erased) { if (l.erased.size) erase([...l.erased.values()]); return; }
    if (l.points.length > 1) await put(l.points, l.view.zoom);
    l.line.setMap(null);
  };

  if (!strokes || !me) return null;
  const danger = { ...button(false), color: G.red, border: `1px solid ${G.red}66` };
  const pick = (next) => { setMode(next); if (next !== 'move') onDraw(); };
  return (
    <>
      {!idle && (
        <div className="google-bar">
          {[['move', 'MOVE'], ['draw', 'DRAW'], ['pin', 'MARKER'], ['erase', 'ERASE']].map(([m, name]) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => pick(m)} style={button(mode === m)}>{name}</button>
          ))}
          <span title="Your color" aria-label="Your color" role="img" style={{ width: 18, height: 18, borderRadius: '50%', background: mine, border: `2px solid ${G.border}` }} />
          <div style={{ display: 'flex', gap: 4 }}>
            {THICKNESSES.map((t) => (
              <button type="button" key={t} onClick={() => { setThick(t); if (mode !== 'erase') pick('draw'); }} aria-label={`Thickness ${t}`} aria-pressed={t === thick}
                style={{ width: 24, height: 24, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                  border: `1px solid ${t === thick ? G.gold : G.border}`, background: 'transparent', cursor: 'pointer' }}>
                <span style={{ width: 14, height: t, background: mine, borderRadius: t / 2 }} />
              </button>
            ))}
          </div>
          <button type="button" onClick={undo} disabled={busy || !mineToUndo.length} style={button(false, !mineToUndo.length)}>↶ UNDO</button>
          <button type="button" onClick={() => clear(false)} disabled={busy} style={danger}>✕ MY INK</button>
          {isDM && <button type="button" onClick={() => clear(true)} disabled={busy} style={danger}>✕ ALL INK</button>}
        </div>
      )}
      {frame && mode !== 'move' && !idle && createPortal(
        <div ref={sheet} className="google-sheet" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />, frame)}
    </>
  );
}
