import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { canReward, describeCharacter, rewardEditions } from '../lib/characterEdition.js';
import { lootError, lootMissing, rewardFields, rewardLabel, watchLoot } from '../lib/loot.js';
import LootStatus from './LootStatus.jsx';
import RewardLibrary, { libraryColumns } from './RewardLibrary.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

const errorText = err => ['PGRST205','PGRST202','42P01'].includes(err.code)
  ? 'Rewards require database migrations 017 and 018.' : err.message;
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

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
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      return saved?.args ? saved : null;
    } catch { return null; }
  });
  const [library, setLibrary] = useState(null);  // null until database update 018 is in place
  const [libraryError, setLibraryError] = useState('');
  const [picked, setPicked] = useState([]);
  const [active, setActive] = useState([]);
  const [offer, setOffer] = useState(null);
  const [hidden, setHidden] = useState(null);
  const loot = useRef(null);
  const lock = useRef(false);
  const [tick, invalidate] = useState(0);
  const [editions, setEditions] = useState(['mage-ascension-2e']);
  const recipients = rows.filter(r => canReward(r, editions));
  const waiting = [['mummy-the-resurrection', 'Mummy', '023'], ['werewolf-the-apocalypse-2e', 'Werewolf', '027']]
    .filter(([id]) => rows.some(r => canReward(r, [id])) && !editions.includes(id));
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

  useEffect(() => {
    let active = true;
    rewardEditions(supabase).then(list => { if (active && list) setEditions(list); });
    return () => { active = false; };
  }, [session.id, tick]);

  async function loadLibrary() {
    const result = await supabase.from('reward_library').select('*').eq('session_id', session.id).order('created_at').order('id');
    setLibraryError(result.error ? lootError(result.error) : '');
    if (result.error) return false;
    setLibrary(result.data);
    setPicked(ids => ids.filter(id => result.data.some(r => r.id === id)));
    return true;
  }
  useEffect(() => {
    let shown;
    const load = async () => {
      const { data, error: failed } = await supabase.rpc('dm_loot', { p_session: session.id });
      if (failed) {
        setLibraryError(lootError(failed));
        return lootMissing(failed) ? 300000 : 5000;
      }
      setActive(data.active);
      setOffer(data.offer);
      const now = data.offer && data.offer.id + data.offer.status + data.offer.items.length;
      // The library and the history change when an offer opens, shrinks or closes.
      if (now === shown) setLibraryError('');
      else if (await loadLibrary()) { shown = now; invalidate(n => n + 1); }
      return data.offer?.status === 'open' ? 3000 : 15000;
    };
    const watch = loot.current = watchLoot(supabase, 'loot-dm-' + session.id, { filter: 'session_id=eq.' + session.id }, load);
    return () => { watch.stop(); loot.current = null; };
  }, [session.id]);
  // An offer that closed before this screen opened is old news.
  const watched = useRef(null);
  if (offer?.status === 'open') watched.current = offer.id;
  const showOffer = offer && offer.id !== hidden && offer.id === watched.current;
  const offerOpen = offer?.status === 'open';

  async function send(payload) {
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    setMessage('');
    try {
      sessionStorage.setItem(key, JSON.stringify(payload));
      setRetry(payload);
      const {data,error} = await supabase.rpc(payload.rpc,payload.args);
      if (error) {
        // A Postgres error rolls back the whole batch. Network failures are ambiguous.
        if (/^[0-9A-Z]{5}$/.test(error.code || '') || error.code === 'PGRST202') clearRetry();
        throw error;
      }
      clearRetry();
      setMessage(payload.done);
      select([]);
      if (payload.rpc==='send_rewards') { setItem(''); setNote(''); setQuantity('1'); }
      else { setPicked([]); setHidden(null); }
      await loadLibrary();
      loot.current?.refresh();
      refresh();
    } catch (err) { setMessage(errorText(err)); }
    finally { lock.current=false; setBusy(false); invalidate(n=>n+1); }
  }
  function clearRetry() { sessionStorage.removeItem(key); setRetry(null); }
  const ready = choices.length>0 && choices.length===selected.length && !loading && !busy && !error;
  const targets = () => Object.fromEntries(choices.map(c=>[c.id,c.source_char_id]));
  const valid = ready && (xp ? note.trim() : item.trim() && !/^[0-9]+ × /.test(item.trim()));
  function submit(event) {
    event.preventDefault();
    if (!valid) return;
    send({ rpc:'send_rewards', label:rewardLabel({kind,quantity:Number(quantity),item:item.trim()}),
      done:(xp ? 'XP awarded' : 'Item offered') + ' to ' + count(choices.length,'character') + '.',
      args:{ p_session:session.id, p_request:crypto.randomUUID(), p_kind:kind, p_targets:targets(),
        p_quantity:Number(quantity), p_item:xp?'':item.trim(), p_note:note.trim() } });
  }
  // Keep the library's order, so the window lists rewards as the DM sees them.
  const chosen = (library || []).filter(r => picked.includes(r.id));
  const here = choices.filter(c => active.includes(c.player_id));
  const absent = choices.filter(c => !active.includes(c.player_id)).map(c => describeCharacter(c).name);
  function sendLibrary(rpc) {
    send({ rpc, label:chosen.map(rewardLabel).join(', '),
      done:rpc==='open_loot' ? 'Offer opened. Follow it above.' : count(chosen.length,'reward') + ' sent to ' + count(choices.length,'character') + '.',
      args:{ p_session:session.id, p_request:crypto.randomUUID(), p_items:chosen.map(r=>r.id), p_targets:targets() } });
  }
  async function keep(r) {
    const { error: failed } = await supabase.from('reward_library').insert({ ...libraryColumns(r), session_id:session.id });
    setMessage(failed ? lootError(failed) : rewardLabel(r) + ' saved to your library.');
    if (!failed) loadLibrary();
  }
  return <section style={{color:G.text,padding:16,maxWidth:720,margin:'auto',overflowWrap:'anywhere'}}>
    <h2 style={{color:G.gold}}>Chronicle rewards</h2>
    {error && <p role="alert">{error}</p>}
    {showOffer && <LootStatus offer={offer} button={button} refresh={()=>loot.current?.refresh()} onDismiss={()=>setHidden(offer.id)}/>}
    {retry ? <div>
      <p>{busy?'Sending…':'Delivery unconfirmed. Check history or retry the same request safely.'}</p>
      <p>{retry.label} · {count(Object.keys(retry.args.p_targets).length,'character')}</p>
      <div style={rowStyle}>
        <button style={button} disabled={busy} onClick={()=>send(retry)}>Retry delivery</button>
        <button style={button} disabled={busy} onClick={()=>{clearRetry();select([]);}}>Dismiss retry</button>
      </div>
    </div> : <>
      {library && <RewardLibrary session={session} items={library} picked={picked} setPicked={setPicked} reload={loadLibrary}
        field={field} button={button} rowStyle={rowStyle}/>}
      {libraryError && <p role="alert">{libraryError}</p>}
      <div style={{...rowStyle,marginTop:16}}>
        <strong>Recipients · {choices.length} of {recipients.length}</strong>
        <button style={button} type="button" onClick={()=>select(recipients.map(entry))}>Select all</button>
        <button style={button} type="button" onClick={()=>select([])}>Clear</button>
      </div>
      <p style={{color:G.textDim}}>Only linked Second Edition, Mummy and Werewolf characters with cloud saves can receive rewards.</p>
      {waiting.map(([id, label, update]) => <p key={id} role="note">{label} characters need database update {update} before they can receive rewards.</p>)}
      {recipients.map(r=><label key={r.id} style={{...rowStyle,padding:'11px 4px',borderBottom:'1px solid '+G.border}}>
        <input type="checkbox" checked={matches(r)} onChange={e=>select([...selected.filter(s=>s.id!==r.id),...(e.target.checked?[entry(r)]:[])])}/>
        {describeCharacter(r).name} · {r.profiles?.handle || 'Player'}
        {library && <span style={{marginLeft:'auto',color:active.includes(r.player_id)?G.teal:G.muted}}>{active.includes(r.player_id)?'● here':'away'}</span>}
      </label>)}
      {!loading && choices.length!==selected.length && <p role="alert">Roster changed. Clear and reselect recipients.</p>}
      {chosen.length>0 && <div style={{margin:'14px 0'}}>
        <p><strong>{count(chosen.length,'reward')}</strong> · {chosen.map(rewardLabel).join(', ')}</p>
        {!choices.length && <p style={{color:G.textDim}}>Choose who can receive them.</p>}
        <button type="button" disabled={!ready} style={{...button,width:'100%',margin:'8px 0',opacity:ready?1:0.5}}
          onClick={()=>sendLibrary('send_library')}>Send to each player</button>
        <p style={{color:G.textDim}}>Everyone chosen gets their own copy.</p>
        {(()=>{
          const why = offerOpen ? 'Finish or withdraw the open offer first.' : chosen.some(r=>r.kind==='xp') ? 'XP can only be sent to each player. Untick it to let players choose.' : '';
          const ok = ready && !why;
          return <><button type="button" disabled={!ok} style={{...button,width:'100%',margin:'8px 0',background:G.gold,color:G.bg,opacity:ok?1:0.5}}
            onClick={()=>sendLibrary('open_loot')}>Let players choose</button>
          <p style={{color:G.textDim}}>{why || 'Opens a shared window where they divide these between them.'}</p>
          {!why && absent.length>0 && <p role="note">{here.length===0 ? 'Nobody chosen has the app open. The window waits until they do.'
            : 'Away: '+absent.join(', ')+'. '+(here.length===1 ? 'Only '+describeCharacter(here[0]).name+' is here and would decide alone.' : 'The others can give them items.')}</p>}</>;
        })()}
      </div>}
      <details style={{margin:'14px 0'}} open={library?undefined:true}>
      <summary style={{color:G.gold,cursor:'pointer',minHeight:44,padding:'10px 0'}}>Quick reward (without the library)</summary>
      <form onSubmit={submit}>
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
      </form></details>
    </>}
    <p role="status" style={{color:G.gold}}>{message}</p>
    <div style={{...rowStyle,justifyContent:'space-between'}}>
      <h3>Reward history</h3>
      <button style={button} onClick={()=>{invalidate(n=>n+1);refresh();}}>Refresh</button>
    </div>
    {!history.length && !error && <p>No rewards yet.</p>}
    {history.slice(0,limit).map(r=><article key={r.id} style={{borderTop:'1px solid '+G.border,padding:'12px 0'}}>
      <strong>{r.character_name} · {rewardLabel(r)}</strong>
      <div style={{color:G.gold}}>{r.status} · {new Date(r.created_at).toLocaleString()}</div>
      {[rewardFields(r),r.note].filter(Boolean).map(t=><div key={t}>{t}</div>)}
      {library && <button style={{...button,marginTop:6,padding:'6px 10px',fontSize:14}} onClick={()=>keep(r)}>Save to library</button>}
    </article>)}
    {history.length>limit && <button style={button} onClick={()=>setLimit(n=>n+25)}>Show earlier rewards</button>}
  </section>;
}
