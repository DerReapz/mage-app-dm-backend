import { useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { awaiting, colourOf, lootError, rewardLabel } from '../lib/loot.js';

// The Storyteller's live view of the window the players are sharing.
export default function LootStatus({ offer, button, refresh, onDismiss }) {
  const G = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = id => offer.players.find(p => p.id === id);
  const waiting = awaiting(offer);
  const free = offer.items.filter(i => !i.holder).length;
  const open = offer.status === 'open';
  const text = !open ? offer.status === 'delivered' ? 'Everyone agreed. The rewards are on their sheets.' : 'Offer withdrawn. Its rewards are back in the library.'
    : !offer.players.some(p => p.active) ? 'Nobody chosen has the app open. The window appears when they do.'
    : offer.players.some(p => p.answer === false) ? 'A player disagrees with this split.'
    : free ? free + (free === 1 ? ' reward still needs' : ' rewards still need') + ' a player.'
    : 'Waiting for ' + waiting.map(p => p.name).join(', ') + ' to confirm.';

  async function call(name, args, question) {
    if (!window.confirm(question)) return;
    setBusy(true); setError('');
    const { error: failed } = await supabase.rpc(name, args);
    if (failed) setError(lootError(failed));
    await refresh();
    setBusy(false);
  }
  return <section aria-label="Shared offer" style={{ border: '1px solid ' + G.gold, borderRadius: 6, padding: 14, margin: '12px 0', background: G.card }}>
    <h3 style={{ color: G.gold }}>{open ? 'Players are choosing' : 'Last shared offer'}</h3>
    <p role="status" style={{ margin: '6px 0' }}>{text}</p>
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {offer.items.map(i => {
        const holder = who(i.holder);
        return <li key={i.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid ' + G.border }}>
          <span style={{ flex: 1, minWidth: 0 }}>{rewardLabel(i)}
            <span style={{ display: 'block', color: holder?.active === false && open ? G.muted : G.text }}>
              {holder ? <><b style={{ color: open && !holder.active ? G.muted : colourOf(offer.players, holder.id) }}>✓ </b>{holder.name}{open && !holder.active && ' · away'}</> : '—'}</span></span>
          {open && <button type="button" style={button} disabled={busy} aria-label={'Remove ' + rewardLabel(i)}
            onClick={() => call('remove_loot', { p_item: i.id }, 'Take ' + rewardLabel(i) + ' out of this offer? It goes back to your library.')}>Remove</button>}
        </li>;
      })}
    </ul>
    {open && <p style={{ borderTop: '1px solid ' + G.border, padding: '8px 0', color: G.textDim }}>
      {offer.players.map(p => p.name + ': ' + (p.answer === false ? 'disagrees' : p.answer ? 'confirmed' : p.active ? 'choosing' : 'away')).join(' · ')}</p>}
    {error && <p role="alert">{error}</p>}
    {open ? <button type="button" style={button} disabled={busy}
      onClick={() => call('withdraw_loot', { p_offer: offer.id }, 'Withdraw this offer? Nothing is handed out and the rewards go back to your library.')}>Withdraw offer</button>
      : <button type="button" style={button} onClick={onDismiss}>Hide</button>}
  </section>;
}
