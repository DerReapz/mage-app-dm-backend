import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { TALISMAN, lootError, rewardFields, rewardLabel } from '../lib/loot.js';

const blank = { kind: 'item', item: '', quantity: '1', note: '', details: {}, starred: false };
export const libraryColumns = ({ kind, item, quantity, note, details }) => ({
  kind, item: kind === 'xp' ? '' : item.trim(), quantity: kind === 'talisman' ? 1 : Number(quantity), note: note.trim(),
  details: kind === 'talisman' ? Object.fromEntries(TALISMAN.map(k => [k, (details[k] || '').trim()])) : {},
});

// Rewards prepared in advance for one chronicle.
export default function RewardLibrary({ session, items, picked, setPicked, reload, field, button, rowStyle }) {
  const G = useTheme();
  const [form, setForm] = useState(null);
  const [others, setOthers] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const top = useRef(null);
  useEffect(() => {
    let live = true;
    supabase.from('game_sessions').select('id,name').eq('dm_id', session.dm_id).neq('id', session.id).order('name')
      .then(({ data }) => { if (live) setOthers(data || []); });
    return () => { live = false; };
  }, [session.id]);

  async function change(query, done = '') {
    setBusy(true); setMessage('');
    const { error } = await query;
    setMessage(error ? lootError(error) : done);
    if (!error) await reload();
    setBusy(false);
    return !error;
  }
  const table = () => supabase.from('reward_library');
  const set = patch => setForm(f => ({ ...f, ...patch }));
  async function save(event) {
    event.preventDefault();
    const row = libraryColumns(form);
    const ok = await change(form.id ? table().update(row).eq('id', form.id)
      : table().insert({ ...row, starred: form.starred, session_id: session.id }), 'Saved to your library.');
    if (ok) setForm(null);
  }
  const edit = r => {
    setForm({ ...r, quantity: String(r.quantity) });
    setTimeout(() => top.current?.scrollIntoView({ block: 'nearest' }));
  };
  const named = form?.kind !== 'xp', talisman = form?.kind === 'talisman';
  return <div>
    <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
      <h3 style={{ color: G.gold }}>Library</h3>
      {!form && <button type="button" style={button} onClick={() => { setMessage(''); setForm(blank); }}>+ Add reward</button>}
    </div>
    <p style={{ color: G.textDim }}>★ keeps a reward here after you send it. Others are removed once sent.</p>
    {form && <form ref={top} onSubmit={save} aria-label={form.id ? 'Edit reward' : 'Add reward'}
      style={{ border: '1px solid ' + G.border, borderRadius: 6, padding: 12, margin: '10px 0' }}>
      <label>Type<select style={field} value={form.kind} onChange={e => set({ kind: e.target.value })}>
        <option value="item">Item</option><option value="talisman">Talisman</option><option value="xp">Experience</option>
      </select></label>
      {named && <label>Name<input style={field} required maxLength={160} pattern="(?!\s*[0-9]+ × ).*\S.*" title="Put amounts in Quantity, not in the name"
        value={form.item} onChange={e => set({ item: e.target.value })}/></label>}
      {talisman ? TALISMAN.map(k => <label key={k}>{k}<input style={field} maxLength={k === 'Appearance' ? 500 : 20} value={form.details[k] || ''}
        onChange={e => set({ details: { ...form.details, [k]: e.target.value } })}/></label>)
        : <label>{named ? 'Quantity' : 'XP'}<input style={field} type="number" required min="1" max="999999" step="1"
          value={form.quantity} onChange={e => set({ quantity: e.target.value })}/></label>}
      <label>{named ? 'Description (optional)' : 'Reason'}<textarea style={field} required={!named} maxLength={500}
        value={form.note} onChange={e => set({ note: e.target.value })}/></label>
      <div style={rowStyle}>
        <button style={button} disabled={busy}>{form.id ? 'Save changes' : 'Save to library'}</button>
        <button type="button" data-back style={button} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form>}
    {items.length === 0 && !form && <p style={{ margin: '10px 0' }}>Nothing prepared yet. Add rewards here before the session.</p>}
    {items.map(r => <div key={r.id} style={{ borderTop: '1px solid ' + G.border, padding: '8px 0' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <label style={{ display: 'flex', gap: 10, flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', cursor: 'pointer' }}>
          <input type="checkbox" checked={picked.includes(r.id)} style={{ width: 20, height: 20, flex: 'none' }}
            onChange={e => setPicked(e.target.checked ? [...picked, r.id] : picked.filter(id => id !== r.id))}/>
          <span style={{ minWidth: 0 }}><strong>{rewardLabel(r)}</strong>
            {[r.kind === 'talisman' && 'Talisman', rewardFields(r), r.note].filter(Boolean)
              .map(t => <span key={t} style={{ display: 'block', fontSize: 14, color: G.textDim }}>{t}</span>)}</span>
        </label>
        <button type="button" aria-pressed={r.starred} aria-label={'Keep ' + rewardLabel(r) + ' after sending'} disabled={busy}
          style={{ ...button, padding: 0, width: 44, flex: 'none', fontSize: 20, color: r.starred ? G.gold : G.muted }}
          onClick={() => change(table().update({ starred: !r.starred }).eq('id', r.id))}>{r.starred ? '★' : '☆'}</button>
      </div>
      <div style={{ ...rowStyle, paddingLeft: 30 }}>
        <button type="button" aria-label={'Edit ' + rewardLabel(r)} style={{ ...button, padding: '6px 10px', fontSize: 14 }} disabled={busy} onClick={() => edit(r)}>Edit</button>
        <button type="button" aria-label={'Delete ' + rewardLabel(r)} style={{ ...button, padding: '6px 10px', fontSize: 14 }} disabled={busy} onClick={() => {
          if (window.confirm('Delete ' + rewardLabel(r) + ' from your library?')) change(table().delete().eq('id', r.id));
        }}>Delete</button>
      </div>
    </div>)}
    {picked.length > 0 && others.length > 0 && <label>Copy {picked.length} selected to another chronicle
      <select style={field} value="" disabled={busy} onChange={e => {
        const target = others.find(s => s.id === e.target.value);
        change(table().insert(items.filter(r => picked.includes(r.id))
          .map(r => ({ ...libraryColumns(r), starred: r.starred, session_id: target.id }))), 'Copied to ' + target.name + '.');
      }}>
        <option value="">Choose a chronicle</option>
        {others.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>}
    <p role="status" style={{ color: G.gold }}>{message}</p>
  </div>;
}
