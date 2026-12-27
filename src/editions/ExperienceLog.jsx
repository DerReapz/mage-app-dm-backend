import { useState, useRef } from 'react';
import { balance } from './mage-ascension-2e/experience.js';

export function Confirmation({ checked, onChange, children }) {
  return <label className="xp-check">
    <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)}/>
    <span>{children}</span>
  </label>;
}

// Awards, spending and the history. `award` belongs to the edition, and `children`
// draws its way of spending. It gets submit(build, reset, clear).
export default function ExperienceLog({ sheet, commit, award, starting, note, children }) {
  const status = useRef(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const xp = balance(sheet);
  const log = sheet.xpLog ?? [];
  function submit(build, reset) {
    setMessage('');
    try {
      const next = build();
      if (commit(next)) {
        reset();
        setMessage(next.xpLog.at(-1).description + ' saved. ' + balance(next) + ' XP remaining.');
      }
    } catch (e) { setMessage('Could not save XP. ' + e.message); }
    status.current?.focus();
  }
  return <>
    <section>
      <h2>Experience · {xp} XP available</h2>
      <p>DM Dashboard awards are automatic. Only enter other awards manually. XP history and notes are shared with the DM when this sheet is linked. Sheet I remains editable for corrections. Manual dot changes do not spend or refund XP.</p>
      {sheet.experience && <p>Experience notes from Sheet I · {sheet.experience}</p>}
      {!log.length && <p>{starting} Enter only the unspent balance as your first award. Notes are kept separately.</p>}
      <div ref={status} tabIndex={-1} role="status">{message}</div>
    </section>
    <div className="two">
      <section>
        <h2>Record an award</h2>
        <label>XP received<input type="number" min="1" step="1" value={amount} onChange={e => setAmount(e.target.value)}/></label>
        <label>Session or reason<input value={reason} onChange={e => setReason(e.target.value)}/></label>
        <button disabled={!Number.isSafeInteger(Number(amount)) || Number(amount) <= 0}
          onClick={() => submit(() => award(sheet, Number(amount), reason), () => {setAmount(''); setReason('');})}>
          Add XP
        </button>
        <p>{note}</p>
      </section>
      {children(submit, () => setMessage(''))}
    </div>
    <section>
      <h2>XP history</h2>
      {!log.length && <p>No awards or purchases yet.</p>}
      {log.slice().reverse().map(({change,date,description,note},i) =>
        <div className="trait" key={log.length-i}>
          <div className="row"><strong>{description}</strong><span>{change>0?'+':''}{change} XP</span></div>
          <small>{date.slice(0,10)} UTC{note && ' · ' + note}</small>
        </div>)}
    </section>
  </>;
}
