import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { readChronicle, zipBackup } from './backup.js';

const S = 's1', when = new Date(2026, 11, 24, 20, 14);
const day = (n) => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
const chapter = (id, position, title, content, more) => ({ id, session_id: S, position, title, content, created_at: day(position), deleted_at: null, ...more });
const url = (path) => `https://x.supabase.co/storage/v1/object/public/battlemaps/s1/${path}`;

const chronicle = () => ({
  game_sessions: [{ id: S, name: 'Ash & Bone', invite_code: 'QA1', created_at: day(0) }, { id: 's2', name: 'Another' }],
  session_members: [{ session_id: S, player_id: 'ada', joined_at: day(1), profiles: { handle: 'Ada' } }],
  characters: [{ id: 'c1', session_id: S, player_id: 'ada', name: 'Mara', sheet: { identity: { name: 'Mara' } }, profiles: { handle: 'Ada' } }, { id: 'c2', session_id: 's2', name: 'Other' }],
  story_pages: [chapter('p2', 1, 'The Hunt', 'We ran.'), chapter('p1', 0, 'Ash', 'It burned.'), chapter('p3', 2, 'Cut', 'Never mind.', { deleted_at: day(9) }),
    { ...chapter('p9', 0, 'Elsewhere', 'Not ours.'), session_id: 's2' }],
  transcripts: [{ id: 't1', session_id: S, title: '', started_at: when.toISOString() }, { id: 't2', session_id: S, title: 'First: night', started_at: new Date(2026, 11, 1, 19, 5).toISOString() }],
  transcript_lines: [{ id: 'l2', transcript_id: 't2', speaker: 'ada', name: 'Ada (Mara)', at: day(62), text: 'And I hide.' },
    { id: 'l3', transcript_id: 't2', speaker: 'dm', name: 'Storyteller', at: day(60), text: 'The door creaks.' },
    { id: 'l1', transcript_id: 't2', speaker: 'ada', name: 'Ada (Mara)', at: day(61), text: 'I run.' }],
  reward_library: [{ id: 'r1', session_id: S, kind: 'item', item: 'Lantern', quantity: 1, created_at: day(1) }],
  dm_rewards: [{ id: 'w1', session_id: S, recipient: 'ada', kind: 'xp', quantity: 3, note: 'Bravery', created_at: day(2) }],
  battlemaps: [{ id: 'm1', session_id: S, name: 'Battlemap', background_url: url('library/2.png'), created_at: day(1) }],
  battlemap_tokens: [{ id: 'k1', battlemap_id: 'm1', label: 'Mara', x: 0.5, y: 0.5, created_at: day(1) }],
  battlemap_strokes: [{ id: 'z1', battlemap_id: 'm1', color: '#fff', points: [[0, 0], [1, 1]], created_at: day(1) }],
  battlemap_library: [{ id: 'b1', session_id: S, name: 'Tavern', url: url('library/1.png'), created_at: day(1) }, { id: 'b2', session_id: S, name: 'tavern', url: url('library/2.png'), created_at: day(2) }],
  dm_notes: [{ id: 'n1', session_id: S, subject: '', content: 'The traitor is Mara', created_at: day(1) }],
  dm_note_tree: [{ id: 'o1', session_id: S, subject: 'folder:1', kind: 'folder', title: 'Session 0', created_at: day(1) }],
  dm_enemies: [{ id: 'e1', session_id: null, sheet: {}, removed: false, created_at: day(1) }, { id: 'e2', session_id: S, sheet: {}, removed: false, created_at: day(2) },
    { id: 'e3', session_id: 's2', sheet: {}, removed: false, created_at: day(3) }, { id: 'e4', session_id: S, sheet: {}, removed: true, created_at: day(4) }],
  dm_people_notes: [{ id: 'pn1', session_id: S, person: 'Marcus', kind: 'bio', content: 'Runs the docks', created_at: day(1) }, { id: 'pn2', session_id: 's2', person: 'Else', kind: 'bio', content: '', created_at: day(1) }],
  dm_combats: [{ id: S, round: 3, created_at: day(1) }, { id: 's2', round: 1, created_at: day(1) }],
  satellite_strokes: [{ id: 'i1', session_id: S, created_by: 'ada', thickness: 4, zoom: 15, points: [[41.8, -87.6], [41.9, -87.7]], created_at: day(1) }],
});

// Answers like Supabase: at most 1,000 rows at a time, and an error in the reply.
function server(tables, { offer = null, fails = {}, reading = () => {} } = {}) {
  const from = (table) => {
    let limit = 1000, one = false, key = null, columns = null; const tests = [];
    const query = {
      select: (list) => { if (!list.startsWith('*')) columns = list.split(/, ?/).map((c) => c.replace(/[:(].*/, '')); return query; },
      maybeSingle: () => { one = true; return query; }, limit: (n) => { limit = Math.min(n, 1000); return query; },
      order: (column) => { key ||= column; return query; },
      eq: (column, value) => { tests.push((row) => row[column] === value); return query; },
      gt: (column, value) => { tests.push((row) => row[column] > value); return query; },
      then: (done, failed) => Promise.resolve().then(() => {
        if (fails[table]) return { data: null, error: fails[table] };
        let rows = tables[table].filter((row) => tests.every((t) => t(row)));
        if (key) rows.sort((a, b) => (a[key] < b[key] ? -1 : 1));
        rows = structuredClone(rows.slice(0, limit));
        if (columns) rows = rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]])));
        reading(table);
        if (!one) return { data: rows, error: null };
        return { data: rows[0] ?? null, error: null };
      }).then(done, failed),
    };
    return query;
  };
  return { from, rpc: async (name) => (fails[name] ? { data: null, error: fails[name] } : { data: { offer }, error: null }) };
}

const picture = async (address) => new TextEncoder().encode(`picture ${address.split('/').at(-1)}`);
async function open(data, load = picture) {
  const parts = [];
  for await (const part of zipBackup(data, load, when)) parts.push(part);
  const files = unzipSync(new Uint8Array(await new Blob(parts).arrayBuffer()));
  return { files, names: Object.keys(files), json: JSON.parse(strFromU8(files['backup.json'])) };
}
const text = (docx) => strFromU8(unzipSync(docx)['word/document.xml']).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');

test('a backup holds everything that belongs to the chronicle, and nothing else', async () => {
  const tables = chronicle(), offer = { id: 'o1', status: 'open', items: [{ item: 'Silver key' }] };
  const { json } = await open(await readChronicle(server(tables, { offer }), S));
  assert.equal(json.session.invite_code, 'QA1');
  assert.deepEqual(json.members.map((m) => m.profiles.handle), ['Ada']);
  assert.deepEqual(json.characters.map((c) => [c.sheet.identity.name, c.player_id, c.profiles.handle]), [['Mara', 'ada', 'Ada']]);
  assert.deepEqual(json.chapters.map((c) => [c.id, c.content, !!c.deleted_at]), [['p1', 'It burned.', false], ['p2', 'We ran.', false], ['p3', 'Never mind.', true]]);
  assert.deepEqual(json.transcripts.map((t) => t.lines.map((l) => l.id)), [['l3', 'l1', 'l2'], []]);
  assert.deepEqual([json.reward_library[0].item, json.shared_offer.items[0].item, json.rewards[0].note], ['Lantern', 'Silver key', 'Bravery']);
  assert.deepEqual([json.battlemaps[0].tokens[0].label, json.battlemaps[0].strokes[0].points.length], ['Mara', 2]);
  assert.equal(json.satellite_strokes[0].points.length, 2);
  assert.equal(json.dm_notes[0].content, 'The traitor is Mara');
  assert.equal(json.dm_note_tree[0].title, 'Session 0');
  assert.deepEqual(json.dm_people_notes.map((n) => n.person), ['Marcus']);
  assert.deepEqual([json.dm_enemies.map((e) => e.id), json.dm_combats.map((c) => c.round)], [['e1', 'e2'], [3]]);
  assert.deepEqual(json.missing_pictures, []);
});

test('its documents and pictures can be opened on their own', async () => {
  const { files, names, json } = await open(await readChronicle(server(chronicle()), S));
  assert.deepEqual(names, ['Chronicle.docx', 'Transcripts/2026-12-01 1905 First night.docx', 'Transcripts/2026-12-24 2014.docx',
    'Maps/Tavern.png', 'Maps/tavern (2).png', 'backup.json']);
  const story = text(files['Chronicle.docx']);
  assert.ok(story.includes('It burned.') && story.indexOf('We ran.') > story.indexOf('It burned.') && !story.includes('Never mind.'), story);
  assert.match(text(files[names[1]]), /Storyteller {2}\S.* {2}The door creaks\.\nAda \(Mara\) {2}\S.* {2}I run\. And I hide\./);
  assert.equal(strFromU8(files['Maps/tavern (2).png']), 'picture 2.png');
  assert.deepEqual(json.battlemap_library.map((m) => m.picture), ['Maps/Tavern.png', 'Maps/tavern (2).png']);
  assert.equal(json.battlemaps[0].picture, 'Maps/tavern (2).png', 'the map in use is one of the library');
});

test('a map picture outside the library is saved too', async () => {
  const tables = chronicle();
  tables.battlemaps[0].background_url = url('17.webp?t=1');
  const { names, json } = await open(await readChronicle(server(tables), S));
  assert.ok(names.includes('Maps/Current map.webp'), names.join());
  assert.equal(json.battlemaps[0].picture, 'Maps/Current map.webp');
});

test('a picture that cannot be loaded is named, and the rest is saved', async () => {
  const data = await readChronicle(server(chronicle()), S);
  const { names, json } = await open(data, async (address) => { if (address.endsWith('1.png')) throw new Error('404'); return picture(address); });
  assert.deepEqual(data.missing_pictures, ['Tavern']);
  assert.deepEqual(json.missing_pictures, ['Tavern']);
  assert.equal(json.battlemap_library[0].picture, undefined);
  assert.ok(names.includes('Maps/tavern.png') && names.includes('Chronicle.docx'), names.join());
});

test('a picture gets a second try, past the phone’s own copies', async () => {
  const tries = [];
  const { json } = await open(await readChronicle(server(chronicle()), S), async (address, cache) => {
    tries.push([address.split('/').at(-1), cache]);
    if (address.endsWith('1.png') && !cache) throw new Error('cut off');
    return picture(address);
  });
  assert.deepEqual(tries, [['1.png', undefined], ['1.png', 'reload'], ['2.png', undefined]]);
  assert.deepEqual(json.missing_pictures, []);
});

test('an empty chronicle gives a small but valid backup', async () => {
  const tables = Object.fromEntries(Object.keys(chronicle()).map((t) => [t, []]));
  tables.game_sessions = chronicle().game_sessions;
  const { names, json } = await open(await readChronicle(server(tables), S));
  assert.deepEqual(names, ['backup.json']);
  assert.deepEqual([json.chapters, json.battlemaps, json.shared_offer], [[], [], null]);
});

test('more than 1,000 drawings are all saved, also while someone erases', async () => {
  const tables = chronicle();
  tables.battlemap_strokes = Array.from({ length: 2500 }, (_, i) => ({ id: String((i * 7) % 2500).padStart(4, '0'), battlemap_id: 'm1', created_at: day(i) }));
  const erased = tables.battlemap_strokes.map((z) => z.id).sort().slice(0, 40);
  let erasing = true;
  const reading = (table) => {
    if (table !== 'battlemap_strokes' || !erasing) return;
    erasing = false;
    tables.battlemap_strokes = tables.battlemap_strokes.filter((z) => !erased.includes(z.id));
  };
  const { battlemaps: [{ strokes }] } = await readChronicle(server(tables, { reading }), S);
  assert.equal(new Set(strokes.map((z) => z.id)).size, 2500);
  assert.equal(strokes.length, 2500);
  assert.ok(strokes.every((z, i) => !i || z.created_at > strokes[i - 1].created_at), 'in the order they were drawn');
});

test('chapter text that is only on this phone is in the backup', async () => {
  const draft = (base, content, more) => ({ base, content, tried: [], title: 'Ash', position: 0, recoverId: 'r', ...more });
  const chapters = async (drafts) => (await readChronicle(server(chronicle()), S, drafts)).chapters.map((c) => [c.id, c.title, c.content]);
  const p2 = ['p2', 'The Hunt', 'We ran.'], p3 = ['p3', 'Cut', 'Never mind.'];
  assert.deepEqual(await chapters({ p1: draft('It burned.', 'It burned down.') }), [['p1', 'Ash', 'It burned down.'], p2, p3]);
  // An earlier try reached the server, but its reply was lost.
  assert.deepEqual(await chapters({ p1: draft('It.', 'It burned down.', { tried: ['It burned.'] }) }), [['p1', 'Ash', 'It burned down.'], p2, p3]);
  // The copy for a conflict is online already, but not its latest text.
  const copied = chronicle();
  copied.story_pages.push(chapter('r', 4, 'Ash (recovered)', 'It fe'));
  const { chapters: [, , , copy, ...more] } = await readChronicle(server(copied), S, { p1: draft('It.', 'It fell.') });
  assert.deepEqual([copy.id, copy.content, more], ['r', 'It fell.', []]);
  // Someone else changed it, or put it in the trash: both texts stay.
  assert.deepEqual(await chapters({ p1: draft('It.', 'It fell.') }), [['p1', 'Ash', 'It burned.'], p2, p3, ['r', 'Ash (recovered)', 'It fell.']]);
  assert.deepEqual(await chapters({ p3: draft('Never mind.', 'Mind it.', { title: 'Cut' }) }), [['p1', 'Ash', 'It burned.'], p2, p3, ['r', 'Cut (recovered)', 'Mind it.']]);
});

test('nothing is left out silently', async () => {
  const gone = { code: '', message: 'TypeError: Failed to fetch' };
  for (const table of [...Object.keys(chronicle()), 'dm_loot'])
    await assert.rejects(readChronicle(server(chronicle(), { fails: { [table]: gone } }), S), (e) => e === gone, table);
  // Signed out, the server shows nothing instead of refusing.
  const nothing = Object.fromEntries(Object.keys(chronicle()).map((t) => [t, []]));
  await assert.rejects(readChronicle(server(nothing), S), /signed in/);
});

test('a server without the latest database updates still gives a backup', async () => {
  const absent = { code: 'PGRST205', message: 'Could not find the table' };
  const fails = { dm_loot: { code: 'PGRST202' }, reward_library: absent, dm_rewards: absent, transcripts: absent, satellite_strokes: absent };
  const { json } = await open(await readChronicle(server(chronicle(), { fails }), S));
  assert.deepEqual([json.reward_library, json.rewards, json.transcripts, json.satellite_strokes, json.shared_offer], [[], [], [], [], null]);
  assert.equal(json.chapters.length, 3);
  for (const table of ['session_members', 'characters', 'story_pages', 'battlemaps', 'battlemap_tokens', 'battlemap_strokes', 'battlemap_library'])
    await assert.rejects(readChronicle(server(chronicle(), { fails: { [table]: absent } }), S), (e) => e === absent, table);
});
