import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { createDiceLog } from './diceLog.js';
import Roller from './Roller.jsx';

let account = null;
const log = createDiceLog((name, args) => supabase.rpc(name, args), () => account);
window.addEventListener('online', log.flush);

const NOTES = {
  waiting: 'Not sent yet. Rolls are sent as soon as you are online.',
  refused: 'The last roll could not be saved, so nobody else sees it.',
  missing: 'Your rolls need database update 026. Until then nobody else sees them.',
};

// The DM's own dice, on every page of a chronicle.
export default function DmRoller({ sessionId, userId }) {
  account = userId;
  const [everyone, setEveryone] = useState(false);
  return <Roller log={log} position="fixed" begin={() => ({ chronicles: [{ id: sessionId, roll: crypto.randomUUID() }], everyone })}
    note={(state, rolled) => rolled && (NOTES[state] || (rolled.everyone ? 'Your players see this roll.' : 'Only you see this roll.'))}>
    <div className="dice-who" role="group" aria-label="Who sees the roll">
      <button type="button" aria-pressed={!everyone} onClick={() => setEveryone(false)}>Private</button>
      <button type="button" aria-pressed={everyone} onClick={() => setEveryone(true)}>Public</button>
    </div>
  </Roller>;
}
