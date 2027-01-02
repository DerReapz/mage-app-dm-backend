import { sessionCharacters } from '../lib/characterEdition.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { supabase } from '../lib/supabase.js';
import { Header, Toast } from '../components/SharedUI.jsx';
import InviteCode from '../components/InviteCode.jsx';
import RewardsPanel from '../components/RewardsPanel.jsx';
import { useTabs } from '../lib/backButton.js';
import StoryLogPanel from '../components/StoryLogPanel.jsx';
import DiceLogPanel from '../dice/DiceLogPanel.jsx';
import Characters from '../characters/Characters.jsx';
import { answerOrder, byName, keepSame } from '../characters/characters.js';
import CommandCentre from '../command/CommandCentre.jsx';
import { useNotebook } from '../command/useNotebook.js';
import { useTracks } from '../command/useTracks.js';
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

const NOBODY = [];

export default function SessionDetailScreen({ session, onBack, onOpenChart }) {
  const G = useTheme();
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [known,   setKnown]   = useState(false); // the characters were read at least once
  const [answers] = useState(answerOrder);
  const shown = useRef(rows);
  shown.current = rows;
  const [toast,   setToast]   = useState('');
  const [tab, setTab, previousTab] = useTabs(
    () => localStorage.getItem(LAST_TAB_PREFIX + session.id) || 'command',
  );
  const bar = useRef(null);
  const notebook = useNotebook(session);
  const enemies = useEnemies(session);
  const players = useMemo(() => byName(rows), [rows]);
  // One set of editors for both tabs, so that they show the same numbers.
  const editor = useTracks(tab === 'command' || tab === 'chars' ? players : NOBODY, session.id);

  const toast2 = (m, ms = 3000) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const selectTab = (id) => {
    setTab(id);
    localStorage.setItem(LAST_TAB_PREFIX + session.id, id);
  };

  const load = async () => {
    const mine = answers.ask();
    setLoading(true);
    // RLS lets the DM see all characters in their sessions.
    const { data, error } = await sessionCharacters(supabase, session.id);
    // Without a connection the DM keeps what was there.
    if (error) { if (answers.newest(mine)) toast2(error.message); }
    else if (answers.use(mine)) { setRows((before) => keepSame(before, data || [])); setKnown(true); }
    if (answers.newest(mine)) setLoading(false);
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
        ({ old }) => {
          // Someone in another chronicle, unless a read that is under way still has them.
          if (!answers.busy() && !shown.current.some((r) => r.id === old?.id)) return;
          setRows((prev) => prev.filter((r) => r.id !== old?.id));
          answers.forget();
          load();
        },
      )
      // Catch a change made before the channel joined, or while it was away.
      .subscribe((status) => { if (status === 'SUBSCRIBED') load(); });
    window.addEventListener('online', load);
    return () => { window.removeEventListener('online', load); supabase.removeChannel(ch); };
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
      {tab === 'chars' && <Characters key={session.id} session={session} players={players} editor={editor} loading={loading} known={known} bar={bar} onOpenChart={onOpenChart} />}

      <div style={{ padding: '14px 16px 0', display: tab === 'chronicle' ? 'block' : 'none' }}>
        <StoryLogPanel sessionId={session.id} sessionName={session.name} rows={rows} onOpenChart={onOpenChart} />
      </div>

      <div style={{ padding: '14px 16px 0', display: tab === 'map' ? 'block' : 'none' }}>
        <BattlemapPanel sessionId={session.id} />
      </div>

      {tab === 'command' && <CommandCentre key={session.id} session={session} rows={rows} players={players} editor={editor} loading={loading} refresh={load} bar={bar} notebook={notebook} enemies={enemies} />}
      {tab === 'dice' && <div style={{ padding: '14px 16px 0' }}><DiceLogPanel sessionId={session.id} dmId={session.dm_id}
        empty="No rolls yet. Your rolls show here, and those of players on the sheet they share with this chronicle." /></div>}
      {tab === 'rewards' && <RewardsPanel key={session.id} session={session} rows={rows} loading={loading} refresh={load}/>}
      <Toast msg={toast} />
    </div>
  );
}
