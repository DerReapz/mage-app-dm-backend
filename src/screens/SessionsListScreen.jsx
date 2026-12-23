import { RecoveryAddress } from '../components/AccountForm.jsx';
import AppUpdates, { UpdateNotice } from '../components/AppUpdates.jsx';
import PairedVersion from '../components/PairedVersion.jsx';
import { sessionCharacters } from '../lib/characterEdition.js';
import { useEffect, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { chronicleFilename, saveFile } from '../lib/chronicleExport.js';
import { lootMissing } from '../lib/loot.js';
import { supabase } from '../lib/supabase.js';
import { listTranscripts, readLines, transcriptError, transcriptsMissing } from '../lib/transcripts.js';
import { Card, ConfirmModal, GoldButton, Header, Label, Toast } from '../components/SharedUI.jsx';
import InviteCode from '../components/InviteCode.jsx';

export default function SessionsListScreen({ user, updates, onOpenSession, onSignOut }) {
  const G = useTheme();
  const [sessions,       setSessions]       = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [creating,       setCreating]       = useState(false);
  const [newName,        setNewName]        = useState('');
  const [toast,          setToast]          = useState('');
  const [confirmDelete,  setConfirmDelete]  = useState(null);

  const toast2 = (m, ms = 3000) => { setToast(m); setTimeout(() => setToast(''), ms); };

  const load = async () => {
    setLoading(true);
    // Only chronicles where this user is the DM — sessions joined as a player
    // are managed in the player app and would silently fail to delete here
    // because of RLS, which previously presented as "Delete doesn't work".
    const { data, error } = await supabase
      .from('game_sessions')
      .select('id, dm_id, name, invite_code, created_at, deletion_locked')
      .eq('dm_id', user.id)
      .order('created_at', { ascending: false });
    if (error) toast2(error.message);
    setSessions(data || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const create = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    const { error } = await supabase
      .from('game_sessions')
      .insert({ name: newName.trim(), dm_id: user.id, invite_code: '' });
    setCreating(false);
    if (error) { toast2(error.message); return; }
    setNewName('');
    load();
  };

  const backupSession = async (s) => {
    toast2('Preparing backup…');
    const { data, error } = await sessionCharacters(supabase, s.id, true);
    if (error) { toast2(error.message); return; }
    // Missing until database update 018; the characters matter more.
    const library = await supabase.from('reward_library').select('kind,item,quantity,note,details,starred').eq('session_id', s.id).order('created_at');
    if (library.error && !lootMissing(library.error)) { toast2(library.error.message); return; }
    const transcripts = [];
    try {
      for (const t of await listTranscripts(s.id)) transcripts.push({ ...t, lines: await readLines(t.id) });
    } catch (e) { // missing until database update 019
      if (!transcriptsMissing(e)) { toast2(transcriptError(e)); return; }
    }
    const payload = {
      session: { id: s.id, name: s.name, invite_code: s.invite_code, created_at: s.created_at },
      characters: data,
      reward_library: library.data || [],
      transcripts,
      exported_at: new Date().toISOString(),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
    try {
      toast2(await saveFile(chronicleFilename(s.name, new Date(), 'Backup', 'json'), bytes, 'backup', 'application/json'), 5000);
    } catch (e) { toast2(e.message, 5000); }
  };

  const toggleDeletionLock = async (s) => {
    const next = !s.deletion_locked;
    const { data, error } = await supabase
      .from('game_sessions')
      .update({ deletion_locked: next })
      .eq('id', s.id)
      .select('id, deletion_locked');
    if (error) { toast2(error.message); return; }
    if (!data || data.length === 0) { toast2('Lock change failed — you may not own this campaign'); return; }
    setSessions((prev) => prev.map((x) => (x.id === s.id ? { ...x, deletion_locked: next } : x)));
    toast2(next ? `"${s.name}" locked` : `"${s.name}" unlocked`);
  };

  const doDelete = async () => {
    const s = confirmDelete;
    setConfirmDelete(null);
    if (!s) return;
    if (s.deletion_locked) { toast2('Unlock the chronicle first'); return; }
    // .select('id') so we know whether RLS or the server-side lock trigger
    // silently rejected the delete. Without this the original code toasted
    // success even on a zero-rows no-op and the row immediately reappeared
    // on load().
    const { data, error } = await supabase
      .from('game_sessions')
      .delete()
      .eq('id', s.id)
      .select('id');
    if (error) { toast2(error.message); return; }
    if (!data || data.length === 0) {
      toast2('Delete failed — campaign is locked or you do not own it', 5000);
      return;
    }
    toast2(`"${s.name}" deleted`);
    load();
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) { toast2('Sign out failed. Please retry.'); return; }
    onSignOut();
  };

  return (
    <div style={{ minHeight: '100dvh', background: G.bg, paddingBottom: 40 }}>
      <UpdateNotice updates={updates} home />
      <Header
        title="Chronicles"
        subtitle={user.email}
        right={
          <button onClick={signOut} style={{
            fontFamily: 'Cinzel,serif', fontSize: 10, letterSpacing: '.15em',
            border: `1px solid ${G.gold}55`, borderRadius: 3,
            background: 'transparent', color: G.goldDim, padding: '6px 10px', cursor: 'pointer',
          }}>SIGN OUT</button>
        }
      />

      <div style={{ padding: '14px 16px 0' }}>
        <RecoveryAddress user={user} />
        <Card>
          <Label>New chronicle</Label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input
              value={newName} onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. The Ashen Reverie"
              style={{
                flex: '1 1 150px', minWidth: 0, background: G.surface, border: `1px solid ${G.border}`,
                color: G.text, fontFamily: 'EB Garamond,serif', fontSize: 14,
                padding: '8px 10px', borderRadius: 3, boxSizing: 'border-box',
              }}
            />
            <GoldButton onClick={create} disabled={creating || !newName.trim()} style={{ fontSize: 10, flexGrow: 1, maxWidth: '100%', whiteSpace: 'nowrap' }}>
              + CREATE
            </GoldButton>
          </div>
        </Card>

        {loading && (
          <div style={{ color: G.muted, fontStyle: 'italic', textAlign: 'center', marginTop: 24 }}>Loading…</div>
        )}
        {!loading && sessions.length === 0 && (
          <div style={{ color: G.goldDim, fontStyle: 'italic', textAlign: 'center', marginTop: 24 }}>
            No chronicles yet. Create one above.
          </div>
        )}

        {sessions.map((s) => (
          <Card key={s.id}>
            <div onClick={() => onOpenSession(s)} style={{ fontFamily: 'Cinzel,serif', fontSize: 15, color: G.gold, cursor: 'pointer', paddingBottom: 6 }}>
              {s.name}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'center' }}>
              <InviteCode code={s.invite_code} />
              <div onClick={() => onOpenSession(s)} style={{ flex: '1 1 auto', padding: '12px 0', fontFamily: 'Cinzel,serif', fontSize: 10, color: `${G.gold}44`, cursor: 'pointer' }}>
                {new Date(s.created_at).toLocaleDateString()}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => backupSession(s)} style={{
                fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em',
                border: `1px solid ${G.gold}55`, borderRadius: 3,
                background: 'transparent', color: G.goldDim, padding: '5px 10px', cursor: 'pointer',
              }}>BACKUP</button>
              <button
                onClick={() => toggleDeletionLock(s)}
                title={s.deletion_locked ? 'Unlock to allow deletion' : 'Lock to prevent accidental deletion'}
                style={{
                  fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em',
                  border: `1px solid ${s.deletion_locked ? G.gold : `${G.gold}55`}`, borderRadius: 3,
                  background: s.deletion_locked ? `${G.gold}1e` : 'transparent',
                  color: s.deletion_locked ? G.gold : G.goldDim,
                  padding: '5px 10px', cursor: 'pointer',
                }}
              >{s.deletion_locked ? '🔒 LOCKED' : '🔓 LOCK'}</button>
              <button
                onClick={() => setConfirmDelete(s)}
                disabled={s.deletion_locked}
                title={s.deletion_locked ? 'Unlock the chronicle to delete it' : undefined}
                style={{
                  fontFamily: 'Cinzel,serif', fontSize: 9, letterSpacing: '.15em',
                  border: `1px solid ${G.red}88`, borderRadius: 3,
                  background: 'transparent', color: G.red, padding: '5px 10px',
                  cursor: s.deletion_locked ? 'default' : 'pointer',
                  opacity: s.deletion_locked ? 0.35 : 1,
                }}
              >DELETE</button>
            </div>
          </Card>
        ))}
      </div>

      <div style={{ padding: '24px 16px 0' }}><AppUpdates updates={updates} /></div>
      <div style={{ marginTop: 24, textAlign: 'center' }}>
        <PairedVersion app="Mage DM" partner="Mage Player" />
      </div>

      <ConfirmModal
        message={confirmDelete ? `Delete "${confirmDelete.name}"? This will permanently remove all characters and data for this chronicle.` : null}
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />

      <Toast msg={toast} />
    </div>
  );
}
