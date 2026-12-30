import { useEffect, useReducer, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { cabalError, cabalStore, chartOf, createCabalEditor } from '../lib/cabalEditor.js';
import { chartName, describeCharacter } from '../lib/characterEdition.js';
import { Header } from '../components/SharedUI.jsx';
import { usePeopleNotes } from '../lib/peopleNotes.js';
import { People } from '../cabal/People.jsx';
import Cabal from '../cabal/Cabal.jsx';
import { chartColours } from '../cabal/cabal.js';

// One player's Cabal chart, open to changes by the DM.
export function ChartEditor({ character, sessionId }) {
  const G = useTheme();
  const [, redraw] = useReducer(n => n + 1, 0);
  const editor = useRef(null);
  const source = character.source_char_id;
  const people = usePeopleNotes(sessionId);
  useEffect(() => {
    if (!source) return undefined;
    const e = editor.current = createCabalEditor(cabalStore(supabase, { ...character, session_id: sessionId }), character.sheet, redraw);
    redraw();
    const hide = () => { if (document.hidden) void e.flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); e.stop(); editor.current = null; };
  }, [character.id, source]);
  const sheet = useRef(character.sheet);
  useEffect(() => {
    if (sheet.current === character.sheet) return;
    sheet.current = character.sheet;
    editor.current?.receive(character.sheet);
  }, [character.sheet]);
  const state = editor.current?.state();
  const chart = editor.current?.chart() || chartOf(character.sheet);
  return <div className="history-iv" style={{ ...chartColours(G), fontFamily: 'EB Garamond,serif', fontSize: 16 }}>
    <p role="status">{!source ? 'This character was shared by an old version of the player app. Ask the player to use Push Now in Settings, then you can change the chart.'
      : state?.error ? cabalError(state.error)
      : !state?.ready ? 'Opening…'
      : state.pending ? 'Saving…'
      : state.waiting ? 'Saved. It goes onto the player’s sheet when they have Mage open.'
      : 'Your changes go onto the player’s sheet.'}</p>
    <People.Provider value={people}><Cabal chart={chart} change={fn => editor.current?.change(fn)} /></People.Provider>
  </div>;
}

export default function CabalScreen({ character, sessionId, onBack }) {
  const G = useTheme();
  return <div style={{ minHeight: '100dvh', background: G.bg, paddingBottom: 40 }}>
    <Header title={describeCharacter(character).name}
      subtitle={chartName(character) + (character.profiles?.handle ? ' · ' + character.profiles.handle : '')} onBack={onBack} />
    <div style={{ padding: '14px 16px 0' }}><ChartEditor character={character} sessionId={sessionId} /></div>
  </div>;
}
