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

const SYMBOLS = {
  copy: 'M301 380H224V136L352 18H501V113M352 18V145H224M320 493V249L448 131H597V493ZM448 131V258H320',
  copied: 'M225 275L355 400L595 125',
  failed: 'M250 100L570 420M570 100L250 420',
};
const MESSAGES = { copy: '', copied: 'Copied', failed: 'Could not copy' };

// Copies the code alone, so it can be pasted straight into Mage Player.
export default function InviteCode({ code }) {
  const G = useTheme();
  const [state, setState] = useState({ symbol: 'copy' });
  useEffect(() => {
    if (state.symbol === 'copy') return undefined;
    const timer = setTimeout(() => setState({ symbol: 'copy' }), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button type="button" aria-label={`Copy invite code ${code}`}
      onClick={async () => {
        setState({ symbol: await copy(code) ? 'copied' : 'failed' });
      }}
      style={{
        fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: '.12em', color: G.goldDim,
        border: 0, background: 'transparent', WebkitTapHighlightColor: 'transparent',
        minHeight: 40, padding: '0 12px 0 0', cursor: 'pointer', textAlign: 'left',
        display: 'inline-flex', alignItems: 'center', gap: 8,
      }}>
      <span>INVITE CODE <strong style={{ color: G.gold }}>{code}</strong></span>
      {/* White blended by difference is the inverse of whatever is behind it. */}
      <svg data-symbol={state.symbol} aria-hidden="true" viewBox="200 -6 420 524" width="1.35em" height="1.7em"
        fill="none" stroke="#fff" strokeWidth="38" strokeLinejoin="round" strokeLinecap="round"
        style={{ flexShrink: 0, mixBlendMode: 'difference' }}>
        <path d={SYMBOLS[state.symbol]} />
      </svg>
      <span role="status" style={state.symbol === 'failed' ? undefined
        : { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
        {MESSAGES[state.symbol]}
      </span>
    </button>
  );
}
