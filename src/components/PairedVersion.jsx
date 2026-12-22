import { useTheme } from '../context/ThemeContext.jsx';
import { version } from '../../package.json';

// The player and DM apps are released as a pair under one version. When either
// changes, give package.json the same new version in both repositories.
// Keep this file identical in the player and DM apps.
export default function PairedVersion({ app, partner }) {
  const G = useTheme();
  return (
    <div style={{ fontFamily: 'EB Garamond,serif', fontSize: 13, lineHeight: 1.6, color: G.textDim }}>
      <div>{app} · Version {version}</div>
      <div style={{ color: G.muted }}>Pairs with {partner} {version}</div>
    </div>
  );
}
