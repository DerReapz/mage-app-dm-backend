import { useEffect, useMemo, useRef, useState } from 'react';
import { describeCharacter } from '../lib/characterEdition.js';
import { lootMissing } from '../lib/loot.js';
import { arrange, flatten, move, within } from '../lib/noteTree.js';
import { useRowDrag } from './useRowDrag.js';

const PLAYERS = 'folder:players';
const time = (date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// The chronicle's own note and one for each character are always there. They can be renamed and
// moved like the DM's own, but not deleted. `written` finds notes on characters who have left.
function everyRow(book, players, loading) {
  const always = [
    { subject: '', kind: 'note', title: 'Chronicle notes', parent: null, position: -2 },
    { subject: PLAYERS, kind: 'folder', title: 'Players', parent: null, position: -1 },
    ...players.map((p, i) => ({ subject: p.source_char_id || p.id, kind: 'note', title: describeCharacter(p).name, parent: PLAYERS, position: i })),
  ];
  const rows = new Map(always.map((r) => [r.subject, { ...r, always: true }]));
  for (const row of book.rows()) {
    const known = rows.get(row.subject);
    rows.set(row.subject, { ...row, always: !!known, title: row.title.trim() || known?.title || 'Untitled', removed: row.removed && !known });
  }
  if (!loading) for (const subject of book.written()) if (!rows.has(subject)) rows.set(subject, { subject, kind: 'note', title: 'Former player', parent: PLAYERS, position: players.length, always: true });
  return [...rows.values()];
}

// The DM's private notes: a list in which folders and notes can hold others, and the one that is open beside it.
// On a phone the list slides in over the page. `subject` opens the note on one character.
export default function Notes({ book, email, players, loading, subject }) {
  const place = book.place();
  const [current, setCurrent] = useState(subject ?? place.current);
  const [list, setList] = useState(subject === undefined);
  const [naming, setNaming] = useState(null);
  const rows = everyRow(book, players, loading), tree = arrange(rows), lines = flatten(tree);
  const row = lines.find((r) => r.subject === current) || lines.find((r) => r.subject === '');
  const open = new Set(place.open);
  const setOpen = (id, on) => book.setPlace({ open: on ? [...new Set([...place.open, id])] : place.open.filter((x) => x !== id) });

  // Whatever is opened can be seen in the list, also when it is deep inside folders.
  const above = (id) => { const up = lines.find((r) => r.subject === id)?.parent ?? null; return up === null ? [] : [...above(up), up]; };
  useEffect(() => { if (row.parent !== null) book.setPlace({ open: [...new Set([...place.open, ...above(row.subject)])] }); }, [row.subject]);

  function choose(id) {
    setCurrent(id); setNaming(null); setList(false);
    if (subject === undefined) book.setPlace({ current: id });
  }
  // Built-in rows are saved only once the DM changes them, so all their values go along.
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

  const state = book.state(), gone = rows.filter((r) => r.removed);
  return <div className="cc-notes">
    {list && <div className="cc-shade" onClick={() => setList(false)} />}
    <aside className="cc-list" data-open={list || undefined} aria-label="Notes and folders" onKeyDown={(e) => { if (e.key === 'Escape') setList(false); }}>
      <div className="cc-list-top">
        <button type="button" onClick={() => add('note')}>＋ Note</button>
        <button type="button" onClick={() => add('folder')}>＋ Folder</button>
        {list && <button type="button" className="cc-close" data-back="" aria-label="Close the list" onClick={() => setList(false)}>✕</button>}
      </div>
      <Tree tree={tree} open={open} current={row.subject} choose={choose} setOpen={setOpen} put={put} />
      {gone.length > 0 && <details><summary>Deleted ({gone.length})</summary>
        {gone.map((r) => <p key={r.subject}><span>{r.title}</span><button type="button" onClick={() => { change({ [r.subject]: { removed: false } }); choose(r.subject); }}>Restore</button></p>)}</details>}
      <Sync book={book} state={state} email={email} />
    </aside>
    <Page key={row.subject} book={book} row={row} lines={lines} tree={tree} naming={naming === row.subject} openList={() => setList(true)}
      rename={(title) => change({ [row.subject]: { title } })} put={put} remove={row.always ? null : remove} />
  </div>;
}

function Sync({ book, state, email }) {
  return <div className="cc-sync">
    <p role="status">{state.missing ? 'Folders and titles need database update 033. Until then they stay on this device.'
      : lootMissing(state.error) ? 'Notes need database update 032.'
      : state.error ? 'Not online. Your changes are kept on this device, trying again.'
      : state.syncedAt ? `Synced ${time(state.syncedAt)}${email ? ` with ${email}` : ''}. Syncs every 5 minutes.` : 'Syncing…'}</p>
    <button type="button" disabled={state.syncing} onClick={() => void book.sync()}>Sync now</button>
  </div>;
}

function Tree({ tree, open, current, choose, setOpen, put }) {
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
  return <div ref={box} className={`cc-tree${drag ? ' cc-dragging' : ''}`} data-end={drag?.where && drag.target === null ? '' : undefined}>
    {shown.map((r) => {
      const folder = r.kind === 'folder', on = open.has(r.subject) && r.children.length > 0;
      return <div key={r.subject} className="cc-row" data-row={r.subject} data-fold={on ? 'open' : 'closed'}
        data-drop={drag?.target === r.subject ? drag.where : undefined} data-held={drag?.subject === r.subject || undefined} style={{ '--depth': Math.min(r.depth, 8) }}>
        <button type="button" aria-current={r.subject === current || undefined} title={r.title} onClick={() => { choose(r.subject); if (r.children.length) setOpen(r.subject, true); }}>
          <span aria-hidden="true">{folder ? '▤' : ''}</span>{r.title}</button>
        {r.children.length > 0 && <button type="button" className="cc-fold" data-no-drag="" aria-expanded={on} aria-label={`${on ? 'Close' : 'Open'} ${r.title}`} onClick={() => setOpen(r.subject, !on)}>⌄</button>}
      </div>;
    })}
    {held && <div className="cc-ghost" style={{ left: drag.x, top: drag.y }}>{held.title}</div>}
  </div>;
}

function Page({ book, row, lines, tree, naming, openList, rename, put, remove }) {
  const title = useRef(null);
  const [name, setName] = useState(row.title);
  const [, begin] = useState(false);
  // Opening the note is a side effect, because it starts reading it.
  useEffect(() => { book.show(row.subject); begin(true); return () => book.hide(); }, []);
  useEffect(() => { if (naming) { title.current.focus(); title.current.select(); } }, [naming]);
  // Another device may have renamed it.
  useEffect(() => { if (document.activeElement !== title.current) setName(row.title); }, [row.title]);
  const note = book.current(row.subject);
  const { ready, error, saved, saving } = note?.state() || {};
  const path = (r) => { const up = lines.find((l) => l.subject === r.parent); return up ? `${path(up)} / ${r.title}` : r.title; };
  // Under the row above it, or back out beside the row it is under.
  const up = lines.find((l) => l.subject === row.parent), siblings = up ? up.children : tree;
  const above = siblings[siblings.findIndex((s) => s.subject === row.subject) - 1];
  const next = up && (up.parent === null ? tree : lines.find((l) => l.subject === up.parent).children);
  const outdent = () => put(row.subject, up.parent, next[next.findIndex((s) => s.subject === up.subject) + 1]?.subject ?? null);
  return <section className="cc-page">
    <div className="cc-page-top">
      <button type="button" className="cc-show" aria-label="Show the list of notes" onClick={openList}>☰</button>
      <input ref={title} aria-label="Title" value={name} maxLength={200} onChange={(e) => { setName(e.target.value); rename(e.target.value); }}
        onBlur={() => setName(row.title)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />
    </div>
    <textarea rows={12} aria-label={`Text of ${row.title}`} value={note?.text() || ''} readOnly={!ready} maxLength={100000}
      placeholder={ready ? 'Plots, secrets, reminders…' : ''} onChange={(e) => note.edit(e.target.value)} />
    <p role="status" className="cc-note">{error ? (lootMissing(error) ? 'Notes need database update 032.'
      : ready ? 'Not saved online yet. Kept on this device, trying again.' : 'No connection. Trying again.')
      : !ready ? 'Opening…' : saving || !saved ? 'Saving…' : 'Saved. Only you can read this.'}</p>
    <div className="cc-page-foot">
      <button type="button" disabled={!above} onClick={() => put(row.subject, above.subject)}>Indent →</button>
      <button type="button" disabled={!up} onClick={outdent}>← Outdent</button>
      <label>Under <select value={row.parent === null ? '' : `=${row.parent}`} onChange={(e) => put(row.subject, e.target.value ? e.target.value.slice(1) : null)}>
        <option value="">Nothing (top level)</option>
        {lines.filter((l) => l.subject !== row.subject && !within(tree, row.subject, l.subject)).map((l) => <option key={l.subject} value={`=${l.subject}`}>{path(l)}</option>)}
      </select></label>
      {remove && <button type="button" onClick={remove}>Delete {row.kind}</button>}
    </div>
  </section>;
}
