import { useEffect, useRef } from 'react';

// Keep this file identical in the player and DM apps.
export const action = { padding: '10px 14px', minHeight: 44, borderRadius: 5, fontSize: 15, cursor: 'pointer',
  border: '1px solid #aa9361', color: '#f8dfac', background: '#30291d' };
export const controls = { display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 };

export function Popup({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}
    // Chrome closes a dialog on a second Escape whatever we answered to the first.
    onClose={() => { if (ref.current && !ref.current.open) ref.current.showModal(); }}
    style={{ background: '#191819', color: '#ebe6db', border: '1px solid #aa9361', borderRadius: 10, margin: 'auto',
      width: 'min(390px, 90vw)', maxHeight: '85dvh', padding: 20, boxSizing: 'border-box',
      fontSize: 16, lineHeight: 1.4, overflowWrap: 'anywhere', boxShadow: '0 0 0 100vmax #000a' }}>
    <h2 style={{ fontSize: 21, margin: '0 0 10px', color: '#f8dfac' }}>{title}</h2>
    {children}
  </dialog>;
}
