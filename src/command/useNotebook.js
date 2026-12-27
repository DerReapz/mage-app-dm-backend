import { useEffect, useReducer, useState } from 'react';
import { dmNotes } from '../lib/dmNotes.js';
import { createNotebook } from '../lib/notebook.js';
import { supabase } from '../lib/supabase.js';

// Keeps the DM's notes in sync for as long as the chronicle is open, on whichever tab.
export function useNotebook(session) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [book, setBook] = useState(null);
  const [email, setEmail] = useState('');
  useEffect(() => {
    const b = createNotebook(supabase, dmNotes(session.dm_id, session.id), redraw);
    setBook(b);
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email || ''), () => {});
    // Send what is left before the app goes to the background, and look again on return.
    const sync = () => void b.sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => { document.removeEventListener('visibilitychange', sync); window.removeEventListener('online', sync); b.stop(); };
  }, [session.id, session.dm_id]);
  return { book, email };
}
