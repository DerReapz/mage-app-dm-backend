import { editions } from './characterEdition.js';

// Rulebooks that a DM uploads for the players of their chronicles. Supabase's free plan
// refuses files over 50 MB, so a book is stored in pieces. See supabase/RULEBOOKS.md.
export const PIECE = 8 * 1024 * 1024, LARGEST = 500 * 1024 * 1024;
const TRIES = 5;

// The editions of the player app, also those without a page of their own here. Other games
// share one edition, so a book uploaded for it would open on the sheets of all of them.
const { 'mage-ascension-unconfirmed': older, 'world-of-darkness': _others, ...known } = editions;
export const bookEditions = [
  ...Object.entries(known).map(([id, { label }]) => ({ id, label })),
  { id: 'mage-ascension-m20', label: 'Mage · 20th Anniversary Edition' },
  { id: 'mage-ascension-unconfirmed', label: older.label },
];
export const megabytes = (bytes) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;

export function bookError(error) {
  if (['42P01', 'PGRST202', 'PGRST205'].includes(error?.code)) return 'Rulebooks need database update 031.';
  if (/failed to fetch|network/i.test(error?.message || '')) return 'No connection. Try again when you are online.';
  return error?.message || 'That did not work. Try again.';
}
const checked = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

export function createRulebooks(client, { pause = (ms) => new Promise((done) => { setTimeout(done, ms); }) } = {}) {
  const table = () => client.from('rulebooks'), files = () => client.storage.from('rulebooks');
  const path = (book, piece) => `${book.dm_id}/${book.id}/${piece}`;

  // Everything this DM has uploaded, the newest first, and whether they may upload.
  async function load(dm) {
    const [allowed, books] = await Promise.all([
      checked(client.rpc('may_share_rulebooks')),
      checked(table().select('id,dm_id,edition_id,name,bytes,parts,ready').eq('dm_id', dm).order('created_at', { ascending: false })),
    ]);
    return { allowed, books };
  }
  // The files go first. Without the row nobody would know that they are there.
  async function remove(book) {
    await checked(files().remove(Array.from({ length: book.parts }, (_, i) => path(book, i))));
    await checked(table().delete().eq('id', book.id));
  }
  async function send(book, piece, body) {
    for (let tries = 1; ; tries++) {
      const { error } = await files().upload(path(book, piece), body, { contentType: 'application/octet-stream' });
      const code = Number(error?.statusCode ?? error?.status);
      // An earlier try can have arrived although its answer did not.
      if (!error || code === 409) return;
      const refused = code >= 400 && code < 500 && ![408, 429].includes(code);
      if (refused || tries === TRIES) throw error;
      await pause(1000 * 2 ** tries);
    }
  }
  // `old` are the books of this edition so far. Players keep seeing them until the new one is complete.
  async function upload(edition, file, old, onProgress = () => {}) {
    if (file.size > LARGEST) throw new Error(`This file has ${megabytes(file.size)}. The most is ${megabytes(LARGEST)}.`);
    if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw new Error('This file is not a PDF.');
    for (const book of old.filter((b) => !b.ready)) await remove(book);
    const parts = Math.ceil(file.size / PIECE);
    const book = await checked(table().insert({ edition_id: edition, name: file.name.trim().slice(0, 200) || 'Rulebook.pdf', bytes: file.size, parts })
      .select('id,dm_id,parts').single());
    try {
      for (let i = 0; i < parts; i++) {
        onProgress(i / parts);
        await send(book, i, file.slice(i * PIECE, (i + 1) * PIECE));
      }
      await checked(client.rpc('publish_rulebook', { p_id: book.id }));
    } catch (error) {
      await remove(book).catch(() => {}); // without a connection it stays listed as not finished
      throw error;
    }
    for (const book of old.filter((b) => b.ready)) await remove(book);
  }
  return { load, upload, remove };
}
