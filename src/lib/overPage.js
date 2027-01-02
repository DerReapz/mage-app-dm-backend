import { useLayoutEffect, useState } from 'react';

// For a sheet over the whole page: how far down it starts, because the recording light stays
// in sight, and the page behind it stays where it is.
export function useOverPage() {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const light = document.getElementById('recording'), page = document.documentElement;
    const watch = new ResizeObserver(() => setTop(light.offsetHeight));
    if (light) watch.observe(light);
    const before = page.style.overflow;
    page.style.overflow = 'hidden';
    return () => { watch.disconnect(); page.style.overflow = before; };
  }, []);
  return top;
}
