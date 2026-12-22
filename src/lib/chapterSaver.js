// Keeps chapter text safe. Every keystroke is stored on this device first and
// only removed once the server confirms it. Newer text from someone else is
// never overwritten: if both changed, this device's text becomes a chapter of
// its own. Keep this file identical in the player and DM apps.
const PAUSE_MS = 700;     // save this long after typing stops
const MAX_WAIT_MS = 3000; // but at least this often while it continues
const RETRY_MS = 5000;
const FRESH_MS = 1500;

// Applies a server row to the chapter on screen. Unsaved text always stays, and
// so does the current text if the row is older or arrived without its content.
export function mergeRow(page, row, draft) {
  if (page && row.updated_at < page.updated_at) return page;
  const content = draft ?? (typeof row.content === 'string' ? row.content : page?.content ?? '');
  return { ...page, ...row, content };
}

export function createChapterSaver({ key, storage, api, newId = () => crypto.randomUUID(),
  onStatus = () => {}, onSaved = () => {}, onRecovered = () => {} }) {
  // pageId -> { content, base, tried, since, title, position, recoverId }
  // base is the server text the edit started from; tried is the text
  // this device may already have saved without hearing back.
  const drafts = {};
  let timer = null, dueSince = 0, running = null, closed = false;
  for (const [id, d] of Object.entries(readStored())) {
    // The editor that left this behind may still be saving it.
    if (typeof d?.content === 'string') drafts[id] = { ...d, tried: [...(d.tried || []), d.content] };
  }

  function readStored() {
    try { return JSON.parse(storage.getItem(key)) || {}; } catch { return {}; }
  }

  function writeStored(stored) {
    try {
      if (Object.keys(stored).length) storage.setItem(key, JSON.stringify(stored));
      else storage.removeItem(key);
    } catch { /* Device storage is full. The copy in memory still gets saved. */ }
  }

  function remember(id) {
    const stored = readStored();
    // Once closed, a newer editor may own this text. Leave its copy alone.
    if (closed && stored[id]?.content !== drafts[id].content) return;
    writeStored({ ...stored, [id]: drafts[id] });
  }

  function forget(id, content) {
    const stored = readStored();
    if (stored[id]?.content !== content) return;
    delete stored[id];
    writeStored(stored);
  }

  function schedule(ms) {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }

  function edit(page, content) {
    const now = Date.now();
    drafts[page.id] = {
      ...(drafts[page.id] || { base: page.content || '', since: now, tried: [], recoverId: newId() }),
      content, title: page.title, position: page.position,
    };
    remember(page.id);
    dueSince ||= now;
    schedule(Math.max(0, Math.min(PAUSE_MS, dueSince + MAX_WAIT_MS - now)));
  }

  async function saveOne(id) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const row = await api.read(id);
      const draft = drafts[id];
      if (!draft) return;
      const { content } = draft;
      if (!row || ![content, draft.base, ...draft.tried].includes(row.content)) { await recover(id); return; }
      let saved = row;
      if (row.content !== content) {
        Object.assign(draft, { base: row.content, tried: [content] });
        remember(id);
        saved = await api.write(id, content, row.updated_at);
        if (!saved) continue; // Changed since it was read. Look again.
      }
      settle(id, content);
      onSaved(saved);
      return;
    }
    throw new Error('This chapter keeps changing. Trying again shortly.');
  }

  function settle(id, content) {
    const latest = drafts[id];
    if (latest && latest.content !== content) {
      Object.assign(latest, { base: content, tried: [], since: Date.now() });
      remember(id);
    } else {
      delete drafts[id];
      forget(id, content);
    }
  }

  async function recover(id) {
    const draft = drafts[id];
    // The id is fixed when typing starts, so a retry cannot make a second copy.
    const copy = await api.recover({ id: draft.recoverId, content: draft.content,
      title: `${draft.title || 'Untitled'} (recovered)`, position: draft.position || 0 });
    const latest = drafts[id];
    delete drafts[id];
    if (latest && latest.content !== copy.content) {
      // Typing went on meanwhile. It continues in the recovered chapter.
      drafts[copy.id] = { ...latest, base: copy.content, tried: [], recoverId: newId(), title: copy.title };
      remember(copy.id);
    }
    if (latest) forget(id, latest.content);
    onRecovered(copy, id);
  }

  function flush() {
    clearTimeout(timer); dueSince = 0;
    if (running) return running.then(() => (closed ? undefined : flush()));
    if (!Object.keys(drafts).length) return Promise.resolve();
    onStatus('saving');
    running = (async () => {
      let failure = null;
      for (const id of Object.keys(drafts)) {
        try { await saveOne(id); } catch (error) { failure = error; }
      }
      running = null;
      if (failure) { onStatus('error', failure); schedule(RETRY_MS); return; }
      onStatus('saved');
      if (Object.keys(drafts).length) schedule(PAUSE_MS);
    })();
    return running;
  }

  return {
    edit, flush,
    textOf: (id) => drafts[id]?.content ?? null,
    // Two people began typing together and this device lost. Only a turn that
    // has just begun is dropped; anything older is kept and saved.
    giveWay(id) {
      const draft = drafts[id];
      if (!draft || draft.tried.length || Date.now() - draft.since > FRESH_MS) return false;
      delete drafts[id];
      forget(id, draft.content);
      return true;
    },
    // Drafts stay on the device, so a save cut short resumes next time.
    destroy() { const last = flush(); closed = true; clearTimeout(timer); return last; },
  };
}
