import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { createTypingLock, typingTopic } from '../lib/typingLock.js';

// Keep this file identical in the player and DM apps.
// onYield runs if two people start at once and this device has to give way.
export function useTypingLock(sessionId, user, onYield) {
  const [online, setOnline] = useState(false);
  const [, redraw] = useState(0);
  const lockRef = useRef(null);
  const yieldRef = useRef(onYield);
  yieldRef.current = onYield;
  const name = user?.user_metadata?.handle;

  useEffect(() => {
    if (!sessionId || !user?.id) return undefined;
    let joined = false;
    const channel = supabase.channel(typingTopic(sessionId), { config: { broadcast: { self: false } } });
    const lock = createTypingLock({
      // Per device, so one account open twice cannot type over itself.
      id: crypto.randomUUID(),
      name: typeof name === 'string' ? name : '',
      send: (payload) => { if (joined) channel.send({ type: 'broadcast', event: 'typing', payload }); },
      onChange: () => redraw((n) => n + 1),
      onYield: (page) => yieldRef.current?.(page),
    });
    lockRef.current = lock;
    channel
      .on('broadcast', { event: 'typing' }, ({ payload }) => lock.receive(payload))
      .subscribe((status) => { joined = status === 'SUBSCRIBED'; setOnline(joined); });
    return () => {
      joined = false;
      lock.destroy();
      lockRef.current = null;
      setOnline(false);
      supabase.removeChannel(channel);
    };
  }, [sessionId, user?.id, name]);

  return {
    online,
    holder: (page) => lockRef.current?.holder(page) || null,
    typed: (page) => lockRef.current?.typed(page) ?? true,
  };
}

export function TypingStatus({ online, holder }) {
  const G = useTheme();
  const color = holder ? '#ffb000' : online ? '#3ddc68' : G.muted;
  const label = holder ? `Busy · ${holder.name} is typing` : online ? 'Typing available' : 'Connecting…';
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, fontSize: 12, color: G.textDim }}>
      <span aria-hidden="true" style={{
        width: 9, height: 9, borderRadius: '50%', flexShrink: 0, background: color,
        boxShadow: holder || online ? `0 0 6px ${color}` : 'none',
      }} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
    </div>
  );
}
