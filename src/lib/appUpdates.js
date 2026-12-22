import { Capacitor, registerPlugin } from '@capacitor/core';

const plugin = (name) => {
  const native = registerPlugin(name);
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(name) ? native : null;
};

// One "Update now" for both kinds of update. A newer app (APK) comes first
// because it already contains the newest interface. `web` replaces only the
// interface and exists only in the player app; `apk` is missing from apps
// installed before 2.2.0.
// Keep this file identical in the player and DM apps.
export function joinUpdates(web, apk) {
  if (!web && !apk) return null;
  return {
    ready: () => (web || apk).ready(),
    restore: () => web.restore(),
    async check({ install } = {}) {
      if (install?.startsWith('apk-')) {
        await apk.install();
        return { available: install, opened: true };
      }
      let problem;
      if (apk && !install) {
        try {
          const { available, name } = await apk.check() || {};
          if (available) return { available: 'apk-' + available, name };
        } catch (error) { problem = error; }
      }
      const result = web ? await web.check(install ? { install } : {}) || {} : {};
      if (problem && !result.available) throw problem;
      return result;
    },
  };
}

export const nativeUpdates = joinUpdates(plugin('PlayerUpdates'), plugin('AppUpdates'));
