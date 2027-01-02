import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { colourVars, useTheme } from '../context/ThemeContext.jsx';
import { characterSummary, chartName, describeCharacter } from '../lib/characterEdition.js';
import { useOverPage } from '../lib/overPage.js';
import { standing } from '../command/QuickCard.jsx';
import CharacterSheetView from '../screens/CharacterSheetView.jsx';
import { useShown } from './useShown.js';

const ROMAN = ['I', 'II', 'III', 'IV'];

// A page that fills its place. `near` is the spot to look at closely, from 0 to 1 on the page.
function Leaf({ near, children, ...props }) {
  const view = useRef(null);
  useLayoutEffect(() => {
    const el = view.current, paper = el.firstElementChild;
    if (near && paper) el.scrollTo(near.x * paper.offsetWidth - el.clientWidth / 2, near.y * paper.offsetHeight - el.clientHeight / 2);
  }, [near]);
  return <div className="ch-leaf"><div ref={view} className={near ? 'ch-view ch-near' : 'ch-view'} {...props}>{children}</div></div>;
}

// The pages of one player, side by side. Swiping goes from one to the next.
function Pages({ deck, Page, sheet, page, setPage, more, onLeft, onFail }) {
  const [near, setNear] = useState(null), tap = useRef(null), width = useRef(0), now = useRef(page);
  now.current = page;
  useLayoutEffect(() => {
    const el = deck.current;
    const place = () => { width.current = el.clientWidth; el.scrollTo({ left: now.current * el.clientWidth, behavior: 'instant' }); };
    place();
    const watch = new ResizeObserver(() => { if (el.clientWidth !== width.current) { setNear(null); place(); } });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  function scrolled({ currentTarget: el }) {
    if (!el.clientWidth || el.clientWidth !== width.current) return; // turning the phone is not a swipe
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== now.current) { now.current = next; setPage(next); setNear(null); }
  }
  // Two taps on the same spot look closer, and two more go back.
  function tapped(e, i) {
    const { clientX: x, clientY: y, timeStamp: at } = e, last = tap.current;
    tap.current = { x, y, at };
    if (!last || at - last.at > 350 || Math.hypot(x - last.x, y - last.y) > 40) return;
    tap.current = null;
    if (near) { setNear(null); return; }
    const box = e.currentTarget.firstElementChild.getBoundingClientRect();
    setNear({ page: i, x: (x - box.left) / box.width, y: (y - box.top) / box.height });
  }
  return <div ref={deck} className="ch-deck" onScroll={scrolled}>
    <Suspense fallback={ROMAN.map((name) => <div key={name} className="ch-leaf"><p className="ch-note">Opening the sheet…</p></div>)}>
      {ROMAN.map((name, i) => <Leaf key={name} near={near?.page === i ? near : null} onClick={(e) => tapped(e, i)}>
        <Page sheet={sheet} page={i} onLeft={onLeft} onFail={onFail} /></Leaf>)}
    </Suspense>
    {more.length > 0 && <div className="ch-leaf"><section className="ch-more"><h3>Did not fit on the pages</h3>
      <dl>{more.map(([name, text], i) => <div key={i}><dt>{name}</dt><dd>{text}</dd></div>)}</dl></section></div>}
  </div>;
}

// One player's whole sheet, over everything but the recording light and the dice.
export default function SheetViewer({ players, editor, row, first, choose, close, onOpenChart }) {
  const G = useTheme(), top = useOverPage();
  const deck = useRef(null), names = useRef(null), shut = useRef(null);
  const [page, setPage] = useState(first);
  const [left, setLeft] = useState({}); // page => the text that did not fit
  const [failed, setFailed] = useState(null);
  const { sheet, late, state, hurt, Page } = useShown(row, editor(row.id));
  const { name, supported, label } = describeCharacter(row);
  const { group, rating } = supported ? characterSummary(row) : {};
  const pages = Page && failed !== sheet;
  const onLeft = useCallback((i, list) => setLeft((all) => (!list.length && !all[row.id + i]?.length ? all : { ...all, [row.id + i]: list })), [row.id]);
  const onFail = useCallback(() => setFailed(sheet), [sheet]);
  const more = ROMAN.flatMap((_, i) => left[row.id + i] || []);

  const wider = players.filter((p) => editor(p.id)?.state().error).length; // names with more beside them
  useEffect(() => { shut.current.focus({ preventScroll: true }); }, []);
  useEffect(() => { names.current.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [row.id, wider]);
  const at = () => Math.round(deck.current.scrollLeft / deck.current.clientWidth);
  const turn = (to) => deck.current?.scrollTo({ left: to * deck.current.clientWidth, behavior: 'instant' });
  useEffect(() => {
    const key = (e) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') deck.current && turn(at() + 1);
      else if (e.key === 'ArrowLeft') deck.current && turn(at() - 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return createPortal(<section className="ch ch-sheet" role="dialog" aria-label={`${name}, character sheet`} style={{ ...colourVars(G), top }}>
    <header className="ch-bar">
      <div className="ch-who"><strong>{name}</strong>
        <small><span className={hurt ? 'ch-hurt' : ''}>{state}</span>{[late && 'may be out of date', row.profiles?.handle, ...(supported ? [group, rating] : [label])].filter(Boolean).map((t) => ' · ' + t)}</small></div>
      {pages && <nav className="ch-pages" aria-label="Pages">{[...ROMAN, ...(more.length ? ['More'] : [])].map((text, i) =>
        <button key={text} type="button" aria-pressed={page === i} aria-label={i < 4 ? `Sheet ${text}` : 'What did not fit'} onClick={() => turn(i)}>{text}</button>)}</nav>}
      {supported && <button type="button" className="ch-chart" onClick={() => onOpenChart(Math.min(page, 3))}>{chartName(row)}</button>}
      <button ref={shut} type="button" data-back className="ch-x" aria-label="Close sheet" onClick={close}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" /></svg></button>
    </header>
    <nav ref={names} className="ch-names" aria-label="Players">{players.map((p) => { const now = standing(p, editor(p.id));
      return <button key={p.id} type="button" aria-pressed={p.id === row.id} onClick={() => { setPage(Math.min(page, 3)); choose(p.id); }}>
        {describeCharacter(p).name}<small className={now && now !== 'Unhurt' ? 'ch-hurt' : ''}>{now || 'View only'}{editor(p.id)?.state().error && ' · out of date'}</small></button>; })}</nav>
    {pages ? <Pages key={row.id} {...{ deck, Page, sheet, page, setPage, more, onLeft, onFail }} />
      : <div className="ch-text"><CharacterSheetView character={row} /></div>}
  </section>, document.body);
}
