import { useEffect, useRef, useState } from 'react';
import { useTheme } from './context/ThemeContext.jsx';
import { useAppUpdates } from './components/AppUpdates.jsx';
import RecordingBar, { useRecordingFeed } from './components/RecordingBar.jsx';
import { Toast } from './components/SharedUI.jsx';
import { useBackup } from './components/useBackup.js';
import { supabase } from './lib/supabase.js';
import { homeChronicle } from './lib/home.js';
import { sessionCharacters } from './lib/characterEdition.js';
import LoginScreen          from './screens/LoginScreen.jsx';
import SessionsListScreen   from './screens/SessionsListScreen.jsx';
import SessionDetailScreen, { startAtCommand } from './screens/SessionDetailScreen.jsx';
import CharacterSheetView   from './screens/CharacterSheetView.jsx';
import DmRoller             from './dice/DmRoller.jsx';
import CabalScreen          from './screens/CabalScreen.jsx';

export default function App() {
  const [uid, setUid] = useState(null);
  useRecordingFeed(uid);
  const backup = useBackup();
  return (
    <>
      <div id="recording" style={{ position: 'sticky', top: 0, zIndex: 150 }}><RecordingBar /></div>
      <Screens onUser={setUid} backup={backup} />
      <Toast msg={backup.message} />
    </>
  );
}

function Screens({ onUser, backup }) {
  const G = useTheme();
  const updates = useAppUpdates();
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState(null);  // selected game_session row
  const [char,    setChar]    = useState(null);  // selected character row
  const [chart,   setChart]   = useState(false); // that character's Cabal chart instead of the sheet

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUser(data?.user || null);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      setUser(s?.user || null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => { onUser(user?.id || null); }, [user?.id]);

  const openSession = (s) => { startAtCommand(s.id); setSession(s); };
  // A DM can choose to start on a chronicle's command centre. Only when the app opens.
  const started = useRef(false);
  useEffect(() => {
    if (!user?.id || started.current) return;
    started.current = true;
    homeChronicle(supabase, user.id).then((s) => { if (s) setSession((now) => { if (now) return now; startAtCommand(s.id); return s; }); }, () => {});
  }, [user?.id]);

  // Keep an open sheet live. The roster, which has its own subscription, is
  // unmounted while a sheet is shown.
  useEffect(() => {
    if (!char?.id) return undefined;
    const id = char.id;
    let active = true;
    const refresh = async () => {
      const { data } = await sessionCharacters(supabase, session.id);
      const row = data?.find((r) => r.id === id);
      if (active && row) setChar(row);
    };
    const ch = supabase
      .channel(`character-${id}`)
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'characters', filter: `id=eq.${id}` },
        refresh,
      )
      // Catch an edit made between opening the sheet and the channel joining.
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh(); });
    return () => { active = false; supabase.removeChannel(ch); };
  }, [char?.id]);

  if (loading) {
    return (
      <div style={{
        height: '100dvh', background: G.bg,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: G.goldDim, fontFamily: 'Cinzel,serif', letterSpacing: '.3em',
      }}>LOADING…</div>
    );
  }

  if (!user) {
    return <LoginScreen onSignedIn={() => supabase.auth.getUser().then(({ data }) => setUser(data.user))} />;
  }

  // The DM's dice are on every page of a chronicle, with room to scroll clear of the button.
  const withDice = (page) => <>{page}<div style={{ height: 50, background: G.bg }} /><DmRoller sessionId={session.id} userId={user.id} /></>;

  if (char && chart) {
    return withDice(<CabalScreen character={char} sessionId={session.id} onBack={() => { setChart(false); setChar(null); }} />);
  }

  if (char) {
    return withDice(<CharacterSheetView character={char} onBack={() => setChar(null)} />);
  }

  if (session) {
    return withDice(
      <SessionDetailScreen
        session={session}
        onBack={() => setSession(null)}
        onOpenChar={(c) => setChar(c)}
        onOpenChart={(c) => { setChart(true); setChar(c); }}
      />,
    );
  }

  return (
    <SessionsListScreen
      user={user}
      updates={updates}
      backup={backup}
      onOpenSession={openSession}
      onSignOut={() => setUser(null)}
    />
  );
}
