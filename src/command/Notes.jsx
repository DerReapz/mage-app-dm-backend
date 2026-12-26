import { useEffect, useReducer, useRef } from 'react';
import { supabase } from '../lib/supabase.js';
import { createNote } from '../lib/dmNotes.js';
import { lootMissing } from '../lib/loot.js';

// The DM's private notes on the chronicle, or on one character.
export default function Notes({ userId, sessionId, subject, label }) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const note = useRef(null);
  useEffect(() => {
    const n = note.current = createNote(supabase, { userId, sessionId, subject }, redraw);
    redraw();
    const seen = () => { if (document.hidden) void n.flush(); else n.refresh(); };
    document.addEventListener('visibilitychange', seen);
    return () => { document.removeEventListener('visibilitychange', seen); n.stop(); note.current = null; };
  }, [userId, sessionId, subject]);
  const { ready, error, saved, saving } = note.current?.state() || {};
  return <div className="cc-notes">
    <label>{label}<textarea rows={12} value={note.current?.text() || ''} readOnly={!ready} maxLength={100000}
      placeholder={ready ? 'Plots, secrets, reminders…' : ''} onChange={(e) => note.current.edit(e.target.value)} /></label>
    <p role="status" className="cc-note">{error ? (lootMissing(error) ? 'Notes need database update 032.'
      : ready ? 'Not saved online yet. Kept on this device, trying again.' : 'No connection. Trying again.')
      : !ready ? 'Opening…' : saving || !saved ? 'Saving…' : 'Saved. Only you can read this.'}</p>
  </div>;
}
