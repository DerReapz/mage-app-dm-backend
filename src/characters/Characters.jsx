import { Suspense, useEffect, useRef, useState } from 'react';
import { colourVars, useTheme } from '../context/ThemeContext.jsx';
import { describeCharacter } from '../lib/characterEdition.js';
import { pools } from './characters.js';
import SheetViewer from './SheetViewer.jsx';
import { useShown } from './useShown.js';
import './characters.css';

function Tile({ row, editor, open }) {
  const { sheet, values, state, hurt, Page } = useShown(row, editor);
  const [failed, setFailed] = useState(null); // the sheet that could not be drawn
  const numbers = pools(row, values);
  return <button type="button" className="ch-tile" data-character={row.id} onClick={open}>
    <span className="ch-head">
      <strong>{describeCharacter(row).name}</strong>
      <small><span>{row.profiles?.handle}</span><span className={hurt ? 'ch-hurt' : ''}>{state}</span></small>
      {numbers.length > 0 && <small className="ch-pools">{numbers.map(([name, value]) => <span key={name}>{name} <b>{value}</b></span>)}</small>}
    </span>
    {Page && failed !== sheet ? <Suspense fallback={<span className="ch-paper" />}>
      <Page sheet={sheet} page={0} detail={1.25} onFail={() => setFailed(sheet)} /></Suspense>
      : <span className="ch-words">This sheet has no printed page. Tap to read it as text.</span>}
  </button>;
}

// Coming back from a chart returns to the sheet it was opened from.
let left = null;

// The first page of every player's sheet, side by side. One tap opens the whole sheet.
// `players` are in the order of their names, and `editor` returns the track editor of an id.
export default function Characters({ session, players, editor, loading, onOpenChart }) {
  const G = useTheme();
  const grid = useRef(null);
  const [open, setOpen] = useState(() => (left?.session === session.id ? left : null));
  useEffect(() => { left = null; }, []);
  const row = open && players.find((p) => p.id === open.id);
  // Whoever leaves the chronicle takes their sheet along.
  useEffect(() => { if (open && !row && !loading) setOpen(null); }, [open, row, loading]);
  function close(id) {
    setOpen(null);
    const tile = [...grid.current.children].find((t) => t.dataset.character === id);
    tile?.focus({ preventScroll: true });
    tile?.scrollIntoView({ block: 'nearest' });
  }
  return <div className="ch" style={colourVars(G)}>
    {!players.length && <p className="ch-note">{loading ? 'Loading…'
      : 'No characters yet. Tap the copy symbol beside the invite code above, then send the code to your players so they can join from Mage Player.'}</p>}
    <div ref={grid} className="ch-grid">{players.map((p) =>
      <Tile key={p.id} row={p} editor={editor(p.id)} open={() => setOpen({ id: p.id, page: 0 })} />)}</div>
    {row && <SheetViewer players={players} editor={editor} row={row} first={open.page} choose={(id) => setOpen({ id, page: 0 })} close={() => close(row.id)}
      onOpenChart={(page) => { left = { session: session.id, id: row.id, page }; onOpenChart(row); }} />}
  </div>;
}
