import { useEffect, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the older way */ }
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(box);
  box.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { box.remove(); }
}

// Copies the code alone, so it can be pasted straight into Mage Player.
export default function InviteCode({ code }) {
  const G = useTheme();
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(''), 2500);
    return () => clearTimeout(timer);
  }, [result]);
  return (
    <button type="button" aria-label={`Copy invite code ${code}`}
      onClick={async (e) => {
        e.stopPropagation(); // The chronicle card behind it opens the chronicle.
        setResult(await copy(code) ? 'COPIED ✓' : 'COULD NOT COPY');
      }}
      style={{
        fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: '.12em', color: G.goldDim,
        border: `1px solid ${G.gold}55`, borderRadius: 3, background: 'transparent',
        minHeight: 40, padding: '6px 10px', cursor: 'pointer', textAlign: 'left',
      }}>
      INVITE CODE <strong style={{ color: G.gold, userSelect: 'text' }}>{code}</strong>
      {' · '}
      {/* The hidden copy keeps the button the same width when the message changes. */}
      <span style={{ display: 'inline-grid' }}>
        <span aria-hidden="true" style={{ gridArea: '1/1', visibility: 'hidden' }}>TAP TO COPY</span>
        <span role="status" style={{ gridArea: '1/1' }}>{result || 'TAP TO COPY'}</span>
      </span>
    </button>
  );
}
