import test from 'node:test';
import assert from 'node:assert/strict';
import { goBack, visitTab } from './backButton.js';

function page(buttons = [], dialogs = []) {
  const clicked = [];
  const node = ({ name, level = 'true', shown = true, disabled = false, ask }) => ({
    disabled, dataset: { back: level, ...(ask ? { backConfirm: ask } : {}) },
    getClientRects: () => (shown ? [1] : []), click: () => clicked.push(name),
  });
  const all = { '[data-back]': buttons.map(node), 'dialog[open]': dialogs };
  return { clicked, querySelectorAll: (q) => all[q] };
}

test('Back presses the button that was opened last', () => {
  const doc = page([{ name: 'list' }, { name: 'popup' }]);
  assert.equal(goBack(doc), true); assert.deepEqual(doc.clicked, ['popup']);
});

test('hidden buttons are skipped', () => {
  const doc = page([{ name: 'open' }, { name: 'other tab', shown: false }]);
  goBack(doc); assert.deepEqual(doc.clicked, ['open']);
});

test('popups close before tabs change, and tabs change before the screen closes', () => {
  const popup = { name: 'popup' }, tab = { name: 'tab', level: 'tab' }, screen = { name: 'screen', level: 'screen' };
  for (const [buttons, want] of [[[screen, popup, tab], 'popup'], [[tab, screen], 'tab'], [[screen], 'screen']]) {
    const doc = page(buttons); goBack(doc); assert.deepEqual(doc.clicked, [want]);
  }
});

test('a busy popup stays open and nothing behind it moves', () => {
  const doc = page([{ name: 'screen', level: 'screen' }, { name: 'popup', disabled: true }]);
  assert.equal(goBack(doc), true); assert.deepEqual(doc.clicked, []);
});

test('work that would be lost needs a yes', () => {
  const doc = page([{ name: 'cancel', ask: 'Stop?' }]);
  assert.equal(goBack(doc, () => false), true); assert.deepEqual(doc.clicked, []);
  goBack(doc, (q) => q === 'Stop?'); assert.deepEqual(doc.clicked, ['cancel']);
});

test('dialogs close first, through their own cancel handling', () => {
  const log = [];
  const dialog = (handled) => ({ dispatchEvent: (e) => { log.push(e.type); return !handled; }, close: () => log.push('close') });
  const doc = page([{ name: 'screen' }], [dialog(false)]);
  assert.equal(goBack(doc), true); assert.deepEqual(log, ['cancel', 'close']);
  goBack(page([], [dialog(true)])); assert.deepEqual(log, ['cancel', 'close', 'cancel']);
  assert.deepEqual(doc.clicked, []);
});

test('with nothing to go back to, the app is told so', () => assert.equal(goBack(page()), false));

test('tabs retrace the path without going round in circles', () => {
  let s = { tab: 'chars', past: [] };
  for (const t of ['story', 'map', 'map']) s = visitTab(s, t);
  assert.deepEqual(s, { tab: 'map', past: ['chars', 'story'] });
  assert.deepEqual(visitTab(s, 'story'), { tab: 'story', past: ['chars'] });
  assert.deepEqual(visitTab(s, 'chars'), { tab: 'chars', past: [] });
});
