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
// `keep` runs before anything is installed, such as to save a safety copy. The
// installation keeps the app's data, so a failed copy does not stop it.
export function joinUpdates(web, apk, keep = async () => {}) {
  if (!web && !apk) return null;
  return {
    async ready() {
      const info = await (web || apk).ready();
      // Tells the APK that this start worked. See RecoveryActivity.
      if (web && apk) await apk.ready().catch(() => {});
      return info;
    },
    restore: () => web.restore(),
    async check({ install } = {}) {
      if (install) await keep().catch(() => {});
      if (install === 'previous' || install?.startsWith('apk-')) {
        await apk.install({ previous: install === 'previous' });
        return { available: install === 'previous' ? '' : install, opened: true };
      }
      let problem, previous;
      if (apk && !install) {
        try {
          const { available, name, previous: older } = await apk.check() || {};
          previous = older;
          if (available) return { available: 'apk-' + available, name };
        } catch (error) { problem = error; }
      }
      const result = web ? await web.check(install ? { install } : {}) || {} : {};
      if (problem && !result.available) throw problem;
      // The interface feed can be empty while the app itself is up to date.
      if (apk && !install) delete result.empty;
      return previous ? { ...result, previous } : result;
    },
  };
}

let beforeInstall = async () => {};
export const keepBeforeInstall = (save) => { beforeInstall = save; };

export const nativeApk = plugin('AppUpdates');
export const nativeUpdates = joinUpdates(plugin('PlayerUpdates'), nativeApk, () => beforeInstall());

// Opens Android's own repair screen, for when the interface has crashed.
export const canRepair = () => !!nativeApk;
export const openRepair = () => nativeApk.recover()
  .catch(() => window.alert('This app is too old to repair itself.'));
