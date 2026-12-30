import { strToU8, zipSync } from 'fflate';
import { buildChronicleDocx, buildTranscriptDocx, chronicleFilename, safeName, saveFile, stamp } from './chronicleExport.js';
import { lootMissing } from './loot.js';
import { clock, groupLines, transcriptTitle } from './recordingView.js';

// Saves a whole chronicle in one ZIP: Word documents and map pictures to look at,
// and everything as data in backup.json. Either all of it can be read, or there is
// no backup. Only map pictures may be missing, and then the DM is told which.
export async function backupChronicle(client, session, userId) {
  // Chapter text that is not online yet, as useChapterSaver keeps it.
  const drafts = JSON.parse(localStorage.getItem(`mage_chapter_drafts:${userId}:${session.id}`)) || {};
  const data = await readChronicle(client, session.id, drafts);
  const file = chronicleFilename(data.session.name, new Date(), 'Backup', 'zip');
  const message = await saveFile(file, zipBackup(data), 'backup', 'application/zip');
  return { message, missing: data.missing_pictures };
}

export async function readChronicle(client, id, drafts = {}) {
  const read = async (query) => {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  };
  // The server sends at most 1,000 rows at a time. Continuing after the last ID skips
  // nothing, even if someone deletes rows meanwhile.
  const all = async (table, column, value, when = 'created_at') => {
    const rows = [];
    for (;;) {
      const query = client.from(table).select('*').eq(column, value).order('id').limit(1000);
      const more = await read(rows.length ? query.gt('id', rows.at(-1).id) : query);
      if (!more.length) return rows.sort((a, b) => new Date(a[when]) - new Date(b[when]));
      rows.push(...more);
    }
  };
  // Rewards, transcripts and the satellite map came with database updates 017 to 019 and 024, the DM's notes with 032 and 033,
  // enemies and fights with 036, what the DM wrote about people on the charts with 038.
  const ifAdded = (rows) => rows.catch((e) => { if (lootMissing(e)) return []; throw e; });

  // First, because rewards that are being shared out are not in the library meanwhile.
  const { offer = null } = await ifAdded(read(client.rpc('dm_loot', { p_session: id })));
  const [members, characters, chapters, transcripts, reward_library, rewards, battlemaps, battlemap_library, satellite_strokes, dm_notes, dm_note_tree, enemies, combats, dm_people_notes] = await Promise.all([
    read(client.from('session_members').select('*, profiles(handle)').eq('session_id', id)),
    read(client.from('characters').select('*, profiles(handle)').eq('session_id', id)),
    all('story_pages', 'session_id', id),
    ifAdded(all('transcripts', 'session_id', id, 'started_at')),
    ifAdded(all('reward_library', 'session_id', id)),
    ifAdded(all('dm_rewards', 'session_id', id)),
    all('battlemaps', 'session_id', id),
    all('battlemap_library', 'session_id', id),
    ifAdded(all('satellite_strokes', 'session_id', id)),
    ifAdded(all('dm_notes', 'session_id', id)),
    ifAdded(all('dm_note_tree', 'session_id', id)),
    ifAdded(all('dm_enemies', 'removed', false)),
    ifAdded(all('dm_combats', 'id', id)),
    ifAdded(all('dm_people_notes', 'session_id', id)),
  ]);
  await Promise.all([
    ...transcripts.map(async (t) => { t.lines = await all('transcript_lines', 'transcript_id', t.id, 'at'); }),
    ...battlemaps.map(async (m) => {
      m.tokens = await all('battlemap_tokens', 'battlemap_id', m.id);
      m.strokes = await all('battlemap_strokes', 'battlemap_id', m.id);
    }),
  ]);
  // Last, because once signed out the server sends nothing instead of an error.
  const { data: session, error } = await client.from('game_sessions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!session) throw new Error('The backup was not saved. Are you still signed in?');

  chapters.sort((a, b) => a.position - b.position);
  addUnsaved(chapters, drafts);
  return {
    format: 'mage-chronicle-backup', version: 1, exported_at: new Date().toISOString(),
    session, members, characters, chapters, transcripts, reward_library, shared_offer: offer, rewards,
    battlemaps, battlemap_library, satellite_strokes, dm_notes, dm_note_tree, dm_people_notes,
    // The library, which all chronicles of the DM share, and the enemies in this one's fight.
    dm_enemies: enemies.filter((e) => !e.session_id || e.session_id === id), dm_combats: combats, missing_pictures: [],
  };
}

// If a chapter changed elsewhere or is gone, both texts stay, as in the chapter saver.
function addUnsaved(chapters, drafts) {
  for (const [id, { content, base, tried = [], title, position = 0, recoverId }] of Object.entries(drafts)) {
    const chapter = chapters.find((c) => !c.deleted_at
      && (c.id === recoverId || (c.id === id && [content, base, ...tried].includes(c.content))));
    if (chapter) chapter.content = content;
    else chapters.push({ id: recoverId, title: `${title || 'Untitled'} (recovered)`, content, position });
  }
}

async function loadPicture(url, cache) {
  const response = await fetch(url, { cache });
  if (!response.ok) throw new Error(`Picture not found (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

// The ZIP, piece by piece, so that a phone holds only one map picture at a time.
export async function* zipBackup(data, load = loadPicture, now = new Date()) {
  const zip = zipWriter(now), taken = new Set();
  const place = (folder, name, type) => {
    for (let n = 1; ; n++) {
      const path = `${folder}/${name}${n > 1 ? ` (${n})` : ''}.${type}`;
      if (taken.has(path.toLowerCase())) continue; // the same file on Windows
      taken.add(path.toLowerCase());
      return path;
    }
  };

  const chapters = data.chapters.filter((c) => !c.deleted_at);
  if (chapters.length) yield zip.add('Chronicle.docx', buildChronicleDocx(data.session.name, chapters, now));
  for (const t of data.transcripts) {
    const turns = groupLines(t.lines).map((g) => ({ name: g.name, time: clock(g.at), text: g.lines.map((l) => l.text).join(' ') }));
    const path = place('Transcripts', `${stamp(new Date(t.started_at))} ${safeName(t.title)}`.trim(), 'docx');
    yield zip.add(path, buildTranscriptDocx(data.session.name, transcriptTitle(t), turns, now));
  }

  const pictures = new Map(); // address -> path in the ZIP, or null
  for (const [row, url, name] of [
    ...data.battlemap_library.map((m) => [m, m.url, m.name]),
    ...data.battlemaps.map((m) => [m, m.background_url, 'Current map']),
  ]) {
    if (!url) continue;
    if (!pictures.has(url)) {
      let bytes = null;
      try { bytes = await load(url).catch(() => load(url, 'reload')); } catch { data.missing_pictures.push(name); }
      pictures.set(url, bytes && place('Maps', safeName(name) || 'Map', /\.(\w{1,5})(?:[?#]|$)/.exec(url)?.[1] || 'png'));
      if (bytes) yield zip.add(pictures.get(url), bytes);
    }
    if (pictures.get(url)) row.picture = pictures.get(url);
  }
  yield zip.add('backup.json', strToU8(JSON.stringify(data)), 6);
  yield zip.end();
}

// Joins one-file ZIPs into one. fflate's own way of writing a ZIP in pieces leaves
// the sizes until after each file, which some programs cannot read.
function zipWriter(mtime) {
  const contents = [];
  let size = 0;
  return {
    add(path, bytes, level = 0) {
      const one = zipSync({ [path]: [bytes, { level, mtime }] });
      const end = new DataView(one.buffer).getUint32(one.length - 6, true); // its table of contents starts here
      const entry = one.slice(end, -22);
      new DataView(entry.buffer).setUint32(42, size, true); // where this file starts
      contents.push(entry);
      size += end;
      return one.subarray(0, end);
    },
    end() {
      const table = contents.reduce((n, entry) => n + entry.length, 0);
      const out = new Uint8Array(table + 22), view = new DataView(out.buffer);
      let at = 0;
      for (const entry of contents) { out.set(entry, at); at += entry.length; }
      view.setUint32(at, 0x06054b50, true);
      view.setUint16(at + 8, contents.length, true);
      view.setUint16(at + 10, contents.length, true);
      view.setUint32(at + 12, table, true);
      view.setUint32(at + 16, size, true);
      return out;
    },
  };
}
