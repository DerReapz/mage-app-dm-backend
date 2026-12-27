// Keep this file identical in the player and DM apps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { lootMissing } from '../lib/loot.js';
import { arrange, flatten, move, within } from '../lib/noteTree.js';
import { useRowDrag } from './useRowDrag.js';
import './notes.css';

const time = (date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// The rows in `always` are there from the start. They can be renamed and moved like the others, but
// not deleted. `former` is for texts without a row, such as the one on a character who has left.
function everyRow(book, always, former) {
  const rows = new Map(always.map((r) => [r.subject, { ...r, always: true }]));
  for (const row of book.rows()) {
    const known = rows.get(row.subject);
    rows.set(row.subject, { ...row, always: !!known, title: row.title.trim() || known?.title || 'Untitled', removed: row.removed && !known });
  }
  if (former) for (const subject of book.written()) if (!rows.has(subject)) rows.set(subject, { subject, kind: 'note', ...former, always: true });
  return [...rows.values()];
}

// A notebook: a list in which folders and notes can hold others, and the one that is open beside it.
// If it is not `wide`, the list slides in over the note. Each app has its own `words` and styles.
// `subject` opens that note, and otherwise it opens at `first`, or where it was left. While it is
// `closed`, a list over the note closes too. A new number in `cursor` puts the cursor into the text,
// also after the name of a new note. `tools`, `readers` and `after` add to the note's page: in its
// header, below the text and at the end.
export default function Notes({ book, email, always, former, subject, first, closed, cursor, listFirst = false, wide, words, tools, readers, after, mark, fold = false }) {
  const place = book.place();
  const [current, setCurrent] = useState(subject ?? first ?? place.current);
  const [list, setList] = useState(listFirst);
  const [naming, setNaming] = useState(null);
  useEffect(() => { if (closed) setList(false); }, [closed]);
  const rows = everyRow(book, always, former), tree = arrange(rows), lines = flatten(tree);
  const row = lines.find((r) => r.subject === current) || lines.find((r) => r.subject === '');
  const open = new Set(place.open);
  const setOpen = (id, on) => book.setPlace({ open: on ? [...new Set([...place.open, id])] : place.open.filter((x) => x !== id) });

  // Whatever is opened can be seen in the list, also when it is deep inside folders.
  const above = (id) => { const up = lines.find((r) => r.subject === id)?.parent ?? null; return up === null ? [] : [...above(up), up]; };
  useEffect(() => { if (row.parent !== null) book.setPlace({ open: [...new Set([...place.open, ...above(row.subject)])] }); }, [row.subject]);

  useEffect(() => { if (subject === undefined && place.current !== current) book.setPlace({ current }); }, [current]);

  function choose(id) { setCurrent(id); setNaming(null); setList(false); }
  // Built-in rows are saved only once they are changed, so all their values go along.
  function change(changes) {
    const own = new Map(book.rows().map((r) => [r.subject, r]));
    book.change(Object.fromEntries(Object.entries(changes).map(([id, values]) => {
      const { kind, parent, position } = lines.find((r) => r.subject === id) || own.get(id);
      return [id, { kind, parent, position, title: own.get(id)?.title || '', ...values }];
    })));
  }
  const put = (id, parent, before = null) => { change(move(tree, id, parent, before)); if (parent !== null) setOpen(parent, true); };
  function add(kind) {
    const id = `${kind}:${crypto.randomUUID()}`, parent = row.kind === 'folder' ? row.subject : row.parent;
    const siblings = parent === null ? tree : lines.find((r) => r.subject === parent).children;
    book.create({ subject: id, kind, title: kind === 'folder' ? 'New folder' : 'New note', parent, position: (siblings.at(-1)?.position ?? -1) + 1 });
    if (parent !== null) setOpen(parent, true);
    choose(id); setNaming(id);
  }
  // What is under it stays, one level up.
  function remove() {
    const inside = row.children.map((r) => r.subject);
    let left = tree; const changes = {};
    for (const id of inside) {
      const step = move(left, id, row.parent, row.subject);
      Object.assign(changes, step);
      left = arrange(rows.map((r) => ({ ...r, ...changes[r.subject] })));
    }
    change({ ...changes, [row.subject]: { removed: true } });
    choose(row.parent ?? ''); setList(true);
  }

  const state = book.state(), gone = rows.filter((r) => r.removed), covered = list && !wide;
  return <div className={wide ? 'notes notes-wide' : 'notes'}>
    {covered && <div className="notes-shade" onClick={() => setList(false)} />}
    {(wide || list) && <aside className="notes-list" aria-label="Notes and folders" onKeyDown={(e) => { if (covered && e.key === 'Escape') { e.preventDefault(); setList(false); } }}>
      <div className="notes-list-top">
        <button type="button" onClick={() => add('note')}>＋ Note</button>
        <button type="button" onClick={() => add('folder')}>＋ Folder</button>
        {covered && <button type="button" className="notes-close" data-back="" aria-label="Close the list" onClick={() => setList(false)}>✕</button>}
      </div>
      <Tree tree={tree} open={open} current={row.subject} choose={choose} setOpen={setOpen} put={put} mark={mark} />
      {gone.length > 0 && <details><summary>Deleted ({gone.length})</summary>
        {gone.map((r) => <p key={r.subject}><span>{r.title}</span><button type="button" onClick={() => { change({ [r.subject]: { removed: false } }); choose(r.subject); }}>Restore</button></p>)}</details>}
      <Sync book={book} state={state} email={email} words={words} />
    </aside>}
    <Page key={row.subject} book={book} row={row} lines={lines} tree={tree} naming={naming === row.subject} openList={wide ? null : () => setList(true)}
      rename={(title) => change({ [row.subject]: { title } })} put={put} remove={row.always ? null : remove}
      cursor={covered ? 0 : cursor} words={words} tools={tools?.(covered)} readers={readers} after={after} fold={fold} />
  </div>;
}

function Sync({ book, state, email, words }) {
  return <div className="notes-sync">
    <p role="status">{state.missing ? words.noFolders
      : lootMissing(state.error) ? words.noNotes
      : state.error ? 'Not online. Your changes are kept on this device, trying again.'
      : state.syncedAt ? `Synced ${time(state.syncedAt)}${email ? ` with ${email}` : ''}. Syncs every 5 minutes.` : 'Syncing…'}</p>
    <button type="button" disabled={state.syncing} onClick={() => void book.sync()}>Sync now</button>
  </div>;
}

function Tree({ tree, open, current, choose, setOpen, put, mark }) {
  const box = useRef(null);
  const shown = useMemo(() => {
    const visible = (rows, depth) => rows.flatMap((r) => [{ ...r, depth }, ...(open.has(r.subject) ? visible(r.children, depth + 1) : [])]);
    return visible(tree, 0);
  }, [tree, open]);
  const drag = useRowDrag(box, {
    allowed: (id, target, where) => target === null || !(target === id || within(tree, id, target)) && (where !== 'into' || target !== id),
    expand: (id) => setOpen(id, true),
    drop(id, target, where) {
      if (target === null) return put(id, null);
      if (where === 'into') return put(id, target);
      const row = shown.find((r) => r.subject === target);
      if (where === 'before') return put(id, row.parent, target);
      const siblings = (row.parent === null ? tree : flatten(tree).find((r) => r.subject === row.parent).children).filter((r) => r.subject !== id);
      return put(id, row.parent, siblings[siblings.findIndex((r) => r.subject === target) + 1]?.subject ?? null);
    },
  });
  // Opening a note from elsewhere shows where it is.
  useEffect(() => { box.current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [current]);
  const held = drag && shown.find((r) => r.subject === drag.subject);
  return <div ref={box} className={`notes-tree${drag ? ' notes-dragging' : ''}`} data-end={drag?.where && drag.target === null ? '' : undefined}>
    {shown.map((r) => {
      const folder = r.kind === 'folder', on = open.has(r.subject) && r.children.length > 0;
      return <div key={r.subject} className="notes-row" data-row={r.subject} data-fold={on ? 'open' : 'closed'}
        data-drop={drag?.target === r.subject ? drag.where : undefined} data-held={drag?.subject === r.subject || undefined} style={{ '--depth': Math.min(r.depth, 8) }}>
        <button type="button" aria-current={r.subject === current || undefined} title={r.title} onClick={() => { choose(r.subject); if (r.children.length) setOpen(r.subject, true); }}>
          <span aria-hidden="true">{folder ? '▤' : ''}</span><span>{r.title}</span>{mark?.(r)}</button>
        {r.children.length > 0 && <button type="button" className="notes-fold" data-no-drag="" aria-expanded={on} aria-label={`${on ? 'Close' : 'Open'} ${r.title}`} onClick={() => setOpen(r.subject, !on)}>⌄</button>}
      </div>;
    })}
    {held && <div className="notes-ghost" style={{ left: drag.x, top: drag.y }}>{held.title}</div>}
  </div>;
}

function Page({ book, row, lines, tree, naming, cursor, openList, rename, put, remove, words, tools, readers, after, fold }) {
  const title = useRef(null), text = useRef(null), begun = useRef(false);
  const [name, setName] = useState(row.title);
  const [moving, setMoving] = useState(!fold);
  const [, begin] = useState(false);
  // Opening the note is a side effect, because it starts reading it.
  useEffect(() => { book.show(row.subject); begin(true); return () => book.hide(); }, []);
  useEffect(() => { if (naming) { title.current.focus(); title.current.select(); } }, [naming]);
  // Another device may have renamed it.
  useEffect(() => { if (document.activeElement !== title.current) setName(row.title); }, [row.title]);
  const note = book.current(row.subject);
  const { ready, error, saved, saving } = note?.state() || {};
  // Writing goes on at the end, and later on where the cursor was.
  useEffect(() => {
    if (!cursor || !ready || document.activeElement.matches('input,select')) return;
    const field = text.current;
    field.focus({ preventScroll: true });
    if (begun.current) return;
    begun.current = true;
    field.setSelectionRange(field.value.length, field.value.length);
    field.scrollTop = field.scrollHeight;
  }, [cursor, ready]);
  const status = !error ? (!ready ? 'Opening…' : saving || !saved ? 'Saving…' : words.saved)
    : lootMissing(error) ? words.noNotes
    : !ready ? 'No connection. Trying again.'
    : saved ? 'Not online. Your changes are kept on this device, trying again.'
    : error.code === '23514' ? 'Too long to be saved online. Shorten this note, or move a part of it to another one.'
    : 'Not saved online yet. Kept on this device, trying again.';
  const path = (r) => { const up = lines.find((l) => l.subject === r.parent); return up ? `${path(up)} / ${r.title}` : r.title; };
  // Under the row above it, or back out beside the row it is under.
  const up = lines.find((l) => l.subject === row.parent), siblings = up ? up.children : tree;
  const above = siblings[siblings.findIndex((s) => s.subject === row.subject) - 1];
  const next = up && (up.parent === null ? tree : lines.find((l) => l.subject === up.parent).children);
  function enter(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // or it would be written into the text
    if (naming && cursor) text.current.focus(); else e.target.blur();
  }
  const outdent = () => put(row.subject, up.parent, next[next.findIndex((s) => s.subject === up.subject) + 1]?.subject ?? null);
  return <section className="notes-page">
    <div className="notes-top">
      {openList && <button type="button" className="notes-show" aria-label="Show the list of notes" onClick={openList}>☰</button>}
      <input ref={title} aria-label="Title" value={name} maxLength={200} onChange={(e) => { setName(e.target.value); rename(e.target.value); }}
        onBlur={() => setName(row.title)} onKeyDown={enter} />
      {tools}
    </div>
    <textarea ref={text} rows={12} aria-label={`Text of ${row.title}`} value={note?.text() || ''} readOnly={!ready} maxLength={100000}
      placeholder={ready ? words.placeholder : ''} onChange={(e) => note.edit(e.target.value)} />
    <div className="notes-foot">
      {readers?.(row)}
      <p role="status">{status}</p>
      {fold && <button type="button" className="notes-more" aria-expanded={moving} onClick={() => setMoving(!moving)}>Move{remove && ' or delete'}</button>}
      {moving && <div className="notes-move">
        <button type="button" disabled={!above} onClick={() => put(row.subject, above.subject)}>Indent →</button>
        <button type="button" disabled={!up} onClick={outdent}>← Outdent</button>
        <label>Under <select value={row.parent === null ? '' : `=${row.parent}`} onChange={(e) => put(row.subject, e.target.value ? e.target.value.slice(1) : null)}>
          <option value="">Nothing (top level)</option>
          {lines.filter((l) => l.subject !== row.subject && !within(tree, row.subject, l.subject)).map((l) => <option key={l.subject} value={`=${l.subject}`}>{path(l)}</option>)}
        </select></label>
        {remove && <button type="button" onClick={remove}>Delete {row.kind}</button>}
      </div>}
    </div>
    {after?.(row)}
  </section>;
}
