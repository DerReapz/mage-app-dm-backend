import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { Card, Label, Toast } from './SharedUI.jsx';
import { useChapterSaver } from './useChapterSaver.js';
import { mergeRow } from '../lib/chapterSaver.js';
import { exportChronicle } from '../lib/chronicleExport.js';
import { readChapters } from '../lib/storyStore.js';
import { TypingStatus, useTypingLock } from './TypingStatus.jsx';
import TranscriptPanel, { ChronicleSwitch } from './TranscriptPanel.jsx';
import RelationsPanel from './RelationsPanel.jsx';
import TrashedChaptersModal from './TrashedChaptersModal.jsx';

const byPos = (a, b) =>
  (a.position - b.position) ||
  String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
  String(a.id).localeCompare(String(b.id));

// Shared, collaborative chronicle split into chapters (story_pages). Each
// chapter syncs independently via realtime; editing different chapters never
// collides. The DM can create/rename/delete any chapter.
// Coming back from a chart opened on the map returns to the map.
let last = {};
export default function StoryLogPanel(props) {
  const [view, show] = useState(last.session === props.sessionId ? last.view : 'chapters');
  const setView = (next) => { last = { session: props.sessionId, view: next }; show(next); };
  return (
    <>
      <div style={{ marginBottom: 10 }}><ChronicleSwitch value={view} onChange={setView} /></div>
      {/* Chapters stay mounted, so text being saved survives the switch. */}
      <div style={{ display: view === 'chapters' ? 'block' : 'none' }}><Chapters {...props} /></div>
      {view === 'transcripts' && <Card style={{ padding: 0 }}><TranscriptPanel {...props} isDM /></Card>}
      {view === 'relations' && <RelationsPanel {...props} />}
    </>
  );
}

function Chapters({ sessionId, sessionName }) {
  const G = useTheme();
  const [pages,    setPages]    = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [err,      setErr]      = useState('');
  const [renaming, setRenaming] = useState(false);
  const [user,     setUser]     = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [trashTick, setTrashTick] = useState(0);
  const [toast,     setToast]     = useState('');
  const [exporting, setExporting] = useState(false);

  const toast2 = (m, ms = 3000) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;

  const active = pages.find((p) => p.id === activeId) || null;

  useEffect(() => { supabase.auth.getUser().then(({ data }) => setUser(data?.user || null)); }, []);

  const upsertPage = (row) => setPages((prev) => {
    const i = prev.findIndex((p) => p.id === row.id);
    if (i === -1) return [...prev, row].sort(byPos);
    const next = [...prev];
    next[i] = { ...next[i], ...row };
    return next.sort(byPos);
  });

  // ── Saving ───────────────────────────────────────────────────────────
  // Server rows go through here so they never replace unsaved text.
  const applyRow = (row) => setPages((prev) => {
    const page = prev.find((p) => p.id === row.id);
    return [...prev.filter((p) => p.id !== row.id), mergeRow(page, row, saver.textOf(row.id))].sort(byPos);
  });

  const refresh = async () => {
    try {
      const rows = await readChapters(sessionId);
      if (sessionRef.current !== sessionId) return;
      setPages((prev) => rows.map((row) =>
        mergeRow(prev.find((p) => p.id === row.id), row, saver.textOf(row.id))).sort(byPos));
      setErr('');
    } catch { /* Offline. The next save or reconnect tries again. */ }
  };

  const saver = useChapterSaver(sessionId, user?.id, {
    onSaved: applyRow,
    onRefresh: refresh,
    onRecovered: (copy, from) => {
      applyRow(copy);
      setActiveId((cur) => (cur === from ? copy.id : cur));
      refresh();
      toast2(`This chapter changed elsewhere. Your text is safe in "${copy.title}".`, 6000);
    },
  });

  // Two people started at once and this device gave way. Show the other
  // person's text in place of the first few keystrokes typed here.
  const typing = useTypingLock(sessionId, user, (pageId) => {
    if (!saver.giveWay(pageId)) return;
    setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, updated_at: '' } : p)));
    refresh();
  });
  const typist = activeId ? typing.holder(activeId) : null;

  // ── Load + subscribe ─────────────────────────────────────────────────
  useEffect(() => {
    // Wait for the user: unsaved text on this device is stored per account.
    if (!user) return undefined;
    let cancelled = false;
    setPages([]); setErr('');
    (async () => {
      try {
        const rows = await readChapters(sessionId);
        if (cancelled) return;
        setPages(rows.map((row) => mergeRow(undefined, row, saver.textOf(row.id))).sort(byPos));
        setActiveId((cur) => (rows.find((p) => p.id === cur) ? cur : (rows[0]?.id || null)));
      } catch (e) {
        if (!cancelled) { setErr(e.message); }
      }
    })();

    const ch = supabase
      .channel(`story-pages-dm-${sessionId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'story_pages', filter: `session_id=eq.${sessionId}` },
        (payload) => {
          const { eventType, new: row, old } = payload;
          if (eventType === 'DELETE') {
            const goneId = old?.id;
            if (!goneId) return;
            setPages((prev) => prev.filter((p) => p.id !== goneId));
            setTrashTick((t) => t + 1);
            return;
          }
          if (!row) return;
          // Soft delete: row stays in the table but should leave the active list.
          if (row.deleted_at) {
            // Text still being written here is about to be recovered. Stay with it.
            if (saver.textOf(row.id) !== null) return;
            setPages((prev) => prev.filter((p) => p.id !== row.id));
            setTrashTick((t) => t + 1);
            return;
          }
          applyRow(row);
        })
      .subscribe();

    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [sessionId, user?.id]);

  useEffect(() => {
    // Also covers the first chapter arriving live in an empty chronicle.
    if (!pages.some((p) => p.id === activeId)) setActiveId(pages[0]?.id || null);
  }, [pages, activeId]);

  // ── Actions ──────────────────────────────────────────────────────────
  const selectPage = (id) => {
    if (id === activeId) return;
    saver.flush();
    setRenaming(false);
    setActiveId(id);
  };

  const onContentChange = (e) => {
    if (!active || !user || !typing.typed(activeId)) return;
    const v = e.target.value;
    setPages((prev) => prev.map((p) => (p.id === activeId ? { ...p, content: v } : p)));
    saver.edit(active, v);
  };

  const exportAll = async () => {
    setExporting(true);
    try {
      await saver.flush();
      // Offline, export what is on this device.
      const rows = await readChapters(sessionId).catch(() => pages);
      const chapters = rows.map((row) => ({ ...row, content: saver.textOf(row.id) ?? row.content }));
      toast2(await exportChronicle(sessionName, chapters), 5000);
    } catch (e) { setErr(e.message); }
    setExporting(false);
  };

  const addChapter = async () => {
    setErr('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setErr('Not signed in'); return; }
    const maxPos = pages.reduce((m, p) => Math.max(m, p.position || 0), -1);
    const { data, error } = await supabase
      .from('story_pages')
      .insert({
        session_id: sessionId, title: `Chapter ${pages.length + 1}`, content: '',
        position: maxPos + 1, created_by: user.id, updated_by: user.id,
      })
      .select('id, title, content, position, created_by, created_at, updated_at')
      .single();
    if (error) { setErr(error.message); return; }
    upsertPage(data);
    selectPage(data.id);
    setRenaming(true);
  };

  const commitRename = async (title) => {
    setRenaming(false);
    const t = (title || '').trim();
    if (!active || !t || t === active.title) return;
    upsertPage({ id: active.id, title: t });
    const { error } = await supabase.from('story_pages').update({ title: t }).eq('id', active.id);
    if (error) setErr(error.message);
  };

  const removeChapter = async () => {
    if (!active) return;
    if (!window.confirm(`Move "${active.title}" to Trash? You can restore it from the 🗑 Trash button.`)) return;
    const goneId = active.id;
    await saver.flush();
    if (saver.textOf(goneId) !== null) { setErr('This chapter has text that is not saved yet. Try again once you are online.'); return; }
    setPages((prev) => prev.filter((p) => p.id !== goneId));
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase
      .from('story_pages')
      .update({ deleted_at: new Date().toISOString(), deleted_by: user?.id || null })
      .eq('id', goneId);
    if (error) { setErr(error.message); return; }
    toast2('Moved to Trash — restore from 🗑');
  };

  const savedLabel =
    saver.status === 'saving' ? 'Saving…' :
    saver.status === 'error'  ? 'Not saved online yet. Kept on this device, retrying…' :
    saver.at                  ? `Saved ${saver.at.toLocaleTimeString()}` :
    active?.updated_at  ? `Last edit ${new Date(active.updated_at).toLocaleString()}` :
                          '';

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
        <Label style={{ marginBottom: 0 }}>Chronicle (shared with players)</Label>
        <span style={{ fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.12em', color: err || saver.status === 'error' ? G.red : G.muted }}>
          {err || savedLabel}
        </span>
      </div>

      {/* Chapter tabs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, overflowX: 'auto', paddingBottom: 2 }}>
        {pages.map((p) => {
          const on = p.id === activeId;
          return (
            <button
              key={p.id}
              onClick={() => selectPage(p.id)}
              onDoubleClick={() => { if (on) setRenaming(true); }}
              style={{
                flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.06em',
                padding: '5px 11px', borderRadius: 3, cursor: 'pointer', whiteSpace: 'nowrap',
                border: `1px solid ${on ? G.gold : G.border}`,
                background: on ? `${G.gold}1e` : 'transparent',
                color: on ? G.gold : G.muted,
              }}
              title="Click to open · double-click to rename"
            >
              {p.title || 'Untitled'}
            </button>
          );
        })}
        <button
          onClick={addChapter}
          title="Add a chapter"
          style={{
            flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 14, lineHeight: 1,
            padding: '4px 10px', borderRadius: 3, cursor: 'pointer',
            border: `1px dashed ${G.gold}66`, background: 'transparent', color: G.goldDim,
          }}
        >+</button>
        <button
          onClick={() => setShowTrash(true)}
          title="Restore deleted chapters"
          style={{
            flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 12, lineHeight: 1,
            padding: '4px 9px', borderRadius: 3, cursor: 'pointer',
            border: `1px solid ${G.gold}33`, background: 'transparent', color: G.goldDim,
          }}
        >🗑</button>
        <button
          onClick={exportAll}
          disabled={exporting || !pages.length}
          title="Export every chapter as a Word document"
          style={{
            flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.08em',
            padding: '6px 10px', borderRadius: 3, cursor: 'pointer', opacity: pages.length ? 1 : 0.5,
            border: `1px solid ${G.gold}66`, background: 'transparent', color: G.gold,
          }}
        >{exporting ? 'EXPORTING…' : '⭳ EXPORT'}</button>
      </div>

      {active && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          {renaming ? (
            <input
              autoFocus
              defaultValue={active.title}
              onBlur={(e) => commitRename(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false); }}
              style={{
                flex: 1, minWidth: 0, background: G.surface, border: `1px solid ${G.gold}66`, color: G.text,
                fontFamily: 'Cinzel,serif', fontSize: 12, padding: '4px 8px', borderRadius: 2, boxSizing: 'border-box',
              }}
            />
          ) : (
            <div
              onClick={() => setRenaming(true)}
              style={{ flex: 1, fontFamily: 'Cinzel,serif', fontSize: 12, color: G.gold, cursor: 'text', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title="Click to rename"
            >
              {active.title || 'Untitled'} <span style={{ color: G.muted, fontSize: 10 }}>✎</span>
            </div>
          )}
          {!renaming && (
            <button
              onClick={removeChapter}
              style={{
                flexShrink: 0, fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.12em',
                border: `1px solid ${G.red}88`, borderRadius: 3, background: 'transparent',
                color: G.red, padding: '5px 9px', cursor: 'pointer',
              }}
            >✕ DELETE</button>
          )}
        </div>
      )}

      {active && <div style={{ marginBottom: 6 }}><TypingStatus online={typing.online} holder={typist} /></div>}
      {active ? (
        <textarea
          key={active.id}
          value={active.content || ''}
          onChange={onContentChange}
          readOnly={!!typist}
          aria-busy={!!typist}
          placeholder="Write the unfolding tale…"
          rows={14}
          style={{
            width: '100%', boxSizing: 'border-box', background: G.surface, border: `1px solid ${G.border}`,
            color: G.text, fontFamily: 'EB Garamond,serif', fontSize: 14, lineHeight: 1.7,
            padding: '10px 12px', borderRadius: 3, resize: 'vertical', outline: 'none',
          }}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '24px 0', textAlign: 'center' }}>
          <div style={{ color: G.muted, fontStyle: 'italic', fontSize: 13 }}>No chapters yet.</div>
          <button
            onClick={addChapter}
            style={{
              fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: '.15em',
              border: `1px solid ${G.gold}`, borderRadius: 3, background: 'transparent',
              color: G.gold, padding: '9px 16px', cursor: 'pointer',
            }}
          >+ ADD CHAPTER</button>
        </div>
      )}
      {showTrash && (
        <TrashedChaptersModal
          key={trashTick}
          sessionId={sessionId}
          onClose={() => setShowTrash(false)}
          onMsg={toast2}
        />
      )}
      <Toast msg={toast} />
    </Card>
  );
}
