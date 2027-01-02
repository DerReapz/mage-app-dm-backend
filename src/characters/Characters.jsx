import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { colourVars, useTheme } from '../context/ThemeContext.jsx';
import { describeCharacter } from '../lib/characterEdition.js';
import { pools } from './characters.js';
import SheetViewer from './SheetViewer.jsx';
import { useShown } from './useShown.js';
import './characters.css';

function Tile({ row, editor, open }) {
  const { sheet, values, late, state, hurt, Page } = useShown(row, editor);
  const [failed, setFailed] = useState(null); // the sheet that could not be drawn
  const numbers = pools(row, values);
  return <button type="button" className="ch-tile" data-character={row.id} onClick={open}>
    <span className="ch-head">
      <strong>{describeCharacter(row).name}</strong>
      <small><span>{row.profiles?.handle}</span><span className={hurt ? 'ch-hurt' : ''}>{state}</span></small>
      {numbers.length > 0 && <small className="ch-pools">{numbers.map(([name, value]) => <span key={name}>{name} <b>{value}</b></span>)}</small>}
      {late && <small className="ch-hurt">May be out of date</small>}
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
// `known` is false until the characters have been read once. `bar` is the tab bar, which stays on top.
export default function Characters({ session, players, editor, loading, known, bar, onOpenChart }) {
  const G = useTheme();
  const grid = useRef(null), last = useRef(null), from = useRef(null);
  const [open, setOpen] = useState(() => (left?.session === session.id ? left : null));
  useEffect(() => { left = null; }, []);
  const row = open && players.find((p) => p.id === open.id);
  // Whoever leaves the chronicle takes their sheet along.
  useEffect(() => { if (open && !row && known) setOpen(null); }, [open, row, known]);
  const over = !!row;
  if (row) last.current = row.id;
  // The page behind an open sheet waits. Afterwards it is where the DM left it, unless they went
  // on to a player whose name is out of sight there.
  useLayoutEffect(() => {
    if (!over) return undefined;
    const tabs = bar.current, page = tabs.parentElement, tiles = grid.current;
    page.inert = true;
    return () => {
      page.inert = false;
      const tile = [...tiles.children].find((t) => t.dataset.character === last.current);
      if (!tile || left) return; // `left`: a chart takes its place
      tile.focus({ preventScroll: true });
      if (last.current === from.current) return;
      const { top, bottom } = tile.firstElementChild.getBoundingClientRect(), edge = tabs.getBoundingClientRect().bottom;
      if (top < edge || bottom > window.innerHeight) window.scrollBy(0, top - tabs.offsetHeight - 12);
    };
  }, [over]);
  return <div className="ch" style={colourVars(G)}>
    {!players.length && <p className="ch-note">{loading ? 'Loading…' : !known ? 'The characters could not be loaded. They appear here once there is a connection.'
      : 'No characters yet. Tap the copy symbol beside the invite code above, then send the code to your players so they can join from Mage Player.'}</p>}
    <div ref={grid} className="ch-grid">{players.map((p) =>
      <Tile key={p.id} row={p} editor={editor(p.id)} open={() => { from.current = p.id; setOpen({ id: p.id, page: 0 }); }} />)}</div>
    {row && <SheetViewer players={players} editor={editor} row={row} first={open.page} choose={(id) => setOpen({ id, page: 0 })} close={() => setOpen(null)}
      onOpenChart={(page) => { left = { session: session.id, id: row.id, page }; onOpenChart(row); }} />}
  </div>;
}
