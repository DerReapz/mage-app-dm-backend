import { characterSummary, chartName, describeCharacter, sessionCharacters } from '../lib/characterEdition.js';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { Card, Header, Toast } from '../components/SharedUI.jsx';
import InviteCode from '../components/InviteCode.jsx';
import RewardsPanel from '../components/RewardsPanel.jsx';
import { useTabs } from '../lib/backButton.js';
import StoryLogPanel from '../components/StoryLogPanel.jsx';
import DiceLogPanel from '../dice/DiceLogPanel.jsx';
import CommandCentre from '../command/CommandCentre.jsx';
import { useNotebook } from '../command/useNotebook.js';
import { useEnemies } from '../enemies/useEnemies.js';
import BattlemapPanel from '../components/BattlemapPanel.jsx';

const TABS = [
  { id: 'command',   label: 'Command',    icon: '◈' },
  { id: 'chars',     label: 'Characters', icon: '⬟' },
  { id: 'rewards', label: 'Rewards', icon: '✦' },
  { id: 'chronicle', label: 'Chronicle',  icon: '✒' },
  { id: 'dice',      label: 'Dice Log',   icon: '⚄' },
  { id: 'map',       label: 'Map',        icon: '⬢' },
];

// Tabs share a wide screen evenly. When they do not fit, because the screen is
// small or the text is large, the bar scrolls sideways, as in the player app.
function TabBar({ bar, active, previous, onChange }) {
  const G = useTheme();
  useEffect(() => {
    bar.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  return (
    <nav ref={bar} aria-label="Chronicle" className="tab-bar" style={{
      display: 'flex', borderBottom: `1px solid ${G.goldFaint}`,
      background: G.bg, position: 'sticky', top: 0, zIndex: 10,
      overflowX: 'auto', overflowY: 'hidden', overscrollBehaviorX: 'contain', scrollbarWidth: 'none',
    }}>
      {TABS.map((t) => {
        const on = active === t.id;
        return (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            aria-current={on ? 'page' : undefined}
            data-back={t.id === previous ? 'tab' : undefined}
            style={{
              flex: '1 0 auto', minWidth: 76, background: 'transparent', border: 'none', cursor: 'pointer',
              padding: '10px 8px', flexDirection: 'column',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              borderBottom: `2px solid ${on ? G.gold : 'transparent'}`,
            }}
          >
            <span style={{ fontSize: 14, color: on ? G.gold : G.goldDim, lineHeight: 1 }}>{t.icon}</span>
            <span style={{
              fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.04em', whiteSpace: 'nowrap',
              color: on ? G.gold : G.muted, textTransform: 'uppercase',
            }}>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

// Coming back from a sheet returns to the same tab. A chronicle opens on the command centre.
const LAST_TAB_PREFIX = 'mage_dm_session_tab_';
export const startAtCommand = (sessionId) => localStorage.removeItem(LAST_TAB_PREFIX + sessionId);

export default function SessionDetailScreen({ session, onBack, onOpenChar, onOpenChart }) {
  const G = useTheme();
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast,   setToast]   = useState('');
  const [tab, setTab, previousTab] = useTabs(
    () => localStorage.getItem(LAST_TAB_PREFIX + session.id) || 'command',
  );
  const bar = useRef(null);
  const notebook = useNotebook(session);
  const enemies = useEnemies(session);

  const toast2 = (m, ms = 3000) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const selectTab = (id) => {
    setTab(id);
    localStorage.setItem(LAST_TAB_PREFIX + session.id, id);
  };

  const load = async () => {
    setLoading(true);
    // RLS lets the DM see all characters in their sessions.
    const { data, error } = await sessionCharacters(supabase, session.id);
    if (error) toast2(error.message);
    setRows(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [session.id]);

  // Live updates via Supabase Realtime — push any change for this session into state.
  useEffect(() => {
    const ch = supabase
      .channel(`session-${session.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'characters', filter: `session_id=eq.${session.id}` },
        () => load(),
      )
      // DELETE events carry only the primary key, so the session filter above
      // never matches them. Without this a player who leaves stays listed.
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'characters' },
        ({ old }) => setRows((prev) => prev.filter((r) => r.id !== old?.id)),
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session.id]);

  return (
    <div style={{ minHeight: '100dvh', background: G.bg, paddingBottom: 40 }}>
      <Header
        title={session.name}
        subtitle={<InviteCode code={session.invite_code} />}
        onBack={onBack}
      />

      <TabBar bar={bar} active={tab} previous={previousTab} onChange={selectTab} />

      {/* Tab body. Chronicle stays mounted (display:none) so realtime subscription
          and debounced saves survive a tab switch. */}
      <div style={{ padding: '14px 16px 0', display: tab === 'chars' ? 'block' : 'none' }}>
        {loading && <div style={{ color: G.muted, fontStyle: 'italic', textAlign: 'center', marginTop: 24 }}>Loading…</div>}
        {!loading && rows.length === 0 && (
          <div style={{ color: G.goldDim, fontStyle: 'italic', textAlign: 'center', marginTop: 24 }}>
            No characters yet. Tap the copy symbol beside the invite code above, then send the code to your players so they can join from Mage Player.
          </div>
        )}

        {rows.map((r) => {
          const { name, supported, label } = describeCharacter(r);
          const s = supported ? r.sheet : {};
          const { group, rating } = supported ? characterSummary(r) : {};
          const dmg   = (s.health || []).filter((v) => v > 0).length;
          const max   = (s.health || []).length || 15;
          const ts    = r.updated_at ? new Date(r.updated_at).toLocaleString() : '';
          return (
            <Card key={r.id} style={{ cursor: 'pointer' }}>
              <div onClick={() => onOpenChar(r)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                  <div style={{ fontFamily: 'Cinzel,serif', fontSize: 15, color: G.gold }}>{name}</div>
                  <div style={{ fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em', color: G.muted }}>
                    {r.profiles?.handle || ''}
                  </div>
                </div>
                <div style={{ color: G.textDim, overflowWrap: 'anywhere' }}>{label}</div>
                {supported ? <>
                <div style={{ fontSize: 13, color: G.textDim, marginTop: 3 }}>{group}</div>
                <div style={{ display: 'flex', gap: 14, marginTop: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em', color: G.goldDim }}>
                    {rating}
                  </span>
                  <span style={{ fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em', color: dmg > 0 ? G.red : G.goldDim }}>
                    HEALTH&nbsp;{max - dmg}/{max}
                  </span>
                  <span style={{ fontFamily: 'Cinzel,serif', fontSize: 9, color: `${G.gold}44` }}>{ts}</span>
                </div>
                </> : <p style={{ color: G.muted }}>Read-only data · {ts}</p>}
              </div>
              {supported && <button onClick={() => onOpenChart(r)} style={{
                marginTop: 10, minHeight: 38, padding: '6px 12px', cursor: 'pointer', borderRadius: 3,
                border: `1px solid ${G.gold}55`, background: 'transparent', color: G.goldDim, fontFamily: 'Cinzel,serif', fontSize: 11,
              }}>{chartName(r)}</button>}
            </Card>
          );
        })}
      </div>

      <div style={{ padding: '14px 16px 0', display: tab === 'chronicle' ? 'block' : 'none' }}>
        <StoryLogPanel sessionId={session.id} sessionName={session.name} rows={rows} onOpenChart={onOpenChart} />
      </div>

      <div style={{ padding: '14px 16px 0', display: tab === 'map' ? 'block' : 'none' }}>
        <BattlemapPanel sessionId={session.id} />
      </div>

      {tab === 'command' && <CommandCentre key={session.id} session={session} rows={rows} loading={loading} refresh={load} bar={bar} notebook={notebook} enemies={enemies} />}
      {tab === 'dice' && <div style={{ padding: '14px 16px 0' }}><DiceLogPanel sessionId={session.id} dmId={session.dm_id}
        empty="No rolls yet. Your rolls show here, and those of players on the sheet they share with this chronicle." /></div>}
      {tab === 'rewards' && <RewardsPanel key={session.id} session={session} rows={rows} loading={loading} refresh={load}/>}
      <Toast msg={toast} />
    </div>
  );
}
