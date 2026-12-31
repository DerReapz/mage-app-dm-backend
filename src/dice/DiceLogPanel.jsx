import { useEffect, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { Rolled } from './Dice.jsx';

const PAGE = 30;
const missing = (error) => ['PGRST205', '42P01'].includes(error.code);
function when(at) {
  const date = new Date(at), time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time
    : date.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + time;
}

// The rolls of a chronicle, newest first and live. The database decides which: the DM reads
// all of them, and players what the DM rolled for everyone. `dmId` marks the DM's own rolls.
// Keep this file identical in the player and DM apps.
export default function DiceLogPanel({ sessionId, dmId, empty }) {
  const G = useTheme();
  const [rolls, setRolls] = useState(null);
  const [limit, setLimit] = useState(PAGE);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let gone = false, asked = 0;
    const load = async () => {
      const turn = ++asked;
      const { data, error: problem } = await supabase.from('dice_rolls')
        .select('*').eq('session_id', sessionId)
        .order('created_at', { ascending: false }).order('id').limit(limit + 1);
      if (gone || turn !== asked) return; // A newer answer is on its way.
      setError(!problem ? '' : missing(problem) ? 'The Dice Log needs database update 025.' : 'The Dice Log did not load: ' + problem.message);
      if (problem) return;
      setRolls(data.slice(0, limit));
      setMore(data.length > limit);
    };
    load();
    const channel = supabase.channel(`dice-${sessionId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dice_rolls', filter: `session_id=eq.${sessionId}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dice_rolls', filter: `session_id=eq.${sessionId}` }, load)
      // Also after a lost connection, for what was missed.
      .subscribe((status) => { if (status === 'SUBSCRIBED') load(); });
    return () => { gone = true; supabase.removeChannel(channel); };
  }, [sessionId, limit]);

  const note = { color: G.goldDim, fontStyle: 'italic', textAlign: 'center', margin: '24px 0' };
  return <section aria-label="Dice Log">
    {error && <p role="alert" style={{ ...note, color: G.text }}>{error}</p>}
    {!rolls && !error && <p style={note}>Loading…</p>}
    {rolls?.length === 0 && <p style={note}>{empty}</p>}
    {rolls?.map((roll) => <article key={roll.id} className="dice-entry">
      <header>
        <div><strong>{roll.player_name}</strong>{roll.character_name && <span> as {roll.character_name}</span>}
          {dmId === roll.player_id && <span className="dice-tag">{roll.is_public ? 'Public' : 'Private'}</span>}</div>
        <time dateTime={roll.created_at}>{when(roll.created_at)}</time>
      </header>
      {roll.action && <p className="dice-for">{roll.action}</p>}
      <Rolled roll={roll} />
    </article>)}
    {more && <button onClick={() => setLimit((n) => n + PAGE)} style={{ display: 'block', margin: '0 auto 20px', minHeight: 44, padding: '8px 18px',
      cursor: 'pointer', borderRadius: 3, border: `1px solid ${G.gold}55`, background: 'transparent', color: G.gold, fontFamily: 'Cinzel,serif', fontSize: 12 }}>Show older rolls</button>}
  </section>;
}
