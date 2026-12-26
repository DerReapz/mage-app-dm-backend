import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { bookEditions, bookError, createRulebooks, megabytes } from '../lib/rulebooks.js';
import { Card, ConfirmModal, Label } from './SharedUI.jsx';

const shelf = createRulebooks(supabase);

// The rulebooks that open from the bottom of the players' character sheets.
export default function Rulebooks({ user }) {
  const G = useTheme();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(null); // { id, text }
  const [removing, setRemoving] = useState(null);
  const file = useRef(null), target = useRef(null);

  async function load() {
    try { setFound(await shelf.load(user.id)); }
    catch (e) { setMessage(bookError(e)); }
  }
  useEffect(() => { if (open && !found) { setMessage(''); load(); } }, [open]);
  async function work(id, text, action, done) {
    setBusy({ id, text }); setMessage('');
    try { await action(); setMessage(done); }
    catch (e) { setMessage(bookError(e)); }
    await load();
    setBusy(null);
  }
  const booksOf = (id) => found.books.filter((b) => b.edition_id === id);
  function choose(event) {
    const picked = event.target.files[0], id = target.current;
    event.target.value = '';
    if (!picked) return;
    work(id, 'Uploading…', () => shelf.upload(id, picked, booksOf(id), (part) =>
      setBusy({ id, text: `Uploading ${Math.floor(part * 100)}% of ${megabytes(picked.size)}. Keep Mage open.` })),
    'Uploaded. Your players can open it from their sheets now.');
  }
  const button = { fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: '.08em', minHeight: 40, padding: '6px 12px', borderRadius: 3,
    border: `1px solid ${G.gold}55`, background: 'transparent', color: G.gold, cursor: 'pointer' };
  return <Card>
    <button aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center',
      minHeight: 40, padding: 0, border: 0, background: 'transparent', color: G.goldDim, cursor: 'pointer' }}>
      <Label style={{ margin: 0 }}>Rulebooks</Label><span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    {open && <div style={{ fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
      <p style={{ color: G.textDim, margin: '4px 0 8px' }}>Upload a PDF once. It opens from the bottom of the character sheets of everyone in your chronicles, and nobody else can get it.</p>
      {!found && !message && <p style={{ color: G.muted }}>Loading…</p>}
      {found && !found.allowed && <p style={{ color: G.gold }}>Uploading isn’t switched on for your account yet. Ask the maker of Mage to add you.</p>}
      <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="Rulebook PDF" hidden onChange={choose} />
      {found && bookEditions.map(({ id, label }) => {
        const [book] = booksOf(id).sort((a, b) => b.ready - a.ready);
        return <div key={id} role="group" aria-label={label} style={{ borderTop: `1px solid ${G.border}`, padding: '8px 0' }}>
          <div style={{ color: G.text }}>{label}</div>
          {busy?.id === id ? <div role="status" style={{ color: G.gold, padding: '6px 0' }}>{busy.text}</div> : <>
            {book && <div style={{ color: G.textDim, fontSize: 14 }}>{book.name} · {book.ready ? megabytes(book.bytes) : 'upload not finished'}</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
              {found.allowed && <button style={button} disabled={!!busy} onClick={() => { target.current = id; file.current.click(); }}>{book ? 'Replace' : 'Upload PDF'}</button>}
              {book && <button style={{ ...button, color: G.red, borderColor: `${G.red}88` }} disabled={!!busy} onClick={() => setRemoving({ id, label })}>Remove</button>}
            </div>
          </>}
        </div>;
      })}
      {found?.books.length > 0 && <p style={{ color: G.muted, fontSize: 14, margin: '4px 0' }}>
        {megabytes(found.books.reduce((sum, b) => sum + b.bytes, 0))} of storage used in total.</p>}
      <p role="status" style={{ color: G.gold, margin: '6px 0 0' }}>{message}</p>
      {!found && message && <button style={button} onClick={() => { setMessage(''); load(); }}>Try again</button>}
    </div>}
    <ConfirmModal message={removing ? `Remove the rulebook for ${removing.label}? Players who have it keep it on their phones.` : null}
      onCancel={() => setRemoving(null)}
      onConfirm={() => {
        const { id } = removing;
        setRemoving(null);
        work(id, 'Removing…', async () => { for (const book of booksOf(id)) await shelf.remove(book); }, 'Removed.');
      }} />
  </Card>;
}
