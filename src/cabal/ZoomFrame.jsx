import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampZoom, fitZoom, minZoom } from './cabal.js';
import './cabal.css';

// The frame around a chart, with buttons and pinch to zoom. `count` cards must fit,
// `shown` is the id of the picked card, and `children` draws the board at a zoom.
export default function ZoomFrame({ count, shown, board, onPinch, children }) {
  const view = useRef(null);
  const anchor = useRef(null);
  const pinch = useRef(null);
  const touch = useRef(null);
  const [chosenZoom, setZoom] = useState(null);
  const fit = fitZoom(count);
  const zoom = chosenZoom ?? fit;
  // Members keep their place on the chart. Above the fitting zoom it outgrows its frame and
  // scrolls; below it, the cards shrink and leave more room between them.
  const size = Math.max(1, zoom / fit);
  // Zooms around a point of the frame, its centre unless given.
  function zoomTo(next, x = view.current.clientWidth / 2, y = view.current.clientHeight / 2) {
    const v = view.current;
    anchor.current = { x, y, left: (v.scrollLeft + x) / v.scrollWidth, top: (v.scrollTop + y) / v.scrollHeight };
    setZoom(next);
  }
  useLayoutEffect(() => {
    const a = anchor.current, v = view.current;
    anchor.current = null;
    if (!a) return;
    v.scrollLeft = a.left * v.scrollWidth - a.x;
    v.scrollTop = a.top * v.scrollHeight - a.y;
  }, [zoom]);
  // Brings a member picked from the list, or just added, into the frame.
  useEffect(() => {
    const v = view.current, card = v.querySelector('[aria-pressed=true]');
    if (!card) return;
    const f = v.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (c.left < f.left || c.right > f.right) v.scrollLeft += (c.left + c.right - f.left - f.right) / 2;
    if (c.top < f.top || c.bottom > f.bottom) v.scrollTop += (c.top + c.bottom - f.top - f.bottom) / 2;
  }, [shown]);
  touch.current = e => {
    if (e.touches.length !== 2) { pinch.current = null; return; }
    const [a, b] = e.touches;
    const gap = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    if (e.cancelable) e.preventDefault();
    onPinch?.();
    if (!pinch.current) { pinch.current = { gap, zoom }; return; }
    const frame = view.current.getBoundingClientRect();
    zoomTo(clampZoom(pinch.current.zoom * gap / pinch.current.gap),
      (a.clientX + b.clientX) / 2 - frame.left, (a.clientY + b.clientY) / 2 - frame.top);
  };
  useEffect(() => {
    const v = view.current;
    // React listens for touches passively, which would let the page scroll during a pinch.
    const listen = e => touch.current(e);
    const events = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    events.forEach(type => v.addEventListener(type, listen, { passive: false }));
    return () => events.forEach(type => v.removeEventListener(type, listen));
  }, []);
  return <>
    <div className="iv-row iv-zoom" role="group" aria-label="Chart zoom">
      <button type="button" aria-label="Zoom out" disabled={zoom <= minZoom} onClick={() => zoomTo(clampZoom(zoom / 1.25))}>−</button>
      <output>{Math.round(zoom * 100)}%</output>
      <button type="button" aria-label="Zoom in" disabled={zoom >= 1} onClick={() => zoomTo(clampZoom(zoom * 1.25))}>+</button>
      <button type="button" disabled={zoom === fit} onClick={() => zoomTo(null)}>Whole chart</button>
    </div>
    <div className="iv-chart" ref={view} style={{ '--zoom': zoom, '--size': size }}>
      <div className="iv-space"><div className="iv-board" ref={board}>{children(zoom)}</div></div>
    </div>
  </>;
}
