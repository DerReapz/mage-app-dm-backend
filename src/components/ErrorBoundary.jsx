import { Component } from 'react';
import { canRepair, openRepair } from '../lib/appUpdates.js';

// Without this, one render error leaves an empty screen and no way back to a
// working version.
export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const button = { color: '#c8a84b', background: 'transparent', border: '1px solid #c8a84b', borderRadius: 7,
      minHeight: 44, padding: '8px 14px', cursor: 'pointer' };
    return <main role="alert" style={{ minHeight: '100dvh', background: '#080808', color: '#e8d9b0', padding: 24,
      font: '16px/1.5 system-ui' }}>
      <h1 style={{ color: '#c8a84b', fontSize: 22, marginBottom: 12 }}>Mage DM hit a problem</h1>
      <p style={{ marginBottom: 12 }}>Your chronicles are saved online and are not affected.</p>
      <p style={{ marginBottom: 20, color: '#c03030', wordBreak: 'break-word' }}>{error.message || String(error)}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button style={button} onClick={() => window.location.reload()}>Reload</button>
        {canRepair() && <button style={button} onClick={openRepair}>Repair Mage</button>}
      </div>
    </main>;
  }
}
