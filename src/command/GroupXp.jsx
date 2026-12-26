import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { describeCharacter } from '../lib/characterEdition.js';
import { deliver, unconfirmed, xpAward } from '../lib/quickXp.js';

// XP for the whole group or some of it, in as few taps as possible. `open` holds the ids of
// the ticked characters, or null while the form is closed.
export default function GroupXp({ session, players, open, setOpen, onDone }) {
  const [amount, setAmount] = useState(1);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(() => unconfirmed(session));
  const lock = useRef(false);
  const chosen = players.filter((p) => open?.includes(p.id));

  async function send(award) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    const { error, retry: unknown } = await deliver(supabase, session, award);
    lock.current = false; setBusy(false);
    setRetry(unknown ? award : null);
    if (error) { if (!unknown) setMessage('Nobody received it. ' + error.message); return; }
    const n = Object.keys(award.args.p_targets).length;
    setMessage(`${award.label} sent to ${n} ${n === 1 ? 'character' : 'characters'}.`);
    setOpen(null); setReason('');
    onDone();
  }

  return <section className="cc-card cc-xp" aria-label="Award XP">
    {retry ? <>
      <p role="alert">{busy ? 'Sending…' : `No answer yet for ${retry.label}. Trying again is safe: nobody receives it twice.`}</p>
      <div className="cc-line"><button type="button" disabled={busy} onClick={() => send(retry)}>Try again</button></div>
    </> : !open ? <button type="button" className="cc-main" disabled={!players.length} onClick={() => { setMessage(''); setOpen(players.map((p) => p.id)); }}>Award XP to the group</button>
    : <form onSubmit={(e) => { e.preventDefault(); if (chosen.length) void send(xpAward(session, chosen, amount, reason)); }}>
      <div className="cc-step" role="group" aria-label="XP for each character">
        <span className="cc-step-name">XP each</span>
        <button type="button" aria-label="Less XP" disabled={amount <= 1} onClick={() => setAmount(amount - 1)}>−</button>
        <output>{amount}</output>
        <button type="button" aria-label="More XP" disabled={amount >= 999} onClick={() => setAmount(amount + 1)}>+</button>
      </div>
      <div className="cc-ticks">{players.map((p) => <label key={p.id}><input type="checkbox" checked={open.includes(p.id)}
        onChange={(e) => setOpen(e.target.checked ? [...open, p.id] : open.filter((id) => id !== p.id))} />{describeCharacter(p).name}</label>)}</div>
      <label>Reason (optional)<input value={reason} maxLength={500} placeholder="Session award" onChange={(e) => setReason(e.target.value)} /></label>
      <div className="cc-line">
        <button type="button" data-back disabled={busy} onClick={() => setOpen(null)}>Cancel</button>
        <button className="cc-main" disabled={busy || !chosen.length}>{busy ? 'Sending…' : `Give ${amount} XP to ${chosen.length}`}</button>
      </div>
    </form>}
    {message && <p role="status" className="cc-note">{message}</p>}
  </section>;
}
