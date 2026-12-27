import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { captureZoom, playZoom, stopZoom } from './zoom.js';
import { withField } from './withField.js';
import { Frame } from './mage-ascension-2e/Fields.jsx';

// The frame around a sheet. The sheets themselves are the same files as in the player app. Their
// frame there also keeps the roster, prints and changes editions, so this one is the DM app's own:
// it shows an enemy, whose changes are kept by enemies/records.js as they are made.
const roman = ['I', 'II', 'III', 'IV'];
const card = { background: 'var(--paper)', border: '1px solid var(--line)', padding: 14, marginBottom: 12, borderRadius: 6, minWidth: 0 };
export { withField };

// `book` is one edition's sheet: its rules, section menu, page map and screens. `read` returns the
// sheet as it is now and `save` replaces it. `place` says which copy of the enemy this is.
export default function SheetShell({ book, id, read, save, place, onBack }) {
  const { validate, Overview, Screen } = book;
  const sheet = read();
  const [tab, select] = useState(0);
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 720px)').matches);
  const [part, setPart] = useState('identity');
  const [detail, setDetail] = useState('merits');
  const [overview, setOverview] = useState(true);
  const [mapPage, setMapPage] = useState(0);
  const [panel, setPanel] = useState('');
  const header = useRef(null), scroll = useRef([0, 0, 0, 0]), pendingScroll = useRef(null), zoom = useRef(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 720px)');
    const resize = () => setPhone(media.matches);
    media.addEventListener('change', resize);
    return () => { media.removeEventListener('change', resize); stopZoom(); };
  }, []);
  const showingMap = phone && overview;

  function open(value, trigger) {
    const root = header.current.closest('.second');
    if (showingMap) scroll.current[mapPage] = root.scrollTop;
    // Only a tapped table zooms in. The section menu jumps straight there.
    stopZoom();
    zoom.current = trigger ? captureZoom(root, value) : null;
    root.toggleAttribute('data-zoomed', !!zoom.current);
    const [page, section] = value.split(':'), isMap = page === 'map';
    if (isMap) setMapPage(Number(section));
    else if (+page < 4) setMapPage(+page);
    setPanel(section || '');
    if (page === '0') setPart(section);
    if (page === '1') setDetail(section);
    select(isMap ? Number(section) : Number(page));
    setOverview(isMap);
    pendingScroll.current = isMap ? scroll.current[+section] : 0;
    if (trigger) header.current.querySelector('button').focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const root = header.current.closest('.second');
    if (pendingScroll.current !== null) { root.scrollTop = pendingScroll.current; pendingScroll.current = null; }
    if (zoom.current) {
      const move = zoom.current;
      zoom.current = null;
      if (move.layer) playZoom(root, move);
      else {
        const page = captureZoom(root, move.from);
        if (page) playZoom(root, page, true);
      }
    }
  });
  function zoomOut() {
    open('map:' + mapPage);
    if (tab < 4) zoom.current = { from: tab + ':' + (tab === 0 ? part : tab === 1 ? detail : panel) };
  }
  const back = phone && !overview ? zoomOut : onBack;
  useEffect(() => {
    const escape = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) back(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  });

  const setSheet = (next) => save(typeof next === 'function' ? next(read()) : next);
  // Combat and XP changes are checked first, and say what is wrong.
  function commit(updated) {
    const next = book.settle(updated), check = validate(next);
    if (!check.valid) throw new Error(check.errors[0]);
    save(next);
    return true;
  }
  const show = (page) => (e) => { e.currentTarget.closest('.second').scrollTop = 0; select(page); };
  const validation = validate(sheet);
  const props = { sheet, patch: (path, v) => setSheet((s) => book.change(s, path, v)) };
  return <Frame player>
    <header ref={header}>
      <div className="row sheet-top">
        <button data-back aria-label={back === zoomOut ? 'Back to sheet' : undefined} onClick={back}>{back === zoomOut ? '‹ Sheet' : 'Back'}</button>
        <div className="sheet-name"><strong>{sheet.identity?.name || 'Unnamed enemy'}</strong><small>{book.label} · {place}</small></div>
      </div>
      {phone ? <div className="phone-nav" style={book.tools.length < 2 ? { gridTemplateColumns: 'minmax(0,1fr) auto' } : undefined}>
        <select aria-label="Sheet section" onChange={(e) => open(e.target.value)}
          value={showingMap ? 'map:' + mapPage : tab === 0 ? '0:' + part : tab === 1 ? '1:' + detail : tab < 4 && panel ? tab + ':' + panel : String(tab)}>
          {book.pages.map((name, i) => <option key={name} value={'map:' + i}>Sheet {roman[i]} · {name}</option>)}
          {book.menu.map(([group, items]) => <optgroup key={group} label={group}>
            {items.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </optgroup>)}
          {book.tools.map(([value, , name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        {book.tools.map(([value, name]) => <button key={value} aria-pressed={tab === value} onClick={() => open(String(value))}>{name}</button>)}
      </div> : <nav>{roman.map((label, i) => <button key={label} aria-current={i === tab} onClick={show(i)}>Sheet {label}</button>)}
        {book.tools.map(([value, name]) => <button key={value} aria-current={tab === value} onClick={show(value)}>{name}</button>)}</nav>}
    </header>
    {!validation.valid ? <p role="alert">This sheet needs review. {validation.errors[0]}</p> : showingMap ? <>
      <nav aria-label="Sheet pages">{roman.map((label, i) =>
        <button key={label} aria-current={mapPage === i} onClick={() => open('map:' + i)}>Sheet {label}</button>)}</nav>
      <Overview sheet={sheet} page={mapPage} open={open} />
    </> : <Screen {...{ open, tab, part, setPart, detail, panel, phone, props, charId: id, sheet, setSheet, commit, card }} settings={() => {}} />}
  </Frame>;
}
