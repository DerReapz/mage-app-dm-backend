import { useTheme } from '../context/ThemeContext.jsx';
import PairedVersion from '../components/PairedVersion.jsx';
import AccountForm from '../components/AccountForm.jsx';

export default function LoginScreen({ onSignedIn }) {
  const G = useTheme();
  return (
    <div style={{
      minHeight: '100dvh', background: G.bg,
      backgroundImage: 'radial-gradient(ellipse at 50% 0%, #1a1208 0%, transparent 60%)',
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: '60px 24px', boxSizing: 'border-box',
    }}>
      <div style={{ fontFamily: 'Cinzel Decorative,serif', fontSize: 32, color: G.gold, textShadow: `0 0 40px ${G.gold}66` }}>MAGE</div>
      <div style={{ fontFamily: 'Cinzel,serif', fontSize: 11, letterSpacing: '.5em', color: G.goldDim, marginTop: 2 }}>DM DASHBOARD</div>
      <div style={{ fontFamily: 'EB Garamond,serif', fontStyle: 'italic', fontSize: 13, color: G.muted, marginTop: 10, textAlign: 'center', maxWidth: 320 }}>
        Use the same Mage account as the player app.
      </div>

      <div style={{ marginTop: 28, width: '100%', maxWidth: 360 }}>
        <AccountForm onSignedIn={onSignedIn} />
      </div>

      <div style={{ marginTop: 28, textAlign: 'center' }}>
        <PairedVersion app="Mage DM" partner="Mage Player" />
      </div>
    </div>
  );
}
