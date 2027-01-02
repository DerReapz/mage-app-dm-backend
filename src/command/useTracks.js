import { useEffect, useReducer, useRef } from 'react';
import { supabase } from '../lib/supabase.js';
import { cabalStore, createCabalEditor, trackKind } from '../lib/cabalEditor.js';
import { describeCharacter } from '../lib/characterEdition.js';
import { tracksOf } from '../tracks/tracks.js';

const adjustable = (row) => !!row.source_char_id && describeCharacter(row).supported && Object.keys(tracksOf(row.edition_id)).length > 0;

// One editor for each character with tracks, kept while Command or Characters is open, so that
// every part of them shows the same numbers. Returns id => editor.
export function useTracks(rows, sessionId) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const editors = useRef(new Map()); // character id -> { editor, source, edition, sheet }
  useEffect(() => {
    const open = editors.current, here = new Set();
    for (const row of rows) {
      if (!adjustable(row)) continue;
      here.add(row.id);
      const now = open.get(row.id);
      if (now && now.source === row.source_char_id && now.edition === row.edition_id) {
        if (now.sheet !== row.sheet) { now.sheet = row.sheet; now.editor.receive(row.sheet); }
        continue;
      }
      now?.editor.stop();
      open.set(row.id, { source: row.source_char_id, edition: row.edition_id, sheet: row.sheet,
        editor: createCabalEditor(cabalStore(supabase, { ...row, session_id: sessionId }, 'sheet_edits'), row.sheet, redraw, { kind: trackKind(row.edition_id) }) });
    }
    for (const [id, { editor }] of open) if (!here.has(id)) { editor.stop(); open.delete(id); }
    redraw();
  }, [rows, sessionId]);
  useEffect(() => {
    const open = editors.current;
    const hide = () => { if (document.hidden) for (const { editor } of open.values()) void editor.flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      for (const { editor } of open.values()) editor.stop();
      open.clear();
    };
  }, [sessionId]);
  return (id) => editors.current.get(id)?.editor;
}
