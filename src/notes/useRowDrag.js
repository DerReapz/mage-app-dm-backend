import { useEffect, useRef, useState } from 'react';
import { pixels } from './pixels.js';

const HOLD = 350; // on a touch screen, so that a swipe still scrolls the list
const OPEN = 600; // over a closed row

// Dragging rows of the notes list, by mouse at once and by touch after holding. The rows carry
// data-row, and data-fold, which is 'open' while the rows under them are shown.
// `drop(subject, target, where)` gets 'before', 'after' or 'into', and target null for the end of the list.
// Keep this file identical in the player and DM apps.
export function useRowDrag(list, { allowed, drop, expand }) {
  const [drag, setDrag] = useState(null); // { subject, x, y, target, where }, with x and y for the styles
  const now = useRef(null), press = useRef(null), calls = useRef();
  calls.current = { allowed, drop, expand };

  useEffect(() => {
    const el = list.current;
    const show = (next) => { now.current = next; setDrag(next); };
    const end = () => {
      if (press.current) { clearTimeout(press.current.timer); clearTimeout(press.current.opening); clearInterval(press.current.scrolling); }
      press.current = null;
      show(null);
    };
    // The height at which the pointer is, as boxes give it.
    const height = () => { const { zoom, boxes } = pixels(el); return press.current.y / zoom * boxes; };
    const start = () => {
      const p = press.current;
      clearTimeout(p.timer);
      p.on = true;
      try { el.setPointerCapture(p.id); } catch { /* Already released. */ }
      if (p.touch) navigator.vibrate?.(20);
      p.scrolling = setInterval(() => {
        const box = el.getBoundingClientRect(), y = height(), step = y < box.top + 40 ? -8 : y > box.bottom - 40 ? 8 : 0;
        if (step) { el.scrollTop += step; aim(); }
      }, 16);
      aim();
    };
    const aim = () => {
      const p = press.current, y = height(), { zoom } = pixels(el);
      const row = [...el.querySelectorAll('[data-row]')].find((r) => { const b = r.getBoundingClientRect(); return y >= b.top && y < b.bottom; });
      let target = null, where = null;
      if (row) {
        const box = row.getBoundingClientRect(), at = (y - box.top) / box.height;
        target = row.dataset.row;
        where = at < 0.25 ? 'before' : at > 0.75 && row.dataset.fold !== 'open' ? 'after' : 'into';
      } else {
        const rows = el.querySelectorAll('[data-row]');
        if (rows.length && y >= rows[rows.length - 1].getBoundingClientRect().bottom) where = 'after';
      }
      if (where && !calls.current.allowed(p.subject, target, where)) { target = null; where = null; }
      const over = where === 'into' && row.dataset.fold === 'closed' ? target : null;
      if (over !== p.over) { clearTimeout(p.opening); p.over = over; if (over !== null) p.opening = setTimeout(() => { calls.current.expand(over); }, OPEN); }
      show({ subject: p.subject, x: p.x / zoom, y: p.y / zoom, target, where });
    };
    const down = (e) => {
      const row = e.target.closest('[data-row]');
      if (press.current || !row || e.button || e.target.closest('[data-no-drag]')) return;
      const touch = e.pointerType !== 'mouse';
      press.current = { id: e.pointerId, subject: row.dataset.row, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, touch, over: null };
      if (touch) press.current.timer = setTimeout(start, HOLD);
    };
    const moved = (e) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id) return;
      p.x = e.clientX; p.y = e.clientY;
      if (p.on) aim();
      else if (Math.hypot(p.x - p.fromX, p.y - p.fromY) > (p.touch ? 10 : 5)) { if (p.touch) end(); else start(); }
    };
    const up = (e) => {
      const p = press.current;
      if (!p || e.pointerId !== p.id) return;
      const to = now.current;
      if (p.on) {
        // The press that dropped the row is not also a tap on it.
        const stop = (c) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', stop, true), 50);
      }
      end();
      if (p.on && to?.where) calls.current.drop(p.subject, to.target, to.where);
    };
    const cancel = (e) => { if (e.pointerId === press.current?.id) end(); };
    const still = (e) => { if (press.current?.on) e.preventDefault(); }; // the list does not scroll under the finger
    const menu = (e) => { if (press.current?.touch) e.preventDefault(); };
    const escape = (e) => { if (e.key === 'Escape' && press.current?.on) { e.stopPropagation(); end(); } };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    el.addEventListener('touchmove', still, { passive: false });
    el.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', escape, true);
    return () => {
      end();
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      el.removeEventListener('touchmove', still);
      el.removeEventListener('contextmenu', menu);
      window.removeEventListener('keydown', escape, true);
    };
  }, []);
  return drag;
}
