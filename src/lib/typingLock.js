// One person types in a chapter at a time. Clients announce keystrokes over a
// Realtime broadcast; everyone else is barred until HOLD_MS after the last one.
// Keep this file identical in the player and DM apps.
export const HOLD_MS = 2000;
export const SEND_MS = 400;
// Turns that began further apart than this are ordered by age. Closer ones are
// a simultaneous start, which both sides settle the same way by id.
const RACE_MS = 1000;

export const typingTopic = (sessionId) => `story-typing-${sessionId}`;

export function createTypingLock({ id, name, send, onChange = () => {}, onYield = () => {} }) {
  const others = new Map(); // page -> { id, name, timer }
  let mine = null;          // { page, start, last }
  let sentAt = 0;
  let trailing = null;

  const holder = (page) => others.get(page) || null;
  const myTurn = (page) => mine?.page === page && Date.now() - mine.last < HOLD_MS;

  function transmit() {
    clearTimeout(trailing); trailing = null;
    if (!mine) return;
    sentAt = Date.now();
    // Send the turn's age, not a time of day: device clocks disagree.
    send({ page: mine.page, id, name, held: sentAt - mine.start });
  }

  // Call before accepting a keystroke. False means someone else is typing.
  function typed(page) {
    if (holder(page)) return false;
    const now = Date.now();
    const fresh = !myTurn(page);
    if (fresh) mine = { page, start: now, last: now };
    mine.last = now;
    if (fresh || now - sentAt >= SEND_MS) transmit();
    // A trailing message makes the 2 seconds count from the last keystroke.
    else if (!trailing) trailing = setTimeout(transmit, SEND_MS - (now - sentAt));
    return true;
  }

  function receive(message) {
    const { page, id: from, name: who, held } = message || {};
    if (typeof page !== 'string' || typeof from !== 'string' || !Number.isFinite(held) || from === id) return;
    if (myTurn(page)) {
      const lead = Date.now() - mine.start - held;
      if (Math.abs(lead) > RACE_MS ? lead > 0 : id < from) { transmit(); return; }
      clearTimeout(trailing); trailing = null; mine = null;
      onYield(page);
    }
    clearTimeout(others.get(page)?.timer);
    const entry = {
      id: from,
      name: typeof who === 'string' && who.trim() ? who.trim().slice(0, 60) : 'Someone',
      timer: setTimeout(() => { others.delete(page); onChange(); }, HOLD_MS),
    };
    others.set(page, entry);
    onChange();
  }

  function destroy() {
    clearTimeout(trailing);
    for (const { timer } of others.values()) clearTimeout(timer);
    others.clear(); mine = null; trailing = null;
  }

  return { holder, typed, receive, destroy };
}
