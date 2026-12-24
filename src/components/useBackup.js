import { useState } from 'react';
import { backupChronicle } from '../lib/backup.js';
import { supabase } from '../lib/supabase.js';
import { transcriptError } from '../lib/transcripts.js';

// Lives in App: a backup with many maps goes on while the DM opens a chronicle,
// and its result has to show there too.
export function useBackup() {
  const [saving, setSaving] = useState(null); // the chronicle's ID
  const [message, setMessage] = useState('');
  const start = async (session, userId) => {
    setSaving(session.id);
    let text;
    try {
      const { message: saved, missing } = await backupChronicle(supabase, session, userId);
      text = saved;
      if (missing.length) window.alert(`${saved}\n\nThese map pictures could not be loaded, so the backup is without them: ${missing.join(', ')}`);
    } catch (e) { text = transcriptError(e); }
    setSaving(null);
    setMessage(text);
    setTimeout(() => setMessage(''), 5000);
  };
  return { saving, message, start };
}
