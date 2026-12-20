import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { describeCharacter } from '../lib/characterEdition.js';
import { useTheme } from '../context/ThemeContext.jsx';

const errorText = err => ['PGRST205','PGRST202','42P01'].includes(err.code)
  ? 'Rewards require database migration 017.' : err.message;

export default function RewardsPanel({ session, rows, loading, refresh }) {
  const G = useTheme();
  const key = 'mage-reward-retry-' + session.dm_id + '-' + session.id;
  const [selected, select] = useState([]);
  const [kind, setKind] = useState('xp');
  const [quantity, setQuantity] = useState('1');
  const [item, setItem] = useState('');
  const [note, setNote] = useState('');
  const [history, setHistory] = useState([]);
  const [limit, setLimit] = useState(25);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
  });
  const lock = useRef(false);
  const [tick, invalidate] = useState(0);
  const recipients = rows.filter(r => r.edition_id === 'mage-ascension-2e' && r.schema_version === 1 &&
    r.source_char_id && describeCharacter(r).supported);
  const matches = row => selected.some(s => s.id === row.id && s.source === row.source_char_id);
  const choices = recipients.filter(matches);
  const xp = kind === 'xp';
  const field = { display:'block', width:'100%', boxSizing:'border-box', margin:'5px 0 12px',
    background:G.surface, border:'1px solid '+G.border, color:G.text, borderRadius:6, padding:11, fontSize:16 };
  const button = { ...field, width:'auto', margin:0, color:G.gold, cursor:'pointer', minHeight:44 };
  const rowStyle = { display:'flex', flexWrap:'wrap', gap:8, alignItems:'center' };
  const entry = r => ({ id:r.id, source:r.source_char_id });
  useEffect(() => {
    let active = true;
    async function load() {
      const result = await supabase.from('dm_rewards').select('*').eq('session_id', session.id)
        .order('created_at',{ascending:false}).order('id').limit(limit+1);
      if (!active) return;
      setError(result.error ? errorText(result.error) : '');
      if (!result.error) setHistory(result.data);
    }
    load();
    const timer = setInterval(load,15000);
    return () => { active=false; clearInterval(timer); };
  },[session.id,limit,tick]);

  async function send(payload) {
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    setMessage('');
    try {
      sessionStorage.setItem(key, JSON.stringify(payload));
      setRetry(payload);
      const {data,error} = await supabase.rpc('send_rewards',payload);
      if (error) {
        // A Postgres error rolls back the whole batch. Network failures are ambiguous.
        if (/^[0-9A-Z]{5}$/.test(error.code || '') || error.code === 'PGRST202') clearRetry();
        throw error;
      }
      clearRetry();
      setMessage((payload.p_kind==='xp' ? 'XP awarded' : 'Item offered') + ' to ' + data + (data===1?' character.':' characters.'));
      select([]); setItem(''); setNote(''); setQuantity('1');
      refresh();
    } catch (err) { setMessage(errorText(err)); }
    finally { lock.current=false; setBusy(false); invalidate(n=>n+1); }
  }
  function clearRetry() { sessionStorage.removeItem(key); setRetry(null); }
  const valid = choices.length>0 && choices.length===selected.length && !loading && !busy && !error &&
    (xp ? note.trim() : item.trim() && !/^[0-9]+ × /.test(item.trim()));
  function submit(event) {
    event.preventDefault();
    if (!valid) return;
    send({ p_session:session.id, p_request:crypto.randomUUID(), p_kind:kind,
      p_targets:Object.fromEntries(choices.map(c=>[c.id,c.source_char_id])),
      p_quantity:Number(quantity), p_item:xp?'':item.trim(), p_note:note.trim() });
  }
  return <section style={{color:G.text,padding:16,maxWidth:720,margin:'auto',overflowWrap:'anywhere'}}>
    <h2 style={{color:G.gold}}>Chronicle rewards</h2>
    {error && <p role="alert">{error}</p>}
    {retry ? <div>
      <p>{busy?'Sending…':'Delivery unconfirmed. Check history or retry the same request safely.'}</p>
      <p>{retry.p_quantity} × {retry.p_item || 'XP'} · {retry.p_note} · {Object.keys(retry.p_targets).length} selected</p>
      <div style={rowStyle}>
        <button style={button} disabled={busy} onClick={()=>send(retry)}>Retry delivery</button>
        <button style={button} disabled={busy} onClick={()=>{clearRetry();select([]);}}>Dismiss retry</button>
      </div>
    </div> : <form onSubmit={submit}>
      <div style={rowStyle}>
        <strong>Recipients · {choices.length} of {recipients.length}</strong>
        <button style={button} type="button" onClick={()=>select(recipients.map(entry))}>Select all</button>
        <button style={button} type="button" onClick={()=>select([])}>Clear</button>
      </div>
      <p style={{color:G.textDim}}>Only linked Second Edition characters with cloud saves can receive rewards.</p>
      {recipients.map(r=><label key={r.id} style={{...rowStyle,padding:'11px 4px',borderBottom:'1px solid '+G.border}}>
        <input type="checkbox" checked={matches(r)} onChange={e=>select([...selected.filter(s=>s.id!==r.id),...(e.target.checked?[entry(r)]:[])])}/>
        {describeCharacter(r).name} · {r.profiles?.handle || 'Player'}
      </label>)}
      {!loading && choices.length!==selected.length && <p role="alert">Roster changed. Clear and reselect recipients.</p>}
      <br/>
      <label>Reward type<select style={field} value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="xp">Experience</option><option value="item">Item</option>
      </select></label>
      {!xp && <label>Item name<input style={field} required maxLength={160} value={item} onChange={e=>setItem(e.target.value)}/></label>}
      <label>{xp?'XP per character':'Quantity per character'}<input style={field} type="number" required min="1" max="999999" step="1"
        value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
      <label>{xp?'Reason':'Description'}<textarea style={field} required={xp} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <p>{xp?'XP is added immediately, including for offline players.':'Each player must accept before the item enters Equipment (Owned).'}</p>
      <button disabled={!valid} style={{...button,width:'100%',background:G.gold,color:G.bg,opacity:valid?1:0.5}}>
        {xp?'Award XP':'Offer item'} · {choices.length} selected
      </button>
    </form>}
    <p role="status" style={{color:G.gold}}>{message}</p>
    <div style={{...rowStyle,justifyContent:'space-between'}}>
      <h3>Reward history</h3>
      <button style={button} onClick={()=>{invalidate(n=>n+1);refresh();}}>Refresh</button>
    </div>
    {!history.length && !error && <p>No rewards yet.</p>}
    {history.slice(0,limit).map(r=><article key={r.id} style={{borderTop:'1px solid '+G.border,padding:'12px 0'}}>
      <strong>{r.character_name} · {r.kind==='xp'?r.quantity+' XP':r.quantity+' × '+r.item}</strong>
      <div style={{color:G.gold}}>{r.status} · {new Date(r.created_at).toLocaleString()}</div>
      {r.note}
    </article>)}
    {history.length>limit && <button style={button} onClick={()=>setLimit(n=>n+25)}>Show earlier rewards</button>}
  </section>;
}
