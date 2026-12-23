import { useState, useEffect, useRef, useCallback } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { nativeUpdates } from '../lib/appUpdates.js';
import { version } from '../../package.json';

// Keep this file identical in the player and DM apps.
// The full apps carry no label; the test player app is marked [test].
const channelName=info=>info.channel.startsWith('mage-dm-')?'Mage DM':
  info.channel.startsWith('mage-player-public-')?'Mage Player':'Mage Player [test]';
const isApp=available=>available.startsWith('apk-');
const interval=6*60*60*1000;

// Keep a single check alive while switching between sheets and Settings.
export function useAppUpdates(api=nativeUpdates) {
  const [current,setCurrent]=useState(null);
  const [available,setAvailable]=useState('');
  const [message,setMessage]=useState('');
  const [dismissed,dismiss]=useState('');
  const [busy,setBusy]=useState('');
  const [failed,setFailed]=useState(false);
  const [name,setName]=useState('');
  const [opened,setOpened]=useState(false);
  const [previous,setPrevious]=useState('');
  const locked=useRef(false);
  const lastCheck=useRef(0);

  const check=useCallback(async (install='')=>{
    if (!api || locked.current) return;
    locked.current=true;
    lastCheck.current=Date.now();
    setBusy(install?'install':'check');
    setFailed(false);
    setOpened(false);
    setMessage(install?'Downloading and verifying update…':'Checking for updates…');
    let restarting=false;
    try {
      const result=await api.check(install?{install}:{}) || {};
      if (result.installed) {
        restarting=true;
        setMessage('Restarting Mage…');
        return;
      }
      if (result.opened) {
        setOpened(true);
        setMessage('Tap Install when Android asks. If you closed it, tap '+
          (install==='previous'?'Restore previous version':'Update now')+' again.');
        return;
      }
      setAvailable(result.available || '');
      setName(result.name || '');
      setPrevious(result.previous || '');
      setMessage(result.empty?'No updates published yet.':
        result.available?(result.name?'Version '+result.name:'A newer version')+' is available.':'You have the latest version.');
    } catch(e) {
      setFailed(true);
      setMessage(e.message || 'Could not reach the update service.');
    } finally {
      if (!restarting) { locked.current=false; setBusy(''); }
    }
  },[api]);

  useEffect(()=>{
    if (!api) return;
    let active=true;
    api.ready().then(info=>{
      if (active) { setCurrent(info); check(); }
    }).catch(()=>{});
    return ()=>{active=false;};
  },[api,check]);

  useEffect(()=>{
    if (!current) return;
    const resume=()=>{
      if (!document.hidden && Date.now()-lastCheck.current>=60000) check();
    };
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    const timer=setInterval(resume,interval);
    return ()=>{
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('online',resume);
      clearInterval(timer);
    };
  },[current,check]);

  async function restore() {
    if (locked.current || !window.confirm('Restart with the original interface bundled in this APK?')) return;
    locked.current=true;
    setBusy('install');
    setMessage('Restoring bundled version…');
    try { await api.restore(); }
    catch(e) { setMessage(e.message); setBusy(''); locked.current=false; }
  }
  function goBack() {
    if (window.confirm('Go back to version '+previous+'? Your characters and chronicles are kept. '+
      'Android will ask you to confirm.')) check('previous');
  }
  return {current,available,name,message,busy,failed,opened,check,restore,previous,goBack,
    install:()=>available && check(available), hide:()=>dismiss(available), visible:!!available && available!==dismissed};
}

function controls(t) {
  return {color:t.gold,background:t.card,border:'1px solid '+t.border,
    borderRadius:7,minHeight:44,padding:'8px 14px',fontSize:15,cursor:'pointer'};
}

export function UpdateNotice({updates,home}) {
  const t=useTheme();
  const {current,visible,install,hide,busy,message,failed,opened,available,name}=updates;
  if (!current) return null;
  if (busy==='install') return <div role="status" aria-live="polite" style={{
    position:'fixed',inset:0,zIndex:10000,display:'grid',placeItems:'center',
    background:t.bg,color:t.gold,padding:20,textAlign:'center'}}>{message}</div>;
  if (!home || !visible) return null;
  return <aside aria-label="App update" style={{flex:'none',background:t.surface,color:t.text,
    padding:'12px 16px',borderBottom:'1px solid '+t.goldDim,display:'flex',alignItems:'center',
    justifyContent:'space-between',flexWrap:'wrap',gap:10}}>
    <div role="status" style={{flex:'1 1 200px'}}>
      <strong style={{fontFamily:'Cinzel,serif',color:t.gold}}>Update available</strong>
      <p style={{font:'14px/1.45 system-ui',marginTop:4}}>{failed||opened?message:isApp(available)?
        channelName(current)+' '+name+' · Android will ask you to confirm.':
        channelName(current)+' · Mage will restart after installation.'}</p>
    </div>
    <div style={{display:'flex',gap:8}}>
      <button style={controls(t)} onClick={hide}>Later</button>
      <button disabled={!!busy} style={{...controls(t),color:t.bg,background:t.gold,fontWeight:600}}
        onClick={install}>{failed?'Retry update':'Update now'}</button>
    </div>
  </aside>;
}

export default function AppUpdates({updates}) {
  const t=useTheme();
  if (!updates?.current) return null;
  const {current,available,message,busy,check,install,restore,previous,goBack}=updates;
  return <section aria-label="App updates" style={{marginBottom:24,color:t.text}}>
    <h3 style={{color:t.gold}}>App updates</h3>
    <p style={{margin:'8px 0'}}>{channelName(current)} · Version {version} · Build {current.version}</p>
    <p role="status" style={{marginBottom:12}}>{message}</p>
    <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
      <button style={controls(t)} disabled={!!busy} onClick={()=>check()}>Check for updates</button>
      {available && <button style={controls(t)} disabled={!!busy} onClick={install}>{isApp(available)?'Update now':'Install and restart'}</button>}
      {current.version!==current.bundled && <button style={controls(t)} disabled={!!busy}
        onClick={restore}>Restore bundled version</button>}
      {previous && <button style={controls(t)} disabled={!!busy}
        onClick={goBack}>Restore previous version ({previous})</button>}
    </div>
  </section>;
}
