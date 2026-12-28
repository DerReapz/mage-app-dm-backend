import { lazy, Suspense, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext.jsx';

// Loaded when the first one is opened, because the pictures of the pages are large.
const sheets = {
  'mage-ascension-2e': lazy(() => import('../editions/mage-ascension-2e/Sheet.jsx')),
  'mummy-the-resurrection': lazy(() => import('../editions/mummy-the-resurrection/Sheet.jsx')),
  'werewolf-the-apocalypse-2e': lazy(() => import('../editions/werewolf-the-apocalypse-2e/Sheet.jsx')),
  'changeling-the-dreaming-2e': lazy(() => import('../editions/changeling-the-dreaming-2e/Sheet.jsx')),
};

// An enemy's whole sheet, over everything but the recording light and the dice.
export default function EnemySheet({ enemy, enemies, place, onBack }) {
  const G = useTheme();
  const [top, setTop] = useState(0);
  const Sheet = sheets[enemy.edition_id];
  useLayoutEffect(() => {
    const light = document.getElementById('recording'), page = document.documentElement;
    const watch = new ResizeObserver(() => setTop(light.offsetHeight));
    if (light) watch.observe(light);
    const before = page.style.overflow;
    page.style.overflow = 'hidden'; // the page behind it stays where it is
    return () => { watch.disconnect(); page.style.overflow = before; };
  }, []);
  return createPortal(<div className="enemy-sheet" role="dialog" aria-label="Enemy sheet" style={{ top, background: G.bg, color: G.text }}>
    <Suspense fallback={<p role="status">Opening the sheet…</p>}>
      <Sheet id={enemy.id} place={place} onBack={onBack} read={() => enemies.get(enemy.id)?.sheet ?? enemy.sheet}
        save={(sheet) => { if (enemies.get(enemy.id)) enemies.put({ id: enemy.id, sheet }); }} />
    </Suspense>
  </div>, document.body);
}
