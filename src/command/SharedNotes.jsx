import { useEffect, useState } from 'react';
import { lootMissing } from '../lib/loot.js';
import { supabase } from '../lib/supabase.js';

const EVERY = 30000;

// Such as 26 Dec, 21:40, with the year only when it is another one.
function written(at) {
  const date = new Date(at), year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleString([], { day: 'numeric', month: 'short', year, hour: '2-digit', minute: '2-digit' });
}

// The notes that a player lets the DM of this chronicle read, from the notebook in Mage Player.
// They cannot be changed here.
export default function SharedNotes({ session, player }) {
  const [notes, setNotes] = useState(null), [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    async function read() {
      if (document.hidden) return;
      const answer = await supabase.rpc('shared_notes', { p_session: session, p_player: player });
      if (!live) return;
      if (!answer.error) setNotes(answer.data);
      setError(answer.error);
    }
    void read();
    const timer = setInterval(read, EVERY);
    document.addEventListener('visibilitychange', read);
    window.addEventListener('online', read);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', read); window.removeEventListener('online', read); };
  }, [session, player]);

  const instead = lootMissing(error) ? 'Shared notes need database update 035.'
    : !notes ? error && 'No connection. Trying again.'
    : !notes.length && 'Nothing yet. Players can share a note from the notebook in Mage Player.';
  return <section className="cc-shared" aria-labelledby="cc-shared">
    <h3 id="cc-shared">Shared by the player</h3>
    {instead ? <p className="cc-note">{instead}</p> : notes?.map((note) => <details key={note.subject}>
      <summary><span>{note.title || (note.subject ? 'Untitled' : 'General notes')}</span><time dateTime={note.updated_at}>{written(note.updated_at)}</time></summary>
      <p>{note.content || 'Nothing written yet.'}</p>
    </details>)}
  </section>;
}
