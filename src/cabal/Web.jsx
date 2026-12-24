import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { fitView, repel, roomFor, separate, shortLabel, zoomAt } from './web.js';
import './cabal.css';

const steps = { ArrowUp: [0, -16], ArrowDown: [0, 16], ArrowLeft: [-16, 0], ArrowRight: [16, 0] };
const largest = 3;
// How much of the remaining way to go in `ms`, when half of it takes `half`.
const same = (p, q) => !!p && Math.hypot(p.x - q.x, p.y - q.y) < .2;
const eased = (ms, half) => 1 - .5 ** (ms / half);

// A chart floating on an endless background. One finger moves the background or a box,
// two fingers zoom into the place between them. Boxes push each other gently away.
// nodes: [{ id, name, at: { x, y }, className }], edges: [{ id, from, to, label, opacity, dash }],
// shown: the id of the picked box. onMove gets a Map of the new places after someone moved
// a box, and returns false when they cannot be kept.
export default function Web({ nodes, edges, shown, onPick, onMove }) {
  const frame = useRef(null), layer = useRef(null), percent = useRef(null);
  const web = useRef(null);
  web.current ||= createWeb();
  const w = web.current;
  const rooms = useMemo(() => roomFor(edges), [edges]);
  // The boxes and lines are placed here, not by React, so that moving them stays smooth.
  useLayoutEffect(() => {
    Object.assign(w, { nodes, edges, rooms, onMove, frame: frame.current, layer: layer.current, percent: percent.current });
    w.update();
  });
  useEffect(() => {
    const f = frame.current;
    const watch = new ResizeObserver(w.resize);
    watch.observe(f);
    // React listens for the wheel passively, which would zoom the whole page.
    f.addEventListener('wheel', w.wheel, { passive: false });
    document.fonts?.ready.then(w.resize);
    return () => { watch.disconnect(); f.removeEventListener('wheel', w.wheel); w.stop(); };
  }, []);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) w.reveal(shown);
    first.current = false;
  }, [shown]);
  const at = new Set(nodes.map(n => n.id));
  return <>
    <div className="iv-row iv-zoom" role="group" aria-label="Chart zoom">
      <button type="button" aria-label="Zoom out" onClick={() => w.zoomBy(1 / 1.4)}>−</button>
      <output ref={percent} />
      <button type="button" aria-label="Zoom in" onClick={() => w.zoomBy(1.4)}>+</button>
      <button type="button" onClick={w.whole}>Whole chart</button>
    </div>
    <div className="iv-web" ref={frame} onPointerDown={w.down} onPointerMove={w.move} onPointerUp={w.up}
      onPointerCancel={w.up} onContextMenu={e => e.preventDefault()}>
      <div className="iv-layer" ref={layer}>
        <svg width="1" height="1" aria-hidden="true">
          {edges.map(e => at.has(e.from) && at.has(e.to) && <g key={e.id} data-edge={e.id} opacity={e.opacity}>
            <line strokeDasharray={e.dash ? '8 6' : undefined} />
            {e.label && <text dy="0.3em">{shortLabel(e.label)}</text>}
          </g>)}
        </svg>
        {nodes.map(n => <button type="button" key={n.id} data-box={n.id} title={n.name} aria-pressed={n.id === shown}
          className={'iv-member ' + (n.className || '')}
          onClick={() => { if (!w.dragged()) onPick(n.id); }}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) w.reveal(n.id); }}
          onKeyDown={e => {
            if (!steps[e.key]) return;
            e.preventDefault();
            w.nudge(n.id, ...steps[e.key]);
          }}>{n.name}</button>)}
      </div>
    </div>
  </>;
}

function createWeb() {
  const boxes = new Map(); // id → { id, x, y, w, h, el, name, from: the place last given }
  const fingers = new Map(); // pointer id → where it is in the frame
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let view = { x: 0, y: 0, z: 1 }, goal = null, glide = null, whole = true, width = 0, height = 0;
  let lines = [], rooms, drag = null, moved = false, mine = false, settling = false, request = 0, last = 0, low = .1;
  const list = () => [...boxes.values()];

  function paintView() {
    w.layer.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
    w.layer.style.setProperty('--z', view.z);
    // The dots go on forever. They thin out before they get crowded.
    let dots = 20 * view.z;
    while (dots < 14) dots *= 2;
    while (dots > 40) dots /= 2;
    w.frame.style.backgroundSize = dots + 'px ' + dots + 'px';
    w.frame.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
    w.percent.textContent = Math.round(view.z * 100) + '%';
  }
  function paintBoxes() {
    for (const b of boxes.values()) b.el.style.transform = `translate(${b.x}px,${b.y}px) translate(-50%,-50%)`;
    for (const { line, text, a, b } of lines) {
      line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
      line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
      text?.setAttribute('x', (a.x + b.x) / 2); text?.setAttribute('y', (a.y + b.y) / 2);
    }
  }
  function limits() {
    const all = fitView(list(), width, height);
    low = Math.min(.25, all.z / 2);
    return all;
  }
  const within = z => Math.min(largest, Math.max(low, z));

  function run() {
    if (request) return;
    last = performance.now();
    request = requestAnimationFrame(frame);
  }
  function frame(now) {
    request = 0;
    if (!w.frame?.isConnected) return;
    const ms = Math.min(50, Math.max(1, now - last));
    last = now;
    let busy = false;
    if (goal) {
      const by = calm ? 1 : eased(ms, 70);
      for (const k of ['x', 'y', 'z']) view[k] += (goal[k] - view[k]) * by;
      if (Math.hypot(goal.x - view.x, goal.y - view.y) < .5 && Math.abs(goal.z / view.z - 1) < .002) { view = goal; goal = null; }
      busy = true;
    }
    if (glide) {
      view.x += glide.x * ms; view.y += glide.y * ms;
      const slow = .5 ** (ms / 130);
      glide = { x: glide.x * slow, y: glide.y * slow };
      if (Math.hypot(glide.x, glide.y) < .02) glide = null;
      busy = true;
    }
    if (drag?.on) {
      // A box held at the edge of the frame takes the view along.
      const pull = (at, size) => at < 26 ? 26 - at : at > size - 26 ? size - 26 - at : 0;
      const x = Math.max(-26, Math.min(26, pull(drag.x, width))), y = Math.max(-26, Math.min(26, pull(drag.y, height)));
      if (x || y) { view.x += x * ms * .012; view.y += y * ms * .012; carry(); busy = true; }
    }
    if (settling) {
      const left = repel(list(), w.rooms, calm ? 1 : eased(ms, 170), drag?.on ? drag.box.id : undefined);
      if (left > .5) busy = true;
      else {
        settling = false;
        if (mine && !drag?.on) keep(true);
      }
      paintBoxes();
    }
    paintView();
    if (busy) run();
  }
  const settle = () => { settling = true; run(); };

  // Hands over every place that is not where it was last given or kept.
  function keep(done) {
    if (done) mine = false;
    const places = new Map();
    for (const b of boxes.values()) if (Math.hypot(b.x - b.from.x, b.y - b.from.y) > .1) places.set(b.id, { x: b.x, y: b.y });
    if (!places.size) return;
    for (const [id, place] of places) boxes.get(id).kept = place;
    if (w.onMove(places) !== false) return;
    for (const id of places.keys()) { const b = boxes.get(id); Object.assign(b, b.from); b.kept = null; }
    separate(list(), w.rooms);
    paintBoxes();
  }
  function carry() {
    drag.box.x = (drag.x - view.x) / view.z - drag.dx;
    drag.box.y = (drag.y - view.y) / view.z - drag.dy;
    settling = true;
    paintBoxes();
  }
  function letGo() {
    const on = drag?.on;
    drag?.box.el.classList.remove('iv-held');
    drag = null;
    if (!on) return;
    mine = true;
    keep();
    settle();
  }
  const measure = b => { if (b.el.offsetWidth) { b.w = b.el.offsetWidth; b.h = b.el.offsetHeight; } };
  function free() { goal = glide = null; whole = false; }
  const spot = e => { const f = w.frame.getBoundingClientRect(); return { x: e.clientX - f.left, y: e.clientY - f.top }; };

  const w = {
    // After React drew the boxes and lines.
    update() {
      const opening = !boxes.size;
      let changed = false;
      const found = new Map([...w.layer.querySelectorAll('[data-box]')].map(el => [el.dataset.box, el]));
      for (const id of [...boxes.keys()]) if (!found.has(id)) {
        boxes.delete(id);
        if (drag?.box.id === id) drag = null;
        changed = true;
      }
      for (const n of w.nodes) {
        let b = boxes.get(n.id);
        if (!b) { boxes.set(n.id, b = { id: n.id, w: 100, h: 44, ...n.at }); changed = true; }
        // A place kept from here comes back as given, while the box may be on its way further.
        if (b.from && !same(b.from, n.at) && drag?.box !== b && !(mine && same(b.kept, n.at))) {
          if (!same(b, n.at)) settle();
          b.x = n.at.x; b.y = n.at.y;
        }
        b.from = n.at;
        b.el = found.get(n.id);
        if (b.name !== n.name) { b.name = n.name; measure(b); if (!opening) settle(); }
      }
      const drawn = new Map([...w.layer.querySelectorAll('[data-edge]')].map(el => [el.dataset.edge, el]));
      lines = w.edges.filter(e => drawn.has(e.id)).map(e => ({ a: boxes.get(e.from), b: boxes.get(e.to),
        line: drawn.get(e.id).querySelector('line'), text: drawn.get(e.id).querySelector('text') }));
      if (opening) separate(list(), w.rooms);
      else if (rooms !== w.rooms) settle();
      rooms = w.rooms;
      paintBoxes();
      if (changed) {
        const all = limits();
        if (whole && width) { if (opening) view = all; else goal = all; run(); }
      }
      paintView();
    },
    resize() {
      const f = w.frame;
      if (!f?.clientWidth) return;
      const was = { width, height };
      width = f.clientWidth; height = f.clientHeight;
      for (const b of boxes.values()) measure(b);
      if (!was.width) separate(list(), w.rooms);
      else settle();
      const all = limits();
      if (whole) { view = all; goal = null; }
      else { view.x += (width - was.width) / 2; view.y += (height - was.height) / 2; }
      paintBoxes();
      paintView();
    },
    stop() { cancelAnimationFrame(request); request = 0; },
    dragged: () => moved,
    whole() { glide = null; whole = true; goal = limits(); run(); },
    zoomBy(by) {
      const from = goal || view;
      free();
      limits();
      goal = zoomAt(from, within(from.z * by), width / 2, height / 2);
      run();
    },
    reveal(id) {
      const b = boxes.get(id), v = goal || view;
      if (!b || !width) return;
      const x = v.x + b.x * v.z, y = v.y + b.y * v.z;
      if (x > 40 && x < width - 40 && y > 26 && y < height - 26) return;
      free();
      goal = { x: width / 2 - b.x * v.z, y: height / 2 - b.y * v.z, z: v.z };
      run();
    },
    nudge(id, x, y) {
      const b = boxes.get(id);
      b.x += x; b.y += y;
      mine = true;
      keep();
      settle();
      w.reveal(id);
    },
    wheel(e) {
      // A pinch on a trackpad arrives as a wheel with Ctrl.
      if (!e.ctrlKey) return;
      e.preventDefault();
      const at = spot(e);
      free();
      limits();
      view = zoomAt(view, within(view.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .01)), at.x, at.y);
      paintView();
    },
    down(e) {
      if (e.button) return;
      if (e.isPrimary) { fingers.clear(); moved = false; }
      if (fingers.size > 1) return;
      const at = spot(e);
      fingers.set(e.pointerId, { ...at, sx: at.x, sy: at.y, time: e.timeStamp, vx: 0, vy: 0 });
      goal = glide = null;
      if (fingers.size > 1) { letGo(); moved = true; limits(); return; }
      const box = boxes.get(e.target.closest?.('[data-box]')?.dataset.box);
      if (box) drag = { box, x: at.x, y: at.y };
    },
    move(e) {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const at = spot(e), dx = at.x - was.x, dy = at.y - was.y;
      if (!moved) {
        if (Math.hypot(at.x - was.sx, at.y - was.sy) < (e.pointerType === 'mouse' ? 3 : 7)) return;
        moved = true;
        // From here the frame gets every move, also outside it, and a click no longer counts.
        w.frame.setPointerCapture(e.pointerId);
      }
      if (fingers.size > 1) {
        const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
        const span = p => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
        const z = within(view.z * span(at) / span(was));
        free();
        view = zoomAt(view, z, (was.x + other.x) / 2, (was.y + other.y) / 2);
        view.x += dx / 2; view.y += dy / 2;
        paintView();
      } else if (drag) {
        if (!drag.on) {
          goal = null;
          drag.on = true;
          drag.dx = (was.sx - view.x) / view.z - drag.box.x;
          drag.dy = (was.sy - view.y) / view.z - drag.box.y;
          drag.box.el.classList.add('iv-held');
        }
        drag.x = at.x; drag.y = at.y;
        carry();
        run();
      } else {
        free();
        view.x += dx; view.y += dy;
        paintView();
        const ms = Math.max(1, e.timeStamp - was.time), by = Math.min(1, ms / 40);
        was.vx += (dx / ms - was.vx) * by; was.vy += (dy / ms - was.vy) * by;
      }
      Object.assign(was, at, { time: e.timeStamp });
    },
    up(e) {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      fingers.delete(e.pointerId);
      if (drag) letGo();
      // A flick lets the web float on for a moment.
      else if (!fingers.size && moved && !calm && e.type === 'pointerup' && e.timeStamp - was.time < 60 && Math.hypot(was.vx, was.vy) > .15) {
        glide = { x: was.vx, y: was.vy };
        run();
      }
      // The finger that stays goes on moving the view, without a leap.
      for (const f of fingers.values()) Object.assign(f, { vx: 0, vy: 0 });
      if (!fingers.size) setTimeout(() => { if (!fingers.size) moved = false; });
    },
  };
  return w;
}
