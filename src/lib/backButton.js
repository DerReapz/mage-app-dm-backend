import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

// Android's Back button presses the on-screen button that goes back, so it
// saves and asks the same questions. Mark such buttons with data-back:
//   data-back            popups, sheets and steps
//   data-back="tab"      the tab visited before this one
//   data-back="screen"   leaves a screen that has tabs of its own
// data-back-confirm asks first, for buttons that throw work away.
// Keep this file identical in the player and DM apps.
const LAST = ['screen', 'tab'];

// Returns false when there is nowhere to go back to.
export function goBack(doc = document, ask = (question) => window.confirm(question)) {
  const dialog = [...doc.querySelectorAll('dialog[open]')].at(-1);
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return true;
  }
  const rank = (button) => (LAST.includes(button.dataset.back) ? LAST.indexOf(button.dataset.back) : LAST.length);
  // The sort is stable, so among equals the one latest in the page wins.
  const button = [...doc.querySelectorAll('[data-back]')]
    .filter((b) => b.getClientRects().length)
    .sort((a, b) => rank(a) - rank(b)).at(-1);
  if (!button) return false;
  const question = button.dataset.backConfirm;
  if (!button.disabled && (!question || ask(question))) button.click();
  return true;
}

// Returning to a tab already on the path forgets the tabs after it.
export function visitTab({ tab, past }, next) {
  if (next === tab) return { tab, past };
  const seen = past.indexOf(next);
  return { tab: next, past: seen < 0 ? [...past, tab] : past.slice(0, seen) };
}

export function useTabs(first) {
  const [state, setState] = useState(() => ({ tab: typeof first === 'function' ? first() : first, past: [] }));
  return [state.tab, (next) => setState((s) => visitTab(s, next)), state.past.at(-1)];
}

export function startBackButton() {
  // App versions installed before this plugin was added do not have it.
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) return;
  App.addListener('backButton', () => { if (!goBack()) App.minimizeApp(); });
}
