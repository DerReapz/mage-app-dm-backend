import { useEffect, useReducer, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { createRecords } from './records.js';

const TABLES = {
  dm_enemies: { key: 'mage_dm_enemy:', fields: ['session_id', 'edition_id', 'sheet', 'fight', 'removed'] },
  dm_combats: { key: 'mage_dm_combat:', fields: ['round', 'turn', 'initiative', 'removed'] },
  // What the players see of it: names in turn order.
  fight_turns: { key: 'mage_dm_turns:', fields: ['round', 'turn', 'line', 'removed'] },
};

// Keeps the DM's enemies and fights for as long as a chronicle is open, on whichever tab.
// Returns null until they are there, then { enemies, combats, turns }.
export function useEnemies(session) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [records, setRecords] = useState(null);
  useEffect(() => {
    const [enemies, combats, turns] = Object.entries(TABLES).map(([table, { key, fields }]) =>
      createRecords(supabase, { table, fields, own: { dm_id: session.dm_id }, key: key + session.dm_id + ':' }, redraw));
    const again = () => { void enemies.sync(); void combats.sync(); void turns.sync(); };
    setRecords({ enemies, combats, turns });
    // Another device of the DM shows the same fight.
    const filter = `dm_id=eq.${session.dm_id}`, any = { event: '*', schema: 'public', filter };
    const channel = supabase.channel(`enemies-${session.id}`)
      .on('postgres_changes', { ...any, table: 'dm_enemies' }, () => void enemies.sync())
      .on('postgres_changes', { ...any, table: 'dm_combats' }, () => void combats.sync())
      .subscribe((status) => { if (status === 'SUBSCRIBED') again(); });
    // Send what is left before the app goes to the background, and look again on return.
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      supabase.removeChannel(channel);
      enemies.stop(); combats.stop(); turns.stop();
    };
  }, [session.id, session.dm_id]);
  return records;
}
