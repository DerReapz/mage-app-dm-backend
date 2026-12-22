import { useEffect, useRef, useState } from 'react';
import { createChapterSaver } from '../lib/chapterSaver.js';
import { chapterApi } from '../lib/storyStore.js';

// Keep this file identical in the player and DM apps.
// onRefresh runs when the app may have missed changes, such as after being offline.
export function useChapterSaver(sessionId, userId, { onSaved, onRecovered, onRefresh }) {
  const [state, setState] = useState({ status: 'idle', at: null });
  const ref = useRef(null);
  const handlers = useRef({});
  handlers.current = { onSaved, onRecovered, onRefresh };

  useEffect(() => {
    setState({ status: 'idle', at: null });
    if (!sessionId || !userId) return undefined;
    let live = true;
    const ifLive = (fn) => (...args) => { if (live) fn(...args); };
    const saver = createChapterSaver({
      key: `mage_chapter_drafts:${userId}:${sessionId}`,
      storage: localStorage,
      api: chapterApi(sessionId, userId),
      onStatus: ifLive((status) => setState((s) => ({ status, at: status === 'saved' ? new Date() : s.at }))),
      onSaved: ifLive((row) => handlers.current.onSaved(row)),
      onRecovered: ifLive((copy, from) => handlers.current.onRecovered(copy, from)),
    });
    ref.current = saver;
    saver.flush();
    const wake = () => {
      saver.flush();
      if (document.visibilityState === 'visible') handlers.current.onRefresh();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false;
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      saver.destroy();
      ref.current = null;
    };
  }, [sessionId, userId]);

  return {
    ...state,
    edit: (page, content) => ref.current?.edit(page, content),
    flush: () => ref.current?.flush() ?? Promise.resolve(),
    textOf: (id) => ref.current?.textOf(id) ?? null,
    giveWay: (id) => ref.current?.giveWay(id) ?? false,
  };
}
