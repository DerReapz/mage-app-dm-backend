import test from 'node:test';
import assert from 'node:assert/strict';
import { detailsOf, fieldName, storyOf, timelineOf } from './playerFile.js';

test('only what is filled in is shown, with readable names', () => {
  const sheet = { identity: { name: 'Aria', tradition: 'Verbena', mentor: '' }, appearance: ' Tall ', page3Notes: { otherName2: 'x', chantryLocation: 'Leeds' },
    gearCarried: ['', 'Knife'], page4: { hair: 'Red', awakeningStory: 'Fire', goals: '' } };
  assert.deepEqual(detailsOf(sheet), [
    ['Who they are', [['Name', 'Aria'], ['Tradition', 'Verbena']]],
    ['Description', [['Appearance', 'Tall'], ['Hair', 'Red']]],
    ['People, places and resources', [['Other name (second)', 'x'], ['Chantry location', 'Leeds']]],
    ['Belongings', [['Carried', 'Knife']]],
  ]);
  assert.deepEqual(storyOf(sheet), [['Awakening', 'Fire']]);
  assert.equal(fieldName('packTotem'), 'Pack totem');
});

test('the timeline joins journals, XP and items, newest first', () => {
  const sheet = { xpLog: [{ change: 3, description: 'DM award', note: 'Bravery', date: '2026-12-02T10:00:00Z' }, { change: -2, description: 'Occult', note: '', date: '2026-12-04' }],
    page4: { seekings: [{ id: 's', date: '2026-12-03', text: 'The tower' }], quiets: 'broken' } };
  const rewards = [{ kind: 'xp', quantity: 3, created_at: '2026-12-02' }, { kind: 'item', quantity: 2, item: 'Candle', note: '', status: 'accepted', created_at: '2026-12-05' }];
  assert.deepEqual(timelineOf(sheet, rewards).map((e) => e.kind + ': ' + e.text),
    ['Item, accepted: 2 × Candle', '−2 XP: Occult', 'Seeking: The tower', '+3 XP: DM award · Bravery']);
  assert.deepEqual(timelineOf({}), []);
});
